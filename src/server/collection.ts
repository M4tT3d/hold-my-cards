import crypto from "node:crypto";
import { and, asc, desc, eq, ilike, isNull, ne, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "~/db";
import {
  CARD_CONDITIONS,
  cardCopies,
  cards,
  ctBlueprints,
  games,
  type CardCondition,
} from "~/db/schema";
import { cardKey, deleteObject, imageProxyUrl, uploadObject } from "~/lib/s3";

export const DEFAULT_GAME_ID = 4;
export const DEFAULT_GAME_NAME = "Yu-Gi-Oh!";
export const DEFAULT_CONDITION: CardCondition = "Near Mint";
export const DEFAULT_LANGUAGE = "it";

export interface BlueprintSearchResult {
  id: number;
  gameId: number;
  expansionId: number;
  expansionCode: string;
  expansionName: string;
  nameEn: string;
  collectorNumber: string;
  rarity: string;
  imageUrl: string | null;
}

export interface UpsertCardCopyInput {
  blueprintId?: number | null;
  name?: string;
  setNumber?: string;
  rarity?: string;
  condition?: string;
  language?: string;
  quantity?: number;
  frontBuffer?: Buffer | null;
  backBuffer?: Buffer | null;
}

export interface CardSummary {
  id: number;
  gameId: number;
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
  name: string;
  totalQuantity: number;
  estimatedValueCents: number | null;
  copies: CardCopyDetail[];
}

export function normalizeCondition(value?: string | null): CardCondition {
  const trimmed = value?.trim();
  if (trimmed && (CARD_CONDITIONS as readonly string[]).includes(trimmed)) {
    return trimmed as CardCondition;
  }
  return DEFAULT_CONDITION;
}

export function normalizeLanguage(value?: string | null): string {
  const trimmed = value?.trim().toLowerCase();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_LANGUAGE;
}

export async function encodeCardWebp(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .rotate()
    .resize({
      width: 1000,
      height: 1000,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 82 })
    .toBuffer();
}

export async function searchBlueprints(
  query: string,
  limit = 25,
): Promise<BlueprintSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const pattern = `%${q}%`;

  return db
    .select({
      id: ctBlueprints.id,
      gameId: ctBlueprints.gameId,
      expansionId: ctBlueprints.expansionId,
      expansionCode: ctBlueprints.expansionCode,
      expansionName: ctBlueprints.expansionName,
      nameEn: ctBlueprints.nameEn,
      collectorNumber: ctBlueprints.collectorNumber,
      rarity: ctBlueprints.rarity,
      imageUrl: ctBlueprints.imageUrl,
      localizedNames: ctBlueprints.localizedNames,
    })
    .from(ctBlueprints)
    .where(
      or(
        ilike(ctBlueprints.nameEn, pattern),
        sql`${ctBlueprints.localizedNames}::text ILIKE ${pattern}`,
        ilike(ctBlueprints.collectorNumber, pattern),
        ilike(ctBlueprints.expansionCode, pattern),
      ),
    )
    .orderBy(asc(ctBlueprints.nameEn), asc(ctBlueprints.expansionCode))
    .limit(Math.min(Math.max(limit, 1), 50));
}

function buildCardCopyMatchWhere(params: {
  blueprintId: number | null;
  cardId: number;
  setNumber: string;
  rarity: string;
  condition: CardCondition;
  language: string;
  excludeCopyId?: number;
}) {
  const base =
    params.blueprintId != null
      ? and(
          eq(cardCopies.blueprintId, params.blueprintId),
          eq(cardCopies.condition, params.condition),
          eq(cardCopies.language, params.language),
        )
      : and(
          isNull(cardCopies.blueprintId),
          eq(cardCopies.cardId, params.cardId),
          eq(cardCopies.setNumber, params.setNumber),
          eq(cardCopies.rarity, params.rarity),
          eq(cardCopies.condition, params.condition),
          eq(cardCopies.language, params.language),
        );

  return params.excludeCopyId != null
    ? and(ne(cardCopies.id, params.excludeCopyId), base)
    : base;
}

