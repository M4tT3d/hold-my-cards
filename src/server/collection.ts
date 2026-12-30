import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  cardCopies,
  cards,
  ctBlueprints,
  games,
} from "~/db/schema";
import {
  DEFAULT_GAME_ID,
  DEFAULT_GAME_NAME,
  normalizeCondition,
  normalizeLanguage,
  type CardCondition,
} from "~/lib/card-constants";
import {
  DEFAULT_CARD_VARIANT,
  getGameConfigById,
  type CardVariant,
  type GameSlug,
} from "~/lib/games";
import { findBlueprintById } from "./blueprints";
import {
  defaultCardMediaStore,
  imageProxyUrl,
  isLocalMediaUrl,
  type CardMediaStore,
  type MediaTransaction,
} from "./card-media";

export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface UpsertCardCopyInput {
  gameId?: number;
  blueprintId?: number | null;
  name?: string;
  setNumber?: string;
  rarity?: string;
  condition?: string;
  language?: string;
  variant?: CardVariant;
  quantity?: number;
  frontBuffer?: Buffer | null;
  backBuffer?: Buffer | null;
  frontStagingKey?: string | null;
  backStagingKey?: string | null;
}

export interface UpsertCardCopyOptions {
  tx?: DbTransaction;
  mediaTx?: MediaTransaction;
  mediaStore?: CardMediaStore;
}

export interface CardSummary {
  id: number;
  gameId: number;
  gameSlug: GameSlug;
  gameName: string;
  name: string;
  totalQuantity: number;
  estimatedValueCents: number | null;
  rarities: string[];
  languages: string[];
  conditions: string[];
  thumbnailUrl: string | null;
  createdAt: string;
}

export interface CardCopyDetail {
  id: number;
  cardId: number;
  blueprintId: number | null;
  setNumber: string;
  rarity: string;
  condition: string;
  language: string;
  variant: CardVariant;
  quantity: number;
  frontS3Key: string | null;
  backS3Key: string | null;
  frontUrl: string | null;
  backUrl: string | null;
  blueprintImageUrl: string | null;
  expansionCode: string | null;
  expansionName: string | null;
  cachedPriceCents: number | null;
  priceUpdatedAt: string | null;
  createdAt: string;
}

export interface CardDetail {
  id: number;
  gameId: number;
  gameSlug: GameSlug;
  gameName: string;
  name: string;
  totalQuantity: number;
  estimatedValueCents: number | null;
  copies: CardCopyDetail[];
}

export interface ListCardsFilters {
  q?: string;
  gameId?: number;
  rarity?: string;
  language?: string;
  condition?: string;
  sort?: "name" | "quantity" | "value" | "price_desc";
}

export interface UpdateCardCopyInput {
  name?: string;
  setNumber?: string;
  rarity?: string;
  quantity?: number;
  condition?: string;
  language?: string;
  variant?: CardVariant;
  blueprintId?: number | null;
  cachedPriceCents?: number | null;
}

export function normalizeVariantForGame(
  gameId: number,
  variant?: string | null,
): CardVariant {
  const gameConfig = getGameConfigById(gameId);
  const candidate = variant?.trim() as CardVariant | undefined;
  if (candidate && gameConfig?.variants.includes(candidate)) {
    return candidate;
  }
  return DEFAULT_CARD_VARIANT;
}

function buildCardCopyMatchWhere(params: {
  blueprintId: number | null;
  cardId: number;
  setNumber: string;
  rarity: string;
  condition: CardCondition;
  language: string;
  variant: CardVariant;
  excludeCopyId?: number;
}) {
  const base =
    params.blueprintId != null
      ? and(
          eq(cardCopies.blueprintId, params.blueprintId),
          eq(cardCopies.condition, params.condition),
          eq(cardCopies.language, params.language),
          eq(cardCopies.variant, params.variant),
        )
      : and(
          isNull(cardCopies.blueprintId),
          eq(cardCopies.cardId, params.cardId),
          eq(cardCopies.setNumber, params.setNumber),
          eq(cardCopies.rarity, params.rarity),
          eq(cardCopies.condition, params.condition),
          eq(cardCopies.language, params.language),
          eq(cardCopies.variant, params.variant),
        );

  return params.excludeCopyId != null
    ? and(ne(cardCopies.id, params.excludeCopyId), base)
    : base;
}

