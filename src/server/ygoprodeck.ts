import axios from "redaxios";

const YGOPRODECK_CARDINFO_URL =
  "https://db.ygoprodeck.com/api/v7/cardinfo.php";

export interface YgoProDeckCardEntry {
  name: string;
  name_en: string;
  card_sets?: Array<{
    set_code: string;
  }>;
}

export interface ItalianLocalizationIndex {
  lookup(
    expansionCode: string,
    collectorNumber: string,
    nameEn: string,
    expansionName?: string,
  ): string | undefined;
}

export interface YgoLocalizationClient {
  fetchItalianLocalizationIndex(): Promise<ItalianLocalizationIndex>;
}

export function buildItalianLocalizationIndex(
  cards: YgoProDeckCardEntry[],
): ItalianLocalizationIndex {
  const bySetKey = new Map<string, string>();
  const byNameEn = new Map<string, string>();

  for (const card of cards) {
    if (!card.card_sets || !card.name) continue;

    const normalizedNameEn = card.name_en.trim().toLowerCase();
    if (normalizedNameEn && !byNameEn.has(normalizedNameEn)) {
      byNameEn.set(normalizedNameEn, card.name);
    }

    for (const set of card.card_sets) {
      const [expansionCode, langAndNumber] = set.set_code.split("-");
      const collectorNumber = langAndNumber?.slice(2).toLowerCase() ?? "";
      if (!expansionCode || !collectorNumber) continue;
      const setKey = `${expansionCode.toLowerCase()}:${collectorNumber}`;
      if (!bySetKey.has(setKey)) {
        bySetKey.set(setKey, card.name);
      }
    }
  }

  return {
    lookup(expansionCode, collectorNumber, nameEn) {
      const setKey = `${expansionCode.toLowerCase()}:${collectorNumber.toLowerCase()}`;
      return (
        bySetKey.get(setKey) ?? byNameEn.get(nameEn.trim().toLowerCase())
      );
    },
  };
}

export function createHttpYgoLocalizationClient(): YgoLocalizationClient {
  return {
    async fetchItalianLocalizationIndex() {
      const res = await axios.get<{ data: YgoProDeckCardEntry[] }>(
        YGOPRODECK_CARDINFO_URL,
        {
          params: { language: "it" },
        },
      );
      if (res.status !== 200 || !Array.isArray(res.data?.data)) {
        return buildItalianLocalizationIndex([]);
      }
      return buildItalianLocalizationIndex(res.data.data);
    },
  };
}

export function createInMemoryYgoLocalizationClient(
  cards: YgoProDeckCardEntry[] = [],
): YgoLocalizationClient {
  const index = buildItalianLocalizationIndex(cards);
  return {
    async fetchItalianLocalizationIndex() {
      return index;
    },
  };
}

export const defaultYgoLocalizationClient: YgoLocalizationClient =
  createHttpYgoLocalizationClient();
