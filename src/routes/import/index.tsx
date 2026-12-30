import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconFolderOpen,
  IconLink,
  IconRefresh,
  IconRotateClockwise,
  IconSearch,
  IconTrash,
  IconUpload,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import { ConditionSelect } from "~/components/CardCopyControls";
import { ManualCardForm } from "~/components/ManualCardForm";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { useDebouncedValue } from "~/hooks/use-debounced-value";
import {
  commitImportBatchFn,
  createImportBatchFn,
  deleteImportBatchFn,
  discardStagedCardFn,
  getBatchDetailFn,
  getBlueprintCountForGameFn,
  getStagedCardDetailFn,
  ingestImportSheetFn,
  listOpenBatchesFn,
  listRaritiesForGameFn,
  retryStagedCardFn,
  searchBlueprintsFn,
  startBatchProcessingFn,
  updateStagedCardFn,
} from "~/lib/api/import";
import { SUPPORTED_LANGUAGES } from "~/lib/card-constants";
import {
  CURATED_GAMES,
  DEFAULT_CARD_VARIANT,
  getGameConfig,
  getGameConfigById,
  isGameSlug,
  VARIANT_LABELS,
  type CardVariant,
  type GameSlug,
} from "~/lib/games";
import {
  computeSlotPctRects,
  DEFAULT_GRID_CALIBRATION,
  pairImportSheetFiles,
  type FlipMode,
  type GridCalibration,
  type ImportSheetFolderSummary,
} from "~/lib/import-sheet-grid";
import type { BlueprintSearchResult } from "~/server/blueprints";
import type { StagedCardDetail, StagedCardStub } from "~/server/import-batch";

const ACTIVE_GAME_STORAGE_KEY = "hmc-active-game";
const PRESET_STORAGE_KEY = "hmc:binder-grid-preset-v1";
const STAGING_PAGE_SIZE = 100;

const GAME_LABELS: Record<GameSlug, string> = Object.fromEntries(
  CURATED_GAMES.map((g) => [g.slug, g.name]),
) as Record<GameSlug, string>;

const FLIP_MODE_LABELS: Record<FlipMode, string> = {
  horizontal: "Horizontal (row mirror)",
  vertical: "Vertical (top/bottom flip)",
  none: "None (same slot)",
};

const LANGUAGE_LABEL_MAP = new Map<string, string>(
  SUPPORTED_LANGUAGES.map((l) => [l.code, l.label]),
);

export const Route = createFileRoute("/import/")({
  validateSearch: (search: Record<string, unknown>): { game?: GameSlug } =>
    isGameSlug(search.game) ? { game: search.game } : {},
  component: ImportPage,
});

function loadSavedCalibration(): GridCalibration {
  if (typeof window === "undefined") return DEFAULT_GRID_CALIBRATION;
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return DEFAULT_GRID_CALIBRATION;
    return {
      ...DEFAULT_GRID_CALIBRATION,
      ...(JSON.parse(raw) as Partial<GridCalibration>),
    };
  } catch {
    return DEFAULT_GRID_CALIBRATION;
  }
}

