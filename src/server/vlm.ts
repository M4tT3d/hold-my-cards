import { and, asc, eq, ne, sql } from "drizzle-orm";
import axios from "redaxios";
import sharp from "sharp";
import { z } from "zod";
import { db } from "~/db";
import { importBatches, stagedCards } from "~/db/schema";
import type { SlotRect } from "~/lib/binder-grid";
import { getObjectStream } from "~/lib/s3";
import { matchBlueprintsForCard } from "~/server/blueprints";

const VLM_TIMEOUT_MS = 45_000;
const VLM_MAX_ATTEMPTS = 2; // 1 initial + 1 automatic retry

export const VlmExtractionSchema = z.object({
  name: z.string().nullable(),
  set_number: z.string().nullable(),
  language: z.string().min(2).max(5).catch("it"),
  rarity: z.string().nullable(),
  is_empty_or_unreadable: z.boolean().catch(false),
});

export type VlmExtractionResult = z.infer<typeof VlmExtractionSchema>;

const VLM_RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "yugioh_card_extraction",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: ["string", "null"] },
        set_number: { type: ["string", "null"] },
        language: { type: "string" },
        rarity: { type: ["string", "null"] },
        is_empty_or_unreadable: { type: "boolean" },
      },
      required: [
        "name",
        "set_number",
        "language",
        "rarity",
        "is_empty_or_unreadable",
      ],
    },
  },
};

const VLM_PROMPT = [
  "You are analyzing a cropped front image of a Yu-Gi-Oh! trading card from a binder pocket.",
  "Extract the card metadata as JSON:",
  '- "name": exact card title printed at the top, or null if unreadable/empty.',
  '- "set_number": set code printed below the artwork on the right (e.g. "DR2-IT122", "LOB-EN001"), or null if unreadable.',
  '- "language": 2-letter lowercase ISO language code inferred from card text and set prefix (e.g. "it", "en", "de", "fr", "es", "pt", "ja", "ko"); default to "it" if unsure.',
  '- "rarity": visual rarity estimate (e.g. "Common", "Rare", "Super Rare", "Ultra Rare", "Secret Rare"), or null.',
  '- "is_empty_or_unreadable": true only if the pocket is empty or completely unreadable.',
].join("\n");

function stripJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
}

export function parseVlmJsonContent(raw: string): VlmExtractionResult {
  const parsed = JSON.parse(stripJsonFences(raw)) as unknown;
  const result = VlmExtractionSchema.parse(parsed);
  return {
    ...result,
    name: result.name?.trim() || null,
    set_number: result.set_number?.trim() || null,
    language: result.language.trim().toLowerCase().slice(0, 2) || "it",
    rarity: result.rarity?.trim() || null,
  };
}

async function readS3Buffer(key: string): Promise<Buffer> {
  const res = await getObjectStream(key);
  if (!res.Body) {
    throw new Error(`Empty S3 body for ${key}`);
  }
  const bytes = await res.Body.transformToByteArray();
  return Buffer.from(bytes);
}

async function postVlmChatJson(
  prompt: string,
  webpBase64: string,
  responseFormat: unknown,
  maxTokens = 256,
): Promise<string> {
  const vlmUrl = process.env.VLM_API_URL;
  if (!vlmUrl) {
    throw new Error("VLM_API_URL environment variable is not set");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VLM_TIMEOUT_MS);

  try {
    const response = await axios.post<{
      choices?: Array<{ message?: { content?: string | null } }>;
    }>(
      vlmUrl,
      {
        model: "Qwen3-VL-8B-Instruct",
        temperature: 0,
        max_tokens: maxTokens,
        response_format: responseFormat,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              {
                type: "image_url",
                image_url: { url: `data:image/webp;base64,${webpBase64}` },
              },
            ],
          },
        ],
      },
      {
        fetch: (input: RequestInfo | URL, init?: RequestInit) =>
          globalThis.fetch(input, { ...init, signal: controller.signal }),
      } as Record<string, unknown>,
    );

    const content = response.data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("VLM returned empty message content");
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