export async function upsertCardCopy(input: UpsertCardCopyInput) {
  const condition = normalizeCondition(input.condition);
  const language = normalizeLanguage(input.language);
  const quantity = Math.max(1, Math.floor(input.quantity ?? 1));

  let blueprint: BlueprintSearchResult | null = null;
  if (input.blueprintId != null) {
    const [found] = await db
      .select({
        id: ctBlueprints.id,
        gameId: ctBlueprints.gameId,
        expansionId: ctBlueprints.expansionId,
        expansionCode: ctBlueprints.expansionCode,
        expansionName: ctBlueprints.expansionName,
        nameEn: ctBlueprints.nameEn,
        collectorNumber: ctBlueprints.collectorNumber,
        rarity: ctBlueprints.rarity,
        imageUrl: ctBlueprints.imageUrl,
      })
      .from(ctBlueprints)
      .where(eq(ctBlueprints.id, input.blueprintId))
      .limit(1);
    if (!found) {
      throw new Error(`Blueprint ${input.blueprintId} not found`);
    }
    blueprint = found;
  }

  const gameId = blueprint?.gameId ?? DEFAULT_GAME_ID;
  const cardName = (blueprint?.nameEn ?? input.name ?? "").trim();
  const setNumber = (
    blueprint
      ? `${blueprint.expansionCode.toUpperCase()}-${blueprint.collectorNumber}`
      : (input.setNumber ?? "")
  ).trim();
  const rarity = (blueprint?.rarity ?? input.rarity ?? "").trim() || "Common";

  if (!cardName) {
    throw new Error("Card name is required");
  }
  if (!blueprint && !setNumber) {
    throw new Error("Set number is required for freeform entries");
  }

  const [frontWebp, backWebp] = await Promise.all([
    input.frontBuffer
      ? encodeCardWebp(input.frontBuffer)
      : Promise.resolve(null),
    input.backBuffer ? encodeCardWebp(input.backBuffer) : Promise.resolve(null),
  ]);

  const uploadedKeys: string[] = [];
  const supersededKeys: string[] = [];

  try {
    const result = await db.transaction(async (tx) => {
      await tx
        .insert(games)
        .values({ id: gameId, name: DEFAULT_GAME_NAME })
        .onConflictDoNothing({ target: games.id });

      const [card] = await tx
        .insert(cards)
        .values({ gameId, name: cardName })
        .onConflictDoUpdate({
          target: [cards.gameId, cards.name],
          set: { name: sql`excluded.name` },
        })
        .returning();

      const scanUuid = crypto.randomUUID();
      let newFrontKey: string | null = null;
      let newBackKey: string | null = null;

      if (frontWebp) {
        newFrontKey = cardKey(card.id, scanUuid, "front");
        await uploadObject(newFrontKey, frontWebp);
        uploadedKeys.push(newFrontKey);
      }
      if (backWebp) {
        newBackKey = cardKey(card.id, scanUuid, "back");
        await uploadObject(newBackKey, backWebp);
        uploadedKeys.push(newBackKey);
      }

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
          }),
        )
        .limit(1);

      if (existing) {
        if (newFrontKey && existing.frontS3Key) {
          supersededKeys.push(existing.frontS3Key);
        }
        if (newBackKey && existing.backS3Key) {
          supersededKeys.push(existing.backS3Key);
        }

        const [updated] = await tx
          .update(cardCopies)
          .set({
            quantity: existing.quantity + quantity,
            frontS3Key: newFrontKey ?? existing.frontS3Key,
            backS3Key: newBackKey ?? existing.backS3Key,
          })
          .where(eq(cardCopies.id, existing.id))
          .returning();

        return { card, copy: updated, merged: true };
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
          quantity,
          frontS3Key: newFrontKey,
          backS3Key: newBackKey,
        })
        .returning();

      return { card, copy: inserted, merged: false };
    });

    if (supersededKeys.length > 0) {
      await Promise.allSettled(supersededKeys.map((k) => deleteObject(k)));
    }

    return result;
  } catch (err) {
    if (uploadedKeys.length > 0) {
      await Promise.allSettled(uploadedKeys.map((k) => deleteObject(k)));
    }
    throw err;
  }
}

export interface ListCardsFilters {
  q?: string;
  rarity?: string;
  language?: string;
  condition?: string;
  sort?: "name" | "quantity" | "value";
}

