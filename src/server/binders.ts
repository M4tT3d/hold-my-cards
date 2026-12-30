import { and, asc, desc, eq, ilike, inArray, or } from "drizzle-orm";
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

import {
  computeBinderStats,
  placeSlotsInFirstFree,
} from "~/lib/binder-layout";
import { DEFAULT_GAME_ID, DEFAULT_GAME_NAME } from "~/lib/card-constants";
import { getGameConfigById, type GameSlug } from "~/lib/games";
import { imageProxyUrl } from "~/server/card-media";

function imageUrlForCopy(
  frontS3Key: string | null,
  blueprintImageUrl: string | null,
): string | null {
  return imageProxyUrl(frontS3Key) ?? blueprintImageUrl ?? null;
}

async function resolveDefaultGameId(): Promise<number> {
  const existing = await db
    .select({ id: games.id })
    .from(games)
    .where(eq(games.name, DEFAULT_GAME_NAME))
    .limit(1);
  if (existing[0]) return existing[0].id;
  const anyGame = await db.select({ id: games.id }).from(games).limit(1);
  if (anyGame[0]) return anyGame[0].id;
  throw new Error("No game found in database. Run catalog sync first.");
}

export type BinderSummary = {
  id: string;
  gameId: number;
  gameSlug: GameSlug;
  gameName: string;
  name: string;
  description: string | null;
  color: string;
  gridCols: number;
  gridRows: number;
  isLocked: boolean;
  pageCount: number;
  cardCount: number;
  estimatedValueCents: number;
  previewImages: string[];
  createdAt: string;
  updatedAt: string;
};

export type BinderSlotView = {
  slotIndex: number;
  cardCopyId: number | null;
  cardId: number | null;
  blueprintId: number | null;
  isMissing: boolean;
  name: string;
  setNumber: string;
  rarity: string;
  condition: string | null;
  language: string | null;
  imageUrl: string | null;
  priceCents: number | null;
};

export type BinderPageView = {
  id: string;
  pageIndex: number;
  label: string | null;
  slots: BinderSlotView[];
};

export type BinderDetail = {
  id: string;
  gameId: number;
  gameSlug: GameSlug;
  gameName: string;
  name: string;
  description: string | null;
  color: string;
  gridCols: number;
  gridRows: number;
  isLocked: boolean;
  createdAt: string;
  updatedAt: string;
  pages: BinderPageView[];
};

export type OwnedCopyOption = {
  copyId: number;
  cardId: number;
  blueprintId: number | null;
  name: string;
  setNumber: string;
  rarity: string;
  condition: string;
  language: string;
  quantity: number;
  priceCents: number | null;
  imageUrl: string | null;
};

export async function listBinders(filters?: {
  gameId?: number;
}): Promise<BinderSummary[]> {
  const binderRows = await db
    .select({
      binder: binders,
      gameSlug: games.slug,
      gameName: games.name,
    })
    .from(binders)
    .innerJoin(games, eq(games.id, binders.gameId))
    .where(
      filters?.gameId != null ? eq(binders.gameId, filters.gameId) : undefined,
    )
    .orderBy(desc(binders.updatedAt));
  if (binderRows.length === 0) return [];

  const binderIds = binderRows.map((r) => r.binder.id);
  const pageRows = await db
    .select()
    .from(binderPages)
    .where(inArray(binderPages.binderId, binderIds))
    .orderBy(asc(binderPages.pageIndex));

  const pageIds = pageRows.map((p) => p.id);
  const slotRows =
    pageIds.length > 0
      ? await db
          .select({
            pageId: binderSlots.pageId,
            slotIndex: binderSlots.slotIndex,
            cardCopyId: binderSlots.cardCopyId,
            isMissing: binderSlots.isMissing,
            priceCents: cardCopies.cachedPriceCents,
            frontS3Key: cardCopies.frontS3Key,
            blueprintImageUrl: ctBlueprints.imageUrl,
          })
          .from(binderSlots)
          .leftJoin(cardCopies, eq(binderSlots.cardCopyId, cardCopies.id))
          .leftJoin(
            ctBlueprints,
            eq(binderSlots.blueprintId, ctBlueprints.id),
          )
          .where(inArray(binderSlots.pageId, pageIds))
          .orderBy(asc(binderSlots.slotIndex))
      : [];

  const pageToBinder = new Map(pageRows.map((p) => [p.id, p.binderId]));
  const pageCounts = new Map<string, number>();
  for (const p of pageRows) {
    pageCounts.set(p.binderId, (pageCounts.get(p.binderId) ?? 0) + 1);
  }

  const slotsByBinder = new Map<string, typeof slotRows>();
  const previewsByBinder = new Map<string, string[]>();
  for (const s of slotRows) {
    const bId = pageToBinder.get(s.pageId);
    if (!bId) continue;
    const list = slotsByBinder.get(bId) ?? [];
    list.push(s);
    slotsByBinder.set(bId, list);
    const img = imageUrlForCopy(s.frontS3Key, s.blueprintImageUrl);
    if (img) {
      const previews = previewsByBinder.get(bId) ?? [];
      if (previews.length < 4) previews.push(img);
      previewsByBinder.set(bId, previews);
    }
  }

  return binderRows.map(({ binder: b, gameSlug, gameName }) => {
    const st = computeBinderStats(slotsByBinder.get(b.id) ?? []);
    return {
      id: b.id,
      gameId: b.gameId,
      gameSlug,
      gameName,
      name: b.name,
      description: b.description,
      color: b.color,
      gridCols: b.gridCols,
      gridRows: b.gridRows,
      isLocked: b.isLocked,
      pageCount: pageCounts.get(b.id) ?? 0,
      cardCount: st.cards,
      estimatedValueCents: st.valueCents,
      previewImages: previewsByBinder.get(b.id) ?? [],
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    };
  });
}

