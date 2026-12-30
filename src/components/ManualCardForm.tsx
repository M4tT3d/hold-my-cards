import {
  IconAlertCircle,
  IconCheck,
  IconCrop,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ConditionSelect } from "~/components/CardCopyControls";
import { ImageCropDialog } from "~/components/ImageCropDialog";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { useActiveGame } from "~/hooks/use-active-game";
import { useDebouncedValue } from "~/hooks/use-debounced-value";
import {
  addCard,
  getRaritiesForGameFn,
  searchBlueprintsFn,
} from "~/lib/api/cards";
import { SUPPORTED_LANGUAGES } from "~/lib/card-constants";
import {
  CURATED_GAMES,
  DEFAULT_CARD_VARIANT,
  getGameConfigById,
  VARIANT_LABELS,
  type CardVariant,
} from "~/lib/games";
import type { BlueprintSearchResult } from "~/server/blueprints";

const LANGUAGE_LABELS = new Map<string, string>(
  SUPPORTED_LANGUAGES.map((l) => [l.code, l.label]),
);

interface ManualCardFormProps {
  defaultGameId?: number;
  onSuccess?: () => void;
}

export function ManualCardForm({
  defaultGameId,
  onSuccess,
}: ManualCardFormProps) {
  const queryClient = useQueryClient();
  const { activeGameConfig } = useActiveGame();
  const lockedGameId = defaultGameId ?? activeGameConfig?.ctGameId;

  const [selectedGameId, setSelectedGameId] = useState<number | undefined>(
    lockedGameId,
  );
  const [selectedBlueprint, setSelectedBlueprint] =
    useState<BlueprintSearchResult | null>(null);
  const [bpSearchTerm, setBpSearchTerm] = useState("");
  const debouncedBpQuery = useDebouncedValue(bpSearchTerm, 200).trim();

  const [name, setName] = useState("");
  const [setNumber, setSetNumber] = useState("");
  const [rarity, setRarity] = useState("");
  const [condition, setCondition] = useState<string>("Near Mint");
  const [language, setLanguage] = useState<string>("it");
  const [variant, setVariant] = useState<CardVariant>(DEFAULT_CARD_VARIANT);
  const [quantity, setQuantity] = useState<number>(1);
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [cropTarget, setCropTarget] = useState<{
    side: "front" | "back";
    src: string;
  } | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (lockedGameId !== undefined) {
      setSelectedGameId(lockedGameId);
    }
  }, [lockedGameId]);

  const gameConfig = useMemo(
    () =>
      selectedGameId != null ? getGameConfigById(selectedGameId) : undefined,
    [selectedGameId],
  );

  useEffect(() => {
    if (!gameConfig) return;
    if (!gameConfig.supportedLanguages.includes(language)) {
      setLanguage(gameConfig.defaultLanguage);
    }
    if (!gameConfig.variants.includes(variant)) {
      setVariant(DEFAULT_CARD_VARIANT);
    }
    if (selectedBlueprint && selectedBlueprint.gameId !== gameConfig.ctGameId) {
      setSelectedBlueprint(null);
    }
  }, [gameConfig, language, variant, selectedBlueprint]);

  const blueprintQuery = useQuery({
    queryKey: ["blueprints-manual", selectedGameId ?? "all", debouncedBpQuery],
    enabled: selectedGameId != null && debouncedBpQuery.length >= 1,
    queryFn: () =>
      searchBlueprintsFn({
        data: { q: debouncedBpQuery, limit: 45, gameId: selectedGameId },
      }),
  });

  const raritiesQuery = useQuery({
    queryKey: ["game-rarities", selectedGameId],
    enabled: selectedGameId != null,
    queryFn: () => getRaritiesForGameFn({ data: { gameId: selectedGameId! } }),
  });

  const rarityOptions = useMemo(() => {
    const base =
      raritiesQuery.data && raritiesQuery.data.length > 0
        ? raritiesQuery.data
        : [...(gameConfig?.fallbackRarities ?? [])];
    if (rarity && !base.includes(rarity)) return [rarity, ...base];
    return base;
  }, [raritiesQuery.data, gameConfig, rarity]);

  const supportedLanguages =
    gameConfig?.supportedLanguages ?? SUPPORTED_LANGUAGES.map((l) => l.code);
  const showVariantSelect = (gameConfig?.variants.length ?? 0) > 1;

  function openCrop(side: "front" | "back", file: File | null) {
    if (!file) return;
    setCropTarget({ side, src: URL.createObjectURL(file) });
  }

  function closeCrop() {
    if (cropTarget) URL.revokeObjectURL(cropTarget.src);
    setCropTarget(null);
  }

  const submitMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      if (selectedGameId != null) {
        formData.set("gameId", String(selectedGameId));
      }
      if (selectedBlueprint) {
        formData.set("blueprintId", String(selectedBlueprint.id));
      } else {
        formData.set("name", name);
        formData.set("setNumber", setNumber);
        formData.set("rarity", rarity || rarityOptions[0] || "Common");
      }
      formData.set("condition", condition);
      formData.set("language", language);
      formData.set("variant", showVariantSelect ? variant : DEFAULT_CARD_VARIANT);
      formData.set("quantity", String(Math.max(1, quantity)));
      if (frontFile) formData.set("front", frontFile);
      if (backFile) formData.set("back", backFile);

      return addCard({ data: formData });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["cards"] });
      setSuccessMessage(
        `${data.merged ? "Updated quantity for" : "Added"} ${data.card?.name ?? "card"}.`,
      );
      setSelectedBlueprint(null);
      setBpSearchTerm("");
      setName("");
      setSetNumber("");
      setRarity("");
      setVariant(DEFAULT_CARD_VARIANT);
      setQuantity(1);
      setFrontFile(null);
      setBackFile(null);
      setFileInputKey((k) => k + 1);
      onSuccess?.();
    },
  });

  const canSubmit =
    selectedGameId != null &&
    (selectedBlueprint
      ? true
      : name.trim().length > 0 && setNumber.trim().length > 0);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSuccessMessage(null);
        submitMutation.mutate();
      }}
    >
      <FieldGroup>
        {lockedGameId == null && (
          <Field>
            <FieldLabel>Game *</FieldLabel>
            <Select
              value={selectedGameId != null ? String(selectedGameId) : undefined}
              onValueChange={(val) => {
                if (!val) return;
                setSelectedGameId(Number(val));
                setRarity("");
              }}
            >
              <SelectTrigger className="w-full" aria-label="Game">
                <SelectValue placeholder="Select game…">
                  {gameConfig?.name ?? "Select game…"}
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
          </Field>
        )}

        <Field>
          <FieldLabel>
            Search CardTrader Blueprint (or leave blank for freeform)
          </FieldLabel>
          {selectedBlueprint ? (
            <div className="flex items-center justify-between gap-3 border border-border p-2.5 bg-muted/40">
              <div className="flex items-center gap-3 min-w-0">
                {selectedBlueprint.imageUrl && (
                  <img
                    src={selectedBlueprint.imageUrl}
                    alt={selectedBlueprint.nameEn}
                    className="h-12 w-9 border border-border object-cover shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="font-heading font-bold text-sm truncate">
                    {selectedBlueprint.nameEn}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground truncate">
                    <span className="num">
                      {selectedBlueprint.expansionCode.toUpperCase()}-
                      {selectedBlueprint.collectorNumber}
                    </span>
                    <span>{selectedBlueprint.rarity}</span>
                    <span className="truncate">
                      ({selectedBlueprint.expansionName})
                    </span>
                  </div>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setSelectedBlueprint(null)}
                aria-label="Clear selected blueprint"
              >
                <IconX />
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="relative">
                <IconSearch className="size-4 text-muted-foreground pointer-events-none absolute left-2.5 top-2" />
                <Input
                  type="text"
                  disabled={selectedGameId == null}
                  value={bpSearchTerm}
                  onChange={(e) => setBpSearchTerm(e.target.value)}
                  placeholder={
                    selectedGameId == null
                      ? "Select a game first to search blueprints…"
                      : "Search by card name or collector number (e.g. Blue-Eyes, 001)..."
                  }
                  className="pl-8"
                />
              </div>

              {blueprintQuery.data && blueprintQuery.data.length > 0 && (
                <div className="max-h-56 overflow-y-auto border border-border bg-popover divide-y divide-border">
                  {blueprintQuery.data.map((bp) => (
                    <Button
                      key={bp.id}
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setSelectedBlueprint(bp);
                        setBpSearchTerm("");
                      }}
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
                            {bp.expansionCode.toUpperCase()}-{bp.collectorNumber}
                          </span>
                          <span>{bp.rarity || "N/A"}</span>
                          <span className="truncate">{bp.expansionName}</span>
                        </div>
                      </div>
                    </Button>
                  ))}
                </div>
              )}

              {blueprintQuery.data &&
                blueprintQuery.data.length === 0 &&
                debouncedBpQuery.length >= 1 && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    No matching blueprints.
                  </p>
                )}
            </div>
          )}
        </Field>

        {!selectedBlueprint && (
          <FieldSet className="border border-border p-3 bg-muted/20">
            <FieldLegend variant="label">Freeform Card Details</FieldLegend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field>
                <FieldLabel htmlFor="manual-card-name">Card Name *</FieldLabel>
                <Input
                  id="manual-card-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Card name"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="manual-set-number">Set Number *</FieldLabel>
                <Input
                  id="manual-set-number"
                  type="text"
                  required
                  value={setNumber}
                  onChange={(e) => setSetNumber(e.target.value)}
                  placeholder="LOB-IT001"
                />
              </Field>
              <Field>
                <FieldLabel>Rarity</FieldLabel>
                <Select
                  value={rarity || undefined}
                  onValueChange={(val) => setRarity(val ?? rarity)}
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
            </div>
          </FieldSet>
        )}

        <div
          className={`grid grid-cols-1 gap-3 ${
            showVariantSelect ? "sm:grid-cols-4" : "sm:grid-cols-3"
          }`}
        >
          <Field>
            <FieldLabel>Condition</FieldLabel>
            <ConditionSelect value={condition} onChange={setCondition} />
          </Field>

          <Field>
            <FieldLabel>Language</FieldLabel>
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

          {showVariantSelect && gameConfig && (
            <Field>
              <FieldLabel>Variant</FieldLabel>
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
            <FieldLabel htmlFor="manual-quantity">Quantity</FieldLabel>
            <Input
              id="manual-quantity"
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor={`front-${fileInputKey}`}>
              Front Scan (optional)
            </FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id={`front-${fileInputKey}`}
                key={`front-${fileInputKey}`}
                type="file"
                accept="image/*"
                onChange={(e) => setFrontFile(e.target.files?.[0] ?? null)}
              />
              {frontFile && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openCrop("front", frontFile)}
                >
                  <IconCrop data-icon="inline-start" />
                  Crop
                </Button>
              )}
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor={`back-${fileInputKey}`}>
              Back Scan (optional)
            </FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id={`back-${fileInputKey}`}
                key={`back-${fileInputKey}`}
                type="file"
                accept="image/*"
                onChange={(e) => setBackFile(e.target.files?.[0] ?? null)}
              />
              {backFile && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openCrop("back", backFile)}
                >
                  <IconCrop data-icon="inline-start" />
                  Crop
                </Button>
              )}
            </div>
          </Field>
        </div>
      </FieldGroup>

      {submitMutation.isError && (
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertDescription>{submitMutation.error.message}</AlertDescription>
        </Alert>
      )}
      {successMessage && (
        <Alert>
          <IconCheck />
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end">
        <Button type="submit" disabled={!canSubmit || submitMutation.isPending}>
          {submitMutation.isPending && <Spinner data-icon="inline-start" />}
          {submitMutation.isPending ? "Saving..." : "Add to Collection"}
        </Button>
      </div>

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
    </form>
  );
}
