/**
 * Adding a visitor by hand, and the date that field starts on.
 *
 * The walk-in is the one path into the process that does not come from the
 * weekly report, so the thing worth proving is that it lands in exactly the
 * same place: a person, a visit, a log entry, and a record the NEXT upload
 * recognises rather than duplicating.
 *
 * The writes run in a throwaway chapter and the real chapters' row counts
 * are compared before and after, as everywhere else here -- this database is
 * the live one.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { chapters, crmNotes, crmVisitors, crmVisits } from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import { addWalkIn } from "../src/lib/crm/walk-in";
import { importVisitorReport } from "../src/lib/crm/visitor-import-apply";
import { lastMeetingOnOrBefore } from "../src/lib/crm/meeting-calendar";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

type Row = Record<string, unknown>;
async function realCounts(): Promise<string> {
  const r = await db.execute(sql`
    select (select count(*)::int from crm_visitors) visitors,
           (select count(*)::int from crm_visits) visits,
           (select count(*)::int from crm_notes) notes`);
  return JSON.stringify(((Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[])[0]);
}

/** A report in the format BNI Connect actually hands out, for one person. */
function reportFor(chapterName: string, rows: string[]): string {
  return [
    '<?xml version="1.0"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"',
    ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    '<Worksheet ss:Name="Sheet1"><Table>',
    `<Row><Cell><Data ss:Type="String">Chapter: ${chapterName}</Data></Cell></Row>`,
    '<Row>' + [
      "First Name", "Last Name", "Company", "Profession", "Email", "Phone",
      "Visit Date", "Visitor Type", "Invited By",
    ].map((h) => `<Cell><Data ss:Type="String">${h}</Data></Cell>`).join("") + "</Row>",
    ...rows,
    "</Table></Worksheet></Workbook>",
  ].join("\n");
}

