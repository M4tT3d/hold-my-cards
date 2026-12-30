import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { db } from "~/db";
import {
  binderPages,
  binders,
  binderSlots,
  cardCopies,
  cards,
  ctBlueprints,
  games,
} from "~/db/schema";
import { computeBinderStats } from "~/lib/binder-layout";
import { PRICE_TTL_MS } from "~/lib/card-constants";
import { CURATED_GAMES, type CardVariant, type GameSlug } from "~/lib/games";
import { imageProxyUrl } from "~/server/card-media";

export interface DashboardGameStats {
  gameId: number;
  slug: GameSlug;
  name: string;
  totalValueCents: number;
  sharePercent: number;
  uniqueCards: number;
  totalCopies: number;
  binderCount: number;
  blueprintCount: number;
  lastSyncedAt: string | null;
}

export interface DashboardTopCard {
  copyId: number;
  cardId: number;
  name: string;
  gameSlug: GameSlug;
  gameName: string;
  rarity: string;
  variant: CardVariant;
  unitPriceCents: number;
  quantity: number;
  thumbnailUrl: string | null;
}

export interface DashboardRecentBinder {
  id: string;
  name: string;
  color: string;
  gameSlug: GameSlug;
  gameName: string;
  cardCount: number;
  totalValueCents: number;
  updatedAt: string;
}

export interface DashboardSummary {
  totalValueCents: number;
  totalCopies: number;
  uniqueCards: number;
  totalBinders: number;
  pricedCopies: number;
  unpricedCopies: number;
  staleCopies: number;
  games: DashboardGameStats[];
  topCards: DashboardTopCard[];
  recentBinders: DashboardRecentBinder[];
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const staleBefore = new Date(Date.now() - PRICE_TTL_MS);
  const isStaleExpr = and(
    isNotNull(cardCopies.blueprintId),
    or(
      isNull(cardCopies.priceUpdatedAt),
      lt(cardCopies.priceUpdatedAt, staleBefore),
    ),
  );

  const [
    gameRows,
    copyAggRows,
    cardCountRows,
    binderCountRows,
    blueprintCountRows,
    topCardRows,
    recentBinderRows,
  ] = await Promise.all([
    db.select().from(games),
    db
      .select({
        gameId: cards.gameId,
        totalValueCents:
          sql<number>`COALESCE(SUM(CASE WHEN ${cardCopies.cachedPriceCents} IS NOT NULL THEN ${cardCopies.cachedPriceCents} * ${cardCopies.quantity} ELSE 0 END), 0)`.mapWith(
            Number,
          ),
        totalCopies:
          sql<number>`COALESCE(SUM(${cardCopies.quantity}), 0)`.mapWith(Number),
        pricedCopies:
          sql<number>`COALESCE(SUM(CASE WHEN ${cardCopies.cachedPriceCents} IS NOT NULL THEN ${cardCopies.quantity} ELSE 0 END), 0)`.mapWith(
            Number,
          ),
        staleCopies:
          sql<number>`COALESCE(SUM(CASE WHEN ${isStaleExpr} THEN ${cardCopies.quantity} ELSE 0 END), 0)`.mapWith(
            Number,
          ),
      })
      .from(cardCopies)
      .innerJoin(cards, eq(cardCopies.cardId, cards.id))
      .groupBy(cards.gameId),
    db
      .select({
        gameId: cards.gameId,
        count: sql<number>`COUNT(*)`.mapWith(Number),
      })
      .from(cards)
      .groupBy(cards.gameId),
    db
      .select({
        gameId: binders.gameId,
        count: sql<number>`COUNT(*)`.mapWith(Number),
      })
      .from(binders)
      .groupBy(binders.gameId),
    db
      .select({
        gameId: ctBlueprints.gameId,
        count: sql<number>`COUNT(*)`.mapWith(Number),
      })
      .from(ctBlueprints)
      .groupBy(ctBlueprints.gameId),
    db
      .select({
        copyId: cardCopies.id,
        cardId: cards.id,
        cardName: cards.name,
        localizedNames: ctBlueprints.localizedNames,
        gameSlug: games.slug,
        gameName: games.name,
        rarity: cardCopies.rarity,
        variant: cardCopies.variant,
        unitPriceCents: cardCopies.cachedPriceCents,
        quantity: cardCopies.quantity,
        frontS3Key: cardCopies.frontS3Key,
        blueprintImageUrl: ctBlueprints.imageUrl,
      })
      .from(cardCopies)
      .innerJoin(cards, eq(cardCopies.cardId, cards.id))
      .innerJoin(games, eq(cards.gameId, games.id))
      .leftJoin(ctBlueprints, eq(cardCopies.blueprintId, ctBlueprints.id))
      .where(isNotNull(cardCopies.cachedPriceCents))
      .orderBy(desc(cardCopies.cachedPriceCents), desc(cardCopies.quantity))
      .limit(5),
    db
      .select({
        id: binders.id,
        name: binders.name,
        color: binders.color,
        gameSlug: games.slug,
        gameName: games.name,
        updatedAt: binders.updatedAt,
      })
      .from(binders)
      .innerJoin(games, eq(binders.gameId, games.id))
      .orderBy(desc(binders.updatedAt))
      .limit(4),
  ]);

