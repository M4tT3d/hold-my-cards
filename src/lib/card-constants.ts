export const CARD_CONDITIONS = [
  'Near Mint',
  'Slightly Played',
  'Moderately Played',
  'Played',
  'Heavily Played',
  'Poor',
] as const

export type CardCondition = (typeof CARD_CONDITIONS)[number]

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

export function formatPriceCents(cents: number | null | undefined): string {
  if (cents == null) return 'N/D'
  return `€${(cents / 100).toFixed(2)}`
}
