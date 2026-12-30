CREATE TABLE "binder_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"binder_id" uuid NOT NULL,
	"page_index" integer NOT NULL,
	"label" text,
	CONSTRAINT "binder_pages_binder_idx_unique" UNIQUE("binder_id","page_index")
);
--> statement-breakpoint
CREATE TABLE "binder_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"slot_index" integer NOT NULL,
	"card_copy_id" integer,
	"blueprint_id" integer,
	"is_missing" boolean DEFAULT false NOT NULL,
	CONSTRAINT "binder_slots_page_idx_unique" UNIQUE("page_id","slot_index")
);
--> statement-breakpoint
CREATE TABLE "binders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" integer NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"color" text DEFAULT '#d97706' NOT NULL,
	"grid_cols" integer DEFAULT 3 NOT NULL,
	"grid_rows" integer DEFAULT 3 NOT NULL,
	"is_locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "card_copies" (
	"id" serial PRIMARY KEY NOT NULL,
	"card_id" integer NOT NULL,
	"blueprint_id" integer,
	"set_number" text NOT NULL,
	"rarity" text NOT NULL,
	"condition" text DEFAULT 'Near Mint' NOT NULL,
	"language" text DEFAULT 'it' NOT NULL,
	"variant" text DEFAULT 'standard' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"front_s3_key" text,
	"back_s3_key" text,
	"cached_price_cents" integer,
	"price_updated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cards" (
	"id" serial PRIMARY KEY NOT NULL,
	"game_id" integer NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "cards_game_id_name_unique" UNIQUE("game_id","name")
);
--> statement-breakpoint
CREATE TABLE "ct_blueprints" (
	"id" integer PRIMARY KEY NOT NULL,
	"game_id" integer NOT NULL,
	"version" text,
	"expansion_id" integer NOT NULL,
	"expansion_code" text NOT NULL,
	"expansion_name" text NOT NULL,
	"name_en" text NOT NULL,
	"localized_names" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"collector_number" text NOT NULL,
	"rarity" text NOT NULL,
	"image_url" text
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"single_cards_category_id" integer,
	"last_synced_at" timestamp,
	CONSTRAINT "games_name_unique" UNIQUE("name"),
	CONSTRAINT "games_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game_id" integer DEFAULT 4 NOT NULL,
	"status" text DEFAULT 'processing' NOT NULL,
	"total_expected" integer DEFAULT 0 NOT NULL,
	"processed_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staged_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"source_filename" text NOT NULL,
	"slot_index" integer NOT NULL,
	"front_s3_key" text NOT NULL,
	"back_s3_key" text,
	"detected_name" text,
	"detected_set_number" text,
	"detected_rarity" text,
	"detected_language" text,
	"variant" text DEFAULT 'standard' NOT NULL,
	"condition" text DEFAULT 'Near Mint' NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"matched_blueprint_id" integer,
	"ai_status" text DEFAULT 'pending' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "binder_pages" ADD CONSTRAINT "binder_pages_binder_id_binders_id_fk" FOREIGN KEY ("binder_id") REFERENCES "public"."binders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "binder_slots" ADD CONSTRAINT "binder_slots_page_id_binder_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."binder_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "binder_slots" ADD CONSTRAINT "binder_slots_card_copy_id_card_copies_id_fk" FOREIGN KEY ("card_copy_id") REFERENCES "public"."card_copies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "binder_slots" ADD CONSTRAINT "binder_slots_blueprint_id_ct_blueprints_id_fk" FOREIGN KEY ("blueprint_id") REFERENCES "public"."ct_blueprints"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "binders" ADD CONSTRAINT "binders_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_copies" ADD CONSTRAINT "card_copies_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_copies" ADD CONSTRAINT "card_copies_blueprint_id_ct_blueprints_id_fk" FOREIGN KEY ("blueprint_id") REFERENCES "public"."ct_blueprints"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cards" ADD CONSTRAINT "cards_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ct_blueprints" ADD CONSTRAINT "ct_blueprints_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staged_cards" ADD CONSTRAINT "staged_cards_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staged_cards" ADD CONSTRAINT "staged_cards_matched_blueprint_id_ct_blueprints_id_fk" FOREIGN KEY ("matched_blueprint_id") REFERENCES "public"."ct_blueprints"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "card_copies_blueprint_unique" ON "card_copies" USING btree ("blueprint_id","condition","language","variant") WHERE "card_copies"."blueprint_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "card_copies_fallback_unique" ON "card_copies" USING btree ("card_id","set_number","rarity","condition","language","variant") WHERE "card_copies"."blueprint_id" IS NULL;--> statement-breakpoint
CREATE INDEX "ct_blueprints_collector_number_idx" ON "ct_blueprints" USING btree ("collector_number");