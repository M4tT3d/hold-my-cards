import { and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "~/db";
import { ctBlueprints } from "~/db/schema";
import { getGameConfigById } from "~/lib/games";
import { getGameAdapterById } from "./game-adapters";
import { normalizeCollectorNumber } from "./tcgdex";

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

export interface ParsedBlueprintCodeQuery {
  expansionCode: string;
  langPrefix: string;
  numberPart: string;
}

export function parseBlueprintCodeQuery(
  raw: string,
): ParsedBlueprintCodeQuery | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // With explicit dash: supports full & partial (e.g. ABYR-073, ABYR-IT073, ABYR-, ABYR-0, ABYR-IT)
  const dashMatch = trimmed.match(
    /^([a-z0-9]{2,8})\s*-\s*([a-z]{0,2})(\d*[a-z0-9]*)$/i,
  );
  if (dashMatch) {
    const [, expansionCode, langPrefix, numberPart] = dashMatch;
    return {
      expansionCode: expansionCode.toLowerCase(),
      langPrefix: langPrefix.toLowerCase(),
      numberPart: numberPart.toLowerCase(),
    };
  }

  // With space: require a digit in the second part to avoid matching plain card names like "Blue Dragon"
  const spaceMatch = trimmed.match(
    /^([a-z0-9]{2,8})\s+([a-z]{0,2})(\d+[a-z0-9]*)$/i,
  );
  if (spaceMatch) {
    const [, expansionCode, langPrefix, numberPart] = spaceMatch;
    return {
      expansionCode: expansionCode.toLowerCase(),
      langPrefix: langPrefix.toLowerCase(),
      numberPart: numberPart.toLowerCase(),
    };
  }

  // Concatenated without separator (e.g. ABYR073, LOB001, SDYIT001)
  const compactMatch = trimmed.match(
    /^([a-z]{2,6})(\d+[a-z0-9]*)$/i,
  );
  if (compactMatch) {
    const [, expansionCode, numberPart] = compactMatch;
    return {
      expansionCode: expansionCode.toLowerCase(),
      langPrefix: "",
      numberPart: numberPart.toLowerCase(),
    };
  }

  return null;
}