export async function getBinderDetail(
  binderId: string,
): Promise<BinderDetail | null> {
  const [binderRow] = await db
    .select({
      binder: binders,
      gameSlug: games.slug,
      gameName: games.name,
    })
    .from(binders)
    .innerJoin(games, eq(games.id, binders.gameId))
    .where(eq(binders.id, binderId))
    .limit(1);
  if (!binderRow) return null;
  const { binder, gameSlug, gameName } = binderRow;

  const pageRows = await db
    .select()
    .from(binderPages)
    .where(eq(binderPages.binderId, binderId))
    .orderBy(asc(binderPages.pageIndex));

  const pageIds = pageRows.map((p) => p.id);
  const slotRows =
    pageIds.length > 0
      ? await db
          .select({
            pageId: binderSlots.pageId,
            slotIndex: binderSlots.slotIndex,
            cardCopyId: binderSlots.cardCopyId,
            blueprintId: binderSlots.blueprintId,
            isMissing: binderSlots.isMissing,
            cardId: cardCopies.cardId,
            copyName: cards.name,
            copySetNumber: cardCopies.setNumber,
            copyRarity: cardCopies.rarity,
            copyCondition: cardCopies.condition,
            copyLanguage: cardCopies.language,
            copyFrontS3Key: cardCopies.frontS3Key,
            copyPriceCents: cardCopies.cachedPriceCents,
            bpName: ctBlueprints.nameEn,
            bpSetNumber: ctBlueprints.collectorNumber,
            bpRarity: ctBlueprints.rarity,
            bpImageUrl: ctBlueprints.imageUrl,
          })
          .from(binderSlots)
          .leftJoin(cardCopies, eq(binderSlots.cardCopyId, cardCopies.id))
          .leftJoin(cards, eq(cardCopies.cardId, cards.id))
          .leftJoin(
            ctBlueprints,
            eq(binderSlots.blueprintId, ctBlueprints.id),
          )
          .where(inArray(binderSlots.pageId, pageIds))
          .orderBy(asc(binderSlots.slotIndex))
      : [];

  const slotsByPage = new Map<string, BinderSlotView[]>();
  for (const s of slotRows) {
    const arr = slotsByPage.get(s.pageId) ?? [];
    arr.push({
      slotIndex: s.slotIndex,
      cardCopyId: s.cardCopyId,
      cardId: s.cardId,
      blueprintId: s.blueprintId,
      isMissing: s.isMissing,
      name: s.copyName ?? s.bpName ?? "Unknown card",
      setNumber: s.copySetNumber ?? s.bpSetNumber ?? "",
      rarity: s.copyRarity ?? s.bpRarity ?? "",
      condition: s.copyCondition,
      language: s.copyLanguage,
      imageUrl: imageUrlForCopy(s.copyFrontS3Key, s.bpImageUrl),
      priceCents: s.copyPriceCents,
    });
    slotsByPage.set(s.pageId, arr);
  }

  return {
    id: binder.id,
    gameId: binder.gameId,
    gameSlug,
    gameName,
    name: binder.name,
    description: binder.description,
    color: binder.color,
    gridCols: binder.gridCols,
    gridRows: binder.gridRows,
    isLocked: binder.isLocked,
    createdAt: binder.createdAt.toISOString(),
    updatedAt: binder.updatedAt.toISOString(),
    pages: pageRows.map((p) => ({
      id: p.id,
      pageIndex: p.pageIndex,
      label: p.label,
      slots: slotsByPage.get(p.id) ?? [],
    })),
  };
}

