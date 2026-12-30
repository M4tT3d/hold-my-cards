import { CARD_RARITIES } from "./card-constants";

export const GAME_SLUGS = ["yugioh", "pokemon", "mtg", "onepiece"] as const;
export type GameSlug = (typeof GAME_SLUGS)[number];

export const CARD_VARIANTS = [
  "standard",
  "foil",
  "reverse_holo",
  "first_edition",
] as const;
export type CardVariant = (typeof CARD_VARIANTS)[number];

export const DEFAULT_CARD_VARIANT: CardVariant = "standard";

export const VARIANT_LABELS: Record<CardVariant, string> = {
  standard: "Standard",
  foil: "Foil",
  reverse_holo: "Reverse Holo",
  first_edition: "1st Edition",
};

const WESTERN_AND_ASIAN_LANGUAGES = [
  "it",
  "en",
  "de",
  "fr",
  "es",
  "pt",
  "ja",
  "ko",
] as const;

export interface GameConfig {
  slug: GameSlug;
  name: string;
  ctGameId: number;
  ctCategoryId: number;
  defaultLanguage: string;
  supportedLanguages: readonly string[];
  variants: readonly CardVariant[];
  fallbackRarities: readonly string[];
}

export const CURATED_GAMES: readonly GameConfig[] = [
  {
    slug: "yugioh",
    name: "Yu-Gi-Oh!",
    ctGameId: 4,
    ctCategoryId: 44,
    defaultLanguage: "it",
    supportedLanguages: WESTERN_AND_ASIAN_LANGUAGES,
    variants: ["standard", "first_edition"],
    fallbackRarities: CARD_RARITIES,
  },
  {
    slug: "pokemon",
    name: "Pokémon",
    ctGameId: 5,
    ctCategoryId: 73,
    defaultLanguage: "it",
    supportedLanguages: WESTERN_AND_ASIAN_LANGUAGES,
    variants: ["standard", "reverse_holo"],
    fallbackRarities: [
      "Common",
      "Uncommon",
      "Rare",
      "Holo Rare",
      "Promo",
      "Ultra Rare",
      "Secret Rare",
      "Illustration Rare",
      "Special Illustration Rare",
      "Shiny Holo Rare",
      "Shiny Ultra Rare",
      "ACE Rare",
      "Futuristic Rare",
      "Fixed",
      "No Rarity",
      "Oversized",
    ],
  },
  {
    slug: "mtg",
    name: "Magic: The Gathering",
    ctGameId: 1,
    ctCategoryId: 1,
    defaultLanguage: "it",
    supportedLanguages: WESTERN_AND_ASIAN_LANGUAGES,
    variants: ["standard", "foil"],
    fallbackRarities: [
      "Common",
      "Uncommon",
      "Rare",
      "Mythic",
      "Special",
      "Bonus",
      "Token",
    ],
  },
  {
    slug: "onepiece",
    name: "One Piece",
    ctGameId: 15,
    ctCategoryId: 192,
    defaultLanguage: "en",
    supportedLanguages: ["en", "ja"],
    variants: ["standard"],
    fallbackRarities: [
      "Common",
      "Uncommon",
      "Rare",
      "Super Rare",
      "Secret Rare",
      "Alternate Art",
      "Leader",
      "DON!!",
      "Promo",
      "Special Rare",
      "Treasure Rare",
    ],
  },
] as const;

const GAME_BY_SLUG = new Map<GameSlug, GameConfig>(
  CURATED_GAMES.map((g) => [g.slug, g]),
);

const GAME_BY_ID = new Map<number, GameConfig>(
  CURATED_GAMES.map((g) => [g.ctGameId, g]),
);

export function isGameSlug(value: unknown): value is GameSlug {
  return (
    typeof value === "string" &&
    (GAME_SLUGS as readonly string[]).includes(value)
  );
}

export function getGameConfig(slug: GameSlug): GameConfig {
  const config = GAME_BY_SLUG.get(slug);
  if (!config) {
    throw new Error(`Unknown game slug: ${String(slug)}`);
  }
  return config;
}

export function getGameConfigById(id: number): GameConfig | undefined {
  return GAME_BY_ID.get(id);
}

export function isVariantAllowedForGame(
  slug: GameSlug,
  variant: CardVariant,
): boolean {
  return getGameConfig(slug).variants.includes(variant);
}

const CT_LANGUAGE_MAP: Record<string, string> = {
  ja: "jp",
  ko: "kr",
};

/** Maps app ISO language codes (e.g. `ja`, `ko`) to CardTrader `properties_hash` codes (`jp`, `kr`). */
export function toCardTraderLanguage(lang: string): string {
  const normalized = lang.trim().toLowerCase();
  return CT_LANGUAGE_MAP[normalized] ?? normalized;
}