function stripCollectorPrefix(
  collectorNumber: string,
  expansionCode: string,
): { langPrefix: string; numberPart: string } {
  const lower = collectorNumber.trim().toLowerCase();
  const expPrefix = `${expansionCode.toLowerCase()}-`;
  const withoutExp = lower.startsWith(expPrefix)
    ? lower.slice(expPrefix.length)
    : lower;
  const match = withoutExp.match(/^([a-z]{0,2})(\d+[a-z0-9]*)$/i);
  if (match) {
    return {
      langPrefix: match[1].toLowerCase(),
      numberPart: match[2].toLowerCase(),
    };
  }
  return { langPrefix: "", numberPart: withoutExp };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSearchTokens(value: string): string[] {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function damerauLevenshtein(a: string, b: string, maxDist = 3): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const dp: number[][] = Array.from({ length: la + 1 }, () =>
    new Array<number>(lb + 1).fill(0),
  );
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[la][lb];
}

function maxEditsForToken(len: number): number {
  if (len <= 2) return 0;
  if (len <= 4) return 1;
  return 2;
}

export function scoreFuzzyName(query: string, candidateText: string): number {
  const qNorm = normalizeSearchTokens(query).join(" ");
  const cNorm = normalizeSearchTokens(candidateText).join(" ");
  if (!qNorm || !cNorm) return 0;

  if (cNorm === qNorm) return 900;
  if (cNorm.startsWith(qNorm)) return 820;
  if (cNorm.includes(qNorm)) return 750;

  const qTokens = qNorm.split(" ");
  const cTokens = cNorm.split(" ");

  if (qTokens.every((qt) => cTokens.some((ct) => ct.includes(qt)))) {
    return 680;
  }

  let matchedCount = 0;
  let totalPenalty = 0;

  for (const qt of qTokens) {
    if (qt.length < 3) {
      if (cTokens.some((ct) => ct.startsWith(qt))) {
        matchedCount++;
      }
      continue;
    }
    const maxDist = maxEditsForToken(qt.length);
    let bestDist = maxDist + 1;
    for (const ct of cTokens) {
      if (ct.includes(qt)) {
        bestDist = 0;
        break;
      }
      const dist = damerauLevenshtein(qt, ct, maxDist);
      if (dist < bestDist) bestDist = dist;
      if (ct.length > qt.length + 1) {
        const prefixDist = damerauLevenshtein(
          qt,
          ct.slice(0, qt.length),
          maxDist,
        );
        if (prefixDist < bestDist) bestDist = prefixDist;
      }
    }
    if (bestDist <= maxDist) {
      matchedCount++;
      totalPenalty += bestDist;
    }
  }

  if (matchedCount === 0) return 0;
  const ratio = matchedCount / qTokens.length;
  if (qTokens.length >= 2 && ratio < 0.6) return 0;
  return Math.max(0, Math.round(520 * ratio - totalPenalty * 45));
}

function scoreCodeMatch(
  bp: BlueprintSearchResult,
  parsed: ParsedBlueprintCodeQuery,
): number {
  if (bp.expansionCode.toLowerCase() !== parsed.expansionCode) return 0;

  const stripped = stripCollectorPrefix(bp.collectorNumber, bp.expansionCode);
  if (parsed.langPrefix && !stripped.langPrefix.startsWith(parsed.langPrefix)) {
    return 0;
  }

  if (!parsed.numberPart) {
    return parsed.langPrefix ? 940 : 920;
  }

  // Exact card number match (handles leading zeros: ABYR-73 === ABYR-073 === ABYR-IT073)
  const strippedQueryNum = parsed.numberPart.replace(/^0+/, "") || "0";
  const exactNumRe = new RegExp(
    `^(?:(?:[a-z0-9]+-)?[a-z]{0,2})?0*${escapeRegExp(strippedQueryNum)}(\\D|$)`,
    "i",
  );
  if (exactNumRe.test(bp.collectorNumber)) {
    const exactLangBonus =
      parsed.langPrefix && stripped.langPrefix === parsed.langPrefix ? 20 : 0;
    return 1000 + exactLangBonus;
  }

  // Partial prefix match while typing (e.g. ABYR-0 matches 001, 073, IT012)
  if (
    stripped.numberPart.startsWith(parsed.numberPart) ||
    stripped.numberPart.replace(/^0+/, "").startsWith(strippedQueryNum)
  ) {
    return 950;
  }

  return 0;
}

function scoreCandidateText(
  query: string,
  nameEn: string,
  localizedNames: Record<string, string> | null | undefined,
): number {
  let best = scoreFuzzyName(query, nameEn);
  if (localizedNames) {
    for (const loc of Object.values(localizedNames)) {
      if (!loc) continue;
      const s = scoreFuzzyName(query, loc);
      if (s > best) best = s;
    }
  }
  return best;
}

export async function countBlueprintsForGame(gameId: number): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(ctBlueprints)
    .where(eq(ctBlueprints.gameId, gameId));
  return row?.count ?? 0;
}

