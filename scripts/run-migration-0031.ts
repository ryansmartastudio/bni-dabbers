import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";

type Row = Record<string, unknown>;

async function migrate() {
  const statements = readFileSync(
    join(process.cwd(), "drizzle/0031_reminder_actions.sql"),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 70).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }

  const show = async (label: string, query: ReturnType<typeof sql>) => {
    const r = await db.execute(query);
    const rows = (Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[];
    console.log(`  ${label}: ${JSON.stringify(rows)}`);
  };

  console.log("Migration 0031 complete.");
  await show("the new column", sql`
    select column_name, is_nullable from information_schema.columns
     where table_name = 'crm_reminders' and column_name = 'action_id'`);
  await show("the answers a link can give", sql`
    select enumlabel from pg_enum where enumtypid = 'crm_answer'::regtype
     order by enumsortorder`);
  await show("nothing disturbed", sql`
    select (select count(*)::int from crm_reminders) reminders,
           (select count(*)::int from crm_visitors) visitors`);
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