async function upsertCardRow(
  executor: Pick<typeof db, "insert">,
  gameId: number,
  name: string,
) {
  const [card] = await executor
    .insert(cards)
    .values({ gameId, name })
    .onConflictDoUpdate({
      target: [cards.gameId, cards.name],
      set: { name: sql`excluded.name` },
    })
    .returning();
  return card;
}

async function deleteOrphanCardIfEmpty(cardId: number) {
  const [remaining] = await db
    .select({ id: cardCopies.id })
    .from(cardCopies)
    .where(eq(cardCopies.cardId, cardId))
    .limit(1);
  if (!remaining) {
    await db.delete(cards).where(eq(cards.id, cardId));
  }
}

export async function upsertCardCopy(
  input: UpsertCardCopyInput,
  options: UpsertCardCopyOptions = {},
) {
  const mediaStore = options.mediaStore ?? defaultCardMediaStore;

  const blueprint =
    input.blueprintId != null
      ? await findBlueprintById(input.blueprintId)
      : null;
  if (input.blueprintId != null && !blueprint) {
    throw new Error(`Blueprint ${input.blueprintId} not found`);
  }

  const gameId = blueprint?.gameId ?? input.gameId ?? DEFAULT_GAME_ID;
  const gameConfig = getGameConfigById(gameId);
  const condition = normalizeCondition(input.condition);
  const language = normalizeLanguage(
    input.language ?? gameConfig?.defaultLanguage,
  );
  const variant = normalizeVariantForGame(gameId, input.variant);
  const quantity = Math.max(1, Math.floor(input.quantity ?? 1));
  const cardName = (blueprint?.nameEn ?? input.name ?? "").trim();
  const setNumber = (
    blueprint
      ? `${blueprint.expansionCode.toUpperCase()}-${blueprint.collectorNumber}`
      : (input.setNumber ?? "")
  ).trim();
  const rarity = (blueprint?.rarity ?? input.rarity ?? "").trim() || "Common";

  if (!cardName) throw new Error("Card name is required");
  if (!blueprint && !setNumber) {
    throw new Error("Set number is required for freeform entries");
  }

  const runInTransaction = async (
    tx: DbTransaction,
    mediaTx: MediaTransaction,
  ) => {
    await tx
      .insert(games)
      .values({
        id: gameId,
        name: gameConfig?.name ?? DEFAULT_GAME_NAME,
        slug: gameConfig?.slug ?? "yugioh",
      })
      .onConflictDoNothing({ target: games.id });

    const card = await upsertCardRow(tx, gameId, cardName);

    const scans =
      input.frontStagingKey || input.backStagingKey
        ? await mediaTx.promoteStagedScanPair(
            card.id,
            input.frontStagingKey,
            input.backStagingKey,
          )
        : input.frontBuffer || input.backBuffer
          ? await mediaTx.uploadCardScanPair(
              card.id,
              input.frontBuffer,
              input.backBuffer,
            )
          : { frontKey: null, backKey: null };

    const [existing] = await tx
      .select()
      .from(cardCopies)
      .where(
        buildCardCopyMatchWhere({
          blueprintId: blueprint?.id ?? null,
          cardId: card.id,
          setNumber,
          rarity,
          condition,
          language,
          variant,
        }),
      )
      .limit(1);

    if (existing) {
      mediaTx.markSuperseded(
        scans.frontKey ? existing.frontS3Key : null,
        scans.backKey ? existing.backS3Key : null,
      );

      const [updated] = await tx
        .update(cardCopies)
        .set({
          quantity: existing.quantity + quantity,
          frontS3Key: scans.frontKey ?? existing.frontS3Key,
          backS3Key: scans.backKey ?? existing.backS3Key,
        })
        .where(eq(cardCopies.id, existing.id))
        .returning();

      return { card, copy: updated, merged: true, blueprint, language };
    }

    const [inserted] = await tx
      .insert(cardCopies)
      .values({
        cardId: card.id,
        blueprintId: blueprint?.id ?? null,
        setNumber,
        rarity,
        condition,
        language,
        variant,
        quantity,
        frontS3Key: scans.frontKey,
        backS3Key: scans.backKey,
      })
      .returning();

    return { card, copy: inserted, merged: false, blueprint, language };
  };

  const ownsMediaTx = !options.mediaTx;
  const mediaTx = options.mediaTx ?? mediaStore.begin();

  try {
    const result = options.tx
      ? await runInTransaction(options.tx, mediaTx)
      : await db.transaction((tx) => runInTransaction(tx, mediaTx));

    if (ownsMediaTx) {
      await mediaTx.commit();
    }
    return result;
  } catch (err) {
    if (ownsMediaTx) {
      await mediaTx.rollback();
    }
    throw err;
  }
}

