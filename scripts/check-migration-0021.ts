/**
 * Asserts that 0021 has really landed, before the code that depends on it
 * is pushed.
 *
 * Declaring a column in schema.ts before its migration has run breaks every
 * read and write of that table, because Drizzle names every column explicitly
 * in the SQL it generates. That has happened twice here. This is the check
 * that makes the third time impossible: run it against production as the last
 * thing before pushing the commit that declares chapter_id.
 */
import { sql } from "drizzle-orm";
import { db } from "../src/db";

type Row = Record<string, unknown>;

async function query(statement: ReturnType<typeof sql>): Promise<Row[]> {
  const result = await db.execute(statement);
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

async function main() {
  const [column] = await query(sql`
    select data_type, is_nullable
      from information_schema.columns
     where table_name = 'chapter_settings' and column_name = 'chapter_id'
  `);
  check("chapter_settings.chapter_id exists", Boolean(column));

  // Everything below names the column, so without it they would not fail --
  // they would throw, and a checker that crashes tells you less than one that
  // says "not migrated yet".
  if (!column) {
    console.log("\n0021 has not run against this database yet.");
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(1);
  }

  check("it is a uuid", column.data_type === "uuid", String(column.data_type));
  check("it is NOT NULL", column.is_nullable === "NO", String(column.is_nullable));

  const [index] = await query(sql`
    select indexdef from pg_indexes
     where tablename = 'chapter_settings' and indexname = 'chapter_settings_chapter_idx'
  `);
  check("the index exists", Boolean(index));
  check("and it is UNIQUE",
    String(index?.indexdef ?? "").toUpperCase().includes("UNIQUE"),
    String(index?.indexdef));

  const [foreignKey] = await query(sql`
    select confdeltype from pg_constraint
     where conrelid = 'chapter_settings'::regclass and contype = 'f'
       and conkey = array[(select attnum from pg_attribute
                            where attrelid = 'chapter_settings'::regclass
                              and attname = 'chapter_id')]
  `);
  check("it cascades from the chapter", foreignKey?.confdeltype === "c",
    String(foreignKey?.confdeltype));

  const [orphans] = await query(sql`
    select count(*)::int as n from chapter_settings s
      left join chapters c on c.id = s.chapter_id where c.id is null
  `);
  check("no settings row points at a missing chapter", Number(orphans?.n) === 0);

  const [chapters] = await query(sql`
    select count(*)::int as n from chapters c
     where not exists (select 1 from chapter_settings s where s.chapter_id = c.id)
  `);
  check("every chapter has settings", Number(chapters?.n) === 0, `${chapters?.n} without`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.error("\nDo NOT push the commit that declares chapter_id until this is green.");
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
