import { Link } from "@tanstack/react-router";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo } from "react";
import { RarityBadges } from "~/components/RarityBadges";
import { Badge } from "~/components/ui/badge";
import { Card, CardContent } from "~/components/ui/card";
import { DataTable, type DataTableFeatures } from "~/components/ui/data-table";
import { formatPriceCents } from "~/lib/card-constants";
import type { CardSummary } from "~/server/collection";

const cardColumnHelper = createColumnHelper<DataTableFeatures, CardSummary>();

export function CardsGrid({
  cards,
  showGameBadge = false,
}: {
  cards: CardSummary[];
  showGameBadge?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
      {cards.map((card, index) => (
        <Link
          key={card.id}
          to="/cards/$cardId"
          params={{ cardId: String(card.id) }}
          className="group block no-underline"
        >
          <Card className="h-full overflow-hidden rounded-lg py-0 gap-0 transition-[border-color,background-color] duration-[var(--dur-micro)] motion-reduce:transition-none group-hover:border-[var(--color-accent)]/60 group-hover:bg-accent/50">
            <div className="relative aspect-3/4 bg-muted border-b border-border flex items-center justify-center overflow-hidden">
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
              <span className="num absolute bottom-2 left-2 rounded-full bg-zinc-950/85 px-2 py-0.5 text-xs font-semibold text-emerald-400 backdrop-blur-xs shadow-sm">
                {formatPriceCents(card.estimatedValueCents)}
              </span>
            </div>
            <CardContent className="p-3 flex flex-1 flex-col justify-between gap-2">
              <div className="flex flex-col gap-1">
                {showGameBadge && (
                  <Badge
                    variant="secondary"
                    className="text-[10px] px-1.5 py-0 w-fit"
                  >
                    {card.gameName}
                  </Badge>
                )}
                <div className="font-heading font-semibold text-sm leading-snug line-clamp-2 text-foreground">
                  {card.name}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <RarityBadges rarities={card.rarities} />
                <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                  <span className="num">Qty {card.totalQuantity}</span>
                  <span className="num font-semibold text-[var(--color-price)]">
                    {formatPriceCents(card.estimatedValueCents)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  );
}

export function CardsLedger({
  cards,
  showGameBadge = false,
}: {
  cards: CardSummary[];
  showGameBadge?: boolean;
}) {
  const columns = useMemo(
    () =>
      cardColumnHelper.columns([
        cardColumnHelper.accessor("name", {
          header: "Card",
          cell: ({ row }) => {
            const card = row.original;
            return (
              <Link
                to="/cards/$cardId"
                params={{ cardId: String(card.id) }}
                className="flex items-center gap-3 font-heading font-semibold text-foreground no-underline hover:text-[var(--color-accent)]"
              >
                {card.thumbnailUrl ? (
                  <img
                    src={card.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    className="h-10 w-7 rounded-sm object-cover border border-border shrink-0"
                  />
                ) : (
                  <span className="h-10 w-7 rounded-sm bg-muted border border-border shrink-0" />
                )}
                <span>{card.name}</span>
              </Link>
            );
          },
        }),
        ...(showGameBadge
          ? [
              cardColumnHelper.accessor("gameName", {
                header: "Game",
                cell: ({ row }) => (
                  <Badge variant="secondary" className="text-[11px]">
                    {row.original.gameName}
                  </Badge>
                ),
              }),
            ]
          : []),
        cardColumnHelper.display({
          id: "rarities",
          header: "Rarities",
          enableSorting: false,
          cell: ({ row }) => <RarityBadges rarities={row.original.rarities} />,
        }),
        cardColumnHelper.accessor("totalQuantity", {
          header: "Qty",
          meta: { align: "right" },
          cell: ({ row }) => (
            <span className="num">{row.original.totalQuantity}</span>
          ),
        }),
        cardColumnHelper.accessor("estimatedValueCents", {
          header: "Est. Value",
          meta: { align: "right" },
          cell: ({ row }) => (
            <span className="num font-semibold text-[var(--color-price)]">
              {formatPriceCents(row.original.estimatedValueCents)}
            </span>
          ),
        }),
      ]),
    [showGameBadge],
  );

  return (
    <DataTable
      columns={columns}
      data={cards}
      emptyMessage="No cards found."
    />
  );
}
