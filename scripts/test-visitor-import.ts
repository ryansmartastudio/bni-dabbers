/**
 * Matching a visitor report onto the records a chapter already has.
 *
 * This is the one step in the feature that can quietly merge two different
 * people. A duplicate is irritating and somebody fixes it; a merge takes the
 * other person's history, owner and rating with it and nobody finds out
 * until they ring the wrong number. So the rules below are weighted: never
 * join on a name, and prove it.
 *
 * The planner is pure, so most of this needs no database. The last section
 * runs it over Saltline's real export against their real records, reads
 * only, and writes nothing.
 *
 *   npm run test:visitor-import -- <path-to-report.xls>
 */
import { readFileSync } from "node:fs";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../src/db";
import { crmVisitors, chapters } from "../src/db/schema";
import { parseVisitorReport, type ReportVisitor } from "../src/lib/crm/visitor-report";
import {
  planVisitorImport,
  shouldMarkVisited,
  summariseImport,
  type ExistingVisitor,
} from "../src/lib/crm/visitor-import";
import { emailKey, normaliseText, phoneKey } from "../src/lib/workshop/normalise";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

function row(over: Partial<ReportVisitor> = {}): ReportVisitor {
  const phone = over.phone ?? "";
  return {
    firstName: "Ann", lastName: "Shaw", company: "Shaw Ltd", profession: "Roofer",
    email: "ann@example.co.uk", phone, phoneKey: phoneKey(phone),
    visitDate: "2026-11-11", invitedBy: "Neil Morgan", visitorType: "first_visit",
    ...over,
    ...(over.phone !== undefined ? { phoneKey: phoneKey(over.phone) } : {}),
  };
}

function existing(over: Partial<ExistingVisitor> = {}): ExistingVisitor {
  return {
    id: "v1", nameKey: normaliseText("Ann Shaw"),
    emailKey: emailKey("ann@example.co.uk"), phoneKey: null,
    stage: "to_invite", rating: null, followUpStage: null,
    visitDates: [], createdAt: "2026-01-01",
    ...over,
  };
}

