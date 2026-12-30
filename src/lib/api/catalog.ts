import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { GAME_SLUGS } from "~/lib/games";
import { getCatalogSyncStatus, startCatalogSync } from "~/server/catalog";

export const startCatalogSyncFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      gameSlug: z.enum(GAME_SLUGS),
      mode: z.enum(["incremental", "full"]).optional(),
    }),
  )
  .handler(async ({ data }) =>
    startCatalogSync(data.gameSlug, { mode: data.mode }),
  );

export const getCatalogSyncStatusFn = createServerFn({ method: "GET" }).handler(
  async () => getCatalogSyncStatus(),
);
