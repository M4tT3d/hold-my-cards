import {
  CURATED_GAMES,
  getGameConfig,
  getGameConfigById,
  type CardVariant,
  type GameConfig,
  type GameSlug,
} from "../lib/games";

export interface GameAdapter extends GameConfig {
  rarityKeys: readonly string[];
  languageKeys: readonly string[];
  cardAspectRatio: number;
  vlmPrompt: string;
  matchesCtGame: (ctGame: { id: number; name: string }) => boolean;
  matchesCtCategory: (ctCategory: { name: string }) => boolean;
  matchesVariant: (
    propertiesHash: Record<string, unknown> | null | undefined,
    variant: CardVariant,
  ) => boolean;
}

const STANDARD_SINGLE_MATCHER = (c: { name: string }) =>
  c.name.toLowerCase().includes("single");

function buildVlmPrompt(
  gameLabel: string,
  details: {
    nameHint: string;
    setCodeHint: string;
    setNumberHint: string;
    defaultLang: string;
    rarityHint: string;
  },
): string {
  return [
    `You are analyzing a cropped front image of a ${gameLabel} trading card from a binder pocket.`,
    "Extract the card metadata as JSON:",
    `- "name": ${details.nameHint}, or null if unreadable/empty.`,
    `- "set_code": ${details.setCodeHint}, or null if unreadable/absent.`,
    `- "set_number": ${details.setNumberHint}, or null if unreadable.`,
    `- "language": 2-letter lowercase ISO language code inferred from card text and set prefix (e.g. "it", "en", "de", "fr", "es", "pt", "ja", "ko"); default to "${details.defaultLang}" if unsure.`,
    `- "rarity": ${details.rarityHint}, or null.`,
    '- "is_empty_or_unreadable": true only if the pocket is empty or completely unreadable.',
  ].join("\n");
}

const ADAPTER_EXTRAS: Record<
  GameSlug,
  Omit<GameAdapter, keyof GameConfig>
