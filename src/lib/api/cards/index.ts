import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { expectFormData, readOptionalFileBuffer } from "~/lib/api/form-data";
import { CARD_VARIANTS, type CardVariant } from "~/lib/games";
import { listRaritiesForGame, searchBlueprints } from "~/server/blueprints";
import {
  deleteCardCopy,
  getCardDetail,
  listCards,
  updateCardCopy,
  updateCardCopyImages,
  upsertCardCopy,
} from "~/server/collection";
import { refreshAllStalePrices, refreshCardPrices } from "~/server/pricing";

const ListCardsFilterParams = z.object({
  q: z.string().optional(),
  gameId: z.number().int().positive().optional(),
  rarity: z.string().optional(),
  language: z.string().optional(),
  condition: z.string().optional(),
  sort: z.enum(["name", "quantity", "value", "price_desc"]).optional(),
});

function getOptionalString(
  formData: FormData,
  key: string,
): string | undefined {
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
  .validator(expectFormData)
  .handler(async ({ data: formData }) => {
    const blueprintIdRaw = formData.get("blueprintId");
    const blueprintId =
      typeof blueprintIdRaw === "string" && blueprintIdRaw.trim() !== ""
        ? Number(blueprintIdRaw)
        : null;

    if (blueprintId !== null && !Number.isInteger(blueprintId)) {
      throw new Error("Invalid blueprintId");
    }

    const gameIdRaw = formData.get("gameId");
    const gameId =
      typeof gameIdRaw === "string" && gameIdRaw.trim() !== ""
        ? Number(gameIdRaw)
        : undefined;
    if (gameId !== undefined && (!Number.isInteger(gameId) || gameId <= 0)) {
      throw new Error("Invalid gameId");
    }

    const variantRaw = getOptionalString(formData, "variant");
    const variant =
      variantRaw && (CARD_VARIANTS as readonly string[]).includes(variantRaw)
        ? (variantRaw as CardVariant)
        : undefined;

    const quantityRaw = Number(formData.get("quantity") ?? "1");
    const [frontBuffer, backBuffer] = await Promise.all([
      readOptionalFileBuffer(formData.get("front")),
      readOptionalFileBuffer(formData.get("back")),
    ]);

    return upsertCardCopy({
      gameId,
      blueprintId,
      name: getOptionalString(formData, "name"),
      setNumber: getOptionalString(formData, "setNumber"),
      rarity: getOptionalString(formData, "rarity"),
      condition: getOptionalString(formData, "condition"),
      language: getOptionalString(formData, "language"),
      variant,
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
      variant: z.enum(CARD_VARIANTS).optional(),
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
        "A CardCopy with that Blueprint, condition, language, and variant already exists",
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
  .validator(expectFormData)
  .handler(async ({ data: formData }) => {
    const copyId = z.coerce
      .number()
      .int()
      .positive()
      .parse(formData.get("copyId"));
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
      gameId: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ data }) =>
    searchBlueprints(data.q, data.limit ?? 15, data.gameId),
  );

export const getRaritiesForGameFn = createServerFn({ method: "GET" })
  .validator(z.object({ gameId: z.number().int().positive() }))
  .handler(async ({ data }) => listRaritiesForGame(data.gameId));

export const refreshCardPricesFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      cardId: z.number().int().positive(),
      force: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => refreshCardPrices(data.cardId, data.force));

export const refreshStalePricesFn = createServerFn({ method: "POST" })
  .validator(z.object({ gameId: z.number().int().positive().optional() }).optional())
  .handler(async ({ data }) =>
    refreshAllStalePrices({ gameId: data?.gameId }),
  );