function main() {
  console.log("Somebody the chapter has never seen");
  const fresh = planVisitorImport([row()], []);
  check("is added", fresh.added === 1 && fresh.entries[0]!.outcome === "added");
  check("and enters the process on a first visit", fresh.entries[0]!.entersProcess);
  check("a substitute does not",
    !planVisitorImport([row({ visitorType: "substitute" })], []).entries[0]!.entersProcess);
  check("and is counted as set aside",
    planVisitorImport([row({ visitorType: "guest" })], []).setAside === 1);

  console.log("\nSomebody already on the list");
  const known = existing({ visitDates: ["2026-09-09"] });
  const again = planVisitorImport([row({ visitDate: "2026-11-11" })], [known]);
  check("a new date is added to their history",
    again.entries[0]!.outcome === "visit_added" && again.added === 0);
  check("against the record that was already there",
    again.entries[0]!.target.kind === "existing");
  check("and it becomes their latest visit", again.entries[0]!.becomesLatest);

  // The report covers a rolling window, so consecutive uploads overlap. This
  // is the check that makes uploading twice harmless.
  const same = planVisitorImport([row({ visitDate: "2026-09-09" })], [known]);
  check("the same visit twice changes nothing",
    same.entries[0]!.outcome === "unchanged" && same.visitsAdded === 0);
  const older = planVisitorImport([row({ visitDate: "2026-08-05" })], [known]);
  check("an older visit is recorded but does not become the latest",
    older.entries[0]!.outcome === "visit_added" && !older.entries[0]!.becomesLatest);

  console.log("\nHow two records are joined");
  check("by email, whatever the case",
    planVisitorImport([row({ email: "ANN@Example.co.uk" })], [known])
      .entries[0]!.outcome === "visit_added");
  const byPhone = planVisitorImport(
    [row({ email: "", phone: "+44 7700 900111" })],
    [existing({ emailKey: null, phoneKey: phoneKey("07700900111") })],
  );
  check("by phone, whatever the form",
    byPhone.entries[0]!.outcome === "visit_added", JSON.stringify(byPhone.entries[0]!.outcome));

  // The rule that matters most.
  const sameName = planVisitorImport(
    [row({ email: "different@example.co.uk", phone: "" })],
    [existing()],
  );
  check("NEVER by name alone", sameName.entries[0]!.outcome === "added");
  check("but the name clash is raised for a person to look at",
    sameName.entries[0]!.possibleDuplicate && sameName.needsReview === 1);
  // The one narrow exception, and the reason it exists: a row carrying no
  // email and no phone has nothing else to match on, so refusing to match it
  // does not avoid a merge -- it guarantees a fresh duplicate on every
  // weekly upload, for ever. Caught by the re-upload test below, not by
  // reasoning about it.
  const noContact = planVisitorImport([row({ email: "", phone: "" })], [existing()]);
  check("a row with no contact details at all may join on its name",
    noContact.entries[0]!.outcome === "visit_added",
    noContact.entries[0]!.outcome);
  check("and says that is what it did, every time",
    noContact.entries[0]!.matchedOnName && noContact.needsReview === 1);
  check("but not when two records share that name",
    planVisitorImport([row({ email: "", phone: "" })],
      [existing({ id: "a" }), existing({ id: "b" })])
      .entries[0]!.outcome === "added");
  // The rule only bends for a row with nothing else to go on. A row that HAS
  // an email which simply did not match is still never joined.
  check("a row with an email that matched nothing is still never joined",
    planVisitorImport([row({ email: "new@example.co.uk", phone: "" })], [existing()])
      .entries[0]!.outcome === "added");
  check("and a different person entirely is not flagged",
    !planVisitorImport([row({ firstName: "Zoe", email: "zoe@example.co.uk" })], [existing()])
      .entries[0]!.possibleDuplicate);

  console.log("\nWhen the existing data is already duplicated");
  const twice = planVisitorImport([row()], [
    existing({ id: "older", createdAt: "2026-01-01" }),
    existing({ id: "newer", createdAt: "2026-06-01" }),
  ]);
  check("the oldest record wins",
    twice.entries[0]!.target.kind === "existing" &&
      (twice.entries[0]!.target as { id: string }).id === "older");
  check("and it is flagged as needing a look", twice.entries[0]!.ambiguous);

  console.log("\nTwo visits by one person in the same file");
  // The most ordinary thing in a report, and the thing that would create the
  // same person twice if rows were planned independently.
  const both = planVisitorImport(
    [row({ visitDate: "2026-09-09" }), row({ visitDate: "2026-11-11" })],
    [],
  );
  check("creates them once", both.added === 1);
  check("and files the second visit against the first row",
    both.entries[1]!.outcome === "visit_added" &&
      both.entries[1]!.target.kind === "new" &&
      (both.entries[1]!.target as { byEntry: number }).byEntry === 0);

  console.log("\nComing back round to be re-rated");
  const rated = existing({ visitDates: ["2026-09-09"], rating: 2 });
  check("a rated visitor who visits again is put back in the queue",
    planVisitorImport([row({ visitDate: "2026-11-11" })], [rated]).entries[0]!.backToRate);
  check("somebody already on the board is left alone",
    !planVisitorImport([row({ visitDate: "2026-11-11" })],
      [existing({ visitDates: ["2026-09-09"], rating: 1, followUpStage: "link_sent" })],
    ).entries[0]!.backToRate);
  check("and a substitute does not put anybody back in the queue",
    !planVisitorImport([row({ visitDate: "2026-11-11", visitorType: "substitute" })], [rated])
      .entries[0]!.backToRate);

  console.log("\nThe pipeline catches up with reality");
  check("somebody invited who has now visited moves on",
    shouldMarkVisited("to_invite") && shouldMarkVisited("invited") &&
      shouldMarkVisited("visit_booked"));
  // Conclusions somebody reached deliberately are not overwritten.
  check("but a decision already taken is not undone",
    !shouldMarkVisited("joined") && !shouldMarkVisited("not_now") &&
      !shouldMarkVisited("visited"));

  console.log("\nRunning the same file twice");
  // Applying a plan and re-planning must settle: this is what "overlapping
  // uploads never duplicate" actually means.
  const start: ExistingVisitor[] = [];
  const rows = [
    row({ visitDate: "2026-09-09" }),
    row({ visitDate: "2026-11-11" }),
    row({ firstName: "Ben", lastName: "Tate", email: "ben@example.co.uk", visitDate: "2026-11-11" }),
  ];
  const first = planVisitorImport(rows, start);
  // Apply it, crudely but faithfully.
  const after: ExistingVisitor[] = [];
  first.entries.forEach((entry, index) => {
    if (entry.outcome === "added") {
      after.push(existing({
        id: `made-${index}`,
        nameKey: normaliseText(`${entry.visitor.firstName} ${entry.visitor.lastName}`),
        emailKey: emailKey(entry.visitor.email),
        phoneKey: entry.visitor.phoneKey,
        visitDates: [entry.visitor.visitDate],
      }));
    } else if (entry.outcome === "visit_added" && entry.target.kind === "new") {
      after[entry.target.byEntry === 0 ? 0 : after.length - 1]!
        .visitDates.push(entry.visitor.visitDate);
    }
  });
  // Including the row that has nothing to match on, which is the one that
  // duplicated on every upload until this was fixed.
  const contactless = [row({ firstName: "Eve", lastName: "Hart", email: "", phone: "" })];
  const once = planVisitorImport(contactless, []);
  const eve = existing({
    id: "eve", nameKey: normaliseText("Eve Hart"), emailKey: null, phoneKey: null,
    visitDates: [contactless[0]!.visitDate],
  });
  check("a contactless row is created once",
    once.added === 1);
  check("and is NOT created again on the next upload",
    planVisitorImport(contactless, [eve]).added === 0,
    `${planVisitorImport(contactless, [eve]).added} would be added again`);

  const second = planVisitorImport(rows, after);
  check("the second run adds nobody",
    second.added === 0 && second.visitsAdded === 0, JSON.stringify({
      added: second.added, visits: second.visitsAdded,
    }));
  check("and reports everything as already recorded",
    second.unchanged === rows.length);

  console.log("\nWhat the upload says afterwards");
  check("it counts what changed",
    summariseImport(first).startsWith("2 new visitors, 1 repeat visit added"),
    summariseImport(first));
  check("one of something is not pluralised",
    summariseImport(planVisitorImport([row()], [])).startsWith("1 new visitor."),
    summariseImport(planVisitorImport([row()], [])));
  check("a file with nothing new in it says so",
    summariseImport(planVisitorImport([row({ visitDate: "2026-09-09" })], [known]))
      .includes("already recorded"));
  // Most of a real report is substitutes; "22 rows, 8 to rate" reads as a bug
  // unless the other fourteen are accounted for out loud.
  check("and the set-aside ones are accounted for",
    summariseImport(planVisitorImport([row({ visitorType: "substitute" })], []))
      .includes("set aside"));

  return finish();
}

