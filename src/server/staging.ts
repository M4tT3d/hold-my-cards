import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  cardCopies,
  ctBlueprints,
  games,
  importBatches,
  stagedCards,
  type ImportBatchStatus,
  type StagedCardAiStatus,
} from "~/db/schema";
import { DEFAULT_GAME_ID, DEFAULT_GAME_NAME } from "~/lib/contants";
import { cardKey, copyObject, imageProxyUrl } from "~/lib/s3";
import {
  findBlueprintById,
  matchBlueprintsForCard,
  type BlueprintSearchResult,
} from "~/server/blueprints";
import {
  buildCardCopyMatchWhere,
  normalizeCondition,
  normalizeLanguage,
  upsertCardRow,
} from "~/server/collection";
import { deleteS3Keys } from "~/server/media";

export interface OpenImportBatchSummary {
  id: string;
  status: ImportBatchStatus;
  totalExpected: number;
  processedCount: number;
  createdAt: string;
}

export const STAGING_PAGE_SIZE = 100;

export interface StagedCardStub {
  id: string;
  sourceFilename: string;
  slotIndex: number;
  aiStatus: StagedCardAiStatus;
}

export interface StagedCardDetail {
  id: string;
  batchId: string;
  sourceFilename: string;
  slotIndex: number;
  frontUrl: string | null;
  backUrl: string | null;
  detectedName: string | null;
  detectedSetNumber: string | null;
  detectedRarity: string | null;
  detectedLanguage: string | null;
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

export async function listOpenImportBatches(): Promise<
  OpenImportBatchSummary[]
> {
  const rows = await db
    .select()
    .from(importBatches)
    .where(inArray(importBatches.status, ["processing", "review"]))
    .orderBy(desc(importBatches.createdAt));

  return rows.map((b) => ({
    ...b,
    createdAt: b.createdAt.toISOString(),
  }));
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
    batch: {
      ...batch,
      createdAt: batch.createdAt.toISOString(),
    },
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
    .leftJoin(
      ctBlueprints,
      eq(ctBlueprints.id, stagedCards.matchedBlueprintId),
    )
    .where(eq(stagedCards.id, stagedCardId))
    .limit(1);

  if (!row) return null;
  const { staged, blueprint } = row;

  let candidates: BlueprintSearchResult[] = [];
  if (
    staged.aiStatus === "done" &&
    (staged.detectedSetNumber || staged.detectedName)
  ) {
    const match = await matchBlueprintsForCard({
      setNumber: staged.detectedSetNumber,
      name: staged.detectedName,
      rarity: staged.detectedRarity,
    });
    candidates = match.candidates;
  }

  return {
    id: staged.id,
    batchId: staged.batchId,
    sourceFilename: staged.sourceFilename,
    slotIndex: staged.slotIndex,
    frontUrl: imageProxyUrl(staged.frontS3Key),
    backUrl: imageProxyUrl(staged.backS3Key),
    detectedName: staged.detectedName,
    detectedSetNumber: staged.detectedSetNumber,
    detectedRarity: staged.detectedRarity,
    detectedLanguage: staged.detectedLanguage,
    condition: staged.condition,
    quantity: staged.quantity,
    matchedBlueprintId: staged.matchedBlueprintId,
    matchedBlueprint: blueprint?.id ? blueprint : null,
    candidates,
    aiStatus: staged.aiStatus,
  };
}

export interface UpdateStagedCardInput {
  detectedName?: string | null;
  detectedSetNumber?: string | null;
  detectedRarity?: string | null;
  detectedLanguage?: string | null;
  condition?: string;
  quantity?: number;
  matchedBlueprintId?: number | null;
}

export async function updateStagedCard(
  stagedCardId: string,
  input: UpdateStagedCardInput,
) {
  const [existing] = await db
    .select()
    .from(stagedCards)
    .where(eq(stagedCards.id, stagedCardId))
    .limit(1);

  if (!existing) {
    throw new Error("StagedCard not found");
  }

  let matchedBlueprintId = existing.matchedBlueprintId;
  if (input.matchedBlueprintId !== undefined) {
    if (input.matchedBlueprintId === null) {
      matchedBlueprintId = null;
    } else {
      const bp = await findBlueprintById(input.matchedBlueprintId);
      if (!bp) throw new Error("Blueprint not found");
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

export async function discardStagedCard(stagedCardId: string) {
  const [deleted] = await db
    .delete(stagedCards)
    .where(eq(stagedCards.id, stagedCardId))
    .returning();

  if (!deleted) {
    throw new Error("StagedCard not found");
  }

  await deleteS3Keys([deleted.frontS3Key, deleted.backS3Key]);

  const [counts] = await db
    .select({
      totalCount: sql<number>`count(*)::int`,
      doneCount: sql<number>`count(*) filter (where ${stagedCards.aiStatus} <> 'pending')::int`,
      pendingCount: sql<number>`count(*) filter (where ${stagedCards.aiStatus} = 'pending')::int`,
    })
    .from(stagedCards)
    .where(eq(stagedCards.batchId, deleted.batchId));

  const totalCount = counts?.totalCount ?? 0;
  const doneCount = counts?.doneCount ?? 0;
  const pendingCount = counts?.pendingCount ?? 0;

  await db
    .update(importBatches)
    .set({
      totalExpected: totalCount,
      processedCount: doneCount,
      ...(pendingCount === 0 ? { status: "review" as const } : {}),
    })
    .where(eq(importBatches.id, deleted.batchId));

  return deleted;
}

export async function deleteImportBatch(batchId: string) {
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

  await deleteS3Keys(cards.flatMap((c) => [c.frontS3Key, c.backS3Key]));
  return deleted;
}

export async function commitImportBatch(batchId: string): Promise<{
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

  const copiedKeys: string[] = [];
  const stagingKeysToDelete: string[] = [];
  const supersededKeys: string[] = [];

  try {
    await db.transaction(async (tx) => {
      for (const staged of rows) {
        const blueprint =
          staged.matchedBlueprintId != null
            ? await findBlueprintById(staged.matchedBlueprintId)
            : null;

        const gameId = blueprint?.gameId ?? DEFAULT_GAME_ID;
        const cardName = (
          blueprint?.nameEn ??
          staged.detectedName ??
          ""
        ).trim();
        const setNumber = (
          blueprint
            ? `${blueprint.expansionCode.toUpperCase()}-${blueprint.collectorNumber}`
            : (staged.detectedSetNumber ?? "")
        ).trim();
        const rarity =
          (blueprint?.rarity ?? staged.detectedRarity ?? "").trim() || "Common";
        const condition = normalizeCondition(staged.condition);
        const language = normalizeLanguage(staged.detectedLanguage);
        const quantity = Math.max(1, staged.quantity);

        if (!cardName) {
          throw new Error(
            `StagedCard ${staged.sourceFilename} #${staged.slotIndex + 1} is missing a card name`,
          );
        }
        if (!blueprint && !setNumber) {
          throw new Error(
            `StagedCard ${cardName} is missing a set number (or link a Blueprint)`,
          );
        }

        await tx
          .insert(games)
          .values({ id: gameId, name: DEFAULT_GAME_NAME })
          .onConflictDoNothing({ target: games.id });

        const card = await upsertCardRow(tx, gameId, cardName);

        const scanUuid = crypto.randomUUID();
        let nextFrontKey: string | null = null;
        if (staged.frontS3Key) {
          nextFrontKey = await copyObject(
            staged.frontS3Key,
            cardKey(card.id, scanUuid, "front"),
          );
          copiedKeys.push(nextFrontKey);
          stagingKeysToDelete.push(staged.frontS3Key);
        }
        let nextBackKey: string | null = null;
        if (staged.backS3Key) {
          nextBackKey = await copyObject(
            staged.backS3Key,
            cardKey(card.id, scanUuid, "back"),
          );
          copiedKeys.push(nextBackKey);
          stagingKeysToDelete.push(staged.backS3Key);
        }

        const [existingCopy] = await tx
          .select()
          .from(cardCopies)
          .where(
            buildCardCopyMatchWhere({
              blueprintId: blueprint?.id ?? null,
              cardId: card.id,
              setNumber,
              rarity,
              condition,
              language,
            }),
          )
          .limit(1);

        if (existingCopy) {
          if (nextFrontKey && existingCopy.frontS3Key) {
            supersededKeys.push(existingCopy.frontS3Key);
          }
          if (nextBackKey && existingCopy.backS3Key) {
            supersededKeys.push(existingCopy.backS3Key);
          }

          await tx
            .update(cardCopies)
            .set({
              quantity: existingCopy.quantity + quantity,
              frontS3Key: nextFrontKey ?? existingCopy.frontS3Key,
              backS3Key: nextBackKey ?? existingCopy.backS3Key,
            })
            .where(eq(cardCopies.id, existingCopy.id));
        } else {
          await tx.insert(cardCopies).values({
            cardId: card.id,
            blueprintId: blueprint?.id ?? null,
            setNumber,
            rarity,
            condition,
            language,
            quantity,
            frontS3Key: nextFrontKey,
            backS3Key: nextBackKey,
          });
        }

        if (blueprint && staged.detectedName && staged.detectedName.trim()) {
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
        .where(and(eq(importBatches.id, batchId)));
    });
  } catch (err) {
    await deleteS3Keys(copiedKeys);
    throw err;
  }

  await deleteS3Keys([...stagingKeysToDelete, ...supersededKeys]);
  return { committedCount: rows.length };
}