export async function createBinder(input: {
  gameId?: number;
  name: string;
  description?: string | null;
  color?: string;
  gridCols?: number;
  gridRows?: number;
  cardCopyIds?: number[];
}): Promise<{ id: string }> {
  const gameId = input.gameId ?? (await resolveDefaultGameId().catch(() => DEFAULT_GAME_ID));
  const gameConfig = getGameConfigById(gameId);
  const cols = input.gridCols ?? 3;
  const rows = input.gridRows ?? 3;
  const perPage = cols * rows;

  return db.transaction(async (tx) => {
    if (gameConfig) {
      await tx
        .insert(games)
        .values({
          id: gameId,
          name: gameConfig.name,
          slug: gameConfig.slug,
        })
        .onConflictDoNothing({ target: games.id });
    }

    const [created] = await tx
      .insert(binders)
      .values({
        gameId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        color: input.color ?? "#d97706",
        gridCols: cols,
        gridRows: rows,
      })
      .returning({ id: binders.id });

    const copyIds = input.cardCopyIds ?? [];
    const totalPages = Math.max(1, Math.ceil(copyIds.length / perPage));

    const insertedPages = await tx
      .insert(binderPages)
      .values(
        Array.from({ length: totalPages }, (_, i) => ({
          binderId: created.id,
          pageIndex: i,
        })),
      )
      .returning({ id: binderPages.id, pageIndex: binderPages.pageIndex });

    if (copyIds.length > 0) {
      const copies = await tx
        .select({ id: cardCopies.id, blueprintId: cardCopies.blueprintId })
        .from(cardCopies)
        .where(inArray(cardCopies.id, copyIds));
      const bpByCopy = new Map(copies.map((c) => [c.id, c.blueprintId]));

      const slotsToInsert = copyIds.map((copyId, idx) => {
        const page = insertedPages[Math.floor(idx / perPage)];
        return {
          pageId: page.id,
          slotIndex: idx % perPage,
          cardCopyId: copyId,
          blueprintId: bpByCopy.get(copyId) ?? null,
          isMissing: false,
        };
      });
      await tx.insert(binderSlots).values(slotsToInsert);
    }

    return { id: created.id };
  });
}

export async function updateBinderMeta(
  binderId: string,
  patch: {
    name?: string;
    description?: string | null;
    color?: string;
    gridCols?: number;
    gridRows?: number;
    isLocked?: boolean;
  },
) {
  const [updated] = await db
    .update(binders)
    .set({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.description !== undefined
        ? { description: patch.description?.trim() || null }
        : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {}),
      ...(patch.gridCols !== undefined ? { gridCols: patch.gridCols } : {}),
      ...(patch.gridRows !== undefined ? { gridRows: patch.gridRows } : {}),
      ...(patch.isLocked !== undefined ? { isLocked: patch.isLocked } : {}),
      updatedAt: new Date(),
    })
    .where(eq(binders.id, binderId))
    .returning();
  if (!updated) throw new Error("Binder not found");
  return updated;
}

export async function duplicateBinder(
  binderId: string,
): Promise<{ id: string }> {
  const detail = await getBinderDetail(binderId);
  if (!detail) throw new Error("Binder not found");

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(binders)
      .values({
        gameId: detail.gameId,
        name: `${detail.name} (Copy)`,
        description: detail.description,
        color: detail.color,
        gridCols: detail.gridCols,
        gridRows: detail.gridRows,
      })
      .returning({ id: binders.id });

    for (const page of detail.pages) {
      const [newPage] = await tx
        .insert(binderPages)
        .values({
          binderId: created.id,
          pageIndex: page.pageIndex,
          label: page.label,
        })
        .returning({ id: binderPages.id });

      if (page.slots.length > 0) {
        await tx.insert(binderSlots).values(
          page.slots.map((s) => ({
            pageId: newPage.id,
            slotIndex: s.slotIndex,
            cardCopyId: s.cardCopyId,
            blueprintId: s.blueprintId,
            isMissing: s.isMissing,
          })),
        );
      }
    }

    return { id: created.id };
  });
}

export async function deleteBinder(binderId: string) {
  await db.delete(binders).where(eq(binders.id, binderId));
  return { ok: true };
}

