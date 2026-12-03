/**
 * The conversion board, the meeting calendar, duplicates and the stats.
 *
 * Three of these are arithmetic somebody will read off a wall and believe,
 * so the tests are mostly about the ways a number can be quietly wrong: a
 * denominator that counted Christmas, a conversion rate that counted
 * substitutes, a card that stopped going red because somebody nudged it
 * backwards and forwards.
 *
 * The merge is the dangerous one and gets the longest section. It is the
 * only operation in the whole feature that takes one person's history and
 * puts it on another record.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  chapters, chapterSettings, crmFollowUpActions, crmNotes, crmVisitors, crmVisits,
} from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import {
  chaseAfterDays, conversionCounts, daysInStage, markJoined, markNotProceeding,
  moveToStage, needsChasing, nextStage, previousStage, reopen, boardCards,
} from "../src/lib/crm/conversion-board";
import {
  lastThreeMonths, meetingDatesBetween, meetingYear, meetingsHeld, weekdayIndex,
} from "../src/lib/crm/meeting-calendar";
import { findDuplicateGroups, duplicatesIn, mergeVisitors } from "../src/lib/crm/duplicates";
import { conversionLine, headlineStats, workQueues } from "../src/lib/crm/follow-up-stats";
import { FILTER_LABELS, filterCounts, listFollowUpVisitors } from "../src/lib/crm/follow-up-list";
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
           (select count(*)::int from crm_visits) visits,
           (select count(*)::int from crm_notes) notes`);
  return JSON.stringify(((Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[])[0]);
}

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  console.log("The meeting calendar");
  check("a day it can read", weekdayIndex("Wednesday") === 3 && weekdayIndex(" thursday ") === 4);
  // A mistyped day shows no meetings and makes somebody look, rather than
  // quietly counting the wrong mornings.
  check("and one it cannot", weekdayIndex("Wensday") === null);
  const sept = meetingDatesBetween("Wednesday", "2026-09-01", "2026-09-30");
  check("every Wednesday in September", sept.length === 5 && sept[0] === "2026-09-02",
    sept.join(" "));
  check("the window's own edges are included",
    meetingDatesBetween("Wednesday", "2026-09-02", "2026-09-02").length === 1);
  check("a backwards window is empty, not an error",
    meetingDatesBetween("Wednesday", "2026-09-30", "2026-09-01").length === 0);
  check("a mistyped day gives nothing rather than Mondays",
    meetingDatesBetween("Wensday", "2026-09-01", "2026-09-30").length === 0);

  // Saltline's real range: eleven Wednesdays, eight with visitors. The file
  // cannot tell you which three were holidays, which is the whole argument
  // for ticking them.
  const window = meetingDatesBetween("Wednesday", "2026-09-01", "2026-11-11");
  check("Saltline's window holds eleven Wednesdays", window.length === 11,
    String(window.length));
  check("and the holidays come off the denominator",
    meetingsHeld({ meetingDay: "Wednesday", from: "2026-09-01", to: "2026-11-11",
      notHeld: ["2026-10-07", "2026-10-28"] }) === 9);
  const year = meetingYear({ meetingDay: "Thursday", year: 2026,
    notHeld: ["2026-12-24", "2026-12-31"], today: new Date("2026-12-03T12:00:00Z") });
  check("a year of Thursdays is generated for the screen",
    year.length === 53 || year.length === 52, String(year.length));
  check("with the ticked ones marked as not held",
    year.filter((d) => !d.held).length === 2);
  check("and the past marked, so the screen can grey it",
    year.find((d) => d.date === "2026-01-01")?.past === true &&
      year.find((d) => d.date === "2026-12-24")?.past === false);
  const three = lastThreeMonths(new Date("2026-12-03T09:00:00Z"));
  check("the reporting window is the last three months",
    three.from === "2026-09-03" && three.to === "2026-12-03",
    `${three.from} -> ${three.to}`);

  console.log("\nWhen a card goes red");
  // A 1 said they were ready to apply; a 2 asked a question. One of those
  // goes cold in a day.
  check("a 1 is chased after a day and a 2 after two",
    chaseAfterDays("follow_up", 1) === 1 && chaseAfterDays("follow_up", 2) === 2);
  check("and the later columns have their own patience",
    chaseAfterDays("link_sent", 1) === 3 && chaseAfterDays("applied", 1) === 2 &&
      chaseAfterDays("approved", 1) === 7);
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  check("two days on a 1 is overdue",
    needsChasing({ stage: "follow_up", rating: 1, since: ago(2) }));
  check("two days on a 2 is not, yet",
    !needsChasing({ stage: "follow_up", rating: 2, since: ago(2) }));
  check("a card with no timestamp is not nagged about",
    !needsChasing({ stage: "follow_up", rating: 1, since: null }));
  check("days are whole days", daysInStage(ago(3)) === 3 && daysInStage(null) === 0);
  check("the columns run in order",
    nextStage("follow_up") === "link_sent" && nextStage("approved") === null &&
      previousStage("link_sent") === "follow_up" && previousStage("follow_up") === null);

  console.log("\nSpotting two records for one person");
  const candidate = (over: Partial<Parameters<typeof findDuplicateGroups>[0][number]>) => ({
    id: "x", name: "Ann Shaw", nameKey: normaliseText("Ann Shaw"),
    emailKey: null, phoneKey: null, email: null, phone: null,
    company: null, lastVisitDate: null,
    createdAt: "2026-01-01", ...over,
  });
  const byName = findDuplicateGroups([
    candidate({ id: "a" }), candidate({ id: "b" }),
  ]);
  check("two records with one name", byName.length === 1 && byName[0]!.reason === "name");
  const byEmail = findDuplicateGroups([
    candidate({ id: "a", nameKey: "ann shaw", emailKey: "a@b.co" }),
    candidate({ id: "b", nameKey: "a shaw", emailKey: "a@b.co" }),
  ]);
  check("two records with one email, whatever the names",
    byEmail.length === 1 && byEmail[0]!.reason === "email");
  // A pair matching on both is reported once, on the stronger evidence.
  const bothWays = findDuplicateGroups([
    candidate({ id: "a", emailKey: "a@b.co" }), candidate({ id: "b", emailKey: "a@b.co" }),
  ]);
  check("a pair matching twice is reported once, as an email match",
    bothWays.length === 1 && bothWays[0]!.reason === "email");
  check("different people are left alone",
    findDuplicateGroups([
      candidate({ id: "a", nameKey: "ann shaw", emailKey: "a@b.co" }),
      candidate({ id: "b", nameKey: "zoe bell", emailKey: "z@b.co" }),
    ]).length === 0);
  check("and a blank key never groups anybody",
    findDuplicateGroups([
      candidate({ id: "a", nameKey: "", emailKey: null }),
      candidate({ id: "b", nameKey: "", emailKey: null }),
    ]).length === 0);

  // ---- Against a database ------------------------------------------------
  const slug = `board-test-${Date.now().toString(36)}`;
  const made = await createChapter({
    name: "Board Test", slug,
    venueName: "Nowhere", venueAddress: "Nowhere",
    meetingDay: "Wednesday", meetingStart: "10:30", meetingEnd: "12:00",
    seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
  });
  if (!made.ok) { check("the throwaway chapter", false, made.error); return finish(); }

  try {
    const add = async (over: Partial<typeof crmVisitors.$inferInsert>) => {
      const [v] = await db.insert(crmVisitors).values({
        chapterId: made.chapterId, name: "Val Visitor", nameKey: normaliseText("Val Visitor"),
        companyKey: "", stage: "visited" as const, ...over,
      } as typeof crmVisitors.$inferInsert).returning({ id: crmVisitors.id });
      return v!.id;
    };

    console.log("\nMoving a card");
    const one = await add({ rating: 1, followUpStage: "follow_up", followUpStageAt: new Date() });
    check("forward works",
      (await moveToStage({ chapterId: made.chapterId, visitorId: one,
        stage: "link_sent", byMemberId: null })).ok);
    const [sent] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, one));
    check("and stamps when they first got there",
      sent!.followUpStage === "link_sent" && sent!.linkSentAt !== null);

    const stamped = sent!.linkSentAt!;
    await moveToStage({ chapterId: made.chapterId, visitorId: one, stage: "follow_up", byMemberId: null });
    await moveToStage({ chapterId: made.chapterId, visitorId: one, stage: "link_sent", byMemberId: null });
    const [again] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, one));
    // Otherwise nudging a card to and fro would make somebody look freshly
    // contacted every time, and the chase clock would never fire.
    check("going back and forward does not reset that stamp",
      again!.linkSentAt?.getTime() === stamped.getTime());
    check("though it does reset how long they have been sitting there",
      again!.followUpStageAt !== null && again!.followUpStageAt! > stamped);

    const cards = await boardCards(made.chapterId);
    check("they are on the board", cards.length === 1 && cards[0]!.stage === "link_sent");
    check("with their rating and how long they have been there",
      cards[0]!.rating === 1 && cards[0]!.daysHere === 0);

    console.log("\nEndings");
    const quiet = await add({ rating: 2, followUpStage: "link_sent", followUpStageAt: new Date() });
    check("not proceeding, but keep in touch",
      (await markNotProceeding({ chapterId: made.chapterId, visitorId: quiet,
        reason: "went_quiet", keep: true, byMemberId: null })).ok);
    const [kept] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, quiet));
    check("drops them to a 3 and off the board",
      kept!.rating === 3 && kept!.followUpStage === null && kept!.notProceedingReason === "went_quiet");
    check("without closing them", kept!.closedAt === null);

    const gone = await add({ rating: 1, followUpStage: "applied", followUpStageAt: new Date() });
    await markNotProceeding({ chapterId: made.chapterId, visitorId: gone,
      reason: "joined_another", keep: false, byMemberId: null });
    const [closed] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, gone));
    check("closing them does close them",
      closed!.stage === "not_now" && closed!.closedAt !== null);
    check("and they can be reopened, because nothing here is final",
      (await reopen({ chapterId: made.chapterId, visitorId: gone, byMemberId: null })).ok);
    const [back] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, gone));
    check("back to visited, with the reason cleared",
      back!.stage === "visited" && back!.notProceedingAt === null);

    check("joining takes them off the board",
      (await markJoined({ chapterId: made.chapterId, visitorId: one, byMemberId: null })).ok);
    const [joined] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, one));
    check("and says so in both places",
      joined!.stage === "joined" && joined!.joinedAt !== null && joined!.followUpStage === null);

    console.log("\nHow many ever got that far");
    const counts = await conversionCounts(made.chapterId);
    // The point of first-reached stamps: this one has joined and is off the
    // board, and still counts as having sent a link and applied.
    check("somebody who has moved on still counts where they have been",
      counts.linkSent >= 1 && counts.joined === 1,
      JSON.stringify(counts));

    console.log("\nThe merge");
    const keepId = await add({
      name: "Dee Dup", nameKey: normaliseText("Dee Dup"),
      email: "dee@example.co.uk", emailKey: "dee@example.co.uk",
      company: "Dup Ltd", rating: 2,
    });
    const mergeId = await add({
      name: "Dee Dup", nameKey: normaliseText("Dee Dup"),
      phone: "07700900999", phoneKey: "07700900999",
      category: "Plumber", followUpOwnerMemberId: null,
    });
    await db.insert(crmVisits).values([
      { visitorId: keepId, visitDate: "2026-09-02", visitType: "first_visit" },
      { visitorId: mergeId, visitDate: "2026-10-14", visitType: "repeat_visitor", invitedBy: "Neil Morgan" },
      // A date both records already hold: it must not be duplicated across.
      { visitorId: mergeId, visitDate: "2026-09-02", visitType: "first_visit" },
    ]);
    await db.insert(crmFollowUpActions).values({
      visitorId: mergeId, action: "Ring Dee", dueOn: "2026-12-10",
    });

    const groups = await duplicatesIn(made.chapterId);
    check("the pair is spotted", groups.some((g) =>
      g.members.length === 2 && g.members.every((m) => m.name === "Dee Dup")));

    check("the merge runs",
      (await mergeVisitors({ chapterId: made.chapterId, keepId, mergeId, byMemberId: null })).ok);

    const [survivor] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, keepId));
    check("blanks were filled from the other record",
      survivor!.phoneKey === "07700900999" && survivor!.category === "Plumber");
    // Nothing already typed on the record somebody chose to keep may change
    // under them.
    check("but nothing already there was overwritten",
      survivor!.company === "Dup Ltd" && survivor!.rating === 2);

    const survivorVisits = await db.select().from(crmVisits)
      .where(eq(crmVisits.visitorId, keepId));
    check("the visits came across", survivorVisits.length === 2,
      `${survivorVisits.length} visits`);
    check("without duplicating a date they both had",
      survivorVisits.filter((v) => v.visitDate === "2026-09-02").length === 1);
    check("and the headline was rebuilt from the combined history",
      survivor!.lastVisitDate === "2026-10-14" && survivor!.lastInvitedBy === "Neil Morgan",
      `${survivor!.lastVisitDate} / ${survivor!.lastInvitedBy}`);
    check("the follow-up came too",
      (await db.select().from(crmFollowUpActions)
        .where(eq(crmFollowUpActions.visitorId, keepId))).length === 1);

    const [folded] = await db.select().from(crmVisitors).where(eq(crmVisitors.id, mergeId));
    // Kept rather than deleted, so a merge somebody regrets is readable.
    check("the folded record is kept and points at the survivor",
      folded!.mergedIntoVisitorId === keepId && folded!.archivedAt !== null);
    check("and is no longer offered as a duplicate",
      (await duplicatesIn(made.chapterId)).every((g) =>
        !g.members.some((m) => m.id === mergeId)));
    check("the log says what happened",
      (await db.select().from(crmNotes).where(and(
        eq(crmNotes.visitorId, keepId), eq(crmNotes.kind, "merged")))).length === 1);
    check("merging a record into itself is refused",
      !(await mergeVisitors({ chapterId: made.chapterId, keepId, mergeId: keepId, byMemberId: null })).ok);
    check("and merging one that has already gone",
      !(await mergeVisitors({ chapterId: made.chapterId, keepId, mergeId, byMemberId: null })).ok);

    console.log("\nThe numbers on the front page");
    await db.update(chapterSettings)
      .set({ meetingsNotHeld: ["2026-10-07"] })
      .where(eq(chapterSettings.chapterId, made.chapterId));
    const stats = await headlineStats(made.chapterId, new Date("2026-11-20T09:00:00Z"));
    check("it knows which day they meet", stats.meetingDay === "Wednesday");
    check("and takes the holiday off the denominator",
      stats.meetingsHeld === meetingDatesBetween("Wednesday", stats.from, stats.to).length - 1,
      `${stats.meetingsHeld} meetings held`);
    check("visitors per meeting is a division, never Infinity",
      Number.isFinite(stats.visitorsPerMeeting));
    check("the conversion line says the sample, not just a percentage",
      conversionLine(stats).includes("of ") || conversionLine(stats).includes("No first-time"),
      conversionLine(stats));

    const queues = await workQueues(made.chapterId, new Date("2026-12-20T09:00:00Z"));
    check("the work queues count what there is to do",
      queues.applicationsSent >= 1, JSON.stringify(queues));
    check("and an action nobody did is overdue", queues.overdue === 1, JSON.stringify(queues));

    // These two count the same piles and are shown side by side, so when
    // they differed the screen put a tab badge of 0 next to a queue count
    // of 1 for the same people. A substitute carrying an old rating was
    // what exposed it.
    const tabs = await filterCounts(made.chapterId, new Date("2026-12-20T09:00:00Z"));
    check("every tab badge agrees with its queue count",
      tabs.to_rate === queues.toRate && tabs.ones === queues.ones &&
        tabs.twos === queues.twos && tabs.threes === queues.threes &&
        tabs.subs === queues.subsAndGuests && tabs.overdue === queues.overdue &&
        tabs.sent === queues.applicationsSent,
      `${JSON.stringify(tabs)} vs ${JSON.stringify(queues)}`);
    // And the list behind a tab is as long as the badge says.
    for (const key of ["to_rate", "ones", "twos", "threes", "subs"] as const) {
      const rows = await listFollowUpVisitors({ chapterId: made.chapterId, filter: key,
        today: new Date("2026-12-20T09:00:00Z") });
      check(`the "${FILTER_LABELS[key]}" list is as long as its badge`,
        rows.length === tabs[key], `${rows.length} rows, badge ${tabs[key]}`);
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
