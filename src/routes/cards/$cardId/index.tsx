import {
  IconAlertCircle,
  IconArrowLeft,
  IconRefresh,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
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
  refreshCardPricesFn,
  updateCardCopyFn,
  updateCardCopyImagesFn,
} from "~/lib/api/cards";
import { formatPriceCents, isPriceStale } from "~/lib/card-constants";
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
        name?: string;
        setNumber?: string;
        rarity?: string;
        quantity?: number;
        condition?: string;
        language?: string;
        blueprintId?: number | null;
        cachedPriceCents?: number | null;
      };
    }) => updateCardCopyFn({ data: { copyId, ...patch } }),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: ["cards"] });
      if (updated.cardId !== numericCardId) {
        const current = await queryClient.fetchQuery({
          queryKey: ["card-detail", cardId],
          queryFn: () => getCardById({ data: { cardId: numericCardId } }),
        });
        if (!current) {
          navigate({
            to: "/cards/$cardId",
            params: { cardId: String(updated.cardId) },
          });
          return;
        }
      }
      queryClient.invalidateQueries({ queryKey: ["card-detail", cardId] });
    },
  });

  const updateImagesMutation = useMutation({
    mutationFn: ({
      copyId,
      front,
      back,
    }: {
      copyId: number;
      front: File | null;
      back: File | null;
    }) => {
      const formData = new FormData();
      formData.set("copyId", String(copyId));
      if (front) formData.set("front", front);
      if (back) formData.set("back", back);
      return updateCardCopyImagesFn({ data: formData });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card-detail", cardId] });
      queryClient.invalidateQueries({ queryKey: ["cards"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (copyId: number) => deleteCardCopyFn({ data: { copyId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["cards"] });
      const refreshed = await queryClient.query({
        queryKey: ["card-detail", cardId],
        queryFn: () => getCardById({ data: { cardId: numericCardId } }),
        staleTime: 0,
      });
      if (!refreshed || refreshed.copies.length === 0) {
        queryClient.removeQueries({ queryKey: ["card-detail", cardId] });
        navigate({ to: "/cards" });
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: ["card-detail", cardId],
      });
    },
  });

  const refreshPricesMutation = useMutation({
    mutationFn: (force: boolean) =>
      refreshCardPricesFn({ data: { cardId: numericCardId, force } }),
    onSuccess: (res) => {
      if (res.refreshedCopies > 0) {
        queryClient.invalidateQueries({ queryKey: ["card-detail", cardId] });
        queryClient.invalidateQueries({ queryKey: ["cards"] });
      }
    },
  });

  const autoRefreshedCardRef = useRef<string | null>(null);

  useEffect(() => {
    const detail = detailQuery.data;
    if (!detail || autoRefreshedCardRef.current === cardId) return;
    const hasStale = detail.copies.some(
      (c) => c.blueprintId != null && isPriceStale(c.priceUpdatedAt),
    );
    autoRefreshedCardRef.current = cardId;
    if (hasStale) {
      refreshPricesMutation.mutate(false);
    }
  }, [cardId, detailQuery.data]);

  const card = detailQuery.data;
  const mutationError =
    updateMutation.error ??
    updateImagesMutation.error ??
    deleteMutation.error ??
    refreshPricesMutation.error;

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
              <div className="flex items-end gap-3">
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">
                    Estimated Value
                  </div>
                  <div className="text-xl font-semibold num">
                    {formatPriceCents(card.estimatedValueCents)}
                  </div>
                </div>
                {card.copies.some((c) => c.blueprintId != null) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={refreshPricesMutation.isPending}
                    onClick={() => refreshPricesMutation.mutate(true)}
                  >
                    <IconRefresh
                      data-icon="inline-start"
                      className={
                        refreshPricesMutation.isPending ? "animate-spin" : ""
                      }
                    />
                    {refreshPricesMutation.isPending
                      ? "Refreshing..."
                      : "Refresh now"}
                  </Button>
                )}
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
                cardName={card.name}
                copy={copy}
                isSaving={
                  updateMutation.isPending ||
                  updateImagesMutation.isPending ||
                  deleteMutation.isPending
                }
                onUpdate={(patch) =>
                  updateMutation.mutate({ copyId: copy.id, patch })
                }
                onUpdateImages={async (front, back) => {
                  await updateImagesMutation.mutateAsync({
                    copyId: copy.id,
                    front,
                    back,
                  });
                }}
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
