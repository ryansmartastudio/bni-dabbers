/**
 * Adds members.power_team and backfills it from the hardcoded roster.
 *
 * The list in lib/workshop/roster.ts is this chapter's own, so it is only
 * used to populate this chapter's members. Anybody it does not name keeps a
 * null power team, which is a real state: they pick one when they sign in.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../src/db";
import { teamForMember } from "../src/lib/workshop/roster";

type Row = Record<string, unknown>;

async function query(statement: ReturnType<typeof sql>): Promise<Row[]> {
  const result = await db.execute(statement);
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}

async function migrate() {
  const statements = readFileSync(
    join(process.cwd(), "drizzle/0024_member_power_team.sql"),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    console.log(`Running: ${statement.slice(0, 70).replace(/\s+/g, " ")}...`);
    await db.execute(sql.raw(statement));
  }

  const rows = await query(sql`
    select m.id, m.first_name, m.last_name
      from members m
      join chapters c on c.id = m.chapter_id
     where c.slug = 'dabbers'
  `);

  let matched = 0;
  const unmatched: string[] = [];
  for (const row of rows) {
    const name = `${row.first_name} ${row.last_name}`.trim();
    // teamForMember, not a map built from the raw names: it also handles the
    // diminutives, and the roster spells people formally while the member
    // records use what they go by. A map missed Penny/Penelope and Rob/Robert.
    const team = teamForMember(name);
    if (!team) {
      unmatched.push(name);
      continue;
    }
    await db.execute(
      sql`update members set power_team = ${team} where id = ${String(row.id)}`,
    );
    matched += 1;
  }

  console.log(`Migration 0024 complete. ${matched} of ${rows.length} members placed.`);
  if (unmatched.length > 0) {
    console.log(`No power team in the Growth Plan for: ${unmatched.join(", ")}`);
    console.log("They keep a null power team and pick one when they sign in.");
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