async function callVlmOnce(frontBase64: string): Promise<VlmExtractionResult> {
  const content = await postVlmChatJson(
    VLM_PROMPT,
    frontBase64,
    VLM_RESPONSE_FORMAT,
    256,
  );
  return parseVlmJsonContent(content);
}

async function extractWithRetry(frontS3Key: string): Promise<VlmExtractionResult> {
  const frontBuffer = await readS3Buffer(frontS3Key);
  const frontBase64 = frontBuffer.toString("base64");

  let lastError: unknown;
  for (let attempt = 1; attempt <= VLM_MAX_ATTEMPTS; attempt++) {
    try {
      return await callVlmOnce(frontBase64);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

async function syncBatchProgress(batchId: string) {
  const [counts] = await db
    .select({
      doneCount: sql<number>`count(*) filter (where ${stagedCards.aiStatus} <> 'pending')::int`,
      pendingCount: sql<number>`count(*) filter (where ${stagedCards.aiStatus} = 'pending')::int`,
    })
    .from(stagedCards)
    .where(eq(stagedCards.batchId, batchId));

  const doneCount = counts?.doneCount ?? 0;
  const pendingCount = counts?.pendingCount ?? 0;

  await db
    .update(importBatches)
    .set({
      processedCount: doneCount,
      ...(pendingCount === 0 ? { status: "review" as const } : {}),
    })
    .where(
      and(
        eq(importBatches.id, batchId),
        ne(importBatches.status, "completed"),
      ),
    );
}

async function processSingleStagedCard(card: {
  id: string;
  batchId: string;
  frontS3Key: string;
}) {
  try {
    const extracted = await extractWithRetry(card.frontS3Key);
    const match = extracted.is_empty_or_unreadable
      ? { matchedBlueprintId: null }
      : await matchBlueprintsForCard({
          setNumber: extracted.set_number,
          name: extracted.name,
          rarity: extracted.rarity,
        });

    await db
      .update(stagedCards)
      .set({
        detectedName: extracted.name,
        detectedSetNumber: extracted.set_number,
        detectedRarity: extracted.rarity,
        detectedLanguage: extracted.language,
        matchedBlueprintId: match.matchedBlueprintId,
        aiStatus: "done",
      })
      .where(eq(stagedCards.id, card.id));
  } catch (err) {
    console.error("VLM extraction failed for StagedCard", card.id, err);
    await db
      .update(stagedCards)
      .set({ aiStatus: "error" })
      .where(eq(stagedCards.id, card.id));
  }

  await syncBatchProgress(card.batchId);
}

// ponytail: global concurrency=1 promise queue protects single Proxmox RX 5700 GPU;
// replace with persistent job table if multi-worker scaling is ever needed.
let vlmQueue: Promise<void> = Promise.resolve();
const activeBatchIds = new Set<string>();

function runQueued<T>(task: () => Promise<T>): Promise<T> {
  const next = vlmQueue.then(task, task);
  vlmQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function enqueueBatchVlmProcessing(batchId: string): {
  queued: boolean;
} {
  if (activeBatchIds.has(batchId)) {
    return { queued: false };
  }
  activeBatchIds.add(batchId);

  void runQueued(async () => {
    try {
      const pending = await db
        .select({
          id: stagedCards.id,
          batchId: stagedCards.batchId,
          frontS3Key: stagedCards.frontS3Key,
        })
        .from(stagedCards)
        .where(
          and(
            eq(stagedCards.batchId, batchId),
            eq(stagedCards.aiStatus, "pending"),
          ),
        )
        .orderBy(asc(stagedCards.sourceFilename), asc(stagedCards.slotIndex));

      for (const card of pending) {
        await processSingleStagedCard(card);
      }

      await syncBatchProgress(batchId);
    } finally {
      activeBatchIds.delete(batchId);
    }
  });

  return { queued: true };
}

export async function retryStagedCardVlm(stagedCardId: string) {
  const [card] = await db
    .select({
      id: stagedCards.id,
      batchId: stagedCards.batchId,
      frontS3Key: stagedCards.frontS3Key,
    })
    .from(stagedCards)
    .where(eq(stagedCards.id, stagedCardId))
    .limit(1);

  if (!card) {
    throw new Error(`StagedCard ${stagedCardId} not found`);
  }

  await db
    .update(stagedCards)
    .set({ aiStatus: "pending" })
    .where(eq(stagedCards.id, stagedCardId));

  await runQueued(() => processSingleStagedCard(card));
}

const VlmSlotBoxSchema = z.object({
  slot_index: z.number().int().min(0).max(8),
  x_min: z.number().min(0).max(1000),
  y_min: z.number().min(0).max(1000),
  x_max: z.number().min(0).max(1000),
  y_max: z.number().min(0).max(1000),
});

const VlmPageLayoutSchema = z.object({
  slots: z.array(VlmSlotBoxSchema).min(9).max(9),
});

const VLM_LAYOUT_RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "binder_page_slot_boxes",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        slots: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              slot_index: { type: "integer" },
              x_min: { type: "number" },
              y_min: { type: "number" },
              x_max: { type: "number" },
              y_max: { type: "number" },
            },
            required: ["slot_index", "x_min", "y_min", "x_max", "y_max"],
          },
        },
      },
      required: ["slots"],
    },
  },
};

