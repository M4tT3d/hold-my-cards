import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconFolderOpen,
  IconRotateClockwise,
  IconUpload,
} from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BatchStagingReview } from "~/components/BatchStagingReview";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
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
import {
  createImportBatchFn,
  ingestImportSheetFn,
  listOpenBatchesFn,
  startBatchProcessingFn,
} from "~/lib/api/import";
import {
  computeSlotPctRects,
  DEFAULT_GRID_CALIBRATION,
  pairImportSheetFiles,
  type FlipMode,
  type GridCalibration,
  type ImportSheetFolderSummary,
} from "~/lib/import-sheet-grid";

const PRESET_STORAGE_KEY = "hmc:binder-grid-preset-v1";

function loadSavedCalibration(): GridCalibration {
  if (typeof window === "undefined") return DEFAULT_GRID_CALIBRATION;
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return DEFAULT_GRID_CALIBRATION;
    return { ...DEFAULT_GRID_CALIBRATION, ...(JSON.parse(raw) as Partial<GridCalibration>) };
  } catch {
    return DEFAULT_GRID_CALIBRATION;
  }
}

export function BatchImportTab() {
  const queryClient = useQueryClient();
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [summary, setSummary] = useState<ImportSheetFolderSummary | null>(null);
  const [cropMode, setCropMode] = useState<"manual" | "vlm">("manual");
  const [calibration, setCalibration] = useState<GridCalibration>(loadSavedCalibration);
  const [presetSaved, setPresetSaved] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [committedCount, setCommittedCount] = useState<number | null>(null);

  const openBatchesQuery = useQuery({
    queryKey: ["open-batches"],
    queryFn: () => listOpenBatchesFn(),
    refetchInterval: (query) =>
      query.state.data?.some((b) => b.status === "processing") ? 2000 : false,
  });

  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    staged: number;
    skippedBlank: number;
  } | null>(null);
  const [completedBatch, setCompletedBatch] = useState<{
    batchId: string;
    staged: number;
    skippedBlank: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const firstFrontFile = summary?.pages[0]?.front ?? null;
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!firstFrontFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(firstFrontFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [firstFrontFile]);

  const slotRects = useMemo(() => computeSlotPctRects(calibration), [calibration]);

  function updateCal<K extends keyof GridCalibration>(
    key: K,
    value: GridCalibration[K],
  ) {
    setPresetSaved(false);
    setCalibration((prev) => ({ ...prev, [key]: value }));
  }

  function savePreset() {
    window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(calibration));
    setPresetSaved(true);
  }

  async function handleStartImport() {
    if (!summary || summary.pages.length === 0) return;
    setIsUploading(true);
    setError(null);
    setCompletedBatch(null);
    setProgress({
      current: 0,
      total: summary.pages.length,
      staged: 0,
      skippedBlank: 0,
    });

    try {
      const batch = await createImportBatchFn();
      let totalStaged = 0;
      let totalSkipped = 0;

      for (let i = 0; i < summary.pages.length; i++) {
        const page = summary.pages[i];
        const formData = new FormData();
        formData.set("batchId", batch.id);
        formData.set("filename", page.filename);
        formData.set("cropMode", cropMode);
        formData.set("calibration", JSON.stringify(calibration));
        formData.set("front", page.front);
        if (page.back) formData.set("back", page.back);

        const res = await ingestImportSheetFn({ data: formData });
        totalStaged += res.stagedCount;
        totalSkipped += res.skippedBlankCount;

        setProgress({
          current: i + 1,
          total: summary.pages.length,
          staged: totalStaged,
          skippedBlank: totalSkipped,
        });
      }

      if (totalStaged > 0) {
        await startBatchProcessingFn({ data: { batchId: batch.id } });
        setActiveBatchId(batch.id);
        queryClient.invalidateQueries({ queryKey: ["open-batches"] });
      }

      setCompletedBatch({
        batchId: batch.id,
        staged: totalStaged,
        skippedBlank: totalSkipped,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Batch import failed");
    } finally {
      setIsUploading(false);
    }
  }

  const openBatches = openBatchesQuery.data ?? [];
  const selectedBatchId = activeBatchId ?? openBatches[0]?.id ?? null;

  return (
    <div className="flex flex-col gap-6">
      {openBatches.length > 0 && (
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">
              Open Import Batches ({openBatches.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 pt-3">
            {openBatches.map((b) => (
              <Button
                key={b.id}
                type="button"
                size="sm"
                variant={selectedBatchId === b.id ? "default" : "outline"}
                onClick={() => setActiveBatchId(b.id)}
              >
                <span className="font-mono text-xs">{b.id.slice(0, 8)}</span>
                <Badge variant="secondary" className="ml-1.5">
                  {b.status} ({b.processedCount}/{b.totalExpected})
                </Badge>
              </Button>
            ))}
          </CardContent>
        </Card>
      )}

      {committedCount !== null && (
        <Alert>
          <IconCheck />
          <AlertTitle>Batch Committed</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              Committed {committedCount} StagedCard entries to your collection.
            </span>
            <Button variant="outline" size="sm" render={<Link to="/cards" />}>
              View Collection
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {selectedBatchId && (
        <BatchStagingReview
          key={selectedBatchId}
          batchId={selectedBatchId}
          onCommitted={(count) => {
            setCommittedCount(count);
            setActiveBatchId(null);
            queryClient.invalidateQueries({ queryKey: ["open-batches"] });
          }}
          onDeleted={() => {
            setActiveBatchId(null);
            queryClient.invalidateQueries({ queryKey: ["open-batches"] });
          }}
        />
      )}

      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle>1. Select Binder Folder (front/ &amp; back/)</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              className="hidden"
              onChange={(e) => {
                const files = e.target.files ? Array.from(e.target.files) : [];
                setSummary(files.length > 0 ? pairImportSheetFiles(files) : null);
                setCompletedBatch(null);
                setError(null);
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={isUploading}
              onClick={() => folderInputRef.current?.click()}
            >
              <IconFolderOpen data-icon="inline-start" />
              Choose Folder
            </Button>
            {summary && (
              <span className="text-sm text-muted-foreground">
                <strong className="text-foreground num">
                  {summary.pages.length}
                </strong>{" "}
                BinderPage files ({summary.pairedCount} paired,{" "}
                {summary.frontOnlyFilenames.length} front-only)
              </span>
            )}
          </div>

          {summary && summary.frontOnlyFilenames.length > 0 && (
            <Alert>
              <IconAlertTriangle />
              <AlertTitle>
                {summary.frontOnlyFilenames.length} front-only{" "}
                {summary.frontOnlyFilenames.length === 1 ? "page" : "pages"}
              </AlertTitle>
              <AlertDescription>
                Missing matching back file (will still be imported without back
                image): {summary.frontOnlyFilenames.join(", ")}
              </AlertDescription>
            </Alert>
          )}

          {summary && summary.orphanBackFilenames.length > 0 && (
            <Alert variant="destructive">
              <IconAlertCircle />
              <AlertTitle>
                {summary.orphanBackFilenames.length} orphan back{" "}
                {summary.orphanBackFilenames.length === 1 ? "file" : "files"}{" "}
                skipped
              </AlertTitle>
              <AlertDescription>
                No matching front file found:{" "}
                {summary.orphanBackFilenames.join(", ")}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {summary && summary.pages.length > 0 && (
        <Card>
          <CardHeader className="border-b border-border pb-4 flex flex-wrap flex-row items-center justify-between gap-4">
            <CardTitle>2. Crop Mode &amp; Flip Orientation</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Crop mode"
                className="inline-flex border border-input bg-card"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={cropMode === "manual" ? "default" : "ghost"}
                  onClick={() => setCropMode("manual")}
                >
                  Manual 3×3 Grid
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={cropMode === "vlm" ? "default" : "ghost"}
                  onClick={() => setCropMode("vlm")}
                >
                  Auto (Card Border)
                </Button>
              </div>
              {cropMode === "manual" && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCalibration(DEFAULT_GRID_CALIBRATION);
                      setPresetSaved(false);
                    }}
                  >
                    <IconRotateClockwise data-icon="inline-start" />
                    Reset
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={savePreset}
                  >
                    {presetSaved ? (
                      <>
                        <IconCheck data-icon="inline-start" />
                        Preset Saved
                      </>
                    ) : (
                      "Save Preset"
                    )}
                  </Button>
                </>
              )}
            </div>
          </CardHeader>

          <CardContent className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4">
            <div className="relative border border-border bg-muted overflow-hidden self-start">
              {previewUrl && (
                <div className="relative w-full">
                  <img
                    src={previewUrl}
                    alt={summary.pages[0].filename}
                    className="w-full h-auto block select-none"
                  />
                  {cropMode === "manual" &&
                    slotRects.map((rect) => (
                      <div
                        key={rect.slotIndex}
                        style={{
                          left: `${rect.leftPct}%`,
                          top: `${rect.topPct}%`,
                          width: `${rect.widthPct}%`,
                          height: `${rect.heightPct}%`,
                        }}
                        className="absolute border-2 border-amber-400 bg-amber-400/10 pointer-events-none flex items-start justify-start p-1"
                      >
                        <span className="bg-black/75 text-amber-300 text-[10px] font-mono px-1">
                          #{rect.slotIndex + 1}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4">
              {cropMode === "vlm" && (
                <Alert>
                  <AlertTitle>Auto Card-Border Crop Active</AlertTitle>
                  <AlertDescription>
                    Detects each card&apos;s borders per pocket on both front and
                    back BinderPage scans, centering every card and preserving
                    black borders.
                  </AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-2 gap-3">
                {(
                  (cropMode === "manual"
                    ? [
                        ["marginTop", "Top Margin (%)"],
                        ["marginBottom", "Bottom Margin (%)"],
                        ["marginLeft", "Left Margin (%)"],
                        ["marginRight", "Right Margin (%)"],
                        ["gutterX", "Column Gutter (%)"],
                        ["gutterY", "Row Gutter (%)"],
                        ["padding", "Safety Padding (%)"],
                      ]
                    : [["padding", "Safety Padding (%)"]]) as ReadonlyArray<
                    readonly [
                      Exclude<keyof GridCalibration, "flipMode">,
                      string,
                    ]
                  >
                ).map(([key, label]) => (
                  <Field key={key}>
                    <FieldLabel className="text-xs text-muted-foreground">
                      {label}
                    </FieldLabel>
                    <Input
                      type="number"
                      step={0.5}
                      min={key === "padding" ? -3 : 0}
                      max={key.startsWith("margin") ? 25 : key.startsWith("gutter") ? 15 : 5}
                      value={calibration[key]}
                      onChange={(e) =>
                        updateCal(key, Number(e.target.value) || 0)
                      }
                    />
                  </Field>
                ))}

                <Field>
                  <FieldLabel className="text-xs text-muted-foreground">
                    Back Flip Mode
                  </FieldLabel>
                  <Select
                    value={calibration.flipMode}
                    onValueChange={(val) =>
                      updateCal("flipMode", (val as FlipMode) ?? "horizontal")
                    }
                  >
                    <SelectTrigger className="w-full bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="horizontal">
                          Horizontal (row mirror)
                        </SelectItem>
                        <SelectItem value="vertical">
                          Vertical (top/bottom flip)
                        </SelectItem>
                        <SelectItem value="none">None (same slot)</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              {error && (
                <Alert variant="destructive">
                  <IconAlertCircle />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              {progress && isUploading && (
                <p className="text-sm text-muted-foreground">
                  Uploading &amp; slicing page{" "}
                  <strong className="text-foreground num">
                    {progress.current}/{progress.total}
                  </strong>{" "}
                  · {progress.staged} staged, {progress.skippedBlank} blank
                  skipped
                </p>
              )}

              {completedBatch && (
                <Alert>
                  <IconCheck />
                  <AlertTitle>Staging Ingestion Complete</AlertTitle>
                  <AlertDescription>
                    Batch <code className="text-xs">{completedBatch.batchId}</code>
                    : {completedBatch.staged} StagedCard slots queued (
                    {completedBatch.skippedBlank} blank pockets skipped).
                  </AlertDescription>
                </Alert>
              )}

              <div className="pt-2">
                <Button
                  type="button"
                  disabled={isUploading}
                  onClick={handleStartImport}
                >
                  <IconUpload data-icon="inline-start" />
                  {isUploading
                    ? "Slicing & Uploading..."
                    : `Start Batch Import (${summary.pages.length} ${
                        summary.pages.length === 1 ? "page" : "pages"
                      })`}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
