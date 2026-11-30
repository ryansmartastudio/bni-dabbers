/**
 * Runs 0021, which gives chapter_settings a chapter.
 *
 * Unlike its predecessors this one checks before it starts. Neon's HTTP
 * driver has no multi-statement transaction, so each statement commits on its
 * own: if the unique index fails because the table already holds two rows,
 * the column and the NOT NULL are already live and the table is half
 * migrated. The guard below is what stops that happening in the first place.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";

const migrationPath = join(
  process.cwd(),
  "drizzle/0021_chapter_settings_per_chapter.sql",
);

type Row = Record<string, unknown>;

async function query(statement: ReturnType<typeof sql>): Promise<Row[]> {
  const result = await db.execute(statement);
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}

async function preflight() {
  const [settings] = await query(sql`select count(*)::int as n from chapter_settings`);
  const [chapter] = await query(
    sql`select id from chapters where slug = 'dabbers'`,
  );

  const rows = Number(settings?.n ?? 0);
  console.log(`chapter_settings rows: ${rows}`);
  console.log(`dabbers chapter: ${chapter?.id ?? "MISSING"}`);

  if (!chapter?.id) {
    throw new Error(
      'No chapter with slug "dabbers". Run 0017 first — the backfill has nothing to point at.',
    );
  }
  if (rows > 1) {
    throw new Error(
      `chapter_settings holds ${rows} rows. findFirst() has been picking one of them arbitrarily. ` +
        "Decide which is real (keep the newest updated_at), delete the rest, then re-run — " +
        "the unique index below cannot be created while there is more than one.",
    );
  }
  if (rows === 0) {
    console.log(
      "No settings row to backfill. The migration will still run; create the row with db:seed afterwards.",
    );
  }
}

async function migrate() {
  await preflight();

  const statements = readFileSync(migrationPath, "utf8")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 80).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }
  console.log(`Migration 0021 complete (${statements.length} statements)`);
}

migrate().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
