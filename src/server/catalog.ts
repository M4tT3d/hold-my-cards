import { eq, sql } from "drizzle-orm";
import { db } from "~/db";
import { ctBlueprints, games } from "~/db/schema";
import { CURATED_GAMES, type GameSlug } from "~/lib/games";
import {
  defaultCardTraderClient,
  type CardTraderClient,
  type CtBlueprint,
  type CtExpansion,
} from "./cardtrader";
import {
  extractBlueprintRarity,
  getGameAdapter,
  type GameAdapter,
} from "./game-adapters";
import { defaultTcgdexLocalizationClient } from "./tcgdex";
import {
  defaultYgoLocalizationClient,
  type ItalianLocalizationIndex,
  type YgoLocalizationClient,
} from "./ygoprodeck";

export type SyncMode = "incremental" | "full";
export type SyncJobStatus = "running" | "completed" | "error";

export interface CatalogSyncProgress {
  expansionIndex: number;
  totalExpansions: number;
  expansionCode: string;
  blueprintsUpserted: number;
}

export interface CatalogSyncResult {
  gameId: number;
  gameSlug: GameSlug;
  gameName: string;
  categoryId: number;
  mode: SyncMode;
  expansionsProcessed: number;
  blueprintsUpserted: number;
  durationMs: number;
}

export interface SyncJobState {
  gameSlug: GameSlug;
  mode: SyncMode;
  status: SyncJobStatus;
  expansionIndex: number;
  totalExpansions: number;
  expansionCode: string;
  blueprintsUpserted: number;
  startedAt: string;
  finishedAt?: string;
  error?: string;
}

export interface GameCatalogStatus {
  slug: GameSlug;
  name: string;
  gameId: number;
  blueprintCount: number;
  singleCardsCategoryId: number | null;
  lastSyncedAt: string | null;
  job: SyncJobState | null;
}

export interface SyncCatalogOptions {
  gameSlug?: GameSlug;
  mode?: SyncMode;
  onProgress?: (progress: CatalogSyncProgress) => void;
  cardTrader?: CardTraderClient;
  localization?: YgoLocalizationClient;
}

const UPSERT_CHUNK_SIZE = 600;

const activeSyncPromises = new Map<GameSlug, Promise<CatalogSyncResult>>();
const syncJobs = new Map<GameSlug, SyncJobState>();

function getLocalizationClient(
  slug: GameSlug,
  override?: YgoLocalizationClient,
): YgoLocalizationClient | undefined {
  if (override) return override;
  if (slug === "yugioh") return defaultYgoLocalizationClient;
  if (slug === "pokemon") return defaultTcgdexLocalizationClient;
  return undefined;
}

function pickCollectorNumber(
  props: Record<string, unknown> | null | undefined,
): string {
  if (!props) return "";
  const val = props.collector_number;
  if (typeof val === "string") return val.trim();
  if (typeof val === "number") return String(val);
  return "";
}

export function normalizeBlueprintRow(
  bp: CtBlueprint,
  expansion: CtExpansion,
  adapter: GameAdapter,
  localizationIndex?: ItalianLocalizationIndex,
) {
  const collectorNumber = pickCollectorNumber(bp.fixed_properties);
  const itName = localizationIndex?.lookup(
    expansion.code,
    collectorNumber,
    bp.name,
    expansion.name,
  );

  return {
    id: bp.id,
    gameId: adapter.ctGameId,
    expansionId: expansion.id,
    expansionCode: expansion.code,
    expansionName: expansion.name,
    nameEn: bp.name,
    version: bp.version,
    collectorNumber,
    rarity: extractBlueprintRarity(bp.fixed_properties, adapter),
    imageUrl: bp.image_url ?? null,
    localizedNames: itName ? { it: itName } : undefined,
  };
}

async function resolveSyncMode(
  gameId: number,
  requested?: SyncMode,
): Promise<SyncMode> {
  if (requested) return requested;
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(ctBlueprints)
    .where(eq(ctBlueprints.gameId, gameId));
  return (row?.count ?? 0) > 0 ? "incremental" : "full";
}

