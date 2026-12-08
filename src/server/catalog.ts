import { sql } from "drizzle-orm";
import { db } from "~/db";
import { ctBlueprints, games } from "~/db/schema";
import { cardTraderFetch } from "./cardtrader";

interface CtGame {
  id: number;
  name: string;
}

interface CtCategory {
  id: number;
  name: string;
  game_id: number;
}

interface CtExpansion {
  id: number;
  game_id: number;
  code: string;
  name: string;
}

interface CtBlueprint {
  id: number;
  name: string;
  game_id: number;
  version: string | null;
  category_id: number;
  expansion_id: number;
  image_url?: string | null;
  fixed_properties?: Record<string, unknown> | null;
}

export interface CatalogSyncProgress {
  expansionIndex: number;
  totalExpansions: number;
  expansionCode: string;
  blueprintsUpserted: number;
}

export interface CatalogSyncResult {
  gameId: number;
  gameName: string;
  categoryId: number;
  expansionsProcessed: number;
  blueprintsUpserted: number;
  durationMs: number;
}

const UPSERT_CHUNK_SIZE = 500;

function pickStringProperty(
  props: Record<string, unknown> | null | undefined,
  keys: string[],
): string {
  if (!props) return "";
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === "number") {
      return String(val);
    }
  }
  return "";
}

async function fetchArray<T>(path: string): Promise<T[]> {
  const payload = await cardTraderFetch<T[] | { array: T[] }>(path);
  return Array.isArray(payload) ? payload : payload.array;
}

export async function syncCardTraderCatalog(options?: {
  onProgress?: (progress: CatalogSyncProgress) => void;
}): Promise<CatalogSyncResult> {
  const startedAt = Date.now();

  const allGames = await fetchArray<CtGame>("/games");
  const ygoGame = allGames.find(({ name }) => {
    const lower = name.toLowerCase();
    return (
      lower === "yu-gi-oh!" ||
      lower.includes("yu-gi-oh") ||
      lower.includes("yugioh")
    );
  });

  if (!ygoGame) {
    throw new Error("Could not find Yu-Gi-Oh! in CardTrader /games response");
  }

  await db
    .insert(games)
    .values({ id: ygoGame.id, name: ygoGame.name })
    .onConflictDoUpdate({
      target: games.id,
      set: { name: ygoGame.name },
    });

  const categories = await fetchArray<CtCategory>(
    `/categories?game_id=${ygoGame.id}`,
  );
  const singleCardsCategory = categories.find((c) => {
    const lower = c.name.toLowerCase();
    return (
      c.game_id === ygoGame.id &&
      (lower === "single cards" ||
        lower === "yu-gi-oh! singles" ||
        lower.includes("single"))
    );
  });

  if (!singleCardsCategory) {
    throw new Error(
      `Could not find Single Cards category for game ${ygoGame.id}`,
    );
  }

  const allExpansions = await fetchArray<CtExpansion>("/expansions");
  const ygoExpansions = allExpansions.filter((e) => e.game_id === ygoGame.id);

  let blueprintsUpserted = 0;

  for (let i = 0; i < ygoExpansions.length; i++) {
    const expansion = ygoExpansions[i];
    const exported = await fetchArray<CtBlueprint>(
      `/blueprints/export?expansion_id=${expansion.id}`,
    );

    const singleCardRows = exported
      .filter(
        (bp) =>
          bp.game_id === ygoGame.id &&
          bp.category_id === singleCardsCategory.id,
      )
      .map((bp) => ({
        id: bp.id,
        gameId: ygoGame.id,
        expansionId: expansion.id,
        expansionCode: expansion.code,
        expansionName: expansion.name,
        name: bp.name,
        version: bp.version,
        collectorNumber: pickStringProperty(bp.fixed_properties, [
          "collector_number",
        ]),
        rarity: pickStringProperty(bp.fixed_properties, [
          "yugioh_rarity",
          "rarity",
        ]),
        imageUrl: bp.image_url ?? null,
      }));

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
            name: sql`excluded.name`,
            collectorNumber: sql`excluded.collector_number`,
            rarity: sql`excluded.rarity`,
            imageUrl: sql`excluded.image_url`,
          },
        });
    }

    blueprintsUpserted += singleCardRows.length;
    options?.onProgress?.({
      expansionIndex: i + 1,
      totalExpansions: ygoExpansions.length,
      expansionCode: expansion.code,
      blueprintsUpserted,
    });
  }

  return {
    gameId: ygoGame.id,
    gameName: ygoGame.name,
    categoryId: singleCardsCategory.id,
    expansionsProcessed: ygoExpansions.length,
    blueprintsUpserted,
    durationMs: Date.now() - startedAt,
  };
}
