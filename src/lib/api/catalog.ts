import { createServerFn } from "@tanstack/react-start";
import {
  syncCardTraderCatalog,
  type CatalogSyncResult,
} from "~/server/catalog";

let inFlightSync: Promise<CatalogSyncResult> | null = null;

export const syncCatalogFn = createServerFn({ method: "POST" }).handler(
  async () => {
    if (!inFlightSync) {
      inFlightSync = syncCardTraderCatalog().finally(() => {
        inFlightSync = null;
      });
    }
    return inFlightSync;
  },
);
