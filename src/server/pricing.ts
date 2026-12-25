import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { db } from "~/db";
import { cardCopies } from "~/db/schema";
import { isPriceStale, PRICE_TTL_MS } from "~/lib/card-constants";
import { cardTraderFetch } from "./cardtrader";

export interface MarketplaceProduct {
  graded?: boolean;
  price?: {
    cents?: number;
    currency?: string;
  };
  properties_hash?: {
    condition?: string;
    yugioh_language?: string;
  };
}

export function computeLowestMeanCents(
  listings: MarketplaceProduct[],
  condition: string,
  language: string,
): number | null {
  const targetLang = language.toLowerCase();
  const prices = listings
    .filter(
      (item) =>
        item.graded === false &&
        item.properties_hash?.condition === condition &&
        (item.properties_hash?.yugioh_language ?? "").toLowerCase() ===
          targetLang &&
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
  blueprintId: number | null;
  condition: string;
  language: string;
  priceUpdatedAt: Date | null;
}

async function refreshCopies(
  copies: RefreshableCopy[],
  force: boolean,
): Promise<{ refreshedCopies: number; blueprintsQueried: number }> {
  const byBlueprint = new Map<number, RefreshableCopy[]>();
  for (const copy of copies) {
    if (copy.blueprintId == null) continue;
    if (!force && !isPriceStale(copy.priceUpdatedAt)) continue;
    const list = byBlueprint.get(copy.blueprintId) ?? [];
    list.push(copy);
    byBlueprint.set(copy.blueprintId, list);
  }

  let refreshedCopies = 0;
  for (const [blueprintId, group] of byBlueprint) {
    const payload = await cardTraderFetch<
      Record<string, MarketplaceProduct[] | undefined>
    >(`/marketplace/products?blueprint_id=${blueprintId}`);
    const listings = payload[String(blueprintId)] ?? [];
    const now = new Date();

    for (const copy of group) {
      const meanCents = computeLowestMeanCents(
        listings,
        copy.condition,
        copy.language,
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

export async function refreshCardPrices(cardId: number, force = false) {
  const copies = await db
    .select({
      id: cardCopies.id,
      blueprintId: cardCopies.blueprintId,
      condition: cardCopies.condition,
      language: cardCopies.language,
      priceUpdatedAt: cardCopies.priceUpdatedAt,
    })
    .from(cardCopies)
    .where(eq(cardCopies.cardId, cardId));

  return refreshCopies(copies, force);
}

export async function refreshAllStalePrices() {
  const staleBefore = new Date(Date.now() - PRICE_TTL_MS);
  const copies = await db
    .select({
      id: cardCopies.id,
      blueprintId: cardCopies.blueprintId,
      condition: cardCopies.condition,
      language: cardCopies.language,
      priceUpdatedAt: cardCopies.priceUpdatedAt,
    })
    .from(cardCopies)
    .where(
      and(
        isNotNull(cardCopies.blueprintId),
        or(
          isNull(cardCopies.priceUpdatedAt),
          lt(cardCopies.priceUpdatedAt, staleBefore),
        ),
      ),
    );

  return refreshCopies(copies, true);
}
