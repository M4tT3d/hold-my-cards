export const CARD_CONDITIONS = [
  'Near Mint',
  'Slightly Played',
  'Moderately Played',
  'Played',
  'Heavily Played',
  'Poor',
] as const

export type CardCondition = (typeof CARD_CONDITIONS)[number]

export const CARD_RARITIES = [
  'Common',
  'Rare',
  'Super Rare',
  'Ultra Rare',
  'Secret Rare',
  'Ultimate Rare',
  'Quarter Century Secret Rare',
  'Platinum Secret Rare',
  'Starlight Rare',
  "Collector's Rare",
  'Starfoil Rare',
  'Gold Rare',
  'Shatterfoil Rare',
  'Mosaic Rare',
  'Parallel Rare',
  'Gold Secret Rare',
  'Premium Gold Rare',
  'Ghost Rare',
  'Ultra Parallel Rare',
  'Grand Master Rare',
  'Platinum Rare',
  "Ultra Pharaoh's Rare",
  "Secret Pharaoh's Rare",
  'Holographic Rare',
  'Special',
  'Token',
] as const

export const SUPPORTED_LANGUAGES = [
  { code: 'it', label: 'IT (Italian)' },
  { code: 'en', label: 'EN (English)' },
  { code: 'de', label: 'DE (German)' },
  { code: 'fr', label: 'FR (French)' },
  { code: 'es', label: 'ES (Spanish)' },
  { code: 'pt', label: 'PT (Portuguese)' },
  { code: 'ja', label: 'JA (Japanese)' },
  { code: 'ko', label: 'KO (Korean)' },
] as const

export const PRICE_TTL_MS = 12 * 60 * 60 * 1000

export function isPriceStale(
  priceUpdatedAt: Date | string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!priceUpdatedAt) return true
  const updatedMs =
    priceUpdatedAt instanceof Date
      ? priceUpdatedAt.getTime()
      : new Date(priceUpdatedAt).getTime()
  return !Number.isFinite(updatedMs) || nowMs - updatedMs >= PRICE_TTL_MS
}

export function formatPriceCents(cents: number | null | undefined): string {
  if (cents == null) return 'N/D'
  return `€${(cents / 100).toFixed(2)}`
}