export async function listCards(filters: ListCardsFilters = {}) {
  const rows = await db
    .select({
      cardId: cards.id,
      gameId: cards.gameId,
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
    .innerJoin(cardCopies, eq(cardCopies.cardId, cards.id))
    .leftJoin(ctBlueprints, eq(ctBlueprints.id, cardCopies.blueprintId))
    .orderBy(asc(cards.name), asc(cardCopies.id));

  const qLower = filters.q?.trim().toLowerCase() ?? "";
  const rarityFilter = filters.rarity?.trim() ?? "";
  const languageFilter = filters.language?.trim().toLowerCase() ?? "";
  const conditionFilter = filters.condition?.trim() ?? "";

  const grouped = new Map<
    number,
    {
      id: number;
      gameId: number;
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
    if (rarityFilter && row.rarity !== rarityFilter) continue;
    if (languageFilter && row.language.toLowerCase() !== languageFilter)
      continue;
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
      !group.thumbnailUrl.startsWith("/api/img/")
    ) {
      group.thumbnailUrl = imageProxyUrl(row.frontS3Key);
    }
  }

  const summaries: CardSummary[] = [];
  const allRarities = new Set<string>();
  const allLanguages = new Set<string>();
  const allConditions = new Set<string>();

  for (const row of rows) {
    if (row.rarity) allRarities.add(row.rarity);
    if (row.language) allLanguages.add(row.language);
    if (row.condition) allConditions.add(row.condition);
  }

  for (const g of grouped.values()) {
    if (!g.matchedQuery) continue;
    summaries.push({
      id: g.id,
      gameId: g.gameId,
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
    if (sortBy === "value") {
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

export async function getCardDetail(
  cardId: number,
): Promise<CardDetail | null> {
  const [card] = await db
    .select()
    .from(cards)
    .where(eq(cards.id, cardId))
    .limit(1);

  if (!card) return null;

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
    name: card.name,
    totalQuantity,
    estimatedValueCents: hasAnyPrice ? estimatedValueCents : null,
    copies,
  };
}

export interface UpdateCardCopyInput {
  quantity?: number;
  condition?: string;
  language?: string;
  blueprintId?: number | null;
}

export async function updateCardCopy(
  copyId: number,
  input: UpdateCardCopyInput,
) {
  const [existing] = await db
    .select()
    .from(cardCopies)
    .where(eq(cardCopies.id, copyId))
    .limit(1);

  if (!existing) {
    return { status: "not_found" as const };
  }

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
      const [bp] = await db
        .select()
        .from(ctBlueprints)
        .where(eq(ctBlueprints.id, input.blueprintId))
        .limit(1);
      if (!bp) {
        return { status: "blueprint_not_found" as const };
      }
      const [targetCard] = await db
        .insert(cards)
        .values({ gameId: bp.gameId, name: bp.nameEn })
        .onConflictDoUpdate({
          target: [cards.gameId, cards.name],
          set: { name: sql`excluded.name` },
        })
        .returning();
      nextCardId = targetCard.id;
      nextBlueprintId = bp.id;
      nextSetNumber = `${bp.expansionCode.toUpperCase()}-${bp.collectorNumber}`;
      nextRarity = bp.rarity || existing.rarity;
      if (bp.id !== existing.blueprintId) {
        resetPrice = true;
      }
    }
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
      }),
    )
    .limit(1);

  if (collision) {
    return { status: "conflict" as const };
  }

  const [updated] = await db
    .update(cardCopies)
    .set({
      cardId: nextCardId,
      quantity: nextQuantity,
      condition: nextCondition,
      language: nextLanguage,
      blueprintId: nextBlueprintId,
      setNumber: nextSetNumber,
      rarity: nextRarity,
      cachedPriceCents: resetPrice ? null : existing.cachedPriceCents,
      priceUpdatedAt: resetPrice ? null : existing.priceUpdatedAt,
    })
    .where(eq(cardCopies.id, copyId))
    .returning();

  if (nextCardId !== existing.cardId) {
    const [remaining] = await db
      .select({ id: cardCopies.id })
      .from(cardCopies)
      .where(eq(cardCopies.cardId, existing.cardId))
      .limit(1);
    if (!remaining) {
      await db.delete(cards).where(eq(cards.id, existing.cardId));
    }
  }

  return { status: "ok" as const, copy: updated };
}

export async function deleteCardCopy(copyId: number) {
  const [deleted] = await db
    .delete(cardCopies)
    .where(eq(cardCopies.id, copyId))
    .returning();

  if (!deleted) return null;

  const keysToDelete = [deleted.frontS3Key, deleted.backS3Key].filter(
    (k): k is string => Boolean(k),
  );
  if (keysToDelete.length > 0) {
    await Promise.allSettled(keysToDelete.map((k) => deleteObject(k)));
  }

  const [remaining] = await db
    .select({ id: cardCopies.id })
    .from(cardCopies)
    .where(eq(cardCopies.cardId, deleted.cardId))
    .limit(1);

  if (!remaining) {
    await db.delete(cards).where(eq(cards.id, deleted.cardId));
  }

  return deleted;
}
