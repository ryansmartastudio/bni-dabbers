/**
 * Creates platform_admins and seeds it.
 *
 *   PLATFORM_ADMIN_EMAILS="a@b.co.uk,c@d.co.uk" npm run db:migrate-0025
 *   npm run db:migrate-0025 -- a@b.co.uk c@d.co.uk
 *
 * Seeding is separate from the table on purpose: who may create chapters is
 * not something to hardcode into a migration file that lives in the
 * repository forever.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";

type Row = Record<string, unknown>;

async function query(statement: ReturnType<typeof sql>): Promise<Row[]> {
  const result = await db.execute(statement);
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}

function wantedEmails(): string[] {
  const fromArgs = process.argv.slice(2).filter((arg) => arg.includes("@"));
  const fromEnv = (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.includes("@"));
  return [...new Set([...fromArgs, ...fromEnv].map((e) => e.toLowerCase()))];
}

async function migrate() {
  const statements = readFileSync(
    join(process.cwd(), "drizzle/0025_platform_admins.sql"),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 70).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }

  const emails = wantedEmails();
  for (const email of emails) {
    await db.execute(sql`
      insert into platform_admins (email) values (${email})
      on conflict (email) do nothing
    `);
  }

  const rows = await query(sql`select email from platform_admins order by email`);
  console.log(`Migration 0025 complete. ${rows.length} platform admin(s).`);
  if (rows.length === 0) {
    console.log(
      "Nobody is named yet. Re-run with PLATFORM_ADMIN_EMAILS set, or the admin area lets nobody in.",
    );
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