export interface CardCopyQueryRow {
  cardId: number;
  gameId: number;
  gameSlug: GameSlug;
  gameName: string;
  cardName: string;
  cardCreatedAt: Date;
  copyId: number;
  setNumber: string;
  rarity: string;
  condition: string;
  language: string;
  quantity: number;
  frontS3Key: string | null;
  cachedPriceCents: number | null;
  blueprintImageUrl: string | null;
  blueprintNameEn: string | null;
  localizedNames: Record<string, string> | null;
}

export function aggregateCardRows(
  rows: CardCopyQueryRow[],
  filters: ListCardsFilters = {},
) {
  const qLower = filters.q?.trim().toLowerCase() ?? "";
  const rarityFilter = filters.rarity?.trim() ?? "";
  const languageFilter = filters.language?.trim().toLowerCase() ?? "";
  const conditionFilter = filters.condition?.trim() ?? "";

  const allRarities = new Set<string>();
  const allLanguages = new Set<string>();
  const allConditions = new Set<string>();

  const grouped = new Map<
    number,
    {
      id: number;
      gameId: number;
      gameSlug: GameSlug;
      gameName: string;
      name: string;
      createdAt: Date;
      totalQuantity: number;
      estimatedValueCents: number;
      hasAnyPrice: boolean;
      rarities: Set<string>;
      languages: Set<string>;
      conditions: Set<string>;
      thumbnailUrl: string | null;
      matchedQuery: boolean;
    }
  >();

  for (const row of rows) {
    if (filters.gameId != null && row.gameId !== filters.gameId) continue;

    if (row.rarity) allRarities.add(row.rarity);
    if (row.language) allLanguages.add(row.language);
    if (row.condition) allConditions.add(row.condition);

    if (rarityFilter && row.rarity !== rarityFilter) continue;
    if (languageFilter && row.language.toLowerCase() !== languageFilter) {
      continue;
    }
    if (conditionFilter && row.condition !== conditionFilter) continue;

    const matchesQuery =
      !qLower ||
      row.cardName.toLowerCase().includes(qLower) ||
      row.setNumber.toLowerCase().includes(qLower) ||
      (row.blueprintNameEn?.toLowerCase().includes(qLower) ?? false) ||
      Object.values(row.localizedNames ?? {}).some((localized) =>
        localized.toLowerCase().includes(qLower),
      );

    let group = grouped.get(row.cardId);
    if (!group) {
      group = {
        id: row.cardId,
        gameId: row.gameId,
        gameSlug: row.gameSlug,
        gameName: row.gameName,
        name: row.cardName,
        createdAt: row.cardCreatedAt,
        totalQuantity: 0,
        estimatedValueCents: 0,
        hasAnyPrice: false,
        rarities: new Set(),
        languages: new Set(),
        conditions: new Set(),
        thumbnailUrl: null,
        matchedQuery: false,
      };
      grouped.set(row.cardId, group);
    }

    if (matchesQuery) group.matchedQuery = true;
    group.totalQuantity += row.quantity;
    if (row.cachedPriceCents != null) {
      group.estimatedValueCents += row.cachedPriceCents * row.quantity;
      group.hasAnyPrice = true;
    }
    if (row.rarity) group.rarities.add(row.rarity);
    if (row.language) group.languages.add(row.language);
    if (row.condition) group.conditions.add(row.condition);

    const candidateThumb =
      imageProxyUrl(row.frontS3Key) ?? row.blueprintImageUrl ?? null;
    if (!group.thumbnailUrl && candidateThumb) {
      group.thumbnailUrl = candidateThumb;
    } else if (
      row.frontS3Key &&
      group.thumbnailUrl &&
      !isLocalMediaUrl(group.thumbnailUrl)
    ) {
      group.thumbnailUrl = imageProxyUrl(row.frontS3Key);
    }
  }

  const summaries: CardSummary[] = [];
  for (const g of grouped.values()) {
    if (!g.matchedQuery) continue;
    summaries.push({
      id: g.id,
      gameId: g.gameId,
      gameSlug: g.gameSlug,
      gameName: g.gameName,
      name: g.name,
      totalQuantity: g.totalQuantity,
      estimatedValueCents: g.hasAnyPrice ? g.estimatedValueCents : null,
      rarities: Array.from(g.rarities).sort(),
      languages: Array.from(g.languages).sort(),
      conditions: Array.from(g.conditions),
      thumbnailUrl: g.thumbnailUrl,
      createdAt: g.createdAt.toISOString(),
    });
  }

  const sortBy = filters.sort ?? "name";
  summaries.sort((a, b) => {
    if (sortBy === "quantity") return b.totalQuantity - a.totalQuantity;
    if (sortBy === "value" || sortBy === "price_desc") {
      return (b.estimatedValueCents ?? -1) - (a.estimatedValueCents ?? -1);
    }
    return a.name.localeCompare(b.name);
  });

  const totalCopies = summaries.reduce((acc, c) => acc + c.totalQuantity, 0);
  const totalValueCents = summaries.reduce(
    (acc, c) => acc + (c.estimatedValueCents ?? 0),
    0,
  );

  return {
    cards: summaries,
    totalCards: summaries.length,
    totalCopies,
    totalValueCents,
    facets: {
      rarities: Array.from(allRarities).sort(),
      languages: Array.from(allLanguages).sort(),
      conditions: Array.from(allConditions),
    },
  };
}

