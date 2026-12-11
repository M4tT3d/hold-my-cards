import {
  IconAlertCircle,
  IconArrowRight,
  IconBooks,
  IconPlus,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { clsx } from "cn";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button, buttonVariants } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { getAllCards } from "~/lib/api/cards";
import { formatPriceCents } from "~/lib/card-constants";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["cards", "", "", "", "", "name"],
    queryFn: () => getAllCards({ data: { sort: "name" } }),
  });

  return (
    <main className="container py-8 flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1>Personal Binder &amp; Price Ledger</h1>
            <p className="lead text-muted-foreground">
              Catalog your physical Yu-Gi-Oh! cards, track printings, and follow
              CardTrader market estimates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/cards"
              className={clsx(
                "dark:text-black! text-white!",
                buttonVariants({ variant: "default" }),
              )}
            >
              <IconBooks data-icon="inline-start" />
              Open Collection
            </Link>
            <Link
              to="/import"
              className={buttonVariants({ variant: "outline" })}
            >
              <IconPlus data-icon="inline-start" />
              Add Cards
            </Link>
          </div>
        </div>
        <hr className="rule--double mt-2" />
      </section>

      <section aria-label="Collection summary">
        {isLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-3 border border-border bg-card">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}

        {isError && (
          <Alert variant="destructive">
            <IconAlertCircle />
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}

        {data && (
          <div className="grid grid-cols-1 sm:grid-cols-3 border border-border bg-card divide-y sm:divide-y-0 sm:divide-x divide-border">
            <div className="p-5 flex flex-col gap-1">
              <span className="text-sm text-muted-foreground">
                Unique Cards
              </span>
              <span className="num text-3xl font-semibold text-foreground">
                {data.totalCards.toLocaleString()}
              </span>
            </div>
            <div className="p-5 flex flex-col gap-1">
              <span className="text-sm text-muted-foreground">
                Total Copies
              </span>
              <span className="num text-3xl font-semibold text-foreground">
                {data.totalCopies.toLocaleString()}
              </span>
            </div>
            <div className="p-5 flex flex-col gap-1">
              <span className="text-sm text-muted-foreground">
                Estimated Value
              </span>
              <span className="num text-3xl font-semibold text-foreground">
                {formatPriceCents(data.totalValueCents)}
              </span>
            </div>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 border-t border-b border-border divide-y md:divide-y-0 md:divide-x divide-border">
        <div className="py-6 md:pr-8 flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h2>Browse the Binder</h2>
            <p className="text-sm text-muted-foreground">
              Filter owned cards by rarity, language, or condition, inspect
              individual CardCopy entries, and update quantities or linked
              CardTrader blueprints.
            </p>
          </div>
          <div>
            <Link
              to="/cards"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-(--color-accent) underline underline-offset-4 hover:decoration-2"
            >
              <span>Go to Collection</span>
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="py-6 md:pl-8 flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h2>Add &amp; Import Cards</h2>
            <p className="text-sm text-muted-foreground">
              Match printings directly against the synced CardTrader catalog or
              record freeform entries with front and back scans.
            </p>
          </div>
          <div>
            <Link
              to="/import"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-(--color-accent) underline underline-offset-4 hover:decoration-2"
            >
              <span>Go to Import</span>
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
