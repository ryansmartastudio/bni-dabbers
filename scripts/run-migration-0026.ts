/**
 * Adds a chapter's own visitor rate, conversion rate and referral averages,
 * and seeds this deployment's chapter with the figures the workshop has been
 * using all along, so nothing about its slides changes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";
import { DEFAULT_CONSTANTS } from "../src/lib/workshop/config";

type Row = Record<string, unknown>;

async function query(statement: ReturnType<typeof sql>): Promise<Row[]> {
  const result = await db.execute(statement);
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}

async function migrate() {
  const statements = readFileSync(
    join(process.cwd(), "drizzle/0026_chapter_workshop_rates.sql"),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 70).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }

  // Only this deployment's own chapter: the constant describes its figures
  // and nobody else's. Other chapters type theirs in.
  await db.execute(sql`
    update chapter_settings set
      visitor_rate = ${String(DEFAULT_CONSTANTS.visitorRate)},
      conversion_rate = ${String(DEFAULT_CONSTANTS.conversionRate)},
      referrals_given_per_member = ${String(DEFAULT_CONSTANTS.referralsGivenPerMemberMonth)},
      referrals_received_per_member = ${String(DEFAULT_CONSTANTS.referralsReceivedPerMemberMonth)}
    where chapter_id = (select id from chapters where slug = 'dabbers')
      and visitor_rate is null
  `);

  const rows = await query(sql`
    select c.slug, s.visitor_rate, s.conversion_rate
      from chapter_settings s join chapters c on c.id = s.chapter_id
  `);
  console.log("Migration 0026 complete.");
  for (const row of rows) {
    console.log(`  ${row.slug}: visitor ${row.visitor_rate ?? "(default)"}, conversion ${row.conversion_rate ?? "(default)"}`);
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