export async function listCards(filters: ListCardsFilters = {}) {
  const rows = await db
    .select({
      cardId: cards.id,
      gameId: cards.gameId,
      gameSlug: games.slug,
      gameName: games.name,
      cardName: cards.name,
      cardCreatedAt: cards.createdAt,
      copyId: cardCopies.id,
      setNumber: cardCopies.setNumber,
      rarity: cardCopies.rarity,
      condition: cardCopies.condition,
      language: cardCopies.language,
      quantity: cardCopies.quantity,
      frontS3Key: cardCopies.frontS3Key,
      cachedPriceCents: cardCopies.cachedPriceCents,
      blueprintImageUrl: ctBlueprints.imageUrl,
      blueprintNameEn: ctBlueprints.nameEn,
      localizedNames: ctBlueprints.localizedNames,
    })
    .from(cards)
    .innerJoin(games, eq(games.id, cards.gameId))
    .innerJoin(cardCopies, eq(cardCopies.cardId, cards.id))
    .leftJoin(ctBlueprints, eq(ctBlueprints.id, cardCopies.blueprintId))
    .where(filters.gameId != null ? eq(cards.gameId, filters.gameId) : undefined)
    .orderBy(asc(cards.name), asc(cardCopies.id));

  return aggregateCardRows(rows, filters);
}