async function live() {
  const path = process.argv[2];
  if (!path) return;

  console.log(`\nA dry run against real records: ${path.split("/").pop()}`);
  const parsed = parseVisitorReport(readFileSync(path, "utf8"));
  if (!parsed.ok) { check("the report parses", false, parsed.error); return; }

  const [chapter] = await db
    .select({ id: chapters.id, name: chapters.name })
    .from(chapters)
    .where(eq(chapters.slug, "saltline"));
  if (!chapter) { check("saltline exists", false); return; }

  const rows = await db
    .select({
      id: crmVisitors.id, nameKey: crmVisitors.nameKey,
      emailKey: crmVisitors.emailKey, phoneKey: crmVisitors.phoneKey,
      stage: crmVisitors.stage, rating: crmVisitors.rating,
      followUpStage: crmVisitors.followUpStage, createdAt: crmVisitors.createdAt,
    })
    .from(crmVisitors)
    .where(and(eq(crmVisitors.chapterId, chapter.id), isNull(crmVisitors.archivedAt)));

  const theirs: ExistingVisitor[] = rows.map((r) => ({
    id: r.id, nameKey: r.nameKey, emailKey: r.emailKey, phoneKey: r.phoneKey,
    stage: r.stage, rating: r.rating, followUpStage: r.followUpStage,
    visitDates: [], createdAt: r.createdAt.toISOString(),
  }));

  const plan = planVisitorImport(parsed.report.visitors, theirs);
  console.log(`     ${theirs.length} visitors already on record`);
  console.log(`     ${parsed.report.visitors.length} rows in the report`);
  console.log(`     ${summariseImport(plan)}`);
  console.log(`     into the process: ${plan.intoProcess}, set aside: ${plan.setAside}`);

  check("every row got a decision", plan.entries.length === parsed.report.visitors.length);
  check("nothing was matched on a name alone",
    plan.entries.every((e) => !(e.outcome !== "added" && e.possibleDuplicate)));
  check("the totals add up",
    plan.added + plan.visitsAdded + plan.unchanged === plan.entries.length);
  // Running it twice must be a no-op, which is the property that lets Harry
  // upload every week without thinking about it.
  const asIf: ExistingVisitor[] = [
    ...theirs,
    ...plan.entries.filter((e) => e.outcome === "added").map((e, i) => ({
      id: `made-${i}`,
      nameKey: normaliseText(`${e.visitor.firstName} ${e.visitor.lastName}`),
      emailKey: emailKey(e.visitor.email), phoneKey: e.visitor.phoneKey,
      stage: "visited", rating: null, followUpStage: null,
      visitDates: parsed.report.visitors
        .filter((v) => emailKey(v.email) === emailKey(e.visitor.email))
        .map((v) => v.visitDate),
      createdAt: "2026-12-03",
    })),
  ];
  const twice = planVisitorImport(parsed.report.visitors, asIf);
  check("uploading the same file again would add nobody",
    twice.added === 0, `${twice.added} would be added`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

function finish() {
  if (!process.argv[2]) {
    console.log(`\n${pass} passed, ${fail} failed`);
    if (fail > 0) process.exit(1);
  }
}

main();
live().catch((error) => { console.error(error); process.exit(1); });
