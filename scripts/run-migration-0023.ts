/**
 * Creates chapter_seats and seeds this chapter's twenty from the constant
 * they used to live in.
 *
 * The seeding is part of the migration rather than a separate step: a chapter
 * with no seats has a board with no categories, so the table being empty is
 * never a valid state for a chapter that already exists.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";
import { TEAMS } from "../src/lib/workshop/config";

type Row = Record<string, unknown>;

async function query(statement: ReturnType<typeof sql>): Promise<Row[]> {
  const result = await db.execute(statement);
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}

async function migrate() {
  const statements = readFileSync(
    join(process.cwd(), "drizzle/0023_chapter_seats.sql"),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 70).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }

  const chapters = await query(sql`select id, name, slug from chapters`);
  for (const chapter of chapters) {
    const chapterId = String(chapter.id);
    let written = 0;
    for (const team of TEAMS) {
      for (const [index, seat] of team.seats.entries()) {
        // Idempotent: re-running must not duplicate or overwrite a seat a
        // chapter has since renamed.
        await db.execute(sql`
          insert into chapter_seats (chapter_id, team_id, seat_index, name)
          values (${chapterId}, ${team.id}, ${index}, ${seat})
          on conflict (chapter_id, team_id, seat_index) do nothing
        `);
        written += 1;
      }
    }
    console.log(`  ${chapter.name} (${chapter.slug}): ${written} seats offered`);
  }

  const [count] = await query(sql`select count(*)::int as n from chapter_seats`);
  console.log(`Migration 0023 complete. chapter_seats holds ${count?.n} rows.`);
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
