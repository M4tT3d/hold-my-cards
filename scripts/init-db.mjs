#!/usr/bin/env node

// Idempotent PostgreSQL schema initializer for Docker startup.
// Applies SQL migrations from ./drizzle without running destructive `drizzle-kit push --force`.

import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const { Client } = pg;

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL environment variable is not set");
}

const drizzleDir = path.resolve(process.cwd(), "drizzle");

async function main() {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_app_migrations" (
        "filename" text PRIMARY KEY,
        "applied_at" timestamp DEFAULT now() NOT NULL
      )
    `);

    const { rows: existingBinders } = await client.query(
      `SELECT to_regclass('public.binders') AS tbl`,
    );
    const hasExistingSchema = existingBinders[0]?.tbl !== null;

    const { rows: appliedRows } = await client.query(
      `SELECT "filename" FROM "_app_migrations"`,
    );
    const applied = new Set(appliedRows.map((r) => r.filename));

    if (!fs.existsSync(drizzleDir)) {
      console.log("No drizzle directory found, skipping migrations.");
      return;
    }

    const sqlFiles = fs
      .readdirSync(drizzleDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of sqlFiles) {
      if (applied.has(file)) {
        continue;
      }

      // Existing DBs created previously via `drizzle-kit push` already have the base tables.
      if (hasExistingSchema && file === "0000_multi_game_support.sql") {
        console.log(`Marking baseline ${file} as already applied.`);
        await client.query(
          `INSERT INTO "_app_migrations" ("filename") VALUES ($1) ON CONFLICT DO NOTHING`,
          [file],
        );
        continue;
      }

      const sql = fs.readFileSync(path.join(drizzleDir, file), "utf8");
      console.log(`Applying migration ${file}...`);
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO "_app_migrations" ("filename") VALUES ($1)`,
          [file],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }

    console.log("Database migrations up to date.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Database initialization failed:", err);
  process.exit(1);
});
