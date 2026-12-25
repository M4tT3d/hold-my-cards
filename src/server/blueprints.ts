import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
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

export interface NormalizedSetNumber {
  expansionCode: string;
  cardNumber: string;
}

export function normalizeSetNumber(
  raw: string | null | undefined,
): NormalizedSetNumber | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s*-\s*/, "-").replace(/\s+/g, "");
  const match = cleaned.match(/^([a-z0-9]+)-([a-z]{0,2})(\d+[a-z0-9]*)$/i);
  if (!match) return null;
  return {
    expansionCode: match[1].toLowerCase(),
    cardNumber: match[3].toLowerCase(),
  };
}

export interface BlueprintMatchResult {
  matchedBlueprintId: number | null;
  candidates: BlueprintSearchResult[];
  needsDisambiguation: boolean;
}

export async function matchBlueprintsForCard(params: {
  setNumber?: string | null;
  name?: string | null;
  rarity?: string | null;
}): Promise<BlueprintMatchResult> {
  const parsed = normalizeSetNumber(params.setNumber);
  let candidates: BlueprintSearchResult[] = [];

  if (parsed) {
    const expRows = await db
      .select(blueprintSummaryColumns)
      .from(ctBlueprints)
      .where(sql`lower(${ctBlueprints.expansionCode}) = ${parsed.expansionCode}`)
      .orderBy(asc(ctBlueprints.collectorNumber));

    const strippedNum = parsed.cardNumber.replace(/^0+/, "") || "0";
    const escaped = strippedNum.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const numRe = new RegExp(`^(?:[a-z0-9]+-[a-z]{0,2})?0*${escaped}(\\D|$)`, "i");
    candidates = expRows.filter((row) => numRe.test(row.collectorNumber));
  }

  if (candidates.length === 0 && params.name && params.name.trim().length > 0) {
    const nameTrimmed = params.name.trim();
    const pattern = `%${nameTrimmed}%`;
    let nameRows = await db
      .select(blueprintSummaryColumns)
      .from(ctBlueprints)
      .where(
        or(
          ilike(ctBlueprints.nameEn, pattern),
          sql`${ctBlueprints.localizedNames}::text ILIKE ${pattern}`,
        ),
      )
      .orderBy(asc(ctBlueprints.nameEn), asc(ctBlueprints.expansionCode))
      .limit(25);

    if (nameRows.length === 0) {
      const tokens = nameTrimmed
        .replace(/[^a-z0-9\s]/gi, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 3)
        .slice(0, 3);
      if (tokens.length > 0) {
        nameRows = await db
          .select(blueprintSummaryColumns)
          .from(ctBlueprints)
          .where(
            and(
              ...tokens.map((tok) => {
                const tokPat = `%${tok}%`;
                return or(
                  ilike(ctBlueprints.nameEn, tokPat),
                  sql`${ctBlueprints.localizedNames}::text ILIKE ${tokPat}`,
                );
              }),
            ),
          )
          .orderBy(asc(ctBlueprints.nameEn), asc(ctBlueprints.expansionCode))
          .limit(25);
      }
    }

    const lowerName = nameTrimmed.toLowerCase();
    const exact = nameRows.filter(
      (r) => r.nameEn.toLowerCase() === lowerName,
    );
    candidates = exact.length > 0 ? exact : nameRows;
  }

  if (candidates.length === 0) {
    return {
      matchedBlueprintId: null,
      candidates: [],
      needsDisambiguation: false,
    };
  }

  if (candidates.length === 1) {
    return {
      matchedBlueprintId: candidates[0].id,
      candidates,
      needsDisambiguation: false,
    };
  }

  const rarityLower = params.rarity?.trim().toLowerCase() ?? "";
  let matchedBlueprintId: number | null = null;
  if (rarityLower) {
    const exactRarity = candidates.filter(
      (c) => c.rarity.toLowerCase() === rarityLower,
    );
    if (exactRarity.length === 1) {
      matchedBlueprintId = exactRarity[0].id;
    }
  }

  return {
    matchedBlueprintId,
    candidates,
    needsDisambiguation: true,
  };
}
