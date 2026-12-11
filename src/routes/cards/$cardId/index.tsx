import { IconAlertCircle, IconArrowLeft } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { BlueprintSearchBox } from "~/components/BlueprintSearchBox";
import { CardCopyRow } from "~/components/CardCopyRow";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Skeleton } from "~/components/ui/skeleton";
import {
  deleteCardCopyFn,
  getCardById,
  updateCardCopyFn,
} from "~/lib/api/cards";
import { formatPriceCents } from "~/lib/card-constants";
import type { CardCopyDetail } from "~/server/collection";

export const Route = createFileRoute("/cards/$cardId/")({
  component: CardDetailPage,
});

function CardDetailPage() {
  const { cardId } = Route.useParams();
  const numericCardId = Number(cardId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [zoomedImage, setZoomedImage] = useState<{
    url: string;
    label: string;
  } | null>(null);
  const [relinkCopy, setRelinkCopy] = useState<CardCopyDetail | null>(null);

  const detailQuery = useQuery({
    queryKey: ["card-detail", cardId],
    queryFn: async () => {
      const detail = await getCardById({ data: { cardId: numericCardId } });
      if (!detail) throw new Error("Card not found");
      return detail;
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      copyId,
      patch,
    }: {
      copyId: number;
      patch: {
        quantity?: number;
        condition?: string;
        language?: string;
        blueprintId?: number | null;
      };
    }) => updateCardCopyFn({ data: { copyId, ...patch } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card-detail", cardId] });
      queryClient.invalidateQueries({ queryKey: ["cards"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (copyId: number) => deleteCardCopyFn({ data: { copyId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["cards"] });
      const refreshed = await queryClient.fetchQuery({
        queryKey: ["card-detail", cardId],
        queryFn: () => getCardById({ data: { cardId: numericCardId } }),
      });
      if (!refreshed || refreshed.copies.length === 0) {
        navigate({ to: "/cards" });
      }
    },
  });

  const card = detailQuery.data;
  const mutationError = updateMutation.error ?? deleteMutation.error;

  return (
    <main className="container max-w-5xl py-8 flex flex-col gap-6">
      <div>
        <Button variant="ghost" size="sm" render={<Link to="/cards" />}>
          <IconArrowLeft data-icon="inline-start" />
          Back to Collection
        </Button>
      </div>

      {detailQuery.isLoading && (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-12 w-64" />
          <Skeleton className="h-36 w-full" />
        </div>
      )}

      {detailQuery.isError && (
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertDescription>{detailQuery.error.message}</AlertDescription>
        </Alert>
      )}

      {card && (
        <>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h1>{card.name}</h1>
                <p className="text-sm text-muted-foreground">
                  <span className="num">{card.copies.length}</span>{" "}
                  {card.copies.length === 1 ? "CardCopy" : "CardCopy entries"} ·{" "}
                  <span className="num">{card.totalQuantity}</span> total
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs text-muted-foreground">
                  Estimated Value
                </div>
                <div className="text-xl font-semibold num">
                  {formatPriceCents(card.estimatedValueCents)}
                </div>
              </div>
            </div>
            <hr className="rule--double" />
          </div>

          {mutationError && (
            <Alert variant="destructive">
              <IconAlertCircle />
              <AlertDescription>{mutationError.message}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col gap-4">
            {card.copies.map((copy) => (
              <CardCopyRow
                key={copy.id}
                copy={copy}
                isSaving={updateMutation.isPending || deleteMutation.isPending}
                onUpdate={(patch) =>
                  updateMutation.mutate({ copyId: copy.id, patch })
                }
                onDelete={() => deleteMutation.mutate(copy.id)}
                onZoom={(url, label) => setZoomedImage({ url, label })}
                onOpenRelink={() => setRelinkCopy(copy)}
              />
            ))}
          </div>
        </>
      )}

      <Dialog
        open={Boolean(zoomedImage)}
        onOpenChange={(open) => {
          if (!open) setZoomedImage(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{zoomedImage?.label ?? "Card Scan"}</DialogTitle>
          </DialogHeader>
          {zoomedImage && (
            <div className="flex justify-center">
              <img
                src={zoomedImage.url}
                alt={zoomedImage.label}
                className="max-h-[75vh] object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(relinkCopy)}
        onOpenChange={(open) => {
          if (!open) setRelinkCopy(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Link CardTrader Blueprint</DialogTitle>
          </DialogHeader>
          {relinkCopy && (
            <div className="flex flex-col gap-4">
              <BlueprintSearchBox
                initialQuery={relinkCopy.setNumber}
                queryKeyPrefix="blueprints-relink"
                onSelect={(bp) =>
                  updateMutation.mutate(
                    { copyId: relinkCopy.id, patch: { blueprintId: bp.id } },
                    { onSuccess: () => setRelinkCopy(null) },
                  )
                }
              />

              {relinkCopy.blueprintId && (
                <div className="flex justify-start">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updateMutation.mutate(
                        { copyId: relinkCopy.id, patch: { blueprintId: null } },
                        { onSuccess: () => setRelinkCopy(null) },
                      )
                    }
                  >
                    Unlink Blueprint
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
