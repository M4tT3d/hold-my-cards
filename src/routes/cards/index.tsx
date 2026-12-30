import {
  IconAlertCircle,
  IconLayoutGrid,
  IconList,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CardsGrid, CardsLedger } from "~/components/CollectionViews";
import { ManualCardForm } from "~/components/ManualCardForm";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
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
  EmptyTitle,
} from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Skeleton } from "~/components/ui/skeleton";
import { useActiveGame } from "~/hooks/use-active-game";
import { useDebouncedValue } from "~/hooks/use-debounced-value";
import { getAllCards, refreshStalePricesFn } from "~/lib/api/cards";
import { formatPriceCents } from "~/lib/card-constants";
import { isGameSlug, type GameSlug } from "~/lib/games";

const ALL_VALUE = "All";
type CardsSort = "name" | "quantity" | "value" | "price_desc";

export const Route = createFileRoute("/cards/")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { q?: string; focus?: string; game?: GameSlug; sort?: CardsSort } => ({
    ...(typeof search.q === "string" ? { q: search.q } : {}),
    ...(typeof search.focus === "string" ? { focus: search.focus } : {}),
    ...(isGameSlug(search.game) ? { game: search.game } : {}),
    ...(search.sort === "name" ||
    search.sort === "quantity" ||
    search.sort === "value" ||
    search.sort === "price_desc"
      ? { sort: search.sort }
      : {}),
  }),
  component: CardsPage,
});