function row(cells: string[]): string {
  return "<Row>" + cells
    .map((c) => `<Cell><Data ss:Type="String">${c}</Data></Cell>`)
    .join("") + "</Row>";
}

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}`);

  console.log("\nThe date the form starts on");
  // A Thursday chapter, asked on a Saturday, should offer the Thursday.
  check("a meeting day in the past week is found",
    lastMeetingOnOrBefore("Thursday", new Date("2026-12-05T10:00:00Z")) === "2026-12-03",
    lastMeetingOnOrBefore("Thursday", new Date("2026-12-05T10:00:00Z")));
  check("meeting day today is today",
    lastMeetingOnOrBefore("Thursday", new Date("2026-12-03T10:00:00Z")) === "2026-12-03");
  check("the day before the meeting is last week's",
    lastMeetingOnOrBefore("Thursday", new Date("2026-12-02T10:00:00Z")) === "2026-11-26");
  check("a meeting day nobody can read falls back to today, not to Monday",
    lastMeetingOnOrBefore("Whenever", new Date("2026-12-02T10:00:00Z")) === "2026-12-02");

  const slug = `walkin-test-${Date.now().toString(36)}`;
  const made = await createChapter({
    name: "Walk In Test", slug,
    venueName: "Nowhere", venueAddress: "Nowhere",
    meetingDay: "Thursday", meetingStart: "06:45", meetingEnd: "08:30",
    seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
  });
  if (!made.ok) { check("the throwaway chapter was created", false, made.error); return finish(); }

  try {
    console.log("\nAdding one by hand");
    const added = await addWalkIn({
      chapterId: made.chapterId,
      byMemberId: null,
      byName: "Harry Tester",
      visitor: {
        name: "Wanda Walkin",
        company: "Walkin Ltd",
        profession: "Roofer",
        email: "Wanda@Example.co.uk",
        phone: "07700 900123",
        visitDate: "2026-12-03",
        visitType: "first_visit",
      },
    });
    check("they are added", added.ok, added.ok ? "" : added.error);
    if (!added.ok) return finish();

    const [person] = await db.select().from(crmVisitors)
      .where(eq(crmVisitors.id, added.data.id));
    check("in the pipeline as somebody who has visited",
      person!.stage === "visited" && person!.lastVisitDate === "2026-12-03");
    check("waiting to be rated", person!.rating === null);
    check("the name is split the way the report splits it",
      person!.firstName === "Wanda" && person!.lastName === "Walkin");

    const visits = await db.select().from(crmVisits)
      .where(eq(crmVisits.visitorId, added.data.id));
    check("with a visit recorded", visits.length === 1);
    check("the log says a person put them there",
      (await db.select().from(crmNotes).where(eq(crmNotes.visitorId, added.data.id)))
        .some((n) => n.body.includes("Harry Tester")));

    console.log("\nWhat it refuses");
    const sameEmail = await addWalkIn({
      chapterId: made.chapterId, byMemberId: null, byName: "Harry Tester",
      visitor: {
        name: "Wanda W", email: "wanda@example.co.uk",
        visitDate: "2026-12-03", visitType: "first_visit",
      },
    });
    // Case and spacing are normalised, so the second one has to be caught.
    check("the same email address twice", !sameEmail.ok,
      sameEmail.ok ? "it was added again" : sameEmail.error);

    const samePhone = await addWalkIn({
      chapterId: made.chapterId, byMemberId: null, byName: "Harry Tester",
      visitor: {
        name: "Someone Else", phone: "+447700900123",
        visitDate: "2026-12-03", visitType: "first_visit",
      },
    });
    check("and the same number written differently", !samePhone.ok,
      samePhone.ok ? "it was added again" : samePhone.error);

    const future = await addWalkIn({
      chapterId: made.chapterId, byMemberId: null, byName: "Harry Tester",
      visitor: { name: "Tom Orrow", visitDate: "2099-01-01", visitType: "first_visit" },
    });
    check("a visit that has not happened yet", !future.ok);

    const noName = await addWalkIn({
      chapterId: made.chapterId, byMemberId: null, byName: "Harry Tester",
      visitor: { name: "   ", visitDate: "2026-12-03", visitType: "first_visit" },
    });
    check("and nobody at all", !noName.ok);

    // Two people really can share a name, so that is NOT a refusal.
    const namesake = await addWalkIn({
      chapterId: made.chapterId, byMemberId: null, byName: "Harry Tester",
      visitor: {
        name: "Wanda Walkin", email: "other@example.co.uk",
        visitDate: "2026-12-03", visitType: "first_visit",
      },
    });
    check("but a shared name is not a duplicate", namesake.ok);

    console.log("\nAnd when the report catches up");
    // The whole point: next Thursday's upload has to recognise the person
    // somebody typed in, not add them a second time.
    const report = reportFor("Walk In Test", [
      row(["Wanda", "Walkin", "Walkin Ltd", "Roofer", "wanda@example.co.uk",
           "07700900123", "10/12/2026", "Repeat Visitor", "Harry Tester"]),
    ]);
    const imported = await importVisitorReport({
      chapterId: made.chapterId, fileText: report, byMemberId: null,
    });
    check("the report imports", imported.ok, imported.ok ? "" : imported.error);
    if (imported.ok) {
      check("and finds the one added by hand rather than adding another",
        imported.plan.added === 0 && imported.plan.visitsAdded === 1,
        `added ${imported.plan.added}, visits ${imported.plan.visitsAdded}`);
      const after = await db.select().from(crmVisits)
        .where(eq(crmVisits.visitorId, added.data.id));
      check("so they have two visits and one record", after.length === 2);
    }
  } finally {
    await db.delete(chapters).where(eq(chapters.id, made.chapterId));
  }

  const after = await realCounts();
  console.log(`\nAFTER  ${after}`);
  check("the real chapters are untouched", before === after, `${before} -> ${after}`);
  return finish();
}

function finish() {
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((error) => { console.error(error); process.exit(1); });
