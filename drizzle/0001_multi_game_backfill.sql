-- Idempotent migration, backfill, and curated game seeding.
-- Safe to run on both an existing Yu-Gi-Oh!-only database (previously managed via `drizzle-kit push`)
-- and a freshly created database after 0000_multi_game_support.sql.

ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "slug" text;
ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "single_cards_category_id" integer;
ALTER TABLE "games" ADD COLUMN IF NOT EXISTS "last_synced_at" timestamp;

-- Backfill existing Yu-Gi-Oh! row (id = 4) before enforcing NOT NULL + UNIQUE on slug.
UPDATE "games"
SET "slug" = 'yugioh',
    "single_cards_category_id" = COALESCE("single_cards_category_id", 44)
WHERE "id" = 4;

-- Seed all 4 curated games idempotently.
INSERT INTO "games" ("id", "name", "slug", "single_cards_category_id")
VALUES
  (1, 'Magic: The Gathering', 'mtg', 1),
  (4, 'Yu-Gi-Oh!', 'yugioh', 44),
  (5, 'Pokémon', 'pokemon', 73),
  (15, 'One Piece', 'onepiece', 192)
ON CONFLICT ("id") DO UPDATE
SET "slug" = EXCLUDED."slug",
    "single_cards_category_id" = COALESCE("games"."single_cards_category_id", EXCLUDED."single_cards_category_id");

ALTER TABLE "games" ALTER COLUMN "slug" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'games_slug_unique'
  ) THEN
    ALTER TABLE "games" ADD CONSTRAINT "games_slug_unique" UNIQUE("slug");
  END IF;
END $$;

-- Add variant to card_copies & staged_cards and update partial unique indexes.
ALTER TABLE "card_copies" ADD COLUMN IF NOT EXISTS "variant" text DEFAULT 'standard' NOT NULL;
ALTER TABLE "staged_cards" ADD COLUMN IF NOT EXISTS "variant" text DEFAULT 'standard' NOT NULL;

DROP INDEX IF EXISTS "card_copies_blueprint_unique";
CREATE UNIQUE INDEX "card_copies_blueprint_unique"
  ON "card_copies" USING btree ("blueprint_id", "condition", "language", "variant")
  WHERE "card_copies"."blueprint_id" IS NOT NULL;

DROP INDEX IF EXISTS "card_copies_fallback_unique";
CREATE UNIQUE INDEX "card_copies_fallback_unique"
  ON "card_copies" USING btree ("card_id", "set_number", "rarity", "condition", "language", "variant")
  WHERE "card_copies"."blueprint_id" IS NULL;

-- Add game_id to import_batches and backfill pre-existing batches to Yu-Gi-Oh! (id = 4).
ALTER TABLE "import_batches" ADD COLUMN IF NOT EXISTS "game_id" integer;
UPDATE "import_batches" SET "game_id" = 4 WHERE "game_id" IS NULL;
ALTER TABLE "import_batches" ALTER COLUMN "game_id" SET DEFAULT 4;
ALTER TABLE "import_batches" ALTER COLUMN "game_id" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'import_batches_game_id_games_id_fk'
  ) THEN
    ALTER TABLE "import_batches"
      ADD CONSTRAINT "import_batches_game_id_games_id_fk"
      FOREIGN KEY ("game_id") REFERENCES "public"."games"("id")
      ON DELETE no action ON UPDATE no action;
  END IF;
END $$;
