import {
  IconAlertCircle,
  IconArrowDown,
  IconArrowUp,
  IconBooks,
  IconCopy,
  IconEdit,
  IconLayoutGrid,
  IconList,
  IconLock,
  IconLockOpen,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button, buttonVariants } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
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
import { DataTable, type DataTableFeatures } from "~/components/ui/data-table";
import { createColumnHelper } from "@tanstack/react-table";
import {
  createBinderFn,
  deleteBinderFn,
  duplicateBinderFn,
  getBindersFn,
  listOwnedCardCopiesFn,
  updateBinderMetaFn,
} from "~/lib/api/binders";
import {
  BINDER_COLORS,
  BINDER_GRID_PRESETS,
  parseBinderGrid,
} from "~/lib/binder-layout";
import { useActiveGame } from "~/hooks/use-active-game";
import { formatPriceCents } from "~/lib/card-constants";
import {
  CURATED_GAMES,
  getGameConfigById,
  isGameSlug,
  type GameConfig,
  type GameSlug,
} from "~/lib/games";
import type { BinderSummary } from "~/server/binders";

type SortKey = "updated" | "created" | "name" | "cards" | "value";

export const Route = createFileRoute("/binders/")({
  validateSearch: (search: Record<string, unknown>): { game?: GameSlug } => ({
    ...(isGameSlug(search.game) ? { game: search.game } : {}),
  }),
  component: BindersPage,
});