export async function saveBinderState(
  binderId: string,
  payload: {
    color?: string;
    gridCols?: number;
    gridRows?: number;
    pages: {
      label: string | null;
      slots: {
        slotIndex: number;
        cardCopyId: number | null;
        blueprintId: number | null;
        isMissing: boolean;
      }[];
    }[];
  },
) {
  // ponytail: full page/slot replace in a single transaction keeps explicit Save/Revert trivial.
  // Upgrade to row-level diffs only if binders grow past thousands of slots.
  await db.transaction(async (tx) => {
    await tx
      .update(binders)
      .set({
        ...(payload.color !== undefined ? { color: payload.color } : {}),
        ...(payload.gridCols !== undefined
          ? { gridCols: payload.gridCols }
          : {}),
        ...(payload.gridRows !== undefined
          ? { gridRows: payload.gridRows }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(binders.id, binderId));

    await tx.delete(binderPages).where(eq(binderPages.binderId, binderId));

    const pagesToInsert =
      payload.pages.length > 0 ? payload.pages : [{ label: null, slots: [] }];

    for (let i = 0; i < pagesToInsert.length; i++) {
      const p = pagesToInsert[i];
      const [inserted] = await tx
        .insert(binderPages)
        .values({ binderId, pageIndex: i, label: p.label })
        .returning({ id: binderPages.id });

      if (p.slots.length > 0) {
        await tx.insert(binderSlots).values(
          p.slots.map((s) => ({
            pageId: inserted.id,
            slotIndex: s.slotIndex,
            cardCopyId: s.cardCopyId,
            blueprintId: s.blueprintId,
            isMissing: s.isMissing,
          })),
        );
      }
    }
  });

  return getBinderDetail(binderId);
}

export async function addCardCopiesToBinder(
  binderId: string,
  cardCopyIds: number[],
) {
  if (cardCopyIds.length === 0) return { added: 0 };
  const detail = await getBinderDetail(binderId);
  if (!detail) throw new Error("Binder not found");

  const perPage = detail.gridCols * detail.gridRows;
  const pages = detail.pages.map((p) => ({
    label: p.label,
    slots: p.slots.map((s) => ({
      slotIndex: s.slotIndex,
      cardCopyId: s.cardCopyId,
      blueprintId: s.blueprintId,
      isMissing: s.isMissing,
    })),
  }));
  if (pages.length === 0) pages.push({ label: null, slots: [] });

  const copies = await db
    .select({ id: cardCopies.id, blueprintId: cardCopies.blueprintId })
    .from(cardCopies)
    .where(inArray(cardCopies.id, cardCopyIds));
  const bpByCopy = new Map(copies.map((c) => [c.id, c.blueprintId]));

  const nextPages = placeSlotsInFirstFree(
    pages,
    cardCopyIds.map((copyId) => ({
      slotIndex: 0,
      cardCopyId: copyId as number | null,
      blueprintId: bpByCopy.get(copyId) ?? null,
      isMissing: false,
    })),
    {
      perPage,
      createPage: (_i, initialSlot) => ({
        label: null,
        slots: [initialSlot],
      }),
    },
  );

  await saveBinderState(binderId, { pages: nextPages });
  return { added: cardCopyIds.length };
}

export async function listOwnedCardCopies(
  q?: string,
  gameId?: number,
): Promise<OwnedCopyOption[]> {
  const trimmed = q?.trim();
  const searchCond = trimmed
    ? or(
        ilike(cards.name, `%${trimmed}%`),
        ilike(cardCopies.setNumber, `%${trimmed}%`),
      )
    : undefined;
  const gameCond = gameId != null ? eq(cards.gameId, gameId) : undefined;
  const whereCond =
    searchCond && gameCond
      ? and(gameCond, searchCond)
      : (gameCond ?? searchCond);

  const rows = await db
    .select({
      copyId: cardCopies.id,
      cardId: cardCopies.cardId,
      blueprintId: cardCopies.blueprintId,
      name: cards.name,
      setNumber: cardCopies.setNumber,
      rarity: cardCopies.rarity,
      condition: cardCopies.condition,
      language: cardCopies.language,
      quantity: cardCopies.quantity,
      priceCents: cardCopies.cachedPriceCents,
      frontS3Key: cardCopies.frontS3Key,
      bpImageUrl: ctBlueprints.imageUrl,
    })
    .from(cardCopies)
    .innerJoin(cards, eq(cardCopies.cardId, cards.id))
    .leftJoin(ctBlueprints, eq(cardCopies.blueprintId, ctBlueprints.id))
    .where(whereCond)
    .orderBy(asc(cards.name))
    .limit(100);

  return rows.map((r) => ({
    copyId: r.copyId,
    cardId: r.cardId,
    blueprintId: r.blueprintId,
    name: r.name,
    setNumber: r.setNumber,
    rarity: r.rarity,
    condition: r.condition,
    language: r.language,
    quantity: r.quantity,
    priceCents: r.priceCents,
    imageUrl: imageUrlForCopy(r.frontS3Key, r.bpImageUrl),
  }));
}
