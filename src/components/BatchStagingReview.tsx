import {
  IconAlertCircle,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconLink,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, useState } from "react";
import { BlueprintSearchBox } from "~/components/BlueprintSearchBox";
import {
  ConditionSelect,
  LanguageSelect,
  RaritySelect,
} from "~/components/CardCopyControls";
import { Alert, AlertDescription } from "~/components/ui/alert";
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
import { Skeleton } from "~/components/ui/skeleton";
import {
  commitImportBatchFn,
  deleteImportBatchFn,
  discardStagedCardFn,
  getBatchDetailFn,
  getStagedCardDetailFn,
  retryStagedCardFn,
  updateStagedCardFn,
} from "~/lib/api/import";
import type { StagedCardDetail, StagedCardStub } from "~/server/import-batch";

const PAGE_SIZE = 100;

interface BatchStagingReviewProps {
  batchId: string;
  onCommitted: (committedCount: number) => void;
  onDeleted: () => void;
}

export function BatchStagingReview({
  batchId,
  onCommitted,
  onDeleted,
}: BatchStagingReviewProps) {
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
    queryFn: () => getBatchDetailFn({ data: { batchId, page, pageSize: PAGE_SIZE } }),
    refetchInterval: (query) =>
      query.state.data?.batch.status === "processing" ? 2000 : false,
  });

  function invalidateBatch(stagedCardId?: string) {
    if (stagedCardId) {
      queryClient.invalidateQueries({ queryKey: ["staged-card", stagedCardId] });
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

  return (
    <Card>
      <CardHeader className="border-b border-border pb-4 flex flex-wrap flex-row items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <CardTitle>Staging Review</CardTitle>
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
            <DialogTitle>Select CardTrader Blueprint</DialogTitle>
          </DialogHeader>
          {relinkTarget && (
            <div className="flex flex-col gap-3">
              <BlueprintSearchBox
                initialQuery={
                  relinkTarget.detectedSetNumber ||
                  relinkTarget.detectedName ||
                  ""
                }
                queryKeyPrefix="staging-blueprint-relink"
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

function VirtualizedStagedCardSlot({
  stub,
  busy,
  onZoom,
  onSave,
  onRetry,
  onDiscard,
  onOpenRelink,
}: {
  stub: StagedCardStub;
  busy: boolean;
  onZoom: (url: string, label: string) => void;
  onSave: (patch: {
    detectedName: string | null;
    detectedSetNumber: string | null;
    detectedRarity: string | null;
    detectedLanguage: string | null;
    condition: string;
    quantity: number;
    matchedBlueprintId?: number | null;
  }) => void;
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
  busy,
  onZoom,
  onSave,
  onRetry,
  onDiscard,
  onOpenRelink,
}: {
  item: StagedCardDetail;
  busy: boolean;
  onZoom: (url: string, label: string) => void;
  onSave: (patch: {
    detectedName: string | null;
    detectedSetNumber: string | null;
    detectedRarity: string | null;
    detectedLanguage: string | null;
    condition: string;
    quantity: number;
    matchedBlueprintId?: number | null;
  }) => void;
  onRetry: () => void;
  onDiscard: () => void;
  onOpenRelink: () => void;
}) {
  const [name, setName] = useState(item.detectedName ?? "");
  const [setNumber, setSetNumber] = useState(item.detectedSetNumber ?? "");
  const [rarity, setRarity] = useState(item.detectedRarity ?? "");
  const [language, setLanguage] = useState(item.detectedLanguage ?? "it");
  const [condition, setCondition] = useState(item.condition);
  const [quantity, setQuantity] = useState(item.quantity);

  useEffect(() => {
    setName(item.detectedName ?? "");
    setSetNumber(item.detectedSetNumber ?? "");
    setRarity(item.detectedRarity ?? "");
    setLanguage(item.detectedLanguage ?? "it");
    setCondition(item.condition);
    setQuantity(item.quantity);
  }, [
    item.detectedName,
    item.detectedSetNumber,
    item.detectedRarity,
    item.detectedLanguage,
    item.condition,
    item.quantity,
  ]);

  const isDirty =
    name !== (item.detectedName ?? "") ||
    setNumber !== (item.detectedSetNumber ?? "") ||
    rarity !== (item.detectedRarity ?? "") ||
    language !== (item.detectedLanguage ?? "it") ||
    condition !== item.condition ||
    quantity !== item.quantity;

  const hasMultiRarity = item.candidates.length > 1;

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

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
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
              placeholder="DR2-IT122"
            />
          </Field>
          <Field>
            <FieldLabel className="text-[11px] text-muted-foreground">
              Rarity
            </FieldLabel>
            <RaritySelect value={rarity} onChange={setRarity} />
          </Field>
          <Field>
            <FieldLabel className="text-[11px] text-muted-foreground">
              Language
            </FieldLabel>
            <LanguageSelect value={language} onChange={setLanguage} />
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
