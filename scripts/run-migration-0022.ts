import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";

const migrationPath = join(
  process.cwd(),
  "drizzle/0022_chapter_workshop_secret.sql",
);

async function migrate() {
  const statements = readFileSync(migrationPath, "utf8")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 80).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }
  console.log(`Migration 0022 complete (${statements.length} statements)`);
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
