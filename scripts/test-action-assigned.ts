/**
 * "Somebody has given you a follow-up."
 *
 * Two things are worth proving here, and they are the two that were wrong.
 *
 * The first is restraint: the leadership team works through a list assigning
 * jobs to themselves, and an email for every one of those is how a chapter
 * learns to filter this sender. So the test asserts the cases that send
 * NOTHING as carefully as the one that sends.
 *
 * The second is the link. Every email in this app has at some point pointed
 * at the first chapter's host because one env value was easier than passing
 * a chapter around -- ten Saltline members were welcomed to somebody else's
 * pipeline that way. So the whole path runs against a real throwaway
 * chapter, with a stand-in sender, and the address and the host are read
 * back out of what it would have sent.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { chapters, crmVisitors } from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import { addChapterMember } from "../src/lib/platform/chapter-members";
import {
  skipTellingOwner,
  tellOwnerAboutAction,
} from "../src/lib/crm/action-assigned";
import {
  buildActionAssignedEmail,
  dueInWords,
} from "../src/lib/email/crm-action-assigned-email";
import { normaliseText } from "../src/lib/workshop/normalise";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

type Row = Record<string, unknown>;
async function realCounts(): Promise<string> {
  const r = await db.execute(sql`
    select (select count(*)::int from crm_visitors) visitors,
           (select count(*)::int from crm_follow_up_actions) actions,
           (select count(*)::int from members) members`);
  return JSON.stringify(((Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[])[0]);
}

const SETTINGS = {
  chapterName: "BNI Saltline",
  chapterLogoUrl: null,
  websiteUrl: "https://example.co.uk",
  meetingDay: "Wednesday",
  venueName: "The Orange Tree",
};

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  console.log("Who is worth an email");
  check("nobody owns it, nobody is told",
    skipTellingOwner({ ownerMemberId: null, byMemberId: "a" }) === "nobody owns it");
  // The one that stops this becoming a filter rule.
  check("a job you gave yourself is not news to you",
    skipTellingOwner({ ownerMemberId: "a", byMemberId: "a" }) ===
      "they wrote it themselves");
  check("somebody else's job is",
    skipTellingOwner({ ownerMemberId: "b", byMemberId: "a" }) === null);
  check("no address, no email",
    skipTellingOwner({ ownerMemberId: "b", byMemberId: "a", ownerEmail: "" }) ===
      "no email address on their record");
  check("and nothing to somebody who has left",
    skipTellingOwner({
      ownerMemberId: "b", byMemberId: "a",
      ownerEmail: "b@example.co.uk", ownerStatus: "former",
    }) === "not an active member");

  console.log("\nHow it reads");
  check("today is today", dueInWords("2026-12-04", "2026-12-04") === "today");
  check("tomorrow is tomorrow", dueInWords("2026-12-05", "2026-12-04") === "tomorrow");
  check("further off is a date people write",
    dueInWords("2026-12-11", "2026-12-04") === "Fri 11 Dec",
    dueInWords("2026-12-11", "2026-12-04"));
  check("and a date already gone says so",
    dueInWords("2026-12-01", "2026-12-04").includes("already past"));

  const email = buildActionAssignedEmail({
    settings: SETTINGS,
    ownerFirstName: "Harry",
    assignedBy: "Bex Mottershead",
    visitorName: "Pat Example",
    visitorCompany: "Example Joinery",
    action: "Ring about the application",
    dueOn: "2026-12-04",
    dueTime: "10:00",
    today: "2026-12-04",
    visitorUrl: "https://saltline-crm.example/follow-up?visitor=abc",
  });
  check("the subject says who asked and who it is about",
    email.subject.includes("Bex Mottershead") && email.subject.includes("Pat Example"),
    email.subject);
  check("and that it is today",
    email.subject.endsWith("today"), email.subject);
  check("the chapter is named, not assumed",
    email.subject.startsWith("BNI Saltline"));
  check("the job and the date are in the body",
    email.html.includes("Ring about the application") &&
      email.html.includes("Due today at 10:00"));
  check("with a link to the record",
    email.html.includes("https://saltline-crm.example/follow-up?visitor=abc"));
  // The Done tap belongs on the day, in the morning email, where the
  // one-tap token lives. A tick on a job nobody has started means nothing,
  // so this email carries no reminder link to press.
  check("but no one-tap link on a job not started",
    !email.html.includes("/r/"), "a reminder token got in");
  check("the plain text carries the same",
    email.text.includes("Ring about the application") &&
      email.text.includes("Due today at 10:00"));

  // ---- Against a database ------------------------------------------------
  const slug = `assign-test-${Date.now().toString(36)}`;
  const made = await createChapter({
    name: "Assign Test", slug,
    venueName: "Nowhere", venueAddress: "Nowhere",
    meetingDay: "Wednesday", meetingStart: "10:30", meetingEnd: "12:00",
    seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
  });
  if (!made.ok) { check("the throwaway chapter", false, made.error); return finish(); }

  try {
    const person = async (first: string, status: "active" | "former") => {
      const made2 = await addChapterMember(made.chapterId, {
        firstName: first, lastName: "Tester",
        email: `${first.toLowerCase()}-${slug}@example.co.uk`,
        company: "Test Co", bniSeat: "", phone: "",
        powerTeam: null, status,
      } as never);
      if (!made2.ok) throw new Error(`${first}: ${made2.error}`);
      return made2.id!;
    };

    const owner = await person("Ola", "active");
    const assigner = await person("Bex", "active");
    const gone = await person("Gus", "former");

    const [visitor] = await db.insert(crmVisitors).values({
      chapterId: made.chapterId, name: "Pat Example", company: "Example Joinery",
      nameKey: normaliseText("Pat Example"), companyKey: normaliseText("Example Joinery"),
      stage: "visited" as const,
    }).returning({ id: crmVisitors.id });

    // Stands in for Resend: nothing leaves, and what would have left is
    // readable.
    const outbox: { to: string; subject: string; html: string }[] = [];
    const spy = async (sent: { to: string; subject: string; html: string }) => {
      outbox.push(sent);
    };

    const job = {
      chapterId: made.chapterId,
      visitorId: visitor!.id,
      action: "Ring about the application",
      dueOn: new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }),
      dueTime: "10:00",
    };

    console.log("\nAssigned to somebody else");
    const told = await tellOwnerAboutAction(
      { ...job, ownerMemberId: owner, byMemberId: assigner },
      spy,
    );
    check("it goes", told.sent, told.sent ? "" : told.why);
    check("and says whose name is on it",
      told.sent && told.ownerFirstName === "Ola");
    check("to the owner, not the person who wrote it",
      outbox[0]?.to === `ola-${slug}@example.co.uk`, outbox[0]?.to ?? "nothing sent");
    check("signed by their own chapter",
      outbox[0]?.subject.startsWith("Assign Test") === true, outbox[0]?.subject);
    check("naming the person who assigned it",
      outbox[0]?.subject.includes("Bex Tester") === true, outbox[0]?.subject);
    // The bug this app has shipped twice: the link to another chapter's CRM.
    check("the link goes to THIS chapter's CRM, with the visitor on it",
      outbox[0]?.html.includes(`${slug}-crm.`) === true &&
        outbox[0]?.html.includes(visitor!.id) === true,
      (outbox[0]?.html.match(/https:\/\/[^"]*follow-up[^"]*/) ?? ["no link"])[0]);

    console.log("\nAnd when it should not");
    const own = await tellOwnerAboutAction(
      { ...job, ownerMemberId: assigner, byMemberId: assigner },
      spy,
    );
    check("nothing for a job you gave yourself",
      !own.sent && own.why === "they wrote it themselves");
    const nobody = await tellOwnerAboutAction(
      { ...job, ownerMemberId: null, byMemberId: assigner },
      spy,
    );
    check("nothing when nobody owns it", !nobody.sent);
    const left = await tellOwnerAboutAction(
      { ...job, ownerMemberId: gone, byMemberId: assigner },
      spy,
    );
    check("nothing to a member who has left",
      !left.sent && left.why === "not an active member", left.sent ? "sent" : left.why);
    // An owner from another chapter is refused upstream too, but a
    // notification is not the place to find that out.
    const elsewhere = await tellOwnerAboutAction(
      { ...job, ownerMemberId: made.chapterId, byMemberId: assigner },
      spy,
    );
    check("and nothing to somebody who is not in this chapter",
      !elsewhere.sent && elsewhere.why === "owner not found", elsewhere.sent ? "sent" : elsewhere.why);
    check("so exactly one email came out of all that", outbox.length === 1,
      String(outbox.length));

    console.log("\nIt cannot break the follow-up it is about");
    const broken = await tellOwnerAboutAction(
      { ...job, ownerMemberId: owner, byMemberId: assigner },
      async () => { throw new Error("Resend is down"); },
    );
    check("a failed send is reported, not thrown",
      !broken.sent && broken.why === "Resend is down",
      broken.sent ? "sent" : broken.why);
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
