import {
  IconAlertCircle,
  IconCheck,
  IconDatabase,
  IconRefresh,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import {
  getCatalogSyncStatusFn,
  startCatalogSyncFn,
} from "~/lib/api/catalog";
import type { GameSlug } from "~/lib/games";
import type { SyncMode } from "~/server/catalog";

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return "Mai sincronizzato";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Mai sincronizzato";
  return date.toLocaleString("it-IT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CatalogSyncButton() {
  const [open, setOpen] = useState(false);
  const [focusedSlug, setFocusedSlug] = useState<GameSlug | null>(null);
  const queryClient = useQueryClient();
  const wasRunningRef = useRef(false);

  const statusQuery = useQuery({
    queryKey: ["catalog-sync-status"],
    queryFn: () => getCatalogSyncStatusFn(),
    refetchInterval: (query) =>
      query.state.data?.some((g) => g.job?.status === "running") ? 1500 : false,
  });

  const games = statusQuery.data ?? [];
  const runningCount = games.filter((g) => g.job?.status === "running").length;
  const isAnyRunning = runningCount > 0;

  useEffect(() => {
    if (wasRunningRef.current && !isAnyRunning) {
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["blueprints"] });
    }
    wasRunningRef.current = isAnyRunning;
  }, [isAnyRunning, queryClient]);

  useEffect(() => {
    const onOpenSync = (event: Event) => {
      const detail = (event as CustomEvent<{ gameSlug?: GameSlug }>).detail;
      setFocusedSlug(detail?.gameSlug ?? null);
      setOpen(true);
      void statusQuery.refetch();
    };
    window.addEventListener("hmc:open-catalog-sync", onOpenSync);
    return () =>
      window.removeEventListener("hmc:open-catalog-sync", onOpenSync);
  }, [statusQuery]);

  const startMutation = useMutation({
    mutationFn: (vars: { gameSlug: GameSlug; mode?: SyncMode }) =>
      startCatalogSyncFn({ data: vars }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["catalog-sync-status"],
      });
    },
  });

  const triggerLabel = isAnyRunning
    ? `Sincronizzazione catalogo in corso (${runningCount})`
    : "Sincronizza cataloghi CardTrader";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            title={triggerLabel}
            aria-label={triggerLabel}
            className="relative"
          />
        }
      >
        {isAnyRunning ? (
          <Spinner />
        ) : (
          <IconRefresh className="size-4" />
        )}
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IconDatabase className="size-4" />
            Cataloghi CardTrader
          </DialogTitle>
          <DialogDescription>
            Sincronizza i blueprint per gioco. La modalità incrementale esporta
            solo le nuove espansioni.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {games.map((game) => {
            const job = game.job;
            const isRunning = job?.status === "running";
            const isHighlighted = focusedSlug === game.slug;
            const progressPct =
              isRunning && job.totalExpansions > 0
                ? Math.min(
                    100,
                    Math.round(
                      (job.expansionIndex / job.totalExpansions) * 100,
                    ),
                  )
                : 0;

            return (
              <div
                key={game.slug}
                className={`rounded-lg border p-3 transition-colors ${
                  isHighlighted ? "border-primary bg-accent/30" : "border-border"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{game.name}</span>
                      <Badge variant="secondary" className="text-[11px]">
                        {game.blueprintCount.toLocaleString("it-IT")} blueprint
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Ultimo sync: {formatSyncTimestamp(game.lastSyncedAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {game.blueprintCount > 0 && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={isRunning || startMutation.isPending}
                        onClick={() =>
                          startMutation.mutate({
                            gameSlug: game.slug,
                            mode: "full",
                          })
                        }
                      >
                        Sync completo
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      disabled={isRunning || startMutation.isPending}
                      onClick={() =>
                        startMutation.mutate({
                          gameSlug: game.slug,
                          mode:
                            game.blueprintCount > 0 ? "incremental" : "full",
                        })
                      }
                    >
                      {isRunning ? (
                        <>
                          <Spinner data-icon="inline-start" />
                          In corso…
                        </>
                      ) : (
                        <>
                          <IconRefresh data-icon="inline-start" />
                          {game.blueprintCount > 0 ? "Aggiorna" : "Sincronizza"}
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {isRunning && (
                  <div className="mt-2.5 space-y-1">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {job.totalExpansions > 0
                          ? `Espansione ${job.expansionIndex}/${job.totalExpansions}${job.expansionCode ? ` (${job.expansionCode})` : ""}`
                          : "Preparazione espansioni…"}
                      </span>
                      <span>
                        {job.blueprintsUpserted.toLocaleString("it-IT")} upserted
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {job?.status === "completed" && !isRunning && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <IconCheck className="size-3.5 shrink-0" />
                    Completato ({job.mode}):{" "}
                    {job.blueprintsUpserted.toLocaleString("it-IT")} blueprint
                  </p>
                )}

                {job?.status === "error" && !isRunning && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-destructive">
                    <IconAlertCircle className="size-3.5 shrink-0" />
                    {job.error || "Sincronizzazione fallita"}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
