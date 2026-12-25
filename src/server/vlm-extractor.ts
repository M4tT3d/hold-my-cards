import axios from "redaxios";
import { z } from "zod";

const DEFAULT_VLM_TIMEOUT_MS = 45_000;
const DEFAULT_VLM_MAX_ATTEMPTS = 2; // 1 initial + 1 automatic retry
const DEFAULT_VLM_MODEL = "Qwen3-VL-8B-Instruct";

export const VlmExtractionSchema = z.object({
  name: z.string().nullable(),
  set_number: z.string().nullable(),
  language: z.string().min(2).max(5).catch("it"),
  rarity: z.string().nullable(),
  is_empty_or_unreadable: z.boolean().catch(false),
});

export type VlmExtractionResult = z.infer<typeof VlmExtractionSchema>;

export interface VlmCardExtractor {
  extract(frontWebpBuffer: Buffer): Promise<VlmExtractionResult>;
}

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

export interface HttpVlmCardExtractorOptions {
  apiUrl?: string;
  model?: string;
  timeoutMs?: number;
  maxAttempts?: number;
}

export function createHttpVlmCardExtractor(
  options: HttpVlmCardExtractorOptions = {},
): VlmCardExtractor {
  const model = options.model ?? DEFAULT_VLM_MODEL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_VLM_TIMEOUT_MS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_VLM_MAX_ATTEMPTS);

  const callOnce = async (webpBase64: string): Promise<VlmExtractionResult> => {
    const vlmUrl = options.apiUrl ?? process.env.VLM_API_URL;
    if (!vlmUrl) {
      throw new Error("VLM_API_URL environment variable is not set");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await axios.post<{
        choices?: Array<{ message?: { content?: string | null } }>;
      }>(
        vlmUrl,
        {
          model,
          temperature: 0,
          max_tokens: 256,
          response_format: VLM_RESPONSE_FORMAT,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: VLM_PROMPT },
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

      const content = response.data?.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("VLM returned empty message content");
      }
      return parseVlmJsonContent(content);
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    async extract(frontWebpBuffer: Buffer): Promise<VlmExtractionResult> {
      const webpBase64 = frontWebpBuffer.toString("base64");
      let lastError: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          return await callOnce(webpBase64);
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError;
    },
  };
}

export function createStubVlmCardExtractor(
  handler: (
    frontWebpBuffer: Buffer,
  ) => VlmExtractionResult | Promise<VlmExtractionResult>,
): VlmCardExtractor {
  return {
    async extract(frontWebpBuffer: Buffer) {
      return handler(frontWebpBuffer);
    },
  };
}

export const defaultVlmCardExtractor: VlmCardExtractor =
  createHttpVlmCardExtractor();