  let totalValueCents = 0;
  let totalCopies = 0;
  let pricedCopies = 0;
  let staleCopies = 0;
  const copyAggByGameId = new Map<number, (typeof copyAggRows)[number]>();
  for (const row of copyAggRows) {
    copyAggByGameId.set(row.gameId, row);
    totalValueCents += row.totalValueCents;
    totalCopies += row.totalCopies;
    pricedCopies += row.pricedCopies;
    staleCopies += row.staleCopies;
  }

  let uniqueCards = 0;
  const cardCountByGameId = new Map<number, number>();
  for (const row of cardCountRows) {
    cardCountByGameId.set(row.gameId, row.count);
    uniqueCards += row.count;
  }

  let totalBinders = 0;
  const binderCountByGameId = new Map<number, number>();
  for (const row of binderCountRows) {
    binderCountByGameId.set(row.gameId, row.count);
    totalBinders += row.count;
  }

  const blueprintCountByGameId = new Map(
    blueprintCountRows.map((r) => [r.gameId, r.count]),
  );
  const gameBySlug = new Map(gameRows.map((g) => [g.slug, g]));

  const gameStats: DashboardGameStats[] = CURATED_GAMES.map((cfg) => {
    const dbGame = gameBySlug.get(cfg.slug);
    const gameId = dbGame?.id ?? cfg.ctGameId;
    const agg = dbGame ? copyAggByGameId.get(dbGame.id) : undefined;
    const gameValueCents = agg?.totalValueCents ?? 0;

    return {
      gameId,
      slug: cfg.slug,
      name: dbGame?.name ?? cfg.name,
      totalValueCents: gameValueCents,
      sharePercent:
        totalValueCents > 0
          ? Math.round((gameValueCents / totalValueCents) * 1000) / 10
          : 0,
      uniqueCards: dbGame ? (cardCountByGameId.get(dbGame.id) ?? 0) : 0,
      totalCopies: agg?.totalCopies ?? 0,
      binderCount: dbGame ? (binderCountByGameId.get(dbGame.id) ?? 0) : 0,
      blueprintCount: dbGame ? (blueprintCountByGameId.get(dbGame.id) ?? 0) : 0,
      lastSyncedAt: dbGame?.lastSyncedAt
        ? dbGame.lastSyncedAt.toISOString()
        : null,
    };
  });

  const topCards: DashboardTopCard[] = topCardRows.map((row) => ({
    copyId: row.copyId,
    cardId: row.cardId,
    name: row.localizedNames?.it?.trim() || row.cardName,
    gameSlug: row.gameSlug,
    gameName: row.gameName,
    rarity: row.rarity,
    variant: row.variant,
    unitPriceCents: row.unitPriceCents ?? 0,
    quantity: row.quantity,
    thumbnailUrl:
      imageProxyUrl(row.frontS3Key) ?? row.blueprintImageUrl ?? null,
  }));

  const slotsByBinder = new Map<
    string,
    Array<{ isMissing: boolean; priceCents: number | null }>
  >();

  if (recentBinderRows.length > 0) {
    const binderIds = recentBinderRows.map((b) => b.id);
    const pageRows = await db
      .select({ id: binderPages.id, binderId: binderPages.binderId })
      .from(binderPages)
      .where(inArray(binderPages.binderId, binderIds));

    if (pageRows.length > 0) {
      const pageToBinder = new Map(pageRows.map((p) => [p.id, p.binderId]));
      const slotRows = await db
        .select({
          pageId: binderSlots.pageId,
          isMissing: binderSlots.isMissing,
          priceCents: cardCopies.cachedPriceCents,
        })
        .from(binderSlots)
        .leftJoin(cardCopies, eq(binderSlots.cardCopyId, cardCopies.id))
        .where(
          inArray(
            binderSlots.pageId,
            pageRows.map((p) => p.id),
          ),
        );

      for (const s of slotRows) {
        const bId = pageToBinder.get(s.pageId);
        if (!bId) continue;
        const list = slotsByBinder.get(bId) ?? [];
        list.push({ isMissing: s.isMissing, priceCents: s.priceCents });
        slotsByBinder.set(bId, list);
      }
    }
  }

  const recentBinders: DashboardRecentBinder[] = recentBinderRows.map((b) => {
    const stats = computeBinderStats(slotsByBinder.get(b.id) ?? []);
    return {
      id: b.id,
      name: b.name,
      color: b.color,
      gameSlug: b.gameSlug,
      gameName: b.gameName,
      cardCount: stats.cards,
      totalValueCents: stats.valueCents,
      updatedAt: b.updatedAt.toISOString(),
    };
  });

  return {
    totalValueCents,
    totalCopies,
    uniqueCards,
    totalBinders,
    pricedCopies,
    unpricedCopies: Math.max(0, totalCopies - pricedCopies),
    staleCopies,
    games: gameStats,
    topCards,
    recentBinders,
  };
}