export async function getCardDetail(
  cardId: number,
): Promise<CardDetail | null> {
  const [cardRow] = await db
    .select({
      card: cards,
      gameSlug: games.slug,
      gameName: games.name,
    })
    .from(cards)
    .innerJoin(games, eq(games.id, cards.gameId))
    .where(eq(cards.id, cardId))
    .limit(1);

  if (!cardRow) return null;
  const { card, gameSlug, gameName } = cardRow;

  const rows = await db
    .select({
      copy: cardCopies,
      blueprint: ctBlueprints,
    })
    .from(cardCopies)
    .leftJoin(ctBlueprints, eq(ctBlueprints.id, cardCopies.blueprintId))
    .where(eq(cardCopies.cardId, cardId))
    .orderBy(desc(cardCopies.createdAt), asc(cardCopies.id));

  let totalQuantity = 0;
  let estimatedValueCents = 0;
  let hasAnyPrice = false;

  const copies: CardCopyDetail[] = rows.map(({ copy, blueprint }) => {
    totalQuantity += copy.quantity;
    if (copy.cachedPriceCents != null) {
      estimatedValueCents += copy.cachedPriceCents * copy.quantity;
      hasAnyPrice = true;
    }

    return {
      id: copy.id,
      cardId: copy.cardId,
      blueprintId: copy.blueprintId,
      setNumber: copy.setNumber,
      rarity: copy.rarity,
      condition: copy.condition,
      language: copy.language,
      variant: copy.variant,
      quantity: copy.quantity,
      frontS3Key: copy.frontS3Key,
      backS3Key: copy.backS3Key,
      frontUrl: imageProxyUrl(copy.frontS3Key),
      backUrl: imageProxyUrl(copy.backS3Key),
      blueprintImageUrl: blueprint?.imageUrl ?? null,
      expansionCode: blueprint?.expansionCode ?? null,
      expansionName: blueprint?.expansionName ?? null,
      cachedPriceCents: copy.cachedPriceCents,
      priceUpdatedAt: copy.priceUpdatedAt?.toISOString() ?? null,
      createdAt: copy.createdAt.toISOString(),
    };
  });

  return {
    id: card.id,
    gameId: card.gameId,
    gameSlug,
    gameName,
    name: card.name,
    totalQuantity,
    estimatedValueCents: hasAnyPrice ? estimatedValueCents : null,
    copies,
  };
}