function formatDateShort(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function BindersPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { activeGame, activeGameConfig } = useActiveGame();
  const activeGameId = activeGameConfig?.ctGameId;

  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("updated");
  const [sortDesc, setSortDesc] = useState(true);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const [createOpen, setCreateOpen] = useState(false);
  const [editingBinder, setEditingBinder] = useState<BinderSummary | null>(
    null,
  );

  const bindersQuery = useQuery({
    queryKey: ["binders", activeGameId ?? "all"],
    queryFn: () =>
      getBindersFn({
        data: activeGameId != null ? { gameId: activeGameId } : undefined,
      }),
  });

  const duplicateMutation = useMutation({
    mutationFn: (binderId: string) => duplicateBinderFn({ data: { binderId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["binders"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (binderId: string) => deleteBinderFn({ data: { binderId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["binders"] }),
  });

  const lockMutation = useMutation({
    mutationFn: ({
      binderId,
      isLocked,
    }: {
      binderId: string;
      isLocked: boolean;
    }) => updateBinderMetaFn({ data: { binderId, isLocked } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["binders"] }),
  });

  const allBinders = bindersQuery.data ?? [];
  const totals = useMemo(() => {
    let cards = 0;
    let valueCents = 0;
    for (const b of allBinders) {
      cards += b.cardCount;
      valueCents += b.estimatedValueCents;
    }
    return { count: allBinders.length, cards, valueCents };
  }, [allBinders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? allBinders.filter(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            (b.description ?? "").toLowerCase().includes(q),
        )
      : [...allBinders];

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "updated") cmp = a.updatedAt.localeCompare(b.updatedAt);
      else if (sortBy === "created")
        cmp = a.createdAt.localeCompare(b.createdAt);
      else if (sortBy === "name") cmp = a.name.localeCompare(b.name);
      else if (sortBy === "cards") cmp = a.cardCount - b.cardCount;
      else if (sortBy === "value")
        cmp = a.estimatedValueCents - b.estimatedValueCents;
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [allBinders, search, sortBy, sortDesc]);

  function handleDelete(binder: BinderSummary) {
    if (!window.confirm(`Delete binder "${binder.name}"?`)) return;
    deleteMutation.mutate(binder.id);
  }

  return (
    <main className="container py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1>My binders</h1>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span>
              <strong className="num font-semibold text-foreground">
                {totals.count}
              </strong>{" "}
              {totals.count === 1 ? "binder" : "binders"}
            </span>
            <span className="h-3.5 w-px bg-border" aria-hidden="true" />
            <span>
              <strong className="num font-semibold text-foreground">
                {totals.cards}
              </strong>{" "}
              cards
            </span>
            <span className="h-3.5 w-px bg-border" aria-hidden="true" />
            <span>
              Est. value{" "}
              <strong className="num font-semibold text-[var(--color-price)]">
                {formatPriceCents(totals.valueCents)}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/import"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <IconUpload data-icon="inline-start" />
            Import
          </Link>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <IconPlus data-icon="inline-start" />
            New Binder
          </Button>
        </div>
      </div>

      {allBinders.length > 0 && (
        <section
          aria-label="Filter and sort binders"
          className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-card p-3"
        >
          <div className="relative flex-1 min-w-[200px]">
            <IconSearch className="size-4 text-muted-foreground pointer-events-none absolute left-2.5 top-2.5" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search binders…"
              aria-label="Search binders"
              className="pl-8 bg-background"
            />
          </div>

          <Select
            value={sortBy}
            onValueChange={(v) => setSortBy((v as SortKey) ?? "updated")}
          >
            <SelectTrigger
              aria-label="Sort binders"
              className="w-44 bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="updated">Last modified</SelectItem>
                <SelectItem value="created">Date created</SelectItem>
                <SelectItem value="name">Name</SelectItem>
                <SelectItem value="cards">Card count</SelectItem>
                <SelectItem value="value">Estimated value</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setSortDesc((d) => !d)}
            aria-label="Reverse sort order"
            title={sortDesc ? "Descending" : "Ascending"}
          >
            {sortDesc ? (
              <IconArrowDown className="size-4" />
            ) : (
              <IconArrowUp className="size-4" />
            )}
          </Button>

          <div
            role="group"
            aria-label="View mode"
            className="hidden sm:inline-flex overflow-hidden rounded-md border border-input bg-background"
          >
            <Button
              type="button"
              variant={viewMode === "grid" ? "default" : "ghost"}
              size="icon"
              onClick={() => setViewMode("grid")}
              aria-label="Grid view"
              aria-pressed={viewMode === "grid"}
            >
              <IconLayoutGrid className="size-4" />
            </Button>
            <Button
              type="button"
              variant={viewMode === "list" ? "default" : "ghost"}
              size="icon"
              onClick={() => setViewMode("list")}
              aria-label="List view"
              aria-pressed={viewMode === "list"}
            >
              <IconList className="size-4" />
            </Button>
          </div>
        </section>
      )}

      {bindersQuery.isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-lg" />
          ))}
        </div>
      )}

      {bindersQuery.isError && (
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertDescription>{bindersQuery.error.message}</AlertDescription>
        </Alert>
      )}

      {!bindersQuery.isLoading && allBinders.length === 0 && (
        <Empty className="rounded-lg border border-border bg-card py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconBooks />
            </EmptyMedia>
            <EmptyTitle>No binders yet</EmptyTitle>
            <EmptyDescription>
              Create a blank binder or group cards from your collection to track
              their combined CardTrader value.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setCreateOpen(true)}>
              <IconPlus data-icon="inline-start" />
              Create Your First Binder
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {allBinders.length > 0 && viewMode === "grid" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((binder) => (
            <Card
              key={binder.id}
              className="group overflow-hidden rounded-lg py-0 gap-0 border-border transition-[border-color] hover:border-[var(--color-accent)]/70"
            >
              <Link
                to="/binders/$binderId"
                params={{ binderId: binder.id }}
                className="block no-underline"
              >
                <div
                  className="relative h-36 w-full overflow-hidden border-b border-border p-3 flex items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${binder.color}28, ${binder.color}0a)`,
                  }}
                >
                  <div
                    className="absolute inset-y-0 left-0 w-1.5"
                    style={{ backgroundColor: binder.color }}
                  />
                  {binder.previewImages.length > 0 ? (
                    <div className="grid grid-cols-4 gap-1.5 w-full max-w-[260px]">
                      {binder.previewImages.map((src, i) => (
                        <img
                          key={i}
                          src={src}
                          alt=""
                          className="aspect-3/4 w-full rounded-sm object-cover border border-border/60 shadow-xs"
                        />
                      ))}
                    </div>
                  ) : (
                    <IconBooks
                      className="size-10 opacity-40"
                      style={{ color: binder.color }}
                    />
                  )}
                  <span className="num absolute bottom-2 right-2 rounded-full bg-zinc-950/85 px-2.5 py-0.5 text-xs font-semibold text-emerald-400">
                    {formatPriceCents(binder.estimatedValueCents)}
                  </span>
                </div>
              </Link>

              <CardContent className="p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to="/binders/$binderId"
                    params={{ binderId: binder.id }}
                    className="no-underline min-w-0"
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="truncate text-base font-semibold text-foreground">
                        {binder.name}
                      </h3>
                      {activeGame === "all" && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] px-1.5 py-0 shrink-0"
                        >
                          {binder.gameName}
                        </Badge>
                      )}
                      {binder.isLocked && (
                        <IconLock className="size-3.5 text-muted-foreground shrink-0" />
                      )}
                    </div>
                    {binder.description && (
                      <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                        {binder.description}
                      </p>
                    )}
                  </Link>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-2.5 text-xs text-muted-foreground">
                  <span className="num">
                    {binder.cardCount} cards · {binder.gridCols}×
                    {binder.gridRows}
                  </span>
                  <span>Updated {formatDateShort(binder.updatedAt)}</span>
                </div>

                <div className="flex items-center gap-1 pt-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setEditingBinder(binder)}
                  >
                    <IconEdit data-icon="inline-start" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => duplicateMutation.mutate(binder.id)}
                  >
                    <IconCopy data-icon="inline-start" />
                    Duplicate
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() =>
                      lockMutation.mutate({
                        binderId: binder.id,
                        isLocked: !binder.isLocked,
                      })
                    }
                  >
                    {binder.isLocked ? (
                      <IconLockOpen data-icon="inline-start" />
                    ) : (
                      <IconLock data-icon="inline-start" />
                    )}
                    {binder.isLocked ? "Unlock" : "Lock"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="ml-auto text-destructive hover:text-destructive"
                    onClick={() => handleDelete(binder)}
                  >
                    <IconTrash className="size-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {allBinders.length > 0 && viewMode === "list" && (
        <BindersDataTable
          binders={filtered}
          showGameBadge={activeGame === "all"}
          onEdit={(b) => setEditingBinder(b)}
          onDuplicate={(id) => duplicateMutation.mutate(id)}
          onDelete={handleDelete}
        />
      )}

      <CreateBinderDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        activeGameConfig={activeGameConfig}
        onCreated={(id) => {
          setCreateOpen(false);
          queryClient.invalidateQueries({ queryKey: ["binders"] });
          navigate({ to: "/binders/$binderId", params: { binderId: id } });
        }}
      />

      {editingBinder && (
        <EditBinderDialog
          binder={editingBinder}
          onClose={() => setEditingBinder(null)}
          onSaved={() => {
            setEditingBinder(null);
            queryClient.invalidateQueries({ queryKey: ["binders"] });
          }}
        />
      )}
    </main>
  );
}

