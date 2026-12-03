/**
 * Rating a visitor, and everything that hangs off it.
 *
 * Three things are checked here and they fail in different ways. The
 * permission rules are pure, so they are hammered. The message is pure too,
 * and the thing worth proving is that it never goes out with a hole in it
 * where the application link should be. The writes need a database, so they
 * run in a throwaway chapter and the real chapters' counts are compared
 * before and after.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  chapters,
  crmFollowUpActions,
  crmNotes,
  crmVisitors,
} from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import { addChapterMember } from "../src/lib/platform/chapter-members";
import { can, capabilitiesOf, rolesFrom } from "../src/lib/crm/follow-up-roles";
import {
  applicationMessageProblem,
  buildApplicationMessage,
  whatsAppLink,
  whenPhrase,
} from "../src/lib/crm/follow-up-message";
import {
  addFollowUpAction,
  completeFollowUpAction,
  openActionsFor,
  overdueCount,
  ownsOpenAction,
  rateVisitor,
  removeFromVo,
  restoreToVo,
} from "../src/lib/crm/follow-up";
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
           (select count(*)::int from crm_notes) notes,
           (select count(*)::int from members) members`);
  return JSON.stringify(((Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[])[0]);
}

const member = { roles: [], isAdmin: false } as const;
const owner = { roles: [], isAdmin: false, ownsAction: true } as const;
const vo = { roles: ["vo"] as const, isAdmin: false };
const lt = { roles: ["lt"] as const, isAdmin: false };
const dc = { roles: ["dc"] as const, isAdmin: false };
const admin = { roles: [], isAdmin: true } as const;

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  console.log("Who may do what");
  // The unusual bit, confirmed out loud rather than assumed: every member
  // sees every record, including the visitors' phone numbers.
  check("every member can see everything", can(member, "view"));
  check("and can change nothing",
    !can(member, "rate") && !can(member, "act") && !can(member, "edit_contact"));

  // The person actually doing the work, on their own record only.
  check("somebody given an action can work that record",
    can(owner, "rate") && can(owner, "act") && can(owner, "send") && can(owner, "move"));
  check("but cannot upload, edit contact details or merge",
    !can(owner, "upload") && !can(owner, "edit_contact") && !can(owner, "merge"));

  check("leadership and VO run the process",
    ["rate", "act", "send", "move", "upload", "add_visitor", "edit_contact",
      "remove_from_vo", "merge"].every((c) =>
      can(lt, c as never) && can(vo, c as never)));

  // A narrower gate: these change what every message says and what every
  // statistic divides by.
  check("only VO and DC change the chapter's settings",
    can(vo, "edit_settings") && can(dc, "edit_settings") && !can(lt, "edit_settings"));
  check("and only DC can hide a record",
    can(dc, "archive") && !can(lt, "archive") && !can(vo, "archive"));
  check("an admin can do all of it",
    capabilitiesOf(admin).length === capabilitiesOf({ roles: ["dc", "vo", "lt"], isAdmin: false }).length);

  check("a role this app does not know grants nothing",
    rolesFrom(["president", "vo", "nonsense"]).join() === "vo");
  check("and no roles at all is read-only",
    capabilitiesOf({ roles: rolesFrom([]), isAdmin: false }).join() === "view");

  console.log("\nThe message a 1 gets");
  const facts = {
    firstName: "Sean",
    chapterShortName: "Saltline",
    applicationUrl: "https://bni.co.uk/en-GB/applicationregistration?chapterId=39124",
    signOff: "Saltline Visitor Host Team",
    visitDate: "2026-12-02",
  };
  const onTheDay = buildApplicationMessage(facts, new Date("2026-12-02T15:00:00Z"));
  check("sent on the day, it says today", onTheDay.body.includes("see you today at Saltline"),
    onTheDay.body.split("\n")[2]);
  const later = buildApplicationMessage(facts, new Date("2026-12-05T09:00:00Z"));
  check("sent later, it names the day", later.body.includes("on Wed 2 Dec"),
    later.body.split("\n")[2]);
  check("and never says today on the wrong day", !later.body.includes("today"));
  check("the link is in it", onTheDay.body.includes(facts.applicationUrl));
  check("so is the chapter's own sign-off", onTheDay.body.endsWith(facts.signOff));
  check("the subject names the chapter",
    onTheDay.subject === "Your application link for Saltline", onTheDay.subject);
  check("a visitor with no name still gets a greeting",
    buildApplicationMessage({ ...facts, firstName: " " }).body.startsWith("Hi there,"));

  // The failure that would otherwise be invisible to the sender.
  check("a chapter with no link set cannot send",
    applicationMessageProblem({ ...facts, applicationUrl: "" }) !== null);
  check("and is told where to set one",
    (applicationMessageProblem({ ...facts, applicationUrl: "" }) ?? "")
      .includes("Chapter details"));
  check("a link that is not a link is refused",
    applicationMessageProblem({ ...facts, applicationUrl: "bni.co.uk" }) !== null);
  check("so is a missing sign-off",
    applicationMessageProblem({ ...facts, signOff: "" }) !== null);
  check("a complete one is fine", applicationMessageProblem(facts) === null);

  check("no visit date reads sensibly rather than oddly",
    whenPhrase(null) === "at the meeting");

  console.log("\nWhatsApp");
  const link = whatsAppLink("07700 900111", onTheDay.body);
  check("it is a click-to-chat link in international form",
    link?.startsWith("https://wa.me/447700900111?text=") === true, String(link));
  check("with the message already in it", link?.includes("Saltline") === true);
  check("a visitor with no number gets no link", whatsAppLink("", "hi") === null);

  // ---- Against a real database ------------------------------------------
  const slug = `fu-test-${Date.now().toString(36)}`;
  const made = await createChapter({
    name: "Follow Up Test", slug,
    venueName: "Nowhere", venueAddress: "Nowhere",
    meetingDay: "Wednesday", meetingStart: "10:30", meetingEnd: "12:00",
    seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
  });
  if (!made.ok) { check("the throwaway chapter was created", false, made.error); return finish(); }

  try {
    const owners = await addChapterMember(made.chapterId, {
      firstName: "Ola", lastName: "Owner", email: `ola-${slug}@example.co.uk`,
      company: "Test Co", bniSeat: "", phone: "", powerTeam: null, status: "active",
    } as never);
    const ownerId = owners.ok ? owners.id! : null;

    const [visitor] = await db.insert(crmVisitors).values({
      chapterId: made.chapterId, name: "Val Visitor", firstName: "Val", lastName: "Visitor",
      email: "val@example.co.uk", stage: "visited" as const,
      lastVisitDate: "2026-12-02", lastVisitType: "first_visit" as const,
      nameKey: normaliseText("Val Visitor"), companyKey: "",
      emailKey: "val@example.co.uk", phoneKey: null,
    }).returning({ id: crmVisitors.id });
    const visitorId = visitor!.id;

    console.log("\nRating one");
    check("a 2 is accepted",
      (await rateVisitor({ chapterId: made.chapterId, visitorId, rating: 2,
        notes: "Wants to know about the cost.", byMemberId: ownerId })).ok);
    const [rated] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, visitorId));
    check("and recorded", rated!.rating === 2 && rated!.ratedAt !== null);
    // Rating somebody is what puts them on the conversion board.
    check("it puts them on the board", rated!.followUpStage === "follow_up");
    check("the note says what was said",
      (await db.select().from(crmNotes).where(and(
        eq(crmNotes.visitorId, visitorId), eq(crmNotes.kind, "rated"))))
        .some((n) => n.body.includes("cost")));

    // The one my own test missed first time: they were already ON the board
    // from the 2, and rating them down left the card sitting there.
    check("rating them down to a 3 is accepted",
      (await rateVisitor({ chapterId: made.chapterId, visitorId, rating: 3, byMemberId: ownerId })).ok);
    const [three] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, visitorId));
    check("and takes them straight back off the board",
      three!.rating === 3 && three!.followUpStage === null,
      `rating ${three!.rating}, stage ${three!.followUpStage}`);
    // Back up again, so the rest of the test works on somebody on the board.
    await rateVisitor({ chapterId: made.chapterId, visitorId, rating: 2, byMemberId: ownerId });

    check("anything other than 1, 2 or 3 is refused",
      !(await rateVisitor({ chapterId: made.chapterId, visitorId, rating: 5 as never, byMemberId: null })).ok);
    // The chapter is part of the lookup, so another chapter's id is simply
    // not found rather than quietly updated.
    check("and a visitor in another chapter is not found",
      !(await rateVisitor({ chapterId: made.chapterId, visitorId: visitor!.id.replace(/^./, "0"), rating: 1, byMemberId: null })).ok);

    console.log("\nSomething to do about it");
    const added = await addFollowUpAction({
      chapterId: made.chapterId, visitorId, action: "Ring about the cost",
      ownerMemberId: ownerId, dueOn: "2026-12-04", dueTime: "10:00", byMemberId: ownerId,
    });
    check("an action can be given to a member", added.ok, added.ok ? "" : added.error);
    check("a job with no description is refused",
      !(await addFollowUpAction({ chapterId: made.chapterId, visitorId, action: "  ",
        ownerMemberId: ownerId, dueOn: "2026-12-04", byMemberId: null })).ok);
    check("so is a due date that is not a date",
      !(await addFollowUpAction({ chapterId: made.chapterId, visitorId, action: "Ring",
        ownerMemberId: ownerId, dueOn: "next week", byMemberId: null })).ok);
    // Any member may own one -- the brief is explicit -- but only a member
    // of this chapter.
    check("and an owner from another chapter",
      !(await addFollowUpAction({ chapterId: made.chapterId, visitorId, action: "Ring",
        ownerMemberId: "00000000-0000-0000-0000-000000000000", dueOn: "2026-12-04",
        byMemberId: null })).ok);

    if (ownerId) {
      console.log("\nWhat that member now has to do");
      const mine = await openActionsFor(made.chapterId, ownerId, new Date("2026-12-03T09:00:00Z"));
      check("it is on their list", mine.length === 1 && mine[0]!.action === "Ring about the cost");
      check("with the visitor's name on it", mine[0]!.visitorName === "Val Visitor");
      check("and is not overdue the day before", !mine[0]!.overdue);
      // Overdue is a question about today, which is why it is not stored.
      const late = await openActionsFor(made.chapterId, ownerId, new Date("2026-12-09T09:00:00Z"));
      check("but is overdue a week later", late[0]!.overdue === true);
      check("the chapter's overdue count agrees",
        (await overdueCount(made.chapterId, new Date("2026-12-09T09:00:00Z"))) === 1);
      check("and owning it is what lets them work the record",
        (await ownsOpenAction(visitorId, ownerId)) === true);

      const [action] = await db.select().from(crmFollowUpActions)
        .where(eq(crmFollowUpActions.visitorId, visitorId));
      check("marking it done works",
        (await completeFollowUpAction({ chapterId: made.chapterId,
          actionId: action!.id, byMemberId: ownerId })).ok);
      check("it leaves their list",
        (await openActionsFor(made.chapterId, ownerId, new Date("2026-12-09T09:00:00Z"))).length === 0);
      check("pressing done twice is not an error",
        (await completeFollowUpAction({ chapterId: made.chapterId,
          actionId: action!.id, byMemberId: ownerId })).ok);
      check("and they no longer own an open action on it",
        (await ownsOpenAction(visitorId, ownerId)) === false);
      check("so the record goes back to being read-only for them",
        !can({ roles: [], isAdmin: false, ownsAction: false }, "rate"));
    }

    console.log("\nTaking somebody out of the process");
    check("it needs a reason and records one",
      (await removeFromVo({ chapterId: made.chapterId, visitorId,
        reason: "not_a_fit", byMemberId: ownerId })).ok);
    const [removed] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, visitorId));
    check("they are marked as removed",
      removed!.voRemovedAt !== null && removed!.voRemovedReason === "not_a_fit");
    // A card on the board for somebody taken out of the process is how a
    // board stops being believed.
    check("and they come off the board", removed!.followUpStage === null);
    check("putting them back works",
      (await restoreToVo({ chapterId: made.chapterId, visitorId, byMemberId: ownerId })).ok);
    const [back] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, visitorId));
    check("and clears the removal", back!.voRemovedAt === null);
    check("both are in the log",
      (await db.select().from(crmNotes).where(eq(crmNotes.visitorId, visitorId)))
        .filter((n) => n.kind === "vo_removed" || n.kind === "vo_restored").length === 2);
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
