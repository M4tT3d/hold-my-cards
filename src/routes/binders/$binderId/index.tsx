import {
  IconAlertCircle,
  IconArrowLeft,
  IconArrowRight,
  IconArrowsExchange,
  IconArrowUp,
  IconArrowDown,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
  IconEye,
  IconEyeOff,
  IconLayoutGrid,
  IconLayoutSidebarRightCollapse,
  IconPalette,
  IconPlus,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconSearch,
  IconTrash,
  IconX,
  IconZoomIn,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Skeleton } from "~/components/ui/skeleton";
import {
  getBinderDetailFn,
  listOwnedCardCopiesFn,
  saveBinderStateFn,
} from "~/lib/api/binders";
import { formatPriceCents } from "~/lib/card-constants";
import type { BinderDetail, BinderSlotView, OwnedCopyOption } from "~/server/binders";

const BINDER_COLORS = [
  "#d97706",
  "#2563eb",
  "#059669",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#52525b",
];

const GRID_PRESETS = ["2x2", "3x3", "4x3", "4x4"] as const;

type DraftPage = {
  id: string;
  label: string | null;
  slots: BinderSlotView[];
};

type DraftState = {
  color: string;
  gridCols: number;
  gridRows: number;
  pages: DraftPage[];
};

type SortField = "custom" | "name" | "rarity" | "set" | "price";

export const Route = createFileRoute("/binders/$binderId/")({
  component: BinderEditorPage,
});

function toDraft(detail: BinderDetail): DraftState {
  return {
    color: detail.color,
    gridCols: detail.gridCols,
    gridRows: detail.gridRows,
    pages:
      detail.pages.length > 0
        ? detail.pages.map((p) => ({
            id: p.id,
            label: p.label,
            slots: p.slots.map((s) => ({ ...s })),
          }))
        : [{ id: "page-0", label: null, slots: [] }],
  };
}