> = {
  yugioh: {
    rarityKeys: ["yugioh_rarity", "rarity"],
    languageKeys: ["yugioh_language"],
    cardAspectRatio: 86 / 59,
    vlmPrompt: buildVlmPrompt("Yu-Gi-Oh!", {
      nameHint: "exact card title printed at the top",
      setCodeHint:
        'expansion code prefix before the hyphen in the set number (e.g. "DR2", "LOB")',
      setNumberHint:
        'set code printed below the artwork on the right (e.g. "DR2-IT122", "LOB-EN001")',
      defaultLang: "it",
      rarityHint:
        'visual rarity estimate (e.g. "Common", "Rare", "Super Rare", "Ultra Rare", "Secret Rare")',
    }),
    matchesCtGame: ({ id, name }) => {
      if (id === 4) return true;
      const lower = name.toLowerCase();
      return lower === "yu-gi-oh!" || lower === "yugioh";
    },
    matchesCtCategory: STANDARD_SINGLE_MATCHER,
    matchesVariant: (props, variant) => {
      if (variant === "first_edition") return props?.first_edition === true;
      return true;
    },
  },
  pokemon: {
    rarityKeys: ["pokemon_rarity", "rarity"],
    languageKeys: ["pokemon_language"],
    cardAspectRatio: 88 / 63,
    vlmPrompt: buildVlmPrompt("Pokémon", {
      nameHint: "exact Pokémon or Trainer/Energy name printed at the top",
      setCodeHint:
        '3-letter/alphanumeric set code in the bottom-left corner if printed (e.g. "SVI", "PAL", "MEW")',
      setNumberHint:
        'collector number printed at the bottom (e.g. "001/198", "TG01/TG30", "SWSH001")',
      defaultLang: "it",
      rarityHint:
        'visual rarity estimate (e.g. "Common", "Uncommon", "Rare", "Holo Rare", "Ultra Rare", "Illustration Rare", "Special Illustration Rare", "Secret Rare")',
    }),
    matchesCtGame: ({ id, name }) => {
      if (id === 5) return true;
      const lower = name.toLowerCase();
      return lower === "pokémon" || lower === "pokemon";
    },
    matchesCtCategory: STANDARD_SINGLE_MATCHER,
    matchesVariant: (props, variant) => {
      if (variant === "reverse_holo") return props?.pokemon_reverse === true;
      return props?.pokemon_reverse !== true;
    },
  },
  mtg: {
    rarityKeys: ["mtg_rarity", "rarity"],
    languageKeys: ["mtg_language"],
    cardAspectRatio: 88 / 63,
    vlmPrompt: buildVlmPrompt("Magic: The Gathering", {
      nameHint: "exact card title printed at the top-left",
      setCodeHint:
        '3-to-4 character set code printed at the bottom-left (e.g. "MH3", "DMU", "BLB")',
      setNumberHint:
        'collector number printed at the bottom-left (e.g. "044", "0123")',
      defaultLang: "it",
      rarityHint:
        'rarity from the set symbol color or bottom-left letter ("Common", "Uncommon", "Rare", "Mythic")',
    }),
    matchesCtGame: ({ id, name }) => {
      if (id === 1) return true;
      const lower = name.toLowerCase();
      return lower === "magic" || lower === "magic: the gathering";
    },
    matchesCtCategory: STANDARD_SINGLE_MATCHER,
    matchesVariant: (props, variant) => {
      if (variant === "foil") return props?.mtg_foil === true;
      return props?.mtg_foil !== true;
    },
  },
  onepiece: {
    rarityKeys: ["onepiece_rarity", "one_piece_rarity", "rarity"],
    languageKeys: ["onepiece_language", "one_piece_language"],
    cardAspectRatio: 88 / 63,
    vlmPrompt: buildVlmPrompt("One Piece", {
      nameHint: "exact card name printed at the bottom-center/top",
      setCodeHint:
        'set prefix before the hyphen in the card code (e.g. "OP01", "ST01", "EB01")',
      setNumberHint:
        'card code printed at the bottom-right (e.g. "OP01-001", "ST01-012")',
      defaultLang: "en",
      rarityHint:
        'rarity code printed at the bottom-right ("Common", "Uncommon", "Rare", "Super Rare", "Secret Rare", "Leader", "DON!!", "Promo")',
    }),
    matchesCtGame: ({ id, name }) => {
      if (id === 15) return true;
      const lower = name.toLowerCase();
      return lower === "one piece" || lower === "one piece card game";
    },
    matchesCtCategory: STANDARD_SINGLE_MATCHER,
    matchesVariant: () => true,
  },
};

export const GAME_ADAPTERS: Record<GameSlug, GameAdapter> = Object.fromEntries(
  CURATED_GAMES.map((config) => [
    config.slug,
    { ...config, ...ADAPTER_EXTRAS[config.slug] },
  ]),
) as Record<GameSlug, GameAdapter>;

export function getGameAdapter(slug: GameSlug): GameAdapter {
  const config = getGameConfig(slug);
  return GAME_ADAPTERS[config.slug];
}

export function getGameAdapterById(id: number): GameAdapter | undefined {
  const config = getGameConfigById(id);
  return config ? GAME_ADAPTERS[config.slug] : undefined;
}

function pickProperty(
  props: Record<string, unknown> | null | undefined,
  keys: readonly string[],
  fallbackPattern: RegExp,
): string {
  if (!props) return "";
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
    if (typeof val === "number") return String(val);
  }
  for (const key of Object.keys(props)) {
    if (!fallbackPattern.test(key)) continue;
    const val = props[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
    if (typeof val === "number") return String(val);
  }
  return "";
}

/** Extracts blueprint rarity using adapter `rarityKeys` with `/_rarity$/` fallback. */
export function extractBlueprintRarity(
  fixedProperties: Record<string, unknown> | null | undefined,
  adapter: GameAdapter,
): string {
  return pickProperty(fixedProperties, adapter.rarityKeys, /_rarity$/);
}

/** Extracts listing language using adapter `languageKeys` with `/_language$/` fallback. */
export function extractListingLanguage(
  propertiesHash: Record<string, unknown> | null | undefined,
  adapter: GameAdapter,
): string {
  return pickProperty(propertiesHash, adapter.languageKeys, /_language$/);
}
