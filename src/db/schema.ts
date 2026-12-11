import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { CardCondition } from "../lib/card-constants";

export { CARD_CONDITIONS, type CardCondition } from "../lib/card-constants";

export type ImportBatchStatus = "processing" | "review" | "completed";
export type StagedCardAiStatus = "pending" | "done" | "error";

export const games = pgTable("games", {
  id: integer("id").primaryKey(),
  name: text("name").notNull().unique(),
});

export const ctBlueprints = pgTable(
  "ct_blueprints",
  {
    id: integer("id").primaryKey(),
    gameId: integer("game_id")
      .notNull()
      .references(() => games.id),
    version: text("version"),
    expansionId: integer("expansion_id").notNull(),
    expansionCode: text("expansion_code").notNull(),
    expansionName: text("expansion_name").notNull(),
    nameEn: text("name_en").notNull(),
    localizedNames: jsonb("localized_names")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    collectorNumber: text("collector_number").notNull(),
    rarity: text("rarity").notNull(),
    imageUrl: text("image_url"),
  },
  (t) => [index("ct_blueprints_collector_number_idx").on(t.collectorNumber)],
);

export const cards = pgTable(
  "cards",
  {
    id: serial("id").primaryKey(),
    gameId: integer("game_id")
      .notNull()
      .references(() => games.id),
    name: text("name").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [unique("cards_game_id_name_unique").on(t.gameId, t.name)],
);

export const cardCopies = pgTable(
  "card_copies",
  {
    id: serial("id").primaryKey(),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    blueprintId: integer("blueprint_id").references(() => ctBlueprints.id, {
      onDelete: "set null",
    }),
    setNumber: text("set_number").notNull(),
    rarity: text("rarity").notNull(),
    condition: text("condition")
      .$type<CardCondition>()
      .notNull()
      .default("Near Mint"),
    language: text("language").notNull().default("it"),
    quantity: integer("quantity").notNull().default(1),
    frontS3Key: text("front_s3_key"),
    backS3Key: text("back_s3_key"),
    cachedPriceCents: integer("cached_price_cents"),
    priceUpdatedAt: timestamp("price_updated_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("card_copies_blueprint_unique")
      .on(t.blueprintId, t.condition, t.language)
      .where(sql`${t.blueprintId} IS NOT NULL`),
    uniqueIndex("card_copies_fallback_unique")
      .on(t.cardId, t.setNumber, t.rarity, t.condition, t.language)
      .where(sql`${t.blueprintId} IS NULL`),
  ],
);

export const importBatches = pgTable("import_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  status: text("status")
    .$type<ImportBatchStatus>()
    .notNull()
    .default("processing"),
  totalExpected: integer("total_expected").notNull().default(0),
  processedCount: integer("processed_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const stagedCards = pgTable("staged_cards", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id")
    .notNull()
    .references(() => importBatches.id, { onDelete: "cascade" }),
  sourceFilename: text("source_filename").notNull(),
  slotIndex: integer("slot_index").notNull(),
  frontS3Key: text("front_s3_key").notNull(),
  backS3Key: text("back_s3_key"),
  detectedName: text("detected_name"),
  detectedSetNumber: text("detected_set_number"),
  detectedRarity: text("detected_rarity"),
  detectedLanguage: text("detected_language"),
  condition: text("condition").notNull().default("Near Mint"),
  quantity: integer("quantity").notNull().default(1),
  matchedBlueprintId: integer("matched_blueprint_id").references(
    () => ctBlueprints.id,
    { onDelete: "set null" },
  ),
  aiStatus: text("ai_status")
    .$type<StagedCardAiStatus>()
    .notNull()
    .default("pending"),
});
