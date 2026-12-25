import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DEFAULT_GRID_CALIBRATION } from "~/lib/binder-grid";
import { createImportBatch, ingestBinderPage } from "~/server/slicing";
import {
  commitImportBatch,
  deleteImportBatch,
  discardStagedCard,
  getImportBatchDetail,
  getStagedCardDetail,
  listOpenImportBatches,
  STAGING_PAGE_SIZE,
  updateStagedCard,
} from "~/server/staging";
import {
  enqueueBatchVlmProcessing,
  retryStagedCardVlm,
} from "~/server/vlm";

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

async function readFileBuffer(
  entry: FormDataEntryValue | null,
): Promise<Buffer | null> {
  if (!entry || typeof entry === "string" || entry.size === 0) return null;
  return Buffer.from(await entry.arrayBuffer());
}

export const createImportBatchFn = createServerFn({ method: "POST" }).handler(
  async () => createImportBatch(),
);

export const ingestBinderPageFn = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    if (!(data instanceof FormData)) {
      throw new Error("Expected FormData");
    }
    return data;
  })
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
      readFileBuffer(formData.get("front")),
      readFileBuffer(formData.get("back")),
    ]);

    if (!frontBuffer) {
      throw new Error("Front BinderPage image is required");
    }

    return ingestBinderPage({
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

export const listOpenBatchesFn = createServerFn({ method: "GET" }).handler(
  async () => listOpenImportBatches(),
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