function FacetSelect({
  value,
  onChange,
  allLabel,
  options,
  formatOption,
}: {
  value: string;
  onChange: (next: string) => void;
  allLabel: string;
  options: string[];
  formatOption?: (val: string) => string;
}) {
  return (
    <Select
      value={value || ALL_VALUE}
      onValueChange={(val) => onChange(!val || val === ALL_VALUE ? "" : val)}
    >
      <SelectTrigger className="w-full bg-background">
        <SelectValue placeholder={allLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value={ALL_VALUE}>{allLabel}</SelectItem>
          {options.map((opt) => (
            <SelectItem key={opt} value={opt}>
              {formatOption ? formatOption(opt) : opt}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function CardsPage() {
  const queryClient = useQueryClient();
  const { q: routeQuery, focus, sort: routeSort } = Route.useSearch();
  const { activeGame, activeGameConfig } = useActiveGame();
  const activeGameId = activeGameConfig?.ctGameId;
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchInput, setSearchInput] = useState(routeQuery ?? "");
  const debouncedSearch = useDebouncedValue(searchInput, 200).trim();
  const [rarity, setRarity] = useState("");
  const [language, setLanguage] = useState("");
  const [condition, setCondition] = useState("");
  const [sort, setSort] = useState<CardsSort>(routeSort ?? "name");
  const [viewMode, setViewMode] = useState<"grid" | "ledger">("grid");
  const [addOpen, setAddOpen] = useState(false);
  const prevGameIdRef = useRef<number | undefined>(activeGameId);

  useEffect(() => {
    if (routeQuery !== undefined) {
      setSearchInput(routeQuery);
    }
  }, [routeQuery]);

  useEffect(() => {
    if (routeSort !== undefined) {
      setSort(routeSort);
    }
  }, [routeSort]);

  useEffect(() => {
    if (prevGameIdRef.current !== activeGameId) {
      prevGameIdRef.current = activeGameId;
      setRarity("");
      setLanguage("");
      setCondition("");
    }
  }, [activeGameId]);

  useEffect(() => {
    if (focus === "search") {
      searchRef.current?.focus();
    }
  }, [focus]);

  const cardsQuery = useQuery({
    queryKey: [
      "cards",
      activeGameId ?? "all",
      debouncedSearch,
      rarity,
      language,
      condition,
      sort,
    ],
    queryFn: () =>
      getAllCards({
        data: {
          q: debouncedSearch || undefined,
          gameId: activeGameId,
          rarity: rarity || undefined,
          language: language || undefined,
          condition: condition || undefined,
          sort,
        },
      }),
  });

  const refreshMutation = useMutation({
    mutationFn: () =>
      refreshStalePricesFn({
        data: activeGameId != null ? { gameId: activeGameId } : undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cards"] });
    },
  });

  const data = cardsQuery.data;
  const hasActiveFilters = Boolean(
    debouncedSearch || rarity || language || condition,
  );

  function resetFilters() {
    setSearchInput("");
    setRarity("");
    setLanguage("");
    setCondition("");
  }

  return (
    <main className="container py-8 flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1>Collection</h1>
            {data && (
              <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                <span>
                  <strong className="num font-semibold text-foreground">
                    {data.totalCards}
                  </strong>{" "}
                  cards
                </span>
                <span className="h-3.5 w-px bg-border" aria-hidden="true" />
                <span>
                  <strong className="num font-semibold text-foreground">
                    {data.totalCopies}
                  </strong>{" "}
                  copies
                </span>
                <span className="h-3.5 w-px bg-border" aria-hidden="true" />
                <span>
                  Est. total{" "}
                  <strong className="num font-semibold text-price">
                    {formatPriceCents(data.totalValueCents)}
                  </strong>
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="View mode"
              className="inline-flex overflow-hidden rounded-md border border-input bg-card"
            >
              <Button
                type="button"
                variant={viewMode === "grid" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("grid")}
                aria-pressed={viewMode === "grid"}
                aria-label="Binder grid view"
              >
                <IconLayoutGrid data-icon="inline-start" />
                Binder
              </Button>
              <Button
                type="button"
                variant={viewMode === "ledger" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("ledger")}
                aria-pressed={viewMode === "ledger"}
                aria-label="Tabular ledger view"
              >
                <IconList data-icon="inline-start" />
                Ledger
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshMutation.isPending}
              onClick={() => refreshMutation.mutate()}
            >
              <IconRefresh
                data-icon="inline-start"
                className={refreshMutation.isPending ? "animate-spin" : ""}
              />
              {refreshMutation.isPending
                ? "Refreshing prices..."
                : "Refresh stale prices"}
            </Button>

            <Button onClick={() => setAddOpen(true)}>
              <IconPlus data-icon="inline-start" />
              Add Card
            </Button>
          </div>
        </div>
      </div>

      <section
        aria-label="Filter collection"
        className="rounded-lg border border-border bg-card p-3 flex flex-col gap-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <IconSearch className="size-4 text-muted-foreground pointer-events-none absolute left-2.5 top-2.5" />
            <Input
              ref={searchRef}
              type="text"
              aria-label="Search cards by name or set number"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name or set number..."
              className="pl-8 bg-background"
            />
          </div>

          <FacetSelect
            value={rarity}
            onChange={setRarity}
            allLabel="All Rarities"
            options={data?.facets.rarities ?? []}
          />

          <FacetSelect
            value={language}
            onChange={setLanguage}
            allLabel="All Languages"
            options={data?.facets.languages ?? []}
            formatOption={(lang) => lang.toUpperCase()}
          />

          <FacetSelect
            value={condition}
            onChange={setCondition}
            allLabel="All Conditions"
            options={data?.facets.conditions ?? []}
          />

          <Select
            value={sort === "price_desc" ? "value" : sort}
            onValueChange={(val) => setSort((val as CardsSort) ?? "name")}
          >
            <SelectTrigger
              aria-label="Sort cards"
              className="w-full bg-background"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="name">Sort: Name</SelectItem>
                <SelectItem value="quantity">Sort: Qty</SelectItem>
                <SelectItem value="value">Sort: Value</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
            <span>Filtered results</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={resetFilters}
            >
              <IconX data-icon="inline-start" />
              Clear filters
            </Button>
          </div>
        )}
      </section>

      {cardsQuery.isLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <Skeleton key={i} className="aspect-3/4" />
          ))}
        </div>
      )}

      {(cardsQuery.isError || refreshMutation.isError) && (
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertDescription>
            {(cardsQuery.error ?? refreshMutation.error)?.message}
          </AlertDescription>
        </Alert>
      )}

      {data && data.cards.length === 0 && (
        <Empty className="border border-border bg-card">
          <EmptyHeader>
            <EmptyTitle>No cards found</EmptyTitle>
            <EmptyDescription>
              {hasActiveFilters
                ? "No cards match your current filters."
                : "Your binder is empty. Add your first card to begin tracking."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex flex-wrap gap-2">
            {hasActiveFilters && (
              <Button variant="outline" onClick={resetFilters}>
                Clear filters
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshMutation.isPending}
              onClick={() => refreshMutation.mutate()}
            >
              <IconRefresh
                data-icon="inline-start"
                className={refreshMutation.isPending ? "animate-spin" : ""}
              />
              {refreshMutation.isPending
                ? "Refreshing prices..."
                : "Refresh stale prices"}
            </Button>

            <Button onClick={() => setAddOpen(true)}>
              <IconPlus data-icon="inline-start" />
              Add Card
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {data && data.cards.length > 0 && viewMode === "grid" && (
        <CardsGrid cards={data.cards} showGameBadge={activeGame === "all"} />
      )}

      {data && data.cards.length > 0 && viewMode === "ledger" && (
        <CardsLedger
          cards={data.cards}
          showGameBadge={activeGame === "all"}
        />
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Card</DialogTitle>
          </DialogHeader>
          <ManualCardForm
            defaultGameId={activeGameId}
            onSuccess={() => setAddOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </main>
  );
}
