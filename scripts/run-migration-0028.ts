import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";

type Row = Record<string, unknown>;

async function migrate() {
  const statements = readFileSync(
    join(process.cwd(), "drizzle/0028_chapter_board_options.sql"),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 70).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }

  const result = await db.execute(sql`
    select c.slug,
           s.power_teams_enabled,
           s.seat_categories_enabled,
           s.leaderboard_enabled
      from chapter_settings s join chapters c on c.id = s.chapter_id
     order by c.slug
  `);
  const rows = (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
  console.log("Migration 0028 complete.");
  for (const row of rows) {
    console.log(
      `  ${row.slug}: power teams ${row.power_teams_enabled ? "on" : "off"}` +
        `, seat categories ${row.seat_categories_enabled ? "on" : "off"}` +
        `, leaderboard ${row.leaderboard_enabled ? "on" : "off"}`,
    );
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
