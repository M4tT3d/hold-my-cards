import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "~/db";
import {
  ctBlueprints,
  importBatches,
  stagedCards,
  type ImportBatchStatus,
  type StagedCardAiStatus,
} from "~/db/schema";
import {
  DEFAULT_GAME_ID,
  normalizeCondition,
  normalizeLanguage,
} from "~/lib/card-constants";
import {
  CARD_VARIANTS,
  DEFAULT_CARD_VARIANT,
  getGameConfigById,
  isVariantAllowedForGame,
  type CardVariant,
  type GameSlug,
} from "~/lib/games";
import {
  computeSlotRects,
  mapBackSlotIndex,
  type GridCalibration,
} from "~/lib/import-sheet-grid";
import {
  countBlueprintsForGame,
  findBlueprintById,
  matchBlueprintsForCard,
  type BlueprintSearchResult,
} from "~/server/blueprints";
import { detectPageSlotsWithSharp } from "~/server/card-detect";
import {
  defaultCardMediaStore,
  imageProxyUrl,
  type CardMediaStore,
} from "~/server/card-media";
import { upsertCardCopy } from "~/server/collection";
import { getGameAdapter, getGameAdapterById } from "~/server/game-adapters";
import {
  defaultVlmCardExtractor,
  type VlmCardExtractor,
} from "~/server/vlm-extractor";

export { countBlueprintsForGame };

export type CropMode = "manual" | "vlm";

export const STAGING_PAGE_SIZE = 100;

export interface IngestImportSheetResult {
  stagedCount: number;
  skippedBlankCount: number;
  stagedCardIds: string[];
}

export interface OpenImportBatchSummary {
  id: string;
  gameId: number;
  gameSlug: GameSlug | null;
  gameName: string | null;
  status: ImportBatchStatus;
  totalExpected: number;
  processedCount: number;
  createdAt: string;
}

export interface StagedCardStub {
  id: string;
  sourceFilename: string;
  slotIndex: number;
  aiStatus: StagedCardAiStatus;
}

export interface StagedCardDetail {
  id: string;
  batchId: string;
  gameId: number;
  sourceFilename: string;
  slotIndex: number;
  frontUrl: string | null;
  backUrl: string | null;
  detectedName: string | null;
  detectedSetNumber: string | null;
  detectedRarity: string | null;
  detectedLanguage: string | null;
  variant: CardVariant;
  condition: string;
  quantity: number;
  matchedBlueprintId: number | null;
  matchedBlueprint: BlueprintSearchResult | null;
  candidates: BlueprintSearchResult[];
  aiStatus: StagedCardAiStatus;
}

export interface ImportBatchDetail {
  batch: OpenImportBatchSummary;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  blockingCount: number;
  items: StagedCardStub[];
}

export interface UpdateStagedCardInput {
  detectedName?: string | null;
  detectedSetNumber?: string | null;
  detectedRarity?: string | null;
  detectedLanguage?: string | null;
  variant?: CardVariant;
  condition?: string;
  quantity?: number;
  matchedBlueprintId?: number | null;
}

export interface ImportBatchVlmDeps {
  mediaStore?: CardMediaStore;
  vlmExtractor?: VlmCardExtractor;
}

const BLANK_MAX_STDEV = 16;
const BLANK_WHITE_MEAN = 230;
const BLANK_BLACK_MEAN = 28;

// Global concurrency=1 promise queue protects single Proxmox RX 5700 GPU;
// replace with persistent job table if multi-worker scaling is ever needed.
let vlmQueue: Promise<void> = Promise.resolve();
const activeBatchIds = new Set<string>();

