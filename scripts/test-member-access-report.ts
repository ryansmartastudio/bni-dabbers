/**
 * Who has and has not used the CRM.
 *
 * The report behind /platform/access and its download. It reads EVERY
 * chapter's members, which is the whole reason it is gated on
 * `platform_admins` -- so the tests here are mostly about buckets and
 * tenancy: that each kind of member lands in the right column, and that no
 * chapter's people turn up under another chapter's heading.
 *
 * Four members are seeded because four of them are easy to get wrong:
 *
 *   signed in        must not be chased
 *   never signed in  must be chased, and must say nobody ever invited them
 *   former member    must be visible but must not count as a chapter's gap
 *   only answered a reminder
 *                    must be chased carefully: answering needs no sign-in,
 *                    so this is somebody doing the work who still shows as
 *                    never having been in
 *
 * Everything is cleaned up, and the real chapters' row counts are compared
 * before and after. No real member's name or email appears here.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  chapters,
  crmReminders,
  crmVisitors,
  memberInvites,
  members,
  workshopParticipants,
  workshopSessions,
} from "../src/db/schema";
import { normaliseText } from "../src/lib/workshop/normalise";
import {
  getMemberAccessReport,
  invitedWhen,
  ukDate,
  type MemberAccessReport,
} from "../src/lib/platform/member-access-report";
import {
  buildMemberAccessWorkbook,
  memberAccessFilename,
} from "../src/lib/platform/member-access-workbook";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

type Row = Record<string, unknown>;
async function realCounts(): Promise<string> {
  const result = await db.execute(sql`
    select (select count(*)::int from chapters) c,
           (select count(*)::int from members) m,
           (select count(*)::int from member_invites) i,
           (select count(*)::int from crm_visitors) v,
           (select count(*)::int from crm_reminders) r,
           (select count(*)::int from crm_notes) n,
           (select count(*)::int from crm_follow_up_actions) a,
           (select count(*)::int from workshop_sessions) s,
           (select count(*)::int from workshop_participants) p
  `);
  const rows = (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
  return JSON.stringify(rows[0]);
}

const tag = Math.random().toString(36).slice(2, 8);
const EMAIL = {
  signedIn: `access-a-${tag}@example.co.uk`,
  waiting: `access-b-${tag}@example.co.uk`,
  former: `access-c-${tag}@example.co.uk`,
  reminderOnly: `access-d-${tag}@example.co.uk`,
  offChapter: `access-e-${tag}@example.co.uk`,
};

/** A member row with only the fields this report reads spelled out. */
function person(chapterId: string, first: string, last: string, email: string) {
  return {
    chapterId,
    firstName: first,
    lastName: last,
    company: `${last} Ltd`,
    bniSeat: "Tester",
    email,
    phone: "",
  };
}

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  const [live] = await db
    .insert(chapters)
    .values({ name: `ZZ Access Test ${tag}`, slug: `zz-access-${tag}`, isActive: true })
    .returning({ id: chapters.id, name: chapters.name });
  const [dark] = await db
    .insert(chapters)
    .values({ name: `ZZ Access Off ${tag}`, slug: `zz-access-off-${tag}`, isActive: false })
    .returning({ id: chapters.id });

  if (!live || !dark) throw new Error("could not seed the throwaway chapters");

  try {
    const welcomed = new Date("2025-10-01T09:00:00Z");

    const [a] = await db.insert(members).values({
      ...person(live.id, "Anna", "Ashwell", EMAIL.signedIn),
      clerkUserId: `user_accesstest_${tag}`,
      crmWelcomeSentAt: welcomed,
    }).returning({ id: members.id });

    const [b] = await db.insert(members).values(
      // No welcome and no invite: the one who must not be chased for
      // ignoring an email nobody sent.
      person(live.id, "Ben", "Barlow", EMAIL.waiting),
    ).returning({ id: members.id });

    const [c] = await db.insert(members).values({
      ...person(live.id, "Cara", "Cleaver", EMAIL.former),
      status: "former",
    }).returning({ id: members.id });

    const [d] = await db.insert(members).values(
      person(live.id, "Dee", "Dunn", EMAIL.reminderOnly),
    ).returning({ id: members.id });

    await db.insert(members).values(
      person(dark.id, "Eve", "Elwood", EMAIL.offChapter),
    );

    if (!a || !b || !c || !d) throw new Error("could not seed the members");

    await db.insert(memberInvites).values({
      memberId: d.id,
      email: EMAIL.reminderOnly,
      sentAt: new Date("2025-10-02T09:00:00Z"),
    });

    // Dee has answered a morning reminder and done nothing else. That needs
    // a visitor to hang the reminder on, added by nobody, so the visitor
    // itself credits no member with any activity.
    const [visitor] = await db.insert(crmVisitors).values({
      chapterId: live.id,
      name: "Throwaway Visitor",
      nameKey: normaliseText("Throwaway Visitor"),
      companyKey: "",
    }).returning({ id: crmVisitors.id });
    if (!visitor) throw new Error("could not seed the visitor");

    const answered = new Date("2025-11-20T07:30:00Z");
    await db.insert(crmReminders).values({
      chapterId: live.id,
      visitorId: visitor.id,
      memberId: d.id,
      dueAt: new Date("2025-11-20T07:00:00Z"),
      answeredAt: answered,
      answer: "yes",
      tokenHash: `access-test-${tag}`,
      tokenExpiresAt: new Date("2025-12-20T07:00:00Z"),
    });

    // Ben turned up to a workshop, which records a normalised NAME and no
    // member id. The join is what this proves.
    const [session] = await db.insert(workshopSessions).values({
      chapterId: live.id,
      isLive: false,
    }).returning({ id: workshopSessions.id });
    if (!session) throw new Error("could not seed the workshop session");
    await db.insert(workshopParticipants).values({
      sessionId: session.id,
      memberName: "Ben Barlow",
      memberKey: normaliseText("Ben Barlow"),
      team: "none",
    });

    const report = await getMemberAccessReport();
    const mine = report.chapters.find((one) => one.chapterId === live.id);
    const ours = report.members.filter((one) => one.chapterId === live.id);
    const find = (email: string) => ours.find((one) => one.email === email);

    console.log("The chapter's figures");
    check("the live chapter is in the report", Boolean(mine));
    check("the former member is not counted as active",
      mine?.activeMembers === 3, String(mine?.activeMembers));
    check("one has signed in", mine?.signedIn === 1, String(mine?.signedIn));
    check("two have not", mine?.yetToSignIn === 2, String(mine?.yetToSignIn));
    // Answering a reminder is doing something, even without ever signing in.
    check("one has done something",
      mine?.haveDoneSomething === 1, String(mine?.haveDoneSomething));
    check("one was never invited",
      mine?.neverInvited === 1, String(mine?.neverInvited));
    check("the percentage is rounded, not a fraction",
      mine?.percentSignedIn === 33, String(mine?.percentSignedIn));

    console.log("\nEach member in the right bucket");
    check("the signed-in member is not on the chasing list",
      !mine?.waiting.some((one) => one.email === EMAIL.signedIn));
    check("the never-signed-in member is",
      mine?.waiting.some((one) => one.email === EMAIL.waiting) === true);
    check("so is the one who has only answered a reminder",
      mine?.waiting.some((one) => one.email === EMAIL.reminderOnly) === true);
    // Chasing somebody who has left the chapter is the clearest way to make
    // this report stop being trusted.
    check("the former member is not",
      !mine?.waiting.some((one) => one.email === EMAIL.former));
    check("but the former member is still listed in full",
      find(EMAIL.former)?.status === "former");
    check("the chasing list is in surname order",
      mine?.waiting.map((one) => one.email).join(",") ===
        `${EMAIL.waiting},${EMAIL.reminderOnly}`,
      mine?.waiting.map((one) => one.email).join(",") ?? "");

    console.log("\nThe columns that stop somebody being chased unfairly");
    check("answering a reminder is counted",
      find(EMAIL.reminderOnly)?.remindersAnswered === 1,
      String(find(EMAIL.reminderOnly)?.remindersAnswered));
    check("and dates the member's last activity",
      ukDate(find(EMAIL.reminderOnly)?.lastActive ?? null) === "20/11/2025",
      String(find(EMAIL.reminderOnly)?.lastActive));
    check("it does not invent a sign-in",
      find(EMAIL.reminderOnly)?.hasAccount === false);
    check("a member matched by name at a workshop is flagged",
      find(EMAIL.waiting)?.atWorkshop === true);
    check("and one who was not is not",
      find(EMAIL.signedIn)?.atWorkshop === false);
    check("somebody nobody ever emailed says so",
      invitedWhen(find(EMAIL.waiting)!) === "Never invited");
    check("a welcome email shows its date",
      invitedWhen(find(EMAIL.signedIn)!) === "01/10/2025",
      invitedWhen(find(EMAIL.signedIn)!));
    // An invite counts as having been told, so Dee is chased but not as
    // somebody the chapter forgot.
    check("an invite counts as having been invited",
      find(EMAIL.reminderOnly)?.neverInvited === false);
    check("doing nothing at all reads as nothing",
      find(EMAIL.waiting)?.activity === 0);

    console.log("\nOne chapter cannot see another's members");
    check("every row on this chapter's card belongs to it",
      mine?.waiting.every((one) => one.chapterId === live.id) === true);
    check("exactly the four members seeded here are listed",
      ours.length === 4, String(ours.length));
    const elsewhere = report.chapters.filter((one) => one.chapterId !== live.id);
    check("no other chapter's chasing list holds one of them",
      elsewhere.every((chapter) =>
        chapter.waiting.every((one) => !Object.values(EMAIL).includes(one.email))));
    check("and no other chapter's members appear under this one",
      ours.every((one) => Object.values(EMAIL).includes(one.email)));
    // A chapter that has been switched off is not a chapter anybody chases.
    check("a switched-off chapter is left out entirely",
      !report.members.some((one) => one.email === EMAIL.offChapter));

    console.log("\nThe spreadsheet says the same thing");
    const workbook = buildMemberAccessWorkbook(report);
    check("it has the three sheets",
      workbook.worksheets.map((sheet) => sheet.name).join(",") ===
        "Yet to sign in,Everyone,By chapter",
      workbook.worksheets.map((sheet) => sheet.name).join(","));

    const chase = workbook.getWorksheet("Yet to sign in")!;
    const chaseRow = rowWith(chase, EMAIL.waiting);
    check("the never-invited member is on the chasing sheet", Boolean(chaseRow));
    check("with the warning in the welcome column",
      chaseRow?.includes("Never invited") === true, JSON.stringify(chaseRow));
    check("and the workshop column filled in",
      chaseRow?.[7] === "Yes", JSON.stringify(chaseRow));
    const reminderRow = rowWith(chase, EMAIL.reminderOnly);
    check("the reminder answerer is named as one",
      reminderRow?.[6] === "Yes (1)", JSON.stringify(reminderRow));

    const everyone = workbook.getWorksheet("Everyone")!;
    check("the former member is on the everyone sheet",
      Boolean(rowWith(everyone, EMAIL.former)));
    check("and is not shown as signed in",
      rowWith(everyone, EMAIL.former)?.[7] === "No");

    const summary = workbook.getWorksheet("By chapter")!;
    const summaryRow = rowWith(summary, live.name);
    check("the chapter's line matches its figures",
      JSON.stringify(summaryRow?.slice(0, 7)) ===
        JSON.stringify([live.name, 3, 1, 2, 1, 1, "33%"]),
      JSON.stringify(summaryRow));

    check("the download is named after the day it was taken",
      memberAccessFilename(report) ===
        `crm-access-${report.generatedAt.slice(0, 10)}.xlsx`,
      memberAccessFilename(report));

    console.log("\nThe report answers only what it can");
    check("it carries no last-seen field",
      !("lastSeen" in (find(EMAIL.signedIn) as unknown as Row)));
    check("the totals are the sum of the chapters",
      report.activeMembers ===
        report.chapters.reduce((total, one) => total + one.activeMembers, 0));
    check("and so is the gap",
      report.yetToSignIn ===
        report.chapters.reduce((total, one) => total + one.yetToSignIn, 0));
    check("every chasing row is somebody with no account",
      report.chapters.every((chapter) =>
        chapter.waiting.every((one) => !one.hasAccount && one.status === "active")));
    report satisfies MemberAccessReport;
  } finally {
    await db.delete(chapters).where(eq(chapters.id, live.id));
    await db.delete(chapters).where(eq(chapters.id, dark.id));
  }

  const after = await realCounts();
  console.log(`\nAFTER  ${after}`);
  check("the real chapters are untouched", before === after, `${before} -> ${after}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

/** The first row of a sheet containing this text, as plain values. */
function rowWith(sheet: import("exceljs").Worksheet, text: string): unknown[] | null {
  let found: unknown[] | null = null;
  sheet.eachRow((row) => {
    if (found) return;
    const values = (row.values as unknown[]).slice(1);
    if (values.some((value) => value === text)) found = values;
  });
  return found;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
