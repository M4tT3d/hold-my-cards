import { IconAlertCircle, IconCheck, IconRefresh } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { syncCatalogFn } from "~/lib/api/catalog";

export function CatalogSyncButton() {
  const mutation = useMutation({
    mutationFn: () => syncCatalogFn(),
  });

  return (
    <div className="flex items-center gap-2">
      {mutation.isSuccess && (
        <Badge variant="secondary">
          <IconCheck data-icon="inline-start" />
          Synced {mutation.data.blueprintsUpserted.toLocaleString()} blueprints (
          {mutation.data.expansionsProcessed} expansions)
        </Badge>
      )}
      {mutation.isError && (
        <Badge variant="destructive">
          <IconAlertCircle data-icon="inline-start" />
          {mutation.error.message}
        </Badge>
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        {mutation.isPending ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <IconRefresh data-icon="inline-start" />
        )}
        {mutation.isPending
          ? "Syncing Catalog..."
          : "Update CardTrader Catalog"}
      </Button>
    </div>
  );
}