function runQueued<T>(task: () => Promise<T>): Promise<T> {
  const next = vlmQueue.then(task, task);
  vlmQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function isSlotBlank(cropBuffer: Buffer): Promise<boolean> {
  const stats = await sharp(cropBuffer).stats();
  const rgb = stats.channels.slice(0, 3);
  if (rgb.length === 0) return true;

  const avgMean = rgb.reduce((sum, ch) => sum + ch.mean, 0) / rgb.length;
  const maxStdev = Math.max(...rgb.map((ch) => ch.stdev));

  return (
    maxStdev <= BLANK_MAX_STDEV &&
    (avgMean >= BLANK_WHITE_MEAN || avgMean <= BLANK_BLACK_MEAN)
  );
}

function toBatchSummary(
  b: typeof importBatches.$inferSelect,
): OpenImportBatchSummary {
  const gameConfig = getGameConfigById(b.gameId);
  return {
    id: b.id,
    gameId: b.gameId,
    gameSlug: gameConfig?.slug ?? null,
    gameName: gameConfig?.name ?? null,
    status: b.status,
    totalExpected: b.totalExpected,
    processedCount: b.processedCount,
    createdAt: b.createdAt.toISOString(),
  };
}

async function prepareRotatedSheet(
  buffer: Buffer,
  calibration: GridCalibration,
  cropMode: CropMode,
  cardAspectRatio: number,
) {
  const rotated = await sharp(buffer)
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const autoRects =
    cropMode === "vlm"
      ? await detectPageSlotsWithSharp(
          rotated.data,
          rotated.info.width,
          rotated.info.height,
          calibration.padding,
          cardAspectRatio,
        )
      : null;

  return {
    data: rotated.data,
    rects:
      autoRects ??
      computeSlotRects(rotated.info.width, rotated.info.height, calibration),
  };
}

async function extractSlotCrop(
  sheetData: Buffer,
  rect: { left: number; top: number; width: number; height: number },
): Promise<Buffer> {
  return sharp(sheetData).extract(rect).toBuffer();
}

async function syncBatchProgress(
  batchId: string,
  options: { syncTotalExpected?: boolean } = {},
) {
  const [counts] = await db
    .select({
      totalCount: sql<number>`count(*)::int`,
      doneCount: sql<number>`count(*) filter (where ${stagedCards.aiStatus} <> 'pending')::int`,
      pendingCount: sql<number>`count(*) filter (where ${stagedCards.aiStatus} = 'pending')::int`,
    })
    .from(stagedCards)
    .where(eq(stagedCards.batchId, batchId));

  const totalCount = counts?.totalCount ?? 0;
  const doneCount = counts?.doneCount ?? 0;
  const pendingCount = counts?.pendingCount ?? 0;

  await db
    .update(importBatches)
    .set({
      processedCount: doneCount,
      ...(options.syncTotalExpected ? { totalExpected: totalCount } : {}),
      ...(pendingCount === 0 ? { status: "review" as const } : {}),
    })
    .where(
      and(
        eq(importBatches.id, batchId),
        ne(importBatches.status, "completed"),
      ),
    );
}

async function processSingleStagedCard(
  card: {
    id: string;
    batchId: string;
    frontS3Key: string;
    gameId: number;
  },
  mediaStore: CardMediaStore,
  vlmExtractor: VlmCardExtractor,
) {
  try {
    const frontBuffer = await mediaStore.getBuffer(card.frontS3Key);
    if (!frontBuffer) {
      throw new Error(`Missing media object for ${card.frontS3Key}`);
    }

    const adapter = getGameAdapterById(card.gameId) ?? getGameAdapter("yugioh");
    const extracted = await vlmExtractor.extract(frontBuffer, adapter);
    const match = extracted.is_empty_or_unreadable
      ? { matchedBlueprintId: null }
      : await matchBlueprintsForCard({
          setNumber: extracted.set_number,
          setCode: extracted.set_code,
          name: extracted.name,
          rarity: extracted.rarity,
          gameId: card.gameId,
        });

    await db
      .update(stagedCards)
      .set({
        detectedName: extracted.name,
        detectedSetNumber: extracted.set_number,
        detectedRarity: extracted.rarity,
        detectedLanguage: extracted.language,
        matchedBlueprintId: match.matchedBlueprintId,
        aiStatus: "done",
      })
      .where(eq(stagedCards.id, card.id));
  } catch (err) {
    console.error("VLM extraction failed for StagedCard", card.id, err);
    await db
      .update(stagedCards)
      .set({ aiStatus: "error" })
      .where(eq(stagedCards.id, card.id));
  }

  await syncBatchProgress(card.batchId);
}

export async function createImportBatch(gameId: number = DEFAULT_GAME_ID) {
  if (!getGameConfigById(gameId)) {
    throw new Error(`Unsupported gameId: ${gameId}`);
  }
  const [batch] = await db
    .insert(importBatches)
    .values({
      gameId,
      status: "processing",
      totalExpected: 0,
      processedCount: 0,
    })
    .returning();
  return batch;
}

export async function ingestImportSheet(
  params: {
    batchId: string;
    filename: string;
    frontBuffer: Buffer;
    backBuffer: Buffer | null;
    calibration: GridCalibration;
    cropMode?: CropMode;
  },
  mediaStore: CardMediaStore = defaultCardMediaStore,
): Promise<IngestImportSheetResult> {
  const cropMode = params.cropMode ?? "manual";
  const [batch] = await db
    .select({ id: importBatches.id, gameId: importBatches.gameId })
    .from(importBatches)
    .where(eq(importBatches.id, params.batchId))
    .limit(1);

  if (!batch) {
    throw new Error(`ImportBatch ${params.batchId} not found`);
  }

  const adapter = getGameAdapterById(batch.gameId) ?? getGameAdapter("yugioh");
  const frontSheet = await prepareRotatedSheet(
    params.frontBuffer,
    params.calibration,
    cropMode,
    adapter.cardAspectRatio,
  );
  const backSheet = params.backBuffer
    ? await prepareRotatedSheet(
        params.backBuffer,
        params.calibration,
        cropMode,
        adapter.cardAspectRatio,
      )
    : null;

  const mediaTx = mediaStore.begin();
  const rowsToInsert: Array<{
    id: string;
    batchId: string;
    sourceFilename: string;
    slotIndex: number;
    frontS3Key: string;
    backS3Key: string | null;
    aiStatus: "pending";
  }> = [];

  let skippedBlankCount = 0;

  try {
    for (const frontRect of frontSheet.rects) {
      const frontCrop = await extractSlotCrop(frontSheet.data, frontRect);

      if (await isSlotBlank(frontCrop)) {
        skippedBlankCount++;
        continue;
      }

      const stagedCardId = crypto.randomUUID();
      const frontKey = await mediaTx.uploadStagingScan(
        params.batchId,
        stagedCardId,
        "front",
        frontCrop,
      );

      let backKey: string | null = null;
      if (backSheet) {
        const backSlotIdx = mapBackSlotIndex(
          frontRect.slotIndex,
          params.calibration.flipMode,
        );
        const backCrop = await extractSlotCrop(
          backSheet.data,
          backSheet.rects[backSlotIdx],
        );
        backKey = await mediaTx.uploadStagingScan(
          params.batchId,
          stagedCardId,
          "back",
          backCrop,
        );
      }

      rowsToInsert.push({
        id: stagedCardId,
        batchId: params.batchId,
        sourceFilename: params.filename,
        slotIndex: frontRect.slotIndex,
        frontS3Key: frontKey,
        backS3Key: backKey,
        aiStatus: "pending",
      });
    }

    if (rowsToInsert.length > 0) {
      await db.transaction(async (tx) => {
        await tx.insert(stagedCards).values(rowsToInsert);
        await tx
          .update(importBatches)
          .set({
            totalExpected: sql`${importBatches.totalExpected} + ${rowsToInsert.length}`,
          })
          .where(eq(importBatches.id, params.batchId));
      });
    }

    await mediaTx.commit();

    return {
      stagedCount: rowsToInsert.length,
      skippedBlankCount,
      stagedCardIds: rowsToInsert.map((r) => r.id),
    };
  } catch (err) {
    await mediaTx.rollback();
    throw err;
  }
}

export function enqueueBatchVlmProcessing(
  batchId: string,
  deps: ImportBatchVlmDeps = {},
): { queued: boolean } {
  if (activeBatchIds.has(batchId)) {
    return { queued: false };
  }
  activeBatchIds.add(batchId);

  const mediaStore = deps.mediaStore ?? defaultCardMediaStore;
  const vlmExtractor = deps.vlmExtractor ?? defaultVlmCardExtractor;

  void runQueued(async () => {
    try {
      const [batch] = await db
        .select({ gameId: importBatches.gameId })
        .from(importBatches)
        .where(eq(importBatches.id, batchId))
        .limit(1);
      const gameId = batch?.gameId ?? DEFAULT_GAME_ID;

      const pending = await db
        .select({
          id: stagedCards.id,
          batchId: stagedCards.batchId,
          frontS3Key: stagedCards.frontS3Key,
        })
        .from(stagedCards)
        .where(
          and(
            eq(stagedCards.batchId, batchId),
            eq(stagedCards.aiStatus, "pending"),
          ),
        )
        .orderBy(asc(stagedCards.sourceFilename), asc(stagedCards.slotIndex));

      for (const card of pending) {
        await processSingleStagedCard(
          { ...card, gameId },
          mediaStore,
          vlmExtractor,
        );
      }

      await syncBatchProgress(batchId);
    } finally {
      activeBatchIds.delete(batchId);
    }
  });

  return { queued: true };
}

export async function retryStagedCardVlm(
  stagedCardId: string,
  deps: ImportBatchVlmDeps = {},
) {
  const [card] = await db
    .select({
      id: stagedCards.id,
      batchId: stagedCards.batchId,
      frontS3Key: stagedCards.frontS3Key,
      gameId: importBatches.gameId,
    })
    .from(stagedCards)
    .innerJoin(importBatches, eq(importBatches.id, stagedCards.batchId))
    .where(eq(stagedCards.id, stagedCardId))
    .limit(1);

  if (!card) {
    throw new Error(`StagedCard ${stagedCardId} not found`);
  }

  await db
    .update(stagedCards)
    .set({ aiStatus: "pending" })
    .where(eq(stagedCards.id, stagedCardId));

  const mediaStore = deps.mediaStore ?? defaultCardMediaStore;
  const vlmExtractor = deps.vlmExtractor ?? defaultVlmCardExtractor;

  await runQueued(() =>
    processSingleStagedCard(card, mediaStore, vlmExtractor),
  );
}

export async function listOpenImportBatches(
  gameId?: number,
): Promise<OpenImportBatchSummary[]> {
  const statusCond = inArray(importBatches.status, ["processing", "review"]);
  const rows = await db
    .select()
    .from(importBatches)
    .where(
      gameId != null ? and(statusCond, eq(importBatches.gameId, gameId)) : statusCond,
    )
    .orderBy(desc(importBatches.createdAt));

  return rows.map(toBatchSummary);
}

export async function getImportBatchDetail(
  batchId: string,
  page = 1,
  pageSize = STAGING_PAGE_SIZE,
): Promise<ImportBatchDetail | null> {
  const [batch] = await db
    .select()
    .from(importBatches)
    .where(eq(importBatches.id, batchId))
    .limit(1);

  if (!batch) return null;

  const [counts] = await db
    .select({
      totalCount: sql<number>`count(*)::int`,
      blockingCount: sql<number>`count(*) filter (where ${stagedCards.aiStatus} <> 'done')::int`,
    })
    .from(stagedCards)
    .where(eq(stagedCards.batchId, batchId));

  const totalCount = counts?.totalCount ?? 0;
  const blockingCount = counts?.blockingCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const offset = (safePage - 1) * pageSize;

  const items = await db
    .select({
      id: stagedCards.id,
      sourceFilename: stagedCards.sourceFilename,
      slotIndex: stagedCards.slotIndex,
      aiStatus: stagedCards.aiStatus,
    })
    .from(stagedCards)
    .where(eq(stagedCards.batchId, batchId))
    .orderBy(asc(stagedCards.sourceFilename), asc(stagedCards.slotIndex))
    .limit(pageSize)
    .offset(offset);

  return {
    batch: toBatchSummary(batch),
    page: safePage,
    pageSize,
    totalCount,
    totalPages,
    blockingCount,
    items,
  };
}

export async function getStagedCardDetail(
  stagedCardId: string,
): Promise<StagedCardDetail | null> {
  const [row] = await db
    .select({
      staged: stagedCards,
      gameId: importBatches.gameId,
      blueprint: {
        id: ctBlueprints.id,
        gameId: ctBlueprints.gameId,
        expansionId: ctBlueprints.expansionId,
        expansionCode: ctBlueprints.expansionCode,
        expansionName: ctBlueprints.expansionName,
        nameEn: ctBlueprints.nameEn,
        collectorNumber: ctBlueprints.collectorNumber,
        rarity: ctBlueprints.rarity,
        imageUrl: ctBlueprints.imageUrl,
      },
    })
    .from(stagedCards)
    .innerJoin(importBatches, eq(importBatches.id, stagedCards.batchId))
    .leftJoin(
      ctBlueprints,
      eq(ctBlueprints.id, stagedCards.matchedBlueprintId),
    )
    .where(eq(stagedCards.id, stagedCardId))
    .limit(1);

  if (!row) return null;
  const { staged, gameId, blueprint } = row;

  let candidates: BlueprintSearchResult[] = [];
  if (
    staged.aiStatus === "done" &&
    (staged.detectedSetNumber || staged.detectedName)
  ) {
    const match = await matchBlueprintsForCard({
      setNumber: staged.detectedSetNumber,
      name: staged.detectedName,
      rarity: staged.detectedRarity,
      gameId,
    });
    candidates = match.candidates;
  }

  return {
    id: staged.id,
    batchId: staged.batchId,
    gameId,
    sourceFilename: staged.sourceFilename,
    slotIndex: staged.slotIndex,
    frontUrl: imageProxyUrl(staged.frontS3Key),
    backUrl: imageProxyUrl(staged.backS3Key),
    detectedName: staged.detectedName,
    detectedSetNumber: staged.detectedSetNumber,
    detectedRarity: staged.detectedRarity,
    detectedLanguage: staged.detectedLanguage,
    variant: staged.variant ?? DEFAULT_CARD_VARIANT,
    condition: staged.condition,
    quantity: staged.quantity,
    matchedBlueprintId: staged.matchedBlueprintId,
    matchedBlueprint: blueprint?.id ? blueprint : null,
    candidates,
    aiStatus: staged.aiStatus,
  };
}

export async function updateStagedCard(
  stagedCardId: string,
  input: UpdateStagedCardInput,
) {
  const [existingRow] = await db
    .select({
      staged: stagedCards,
      gameId: importBatches.gameId,
    })
    .from(stagedCards)
    .innerJoin(importBatches, eq(importBatches.id, stagedCards.batchId))
    .where(eq(stagedCards.id, stagedCardId))
    .limit(1);

  if (!existingRow) {
    throw new Error("StagedCard not found");
  }
  const { staged: existing, gameId } = existingRow;

  let nextVariant: CardVariant = existing.variant ?? DEFAULT_CARD_VARIANT;
  if (input.variant !== undefined) {
    if (!(CARD_VARIANTS as readonly string[]).includes(input.variant)) {
      throw new Error(`Invalid card variant: ${String(input.variant)}`);
    }
    const gameConfig = getGameConfigById(gameId);
    if (gameConfig && !isVariantAllowedForGame(gameConfig.slug, input.variant)) {
      throw new Error(
        `Variant ${input.variant} is not supported for ${gameConfig.name}`,
      );
    }
    nextVariant = input.variant;
  }

  let matchedBlueprintId = existing.matchedBlueprintId;
  if (input.matchedBlueprintId !== undefined) {
    if (input.matchedBlueprintId === null) {
      matchedBlueprintId = null;
    } else {
      const bp = await findBlueprintById(input.matchedBlueprintId);
      if (!bp) throw new Error("Blueprint not found");
      if (bp.gameId !== gameId) {
        throw new Error("Blueprint belongs to a different game");
      }
      matchedBlueprintId = bp.id;
    }
  }

  const [updated] = await db
    .update(stagedCards)
    .set({
      detectedName:
        input.detectedName !== undefined
          ? input.detectedName?.trim() || null
          : existing.detectedName,
      detectedSetNumber:
        input.detectedSetNumber !== undefined
          ? input.detectedSetNumber?.trim() || null
          : existing.detectedSetNumber,
      detectedRarity:
        input.detectedRarity !== undefined
          ? input.detectedRarity?.trim() || null
          : existing.detectedRarity,
      detectedLanguage:
        input.detectedLanguage !== undefined
          ? normalizeLanguage(input.detectedLanguage)
          : existing.detectedLanguage,
      variant: nextVariant,
      condition:
        input.condition !== undefined
          ? normalizeCondition(input.condition)
          : existing.condition,
      quantity:
        input.quantity !== undefined
          ? Math.max(1, Math.floor(input.quantity))
          : existing.quantity,
      matchedBlueprintId,
    })
    .where(eq(stagedCards.id, stagedCardId))
    .returning();

  return updated;
}

export async function discardStagedCard(
  stagedCardId: string,
  mediaStore: CardMediaStore = defaultCardMediaStore,
) {
  const [deleted] = await db
    .delete(stagedCards)
    .where(eq(stagedCards.id, stagedCardId))
    .returning();

  if (!deleted) {
    throw new Error("StagedCard not found");
  }

  await mediaStore.deleteKeys([deleted.frontS3Key, deleted.backS3Key]);
  await syncBatchProgress(deleted.batchId, { syncTotalExpected: true });
  return deleted;
}

export async function deleteImportBatch(
  batchId: string,
  mediaStore: CardMediaStore = defaultCardMediaStore,
) {
  const cards = await db
    .select({
      frontS3Key: stagedCards.frontS3Key,
      backS3Key: stagedCards.backS3Key,
    })
    .from(stagedCards)
    .where(eq(stagedCards.batchId, batchId));

  const [deleted] = await db
    .delete(importBatches)
    .where(eq(importBatches.id, batchId))
    .returning({ id: importBatches.id });

  if (!deleted) {
    throw new Error("ImportBatch not found");
  }

  await mediaStore.deleteKeys(
    cards.flatMap((c) => [c.frontS3Key, c.backS3Key]),
  );
  return deleted;
}

export async function commitImportBatch(
  batchId: string,
  mediaStore: CardMediaStore = defaultCardMediaStore,
): Promise<{
  committedCount: number;
}> {
  const [batch] = await db
    .select()
    .from(importBatches)
    .where(eq(importBatches.id, batchId))
    .limit(1);

  if (!batch) {
    throw new Error("ImportBatch not found");
  }
  if (batch.status === "completed") {
    throw new Error("ImportBatch is already completed");
  }

  const rows = await db
    .select()
    .from(stagedCards)
    .where(eq(stagedCards.batchId, batchId))
    .orderBy(asc(stagedCards.sourceFilename), asc(stagedCards.slotIndex));

  const blocking = rows.filter((r) => r.aiStatus !== "done");
  if (blocking.length > 0) {
    throw new Error(
      `Cannot commit while ${blocking.length} StagedCard entries are pending or errored`,
    );
  }

  const mediaTx = mediaStore.begin();

  try {
    await db.transaction(async (tx) => {
      for (const staged of rows) {
        if (
          staged.matchedBlueprintId == null &&
          !staged.detectedName?.trim()
        ) {
          throw new Error(
            `StagedCard ${staged.sourceFilename} #${staged.slotIndex + 1} is missing a card name`,
          );
        }
        if (
          staged.matchedBlueprintId == null &&
          !staged.detectedSetNumber?.trim()
        ) {
          throw new Error(
            `StagedCard ${staged.detectedName?.trim()} is missing a set number (or link a Blueprint)`,
          );
        }

        const { blueprint, language } = await upsertCardCopy(
          {
            gameId: batch.gameId,
            blueprintId: staged.matchedBlueprintId,
            name: staged.detectedName ?? undefined,
            setNumber: staged.detectedSetNumber ?? undefined,
            rarity: staged.detectedRarity ?? undefined,
            condition: staged.condition,
            language: staged.detectedLanguage ?? undefined,
            variant: staged.variant ?? DEFAULT_CARD_VARIANT,
            quantity: staged.quantity,
            frontStagingKey: staged.frontS3Key,
            backStagingKey: staged.backS3Key,
          },
          { tx, mediaTx, mediaStore },
        );

        if (blueprint && staged.detectedName?.trim()) {
          const localizedPatch = JSON.stringify({
            [language]: staged.detectedName.trim(),
          });
          await tx
            .update(ctBlueprints)
            .set({
              localizedNames: sql`${ctBlueprints.localizedNames} || ${localizedPatch}::jsonb`,
            })
            .where(eq(ctBlueprints.id, blueprint.id));
        }
      }

      await tx
        .update(importBatches)
        .set({ status: "completed" })
        .where(eq(importBatches.id, batchId));
    });

    await mediaTx.commit();
  } catch (err) {
    await mediaTx.rollback();
    throw err;
  }

  return { committedCount: rows.length };
}
