import {
  IconAlertCircle,
  IconLayoutGrid,
  IconList,
  IconPlus,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ManualCardForm } from "~/components/ManualCardForm";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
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
import { getAllCards } from "~/lib/api/cards";
import { formatPriceCents } from "~/lib/card-constants";

const ALL_VALUE = "__all__";

export const Route = createFileRoute("/cards/")({
  component: CardsPage,
});

function CardsPage() {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [rarity, setRarity] = useState("");
  const [language, setLanguage] = useState("");
  const [condition, setCondition] = useState("");
  const [sort, setSort] = useState<"name" | "quantity" | "value">("name");
  const [viewMode, setViewMode] = useState<"grid" | "ledger">("grid");
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const cardsQuery = useQuery({
    queryKey: ["cards", debouncedSearch, rarity, language, condition, sort],
    queryFn: () =>
      getAllCards({
        data: {
          q: debouncedSearch || undefined,
          rarity: rarity || undefined,
          language: language || undefined,
          condition: condition || undefined,
          sort,
        },
      }),
  });

  const data = cardsQuery.data;
  const hasActiveFilters = Boolean(
    debouncedSearch || rarity || language || condition,
  );

  function resetFilters() {
    setSearchInput("");
    setDebouncedSearch("");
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
                  <strong className="num font-semibold text-foreground">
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
              className="inline-flex border border-input bg-card"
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

            <Button onClick={() => setAddOpen(true)}>
              <IconPlus data-icon="inline-start" />
              Add Card
            </Button>
          </div>
        </div>
        <hr className="rule--double" />
      </div>

      <section
        aria-label="Filter collection"
        className="border border-border bg-card p-3 flex flex-col gap-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <IconSearch className="size-4 text-muted-foreground pointer-events-none absolute left-2.5 top-2.5" />
            <Input
              type="text"
              aria-label="Search cards by name or set number"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name or set number..."
              className="pl-8 bg-background"
            />
          </div>

          <Select
            value={rarity || ALL_VALUE}
            onValueChange={(val) =>
              setRarity(!val || val === ALL_VALUE ? "" : val)
            }
          >
            <SelectTrigger className="w-full bg-background">
              <SelectValue placeholder="All Rarities" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={ALL_VALUE}>All Rarities</SelectItem>
                {data?.facets.rarities.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={language || ALL_VALUE}
            onValueChange={(val) =>
              setLanguage(!val || val === ALL_VALUE ? "" : val)
            }
          >
            <SelectTrigger className="w-full bg-background">
              <SelectValue placeholder="All Languages" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={ALL_VALUE}>All Languages</SelectItem>
                {data?.facets.languages.map((lang) => (
                  <SelectItem key={lang} value={lang}>
                    {lang.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={condition || ALL_VALUE}
            onValueChange={(val) =>
              setCondition(!val || val === ALL_VALUE ? "" : val)
            }
          >
            <SelectTrigger className="w-full bg-background">
              <SelectValue placeholder="All Conditions" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={ALL_VALUE}>All Conditions</SelectItem>
                {data?.facets.conditions.map((cond) => (
                  <SelectItem key={cond} value={cond}>
                    {cond}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={sort}
            onValueChange={(val) =>
              setSort((val as "name" | "quantity" | "value") ?? "name")
            }
          >
            <SelectTrigger aria-label="Sort cards" className="w-full bg-background">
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
            <Skeleton key={i} className="aspect-[3/4]" />
          ))}
        </div>
      )}

      {cardsQuery.isError && (
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertDescription>{cardsQuery.error.message}</AlertDescription>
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
            <Button onClick={() => setAddOpen(true)}>
              <IconPlus data-icon="inline-start" />
              Add Card
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {data && data.cards.length > 0 && viewMode === "grid" && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {data.cards.map((card, index) => (
            <Link
              key={card.id}
              to="/cards/$cardId"
              params={{ cardId: String(card.id) }}
              className="group block no-underline"
            >
              <Card className="h-full overflow-hidden py-0 gap-0 transition-[border-color,background-color] duration-[var(--dur-micro)] motion-reduce:transition-none group-hover:border-[var(--color-rule-2)] group-hover:bg-accent/60">
                <div className="aspect-[3/4] bg-muted border-b border-border flex items-center justify-center overflow-hidden">
                  {card.thumbnailUrl ? (
                    <img
                      src={card.thumbnailUrl}
                      alt={card.name}
                      loading={index < 5 ? "eager" : "lazy"}
                      fetchPriority={index === 0 ? "high" : undefined}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground px-2 text-center">
                      No scan
                    </span>
                  )}
                </div>
                <CardContent className="p-3 flex flex-1 flex-col justify-between gap-2.5">
                  <div className="font-heading font-bold text-sm leading-snug line-clamp-2 text-foreground">
                    {card.name}
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1">
                      {card.rarities.slice(0, 3).map((r) => (
                        <Badge
                          key={r}
                          variant="secondary"
                          className="text-[11px]"
                        >
                          {r}
                        </Badge>
                      ))}
                      {card.rarities.length > 3 && (
                        <Badge variant="outline" className="text-[11px]">
                          +{card.rarities.length - 3}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                      <span className="num">Qty {card.totalQuantity}</span>
                      <span className="num font-semibold text-foreground">
                        {formatPriceCents(card.estimatedValueCents)}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {data && data.cards.length > 0 && viewMode === "ledger" && (
        <div className="border border-border bg-card overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/60 text-left text-muted-foreground">
                <th className="py-2.5 px-3 font-medium">Card</th>
                <th className="py-2.5 px-3 font-medium">Rarities</th>
                <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                <th className="py-2.5 px-3 font-medium text-right">
                  Est. Value
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.cards.map((card) => (
                <tr
                  key={card.id}
                  className="hover:bg-accent/50 transition-[background-color] duration-[var(--dur-micro)] motion-reduce:transition-none"
                >
                  <td className="py-2.5 px-3">
                    <Link
                      to="/cards/$cardId"
                      params={{ cardId: String(card.id) }}
                      className="flex items-center gap-3 font-heading font-bold text-foreground hover:text-[var(--color-accent)]"
                    >
                      {card.thumbnailUrl ? (
                        <img
                          src={card.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          className="h-10 w-7 object-cover border border-border shrink-0"
                        />
                      ) : (
                        <span className="h-10 w-7 bg-muted border border-border shrink-0" />
                      )}
                      <span>{card.name}</span>
                    </Link>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap gap-1">
                      {card.rarities.slice(0, 3).map((r) => (
                        <Badge key={r} variant="secondary" className="text-[11px]">
                          {r}
                        </Badge>
                      ))}
                      {card.rarities.length > 3 && (
                        <Badge variant="outline" className="text-[11px]">
                          +{card.rarities.length - 3}
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right num">
                    {card.totalQuantity}
                  </td>
                  <td className="py-2.5 px-3 text-right num font-semibold">
                    {formatPriceCents(card.estimatedValueCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Card</DialogTitle>
          </DialogHeader>
          <ManualCardForm onSuccess={() => setAddOpen(false)} />
        </DialogContent>
      </Dialog>
    </main>
  );
}
