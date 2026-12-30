import {
  IconAlertCircle,
  IconBooks,
  IconCards,
  IconPlus,
  IconRefresh,
  IconUpload,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button, buttonVariants } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";
import { refreshStalePricesFn } from "~/lib/api/cards";
import { getDashboardSummaryFn } from "~/lib/api/dashboard";
import { formatPriceCents } from "~/lib/card-constants";
import { VARIANT_LABELS } from "~/lib/games";
import type { DashboardGameStats } from "~/server/dashboard";

export const Route = createFileRoute("/")({
  component: DashboardPage,
});

const CHART_COLORS = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
] as const;

function formatShortDate(iso: string | null): string {
  if (!iso) return "Mai sincronizzato";
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px border border-border bg-border">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="bg-card p-4 flex flex-col gap-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-24" />
          </div>
        ))}
      </div>
      <Skeleton className="h-14 w-full" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-44" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}

function GameSummaryCard({ game }: { game: DashboardGameStats }) {
  const navigate = useNavigate();
  const isEmpty = game.totalCopies === 0;
  const isUnsynced = game.blueprintCount === 0;
  const isMuted = isEmpty || isUnsynced;

  return (
    <Card
      role="link"
      tabIndex={0}
      onClick={() =>
        navigate({
          to: "/binders",
          search: { game: game.slug } as never,
        })
      }
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          navigate({
            to: "/binders",
            search: { game: game.slug } as never,
          });
        }
      }}
      className={`cursor-pointer justify-between transition-[border-color,background-color] duration-[var(--dur-micro)] motion-reduce:transition-none hover:border-[var(--color-accent)]/70 hover:bg-accent/30 ${
        isMuted ? "opacity-80 bg-muted/40" : ""
      }`}
    >
      <CardHeader className="gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base font-bold">{game.name}</CardTitle>
          <span className="num text-xs text-muted-foreground">
            {game.sharePercent.toFixed(1)}%
          </span>
        </div>
        <div className="num text-xl font-bold text-[var(--color-price)]">
          {formatPriceCents(game.totalValueCents)}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground border-t border-border pt-2.5">
          <Link
            to="/cards"
            search={{ game: game.slug } as never}
            onClick={(e) => e.stopPropagation()}
            className="num font-medium text-foreground underline underline-offset-4 hover:text-[var(--color-accent)]"
          >
            {game.totalCopies} carte
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            to="/binders"
            search={{ game: game.slug } as never}
            onClick={(e) => e.stopPropagation()}
            className="num font-medium text-foreground underline underline-offset-4 hover:text-[var(--color-accent)]"
          >
            {game.binderCount} binder
          </Link>
          <span aria-hidden="true">·</span>
          <span className="num">{game.uniqueCards} uniche</span>
        </div>

        <div className="text-[11px] text-muted-foreground flex items-center justify-between gap-2">
          <span>
            {game.blueprintCount > 0
              ? `${game.blueprintCount.toLocaleString()} blueprint`
              : "Catalogo non sincronizzato"}
          </span>
          <span className="truncate">{formatShortDate(game.lastSyncedAt)}</span>
        </div>

        {isMuted && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Link
              to="/import"
              search={{ game: game.slug } as never}
              onClick={(e) => e.stopPropagation()}
              className={buttonVariants({ variant: "outline", size: "xs" })}
            >
              <IconUpload data-icon="inline-start" />
              Importa carte
            </Link>
            {isUnsynced && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  window.dispatchEvent(
                    new CustomEvent("hmc:open-catalog-sync", {
                      detail: { gameSlug: game.slug },
                    }),
                  );
                }}
              >
                <IconRefresh data-icon="inline-start" />
                Sincronizza catalogo
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DashboardPage() {
  const queryClient = useQueryClient();

  const dashboardQuery = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => getDashboardSummaryFn(),
  });

  const refreshMutation = useMutation({
    mutationFn: () => refreshStalePricesFn(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const data = dashboardQuery.data;
  const coveragePct =
    data && data.totalCopies > 0
      ? Math.round((data.pricedCopies / data.totalCopies) * 100)
      : 0;

  return (
    <main className="container py-8 flex flex-col gap-6">
      {/* Masthead & quick actions */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Hold My Cards
          </span>
          <h1>Overview</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/import"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <IconUpload data-icon="inline-start" />
            Import
          </Link>
          <Link
            to="/binders"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <IconPlus data-icon="inline-start" />
            New Binder
          </Link>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={refreshMutation.isPending}
            onClick={() => refreshMutation.mutate()}
          >
            <IconRefresh
              data-icon="inline-start"
              className={refreshMutation.isPending ? "animate-spin" : ""}
            />
            {refreshMutation.isPending ? "Refreshing…" : "Refresh prices"}
          </Button>
        </div>
      </header>

      {(dashboardQuery.isError || refreshMutation.isError) && (
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertDescription>
            {(dashboardQuery.error ?? refreshMutation.error)?.message}
          </AlertDescription>
        </Alert>
      )}

      {dashboardQuery.isLoading && <DashboardSkeleton />}

      {data && (
        <>
          {/* Global KPI strip */}
          <section
            aria-label="Collection KPIs"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px border border-border bg-border"
          >
            <div className="bg-card p-4 flex flex-col gap-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                Total value
              </span>
              <span className="num text-2xl font-bold text-[var(--color-price)]">
                {formatPriceCents(data.totalValueCents)}
              </span>
            </div>

            <div className="bg-card p-4 flex flex-col gap-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                Total copies
              </span>
              <span className="num text-2xl font-bold">
                {data.totalCopies.toLocaleString()}
              </span>
            </div>

            <div className="bg-card p-4 flex flex-col gap-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                Unique cards
              </span>
              <span className="num text-2xl font-bold">
                {data.uniqueCards.toLocaleString()}
              </span>
            </div>

            <div className="bg-card p-4 flex flex-col gap-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                Binders
              </span>
              <span className="num text-2xl font-bold">
                {data.totalBinders.toLocaleString()}
              </span>
            </div>

            <div className="bg-card p-4 flex flex-col gap-1 col-span-2 sm:col-span-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                Price coverage
              </span>
              <div className="flex items-baseline gap-2">
                <span className="num text-xl font-bold">
                  {data.pricedCopies}/{data.totalCopies}
                </span>
                <span className="num text-xs text-muted-foreground">
                  ({coveragePct}%)
                </span>
              </div>
              <span className="num text-[11px] text-muted-foreground">
                {data.unpricedCopies} unpriced · {data.staleCopies} stale
              </span>
            </div>
          </section>

          {/* Value distribution bar */}
          <section
            aria-label="Value distribution by game"
            className="border border-border bg-card p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-medium uppercase tracking-wider">
                Value Share by Game
              </span>
              <span className="num">
                {formatPriceCents(data.totalValueCents)}
              </span>
            </div>

            {data.totalValueCents > 0 ? (
              <div className="flex h-3 w-full overflow-hidden border border-border bg-muted">
                {data.games.map((g, idx) =>
                  g.totalValueCents > 0 ? (
                    <div
                      key={g.slug}
                      title={`${g.name}: ${g.sharePercent.toFixed(1)}%`}
                      style={{
                        width: `${(g.totalValueCents / data.totalValueCents) * 100}%`,
                        backgroundColor:
                          CHART_COLORS[idx % CHART_COLORS.length],
                      }}
                    />
                  ) : null,
                )}
              </div>
            ) : (
              <div className="h-3 w-full border border-border bg-muted" />
            )}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
              {data.games.map((g, idx) => (
                <div key={g.slug} className="flex items-center gap-1.5">
                  <span
                    className="size-2.5 shrink-0 border border-border/50"
                    style={{
                      backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                    }}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-foreground">{g.name}</span>
                  <span className="num text-muted-foreground">
                    {g.sharePercent.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* 4-game summary grid */}
          <section aria-label="Games summary" className="flex flex-col gap-3">
            <h2>Games</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {data.games.map((game) => (
                <GameSummaryCard key={game.slug} game={game} />
              ))}
            </div>
          </section>

          {/* Two-column detail section */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left: Top 5 Most Valuable Cards */}
            <Card className="py-0 gap-0">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border py-3.5 px-4">
                <CardTitle>Top 5 Most Valuable Cards</CardTitle>
                <Link
                  to="/cards"
                  search={{ sort: "price_desc" } as never}
                  className="text-xs font-medium text-[var(--color-accent)] no-underline hover:underline underline-offset-4"
                >
                  Vedi tutte →
                </Link>
              </CardHeader>

              <CardContent className="p-0">
                {data.topCards.length === 0 ? (
                  <Empty className="border-0 py-10">
                    <EmptyMedia variant="icon">
                      <IconCards />
                    </EmptyMedia>
                    <EmptyHeader>
                      <EmptyTitle>No priced cards yet</EmptyTitle>
                      <EmptyDescription>
                        {data.totalCopies === 0
                          ? "Import your first cards to see top holdings here."
                          : "Refresh prices to populate market valuations."}
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      {data.totalCopies === 0 ? (
                        <Link
                          to="/import"
                          className={buttonVariants({
                            variant: "outline",
                            size: "sm",
                          })}
                        >
                          <IconUpload data-icon="inline-start" />
                          Import cards
                        </Link>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={refreshMutation.isPending}
                          onClick={() => refreshMutation.mutate()}
                        >
                          <IconRefresh data-icon="inline-start" />
                          Refresh prices
                        </Button>
                      )}
                    </EmptyContent>
                  </Empty>
                ) : (
                  <ul className="divide-y divide-border list-none m-0 p-0">
                    {data.topCards.map((card) => (
                      <li key={card.copyId}>
                        <Link
                          to="/cards/$cardId"
                          params={{ cardId: String(card.cardId) }}
                          className="flex items-center justify-between gap-3 px-4 py-3 no-underline hover:bg-accent/40 transition-[background-color] duration-[var(--dur-micro)]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {card.thumbnailUrl ? (
                              <img
                                src={card.thumbnailUrl}
                                alt={card.name}
                                loading="lazy"
                                className="h-12 w-9 shrink-0 object-cover border border-border bg-muted"
                              />
                            ) : (
                              <div className="h-12 w-9 shrink-0 border border-border bg-muted flex items-center justify-center text-[10px] text-muted-foreground">
                                N/A
                              </div>
                            )}

                            <div className="flex flex-col gap-1 min-w-0">
                              <span className="font-heading font-semibold text-sm text-foreground truncate">
                                {card.name}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary">
                                  {card.gameName}
                                </Badge>
                                <span className="text-xs text-muted-foreground truncate">
                                  {card.rarity}
                                </span>
                                {card.variant !== "standard" && (
                                  <Badge variant="outline">
                                    {VARIANT_LABELS[card.variant]}
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="num text-sm font-bold text-[var(--color-price)]">
                              {formatPriceCents(card.unitPriceCents)}
                            </span>
                            {card.quantity > 1 && (
                              <Badge variant="secondary" className="num">
                                ×{card.quantity}
                              </Badge>
                            )}
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Right: Recent Binders (top 4) */}
            <Card className="py-0 gap-0">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border py-3.5 px-4">
                <CardTitle>Recent Binders</CardTitle>
                <Link
                  to="/binders"
                  className="text-xs font-medium text-[var(--color-accent)] no-underline hover:underline underline-offset-4"
                >
                  All binders →
                </Link>
              </CardHeader>

              <CardContent className="p-0">
                {data.recentBinders.length === 0 ? (
                  <Empty className="border-0 py-10">
                    <EmptyMedia variant="icon">
                      <IconBooks />
                    </EmptyMedia>
                    <EmptyHeader>
                      <EmptyTitle>No binders yet</EmptyTitle>
                      <EmptyDescription>
                        Create your first binder to organize your collection.
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Link
                        to="/binders"
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        <IconPlus data-icon="inline-start" />
                        New Binder
                      </Link>
                    </EmptyContent>
                  </Empty>
                ) : (
                  <ul className="divide-y divide-border list-none m-0 p-0">
                    {data.recentBinders.map((binder) => (
                      <li key={binder.id}>
                        <Link
                          to="/binders/$binderId"
                          params={{ binderId: binder.id }}
                          className="flex items-center justify-between gap-3 px-4 py-3 no-underline hover:bg-accent/40 transition-[background-color] duration-[var(--dur-micro)]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="h-9 w-1.5 shrink-0"
                              style={{ backgroundColor: binder.color }}
                              aria-hidden="true"
                            />
                            <div className="flex flex-col gap-1 min-w-0">
                              <span className="font-heading font-semibold text-sm text-foreground truncate">
                                {binder.name}
                              </span>
                              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <Badge variant="secondary">
                                  {binder.gameName}
                                </Badge>
                                <span className="num">
                                  {binder.cardCount} cards
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="num text-sm font-bold text-[var(--color-price)]">
                              {formatPriceCents(binder.totalValueCents)}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {formatShortDate(binder.updatedAt)}
                            </span>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </section>
        </>
      )}
    </main>
  );
}