const binderColumnHelper = createColumnHelper<
  DataTableFeatures,
  BinderSummary
>();

function BindersDataTable({
  binders,
  showGameBadge,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  binders: BinderSummary[];
  showGameBadge: boolean;
  onEdit: (b: BinderSummary) => void;
  onDuplicate: (id: string) => void;
  onDelete: (b: BinderSummary) => void;
}) {
  const columns = useMemo(
    () =>
      binderColumnHelper.columns([
        binderColumnHelper.accessor("name", {
          header: "Name",
          cell: ({ row }) => {
            const binder = row.original;
            return (
              <Link
                to="/binders/$binderId"
                params={{ binderId: binder.id }}
                className="flex items-center gap-2.5 font-semibold text-foreground no-underline hover:text-[var(--color-accent)]"
              >
                <span
                  className="size-3 rounded-full shrink-0"
                  style={{ backgroundColor: binder.color }}
                />
                <span>{binder.name}</span>
                {binder.isLocked && (
                  <IconLock className="size-3.5 text-muted-foreground" />
                )}
              </Link>
            );
          },
        }),
        ...(showGameBadge
          ? [
              binderColumnHelper.accessor("gameName", {
                header: "Game",
                cell: ({ row }) => (
                  <Badge variant="secondary" className="text-[11px]">
                    {row.original.gameName}
                  </Badge>
                ),
              }),
            ]
          : []),
        binderColumnHelper.accessor("cardCount", {
          header: "Cards",
          meta: { align: "right" },
          cell: ({ row }) => (
            <span className="num">{row.original.cardCount}</span>
          ),
        }),
        binderColumnHelper.accessor("estimatedValueCents", {
          header: "Value",
          meta: { align: "right" },
          cell: ({ row }) => (
            <span className="num font-semibold text-[var(--color-price)]">
              {formatPriceCents(row.original.estimatedValueCents)}
            </span>
          ),
        }),
        binderColumnHelper.accessor("updatedAt", {
          header: "Updated",
          cell: ({ row }) => (
            <span className="text-muted-foreground text-xs">
              {formatDateShort(row.original.updatedAt)}
            </span>
          ),
        }),
        binderColumnHelper.display({
          id: "actions",
          header: "Actions",
          enableSorting: false,
          meta: { align: "right" },
          cell: ({ row }) => {
            const binder = row.original;
            return (
              <div className="inline-flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onEdit(binder)}
                  aria-label="Edit details"
                >
                  <IconEdit className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onDuplicate(binder.id)}
                  aria-label="Duplicate binder"
                >
                  <IconCopy className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-destructive"
                  onClick={() => onDelete(binder)}
                  aria-label="Delete binder"
                >
                  <IconTrash className="size-4" />
                </Button>
              </div>
            );
          },
        }),
      ]),
    [showGameBadge, onEdit, onDuplicate, onDelete],
  );

  return (
    <DataTable
      columns={columns}
      data={binders}
      emptyMessage="No binders match your search."
    />
  );
}