function updateJob(
  slug: GameSlug,
  patch: Partial<SyncJobState>,
): SyncJobState | undefined {
  const current = syncJobs.get(slug);
  if (!current) return undefined;
  const next = { ...current, ...patch };
  syncJobs.set(slug, next);
  return next;
}

async function runCardTraderCatalogSync(
  gameSlug: GameSlug,
  mode: SyncMode,
  options?: SyncCatalogOptions,
): Promise<CatalogSyncResult> {
  const startedAt = Date.now();
  const adapter = getGameAdapter(gameSlug);
  const cardTrader = options?.cardTrader ?? defaultCardTraderClient;
  const localizationClient = getLocalizationClient(
    gameSlug,
    options?.localization,
  );

  const allGames = await cardTrader.listGames();
  const ctGame = allGames.find((g) => adapter.matchesCtGame(g));
  if (!ctGame) {
    throw new Error(
      `Could not find ${adapter.name} in CardTrader /games response`,
    );
  }

  const categories = await cardTrader.listCategories(ctGame.id);
  const singleCardsCategory = categories.find(
    (c) => c.game_id === ctGame.id && adapter.matchesCtCategory(c),
  );
  if (!singleCardsCategory) {
    throw new Error(
      `Could not find Single Cards category for ${adapter.name} (${ctGame.id})`,
    );
  }

  await db
    .insert(games)
    .values({
      id: ctGame.id,
      name: ctGame.name,
      slug: adapter.slug,
      singleCardsCategoryId: singleCardsCategory.id,
    })
    .onConflictDoUpdate({
      target: games.id,
      set: {
        name: ctGame.name,
        slug: adapter.slug,
        singleCardsCategoryId: singleCardsCategory.id,
      },
    });

  const [allExpansions, localizationIndex] = await Promise.all([
    cardTrader.listExpansions(),
    localizationClient
      ? localizationClient.fetchItalianLocalizationIndex()
      : Promise.resolve(undefined),
  ]);

  let targetExpansions = allExpansions.filter((e) => e.game_id === ctGame.id);

  if (mode === "incremental") {
    const existingRows = await db
      .selectDistinct({ expansionId: ctBlueprints.expansionId })
      .from(ctBlueprints)
      .where(eq(ctBlueprints.gameId, ctGame.id));
    const existingIds = new Set(existingRows.map((r) => r.expansionId));
    targetExpansions = targetExpansions.filter((e) => !existingIds.has(e.id));
  }

  updateJob(gameSlug, { totalExpansions: targetExpansions.length });

  const resolvedAdapter: GameAdapter =
    ctGame.id === adapter.ctGameId
      ? adapter
      : { ...adapter, ctGameId: ctGame.id };

  let blueprintsUpserted = 0;

  for (let i = 0; i < targetExpansions.length; i++) {
    const expansion = targetExpansions[i];
    const exported = await cardTrader.exportBlueprints(expansion.id);

    const singleCardRows = exported
      .filter(
        (bp) =>
          bp.game_id === ctGame.id &&
          bp.category_id === singleCardsCategory.id,
      )
      .map((bp) =>
        normalizeBlueprintRow(
          bp,
          expansion,
          resolvedAdapter,
          localizationIndex,
        ),
      );

    for (
      let offset = 0;
      offset < singleCardRows.length;
      offset += UPSERT_CHUNK_SIZE
    ) {
      const chunk = singleCardRows.slice(offset, offset + UPSERT_CHUNK_SIZE);
      await db
        .insert(ctBlueprints)
        .values(chunk)
        .onConflictDoUpdate({
          target: ctBlueprints.id,
          set: {
            gameId: sql`excluded.game_id`,
            expansionId: sql`excluded.expansion_id`,
            expansionCode: sql`excluded.expansion_code`,
            expansionName: sql`excluded.expansion_name`,
            nameEn: sql`excluded.name_en`,
            version: sql`excluded.version`,
            collectorNumber: sql`excluded.collector_number`,
            rarity: sql`excluded.rarity`,
            imageUrl: sql`excluded.image_url`,
            localizedNames: sql`excluded.localized_names`,
          },
        });
    }

    blueprintsUpserted += singleCardRows.length;
    const progress: CatalogSyncProgress = {
      expansionIndex: i + 1,
      totalExpansions: targetExpansions.length,
      expansionCode: expansion.code,
      blueprintsUpserted,
    };
    updateJob(gameSlug, progress);
    options?.onProgress?.(progress);
  }

  await db
    .update(games)
    .set({ lastSyncedAt: new Date() })
    .where(eq(games.id, ctGame.id));

  return {
    gameId: ctGame.id,
    gameSlug,
    gameName: ctGame.name,
    categoryId: singleCardsCategory.id,
    mode,
    expansionsProcessed: targetExpansions.length,
    blueprintsUpserted,
    durationMs: Date.now() - startedAt,
  };
}