function BinderEditorPage() {
  const { binderId } = Route.useParams();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ["binder-detail", binderId],
    queryFn: () => getBinderDetailFn({ data: { binderId } }),
  });

  const [draft, setDraft] = useState<DraftState | null>(null);
  const [past, setPast] = useState<DraftState[]>([]);
  const [future, setFuture] = useState<DraftState[]>([]);
  const [dirty, setDirty] = useState(false);

  const [pageIndex, setPageIndex] = useState(0);
  const [reorderMode, setReorderMode] = useState<"swap" | "push">("swap");
  const [selectedSlotKeys, setSelectedSlotKeys] = useState<string[]>([]);
  const [dragFrom, setDragFrom] = useState<number | null>(null);

  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [showPrices, setShowPrices] = useState(true);
  const [dimMissing, setDimMissing] = useState(true);
  const [sortField, setSortField] = useState<SortField>("custom");
  const [sortDesc, setSortDesc] = useState(false);

  const [addTarget, setAddTarget] = useState<{
    pageIndex: number;
    slotIndex: number | null;
  } | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [inspectSlot, setInspectSlot] = useState<BinderSlotView | null>(null);

  useEffect(() => {
    if (detailQuery.data && !draft) {
      setDraft(toDraft(detailQuery.data));
      setPast([]);
      setFuture([]);
      setDirty(false);
    }
  }, [detailQuery.data, draft]);

  // Escape closes color popover and clears transient popovers
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setColorOpen(false);
        setSearchOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const saveMutation = useMutation({
    mutationFn: (state: DraftState) =>
      saveBinderStateFn({
        data: {
          binderId,
          color: state.color,
          gridCols: state.gridCols,
          gridRows: state.gridRows,
          pages: state.pages.map((p) => ({
            label: p.label,
            slots: p.slots.map((s) => ({
              slotIndex: s.slotIndex,
              cardCopyId: s.cardCopyId,
              blueprintId: s.blueprintId,
              isMissing: s.isMissing,
            })),
          })),
        },
      }),
    onSuccess: (updated) => {
      if (updated) {
        queryClient.setQueryData(["binder-detail", binderId], updated);
        setDraft(toDraft(updated));
      }
      setPast([]);
      setFuture([]);
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ["binders"] });
    },
  });

  function commit(next: DraftState) {
    if (!draft) return;
    setPast((p) => [...p.slice(-24), draft]);
    setFuture([]);
    setDraft(next);
    setDirty(true);
  }

  function undo() {
    if (past.length === 0 || !draft) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [draft, ...f]);
    setDraft(prev);
    setDirty(true);
  }

  function redo() {
    if (future.length === 0 || !draft) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, draft]);
    setDraft(next);
    setDirty(true);
  }

  function revert() {
    if (!detailQuery.data) return;
    setDraft(toDraft(detailQuery.data));
    setPast([]);
    setFuture([]);
    setDirty(false);
    setSelectedSlotKeys([]);
  }

  const stats = useMemo(() => {
    if (!draft) return { cards: 0, priced: 0, valueCents: 0 };
    let cards = 0;
    let priced = 0;
    let valueCents = 0;
    for (const p of draft.pages) {
      for (const s of p.slots) {
        cards += 1;
        if (!s.isMissing && s.priceCents != null) {
          priced += 1;
          valueCents += s.priceCents;
        }
      }
    }
    return { cards, priced, valueCents };
  }, [draft]);

  if (detailQuery.isLoading) {
    return (
      <main className="container py-8 flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-[520px] w-full rounded-xl" />
      </main>
    );
  }

  if (detailQuery.isError || !detailQuery.data || !draft) {
    return (
      <main className="container py-8 flex flex-col gap-4">
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertDescription>
            {detailQuery.error?.message ?? "Binder not found"}
          </AlertDescription>
        </Alert>
        <Link to="/binders" className={buttonVariants({ variant: "outline" })}>
          <IconArrowLeft data-icon="inline-start" />
          Back to Binders
        </Link>
      </main>
    );
  }

  const binder = detailQuery.data;
  const currentDraft: DraftState = draft;
  const safePageIdx = Math.min(
    pageIndex,
    Math.max(0, currentDraft.pages.length - 1),
  );
  const activePage = currentDraft.pages[safePageIdx];
  const perPage = currentDraft.gridCols * currentDraft.gridRows;
  const slotMap = new Map(activePage.slots.map((s) => [s.slotIndex, s]));

  function slotKey(pIdx: number, sIdx: number) {
    return `${pIdx}:${sIdx}`;
  }

  function toggleSelect(sIdx: number) {
    const key = slotKey(safePageIdx, sIdx);
    setSelectedSlotKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function handleDrop(targetSlotIdx: number) {
    if (dragFrom === null || dragFrom === targetSlotIdx) return;
    const nextPages = currentDraft.pages.map((p, idx) => {
      if (idx !== safePageIdx) return p;
      const slots = [...p.slots];
      const fromIdx = slots.findIndex((s) => s.slotIndex === dragFrom);
      if (fromIdx === -1) return p;

      if (reorderMode === "swap") {
        const toIdx = slots.findIndex((s) => s.slotIndex === targetSlotIdx);
        slots[fromIdx] = { ...slots[fromIdx], slotIndex: targetSlotIdx };
        if (toIdx !== -1) {
          slots[toIdx] = { ...slots[toIdx], slotIndex: dragFrom };
        }
      } else {
        // Push reorder: pull moved item out, re-index contiguous around target
        const [moved] = slots.splice(fromIdx, 1);
        const ordered = slots.sort((a, b) => a.slotIndex - b.slotIndex);
        const insertAt = ordered.findIndex(
          (s) => s.slotIndex >= targetSlotIdx,
        );
        if (insertAt === -1) ordered.push(moved);
        else ordered.splice(insertAt, 0, moved);
        return {
          ...p,
          slots: ordered.slice(0, perPage).map((s, i) => ({
            ...s,
            slotIndex: i,
          })),
        };
      }
      return { ...p, slots };
    });
    setDragFrom(null);
    commit({ ...currentDraft, pages: nextPages });
  }

  function addPage() {
    const nextPages = [
      ...currentDraft.pages,
      { id: `page-${Date.now()}`, label: null, slots: [] },
    ];
    commit({ ...currentDraft, pages: nextPages });
    setPageIndex(nextPages.length - 1);
  }

  function deleteCurrentPage() {
    if (currentDraft.pages.length <= 1) {
      commit({
        ...currentDraft,
        pages: [{ ...currentDraft.pages[0], slots: [], label: null }],
      });
      return;
    }
    const nextPages = currentDraft.pages.filter((_, i) => i !== safePageIdx);
    commit({ ...currentDraft, pages: nextPages });
    setPageIndex(Math.max(0, safePageIdx - 1));
    setSelectedSlotKeys([]);
  }

  function compactCards() {
    const allSlots = currentDraft.pages.flatMap((p) =>
      [...p.slots].sort((a, b) => a.slotIndex - b.slotIndex),
    );
    const totalPages = Math.max(1, Math.ceil(allSlots.length / perPage));
    const nextPages: DraftPage[] = Array.from({ length: totalPages }, (_, i) => ({
      id: currentDraft.pages[i]?.id ?? `page-${Date.now()}-${i}`,
      label: currentDraft.pages[i]?.label ?? null,
      slots: allSlots
        .slice(i * perPage, (i + 1) * perPage)
        .map((s, idx) => ({ ...s, slotIndex: idx })),
    }));
    commit({ ...currentDraft, pages: nextPages });
    setPageIndex(0);
  }

  function applySort(field: SortField, desc: boolean) {
    setSortField(field);
    setSortDesc(desc);
    if (field === "custom") return;

    const allSlots = currentDraft.pages.flatMap((p) => p.slots);
    allSlots.sort((a, b) => {
      let cmp = 0;
      if (field === "name") cmp = a.name.localeCompare(b.name);
      else if (field === "rarity") cmp = a.rarity.localeCompare(b.rarity);
      else if (field === "set") cmp = a.setNumber.localeCompare(b.setNumber);
      else if (field === "price")
        cmp = (a.priceCents ?? -1) - (b.priceCents ?? -1);
      return desc ? -cmp : cmp;
    });

    const totalPages = Math.max(1, Math.ceil(allSlots.length / perPage));
    const nextPages: DraftPage[] = Array.from({ length: totalPages }, (_, i) => ({
      id: currentDraft.pages[i]?.id ?? `page-${Date.now()}-${i}`,
      label: currentDraft.pages[i]?.label ?? null,
      slots: allSlots
        .slice(i * perPage, (i + 1) * perPage)
        .map((s, idx) => ({ ...s, slotIndex: idx })),
    }));
    commit({ ...currentDraft, pages: nextPages });
    setPageIndex(0);
  }

  function clearBinder() {
    if (!window.confirm("Clear all cards from this binder?")) return;
    commit({
      ...currentDraft,
      pages: [{ id: currentDraft.pages[0].id, label: null, slots: [] }],
    });
    setPageIndex(0);
    setSelectedSlotKeys([]);
  }

  function changeGrid(value: string) {
    const [cols, rows] = value.split("x").map(Number);
    const newPerPage = cols * rows;
    const allSlots = currentDraft.pages.flatMap((p) =>
      [...p.slots].sort((a, b) => a.slotIndex - b.slotIndex),
    );
    const totalPages = Math.max(1, Math.ceil(allSlots.length / newPerPage));
    const nextPages: DraftPage[] = Array.from({ length: totalPages }, (_, i) => ({
      id: currentDraft.pages[i]?.id ?? `page-${Date.now()}-${i}`,
      label: currentDraft.pages[i]?.label ?? null,
      slots: allSlots
        .slice(i * newPerPage, (i + 1) * newPerPage)
        .map((s, idx) => ({ ...s, slotIndex: idx })),
    }));
    commit({
      ...currentDraft,
      gridCols: cols,
      gridRows: rows,
      pages: nextPages,
    });
    setPageIndex(0);
  }

  function addCopiesToDraft(copies: OwnedCopyOption[]) {
    if (!addTarget || copies.length === 0) return;
    const nextPages = currentDraft.pages.map((p) => ({
      ...p,
      slots: [...p.slots],
    }));

    copies.forEach((copy, i) => {
      const slotData: BinderSlotView = {
        slotIndex: 0,
        cardCopyId: copy.copyId,
        cardId: copy.cardId,
        blueprintId: copy.blueprintId,
        isMissing: false,
        name: copy.name,
        setNumber: copy.setNumber,
        rarity: copy.rarity,
        condition: copy.condition,
        language: copy.language,
        imageUrl: copy.imageUrl,
        priceCents: copy.priceCents,
      };

      if (i === 0 && addTarget.slotIndex !== null) {
        const p = nextPages[addTarget.pageIndex];
        p.slots = p.slots.filter((s) => s.slotIndex !== addTarget.slotIndex);
        p.slots.push({ ...slotData, slotIndex: addTarget.slotIndex });
        return;
      }

      let placed = false;
      for (let pIdx = addTarget.pageIndex; pIdx < nextPages.length; pIdx++) {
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
        nextPages.push({
          id: `page-${Date.now()}-${i}`,
          label: null,
          slots: [{ ...slotData, slotIndex: 0 }],
        });
      }
    });

    commit({ ...currentDraft, pages: nextPages });
    setAddTarget(null);
  }

  function batchToggleMissing() {
    const selectedSet = new Set(selectedSlotKeys);
    const nextPages = currentDraft.pages.map((p, pIdx) => ({
      ...p,
      slots: p.slots.map((s) =>
        selectedSet.has(slotKey(pIdx, s.slotIndex))
          ? { ...s, isMissing: !s.isMissing }
          : s,
      ),
    }));
    commit({ ...currentDraft, pages: nextPages });
  }

  function batchRemoveSelected() {
    const selectedSet = new Set(selectedSlotKeys);
    const nextPages = currentDraft.pages.map((p, pIdx) => ({
      ...p,
      slots: p.slots.filter((s) => !selectedSet.has(slotKey(pIdx, s.slotIndex))),
    }));
    commit({ ...currentDraft, pages: nextPages });
    setSelectedSlotKeys([]);
  }

  return (
    <div className="min-h-[calc(100dvh-3.5rem)] flex flex-col bg-background">
      {/* Mobile minimal top bar */}
      <div className="sm:hidden sticky top-0 z-[var(--z-sticky-nav)] flex h-12 items-center justify-between border-b border-border bg-background/95 px-3 backdrop-blur-sm">
        <div className="flex items-center gap-1">
          <Link
            to="/binders"
            className="inline-flex size-8 items-center justify-center rounded-md text-foreground hover:bg-accent"
            aria-label="Back to binders"
          >
            <IconArrowLeft className="size-4" />
          </Link>
          <span className="text-sm font-semibold truncate max-w-[140px]">
            {binder.name}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={undo}
            disabled={past.length === 0}
            aria-label="Undo"
          >
            <IconArrowBackUp className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={redo}
            disabled={future.length === 0}
            aria-label="Redo"
          >
            <IconArrowForwardUp className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setInspectorOpen((o) => !o)}
            aria-label="Toggle inspector"
          >
            <IconLayoutSidebarRightCollapse className="size-4" />
          </Button>
        </div>
      </div>

      {/* Main 3-zone editor */}
      <div className="flex-1 flex gap-4 p-3 sm:p-5 pb-28 sm:pb-24 max-w-[1600px] w-full mx-auto">
        {/* Zone 1: Left floating vertical toolbar (desktop) */}
        <aside
          aria-label="Binder tools"
          className="hidden sm:flex flex-col items-center gap-1 self-start sticky top-20 rounded-full border border-border bg-card p-1.5 shadow-[var(--shadow-float)]"
        >
          <Button
            size="icon"
            className="rounded-full"
            onClick={() =>
              setAddTarget({ pageIndex: safePageIdx, slotIndex: null })
            }
            title="Add cards"
            aria-label="Add cards"
          >
            <IconPlus className="size-4" />
          </Button>
          <Button
            variant={reorderMode === "push" ? "secondary" : "ghost"}
            size="icon"
            className="rounded-full"
            onClick={() =>
              setReorderMode((m) => (m === "swap" ? "push" : "swap"))
            }
            title={`Reorder mode: ${reorderMode}`}
            aria-label={`Reorder mode: ${reorderMode}`}
          >
            <IconArrowsExchange className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            onClick={() => setOverviewOpen(true)}
            title="Page overview"
            aria-label="Page overview"
          >
            <IconLayoutGrid className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            onClick={() => setSearchOpen(true)}
            title="Search in binder"
            aria-label="Search in binder"
          >
            <IconSearch className="size-4" />
          </Button>
          <div className="relative">
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
              onClick={() => setColorOpen((o) => !o)}
              title="Binder color"
              aria-label="Binder color"
            >
              <IconPalette className="size-4" />
            </Button>
            {colorOpen && (
              <div className="absolute left-12 top-0 z-[var(--z-dropdown)] w-48 rounded-lg border border-border bg-popover p-3 shadow-[var(--shadow-float)]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium">Binder color</span>
                  <button
                    type="button"
                    onClick={() => setColorOpen(false)}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="Close color picker"
                  >
                    <IconX className="size-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BINDER_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => {
                        commit({ ...draft, color: hex });
                        setColorOpen(false);
                      }}
                      className={`size-6 rounded-full border-2 ${
                        draft.color === hex
                          ? "border-foreground scale-110"
                          : "border-transparent"
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Set color ${hex}`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="my-1 h-px w-6 bg-border" />
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            onClick={undo}
            disabled={past.length === 0}
            title="Undo"
            aria-label="Undo"
          >
            <IconArrowBackUp className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            onClick={redo}
            disabled={future.length === 0}
            title="Redo"
            aria-label="Redo"
          >
            <IconArrowForwardUp className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            onClick={compactCards}
            title="Compact cards"
            aria-label="Compact cards"
          >
            <IconChevronsLeft className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full text-destructive hover:text-destructive"
            onClick={clearBinder}
            title="Clear binder"
            aria-label="Clear binder"
          >
            <IconTrash className="size-4" />
          </Button>
        </aside>

        {/* Zone 2: Center binder spread */}
        <section className="flex-1 min-w-0 flex flex-col gap-3">
          {/* Top spread header */}
          <div className="hidden sm:flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link
                to="/binders"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                <IconArrowLeft data-icon="inline-start" />
                Binders
              </Link>
              <span className="text-sm font-semibold text-foreground">
                {binder.name}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                value={activePage.label ?? ""}
                onChange={(e) => {
                  const label = e.target.value || null;
                  commit({
                    ...draft,
                    pages: draft.pages.map((p, i) =>
                      i === safePageIdx ? { ...p, label } : p,
                    ),
                  });
                }}
                placeholder="Add page label…"
                className="h-8 w-40 text-xs bg-card"
                aria-label="Page label"
              />
              <div className="flex items-center gap-1 rounded-md border border-border bg-card px-1 py-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  disabled={safePageIdx === 0}
                  onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
                  aria-label="Previous page"
                >
                  <IconChevronLeft className="size-3.5" />
                </Button>
                <span className="num px-1.5 text-xs font-medium">
                  {safePageIdx + 1} / {draft.pages.length}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  disabled={safePageIdx >= draft.pages.length - 1}
                  onClick={() =>
                    setPageIndex((i) =>
                      Math.min(draft.pages.length - 1, i + 1),
                    )
                  }
                  aria-label="Next page"
                >
                  <IconChevronRight className="size-3.5" />
                </Button>
              </div>
              <Button size="sm" variant="outline" onClick={addPage}>
                <IconPlus data-icon="inline-start" />
                Add Page
              </Button>
              {!inspectorOpen && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setInspectorOpen(true)}
                >
                  Inspector
                </Button>
              )}
            </div>
          </div>

          {/* Spread container */}
          <div className="grid grid-cols-1 xl:grid-cols-[240px_1fr] gap-4 items-start">
            {/* Inside Front Cover */}
            <div
              className="hidden xl:flex flex-col justify-between rounded-xl border border-border bg-card p-5 min-h-[420px] relative overflow-hidden"
              style={{
                background: `linear-gradient(160deg, ${draft.color}22, transparent 60%)`,
              }}
            >
              <div
                className="absolute inset-y-0 left-0 w-1.5"
                style={{ backgroundColor: draft.color }}
              />
              <div className="pl-2 flex flex-col gap-2">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
                  Binder Cover
                </span>
                <h2 className="text-xl font-bold text-foreground">
                  {binder.name}
                </h2>
                {binder.description && (
                  <p className="text-xs text-muted-foreground">
                    {binder.description}
                  </p>
                )}
              </div>
              <div className="pl-2 flex flex-col gap-3 border-t border-border pt-4">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Cards</span>
                  <span className="num font-semibold">{stats.cards}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Pages</span>
                  <span className="num font-semibold">
                    {draft.pages.length}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Est. Value</span>
                  <span className="num font-semibold text-[var(--color-price)]">
                    {formatPriceCents(stats.valueCents)}
                  </span>
                </div>
              </div>
            </div>

            {/* Active pocket grid */}
            <div className="rounded-xl border border-border bg-card p-3 sm:p-4">
              <div
                className="grid gap-2.5 sm:gap-3"
                style={{
                  gridTemplateColumns: `repeat(${draft.gridCols}, minmax(0, 1fr))`,
                }}
              >
                {Array.from({ length: perPage }).map((_, sIdx) => {
                  const slot = slotMap.get(sIdx);
                  const isSelected = selectedSlotKeys.includes(
                    slotKey(safePageIdx, sIdx),
                  );

                  if (!slot) {
                    return (
                      <button
                        key={sIdx}
                        type="button"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handleDrop(sIdx)}
                        onClick={() =>
                          setAddTarget({
                            pageIndex: safePageIdx,
                            slotIndex: sIdx,
                          })
                        }
                        className="group aspect-3/4 rounded-lg border border-dashed border-border bg-background/50 flex flex-col items-center justify-center gap-1 text-muted-foreground transition-colors hover:border-[var(--color-accent)] hover:text-foreground"
                        aria-label={`Add card to slot ${sIdx + 1}`}
                      >
                        <IconPlus className="size-5 opacity-40 group-hover:opacity-100" />
                        <span className="text-[10px] opacity-0 group-hover:opacity-80">
                          Add card
                        </span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={sIdx}
                      draggable
                      onDragStart={() => setDragFrom(sIdx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDrop(sIdx)}
                      onClick={() => toggleSelect(sIdx)}
                      className={`group relative aspect-3/4 rounded-lg overflow-hidden border-2 bg-muted cursor-pointer transition-all ${
                        isSelected
                          ? "border-[var(--color-accent)] ring-2 ring-[var(--color-accent)]/30"
                          : "border-border hover:border-[var(--color-rule-2)]"
                      } ${slot.isMissing && dimMissing ? "opacity-45 grayscale" : ""}`}
                    >
                      {slot.imageUrl ? (
                        <img
                          src={slot.imageUrl}
                          alt={slot.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full p-2 flex items-center justify-center text-center text-[11px] font-medium text-muted-foreground">
                          {slot.name}
                        </div>
                      )}

                      {slot.isMissing && (
                        <span className="absolute top-1.5 left-1.5 rounded bg-zinc-950/85 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                          Missing
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspectSlot(slot);
                        }}
                        className="absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-full bg-zinc-950/80 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                        aria-label={`Inspect ${slot.name}`}
                      >
                        <IconZoomIn className="size-3.5" />
                      </button>

                      {showPrices && (
                        <span className="num absolute bottom-1.5 left-1.5 rounded-full bg-zinc-950/85 px-2 py-0.5 text-[10px] sm:text-xs font-semibold text-emerald-400">
                          {formatPriceCents(slot.priceCents)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Zone 3: Right collapsible inspector */}
        {inspectorOpen && (
          <aside className="hidden lg:flex w-64 shrink-0 flex-col gap-3 self-start sticky top-20 rounded-xl border border-border bg-card p-3">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Inspector
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                onClick={() => setInspectorOpen(false)}
                aria-label="Close inspector"
              >
                <IconLayoutSidebarRightCollapse className="size-4" />
              </Button>
            </div>

            <details open className="group flex flex-col gap-2">
              <summary className="flex items-center justify-between cursor-pointer text-xs font-semibold text-foreground list-none">
                <span>Overview</span>
                <IconChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2 rounded-lg border border-border bg-background p-3 flex flex-col gap-1">
                <span className="text-[11px] text-muted-foreground">
                  Binder Value
                </span>
                <span className="num text-xl font-bold text-[var(--color-price)]">
                  {formatPriceCents(stats.valueCents)}
                </span>
                <span className="num text-[11px] text-muted-foreground">
                  {stats.priced} / {stats.cards} priced cards
                </span>
              </div>
            </details>

            <div className="h-px bg-border" />

            <details open className="group">
              <summary className="flex items-center justify-between cursor-pointer text-xs font-semibold text-foreground list-none">
                <span>Layout</span>
                <IconChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2 flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">
                    Grid Size
                  </Label>
                  <Select
                    value={`${draft.gridCols}x${draft.gridRows}`}
                    onValueChange={(v) => v && changeGrid(v)}
                  >
                    <SelectTrigger className="h-8 bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {GRID_PRESETS.map((p) => (
                          <SelectItem key={p} value={p}>
                            {p.replace("x", "×")}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span>Show price pill</span>
                  <input
                    type="checkbox"
                    checked={showPrices}
                    onChange={(e) => setShowPrices(e.target.checked)}
                  />
                </label>
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span>Dim missing cards</span>
                  <input
                    type="checkbox"
                    checked={dimMissing}
                    onChange={(e) => setDimMissing(e.target.checked)}
                  />
                </label>
              </div>
            </details>

            <div className="h-px bg-border" />

            <details open className="group">
              <summary className="flex items-center justify-between cursor-pointer text-xs font-semibold text-foreground list-none">
                <span>Organize</span>
                <IconChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2 flex flex-col gap-2.5">
                <div className="flex items-center gap-1.5">
                  <Select
                    value={sortField}
                    onValueChange={(v) =>
                      applySort((v as SortField) ?? "custom", sortDesc)
                    }
                  >
                    <SelectTrigger className="h-8 flex-1 bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="custom">Custom Order</SelectItem>
                        <SelectItem value="name">Name (A-Z)</SelectItem>
                        <SelectItem value="rarity">Rarity</SelectItem>
                        <SelectItem value="set">Set Number</SelectItem>
                        <SelectItem value="price">Market Price</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="icon"
                    className="size-8 shrink-0"
                    onClick={() => applySort(sortField, !sortDesc)}
                    aria-label="Toggle sort direction"
                  >
                    {sortDesc ? (
                      <IconArrowDown className="size-3.5" />
                    ) : (
                      <IconArrowUp className="size-3.5" />
                    )}
                  </Button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    Page {safePageIdx + 1} of {draft.pages.length}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button variant="outline" size="xs" onClick={addPage}>
                      <IconPlus data-icon="inline-start" />
                      Add page
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      className="text-destructive"
                      onClick={deleteCurrentPage}
                    >
                      <IconTrash data-icon="inline-start" />
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
            </details>
          </aside>
        )}
      </div>

      {/* Floating multi-select toolbar (strictly BELOW modals via --z-sticky) */}
      {selectedSlotKeys.length > 0 && (
        <div className="fixed inset-x-0 bottom-20 sm:bottom-16 z-[var(--z-sticky)] flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 shadow-[var(--shadow-float)] text-xs">
            <span className="font-semibold px-1.5 num">
              {selectedSlotKeys.length} selected
            </span>
            <Button variant="ghost" size="xs" onClick={batchToggleMissing}>
              <IconEyeOff data-icon="inline-start" />
              Toggle missing
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="text-destructive"
              onClick={batchRemoveSelected}
            >
              <IconTrash data-icon="inline-start" />
              Remove
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              onClick={() => setSelectedSlotKeys([])}
              aria-label="Clear selection"
            >
              <IconX className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* Explicit Save / Revert sticky bar */}
      {dirty && (
        <div className="fixed inset-x-0 bottom-16 sm:bottom-4 z-[var(--z-sticky)] flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[var(--color-accent)]/60 bg-card px-4 py-2 shadow-[var(--shadow-float)] text-xs">
            <span className="font-medium text-foreground">Unsaved changes</span>
            <Button variant="outline" size="xs" onClick={revert}>
              Revert
            </Button>
            <Button
              size="xs"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate(draft)}
            >
              <IconCheck data-icon="inline-start" />
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      )}

      {/* Mobile bottom pagination dock */}
      <div className="sm:hidden fixed inset-x-0 bottom-3 z-[var(--z-sticky-nav)] flex justify-center px-3 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-background/95 backdrop-blur-md px-2 py-1.5 shadow-[var(--shadow-float)]">
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            disabled={safePageIdx === 0}
            onClick={() => setPageIndex(0)}
          >
            <IconChevronsLeft className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            disabled={safePageIdx === 0}
            onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
          >
            <IconChevronLeft className="size-4" />
          </Button>
          <span className="num px-2 text-xs font-semibold">
            {safePageIdx + 1}/{draft.pages.length}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            disabled={safePageIdx >= draft.pages.length - 1}
            onClick={() =>
              setPageIndex((i) => Math.min(draft.pages.length - 1, i + 1))
            }
          >
            <IconChevronRight className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full"
            disabled={safePageIdx >= draft.pages.length - 1}
            onClick={() => setPageIndex(draft.pages.length - 1)}
          >
            <IconChevronsRight className="size-4" />
          </Button>
          <Button
            size="icon"
            className="size-8 rounded-full ml-1"
            onClick={() =>
              setAddTarget({ pageIndex: safePageIdx, slotIndex: null })
            }
            aria-label="Add card"
          >
            <IconPlus className="size-4" />
          </Button>
        </div>
      </div>

      {/* Add Cards modal */}
      <AddCardsModal
        open={addTarget !== null}
        onClose={() => setAddTarget(null)}
        onAdd={addCopiesToDraft}
      />

      {/* Page Overview modal */}
      <Dialog open={overviewOpen} onOpenChange={setOverviewOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Page Overview</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {draft.pages.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPageIndex(i);
                  setOverviewOpen(false);
                }}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  i === safePageIdx
                    ? "border-[var(--color-accent)] bg-[var(--color-accent)]/10"
                    : "border-border bg-card hover:bg-accent/50"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>{p.label ?? `Page ${i + 1}`}</span>
                  <span className="num text-muted-foreground">
                    {p.slots.length}/{perPage}
                  </span>
                </div>
                <div
                  className="mt-2 grid gap-0.5"
                  style={{
                    gridTemplateColumns: `repeat(${draft.gridCols}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from({ length: perPage }).map((_, sIdx) => {
                    const occupied = p.slots.some((s) => s.slotIndex === sIdx);
                    return (
                      <span
                        key={sIdx}
                        className={`aspect-3/4 rounded-[2px] ${
                          occupied ? "bg-[var(--color-accent)]/70" : "bg-muted"
                        }`}
                      />
                    );
                  })}
                </div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Search in binder modal */}
      <SearchInBinderModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        pages={draft.pages}
        onJump={(pIdx, slot) => {
          setPageIndex(pIdx);
          setInspectSlot(slot);
          setSearchOpen(false);
        }}
      />

      {/* Quick Card Detail modal (renders above floating multi-select bar) */}
      <Dialog
        open={inspectSlot !== null}
        onOpenChange={(o) => !o && setInspectSlot(null)}
      >
        <DialogContent className="sm:max-w-md z-[var(--z-modal)]">
          {inspectSlot && (
            <>
              <DialogHeader>
                <DialogTitle>{inspectSlot.name}</DialogTitle>
              </DialogHeader>
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="w-36 aspect-3/4 shrink-0 overflow-hidden rounded-lg border border-border bg-muted mx-auto sm:mx-0">
                  {inspectSlot.imageUrl ? (
                    <img
                      src={inspectSlot.imageUrl}
                      alt={inspectSlot.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-xs text-muted-foreground">
                      No scan
                    </div>
                  )}
                </div>
                <div className="flex-1 flex flex-col justify-between gap-3 text-sm">
                  <div className="flex flex-col gap-1.5">
                    <div className="text-xs text-muted-foreground">
                      {inspectSlot.setNumber} · {inspectSlot.rarity}
                    </div>
                    {inspectSlot.condition && (
                      <div className="text-xs">
                        {inspectSlot.condition} ·{" "}
                        {(inspectSlot.language ?? "").toUpperCase()}
                      </div>
                    )}
                    <div className="num text-2xl font-bold text-[var(--color-price)] pt-1">
                      {formatPriceCents(inspectSlot.priceCents)}
                    </div>
                  </div>
                  {inspectSlot.cardId && (
                    <Link
                      to="/cards/$cardId"
                      params={{ cardId: String(inspectSlot.cardId) }}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      <IconEye data-icon="inline-start" />
                      Open full card page
                      <IconArrowRight data-icon="inline-end" />
                    </Link>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddCardsModal({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (copies: OwnedCopyOption[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const copiesQuery = useQuery({
    queryKey: ["owned-copies", query],
    queryFn: () => listOwnedCardCopiesFn({ data: { q: query } }),
    enabled: open,
  });

  const copies = copiesQuery.data ?? [];

  function toggle(copyId: number) {
    setSelectedIds((prev) =>
      prev.includes(copyId)
        ? prev.filter((id) => id !== copyId)
        : [...prev, copyId],
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setSelectedIds([]);
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Add cards from your collection</DialogTitle>
        </DialogHeader>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or set number…"
        />
        <div className="flex-1 overflow-y-auto flex flex-col gap-1 max-h-72 py-1">
          {copiesQuery.isLoading && (
            <div className="text-xs text-muted-foreground py-6 text-center">
              Loading cards…
            </div>
          )}
          {!copiesQuery.isLoading && copies.length === 0 && (
            <div className="text-xs text-muted-foreground py-6 text-center">
              No matching owned cards.
            </div>
          )}
          {copies.map((c) => {
            const checked = selectedIds.includes(c.copyId);
            return (
              <label
                key={c.copyId}
                className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs cursor-pointer ${
                  checked ? "bg-[var(--color-accent)]/15" : "hover:bg-accent/50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(c.copyId)}
                />
                {c.imageUrl ? (
                  <img
                    src={c.imageUrl}
                    alt=""
                    className="h-9 w-6 rounded-[2px] object-cover border border-border shrink-0"
                  />
                ) : (
                  <span className="h-9 w-6 rounded-[2px] bg-muted border border-border shrink-0" />
                )}
                <span className="flex-1 min-w-0">
                  <span className="block truncate font-semibold text-foreground">
                    {c.name}
                  </span>
                  <span className="text-muted-foreground">
                    {c.setNumber} · {c.rarity}
                  </span>
                </span>
                <span className="num font-semibold text-[var(--color-price)]">
                  {formatPriceCents(c.priceCents)}
                </span>
              </label>
            );
          })}
        </div>
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={selectedIds.length === 0}
            onClick={() => {
              const picked = copies.filter((c) =>
                selectedIds.includes(c.copyId),
              );
              setSelectedIds([]);
              onAdd(picked);
            }}
          >
            Add {selectedIds.length > 0 ? `${selectedIds.length} cards` : ""}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SearchInBinderModal({
  open,
  onClose,
  pages,
  onJump,
}: {
  open: boolean;
  onClose: () => void;
  pages: DraftPage[];
  onJump: (pageIndex: number, slot: BinderSlotView) => void;
}) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: { pageIndex: number; slot: BinderSlotView }[] = [];
    pages.forEach((p, pIdx) => {
      for (const s of p.slots) {
        if (
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.setNumber.toLowerCase().includes(q)
        ) {
          list.push({ pageIndex: pIdx, slot: s });
        }
      }
    });
    return list;
  }, [pages, query]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Search in this binder</DialogTitle>
        </DialogHeader>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Card name or set number…"
        />
        <div className="flex-1 overflow-y-auto flex flex-col gap-1 max-h-64">
          {results.map(({ pageIndex, slot }, idx) => (
            <button
              key={`${pageIndex}-${slot.slotIndex}-${idx}`}
              type="button"
              onClick={() => onJump(pageIndex, slot)}
              className="flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-accent/60"
            >
              <span className="truncate font-medium text-foreground">
                {slot.name}{" "}
                <span className="text-muted-foreground font-normal">
                  · p.{pageIndex + 1}
                </span>
              </span>
              <span className="num font-semibold text-[var(--color-price)]">
                {formatPriceCents(slot.priceCents)}
              </span>
            </button>
          ))}
          {results.length === 0 && (
            <div className="text-xs text-muted-foreground py-6 text-center">
              No cards match.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