function CreateBinderDialog({
  open,
  onOpenChange,
  activeGameConfig,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeGameConfig?: GameConfig;
  onCreated: (binderId: string) => void;
}) {
  const [mode, setMode] = useState<"blank" | "existing">("blank");
  const [selectedGameId, setSelectedGameId] = useState<number | undefined>(
    activeGameConfig?.ctGameId,
  );
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState<string>(BINDER_COLORS[0]);
  const [grid, setGrid] = useState("3x3");
  const [cardQuery, setCardQuery] = useState("");
  const [selectedCopyIds, setSelectedCopyIds] = useState<number[]>([]);

  useEffect(() => {
    setSelectedGameId(activeGameConfig?.ctGameId);
    setSelectedCopyIds([]);
  }, [activeGameConfig?.ctGameId, open]);

  const effectiveGameId = activeGameConfig?.ctGameId ?? selectedGameId;
  const effectiveGameConfig =
    effectiveGameId != null ? getGameConfigById(effectiveGameId) : undefined;

  const copiesQuery = useQuery({
    queryKey: ["owned-copies", effectiveGameId ?? "all", cardQuery],
    queryFn: () =>
      listOwnedCardCopiesFn({
        data: { q: cardQuery, gameId: effectiveGameId },
      }),
    enabled: open && mode === "existing" && effectiveGameId != null,
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const { cols, rows } = parseBinderGrid(grid);
      return createBinderFn({
        data: {
          gameId: effectiveGameId,
          name: name.trim(),
          description: description.trim() || null,
          color,
          gridCols: cols,
          gridRows: rows,
          cardCopyIds: mode === "existing" ? selectedCopyIds : undefined,
        },
      });
    },
    onSuccess: (res) => {
      setName("");
      setDescription("");
      setSelectedCopyIds([]);
      setMode("blank");
      onCreated(res.id);
    },
  });

  function toggleCopy(copyId: number) {
    setSelectedCopyIds((prev) =>
      prev.includes(copyId)
        ? prev.filter((id) => id !== copyId)
        : [...prev, copyId],
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New Binder</DialogTitle>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            createMutation.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("blank")}
              className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                mode === "blank"
                  ? "border-[var(--color-accent)] bg-[var(--color-accent)]/10"
                  : "border-border bg-card hover:bg-accent/50"
              }`}
            >
              <div className="font-semibold text-foreground">Blank</div>
              <div className="text-xs text-muted-foreground">
                Start with an empty binder
              </div>
            </button>
            <button
              type="button"
              onClick={() => setMode("existing")}
              className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                mode === "existing"
                  ? "border-[var(--color-accent)] bg-[var(--color-accent)]/10"
                  : "border-border bg-card hover:bg-accent/50"
              }`}
            >
              <div className="font-semibold text-foreground">
                From existing cards
              </div>
              <div className="text-xs text-muted-foreground">
                Pick owned cards to include
              </div>
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="binder-game">Game</Label>
            {activeGameConfig ? (
              <Input
                id="binder-game"
                readOnly
                value={activeGameConfig.name}
                className="bg-muted/40"
              />
            ) : (
              <Select
                value={
                  selectedGameId != null ? String(selectedGameId) : undefined
                }
                onValueChange={(v) => {
                  if (!v) return;
                  setSelectedGameId(Number(v));
                  setSelectedCopyIds([]);
                }}
              >
                <SelectTrigger id="binder-game" className="w-full">
                  <SelectValue placeholder="Select game…">
                    {effectiveGameConfig?.name ?? "Select game…"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {CURATED_GAMES.map((g) => (
                      <SelectItem key={g.ctGameId} value={String(g.ctGameId)}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="binder-name">Name</Label>
            <Input
              id="binder-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Favorite Staples"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="binder-desc">Description (optional)</Label>
            <Input
              id="binder-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short note about this binder"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label>Color</Label>
              <div className="flex flex-wrap gap-1.5">
                {BINDER_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => setColor(hex)}
                    className={`size-6 rounded-full border-2 transition-transform ${
                      color === hex
                        ? "border-foreground scale-110"
                        : "border-transparent"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Grid size</Label>
              <Select
                value={grid}
                onValueChange={(v) => setGrid(v ?? "3x3")}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {BINDER_GRID_PRESETS.map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt.replace("x", "×")}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          {mode === "existing" && (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Select cards</Label>
                <span className="text-xs text-muted-foreground num">
                  {selectedCopyIds.length} selected
                </span>
              </div>
              <Input
                value={cardQuery}
                onChange={(e) => setCardQuery(e.target.value)}
                placeholder="Filter owned cards…"
                className="bg-background"
              />
              <div className="max-h-48 overflow-y-auto flex flex-col gap-1">
                {copiesQuery.isLoading && (
                  <div className="text-xs text-muted-foreground py-3 text-center">
                    Loading cards…
                  </div>
                )}
                {(copiesQuery.data ?? []).map((copy) => {
                  const checked = selectedCopyIds.includes(copy.copyId);
                  return (
                    <label
                      key={copy.copyId}
                      className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 text-xs cursor-pointer ${
                        checked ? "bg-[var(--color-accent)]/15" : "hover:bg-accent/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCopy(copy.copyId)}
                      />
                      <span className="flex-1 truncate font-medium text-foreground">
                        {copy.name}{" "}
                        <span className="text-muted-foreground font-normal">
                          · {copy.setNumber}
                        </span>
                      </span>
                      <span className="num font-semibold text-[var(--color-price)]">
                        {formatPriceCents(copy.priceCents)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {createMutation.isError && (
            <Alert variant="destructive">
              <IconAlertCircle />
              <AlertDescription>{createMutation.error.message}</AlertDescription>
            </Alert>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                !name.trim() ||
                effectiveGameId == null ||
                createMutation.isPending
              }
            >
              {createMutation.isPending
                ? "Creating…"
                : mode === "existing" && selectedCopyIds.length > 0
                  ? `Create binder · ${selectedCopyIds.length} cards`
                  : "Create binder"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditBinderDialog({
  binder,
  onClose,
  onSaved,
}: {
  binder: BinderSummary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(binder.name);
  const [description, setDescription] = useState(binder.description ?? "");
  const [color, setColor] = useState(binder.color);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateBinderMetaFn({
        data: {
          binderId: binder.id,
          name: name.trim(),
          description: description.trim() || null,
          color,
        },
      }),
    onSuccess: onSaved,
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit binder</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            saveMutation.mutate();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-binder-name">Name</Label>
            <Input
              id="edit-binder-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="edit-binder-desc">Description</Label>
            <Input
              id="edit-binder-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Color</Label>
            <div className="flex flex-wrap gap-1.5">
              {BINDER_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  className={`size-6 rounded-full border-2 ${
                    color === hex ? "border-foreground scale-110" : "border-transparent"
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
