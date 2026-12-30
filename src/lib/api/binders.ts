import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  addCardCopiesToBinder,
  createBinder,
  deleteBinder,
  duplicateBinder,
  getBinderDetail,
  listBinders,
  listOwnedCardCopies,
  saveBinderState,
  updateBinderMeta,
} from "~/server/binders";

const slotInputSchema = z.object({
  slotIndex: z.number().int().min(0),
  cardCopyId: z.number().int().positive().nullable(),
  blueprintId: z.number().int().positive().nullable(),
  isMissing: z.boolean(),
});

export const getBindersFn = createServerFn({ method: "GET" })
  .validator(
    z.object({ gameId: z.number().int().positive().optional() }).optional(),
  )
  .handler(async ({ data }) => listBinders({ gameId: data?.gameId }));

export const getBinderDetailFn = createServerFn({ method: "GET" })
  .validator(z.object({ binderId: z.string().uuid() }))
  .handler(async ({ data }) => getBinderDetail(data.binderId));

export const createBinderFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      gameId: z.number().int().positive().optional(),
      name: z.string().min(1).max(120),
      description: z.string().max(400).nullable().optional(),
      color: z.string().min(4).max(32).optional(),
      gridCols: z.number().int().min(2).max(6).optional(),
      gridRows: z.number().int().min(2).max(6).optional(),
      cardCopyIds: z.array(z.number().int().positive()).optional(),
    }),
  )
  .handler(async ({ data }) => createBinder(data));

export const updateBinderMetaFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      binderId: z.string().uuid(),
      name: z.string().min(1).max(120).optional(),
      description: z.string().max(400).nullable().optional(),
      color: z.string().min(4).max(32).optional(),
      gridCols: z.number().int().min(2).max(6).optional(),
      gridRows: z.number().int().min(2).max(6).optional(),
      isLocked: z.boolean().optional(),
    }),
  )
  .handler(async ({ data: { binderId, ...patch } }) =>
    updateBinderMeta(binderId, patch),
  );

export const duplicateBinderFn = createServerFn({ method: "POST" })
  .validator(z.object({ binderId: z.string().uuid() }))
  .handler(async ({ data }) => duplicateBinder(data.binderId));

export const deleteBinderFn = createServerFn({ method: "POST" })
  .validator(z.object({ binderId: z.string().uuid() }))
  .handler(async ({ data }) => deleteBinder(data.binderId));

export const saveBinderStateFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      binderId: z.string().uuid(),
      color: z.string().min(4).max(32).optional(),
      gridCols: z.number().int().min(2).max(6).optional(),
      gridRows: z.number().int().min(2).max(6).optional(),
      pages: z.array(
        z.object({
          label: z.string().max(80).nullable(),
          slots: z.array(slotInputSchema),
        }),
      ),
    }),
  )
  .handler(async ({ data: { binderId, ...payload } }) =>
    saveBinderState(binderId, payload),
  );

export const addCardCopiesToBinderFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      binderId: z.string().uuid(),
      cardCopyIds: z.array(z.number().int().positive()).min(1),
    }),
  )
  .handler(async ({ data }) =>
    addCardCopiesToBinder(data.binderId, data.cardCopyIds),
  );

export const listOwnedCardCopiesFn = createServerFn({ method: "GET" })
  .validator(
    z
      .object({
        q: z.string().optional(),
        gameId: z.number().int().positive().optional(),
      })
      .optional(),
  )
  .handler(async ({ data }) => listOwnedCardCopies(data?.q, data?.gameId));
