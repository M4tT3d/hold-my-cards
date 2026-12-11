import { z } from "zod";

export const ListCardsFilterParams = z.object({
  q: z.string().optional(),
  rarity: z.string().optional(),
  language: z.string().optional(),
  condition: z.string().optional(),
  sort: z.enum(["name", "quantity", "value"]).optional(),
});