export async function updateCardCopy(
  copyId: number,
  input: UpdateCardCopyInput,
) {
  const [existingRow] = await db
    .select({ copy: cardCopies, gameId: cards.gameId })
    .from(cardCopies)
    .innerJoin(cards, eq(cardCopies.cardId, cards.id))
    .where(eq(cardCopies.id, copyId))
    .limit(1);

  if (!existingRow) return { status: "not_found" as const };
  const existing = existingRow.copy;

  const nextQuantity =
    input.quantity != null
      ? Math.max(1, Math.floor(input.quantity))
      : existing.quantity;
  const nextCondition =
    input.condition !== undefined
      ? normalizeCondition(input.condition)
      : existing.condition;
  const nextLanguage =
    input.language !== undefined
      ? normalizeLanguage(input.language)
      : existing.language;

  let nextGameId = existingRow.gameId;
  let nextCardId = existing.cardId;
  let nextBlueprintId = existing.blueprintId;
  let nextSetNumber = existing.setNumber;
  let nextRarity = existing.rarity;
  let resetPrice =
    nextCondition !== existing.condition || nextLanguage !== existing.language;

  if (input.blueprintId !== undefined) {
    if (input.blueprintId === null) {
      nextBlueprintId = null;
      resetPrice = true;
    } else {
      const bp = await findBlueprintById(input.blueprintId);
      if (!bp) return { status: "blueprint_not_found" as const };

      const targetCard = await upsertCardRow(db, bp.gameId, bp.nameEn);
      nextGameId = bp.gameId;
      nextCardId = targetCard.id;
      nextBlueprintId = bp.id;
      nextSetNumber = `${bp.expansionCode.toUpperCase()}-${bp.collectorNumber}`;
      nextRarity = bp.rarity || existing.rarity;
      if (bp.id !== existing.blueprintId) resetPrice = true;
    }
  } else {
    if (input.name !== undefined) {
      const trimmedName = input.name.trim();
      if (trimmedName) {
        const [parentCard] = await db
          .select({ gameId: cards.gameId, name: cards.name })
          .from(cards)
          .where(eq(cards.id, existing.cardId))
          .limit(1);
        if (parentCard && trimmedName !== parentCard.name) {
          const targetCard = await upsertCardRow(
            db,
            parentCard.gameId,
            trimmedName,
          );
          nextCardId = targetCard.id;
        }
      }
    }
    if (input.setNumber !== undefined) {
      const trimmedSet = input.setNumber.trim();
      if (trimmedSet) nextSetNumber = trimmedSet;
    }
    if (input.rarity !== undefined) {
      const trimmedRarity = input.rarity.trim();
      if (trimmedRarity) nextRarity = trimmedRarity;
    }
  }

  const nextVariant =
    input.variant !== undefined
      ? normalizeVariantForGame(nextGameId, input.variant)
      : existing.variant;
  if (nextVariant !== existing.variant) resetPrice = true;

  let nextCachedPriceCents = resetPrice ? null : existing.cachedPriceCents;
  let nextPriceUpdatedAt = resetPrice ? null : existing.priceUpdatedAt;
  if (input.cachedPriceCents !== undefined) {
    nextCachedPriceCents =
      input.cachedPriceCents != null
        ? Math.max(0, Math.round(input.cachedPriceCents))
        : null;
    nextPriceUpdatedAt = nextCachedPriceCents != null ? new Date() : null;
  }

  const [collision] = await db
    .select({ id: cardCopies.id })
    .from(cardCopies)
    .where(
      buildCardCopyMatchWhere({
        excludeCopyId: copyId,
        blueprintId: nextBlueprintId,
        cardId: nextCardId,
        setNumber: nextSetNumber,
        rarity: nextRarity,
        condition: nextCondition,
        language: nextLanguage,
        variant: nextVariant,
      }),
    )
    .limit(1);

  if (collision) return { status: "conflict" as const };

  const [updated] = await db
    .update(cardCopies)
    .set({
      cardId: nextCardId,
      quantity: nextQuantity,
      condition: nextCondition,
      language: nextLanguage,
      variant: nextVariant,
      blueprintId: nextBlueprintId,
      setNumber: nextSetNumber,
      rarity: nextRarity,
      cachedPriceCents: nextCachedPriceCents,
      priceUpdatedAt: nextPriceUpdatedAt,
    })
    .where(eq(cardCopies.id, copyId))
    .returning();

  if (nextCardId !== existing.cardId) {
    await deleteOrphanCardIfEmpty(existing.cardId);
  }

  return { status: "ok" as const, copy: updated };
}

export async function updateCardCopyImages(
  copyId: number,
  frontBuffer: Buffer | null,
  backBuffer: Buffer | null,
  mediaStore: CardMediaStore = defaultCardMediaStore,
) {
  const [existing] = await db
    .select()
    .from(cardCopies)
    .where(eq(cardCopies.id, copyId))
    .limit(1);

  if (!existing) throw new Error("CardCopy not found");
  if (!frontBuffer && !backBuffer) return existing;

  const mediaTx = mediaStore.begin();
  try {
    const scans = await mediaTx.uploadCardScanPair(
      existing.cardId,
      frontBuffer,
      backBuffer,
    );

    const [updated] = await db
      .update(cardCopies)
      .set({
        frontS3Key: scans.frontKey ?? existing.frontS3Key,
        backS3Key: scans.backKey ?? existing.backS3Key,
      })
      .where(eq(cardCopies.id, copyId))
      .returning();

    mediaTx.markSuperseded(
      scans.frontKey ? existing.frontS3Key : null,
      scans.backKey ? existing.backS3Key : null,
    );
    await mediaTx.commit();
    return updated;
  } catch (err) {
    await mediaTx.rollback();
    throw err;
  }
}

export async function deleteCardCopy(
  copyId: number,
  mediaStore: CardMediaStore = defaultCardMediaStore,
) {
  const [deleted] = await db
    .delete(cardCopies)
    .where(eq(cardCopies.id, copyId))
    .returning();

  if (!deleted) return null;

  await mediaStore.deleteKeys([deleted.frontS3Key, deleted.backS3Key]);
  await deleteOrphanCardIfEmpty(deleted.cardId);
  return deleted;
}
