import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { cards, cardCopies } from "../db/schema";
import { isPriceStale, PRICE_TTL_MS } from "../lib/card-constants";
import {
  DEFAULT_CARD_VARIANT,
  toCardTraderLanguage,
  type CardVariant,
} from "../lib/games";
import {
  defaultCardTraderClient,
  type CardTraderClient,
  type MarketplaceProduct,
} from "./cardtrader";
import {
  extractListingLanguage,
  getGameAdapter,
  getGameAdapterById,
  type GameAdapter,
} from "./game-adapters";

export type { MarketplaceProduct } from "./cardtrader";

async function getDb() {
  return (await import("../db")).db;
}

export interface ComputeLowestMeanCentsOptions {
  gameId?: number;
  adapter?: GameAdapter;
  variant?: CardVariant;
}

export function computeLowestMeanCents(
  listings: MarketplaceProduct[],
  condition: string,
  language: string,
  options?: ComputeLowestMeanCentsOptions,
): number | null {
  const adapter =
    options?.adapter ??
    (options?.gameId != null ? getGameAdapterById(options.gameId) : undefined) ??
    getGameAdapter("yugioh");
  const variant = options?.variant ?? DEFAULT_CARD_VARIANT;
  const targetLang = toCardTraderLanguage(language);

  const prices = listings
    .filter(
      (item) =>
        item.graded === false &&
        item.properties_hash?.condition === condition &&
        extractListingLanguage(item.properties_hash, adapter).toLowerCase() ===
          targetLang &&
        adapter.matchesVariant(item.properties_hash, variant) &&
        typeof item.price?.cents === "number" &&
        Number.isFinite(item.price.cents),
    )
    .map((item) => item.price!.cents!)
    .sort((a, b) => a - b)
    .slice(0, 10);

  if (prices.length === 0) return null;

  // Exclude extreme high-price outliers (e.g. 10k€ troll listings) relative to the floor price
  const floor = prices[0];
  const maxAllowed = Math.max(floor * 3, floor + 500);
  const inMarket = prices.filter((p) => p <= maxAllowed);

  const sum = inMarket.reduce((acc, p) => acc + p, 0);
  return Math.round(sum / inMarket.length);
}

interface RefreshableCopy {
  id: number;
  gameId: number;
  blueprintId: number | null;
  condition: string;
  language: string;
  variant: CardVariant;
  priceUpdatedAt: Date | null;
}

async function refreshCopies(
  copies: RefreshableCopy[],
  force: boolean,
  cardTrader: CardTraderClient,
): Promise<{ refreshedCopies: number; blueprintsQueried: number }> {
  const byBlueprint = new Map<number, RefreshableCopy[]>();
  for (const copy of copies) {
    if (copy.blueprintId == null) continue;
    if (!force && !isPriceStale(copy.priceUpdatedAt)) continue;
    const list = byBlueprint.get(copy.blueprintId) ?? [];
    list.push(copy);
    byBlueprint.set(copy.blueprintId, list);
  }

  if (byBlueprint.size === 0) {
    return { refreshedCopies: 0, blueprintsQueried: 0 };
  }

  const db = await getDb();
  let refreshedCopies = 0;
  for (const [blueprintId, group] of byBlueprint) {
    const listings = await cardTrader.listMarketplaceProducts(blueprintId);
    const now = new Date();

    for (const copy of group) {
      const meanCents = computeLowestMeanCents(
        listings,
        copy.condition,
        copy.language,
        { gameId: copy.gameId, variant: copy.variant },
      );
      await db
        .update(cardCopies)
        .set({ cachedPriceCents: meanCents, priceUpdatedAt: now })
        .where(eq(cardCopies.id, copy.id));
      refreshedCopies++;
    }
  }

  return { refreshedCopies, blueprintsQueried: byBlueprint.size };
}

export async function refreshCardPrices(
  cardId: number,
  force = false,
  cardTrader: CardTraderClient = defaultCardTraderClient,
) {
  const db = await getDb();
  const copies = await db
    .select({
      id: cardCopies.id,
      gameId: cards.gameId,
      blueprintId: cardCopies.blueprintId,
      condition: cardCopies.condition,
      language: cardCopies.language,
      variant: cardCopies.variant,
      priceUpdatedAt: cardCopies.priceUpdatedAt,
    })
    .from(cardCopies)
    .innerJoin(cards, eq(cardCopies.cardId, cards.id))
    .where(eq(cardCopies.cardId, cardId));

  return refreshCopies(copies, force, cardTrader);
}

export interface RefreshAllStalePricesOptions {
  gameId?: number;
  cardTrader?: CardTraderClient;
}

export async function refreshAllStalePrices(
  optionsOrClient?: CardTraderClient | RefreshAllStalePricesOptions,
) {
  const isClient =
    optionsOrClient != null && "listMarketplaceProducts" in optionsOrClient;
  const cardTrader = isClient
    ? optionsOrClient
    : (optionsOrClient?.cardTrader ?? defaultCardTraderClient);
  const gameId = isClient ? undefined : optionsOrClient?.gameId;

  const staleBefore = new Date(Date.now() - PRICE_TTL_MS);
  const db = await getDb();
  const copies = await db
    .select({
      id: cardCopies.id,
      gameId: cards.gameId,
      blueprintId: cardCopies.blueprintId,
      condition: cardCopies.condition,
      language: cardCopies.language,
      variant: cardCopies.variant,
      priceUpdatedAt: cardCopies.priceUpdatedAt,
    })
    .from(cardCopies)
    .innerJoin(cards, eq(cardCopies.cardId, cards.id))
    .where(
      and(
        isNotNull(cardCopies.blueprintId),
        gameId != null ? eq(cards.gameId, gameId) : undefined,
        or(
          isNull(cardCopies.priceUpdatedAt),
          lt(cardCopies.priceUpdatedAt, staleBefore),
        ),
      ),
    );

  return refreshCopies(copies, true, cardTrader);
}
