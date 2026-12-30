import { sql } from "drizzle-orm";
import { db } from "~/db";
import { ctBlueprints, games } from "~/db/schema";
import {
  defaultCardTraderClient,
  type CardTraderClient,
  type CtBlueprint,
  type CtExpansion,
} from "./cardtrader";
import {
  defaultYgoLocalizationClient,
  type ItalianLocalizationIndex,
  type YgoLocalizationClient,
} from "./ygoprodeck";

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

export interface SyncCatalogOptions {
  onProgress?: (progress: CatalogSyncProgress) => void;
  cardTrader?: CardTraderClient;
  localization?: YgoLocalizationClient;
}

const UPSERT_CHUNK_SIZE = 600;

let inFlightSync: Promise<CatalogSyncResult> | null = null;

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

export function normalizeBlueprintRow(
  bp: CtBlueprint,
  expansion: CtExpansion,
  gameId: number,
  localizationIndex: ItalianLocalizationIndex,
) {
  const collectorNumber = pickStringProperty(bp.fixed_properties, [
    "collector_number",
  ]);
  const itName = localizationIndex.lookup(
    expansion.code,
    collectorNumber,
    bp.name,
  );

  return {
    id: bp.id,
    gameId,
    expansionId: expansion.id,
    expansionCode: expansion.code,
    expansionName: expansion.name,
    nameEn: bp.name,
    version: bp.version,
    collectorNumber,
    rarity: pickStringProperty(bp.fixed_properties, ["yugioh_rarity", "rarity"]),
    imageUrl: bp.image_url ?? null,
    localizedNames: itName ? { it: itName } : undefined,
  };
}

async function runCardTraderCatalogSync(
  options?: SyncCatalogOptions,
): Promise<CatalogSyncResult> {
  const startedAt = Date.now();
  const cardTrader = options?.cardTrader ?? defaultCardTraderClient;
  const localization = options?.localization ?? defaultYgoLocalizationClient;

  const allGames = await cardTrader.listGames();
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
    .values({ id: ygoGame.id, name: ygoGame.name, slug: "yugioh" })
    .onConflictDoUpdate({
      target: games.id,
      set: { name: ygoGame.name },
    });

  const categories = await cardTrader.listCategories(ygoGame.id);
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

  const [allExpansions, localizationIndex] = await Promise.all([
    cardTrader.listExpansions(),
    localization.fetchItalianLocalizationIndex(),
  ]);
  const ygoExpansions = allExpansions.filter((e) => e.game_id === ygoGame.id);

  let blueprintsUpserted = 0;

  for (let i = 0; i < ygoExpansions.length; i++) {
    const expansion = ygoExpansions[i];
    const exported = await cardTrader.exportBlueprints(expansion.id);

    const singleCardRows = exported
      .filter(
        (bp) =>
          bp.game_id === ygoGame.id &&
          bp.category_id === singleCardsCategory.id,
      )
      .map((bp) =>
        normalizeBlueprintRow(bp, expansion, ygoGame.id, localizationIndex),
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

export async function syncCardTraderCatalog(
  options?: SyncCatalogOptions,
): Promise<CatalogSyncResult> {
  if (!inFlightSync) {
    inFlightSync = runCardTraderCatalogSync(options).finally(() => {
      inFlightSync = null;
    });
  }
  return inFlightSync;
}
