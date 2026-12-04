/**
 * Follow-up owners in the morning email.
 *
 * The existing suite covers the visitor half, which has been running every
 * morning for weeks. This covers what was added to it, and the thing worth
 * proving is restraint: a nudge goes out the day before and once when it is
 * late, and never again, because an email that arrives every morning about
 * the same job is one people make a filter for.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  chapters, crmFollowUpActions, crmNotes, crmVisitors,
} from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import { addChapterMember } from "../src/lib/platform/chapter-members";
import {
  answerDone, markActionReminderSent, recordActionReminder,
  resolveReminderToken, selectDueActions,
} from "../src/lib/crm/reminders";
import { buildCrmDigestEmail } from "../src/lib/email/crm-digest-email";
import { getChapterSettingsFor } from "../src/lib/settings";
import { normaliseText } from "../src/lib/workshop/normalise";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

type Row = Record<string, unknown>;
async function realCounts(): Promise<string> {
  const r = await db.execute(sql`
    select (select count(*)::int from crm_reminders) reminders,
           (select count(*)::int from crm_visitors) visitors,
           (select count(*)::int from crm_notes) notes`);
  return JSON.stringify(((Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[])[0]);
}

const day = (from: Date, days: number) =>
  new Date(from.getTime() + days * 86_400_000).toISOString().slice(0, 10);

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  console.log("The email itself");
  const settings = {
    chapterName: "BNI Saltline", chapterLogoUrl: null,
    websiteUrl: "https://example.co.uk", meetingDay: "Wednesday",
    venueName: "The Orange Tree",
  };
  const both = buildCrmDigestEmail({
    settings, memberFirstName: "Charlotte",
    visitors: [{ name: "Dave Mason", company: "Mason Plumbing", attempt: 1,
      maxAttempts: 4, yesUrl: "https://x/yes", noUrl: "https://x/no" }],
    actions: [{ visitorName: "Pat Example", action: "Ring about the cost",
      dueOn: "2026-12-04", dueTime: "10:00", when: "tomorrow", doneUrl: "https://x/done" }],
  });
  // The whole point of combining: one email, both halves.
  check("one email carries visitors and follow-ups",
    both.html.includes("Dave Mason") && both.html.includes("Ring about the cost"));
  check("each with its own one-tap link",
    both.html.includes("https://x/yes") && both.html.includes("https://x/done"));
  check("the subject says the shape of the morning",
    both.subject.includes("1 visitor to invite") && both.subject.includes("1 follow-up"),
    both.subject);
  check("and names the chapter", both.subject.startsWith("BNI Saltline"));
  check("the plain text has the links too",
    both.text.includes("https://x/done") && both.text.includes("https://x/no"));
  // A bare ISO date in front of a human reads as a database.
  check("dates are written the way people write them",
    both.html.includes("Fri 4 Dec"), "no nice date");

  const late = buildCrmDigestEmail({
    settings, memberFirstName: "Charlotte", visitors: [],
    actions: [{ visitorName: "Pat Example", action: "Ring", dueOn: "2026-11-30",
      dueTime: null, when: "late", doneUrl: "https://x/done" }],
  });

  // The day itself. "Due Thu 4 Dec" on Thursday morning is a sentence the
  // reader has to work out, on the one morning it matters.
  const nowish = buildCrmDigestEmail({
    settings, memberFirstName: "Charlotte", visitors: [],
    actions: [{ visitorName: "Pat Example", action: "Ring about the cost",
      dueOn: "2026-12-04", dueTime: "10:00", when: "today",
      doneUrl: "https://x/done" }],
  });
  check("one due today says today, not a date",
    nowish.html.includes("Due today at 10:00") && !nowish.html.includes("Due Fri 4 Dec"),
    "no due-today wording");
  check("and the subject says so without crying overdue",
    nowish.subject.includes("one due today") && !nowish.subject.includes("overdue"),
    nowish.subject);
  check("the plain text too", nowish.text.includes("Due today at 10:00"));
  check("while a late one still says it was due",
    late.html.includes("Was due") && !late.html.includes("Due today"));
  check("an overdue one says so in the subject", late.subject.includes("overdue"),
    late.subject);
  check("and in the preview line", late.html.includes("1 overdue"));
  check("a member with only follow-ups gets no empty visitor section",
    !late.html.includes("Visitors you put your name to"));

  // ---- Against a database ------------------------------------------------
  const slug = `rem-test-${Date.now().toString(36)}`;
  const made = await createChapter({
    name: "Reminder Test", slug,
    venueName: "Nowhere", venueAddress: "Nowhere",
    meetingDay: "Wednesday", meetingStart: "10:30", meetingEnd: "12:00",
    seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
  });
  if (!made.ok) { check("the throwaway chapter", false, made.error); return finish(); }

  try {
    const person = await addChapterMember(made.chapterId, {
      firstName: "Ola", lastName: "Owner", email: `ola-${slug}@example.co.uk`,
      company: "Test Co", bniSeat: "", phone: "", powerTeam: null, status: "active",
    } as never);
    const ownerId = person.ok ? person.id! : null;

    const [visitor] = await db.insert(crmVisitors).values({
      chapterId: made.chapterId, name: "Pat Example",
      nameKey: normaliseText("Pat Example"), companyKey: "", stage: "visited" as const,
    }).returning({ id: crmVisitors.id });

    const now = new Date("2026-12-03T08:00:00Z");
    const mkAction = async (dueOn: string) => {
      const [a] = await db.insert(crmFollowUpActions).values({
        visitorId: visitor!.id, action: `Ring about ${dueOn}`,
        ownerMemberId: ownerId, dueOn,
      }).returning({ id: crmFollowUpActions.id });
      return a!.id;
    };

    console.log("\nWhich follow-ups are worth an email");
    const tomorrow = await mkAction(day(now, 1));
    const overdue = await mkAction(day(now, -3));
    const nextWeek = await mkAction(day(now, 7));
    const done = await mkAction(day(now, -1));
    await db.update(crmFollowUpActions).set({ doneAt: new Date() })
      .where(eq(crmFollowUpActions.id, done));

    const dueToday = await mkAction(day(now, 0));

    const due = (await selectDueActions(now)).filter((d) => d.chapterId === made.chapterId);
    check("the one due tomorrow", due.some((d) => d.actionId === tomorrow));
    // The hole this suite was written around: an action added after the
    // 08:00 run, due that same day, was nudged for the first time the
    // morning AFTER it was missed.
    check("and the one due today",
      due.some((d) => d.actionId === dueToday && d.when === "today"),
      JSON.stringify(due.map((d) => [d.action, d.when])));
    check("and the one already late",
      due.some((d) => d.actionId === overdue && d.when === "late"));
    // Nudging every day in between is how a reminder becomes a filter rule.
    check("but not one due next week", !due.some((d) => d.actionId === nextWeek));
    check("nor one already ticked off", !due.some((d) => d.actionId === done));
    check("it carries who to email and what about",
      due[0]!.memberEmail.includes("@") && due[0]!.visitorName === "Pat Example");

    console.log("\nSending, once");
    const first = due.find((d) => d.actionId === tomorrow)!;
    const { reminderId, token } = await recordActionReminder(first, now);
    await markActionReminderSent(reminderId, now);
    const again = (await selectDueActions(now)).filter((d) => d.chapterId === made.chapterId);
    check("the same nudge does not go out twice",
      !again.some((d) => d.actionId === tomorrow));
    check("while the overdue one still would",
      again.some((d) => d.actionId === overdue && d.when === "late"));

    console.log("\nTold yesterday, not told again today");
    // A nudge the day before stands in for the day-of one. Two emails on
    // consecutive mornings about one job is how this becomes a filter rule,
    // so the day-of nudge only fires for somebody who was not already told.
    const yesterday = new Date(now.getTime() - 86_400_000);
    // Due today, so from yesterday's run it was the day-before nudge and
    // from this morning's it would be the day-of one.
    const todayOnly = await mkAction(day(now, 0));
    const seen = (await selectDueActions(yesterday)).find(
      (d) => d.actionId === todayOnly,
    );
    check("it was due tomorrow yesterday", seen?.when === "tomorrow", String(seen?.when));
    const stamped = await recordActionReminder(seen!, yesterday);
    await markActionReminderSent(stamped.reminderId, yesterday);
    const nowDue = (await selectDueActions(now)).filter(
      (d) => d.chapterId === made.chapterId,
    );
    check("so the day-of nudge is not sent as well",
      !nowDue.some((d) => d.actionId === todayOnly));
    // But being told on time must not buy silence once it is late.
    const afterwards = (await selectDueActions(
      new Date(now.getTime() + 3 * 86_400_000),
    )).filter((d) => d.chapterId === made.chapterId);
    check("and it is still chased once it is late",
      afterwards.some((d) => d.actionId === todayOnly && d.when === "late"));

    console.log("\nThe link in it");
    const resolved = await resolveReminderToken(token);
    check("resolves", resolved !== null);
    check("and knows it is about an action, not a visitor",
      resolved?.actionId === tomorrow, String(resolved?.actionId));
    check("marking it done works", await answerDone(resolved!));
    const [ticked] = await db.select().from(crmFollowUpActions)
      .where(eq(crmFollowUpActions.id, tomorrow));
    check("the action is done, by them",
      ticked!.doneAt !== null && ticked!.doneByMemberId === ownerId);
    check("and the log says where from",
      (await db.select().from(crmNotes).where(and(
        eq(crmNotes.visitorId, visitor!.id), eq(crmNotes.kind, "action_done"))))
        .some((n) => n.body.includes("morning email")));

    // A mail client prefetching the link and then the member tapping it must
    // not make two entries.
    const doneAt = ticked!.doneAt!;
    await answerDone(resolved!);
    const [twice] = await db.select().from(crmFollowUpActions)
      .where(eq(crmFollowUpActions.id, tomorrow));
    check("pressing it twice changes nothing",
      twice!.doneAt?.getTime() === doneAt.getTime());
    const answered = await resolveReminderToken(token);
    check("and the link now says it is already ticked off",
      answered?.alreadyAnswered === "done", String(answered?.alreadyAnswered));

    console.log("\nAnd it is one email, not two");
    const chapterSettings = await getChapterSettingsFor(made.chapterId);
    const combined = buildCrmDigestEmail({
      settings: chapterSettings, memberFirstName: "Ola",
      visitors: [{ name: "Dave", company: null, attempt: 2, maxAttempts: 4,
        yesUrl: "https://x/yes", noUrl: "https://x/no" }],
      actions: again.filter((d) => d.actionId === overdue).map((d) => ({
        visitorName: d.visitorName, action: d.action, dueOn: d.dueOn,
        dueTime: d.dueTime, when: d.when, doneUrl: "https://x/done",
      })),
    });
    check("a member who is both gets one email covering both",
      combined.html.includes("Dave") && combined.html.includes("Ring about"),
      combined.subject);
    check("signed by their own chapter",
      combined.html.includes("Reminder Test"));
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
