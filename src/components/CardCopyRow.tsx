import { IconLink, IconTrash } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import {
  ConditionSelect,
  LanguageSelect,
} from "~/components/CardCopyControls";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { formatPriceCents } from "~/lib/card-constants";
import type { CardCopyDetail } from "~/server/collection";

export function CardCopyRow({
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
              <ConditionSelect value={condition} onChange={setCondition} />
            </Field>
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                Language
              </FieldLabel>
              <LanguageSelect value={language} onChange={setLanguage} />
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
