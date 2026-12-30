import axios from "redaxios";
import type {
  ItalianLocalizationIndex,
  YgoLocalizationClient,
} from "./ygoprodeck";

const TCGDEX_BASE_URL = "https://api.tcgdex.net";

const SETS_EN_QUERY =
  'query { sets @locale(lang: "en") { id name tcgOnline abbreviation { official localized } cards { id localId name } } }';
const CARDS_IT_QUERY = 'query { cards @locale(lang: "it") { id name } }';

export interface TcgdexCardRef {
  id: string;
  localId: string;
  name: string;
}

export interface TcgdexSetEntry {
  id: string;
  name: string;
  tcgOnline?: string | null;
  abbreviation?: {
    official?: string | null;
    localized?: string | null;
  } | null;
  cards?: TcgdexCardRef[] | null;
}

export interface TcgdexItCard {
  id: string;
  name: string;
}

export interface TcgdexHttpLike {
  get<T = unknown>(url: string): Promise<{ status: number; data: T }>;
  post<T = unknown>(
    url: string,
    body?: unknown,
  ): Promise<{ status: number; data: T }>;
}

export interface CreateTcgdexClientOptions {
  baseUrl?: string;
  http?: TcgdexHttpLike;
}

interface GraphqlResponse<T> {
  data?: T;
  errors?: unknown[];
}

export function normalizeSetKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function normalizeCollectorNumber(raw: string): string {
  return raw
    .split("/")[0]
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "")
    .replace(/^([a-z]*)0+(\d+)$/, "$1$2");
}

export function normalizeName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ");
}

function toItCardNamesMap(cards: TcgdexItCard[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const card of cards) {
    const id = card?.id?.trim();
    const name = card?.name?.trim();
    if (id && name) map.set(id, name);
  }
  return map;
}

export function buildPokemonItalianLocalizationIndex(
  sets: TcgdexSetEntry[],
  itCardNamesById: ReadonlyMap<string, string>,
): ItalianLocalizationIndex {
  const bySetKey = new Map<string, string>();
  const byExpansionNameKey = new Map<string, string>();
  const byNameEn = new Map<string, { nameIt: string; translated: boolean }>();

  for (const set of sets) {
    if (!set.cards?.length) continue;

    const setAliases = new Set<string>();
    for (const rawAlias of [
      set.id,
      set.tcgOnline,
      set.abbreviation?.official,
      set.abbreviation?.localized,
    ]) {
      if (!rawAlias) continue;
      const key = normalizeSetKey(rawAlias);
      if (key) setAliases.add(key);
    }

    const normSetName = set.name ? normalizeName(set.name) : "";

    for (const card of set.cards) {
      const nameIt = itCardNamesById.get(card.id)?.trim();
      if (!nameIt) continue;

      const normNum = card.localId
        ? normalizeCollectorNumber(card.localId)
        : "";
      if (normNum) {
        for (const alias of setAliases) {
          const key = `${alias}:${normNum}`;
          if (!bySetKey.has(key)) bySetKey.set(key, nameIt);
        }
        if (normSetName) {
          const expKey = `${normSetName}:${normNum}`;
          if (!byExpansionNameKey.has(expKey)) {
            byExpansionNameKey.set(expKey, nameIt);
          }
        }
      }

      const normNameEn = card.name ? normalizeName(card.name) : "";
      if (normNameEn) {
        const translated = normalizeName(nameIt) !== normNameEn;
        const existing = byNameEn.get(normNameEn);
        if (!existing || (!existing.translated && translated)) {
          byNameEn.set(normNameEn, { nameIt, translated });
        }
      }
    }
  }

  return {
    lookup(expansionCode, collectorNumber, nameEn, expansionName) {
      const normSet = normalizeSetKey(expansionCode);
      const normNum = normalizeCollectorNumber(collectorNumber);

      if (normSet && normNum) {
        const direct = bySetKey.get(`${normSet}:${normNum}`);
        if (direct !== undefined) return direct;

        if (normNum.startsWith(normSet)) {
          const stripped = normNum.slice(normSet.length);
          if (/^\d+$/.test(stripped)) {
            const retried = bySetKey.get(`${normSet}:${stripped}`);
            if (retried !== undefined) return retried;
          }
        }
      }

      if (expansionName && normNum) {
        const normExp = normalizeName(expansionName);
        if (normExp) {
          const byExp = byExpansionNameKey.get(`${normExp}:${normNum}`);
          if (byExp !== undefined) return byExp;
        }
      }

      const normNameEn = normalizeName(nameEn);
      if (normNameEn) {
        return byNameEn.get(normNameEn)?.nameIt;
      }

      return undefined;
    },
  };
}

