import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { expectFormData, readOptionalFileBuffer } from "~/lib/api/form-data";
import { DEFAULT_GAME_ID } from "~/lib/card-constants";
import { CARD_VARIANTS } from "~/lib/games";
import { DEFAULT_GRID_CALIBRATION } from "~/lib/import-sheet-grid";
import {
  countBlueprintsForGame,
  listRaritiesForGame,
  searchBlueprints,
} from "~/server/blueprints";
import {
  commitImportBatch,
  createImportBatch,
  deleteImportBatch,
  discardStagedCard,
  enqueueBatchVlmProcessing,
  getImportBatchDetail,
  getStagedCardDetail,
  ingestImportSheet,
  listOpenImportBatches,
  retryStagedCardVlm,
  STAGING_PAGE_SIZE,
  updateStagedCard,
} from "~/server/import-batch";

const GridCalibrationSchema = z.object({
  marginTop: z.number().min(0).max(25),
  marginBottom: z.number().min(0).max(25),
  marginLeft: z.number().min(0).max(25),
  marginRight: z.number().min(0).max(25),
  gutterX: z.number().min(0).max(15),
  gutterY: z.number().min(0).max(15),
  padding: z.number().min(-3).max(5),
  flipMode: z.enum(["horizontal", "vertical", "none"]),
});

export const createImportBatchFn = createServerFn({ method: "POST" })
  .validator(
    z
      .object({
        gameId: z.number().int().positive().optional(),
      })
      .optional(),
  )
  .handler(async ({ data }) =>
    createImportBatch(data?.gameId ?? DEFAULT_GAME_ID),
  );

export const ingestImportSheetFn = createServerFn({ method: "POST" })
  .validator(expectFormData)
  .handler(async ({ data: formData }) => {
    const batchId = z.string().uuid().parse(formData.get("batchId"));
    const filename = z.string().min(1).parse(formData.get("filename"));
    const rawCal = formData.get("calibration");
    const calibration =
      typeof rawCal === "string" && rawCal.trim() !== ""
        ? GridCalibrationSchema.parse(JSON.parse(rawCal))
        : DEFAULT_GRID_CALIBRATION;
    const cropMode = formData.get("cropMode") === "vlm" ? "vlm" : "manual";

    const [frontBuffer, backBuffer] = await Promise.all([
      readOptionalFileBuffer(formData.get("front")),
      readOptionalFileBuffer(formData.get("back")),
    ]);

    if (!frontBuffer) {
      throw new Error("Front ImportSheet image is required");
    }

    return ingestImportSheet({
      batchId,
      filename,
      frontBuffer,
      backBuffer,
      calibration,
      cropMode,
    });
  });

export const startBatchProcessingFn = createServerFn({ method: "POST" })
  .validator(z.object({ batchId: z.uuid() }))
  .handler(async ({ data }) => enqueueBatchVlmProcessing(data.batchId));

export const listOpenBatchesFn = createServerFn({ method: "GET" })
  .validator(
    z
      .object({
        gameId: z.number().int().positive().optional(),
      })
      .optional(),
  )
  .handler(async ({ data }) => listOpenImportBatches(data?.gameId));

export const getBlueprintCountForGameFn = createServerFn({ method: "GET" })
  .validator(z.object({ gameId: z.number().int().positive() }))
  .handler(async ({ data }) => countBlueprintsForGame(data.gameId));

export const listRaritiesForGameFn = createServerFn({ method: "GET" })
  .validator(z.object({ gameId: z.number().int().positive() }))
  .handler(async ({ data }) => listRaritiesForGame(data.gameId));

export const searchBlueprintsFn = createServerFn({ method: "GET" })
  .validator(
    z.object({
      q: z.string(),
      limit: z.number().int().min(1).max(50).optional(),
      gameId: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ data }) =>
    searchBlueprints(data.q, data.limit ?? 15, data.gameId),
  );

export const getBatchDetailFn = createServerFn({ method: "GET" })
  .validator(
    z.object({
      batchId: z.uuid(),
      page: z.number().int().min(1).optional(),
      pageSize: z.number().int().min(1).max(100).optional(),
    }),
  )
  .handler(async ({ data }) =>
    getImportBatchDetail(
      data.batchId,
      data.page ?? 1,
      data.pageSize ?? STAGING_PAGE_SIZE,
    ),
  );

export const getStagedCardDetailFn = createServerFn({ method: "GET" })
  .validator(z.object({ stagedCardId: z.uuid() }))
  .handler(async ({ data }) => getStagedCardDetail(data.stagedCardId));

export const updateStagedCardFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      stagedCardId: z.uuid(),
      detectedName: z.string().nullable().optional(),
      detectedSetNumber: z.string().nullable().optional(),
      detectedRarity: z.string().nullable().optional(),
      detectedLanguage: z.string().nullable().optional(),
      variant: z.enum(CARD_VARIANTS).optional(),
      condition: z.string().optional(),
      quantity: z.number().int().positive().optional(),
      matchedBlueprintId: z.number().int().positive().nullable().optional(),
    }),
  )
  .handler(async ({ data: { stagedCardId, ...patch } }) =>
    updateStagedCard(stagedCardId, patch),
  );

export const retryStagedCardFn = createServerFn({ method: "POST" })
  .validator(z.object({ stagedCardId: z.uuid() }))
  .handler(async ({ data }) => {
    await retryStagedCardVlm(data.stagedCardId);
    return { ok: true };
  });

export const discardStagedCardFn = createServerFn({ method: "POST" })
  .validator(z.object({ stagedCardId: z.uuid() }))
  .handler(async ({ data }) => discardStagedCard(data.stagedCardId));

export const commitImportBatchFn = createServerFn({ method: "POST" })
  .validator(z.object({ batchId: z.uuid() }))
  .handler(async ({ data }) => commitImportBatch(data.batchId));

export const deleteImportBatchFn = createServerFn({ method: "POST" })
  .validator(z.object({ batchId: z.uuid() }))
  .handler(async ({ data }) => deleteImportBatch(data.batchId));
