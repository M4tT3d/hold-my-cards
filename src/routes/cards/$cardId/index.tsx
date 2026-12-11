import {
  IconAlertCircle,
  IconArrowLeft,
  IconLink,
  IconTrash,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BlueprintSearchBox } from "~/components/BlueprintSearchBox";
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
import { Field, FieldLabel } from "~/components/ui/field";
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
import {
  deleteCardCopyFn,
  getCardById,
  updateCardCopyFn,
} from "~/lib/api/cards";
import {
  CARD_CONDITIONS,
  formatPriceCents,
  SUPPORTED_LANGUAGES,
} from "~/lib/card-constants";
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
          <Skeleton className="h-36 w-full rounded-xl" />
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
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <h1>{card.name}</h1>
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <span>
                  <strong className="num font-semibold text-foreground">
                    {card.copies.length}
                  </strong>{" "}
                  {card.copies.length === 1 ? "CardCopy" : "CardCopy entries"}
                </span>
                <span className="h-3.5 w-px bg-border" aria-hidden="true" />
                <span>
                  <strong className="num font-semibold text-foreground">
                    {card.totalQuantity}
                  </strong>{" "}
                  total copies
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-muted-foreground">
                Estimated Value
              </div>
              <div className="num text-2xl font-semibold text-foreground">
                {formatPriceCents(card.estimatedValueCents)}
              </div>
            </div>
          </div>

          <hr className="rule--double" />

          {updateMutation.isError && (
            <Alert variant="destructive">
              <IconAlertCircle />
              <AlertDescription>
                {updateMutation.error.message}
              </AlertDescription>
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
                className="max-h-[75vh] rounded-lg object-contain"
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

function CardCopyRow({
  copy,
  isSaving,
  onUpdate,
  onDelete,
  onZoom,
  onOpenRelink,
}: {
  copy: CardCopyDetail;
  isSaving: boolean;
  onUpdate: (patch: {
    quantity?: number;
    condition?: string;
    language?: string;
  }) => void;
  onDelete: () => void;
  onZoom: (url: string, label: string) => void;
  onOpenRelink: () => void;
}) {
  const [quantity, setQuantity] = useState(copy.quantity);
  const [condition, setCondition] = useState(copy.condition);
  const [language, setLanguage] = useState(copy.language);

  useEffect(() => {
    setQuantity(copy.quantity);
    setCondition(copy.condition);
    setLanguage(copy.language);
  }, [copy.quantity, copy.condition, copy.language]);

  const frontThumb = copy.frontUrl ?? copy.blueprintImageUrl;
  const isDirty =
    quantity !== copy.quantity ||
    condition !== copy.condition ||
    language !== copy.language;

  return (
    <Card className="py-4">
      <CardContent className="flex flex-col md:flex-row gap-4">
        <div className="flex gap-2 shrink-0">
          {frontThumb ? (
            <button
              type="button"
              onClick={() => onZoom(frontThumb, `${copy.setNumber} (Front)`)}
              className="h-28 w-20 rounded-md overflow-hidden border bg-muted hover:opacity-90"
            >
              <img
                src={frontThumb}
                alt={`${copy.setNumber} front`}
                className="h-full w-full object-cover"
              />
            </button>
          ) : (
            <div className="h-28 w-20 rounded-md border bg-muted flex items-center justify-center text-[10px] text-muted-foreground">
              No front
            </div>
          )}
          {copy.backUrl && (
            <button
              type="button"
              onClick={() => onZoom(copy.backUrl!, `${copy.setNumber} (Back)`)}
              className="h-28 w-20 rounded-md overflow-hidden border bg-muted hover:opacity-90"
            >
              <img
                src={copy.backUrl}
                alt={`${copy.setNumber} back`}
                className="h-full w-full object-cover"
              />
            </button>
          )}
        </div>

        <div className="flex-1 flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <span>{copy.setNumber}</span>
                <Badge variant="secondary">{copy.rarity}</Badge>
              </div>
              <div className="text-xs text-muted-foreground">
                {copy.blueprintId
                  ? `${copy.expansionName ?? copy.expansionCode ?? "Linked"} (Blueprint #${copy.blueprintId})`
                  : "Unlinked (freeform entry)"}
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm font-semibold">
                {formatPriceCents(copy.cachedPriceCents)}
              </div>
              <div className="text-[11px] text-muted-foreground">per copy</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Quantity
              </FieldLabel>
              <Input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) =>
                  setQuantity(Math.max(1, Number(e.target.value)))
                }
              />
            </Field>
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Condition
              </FieldLabel>
              <Select
                value={condition}
                onValueChange={(val) => setCondition(val ?? copy.condition)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {CARD_CONDITIONS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Language
              </FieldLabel>
              <Select
                value={language}
                onValueChange={(val) => setLanguage(val ?? copy.language)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <SelectItem key={l.code} value={l.code}>
                        {l.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenRelink}
            >
              <IconLink data-icon="inline-start" />
              {copy.blueprintId ? "Change Blueprint" : "Link Blueprint"}
            </Button>

            <div className="flex items-center gap-2">
              {isDirty && (
                <Button
                  type="button"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => onUpdate({ quantity, condition, language })}
                >
                  Save Changes
                </Button>
              )}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isSaving}
                onClick={onDelete}
              >
                <IconTrash data-icon="inline-start" />
                Delete
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
