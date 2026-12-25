import { IconAlertCircle, IconCheck, IconCrop, IconX } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BlueprintSearchBox } from "~/components/BlueprintSearchBox";
import {
  ConditionSelect,
  LanguageSelect,
  RaritySelect,
} from "~/components/CardCopyControls";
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
import { Spinner } from "~/components/ui/spinner";
import { addCard } from "~/lib/api/cards";
import type { BlueprintSearchResult } from "~/server/collection";

interface ManualCardFormProps {
  onSuccess?: () => void;
}

export function ManualCardForm({ onSuccess }: ManualCardFormProps) {
  const queryClient = useQueryClient();
  const [selectedBlueprint, setSelectedBlueprint] =
    useState<BlueprintSearchResult | null>(null);

  const [name, setName] = useState("");
  const [setNumber, setSetNumber] = useState("");
  const [rarity, setRarity] = useState("");
  const [condition, setCondition] = useState<string>("Near Mint");
  const [language, setLanguage] = useState<string>("it");
  const [quantity, setQuantity] = useState<number>(1);
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [cropTarget, setCropTarget] = useState<{
    side: "front" | "back";
    src: string;
  } | null>(null);

  function openCrop(side: "front" | "back", file: File | null) {
    if (!file) return;
    setCropTarget({ side, src: URL.createObjectURL(file) });
  }

  function closeCrop() {
    if (cropTarget) URL.revokeObjectURL(cropTarget.src);
    setCropTarget(null);
  }
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const submitMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      if (selectedBlueprint) {
        formData.set("blueprintId", String(selectedBlueprint.id));
      } else {
        formData.set("name", name);
        formData.set("setNumber", setNumber);
        formData.set("rarity", rarity || "Common");
      }
      formData.set("condition", condition);
      formData.set("language", language);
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
      setName("");
      setSetNumber("");
      setRarity("");
      setQuantity(1);
      setFrontFile(null);
      setBackFile(null);
      setFileInputKey((k) => k + 1);
      onSuccess?.();
    },
  });

  const canSubmit = selectedBlueprint
    ? true
    : name.trim().length > 0 && setNumber.trim().length > 0;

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
            <BlueprintSearchBox
              placeholder="Search by card name or collector number (e.g. Blue-Eyes, 001)..."
              onSelect={(bp) => setSelectedBlueprint(bp)}
            />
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
                  placeholder="Blue-Eyes White Dragon"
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
                <RaritySelect value={rarity} onChange={setRarity} />
              </Field>
            </div>
          </FieldSet>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field>
            <FieldLabel>Condition</FieldLabel>
            <ConditionSelect value={condition} onChange={setCondition} />
          </Field>

          <Field>
            <FieldLabel>Language</FieldLabel>
            <LanguageSelect value={language} onChange={setLanguage} />
          </Field>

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
