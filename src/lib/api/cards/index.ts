import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ListCardsFilterParams } from "~/lib/schemas/cards";
import {
  deleteCardCopy,
  getCardDetail,
  listCards,
  searchBlueprints,
  updateCardCopy,
  updateCardCopyImages,
  upsertCardCopy,
} from "~/server/collection";
import { refreshAllStalePrices, refreshCardPrices } from "~/server/pricing";

async function readOptionalFileBuffer(
  entry: FormDataEntryValue | null,
): Promise<Buffer | null> {
  if (!entry || typeof entry === "string" || entry.size === 0) return null;
  const arrayBuffer = await entry.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

function getOptionalString(formData: FormData, key: string): string | undefined {
  const val = formData.get(key);
  return typeof val === "string" ? val : undefined;
}

export const getAllCards = createServerFn({ method: "GET" })
  .validator(ListCardsFilterParams)
  .handler(async ({ data }) => listCards(data));

export const getCardById = createServerFn({ method: "GET" })
  .validator(z.object({ cardId: z.coerce.number().int().positive() }))
  .handler(async ({ data }) => getCardDetail(data.cardId));

export const addCard = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    if (!(data instanceof FormData)) {
      throw new Error("Expected FormData");
    }
    return data;
  })
  .handler(async ({ data: formData }) => {
    const blueprintIdRaw = formData.get("blueprintId");
    const blueprintId =
      typeof blueprintIdRaw === "string" && blueprintIdRaw.trim() !== ""
        ? Number(blueprintIdRaw)
        : null;

    if (blueprintId !== null && !Number.isInteger(blueprintId)) {
      throw new Error("Invalid blueprintId");
    }

    const quantityRaw = Number(formData.get("quantity") ?? "1");
    const [frontBuffer, backBuffer] = await Promise.all([
      readOptionalFileBuffer(formData.get("front")),
      readOptionalFileBuffer(formData.get("back")),
    ]);

    return upsertCardCopy({
      blueprintId,
      name: getOptionalString(formData, "name"),
      setNumber: getOptionalString(formData, "setNumber"),
      rarity: getOptionalString(formData, "rarity"),
      condition: getOptionalString(formData, "condition"),
      language: getOptionalString(formData, "language"),
      quantity: Number.isFinite(quantityRaw) ? quantityRaw : 1,
      frontBuffer,
      backBuffer,
    });
  });

export const updateCardCopyFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      copyId: z.number().int().positive(),
      name: z.string().min(1).optional(),
      setNumber: z.string().min(1).optional(),
      rarity: z.string().min(1).optional(),
      quantity: z.number().int().positive().optional(),
      condition: z.string().optional(),
      language: z.string().optional(),
      blueprintId: z.number().int().positive().nullable().optional(),
      cachedPriceCents: z.number().int().min(0).nullable().optional(),
    }),
  )
  .handler(async ({ data: { copyId, ...patch } }) => {
    const res = await updateCardCopy(copyId, patch);
    if (res.status === "not_found") throw new Error("CardCopy not found");
    if (res.status === "blueprint_not_found") {
      throw new Error("Blueprint not found");
    }
    if (res.status === "conflict") {
      throw new Error(
        "A CardCopy with that Blueprint, condition, and language already exists",
      );
    }
    return res.copy;
  });

export const deleteCardCopyFn = createServerFn({ method: "POST" })
  .validator(z.object({ copyId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const deleted = await deleteCardCopy(data.copyId);
    if (!deleted) throw new Error("CardCopy not found");
    return deleted;
  });

export const updateCardCopyImagesFn = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    if (!(data instanceof FormData)) {
      throw new Error("Expected FormData");
    }
    return data;
  })
  .handler(async ({ data: formData }) => {
    const copyId = z.coerce.number().int().positive().parse(formData.get("copyId"));
    const [frontBuffer, backBuffer] = await Promise.all([
      readOptionalFileBuffer(formData.get("front")),
      readOptionalFileBuffer(formData.get("back")),
    ]);
    if (!frontBuffer && !backBuffer) {
      throw new Error("Select at least one image (front or back)");
    }
    return updateCardCopyImages(copyId, frontBuffer, backBuffer);
  });

export const searchBlueprintsFn = createServerFn({ method: "GET" })
  .validator(
    z.object({
      q: z.string(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
  )
  .handler(async ({ data }) => searchBlueprints(data.q, data.limit ?? 15));

export const refreshCardPricesFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      cardId: z.number().int().positive(),
      force: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => refreshCardPrices(data.cardId, data.force));

export const refreshStalePricesFn = createServerFn({ method: "POST" }).handler(
  async () => refreshAllStalePrices(),
);