async function fetchViaGraphql(
  http: TcgdexHttpLike,
  baseUrl: string,
): Promise<ItalianLocalizationIndex> {
  const graphqlUrl = `${baseUrl}/v2/graphql`;
  const [setsRes, itCardsRes] = await Promise.all([
    http.post<GraphqlResponse<{ sets?: TcgdexSetEntry[] }>>(graphqlUrl, {
      query: SETS_EN_QUERY,
    }),
    http.post<GraphqlResponse<{ cards?: TcgdexItCard[] }>>(graphqlUrl, {
      query: CARDS_IT_QUERY,
    }),
  ]);

  if (
    setsRes.status !== 200 ||
    itCardsRes.status !== 200 ||
    setsRes.data?.errors?.length ||
    itCardsRes.data?.errors?.length ||
    !Array.isArray(setsRes.data?.data?.sets) ||
    !Array.isArray(itCardsRes.data?.data?.cards)
  ) {
    throw new Error("Invalid TCGdex GraphQL response");
  }

  return buildPokemonItalianLocalizationIndex(
    setsRes.data.data.sets,
    toItCardNamesMap(itCardsRes.data.data.cards),
  );
}

async function fetchViaRest(
  http: TcgdexHttpLike,
  baseUrl: string,
): Promise<ItalianLocalizationIndex> {
  const [setsRes, enCardsRes, itCardsRes] = await Promise.all([
    http.get<TcgdexSetEntry[]>(`${baseUrl}/v2/en/sets`),
    http.get<TcgdexCardRef[]>(`${baseUrl}/v2/en/cards`),
    http.get<TcgdexItCard[]>(`${baseUrl}/v2/it/cards`),
  ]);

  if (
    setsRes.status !== 200 ||
    enCardsRes.status !== 200 ||
    itCardsRes.status !== 200 ||
    !Array.isArray(setsRes.data) ||
    !Array.isArray(enCardsRes.data) ||
    !Array.isArray(itCardsRes.data)
  ) {
    throw new Error("Invalid TCGdex REST response");
  }

  const cardsBySetId = new Map<string, TcgdexCardRef[]>();
  for (const card of enCardsRes.data) {
    if (!card?.id || !card.localId || !card.name) continue;
    const dashIndex = card.id.lastIndexOf("-");
    if (dashIndex <= 0) continue;
    const setId = card.id.slice(0, dashIndex);
    let list = cardsBySetId.get(setId);
    if (!list) {
      list = [];
      cardsBySetId.set(setId, list);
    }
    list.push(card);
  }

  const setsWithCards: TcgdexSetEntry[] = setsRes.data.map((set) => ({
    ...set,
    cards: cardsBySetId.get(set.id) ?? [],
  }));

  return buildPokemonItalianLocalizationIndex(
    setsWithCards,
    toItCardNamesMap(itCardsRes.data),
  );
}

export function createHttpTcgdexLocalizationClient(
  options?: CreateTcgdexClientOptions,
): YgoLocalizationClient {
  const baseUrl = (options?.baseUrl ?? TCGDEX_BASE_URL).replace(/\/+$/, "");
  const http: TcgdexHttpLike = options?.http ?? axios;

  return {
    async fetchItalianLocalizationIndex() {
      try {
        return await fetchViaGraphql(http, baseUrl);
      } catch (graphqlError) {
        try {
          return await fetchViaRest(http, baseUrl);
        } catch (restError) {
          console.warn(
            "TCGdex Italian localization fetch failed (GraphQL and REST):",
            graphqlError,
            restError,
          );
          return buildPokemonItalianLocalizationIndex([], new Map());
        }
      }
    },
  };
}

export const defaultTcgdexLocalizationClient: YgoLocalizationClient =
  createHttpTcgdexLocalizationClient();
