import { createServerFn } from "@tanstack/react-start";
import { syncCardTraderCatalog } from "~/server/catalog";

export const syncCatalogFn = createServerFn({ method: "POST" }).handler(
  async () => syncCardTraderCatalog(),
);
