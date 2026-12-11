import { asc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "~/db";
import { ctBlueprints } from "~/db/schema";

export interface BlueprintSearchResult {
  id: number;
  gameId: number;
  expansionId: number;
  expansionCode: string;
  expansionName: string;
  nameEn: string;
  collectorNumber: string;
  rarity: string;
  imageUrl: string | null;
}

const blueprintSummaryColumns = {
  id: ctBlueprints.id,
  gameId: ctBlueprints.gameId,
  expansionId: ctBlueprints.expansionId,
  expansionCode: ctBlueprints.expansionCode,
  expansionName: ctBlueprints.expansionName,
  nameEn: ctBlueprints.nameEn,
  collectorNumber: ctBlueprints.collectorNumber,
  rarity: ctBlueprints.rarity,
  imageUrl: ctBlueprints.imageUrl,
};

export async function findBlueprintById(
  id: number,
): Promise<BlueprintSearchResult | null> {
  const [found] = await db
    .select(blueprintSummaryColumns)
    .from(ctBlueprints)
    .where(eq(ctBlueprints.id, id))
    .limit(1);
  return found ?? null;
}

export async function searchBlueprints(
  query: string,
  limit = 25,
): Promise<BlueprintSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const pattern = `%${q}%`;

  return db
    .select(blueprintSummaryColumns)
    .from(ctBlueprints)
    .where(
      or(
        ilike(ctBlueprints.nameEn, pattern),
        sql`${ctBlueprints.localizedNames}::text ILIKE ${pattern}`,
        ilike(ctBlueprints.collectorNumber, pattern),
        ilike(ctBlueprints.expansionCode, pattern),
      ),
    )
    .orderBy(asc(ctBlueprints.nameEn), asc(ctBlueprints.expansionCode))
    .limit(Math.min(Math.max(limit, 1), 50));
}