function ImportPage() {
  const { game: searchGame } = Route.useSearch();
  const [storedGame, setStoredGame] = useState<GameSlug | "all">("all");

  useEffect(() => {
    const raw = window.localStorage.getItem(ACTIVE_GAME_STORAGE_KEY);
    setStoredGame(isGameSlug(raw) ? raw : "all");
  }, [searchGame]);

  const activeGame: GameSlug | "all" = searchGame ?? storedGame;

  return (
    <main className="container max-w-4xl py-8 flex flex-col gap-6">
      <Tabs defaultValue="manual" className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <h1>Import Cards</h1>
              <p className="text-sm text-muted-foreground">
                Upload 9-pocket binder page scans or add individual cards
                manually.
              </p>
            </div>

            <TabsList>
              <TabsTrigger value="batch">Batch 3×3</TabsTrigger>
              <TabsTrigger value="manual">Manual Entry</TabsTrigger>
            </TabsList>
          </div>
        </div>

        <TabsContent value="manual">
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Manual Card Entry</CardTitle>
            </CardHeader>
            <CardContent>
              <ManualCardForm />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="batch">
          <MultiGameBatchImport activeGame={activeGame} />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function MultiGameBatchImport({ activeGame }: { activeGame: GameSlug | "all" }) {
  const queryClient = useQueryClient();
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<GameSlug | "">(
    activeGame === "all" ? "" : activeGame,
  );
  const [summary, setSummary] = useState<ImportSheetFolderSummary | null>(null);
  const [cropMode, setCropMode] = useState<"manual" | "vlm">("manual");
  const [calibration, setCalibration] =
    useState<GridCalibration>(loadSavedCalibration);
  const [presetSaved, setPresetSaved] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [committedCount, setCommittedCount] = useState<number | null>(null);

  useEffect(() => {
    setSelectedSlug(activeGame === "all" ? "" : activeGame);
  }, [activeGame]);

  const activeGameConfig =
    activeGame !== "all" ? getGameConfig(activeGame) : null;
  const chosenGame = selectedSlug ? getGameConfig(selectedSlug) : null;

  const blueprintCountQuery = useQuery({
    queryKey: ["blueprint-count", chosenGame?.ctGameId ?? null],
    enabled: chosenGame != null,
    queryFn: () =>
      getBlueprintCountForGameFn({ data: { gameId: chosenGame!.ctGameId } }),
  });

  const openBatchesQuery = useQuery({
    queryKey: ["open-batches", activeGameConfig?.ctGameId ?? "all"],
    queryFn: () =>
      listOpenBatchesFn({
        data: activeGameConfig
          ? { gameId: activeGameConfig.ctGameId }
          : undefined,
      }),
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

  const slotRects = useMemo(
    () => computeSlotPctRects(calibration),
    [calibration],
  );

  function updateCal<K extends keyof GridCalibration>(
    key: K,
    value: GridCalibration[K],
  ) {
    setPresetSaved(false);
    setCalibration((prev) => ({ ...prev, [key]: value }));
  }

  function savePreset() {
    window.localStorage.setItem(
      PRESET_STORAGE_KEY,
      JSON.stringify(calibration),
    );
    setPresetSaved(true);
  }

  async function handleStartImport() {
    if (!summary || summary.pages.length === 0 || !chosenGame) return;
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
      const batch = await createImportBatchFn({
        data: { gameId: chosenGame.ctGameId },
      });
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
  const selectedBatchId =
    activeBatchId && openBatches.some((b) => b.id === activeBatchId)
      ? activeBatchId
      : (openBatches[0]?.id ?? null);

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
                {activeGame === "all" && b.gameName && (
                  <Badge variant="outline" className="ml-1.5">
                    {b.gameName}
                  </Badge>
                )}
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
        <MultiGameStagingReview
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
          <CardTitle>1. Select Game &amp; Binder Folder (front/ &amp; back/)</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <Field>
              <FieldLabel>
                Game {activeGame === "all" ? "*" : ""}
              </FieldLabel>
              <Select
                items={GAME_LABELS}
                value={selectedSlug || undefined}
                onValueChange={(val) =>
                  setSelectedSlug((val as GameSlug) ?? "")
                }
                disabled={isUploading}
              >
                <SelectTrigger className="w-full bg-background">
                  <SelectValue placeholder="Select a game..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {CURATED_GAMES.map((g) => (
                      <SelectItem key={g.slug} value={g.slug}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({
                  webkitdirectory: "",
                  directory: "",
                } as Record<string, string>)}
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files
                    ? Array.from(e.target.files)
                    : [];
                  setSummary(
                    files.length > 0 ? pairImportSheetFiles(files) : null,
                  );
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
          </div>

          {chosenGame && blueprintCountQuery.data === 0 && (
            <Alert>
              <IconAlertTriangle />
              <AlertTitle>
                Catalogo {chosenGame.name} non sincronizzato (0 blueprint)
              </AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  Puoi comunque importare le scansioni, ma il matching automatico
                  richiede il catalogo sincronizzato.
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent("hmc:open-catalog-sync", {
                        detail: { gameSlug: chosenGame.slug },
                      }),
                    )
                  }
                >
                  Sincronizza catalogo
                </Button>
              </AlertDescription>
            </Alert>
          )}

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
                      max={
                        key.startsWith("margin")
                          ? 25
                          : key.startsWith("gutter")
                            ? 15
                            : 5
                      }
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
                    items={FLIP_MODE_LABELS}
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
                          {FLIP_MODE_LABELS.horizontal}
                        </SelectItem>
                        <SelectItem value="vertical">
                          {FLIP_MODE_LABELS.vertical}
                        </SelectItem>
                        <SelectItem value="none">
                          {FLIP_MODE_LABELS.none}
                        </SelectItem>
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
                    Batch{" "}
                    <code className="text-xs">{completedBatch.batchId}</code>:{" "}
                    {completedBatch.staged} StagedCard slots queued (
                    {completedBatch.skippedBlank} blank pockets skipped).
                  </AlertDescription>
                </Alert>
              )}

              <div className="pt-2">
                <Button
                  type="button"
                  disabled={isUploading || !chosenGame}
                  onClick={handleStartImport}
                >
                  <IconUpload data-icon="inline-start" />
                  {isUploading
                    ? "Slicing & Uploading..."
                    : chosenGame
                      ? `Start ${chosenGame.name} Import (${summary.pages.length} ${
                          summary.pages.length === 1 ? "page" : "pages"
                        })`
                      : "Select a Game to Import"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function MultiGameStagingReview({
  batchId,
  onCommitted,
  onDeleted,
}: {
  batchId: string;
  onCommitted: (committedCount: number) => void;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [page, setPage] = useState(1);
  const [zoomed, setZoomed] = useState<{ url: string; label: string } | null>(
    null,
  );
  const [relinkTarget, setRelinkTarget] = useState<StagedCardDetail | null>(
    null,
  );

  const batchQuery = useQuery({
    queryKey: ["import-batch", batchId, page],
    queryFn: () =>
      getBatchDetailFn({ data: { batchId, page, pageSize: STAGING_PAGE_SIZE } }),
    refetchInterval: (query) =>
      query.state.data?.batch.status === "processing" ? 2000 : false,
  });

  const batchGameId = batchQuery.data?.batch.gameId;
  const gameConfig =
    (batchGameId != null ? getGameConfigById(batchGameId) : undefined) ??
    getGameConfig("yugioh");

  const raritiesQuery = useQuery({
    queryKey: ["game-rarities", gameConfig.ctGameId],
    queryFn: () =>
      listRaritiesForGameFn({ data: { gameId: gameConfig.ctGameId } }),
    staleTime: 60_000,
  });

  function invalidateBatch(stagedCardId?: string) {
    if (stagedCardId) {
      queryClient.invalidateQueries({
        queryKey: ["staged-card", stagedCardId],
      });
    }
    queryClient.invalidateQueries({ queryKey: ["import-batch", batchId] });
    queryClient.invalidateQueries({ queryKey: ["open-batches"] });
  }

  const updateMutation = useMutation({
    mutationFn: (payload: {
      stagedCardId: string;
      detectedName?: string | null;
      detectedSetNumber?: string | null;
      detectedRarity?: string | null;
      detectedLanguage?: string | null;
      variant?: CardVariant;
      condition?: string;
      quantity?: number;
      matchedBlueprintId?: number | null;
    }) => updateStagedCardFn({ data: payload }),
    onSuccess: (_data, vars) => invalidateBatch(vars.stagedCardId),
  });

  const retryMutation = useMutation({
    mutationFn: (stagedCardId: string) =>
      retryStagedCardFn({ data: { stagedCardId } }),
    onSuccess: (_data, stagedCardId) => invalidateBatch(stagedCardId),
  });

  const discardMutation = useMutation({
    mutationFn: (stagedCardId: string) =>
      discardStagedCardFn({ data: { stagedCardId } }),
    onSuccess: (_data, stagedCardId) => {
      queryClient.removeQueries({ queryKey: ["staged-card", stagedCardId] });
      invalidateBatch();
    },
  });

  const commitMutation = useMutation({
    mutationFn: () => commitImportBatchFn({ data: { batchId } }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["cards"] });
      invalidateBatch();
      onCommitted(res.committedCount);
    },
  });

  const deleteBatchMutation = useMutation({
    mutationFn: () => deleteImportBatchFn({ data: { batchId } }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["import-batch", batchId] });
      queryClient.invalidateQueries({ queryKey: ["open-batches"] });
      onDeleted();
    },
  });

  const detail = batchQuery.data;
  const items = detail?.items ?? [];

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 220,
    overscan: 3,
  });

  useEffect(() => {
    if (detail && page > detail.totalPages) {
      setPage(detail.totalPages);
    }
  }, [detail, page]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [page]);

  if (!detail) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          Loading batch {batchId}...
        </CardContent>
      </Card>
    );
  }

  const { batch, totalCount, totalPages, blockingCount } = detail;
  const canCommit =
    totalCount > 0 &&
    blockingCount === 0 &&
    batch.status !== "completed" &&
    !commitMutation.isPending;

  const actionError =
    updateMutation.error ??
    retryMutation.error ??
    discardMutation.error ??
    commitMutation.error ??
    deleteBatchMutation.error;

  const rarities = raritiesQuery.data ?? [...gameConfig.fallbackRarities];

  return (
    <Card>
      <CardHeader className="border-b border-border pb-4 flex flex-wrap flex-row items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Staging Review</CardTitle>
            <Badge variant="outline">{gameConfig.name}</Badge>
            <Badge
              variant={batch.status === "processing" ? "secondary" : "default"}
            >
              {batch.status}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Processed <span className="num">{batch.processedCount}</span> /{" "}
            <span className="num">{batch.totalExpected}</span> slots
            {blockingCount > 0 &&
              ` · ${blockingCount} pending/error blocking commit`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={deleteBatchMutation.isPending || commitMutation.isPending}
            onClick={() => deleteBatchMutation.mutate()}
          >
            <IconTrash data-icon="inline-start" />
            {deleteBatchMutation.isPending ? "Deleting..." : "Delete Batch"}
          </Button>
          <Button
            type="button"
            disabled={!canCommit || deleteBatchMutation.isPending}
            onClick={() => commitMutation.mutate()}
          >
            <IconCheck data-icon="inline-start" />
            {commitMutation.isPending
              ? "Committing..."
              : `Commit Batch (${totalCount})`}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 pt-4">
        {actionError && (
          <Alert variant="destructive">
            <IconAlertCircle />
            <AlertDescription>{actionError.message}</AlertDescription>
          </Alert>
        )}

        {totalCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            No StagedCard entries remaining in this batch.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Showing{" "}
                <strong className="text-foreground num">
                  {(detail.page - 1) * detail.pageSize + 1}–
                  {Math.min(detail.page * detail.pageSize, totalCount)}
                </strong>{" "}
                of <strong className="text-foreground num">{totalCount}</strong>
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={detail.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <IconChevronLeft data-icon="inline-start" />
                    Prev
                  </Button>
                  <span className="num">
                    Page {detail.page} / {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={detail.page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                    <IconChevronRight data-icon="inline-end" />
                  </Button>
                </div>
              )}
            </div>

            <div
              ref={scrollRef}
              className="h-[68vh] overflow-y-auto border border-border p-3"
            >
              <div
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                  width: "100%",
                  position: "relative",
                }}
              >
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const stub = items[virtualRow.index];
                  if (!stub) return null;
                  return (
                    <div
                      key={stub.id}
                      data-index={virtualRow.index}
                      ref={virtualizer.measureElement}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className="pb-3"
                    >
                      <VirtualizedStagedCardSlot
                        stub={stub}
                        rarities={rarities}
                        supportedLanguages={gameConfig.supportedLanguages}
                        allowedVariants={gameConfig.variants}
                        defaultLanguage={gameConfig.defaultLanguage}
                        busy={
                          updateMutation.isPending ||
                          retryMutation.isPending ||
                          discardMutation.isPending
                        }
                        onZoom={(url, label) => setZoomed({ url, label })}
                        onSave={(patch) =>
                          updateMutation.mutate({
                            stagedCardId: stub.id,
                            ...patch,
                          })
                        }
                        onRetry={() => retryMutation.mutate(stub.id)}
                        onDiscard={() => discardMutation.mutate(stub.id)}
                        onOpenRelink={(fullItem) => setRelinkTarget(fullItem)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </CardContent>

      <Dialog
        open={Boolean(zoomed)}
        onOpenChange={(open) => {
          if (!open) setZoomed(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{zoomed?.label ?? "StagedCard Scan"}</DialogTitle>
          </DialogHeader>
          {zoomed && (
            <div className="flex justify-center">
              <img
                src={zoomed.url}
                alt={zoomed.label}
                className="max-h-[75vh] object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(relinkTarget)}
        onOpenChange={(open) => {
          if (!open) setRelinkTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Select {gameConfig.name} Blueprint
            </DialogTitle>
          </DialogHeader>
          {relinkTarget && (
            <div className="flex flex-col gap-3">
              <ScopedBlueprintSearchBox
                gameId={gameConfig.ctGameId}
                initialQuery={
                  relinkTarget.detectedSetNumber ||
                  relinkTarget.detectedName ||
                  ""
                }
                onSelect={(bp) => {
                  updateMutation.mutate(
                    {
                      stagedCardId: relinkTarget.id,
                      matchedBlueprintId: bp.id,
                      detectedRarity: bp.rarity || relinkTarget.detectedRarity,
                    },
                    { onSuccess: () => setRelinkTarget(null) },
                  );
                }}
              />
              {relinkTarget.matchedBlueprintId != null && (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updateMutation.mutate(
                        {
                          stagedCardId: relinkTarget.id,
                          matchedBlueprintId: null,
                        },
                        { onSuccess: () => setRelinkTarget(null) },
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
    </Card>
  );
}

function ScopedBlueprintSearchBox({
  gameId,
  initialQuery = "",
  onSelect,
}: {
  gameId: number;
  initialQuery?: string;
  onSelect: (blueprint: BlueprintSearchResult) => void;
}) {
  const [searchTerm, setSearchTerm] = useState(initialQuery);
  const debouncedQuery = useDebouncedValue(searchTerm, 200).trim();

  const blueprintQuery = useQuery({
    queryKey: ["staging-blueprint-relink", gameId, debouncedQuery],
    enabled: debouncedQuery.length >= 1,
    queryFn: () =>
      searchBlueprintsFn({
        data: { q: debouncedQuery, limit: 45, gameId },
      }),
  });

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <IconSearch className="size-4 text-muted-foreground pointer-events-none absolute left-2.5 top-2" />
        <Input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search by card name or collector number..."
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
                onSelect(bp);
                setSearchTerm("");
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
        debouncedQuery.length >= 1 && (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            No matching blueprints.
          </p>
        )}
    </div>
  );
}

interface StagedCardRowPatch {
  detectedName: string | null;
  detectedSetNumber: string | null;
  detectedRarity: string | null;
  detectedLanguage: string | null;
  variant: CardVariant;
  condition: string;
  quantity: number;
  matchedBlueprintId?: number | null;
}

function VirtualizedStagedCardSlot({
  stub,
  rarities,
  supportedLanguages,
  allowedVariants,
  defaultLanguage,
  busy,
  onZoom,
  onSave,
  onRetry,
  onDiscard,
  onOpenRelink,
}: {
  stub: StagedCardStub;
  rarities: readonly string[];
  supportedLanguages: readonly string[];
  allowedVariants: readonly CardVariant[];
  defaultLanguage: string;
  busy: boolean;
  onZoom: (url: string, label: string) => void;
  onSave: (patch: StagedCardRowPatch) => void;
  onRetry: () => void;
  onDiscard: () => void;
  onOpenRelink: (item: StagedCardDetail) => void;
}) {
  const detailQuery = useQuery({
    queryKey: ["staged-card", stub.id, stub.aiStatus],
    queryFn: () => getStagedCardDetailFn({ data: { stagedCardId: stub.id } }),
    staleTime: 30_000,
  });

  if (detailQuery.isLoading || !detailQuery.data) {
    return (
      <div className="border border-border p-3 flex gap-4 bg-background">
        <Skeleton className="h-28 w-20 shrink-0" />
        <div className="flex-1 flex flex-col gap-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-7 w-24" />
        </div>
      </div>
    );
  }

  return (
    <StagedCardRow
      item={detailQuery.data}
      rarities={rarities}
      supportedLanguages={supportedLanguages}
      allowedVariants={allowedVariants}
      defaultLanguage={defaultLanguage}
      busy={busy}
      onZoom={onZoom}
      onSave={onSave}
      onRetry={onRetry}
      onDiscard={onDiscard}
      onOpenRelink={() => onOpenRelink(detailQuery.data!)}
    />
  );
}

function StagedCardRow({
  item,
  rarities,
  supportedLanguages,
  allowedVariants,
  defaultLanguage,
  busy,
  onZoom,
  onSave,
  onRetry,
  onDiscard,
  onOpenRelink,
}: {
  item: StagedCardDetail;
  rarities: readonly string[];
  supportedLanguages: readonly string[];
  allowedVariants: readonly CardVariant[];
  defaultLanguage: string;
  busy: boolean;
  onZoom: (url: string, label: string) => void;
  onSave: (patch: StagedCardRowPatch) => void;
  onRetry: () => void;
  onDiscard: () => void;
  onOpenRelink: () => void;
}) {
  const initialLang = item.detectedLanguage ?? defaultLanguage;
  const initialVariant = item.variant ?? DEFAULT_CARD_VARIANT;
  const [name, setName] = useState(item.detectedName ?? "");
  const [setNumber, setSetNumber] = useState(item.detectedSetNumber ?? "");
  const [rarity, setRarity] = useState(item.detectedRarity ?? "");
  const [language, setLanguage] = useState(initialLang);
  const [variant, setVariant] = useState<CardVariant>(initialVariant);
  const [condition, setCondition] = useState(item.condition);
  const [quantity, setQuantity] = useState(item.quantity);

  useEffect(() => {
    setName(item.detectedName ?? "");
    setSetNumber(item.detectedSetNumber ?? "");
    setRarity(item.detectedRarity ?? "");
    setLanguage(item.detectedLanguage ?? defaultLanguage);
    setVariant(item.variant ?? DEFAULT_CARD_VARIANT);
    setCondition(item.condition);
    setQuantity(item.quantity);
  }, [
    item.detectedName,
    item.detectedSetNumber,
    item.detectedRarity,
    item.detectedLanguage,
    item.variant,
    item.condition,
    item.quantity,
    defaultLanguage,
  ]);

  const isDirty =
    name !== (item.detectedName ?? "") ||
    setNumber !== (item.detectedSetNumber ?? "") ||
    rarity !== (item.detectedRarity ?? "") ||
    language !== initialLang ||
    variant !== initialVariant ||
    condition !== item.condition ||
    quantity !== item.quantity;

  const hasMultiRarity = item.candidates.length > 1;
  const showVariant = allowedVariants.length > 1;

  const rarityOptions = useMemo(() => {
    const list = [...rarities];
    if (rarity && !list.includes(rarity)) {
      list.unshift(rarity);
    }
    return list;
  }, [rarities, rarity]);

  const languageOptions = useMemo(
    () =>
      supportedLanguages.map((code) => ({
        code,
        label: LANGUAGE_LABEL_MAP.get(code) ?? code.toUpperCase(),
      })),
    [supportedLanguages],
  );

  const languageItems = useMemo(
    () =>
      Object.fromEntries(languageOptions.map((l) => [l.code, l.label])) as Record<
        string,
        string
      >,
    [languageOptions],
  );

  return (
    <div className="border border-border p-3 flex flex-col md:flex-row gap-4 bg-background">
      <div className="flex gap-2 shrink-0">
        {item.frontUrl && (
          <button
            type="button"
            onClick={() =>
              onZoom(
                item.frontUrl!,
                `${item.sourceFilename} #${item.slotIndex + 1} (Front)`,
              )
            }
            className="h-28 w-20 border border-border bg-muted overflow-hidden"
          >
            <img
              src={item.frontUrl}
              alt="Front"
              className="h-full w-full object-cover"
            />
          </button>
        )}
        {item.backUrl && (
          <button
            type="button"
            onClick={() =>
              onZoom(
                item.backUrl!,
                `${item.sourceFilename} #${item.slotIndex + 1} (Back)`,
              )
            }
            className="h-28 w-20 border border-border bg-muted overflow-hidden"
          >
            <img
              src={item.backUrl}
              alt="Back"
              className="h-full w-full object-cover"
            />
          </button>
        )}
      </div>

      <div className="flex-1 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono text-muted-foreground">
              {item.sourceFilename} #{item.slotIndex + 1}
            </span>
            <Badge
              variant={
                item.aiStatus === "error"
                  ? "destructive"
                  : item.aiStatus === "pending"
                    ? "secondary"
                    : "outline"
              }
            >
              {item.aiStatus}
            </Badge>
            {hasMultiRarity && (
              <Badge variant="secondary">
                Disambiguate ({item.candidates.length} rarities)
              </Badge>
            )}
            {item.matchedBlueprint ? (
              <span className="text-emerald-700 dark:text-emerald-400">
                Linked: {item.matchedBlueprint.nameEn} (
                {item.matchedBlueprint.expansionCode.toUpperCase()}-
                {item.matchedBlueprint.collectorNumber} ·{" "}
                {item.matchedBlueprint.rarity})
              </span>
            ) : (
              item.aiStatus === "done" && (
                <span className="text-amber-700 dark:text-amber-400">
                  No Blueprint linked
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-2">
            {item.aiStatus === "error" && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={busy}
                onClick={onRetry}
              >
                <IconRefresh data-icon="inline-start" />
                Retry VLM
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={onOpenRelink}
            >
              <IconLink data-icon="inline-start" />
              Blueprint
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="xs"
              disabled={busy}
              onClick={onDiscard}
            >
              <IconTrash data-icon="inline-start" />
              Discard
            </Button>
          </div>
        </div>

        {hasMultiRarity && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">
              Quick rarity:
            </span>
            {item.candidates.map((cand) => (
              <Button
                key={cand.id}
                type="button"
                size="xs"
                variant={
                  item.matchedBlueprintId === cand.id ? "default" : "outline"
                }
                onClick={() =>
                  onSave({
                    detectedName: name || null,
                    detectedSetNumber: setNumber || null,
                    detectedRarity: cand.rarity || null,
                    detectedLanguage: language || null,
                    variant,
                    condition,
                    quantity,
                    matchedBlueprintId: cand.id,
                  })
                }
              >
                {cand.rarity || cand.collectorNumber}
              </Button>
            ))}
          </div>
        )}

        <div
          className={`grid grid-cols-2 ${showVariant ? "sm:grid-cols-7" : "sm:grid-cols-6"} gap-2`}
        >
          <Field className="col-span-2">
            <FieldLabel className="text-[11px] text-muted-foreground">
              Name
            </FieldLabel>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Card name"
            />
          </Field>
          <Field>
            <FieldLabel className="text-[11px] text-muted-foreground">
              Set #
            </FieldLabel>
            <Input
              value={setNumber}
              onChange={(e) => setSetNumber(e.target.value)}
              placeholder="Set number"
            />
          </Field>
          <Field>
            <FieldLabel className="text-[11px] text-muted-foreground">
              Rarity
            </FieldLabel>
            <Select
              value={rarity || undefined}
              onValueChange={(val) => setRarity(val ?? rarity)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select rarity" />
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
          {showVariant && (
            <Field>
              <FieldLabel className="text-[11px] text-muted-foreground">
                Variant
              </FieldLabel>
              <Select
                items={VARIANT_LABELS}
                value={variant}
                onValueChange={(val) =>
                  setVariant((val as CardVariant) ?? variant)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {allowedVariants.map((v) => (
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
            <FieldLabel className="text-[11px] text-muted-foreground">
              Language
            </FieldLabel>
            <Select
              items={languageItems}
              value={language}
              onValueChange={(val) => setLanguage(val ?? language)}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {languageOptions.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel className="text-[11px] text-muted-foreground">
              Condition
            </FieldLabel>
            <ConditionSelect value={condition} onChange={setCondition} />
          </Field>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">Qty:</span>
            <Input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
              className="w-20"
            />
          </div>
          {isDirty && (
            <Button
              type="button"
              size="xs"
              disabled={busy}
              onClick={() =>
                onSave({
                  detectedName: name || null,
                  detectedSetNumber: setNumber || null,
                  detectedRarity: rarity || null,
                  detectedLanguage: language || null,
                  variant,
                  condition,
                  quantity,
                })
              }
            >
              Save Changes
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
