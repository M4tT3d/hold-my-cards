export const BINDER_COLORS = [
  "#d97706",
  "#2563eb",
  "#059669",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#52525b",
] as const;

export const BINDER_GRID_PRESETS = ["2x2", "3x3", "4x3", "4x4"] as const;

export type BinderGridPreset = (typeof BINDER_GRID_PRESETS)[number];
export type BinderSortField = "custom" | "name" | "rarity" | "set" | "price";
export type BinderReorderMode = "swap" | "push";

export interface BinderSlotBase {
  slotIndex: number;
}

export interface BinderStatSlot {
  isMissing: boolean;
  priceCents: number | null;
}

export interface BinderSortableSlot extends BinderSlotBase {
  name: string;
  rarity: string;
  setNumber: string;
  priceCents: number | null;
}

export interface BinderPageShape<TSlot extends BinderSlotBase> {
  id?: string;
  label: string | null;
  slots: TSlot[];
}

export interface BinderLayoutStats {
  cards: number;
  priced: number;
  valueCents: number;
}

export interface BinderDraftHistory<T> {
  current: T;
  past: T[];
  future: T[];
  dirty: boolean;
}

const DEFAULT_MAX_HISTORY = 25;

export function parseBinderGrid(value: string): { cols: number; rows: number } {
  const [c, r] = value.split("x").map(Number);
  return { cols: c || 3, rows: r || 3 };
}

export function computeBinderStats(
  slots: Iterable<BinderStatSlot>,
): BinderLayoutStats {
  let cards = 0;
  let priced = 0;
  let valueCents = 0;
  for (const s of slots) {
    cards += 1;
    if (!s.isMissing && s.priceCents != null) {
      priced += 1;
      valueCents += s.priceCents;
    }
  }
  return { cards, priced, valueCents };
}

function makePageId(index: number, seed: number): string {
  return `page-${seed}-${index}`;
}

export function reflowBinderPages<
  TSlot extends BinderSlotBase,
  TPage extends { id: string; label: string | null; slots: TSlot[] },
>(existingPages: TPage[], orderedSlots: TSlot[], perPage: number): TPage[] {
  const safePerPage = Math.max(1, perPage);
  const totalPages = Math.max(1, Math.ceil(orderedSlots.length / safePerPage));
  const seed = Date.now();

  return Array.from({ length: totalPages }, (_, i) => {
    const existing = existingPages[i];
    return {
      ...(existing ?? {}),
      id: existing?.id ?? makePageId(i, seed),
      label: existing?.label ?? null,
      slots: orderedSlots
        .slice(i * safePerPage, (i + 1) * safePerPage)
        .map((s, idx) => ({ ...s, slotIndex: idx })),
    } as TPage;
  });
}

export function compactBinderPages<
  TSlot extends BinderSlotBase,
  TPage extends { id: string; label: string | null; slots: TSlot[] },
>(pages: TPage[], perPage: number): TPage[] {
  const allSlots = pages.flatMap((p) =>
    [...p.slots].sort((a, b) => a.slotIndex - b.slotIndex),
  );
  return reflowBinderPages(pages, allSlots, perPage);
}

export function sortBinderPages<
  TSlot extends BinderSortableSlot,
  TPage extends { id: string; label: string | null; slots: TSlot[] },
>(
  pages: TPage[],
  perPage: number,
  field: BinderSortField,
  desc: boolean,
): TPage[] {
  if (field === "custom") return pages;

  const allSlots = pages.flatMap((p) => p.slots);
  allSlots.sort((a, b) => {
    let cmp = 0;
    if (field === "name") cmp = a.name.localeCompare(b.name);
    else if (field === "rarity") cmp = a.rarity.localeCompare(b.rarity);
    else if (field === "set") cmp = a.setNumber.localeCompare(b.setNumber);
    else if (field === "price") cmp = (a.priceCents ?? -1) - (b.priceCents ?? -1);
    return desc ? -cmp : cmp;
  });

  return reflowBinderPages(pages, allSlots, perPage);
}

export function resizeBinderGrid<
  TSlot extends BinderSlotBase,
  TPage extends { id: string; label: string | null; slots: TSlot[] },
