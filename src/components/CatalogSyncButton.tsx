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

  const label = mutation.isPending
    ? "Syncing CardTrader catalog…"
    : mutation.isSuccess
      ? `Synced ${mutation.data.blueprintsUpserted.toLocaleString()} blueprints`
      : mutation.isError
        ? mutation.error.message
        : "Update CardTrader catalog";

  return (
    <div className="flex items-center gap-1.5">
      {mutation.isSuccess && (
        <Badge variant="secondary" className="hidden xl:inline-flex">
          <IconCheck data-icon="inline-start" />
          {mutation.data.blueprintsUpserted.toLocaleString()} blueprints
        </Badge>
      )}
      {mutation.isError && (
        <Badge variant="destructive" className="hidden xl:inline-flex">
          <IconAlertCircle data-icon="inline-start" />
          Sync failed
        </Badge>
      )}
      <Button
        variant="ghost"
        size="icon"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
        title={label}
        aria-label={label}
      >
        {mutation.isPending ? <Spinner /> : <IconRefresh className="size-4" />}
      </Button>
    </div>
  );
}
