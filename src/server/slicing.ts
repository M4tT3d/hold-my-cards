import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "~/db";
import { importBatches, stagedCards } from "~/db/schema";
import {
  computeSlotRects,
  mapBackSlotIndex,
  type GridCalibration,
} from "~/lib/binder-grid";
import { detectPageSlotsWithSharp } from "~/server/card-detect";
import {
  defaultCardMediaStore,
  type CardMediaStore,
} from "~/server/card-media";

export type CropMode = "manual" | "vlm";

const BLANK_MAX_STDEV = 16;
const BLANK_WHITE_MEAN = 230;
const BLANK_BLACK_MEAN = 28;

export async function isSlotBlank(cropBuffer: Buffer): Promise<boolean> {
  const stats = await sharp(cropBuffer).stats();
  const rgb = stats.channels.slice(0, 3);
  if (rgb.length === 0) return true;

  const avgMean = rgb.reduce((sum, ch) => sum + ch.mean, 0) / rgb.length;
  const maxStdev = Math.max(...rgb.map((ch) => ch.stdev));

  return (
    maxStdev <= BLANK_MAX_STDEV &&
    (avgMean >= BLANK_WHITE_MEAN || avgMean <= BLANK_BLACK_MEAN)
  );
}

export async function createImportBatch() {
  const [batch] = await db
    .insert(importBatches)
    .values({
      status: "processing",
      totalExpected: 0,
      processedCount: 0,
    })
    .returning();
  return batch;
}

export interface IngestBinderPageResult {
  stagedCount: number;
  skippedBlankCount: number;
  stagedCardIds: string[];
}

async function prepareRotatedPage(
  buffer: Buffer,
  calibration: GridCalibration,
  cropMode: CropMode,
) {
  const rotated = await sharp(buffer)
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const autoRects =
    cropMode === "vlm"
      ? await detectPageSlotsWithSharp(
          rotated.data,
          rotated.info.width,
          rotated.info.height,
          calibration.padding,
        )
      : null;

  return {
    data: rotated.data,
    rects:
      autoRects ??
      computeSlotRects(rotated.info.width, rotated.info.height, calibration),
  };
}

async function extractSlotCrop(
  pageData: Buffer,
  rect: { left: number; top: number; width: number; height: number },
): Promise<Buffer> {
  return sharp(pageData).extract(rect).toBuffer();
}

export async function ingestBinderPage(
  params: {
    batchId: string;
    filename: string;
    frontBuffer: Buffer;
    backBuffer: Buffer | null;
    calibration: GridCalibration;
    cropMode?: CropMode;
  },
  mediaStore: CardMediaStore = defaultCardMediaStore,
): Promise<IngestBinderPageResult> {
  const cropMode = params.cropMode ?? "manual";
  const [batch] = await db
    .select({ id: importBatches.id })
    .from(importBatches)
    .where(eq(importBatches.id, params.batchId))
    .limit(1);

  if (!batch) {
    throw new Error(`ImportBatch ${params.batchId} not found`);
  }

  const frontPage = await prepareRotatedPage(
    params.frontBuffer,
    params.calibration,
    cropMode,
  );
  const backPage = params.backBuffer
    ? await prepareRotatedPage(params.backBuffer, params.calibration, cropMode)
    : null;

  const mediaTx = mediaStore.begin();
  const rowsToInsert: Array<{
    id: string;
    batchId: string;
    sourceFilename: string;
    slotIndex: number;
    frontS3Key: string;
    backS3Key: string | null;
    aiStatus: "pending";
  }> = [];

  let skippedBlankCount = 0;

  try {
    for (const frontRect of frontPage.rects) {
      const frontCrop = await extractSlotCrop(frontPage.data, frontRect);

      if (await isSlotBlank(frontCrop)) {
        skippedBlankCount++;
        continue;
      }

      const stagedCardId = crypto.randomUUID();
      const frontKey = await mediaTx.uploadStagingScan(
        params.batchId,
        stagedCardId,
        "front",
        frontCrop,
      );

      let backKey: string | null = null;
      if (backPage) {
        const backSlotIdx = mapBackSlotIndex(
          frontRect.slotIndex,
          params.calibration.flipMode,
        );
        const backCrop = await extractSlotCrop(
          backPage.data,
          backPage.rects[backSlotIdx],
        );
        backKey = await mediaTx.uploadStagingScan(
          params.batchId,
          stagedCardId,
          "back",
          backCrop,
        );
      }

      rowsToInsert.push({
        id: stagedCardId,
        batchId: params.batchId,
        sourceFilename: params.filename,
        slotIndex: frontRect.slotIndex,
        frontS3Key: frontKey,
        backS3Key: backKey,
        aiStatus: "pending",
      });
    }

    if (rowsToInsert.length > 0) {
      await db.transaction(async (tx) => {
        await tx.insert(stagedCards).values(rowsToInsert);
        await tx
          .update(importBatches)
          .set({
            totalExpected: sql`${importBatches.totalExpected} + ${rowsToInsert.length}`,
          })
          .where(eq(importBatches.id, params.batchId));
      });
    }

    await mediaTx.commit();

    return {
      stagedCount: rowsToInsert.length,
      skippedBlankCount,
      stagedCardIds: rowsToInsert.map((r) => r.id),
    };
  } catch (err) {
    await mediaTx.rollback();
    throw err;
  }
}