>(
  pages: TPage[],
  value: string,
): { gridCols: number; gridRows: number; pages: TPage[] } {
  const { cols: gridCols, rows: gridRows } = parseBinderGrid(value);
  const allSlots = pages.flatMap((p) =>
    [...p.slots].sort((a, b) => a.slotIndex - b.slotIndex),
  );
  return {
    gridCols,
    gridRows,
    pages: reflowBinderPages(pages, allSlots, gridCols * gridRows),
  };
}

export function reorderBinderPageSlots<TSlot extends BinderSlotBase>(
  slots: TSlot[],
  fromSlotIndex: number,
  targetSlotIndex: number,
  mode: BinderReorderMode,
  perPage: number,
): TSlot[] {
  if (fromSlotIndex === targetSlotIndex) return slots;
  const next = [...slots];
  const fromIdx = next.findIndex((s) => s.slotIndex === fromSlotIndex);
  if (fromIdx === -1) return slots;

  if (mode === "swap") {
    const toIdx = next.findIndex((s) => s.slotIndex === targetSlotIndex);
    next[fromIdx] = { ...next[fromIdx], slotIndex: targetSlotIndex };
    if (toIdx !== -1) {
      next[toIdx] = { ...next[toIdx], slotIndex: fromSlotIndex };
    }
    return next;
  }

  // Push reorder: pull moved item out, re-index contiguous around target
  const [moved] = next.splice(fromIdx, 1);
  const ordered = next.sort((a, b) => a.slotIndex - b.slotIndex);
  const insertAt = ordered.findIndex((s) => s.slotIndex >= targetSlotIndex);
  if (insertAt === -1) ordered.push(moved);
  else ordered.splice(insertAt, 0, moved);
  return ordered.slice(0, perPage).map((s, i) => ({
    ...s,
    slotIndex: i,
  }));
}

export function placeSlotsInFirstFree<
  TSlot extends BinderSlotBase,
  TPage extends BinderPageShape<TSlot>,
>(
  pages: TPage[],
  newSlots: TSlot[],
  options: {
    perPage: number;
    startPageIndex?: number;
    targetSlotIndex?: number | null;
    createPage: (index: number, initialSlot: TSlot) => TPage;
  },
): TPage[] {
  const { perPage, startPageIndex = 0, targetSlotIndex = null, createPage } =
    options;
  const nextPages = pages.map((p) => ({
    ...p,
    slots: [...p.slots],
  })) as TPage[];

  newSlots.forEach((slotData, i) => {
    if (i === 0 && targetSlotIndex !== null && nextPages[startPageIndex]) {
      const page = nextPages[startPageIndex];
      page.slots = page.slots.filter((s) => s.slotIndex !== targetSlotIndex);
      page.slots.push({ ...slotData, slotIndex: targetSlotIndex });
      return;
    }

    let placed = false;
    for (let pIdx = startPageIndex; pIdx < nextPages.length; pIdx++) {
      const taken = new Set(nextPages[pIdx].slots.map((s) => s.slotIndex));
      for (let sIdx = 0; sIdx < perPage; sIdx++) {
        if (!taken.has(sIdx)) {
          nextPages[pIdx].slots.push({ ...slotData, slotIndex: sIdx });
          placed = true;
          break;
        }
      }
      if (placed) break;
    }

    if (!placed) {
      nextPages.push(createPage(i, { ...slotData, slotIndex: 0 }));
    }
  });

  return nextPages;
}

export function createDraftHistory<T>(initial: T): BinderDraftHistory<T> {
  return { current: initial, past: [], future: [], dirty: false };
}

export function pushDraftHistory<T>(
  history: BinderDraftHistory<T>,
  next: T,
  maxPast = DEFAULT_MAX_HISTORY,
): BinderDraftHistory<T> {
  return {
    current: next,
    past: [...history.past.slice(-(maxPast - 1)), history.current],
    future: [],
    dirty: true,
  };
}

export function undoDraftHistory<T>(
  history: BinderDraftHistory<T>,
): BinderDraftHistory<T> {
  if (history.past.length === 0) return history;
  const prev = history.past[history.past.length - 1];
  return {
    current: prev,
    past: history.past.slice(0, -1),
    future: [history.current, ...history.future],
    dirty: true,
  };
}

export function redoDraftHistory<T>(
  history: BinderDraftHistory<T>,
): BinderDraftHistory<T> {
  if (history.future.length === 0) return history;
  const [next, ...rest] = history.future;
  return {
    current: next,
    past: [...history.past, history.current],
    future: rest,
    dirty: true,
  };
}
