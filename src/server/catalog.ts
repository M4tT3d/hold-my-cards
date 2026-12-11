import { sql } from "drizzle-orm";
import { db } from "~/db";
import { ctBlueprints, games } from "~/db/schema";
import { cardTraderFetch } from "./cardtrader";
import axios from "redaxios";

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

const UPSERT_CHUNK_SIZE = 600;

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

  let itCardsPool: {
    name: string;
    nameEn: string;
    cardSets: {
      expansionCode: string;
      collectorNumber: string;
    }[];
  }[] = [];
  const ygoProDeckCardsPoolRes = await axios.get<{
    data: {
      name: string;
      name_en: string;
      card_sets?: {
        set_code: string;
      }[];
    }[];
  }>("https://db.ygoprodeck.com/api/v7/cardinfo.php", {
    params: {
      language: "it",
    },
  });
  if (ygoProDeckCardsPoolRes.status === 200) {
    itCardsPool = ygoProDeckCardsPoolRes.data.data
      .map((card) => {
        if (!card.card_sets) return undefined;

        const cardSets = card.card_sets.reduce(
          (acc, curr) => {
            const [expansionCode, langAndNumber] = curr.set_code.split("-");
            acc.push({
              expansionCode: expansionCode.toLowerCase(),
              collectorNumber: langAndNumber?.slice(2).toLowerCase() ?? "",
            });
            return acc;
          },
          new Array<{
            expansionCode: string;
            collectorNumber: string;
          }>(),
        );
        return {
          name: card.name,
          nameEn: card.name_en,
          cardSets,
        };
      })
      .filter((card) => card !== undefined);
  }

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
      .map((bp) => {
        const collectorNumber = pickStringProperty(bp.fixed_properties, [
          "collector_number",
        ]);
        const itName = itCardsPool.find(
          (card) =>
            card.cardSets.find(
              ({ collectorNumber: cNumber, expansionCode }) =>
                cNumber === collectorNumber &&
                expansionCode === expansion.code.toLowerCase(),
            ) || card.nameEn.toLowerCase() === bp.name.toLowerCase(),
        )?.name;

        return {
          id: bp.id,
          gameId: ygoGame.id,
          expansionId: expansion.id,
          expansionCode: expansion.code,
          expansionName: expansion.name,
          nameEn: bp.name,
          version: bp.version,
          collectorNumber,
          rarity: pickStringProperty(bp.fixed_properties, [
            "yugioh_rarity",
            "rarity",
          ]),
          imageUrl: bp.image_url ?? null,
          localizedNames: itName ? { it: itName } : undefined,
        };
      });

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