const VLM_LAYOUT_PROMPT = [
  "You are analyzing a full 9-pocket (3x3) Yu-Gi-Oh! binder page scan.",
  "Locate all 9 card pockets in reading order (top-left=0, top-center=1, top-right=2, middle-left=3, ..., bottom-right=8).",
  "Return tight, accurate bounding boxes in normalized 0..1000 coordinates (x_min, y_min, x_max, y_max) around each card (or empty pocket) so no card title or set number is clipped.",
].join("\n");

export function parseVlmSlotBoxes(
  raw: string,
  imgWidth: number,
  imgHeight: number,
  paddingPct = 0.5,
): SlotRect[] | null {
  const parsed = JSON.parse(stripJsonFences(raw)) as unknown;
  const result = VlmPageLayoutSchema.safeParse(parsed);
  if (!result.success) return null;
  const { slots } = result.data;

  const byIndex = new Map<number, z.infer<typeof VlmSlotBoxSchema>>();
  for (const s of slots) {
    if (s.x_max - s.x_min < 50 || s.y_max - s.y_min < 50) {
      return null;
    }
    byIndex.set(s.slot_index, s);
  }
  if (byIndex.size !== 9) return null;

  const padNorm = Math.max(-30, Math.min(50, paddingPct * 10));
  const rects: SlotRect[] = [];
  for (let i = 0; i < 9; i++) {
    const box = byIndex.get(i)!;
    const xMin = Math.max(0, box.x_min - padNorm);
    const yMin = Math.max(0, box.y_min - padNorm);
    const xMax = Math.min(1000, box.x_max + padNorm);
    const yMax = Math.min(1000, box.y_max + padNorm);

    const left = Math.max(0, Math.floor((xMin / 1000) * imgWidth));
    const top = Math.max(0, Math.floor((yMin / 1000) * imgHeight));
    const right = Math.min(imgWidth, Math.ceil((xMax / 1000) * imgWidth));
    const bottom = Math.min(imgHeight, Math.ceil((yMax / 1000) * imgHeight));

    rects.push({
      slotIndex: i,
      left,
      top,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
    });
  }
  return rects;
}

export async function detectPageSlotsWithVlm(
  rotatedPageBuffer: Buffer,
  imgWidth: number,
  imgHeight: number,
  paddingPct = 0.5,
): Promise<SlotRect[] | null> {
  const previewWebp = await sharp(rotatedPageBuffer)
    .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
  const base64 = previewWebp.toString("base64");

  return runQueued(async () => {
    for (let attempt = 1; attempt <= VLM_MAX_ATTEMPTS; attempt++) {
      try {
        const content = await postVlmChatJson(
          VLM_LAYOUT_PROMPT,
          base64,
          VLM_LAYOUT_RESPONSE_FORMAT,
          512,
        );
        const rects = parseVlmSlotBoxes(content, imgWidth, imgHeight, paddingPct);
        if (rects) return rects;
      } catch (err) {
        console.warn(`VLM page layout attempt ${attempt} failed:`, err);
      }
    }
    return null;
  });
}
