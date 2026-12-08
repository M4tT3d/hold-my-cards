import { createFileRoute } from "@tanstack/react-router";
import {
  syncCardTraderCatalog,
  type CatalogSyncResult,
} from "~/server/catalog";

let inFlightSync: Promise<CatalogSyncResult> | null = null;

export const Route = createFileRoute("/api/catalog/sync")({
  server: {
    handlers: {
      POST: async () => {
        try {
          if (!inFlightSync) {
            inFlightSync = syncCardTraderCatalog().finally(() => {
              inFlightSync = null;
            });
          }
          const result = await inFlightSync;
          return Response.json(result, {
            status: 201,
          });
        } catch (err) {
          console.error("Catalog sync failed:", err);
          const message =
            err instanceof Error ? err.message : "Catalog sync failed";
          return Response.json({ error: message }, { status: 500 });
        }
      },
    },
  },
});
