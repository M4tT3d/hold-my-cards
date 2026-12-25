import {
  IconCrop,
  IconExternalLink,
  IconLink,
  IconPhotoEdit,
  IconTrash,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import {
  ConditionSelect,
  LanguageSelect,
  RaritySelect,
} from "~/components/CardCopyControls";
import { ImageCropDialog } from "~/components/ImageCropDialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { formatPriceCents } from "~/lib/card-constants";
import type { CardCopyDetail } from "~/server/collection";

export function CardCopyRow({
  cardName,
  copy,
  isSaving,
  onUpdate,
  onUpdateImages,
  onDelete,
  onZoom,
  onOpenRelink,
}: {
  cardName: string;
  copy: CardCopyDetail;
  isSaving: boolean;
  onUpdate: (patch: {
    name?: string;
    setNumber?: string;
    rarity?: string;
    quantity?: number;
    condition?: string;
    language?: string;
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

  useEffect(() => {
    setName(cardName);
    setSetNumber(copy.setNumber);
    setRarity(copy.rarity);
    setQuantity(copy.quantity);
    setCondition(copy.condition);
    setLanguage(copy.language);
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
    copy.cachedPriceCents,
  ]);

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
              <RaritySelect value={rarity} onChange={setRarity} />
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
              <LanguageSelect value={language} onChange={setLanguage} />
            </Field>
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