export async function listRaritiesForGame(gameId: number): Promise<string[]> {
  const rows = await db
    .selectDistinct({ rarity: ctBlueprints.rarity })
    .from(ctBlueprints)
    .where(eq(ctBlueprints.gameId, gameId))
    .orderBy(asc(ctBlueprints.rarity));

  const fallback = getGameConfigById(gameId)?.fallbackRarities ?? [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const rarity of [...fallback, ...rows.map((r) => r.rarity)]) {
    const trimmed = rarity.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

export async function searchBlueprints(
  query: string,
  limit = 25,
  gameId?: number,
): Promise<BlueprintSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  const pattern = `%${q}%`;
  const parsedCode = parseBlueprintCodeQuery(q);
  const tokens = normalizeSearchTokens(q).filter((t) => t.length >= 2);
  const gameFilter =
    gameId != null ? eq(ctBlueprints.gameId, gameId) : undefined;

  const scored = new Map<
    number,
    { bp: BlueprintSearchResult; score: number }
  >();
  const addResult = (bp: BlueprintSearchResult, score: number) => {
    const existing = scored.get(bp.id);
    if (!existing || score > existing.score) {
      scored.set(bp.id, { bp, score });
    }
  };

  // 1. Full or partial card code branch (e.g. ABYR-073, ABYR-IT073, ABYR 073, ABYR073, ABYR-0)
  if (parsedCode) {
    const expCond = sql`lower(${ctBlueprints.expansionCode}) = ${parsedCode.expansionCode}`;
    const expRows = await db
      .select(blueprintSummaryColumns)
      .from(ctBlueprints)
      .where(gameFilter ? and(expCond, gameFilter) : expCond)
      .orderBy(asc(ctBlueprints.collectorNumber));

    for (const row of expRows) {
      const codeScore = scoreCodeMatch(row, parsedCode);
      if (codeScore > 0) {
        addResult(row, codeScore);
      }
    }
  }

  // 2. Fast SQL branch: substring + multi-token AND + single field code/expansion
  const conditions = [
    ilike(ctBlueprints.nameEn, pattern),
    sql`${ctBlueprints.localizedNames}::text ILIKE ${pattern}`,
    ilike(ctBlueprints.collectorNumber, pattern),
    ilike(ctBlueprints.expansionCode, pattern),
  ];

  if (tokens.length >= 2) {
    const tokenList = tokens.slice(0, 4);
    conditions.push(
      and(...tokenList.map((tok) => ilike(ctBlueprints.nameEn, `%${tok}%`)))!,
      and(
        ...tokenList.map(
          (tok) => sql`${ctBlueprints.localizedNames}::text ILIKE ${`%${tok}%`}`,
        ),
      )!,
    );
  }

  const sqlRows = await db
    .select({
      ...blueprintSummaryColumns,
      localizedNames: ctBlueprints.localizedNames,
    })
    .from(ctBlueprints)
    .where(gameFilter ? and(or(...conditions), gameFilter) : or(...conditions))
    .orderBy(asc(ctBlueprints.nameEn), asc(ctBlueprints.expansionCode))
    .limit(Math.max(safeLimit * 3, 100));

  for (const row of sqlRows) {
    const { localizedNames, ...bp } = row;
    let score = scoreCandidateText(q, bp.nameEn, localizedNames);
    if (bp.collectorNumber.toLowerCase() === q.toLowerCase()) {
      score = Math.max(score, 1000);
    } else if (score === 0) {
      score =
        bp.expansionCode.toLowerCase() === q.toLowerCase() ? 600 : 300;
    }
    addResult(bp, score);
  }

  // 3. Fuzzy typo-tolerant fallback when fast branches return few results
  if (scored.size < 5 && q.length >= 3) {
    const allNames = await db
      .select({
        id: ctBlueprints.id,
        nameEn: ctBlueprints.nameEn,
        localizedNames: ctBlueprints.localizedNames,
      })
      .from(ctBlueprints)
      .where(gameFilter);

    const fuzzyHits: Array<{ id: number; score: number }> = [];
    for (const row of allNames) {
      if (scored.has(row.id)) continue;
      const score = scoreCandidateText(q, row.nameEn, row.localizedNames);
      if (score >= 300) {
        fuzzyHits.push({ id: row.id, score });
      }
    }

    fuzzyHits.sort((a, b) => b.score - a.score);
    const topIds = fuzzyHits.slice(0, safeLimit).map((h) => h.id);
    if (topIds.length > 0) {
      const scoreById = new Map(fuzzyHits.map((h) => [h.id, h.score]));
      const hydrated = await db
        .select(blueprintSummaryColumns)
        .from(ctBlueprints)
        .where(inArray(ctBlueprints.id, topIds));
      for (const bp of hydrated) {
        addResult(bp, scoreById.get(bp.id) ?? 300);
      }
    }
  }

  return Array.from(scored.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const nameCmp = a.bp.nameEn.localeCompare(b.bp.nameEn);
      if (nameCmp !== 0) return nameCmp;
      const expCmp = a.bp.expansionCode.localeCompare(b.bp.expansionCode);
      if (expCmp !== 0) return expCmp;
      return a.bp.collectorNumber.localeCompare(b.bp.collectorNumber);
    })
    .slice(0, safeLimit)
    .map((entry) => entry.bp);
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

export function filterBlueprintsByCardNumber(
  rows: BlueprintSearchResult[],
  cardNumber: string,
): BlueprintSearchResult[] {
  const strippedNum = cardNumber.replace(/^0+/, "") || "0";
  const escaped = strippedNum.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const numRe = new RegExp(
    `^(?:(?:[a-z0-9]+-)?[a-z]{0,2})?0*${escaped}(\\D|$)`,
    "i",
  );
  return rows.filter((row) => numRe.test(row.collectorNumber));
}

export function preferExactBlueprintName(
  rows: BlueprintSearchResult[],
  name: string,
): BlueprintSearchResult[] {
  const lowerName = name.trim().toLowerCase();
  const exact = rows.filter((r) => r.nameEn.toLowerCase() === lowerName);
  return exact.length > 0 ? exact : rows;
}

export function disambiguateBlueprintCandidates(
  candidates: BlueprintSearchResult[],
  rarity?: string | null,
): BlueprintMatchResult {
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

  const rarityLower = rarity?.trim().toLowerCase() ?? "";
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

type BlueprintRowWithLocalized = BlueprintSearchResult & {
  localizedNames: Record<string, string>;
};

async function findBlueprintsByName(
  name: string,
  gameId?: number,
  limit = 25,
): Promise<BlueprintRowWithLocalized[]> {
  const nameTrimmed = name.trim();
  if (!nameTrimmed) return [];

  const gameFilter =
    gameId != null ? eq(ctBlueprints.gameId, gameId) : undefined;
  const pattern = `%${nameTrimmed}%`;
  const nameCond = or(
    ilike(ctBlueprints.nameEn, pattern),
    sql`${ctBlueprints.localizedNames}::text ILIKE ${pattern}`,
  );

  let rows = await db
    .select({
      ...blueprintSummaryColumns,
      localizedNames: ctBlueprints.localizedNames,
    })
    .from(ctBlueprints)
    .where(gameFilter ? and(nameCond, gameFilter) : nameCond)
    .orderBy(asc(ctBlueprints.nameEn), asc(ctBlueprints.expansionCode))
    .limit(limit);

  if (rows.length === 0) {
    const tokens = nameTrimmed
      .replace(/[^a-z0-9\s]/gi, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3)
      .slice(0, 3);
    if (tokens.length > 0) {
      const tokenCond = and(
        ...tokens.map((tok) => {
          const tokPat = `%${tok}%`;
          return or(
            ilike(ctBlueprints.nameEn, tokPat),
            sql`${ctBlueprints.localizedNames}::text ILIKE ${tokPat}`,
          );
        }),
      );
      rows = await db
        .select({
          ...blueprintSummaryColumns,
          localizedNames: ctBlueprints.localizedNames,
        })
        .from(ctBlueprints)
        .where(gameFilter ? and(tokenCond, gameFilter) : tokenCond)
        .orderBy(asc(ctBlueprints.nameEn), asc(ctBlueprints.expansionCode))
        .limit(limit);
    }
  }

  return rows;
}

function selectExactNameRows(
  rows: BlueprintRowWithLocalized[],
  name: string,
): BlueprintSearchResult[] {
  const lowerName = name.trim().toLowerCase();
  const exact = rows.filter(
    (r) =>
      r.nameEn.toLowerCase() === lowerName ||
      Object.values(r.localizedNames ?? {}).some(
        (loc) => loc.trim().toLowerCase() === lowerName,
      ),
  );
  const chosen = exact.length > 0 ? exact : rows;
  return chosen.map((row) => ({
    id: row.id,
    gameId: row.gameId,
    expansionId: row.expansionId,
    expansionCode: row.expansionCode,
    expansionName: row.expansionName,
    nameEn: row.nameEn,
    collectorNumber: row.collectorNumber,
    rarity: row.rarity,
    imageUrl: row.imageUrl,
  }));
}

async function queryByExpansionCode(
  expansionCode: string,
  gameId?: number,
): Promise<BlueprintSearchResult[]> {
  const code = expansionCode.trim().toLowerCase();
  if (!code) return [];
  const expCond = sql`lower(${ctBlueprints.expansionCode}) = ${code}`;
  const gameFilter =
    gameId != null ? eq(ctBlueprints.gameId, gameId) : undefined;
  return db
    .select(blueprintSummaryColumns)
    .from(ctBlueprints)
    .where(gameFilter ? and(expCond, gameFilter) : expCond)
    .orderBy(asc(ctBlueprints.collectorNumber));
}

export async function matchBlueprintsForCard(params: {
  setNumber?: string | null;
  setCode?: string | null;
  name?: string | null;
  rarity?: string | null;
  gameId?: number;
}): Promise<BlueprintMatchResult> {
  const slug =
    (params.gameId != null ? getGameAdapterById(params.gameId)?.slug : undefined) ??
    "yugioh";
  const gameFilter =
    params.gameId != null ? eq(ctBlueprints.gameId, params.gameId) : undefined;
  const nameTrimmed = params.name?.trim() ?? "";

  let candidates: BlueprintSearchResult[] = [];

  if (slug === "onepiece") {
    const rawCode = (params.setNumber ?? "")
      .trim()
      .replace(/\s*-\s*/g, "-")
      .replace(/\s+/g, "");
    if (rawCode) {
      const directCond = sql`lower(${ctBlueprints.collectorNumber}) = ${rawCode.toLowerCase()}`;
      candidates = await db
        .select(blueprintSummaryColumns)
        .from(ctBlueprints)
        .where(gameFilter ? and(directCond, gameFilter) : directCond)
        .orderBy(asc(ctBlueprints.expansionCode));
    }

    if (candidates.length === 0) {
      const parsed = normalizeSetNumber(rawCode);
      const expCode = (
        parsed?.expansionCode ||
        params.setCode?.trim() ||
        ""
      ).toLowerCase();
      const cardNum = parsed?.cardNumber || normalizeCollectorNumber(rawCode);
      if (expCode && cardNum) {
        const expNorm = expCode.replace(/-/g, "");
        const expCond = sql`replace(lower(${ctBlueprints.expansionCode}), '-', '') = ${expNorm}`;
        const expRows = await db
          .select(blueprintSummaryColumns)
          .from(ctBlueprints)
          .where(gameFilter ? and(expCond, gameFilter) : expCond)
          .orderBy(asc(ctBlueprints.collectorNumber));
        candidates = filterBlueprintsByCardNumber(expRows, cardNum);
      }
    }

    if (candidates.length === 0 && nameTrimmed) {
      const nameRows = await findBlueprintsByName(nameTrimmed, params.gameId, 50);
      candidates = selectExactNameRows(nameRows, nameTrimmed);
      if (candidates.length > 1 && rawCode) {
        const byCode = candidates.filter(
          (c) => c.collectorNumber.toLowerCase() === rawCode.toLowerCase(),
        );
        if (byCode.length > 0) candidates = byCode;
      }
    }
  } else if (slug === "mtg") {
    const parsedFromSet = normalizeSetNumber(params.setNumber);
    const expCode = (
      params.setCode?.trim() ||
      parsedFromSet?.expansionCode ||
      ""
    ).toLowerCase();
    const normNum = params.setNumber
      ? normalizeCollectorNumber(parsedFromSet?.cardNumber ?? params.setNumber)
      : "";

    if (expCode && normNum) {
      const expRows = await queryByExpansionCode(expCode, params.gameId);
      candidates = expRows.filter(
        (r) => normalizeCollectorNumber(r.collectorNumber) === normNum,
      );
      if (candidates.length > 1 && nameTrimmed) {
        const lowerName = nameTrimmed.toLowerCase();
        const exactName = candidates.filter(
          (r) => r.nameEn.toLowerCase() === lowerName,
        );
        if (exactName.length > 0) candidates = exactName;
      }
    }

    if (candidates.length === 0 && nameTrimmed) {
      const nameRows = await findBlueprintsByName(nameTrimmed, params.gameId, 200);
      candidates = selectExactNameRows(nameRows, nameTrimmed);
      if (expCode) {
        const byExp = candidates.filter(
          (r) => r.expansionCode.toLowerCase() === expCode,
        );
        if (byExp.length > 0) candidates = byExp;
      }
      if (normNum) {
        const byNum = candidates.filter(
          (r) => normalizeCollectorNumber(r.collectorNumber) === normNum,
        );
        if (byNum.length > 0) candidates = byNum;
      }
    }
  } else if (slug === "pokemon") {
    const normNum = params.setNumber
      ? normalizeCollectorNumber(params.setNumber)
      : "";
    const expCode = params.setCode?.trim().toLowerCase() ?? "";

    if (nameTrimmed) {
      const nameRows = await findBlueprintsByName(nameTrimmed, params.gameId, 200);
      candidates = selectExactNameRows(nameRows, nameTrimmed);
      if (normNum) {
        const byNum = candidates.filter(
          (r) => normalizeCollectorNumber(r.collectorNumber) === normNum,
        );
        if (byNum.length > 0) candidates = byNum;
      }
      if (expCode && candidates.length > 1) {
        const byExp = candidates.filter(
          (r) => r.expansionCode.toLowerCase() === expCode,
        );
        if (byExp.length > 0) candidates = byExp;
      }
    }

    if (candidates.length === 0 && expCode && normNum) {
      const expRows = await queryByExpansionCode(expCode, params.gameId);
      candidates = expRows.filter(
        (r) => normalizeCollectorNumber(r.collectorNumber) === normNum,
      );
    }
  } else {
    const parsed = normalizeSetNumber(params.setNumber);
    if (parsed) {
      const expRows = await queryByExpansionCode(
        parsed.expansionCode,
        params.gameId,
      );
      candidates = filterBlueprintsByCardNumber(expRows, parsed.cardNumber);
    }

    if (candidates.length === 0 && nameTrimmed) {
      const nameRows = await findBlueprintsByName(nameTrimmed, params.gameId, 25);
      candidates = selectExactNameRows(nameRows, nameTrimmed);
    }
  }

  return disambiguateBlueprintCandidates(candidates, params.rarity);
}
