import { IconAlertCircle, IconCheck, IconRefresh } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "~/components/ui/button";
import type { CatalogSyncResult } from "~/server/catalog";
import redaxios from "redaxios";

export function CatalogSyncButton() {
  const mutation = useMutation({
    mutationFn: async () => {
      const res = await redaxios.post<CatalogSyncResult>("/api/catalog/sync");
      if (res.status !== 201) {
        const message =
          (res.data as unknown as { error: string }).error ??
          "Catalog sync failed";
        throw new Error(message);
      }
      return res.data;
    },
  });

  return (
    <div className="flex items-center gap-2">
      {mutation.isSuccess && (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
          <IconCheck className="size-3.5" />
          Synced {mutation.data.blueprintsUpserted.toLocaleString()} blueprints
          ({mutation.data.expansionsProcessed} expansions)
        </span>
      )}
      {mutation.isError && (
        <span className="inline-flex items-center gap-1 text-xs text-destructive">
          <IconAlertCircle className="size-3.5" />
          {mutation.error.message}
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        <IconRefresh className={mutation.isPending ? "animate-spin" : ""} />
        {mutation.isPending
          ? "Syncing Catalog..."
          : "Update CardTrader Catalog"}
      </Button>
    </div>
  );
}
