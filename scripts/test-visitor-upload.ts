/**
 * Uploading a visitor report, end to end, against a real database.
 *
 * The planner is tested next door without one. This is the half that writes,
 * so what matters here is different: that uploading the same file twice is
 * harmless, that another chapter's file is refused outright, and that the
 * two real chapters' records are exactly as they were afterwards.
 *
 * Everything happens in a throwaway chapter which is deleted at the end, and
 * the real chapters' row counts are compared before and after.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { chapters, crmNotes, crmVisitors, crmVisits } from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import { importVisitorReport } from "../src/lib/crm/visitor-import-apply";
import { emailKey, normaliseText, phoneKey } from "../src/lib/workshop/normalise";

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
           (select count(*)::int from crm_notes) notes,
           (select count(*)::int from chapters) chapters`);
  return JSON.stringify(((Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[])[0]);
}

const report = readFileSync(
  join(process.cwd(), "scripts/fixtures/visitor-report-sample.xml"),
  "utf8",
);

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  const slug = `vr-test-${Date.now().toString(36)}`;
  // Named so the report's own chapter line matches it. The guard is tested
  // the other way round further down.
  const made = await createChapter({
    name: "Saltline Upload Test",
    slug,
    venueName: "Nowhere",
    venueAddress: "Nowhere",
    meetingDay: "Wednesday",
    meetingStart: "10:30",
    meetingEnd: "12:00",
    seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
  });
  if (!made.ok) { check("the throwaway chapter was created", false, made.error); return; }

  try {
    // Two people the chapter already knows, to exercise both match paths.
    await db.insert(crmVisitors).values([
      {
        chapterId: made.chapterId,
        name: "Ann O'Brien",
        email: "ann@example.co.uk",
        stage: "invited" as const,
        nameKey: normaliseText("Ann O'Brien"),
        companyKey: "",
        emailKey: emailKey("ann@example.co.uk"),
        phoneKey: null,
      },
      {
        // Same name as a row in the report, different email: the case that
        // must be flagged rather than merged.
        chapterId: made.chapterId,
        name: "Ben Tate",
        email: "someone.else@example.co.uk",
        stage: "to_invite" as const,
        nameKey: normaliseText("Ben Tate"),
        companyKey: "",
        emailKey: emailKey("someone.else@example.co.uk"),
        phoneKey: phoneKey("07999000111"),
      },
    ]);

    console.log("Uploading the report");
    const first = await importVisitorReport({
      chapterId: made.chapterId, fileText: report, byMemberId: null,
    });
    check("it imports", first.ok, first.ok ? "" : first.error);
    if (!first.ok) return;
    console.log(`     ${first.summary}`);

    const mine = () =>
      db.select().from(crmVisitors).where(eq(crmVisitors.chapterId, made.chapterId));

    const after = await mine();
    // Five people in the fixture, two already here, one of which matches by
    // email -- so four new records, not five.
    check("the people in the file are there",
      after.length === 6, `${after.length} records`);

    const ann = after.find((v) => v.emailKey === "ann@example.co.uk")!;
    check("somebody already known was not duplicated",
      after.filter((v) => v.emailKey === "ann@example.co.uk").length === 1);
    check("and their pipeline caught up with reality",
      ann.stage === "visited", ann.stage);
    check("their latest visit is on the record",
      ann.lastVisitDate === "2026-09-09" && ann.lastVisitType === "first_visit",
      `${ann.lastVisitDate} / ${ann.lastVisitType}`);
    check("with who invited them", ann.lastInvitedBy === "Charlotte Thomasson");

    // The one that must NOT have been merged.
    const tates = after.filter((v) => v.nameKey === normaliseText("Ben Tate"));
    check("a name clash made a second record, not a merge", tates.length === 2,
      `${tates.length} Ben Tates`);
    check("and the new one kept its own email",
      tates.some((v) => v.emailKey === "ben@example.co.uk"));

    const newcomer = after.find((v) => v.emailKey === "cara@example.co.uk")!;
    check("a brand new person starts at visited, not at to-invite",
      newcomer.stage === "visited");
    check("their profession came across", newcomer.category === "Accountant");
    check("their name was split for the messages",
      newcomer.firstName === "Cara" && newcomer.lastName === "Webb");
    check("a substitute is recorded as one",
      newcomer.lastVisitType === "substitute", String(newcomer.lastVisitType));
    // Addresses are in the file and are nobody's business here.
    check("no address came with them",
      !JSON.stringify(after).includes("Test Street"));

    const visits = await db
      .select()
      .from(crmVisits)
      .where(sql`${crmVisits.visitorId} in (select id from crm_visitors where chapter_id = ${made.chapterId})`);
    check("every visit was recorded", visits.length === 5, `${visits.length} visits`);
    check("and each one knows its type and who invited them",
      visits.every((v) => v.visitType !== null) &&
        visits.some((v) => v.invitedBy === "Neil Morgan"));

    const notes = await db
      .select()
      .from(crmNotes)
      .where(and(eq(crmNotes.chapterId, made.chapterId), eq(crmNotes.kind, "visit_added")));
    check("the activity log says what happened", notes.length === 5, `${notes.length} notes`);
    check("including that one needs a look",
      notes.some((n) => n.body.includes("Possible duplicate")));

    console.log("\nUploading the very same file again");
    // The report covers a rolling window, so this is the normal case rather
    // than a mistake.
    const second = await importVisitorReport({
      chapterId: made.chapterId, fileText: report, byMemberId: null,
    });
    check("it is accepted", second.ok);
    check("and changes nothing at all",
      second.ok && second.plan.added === 0 && second.plan.visitsAdded === 0,
      second.ok ? JSON.stringify({ added: second.plan.added, visits: second.plan.visitsAdded }) : "");
    check("so the records are as they were", (await mine()).length === 6);
    const visitsAgain = await db
      .select()
      .from(crmVisits)
      .where(sql`${crmVisits.visitorId} in (select id from crm_visitors where chapter_id = ${made.chapterId})`);
    check("and no visit was written twice", visitsAgain.length === 5,
      `${visitsAgain.length} visits`);
    check("it says so rather than claiming to have done something",
      second.ok && second.summary.includes("already recorded"),
      second.ok ? second.summary : "");

    console.log("\nThe other chapter's file");
    // Harry downloads both chapters' reports from the same screen on the same
    // afternoon. Uploading the wrong one would not look like a mistake
    // afterwards; it would look like five new visitors.
    const wrong = await createChapter({
      name: "Dabbers Upload Test",
      slug: `${slug}-d`,
      venueName: "Nowhere", venueAddress: "Nowhere",
      meetingDay: "Thursday", meetingStart: "06:45", meetingEnd: "08:30",
      seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
    });
    if (wrong.ok) {
      try {
        const refused = await importVisitorReport({
          chapterId: wrong.chapterId, fileText: report, byMemberId: null,
        });
        check("is refused outright", !refused.ok);
        check("naming both chapters, so the mistake is obvious",
          !refused.ok && refused.error.includes("Saltline") && refused.error.includes("Dabbers"),
          !refused.ok ? refused.error : "");
        check("and nothing was written",
          (await db.select().from(crmVisitors)
            .where(eq(crmVisitors.chapterId, wrong.chapterId))).length === 0);
      } finally {
        await db.delete(chapters).where(eq(chapters.id, wrong.chapterId));
      }
    }

    console.log("\nFiles that are not a report");
    const rubbish = await importVisitorReport({
      chapterId: made.chapterId, fileText: "not,a,report\n1,2,3", byMemberId: null,
    });
    check("are refused", !rubbish.ok);
    check("and change nothing", (await mine()).length === 6);
  } finally {
    await db.delete(chapters).where(eq(chapters.id, made.chapterId));
  }

  const after = await realCounts();
  console.log(`\nAFTER  ${after}`);
  check("the real chapters are untouched", before === after, `${before} -> ${after}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((error) => { console.error(error); process.exit(1); });
