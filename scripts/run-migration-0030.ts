import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";

type Row = Record<string, unknown>;

async function migrate() {
  const statements = readFileSync(
    join(process.cwd(), "drizzle/0030_visitor_follow_up.sql"),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 70).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }

  // Read back what the migration was for, rather than trusting that no
  // statement quietly did nothing. IF NOT EXISTS makes every statement safe
  // to re-run and also makes a typo silent.
  const show = async (label: string, query: ReturnType<typeof sql>) => {
    const r = await db.execute(query);
    const rows = (Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[];
    console.log(`  ${label}: ${JSON.stringify(rows)}`);
  };

  console.log("Migration 0030 complete.");
  await show("new tables", sql`
    select table_name from information_schema.tables
     where table_name in ('crm_visits','crm_follow_up_actions') order by table_name`);
  await show("new visitor columns", sql`
    select count(*)::int n from information_schema.columns
     where table_name = 'crm_visitors'
       and column_name in ('rating','follow_up_stage','follow_up_owner_member_id',
         'last_visit_date','vo_removed_at','merged_into_visitor_id','link_sent_at',
         'applied_at','approved_at','joined_at','first_name','last_name',
         'rated_at','rated_by_member_id','follow_up_stage_at','last_visit_type',
         'last_invited_by','vo_removed_reason','vo_removed_by_member_id',
         'not_proceeding_reason','not_proceeding_at')`);
  await show("chapter settings", sql`
    select column_name from information_schema.columns
     where table_name = 'chapter_settings'
       and column_name in ('application_url','message_sign_off','meetings_not_held')
     order by column_name`);
  await show("member roles column", sql`
    select column_name from information_schema.columns
     where table_name = 'members' and column_name = 'follow_up_roles'`);
  await show("note kinds", sql`
    select count(*)::int n from pg_enum where enumtypid = 'crm_note_kind'::regtype`);
  await show("nothing touched", sql`
    select (select count(*)::int from crm_visitors) visitors,
           (select count(*)::int from crm_visits) visits,
           (select count(*)::int from members) members`);
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
