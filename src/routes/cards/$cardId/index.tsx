import {
  IconAlertCircle,
  IconArrowLeft,
  IconCrop,
  IconExternalLink,
  IconLink,
  IconPhotoEdit,
  IconRefresh,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ConditionSelect } from "~/components/CardCopyControls";
import { ImageCropDialog } from "~/components/ImageCropDialog";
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
import { useDebouncedValue } from "~/hooks/use-debounced-value";
import {
  deleteCardCopyFn,
  getCardById,
  getRaritiesForGameFn,
  refreshCardPricesFn,
  searchBlueprintsFn,
  updateCardCopyFn,
  updateCardCopyImagesFn,
} from "~/lib/api/cards";
import {
  formatPriceCents,
  isPriceStale,
  SUPPORTED_LANGUAGES,
} from "~/lib/card-constants";
import {
  getGameConfigById,
  VARIANT_LABELS,
  type CardVariant,
  type GameConfig,
} from "~/lib/games";
import type { CardCopyDetail } from "~/server/collection";

const LANGUAGE_LABELS = new Map<string, string>(
  SUPPORTED_LANGUAGES.map((l) => [l.code, l.label]),
);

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
  const [relinkQuery, setRelinkQuery] = useState("");
  const debouncedRelinkQuery = useDebouncedValue(relinkQuery, 200).trim();

  const detailQuery = useQuery({
    queryKey: ["card-detail", cardId],
    queryFn: async () => {
      const detail = await getCardById({ data: { cardId: numericCardId } });
      if (!detail) throw new Error("Card not found");
      return detail;
    },
  });

  const card = detailQuery.data;
  const gameConfig = card ? getGameConfigById(card.gameId) : undefined;

  const raritiesQuery = useQuery({
    queryKey: ["game-rarities", card?.gameId],
    enabled: card?.gameId != null,
    queryFn: () => getRaritiesForGameFn({ data: { gameId: card!.gameId } }),
  });

  const relinkBlueprintsQuery = useQuery({
    queryKey: [
      "blueprints-relink",
      card?.gameId ?? "all",
      debouncedRelinkQuery,
    ],
    enabled: Boolean(relinkCopy) && debouncedRelinkQuery.length >= 1,
    queryFn: () =>
      searchBlueprintsFn({
        data: { q: debouncedRelinkQuery, limit: 45, gameId: card?.gameId },
      }),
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
        variant?: CardVariant;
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

  const mutationError =
    updateMutation.error ??
    updateImagesMutation.error ??
    deleteMutation.error ??
    refreshPricesMutation.error;

  const gameRarities = useMemo(() => {
    if (raritiesQuery.data && raritiesQuery.data.length > 0) {
      return raritiesQuery.data;
    }
    return [...(gameConfig?.fallbackRarities ?? [])];
  }, [raritiesQuery.data, gameConfig]);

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
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1>{card.name}</h1>
                  <Badge variant="secondary">{card.gameName}</Badge>
                </div>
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
              <GameCardCopyRow
                key={copy.id}
                cardName={card.name}
                copy={copy}
                gameConfig={gameConfig}
                gameRarities={gameRarities}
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
                onOpenRelink={() => {
                  setRelinkQuery(copy.setNumber);
                  setRelinkCopy(copy);
                }}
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
              <div className="flex flex-col gap-1.5">
                <div className="relative">
                  <IconSearch className="size-4 text-muted-foreground pointer-events-none absolute left-2.5 top-2" />
                  <Input
                    type="text"
                    value={relinkQuery}
                    onChange={(e) => setRelinkQuery(e.target.value)}
                    placeholder="Search by card name or code…"
                    className="pl-8"
                  />
                </div>
                {relinkBlueprintsQuery.data &&
                  relinkBlueprintsQuery.data.length > 0 && (
                    <div className="max-h-56 overflow-y-auto border border-border bg-popover divide-y divide-border">
                      {relinkBlueprintsQuery.data.map((bp) => (
                        <Button
                          key={bp.id}
                          type="button"
                          variant="ghost"
                          onClick={() =>
                            updateMutation.mutate(
                              {
                                copyId: relinkCopy.id,
                                patch: { blueprintId: bp.id },
                              },
                              { onSuccess: () => setRelinkCopy(null) },
                            )
                          }
                          className="w-full h-auto justify-start rounded-none px-3 py-2 text-left font-sans font-normal"
                        >
                          {bp.imageUrl && (
                            <img
                              src={bp.imageUrl}
                              alt={bp.nameEn}
                              className="h-9 w-6 border border-border object-cover shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="font-heading font-bold truncate">
                              {bp.nameEn}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground truncate">
                              <span className="num">
                                {bp.expansionCode.toUpperCase()}-
                                {bp.collectorNumber}
                              </span>
                              <span>{bp.rarity || "N/A"}</span>
                              <span className="truncate">
                                {bp.expansionName}
                              </span>
                            </div>
                          </div>
                        </Button>
                      ))}
                    </div>
                  )}
                {relinkBlueprintsQuery.data &&
                  relinkBlueprintsQuery.data.length === 0 &&
                  debouncedRelinkQuery.length >= 1 && (
                    <p className="px-2 py-1 text-xs text-muted-foreground">
                      No matching blueprints.
                    </p>
                  )}
              </div>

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

function GameCardCopyRow({
  cardName,
  copy,
  gameConfig,
  gameRarities,
  isSaving,
  onUpdate,
  onUpdateImages,
  onDelete,
  onZoom,
  onOpenRelink,
}: {
  cardName: string;
  copy: CardCopyDetail;
  gameConfig?: GameConfig;
  gameRarities: string[];
  isSaving: boolean;
  onUpdate: (patch: {
    name?: string;
    setNumber?: string;
    rarity?: string;
    quantity?: number;
    condition?: string;
    language?: string;
    variant?: CardVariant;
    cachedPriceCents?: number | null;
  }) => void;
  onUpdateImages: (front: File | null, back: File | null) => Promise<void>;
  onDelete: () => void;
  onZoom: (url: string, label: string) => void;
  onOpenRelink: () => void;
}) {
  const initialPriceEur =
    copy.cachedPriceCents != null
      ? (copy.cachedPriceCents / 100).toFixed(2)
      : "";

  const [name, setName] = useState(cardName);
  const [setNumber, setSetNumber] = useState(copy.setNumber);
  const [rarity, setRarity] = useState(copy.rarity);
  const [quantity, setQuantity] = useState(copy.quantity);
  const [condition, setCondition] = useState(copy.condition);
  const [language, setLanguage] = useState(copy.language);
  const [variant, setVariant] = useState<CardVariant>(copy.variant);
  const [priceEur, setPriceEur] = useState(initialPriceEur);
  const [editingImages, setEditingImages] = useState(false);
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [cropTarget, setCropTarget] = useState<{
    side: "front" | "back";
    src: string;
    revokeOnClose: boolean;
  } | null>(null);

  useEffect(() => {
    setName(cardName);
    setSetNumber(copy.setNumber);
    setRarity(copy.rarity);
    setQuantity(copy.quantity);
    setCondition(copy.condition);
    setLanguage(copy.language);
    setVariant(copy.variant);
    setPriceEur(
      copy.cachedPriceCents != null
        ? (copy.cachedPriceCents / 100).toFixed(2)
        : "",
    );
  }, [
    cardName,
    copy.setNumber,
    copy.rarity,
    copy.quantity,
    copy.condition,
    copy.language,
    copy.variant,
    copy.cachedPriceCents,
  ]);

  function openCrop(side: "front" | "back") {
    const file = side === "front" ? frontFile : backFile;
    const existingUrl = side === "front" ? copy.frontUrl : copy.backUrl;
    if (file) {
      setCropTarget({
        side,
        src: URL.createObjectURL(file),
        revokeOnClose: true,
      });
    } else if (existingUrl) {
      setCropTarget({
        side,
        src: existingUrl,
        revokeOnClose: false,
      });
    }
  }

  function closeCrop() {
    if (cropTarget?.revokeOnClose) {
      URL.revokeObjectURL(cropTarget.src);
    }
    setCropTarget(null);
  }

  const rarityOptions = useMemo(() => {
    if (rarity && !gameRarities.includes(rarity)) {
      return [rarity, ...gameRarities];
    }
    return gameRarities;
  }, [gameRarities, rarity]);

  const supportedLanguages = useMemo(() => {
    const base =
      gameConfig?.supportedLanguages ?? SUPPORTED_LANGUAGES.map((l) => l.code);
    return base.includes(language) ? base : [language, ...base];
  }, [gameConfig, language]);

  const showVariant = (gameConfig?.variants.length ?? 0) > 1;
  const frontThumb = copy.frontUrl ?? copy.blueprintImageUrl;
  const parsedPriceCents =
    priceEur.trim() === ""
      ? null
      : Number.isFinite(Number(priceEur))
        ? Math.max(0, Math.round(Number(priceEur) * 100))
        : copy.cachedPriceCents;

  const isDirty =
    name.trim() !== cardName ||
    setNumber.trim() !== copy.setNumber ||
    rarity !== copy.rarity ||
    quantity !== copy.quantity ||
    condition !== copy.condition ||
    language !== copy.language ||
    variant !== copy.variant ||
    parsedPriceCents !== copy.cachedPriceCents;

  return (
    <Card className="py-4">
      <CardContent className="flex flex-col md:flex-row gap-4">
        <div className="flex gap-2 shrink-0">
          {frontThumb ? (
            <button
              type="button"
              onClick={() => onZoom(frontThumb, `${copy.setNumber} (Front)`)}
              className="h-28 w-20 overflow-hidden border border-border bg-muted hover:opacity-90"
            >
              <img
                src={frontThumb}
                alt={`${copy.setNumber} front`}
                className="h-full w-full object-cover"
              />
            </button>
          ) : (
            <div className="h-28 w-20 border border-border bg-muted flex items-center justify-center text-[10px] text-muted-foreground">
              No front
            </div>
          )}
          {copy.backUrl && (
            <button
              type="button"
              onClick={() => onZoom(copy.backUrl!, `${copy.setNumber} (Back)`)}
              className="h-28 w-20 overflow-hidden border border-border bg-muted hover:opacity-90"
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
              <div className="flex flex-wrap items-center gap-2 font-semibold text-sm">
                <span>{copy.setNumber}</span>
                <Badge variant="secondary">{copy.rarity}</Badge>
                {showVariant && (
                  <Badge variant="outline">
                    {VARIANT_LABELS[copy.variant]}
                  </Badge>
                )}
              </div>
              <div className="text-xs text-muted-foreground">
                {copy.blueprintId
                  ? `${copy.expansionName ?? copy.expansionCode ?? "Linked"} (Blueprint #${copy.blueprintId})`
                  : "Unlinked (freeform entry)"}
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm font-semibold num">
                {formatPriceCents(copy.cachedPriceCents)}
              </div>
              <div className="text-[11px] text-muted-foreground">per copy</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field className="sm:col-span-2">
              <FieldLabel className="text-xs text-muted-foreground">
                Card Name
              </FieldLabel>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Card name"
              />
            </Field>
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Set #
              </FieldLabel>
              <Input
                value={setNumber}
                onChange={(e) => setSetNumber(e.target.value)}
                placeholder="DR2-IT122"
              />
            </Field>
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Rarity
              </FieldLabel>
              <Select
                value={rarity || undefined}
                onValueChange={(val) => val && setRarity(val)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select rarity">
                    {rarity || "Select rarity"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {rarityOptions.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Condition
              </FieldLabel>
              <ConditionSelect value={condition} onChange={setCondition} />
            </Field>
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Language
              </FieldLabel>
              <Select
                value={language}
                onValueChange={(val) => val && setLanguage(val)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {LANGUAGE_LABELS.get(language) ?? language.toUpperCase()}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {supportedLanguages.map((code) => (
                      <SelectItem key={code} value={code}>
                        {LANGUAGE_LABELS.get(code) ?? code.toUpperCase()}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            {showVariant && gameConfig && (
              <Field>
                <FieldLabel className="text-xs text-muted-foreground">
                  Variant
                </FieldLabel>
                <Select
                  value={variant}
                  onValueChange={(val) => {
                    if (val) setVariant(val as CardVariant);
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="Variant">
                    <SelectValue>{VARIANT_LABELS[variant]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {gameConfig.variants.map((v) => (
                        <SelectItem key={v} value={v}>
                          {VARIANT_LABELS[v]}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}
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
                Price (€)
              </FieldLabel>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={priceEur}
                onChange={(e) => setPriceEur(e.target.value)}
                placeholder="N/D"
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenRelink}
              >
                <IconLink data-icon="inline-start" />
                {copy.blueprintId ? "Change Blueprint" : "Link Blueprint"}
              </Button>
              {copy.blueprintId != null && (
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={
                    <a
                      href={`https://www.cardtrader.com/cards/${copy.blueprintId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <IconExternalLink data-icon="inline-start" />
                  CardTrader
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingImages((v) => !v)}
              >
                <IconPhotoEdit data-icon="inline-start" />
                Edit Images
              </Button>
            </div>

            <div className="flex items-center gap-2">
              {isDirty && (
                <Button
                  type="button"
                  size="sm"
                  disabled={isSaving}
                  onClick={() =>
                    onUpdate({
                      ...(name.trim() !== cardName ? { name: name.trim() } : {}),
                      ...(setNumber.trim() !== copy.setNumber
                        ? { setNumber: setNumber.trim() }
                        : {}),
                      ...(rarity !== copy.rarity ? { rarity } : {}),
                      quantity,
                      condition,
                      language,
                      ...(variant !== copy.variant ? { variant } : {}),
                      ...(parsedPriceCents !== copy.cachedPriceCents
                        ? { cachedPriceCents: parsedPriceCents }
                        : {}),
                    })
                  }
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

          {editingImages && (
            <div className="border border-border bg-muted/20 p-3 flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field>
                  <FieldLabel className="text-xs text-muted-foreground">
                    New Front Image
                  </FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      key={`front-${fileInputKey}`}
                      type="file"
                      accept="image/*"
                      onChange={(e) => setFrontFile(e.target.files?.[0] ?? null)}
                    />
                    {(frontFile || copy.frontUrl) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openCrop("front")}
                      >
                        <IconCrop data-icon="inline-start" />
                        Crop
                      </Button>
                    )}
                  </div>
                </Field>
                <Field>
                  <FieldLabel className="text-xs text-muted-foreground">
                    New Back Image
                  </FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      key={`back-${fileInputKey}`}
                      type="file"
                      accept="image/*"
                      onChange={(e) => setBackFile(e.target.files?.[0] ?? null)}
                    />
                    {(backFile || copy.backUrl) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openCrop("back")}
                      >
                        <IconCrop data-icon="inline-start" />
                        Crop
                      </Button>
                    )}
                  </div>
                </Field>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditingImages(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isSaving || (!frontFile && !backFile)}
                  onClick={async () => {
                    await onUpdateImages(frontFile, backFile);
                    setFrontFile(null);
                    setBackFile(null);
                    setFileInputKey((k) => k + 1);
                    setEditingImages(false);
                  }}
                >
                  {isSaving ? "Uploading..." : "Save Images"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </CardContent>

      <ImageCropDialog
        open={Boolean(cropTarget)}
        imageSrc={cropTarget?.src ?? null}
        title={
          cropTarget?.side === "back" ? "Crop Back Image" : "Crop Front Image"
        }
        fileName={`${cropTarget?.side ?? "card"}.webp`}
        onClose={closeCrop}
        onCrop={(croppedFile) => {
          if (cropTarget?.side === "back") {
            setBackFile(croppedFile);
          } else {
            setFrontFile(croppedFile);
          }
        }}
      />
    </Card>
  );
}