function launchSyncJob(
  gameSlug: GameSlug,
  mode: SyncMode,
  options?: SyncCatalogOptions,
): Promise<CatalogSyncResult> {
  const existing = activeSyncPromises.get(gameSlug);
  if (existing) return existing;

  syncJobs.set(gameSlug, {
    gameSlug,
    mode,
    status: "running",
    expansionIndex: 0,
    totalExpansions: 0,
    expansionCode: "",
    blueprintsUpserted: 0,
    startedAt: new Date().toISOString(),
  });

  const promise = runCardTraderCatalogSync(gameSlug, mode, options)
    .then((result) => {
      updateJob(gameSlug, {
        status: "completed",
        finishedAt: new Date().toISOString(),
      });
      return result;
    })
    .catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      updateJob(gameSlug, {
        status: "error",
        error: message,
        finishedAt: new Date().toISOString(),
      });
      throw err;
    })
    .finally(() => {
      activeSyncPromises.delete(gameSlug);
    });

  activeSyncPromises.set(gameSlug, promise);
  return promise;
}

/** Starts a non-blocking per-game catalog sync and returns its initial job state. */
export async function startCatalogSync(
  gameSlug: GameSlug,
  options?: Omit<SyncCatalogOptions, "gameSlug">,
): Promise<SyncJobState> {
  const existing = syncJobs.get(gameSlug);
  if (activeSyncPromises.has(gameSlug) && existing) {
    return existing;
  }

  const adapter = getGameAdapter(gameSlug);
  const mode = await resolveSyncMode(adapter.ctGameId, options?.mode);
  const promise = launchSyncJob(gameSlug, mode, options);
  // Prevent unhandled rejection when caller does not await the background job.
  promise.catch((err) => {
    console.error(`Catalog sync failed for ${gameSlug}:`, err);
  });

  return syncJobs.get(gameSlug)!;
}

/** Blocking per-game sync helper (used by CLI scripts). */
export async function syncCardTraderCatalog(
  options?: SyncCatalogOptions,
): Promise<CatalogSyncResult> {
  const gameSlug = options?.gameSlug ?? "yugioh";
  const adapter = getGameAdapter(gameSlug);
  const mode = await resolveSyncMode(adapter.ctGameId, options?.mode);
  return launchSyncJob(gameSlug, mode, options);
}

/** Returns per-game blueprint counts, sync timestamps, and active/recent job states. */
export async function getCatalogSyncStatus(): Promise<GameCatalogStatus[]> {
  const [gameRows, countRows] = await Promise.all([
    db
      .select({
        id: games.id,
        slug: games.slug,
        singleCardsCategoryId: games.singleCardsCategoryId,
        lastSyncedAt: games.lastSyncedAt,
      })
      .from(games),
    db
      .select({
        gameId: ctBlueprints.gameId,
        count: sql<number>`count(*)::int`,
      })
      .from(ctBlueprints)
      .groupBy(ctBlueprints.gameId),
  ]);

  const gameBySlug = new Map(gameRows.map((r) => [r.slug, r]));
  const countByGameId = new Map(countRows.map((r) => [r.gameId, r.count]));

  return CURATED_GAMES.map((config) => {
    const row = gameBySlug.get(config.slug);
    const gameId = row?.id ?? config.ctGameId;
    return {
      slug: config.slug,
      name: config.name,
      gameId,
      blueprintCount: countByGameId.get(gameId) ?? 0,
      singleCardsCategoryId: row?.singleCardsCategoryId ?? null,
      lastSyncedAt: row?.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
      job: syncJobs.get(config.slug) ?? null,
    };
  });
}
