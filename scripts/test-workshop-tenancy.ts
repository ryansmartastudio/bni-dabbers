/**
 * Two chapters running a workshop at the same time.
 *
 * This is the suite that matters most, because every failure in it is a data
 * leak rather than a bug. Before this work every one of these reads ignored
 * the chapter: newestLiveSession() took whichever session in the database was
 * newest, so a second chapter's phones, board, admin panel and portal would
 * all have landed on the first chapter's session.
 *
 * Both chapters are throwaway, and the real chapter's counts are compared
 * before and after.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  chapters,
  members,
  crmVisitors,
  workshopContacts,
  workshopSessions,
} from "../src/db/schema";
import { getChapterBySlug } from "../src/lib/chapters";
import { promoteWorkshopSession } from "../src/lib/crm/visitors";
import { SITE_CHAPTER_SLUG } from "../src/lib/chapter-host";
import { getBlockedNames } from "../src/lib/workshop/contacts";
import {
  getLiveSession,
  liveConstants,
  listWorkshopSessions,
} from "../src/lib/workshop/session";
import {
  getPortalSessionId,
  listPortalSessions,
  resolvePortalSessionId,
} from "../src/lib/workshop/portal";
import { createChapterSettings } from "../src/lib/settings";
import {
  hashAdminSecret,
  isValidAdminSecretFor,
  setWorkshopAdminSecret,
} from "../src/lib/workshop/admin";
import {
  createChapterSeats,
  deleteChapterSeats,
  getChapterTeams,
  renameSeat,
} from "../src/lib/workshop/seats";
import { buildSeatIndex, seatTeamFor } from "../src/lib/crm/map-adapter";
import { getWorkshopRoster } from "../src/lib/workshop/roster";
import {
  DEFAULT_CONSTANTS,
  MAX_SEATS_PER_TEAM,
  NO_TEAM,
  TEAMS,
  teamTargetFor,
} from "../src/lib/workshop/config";
import { getBoardSnapshot, validateInput } from "../src/lib/workshop/contacts";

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
           (select count(*)::int from workshop_sessions) s,
           (select count(*)::int from workshop_contacts) wc,
           (select count(*)::int from crm_visitors) v
  `);
  const rows = (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
  return JSON.stringify(rows[0]);
}

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  const stamp = Date.now();
  const made: string[] = [];

  async function makeChapter(label: string) {
    const slug = `zz-tenancy-${label}-${stamp}`;
    const [chapter] = await db
      .insert(chapters)
      .values({ name: `Throwaway ${label}`, slug })
      .returning();
    const id = chapter!.id;
    made.push(id);

    await createChapterSettings(id, {
      chapterName: `Throwaway ${label}`,
      venueName: `${label} Hall`,
      venueAddress: "Nowhere",
      meetingDay: "Tuesday",
      meetingStart: "07:00",
      meetingEnd: "08:30",
      // Deliberately unlike the shipped defaults, and unlike each other, so
      // a figure that leaked from somewhere else is visible as a wrong number
      // rather than hiding behind a plausible one.
      // Bravo's is deliberately impossible: a share over 1, which is what
      // one chapter actually had stored. It must never reach a slide.
      visitorRate: label === "alpha" ? "0.4" : "1.6",
      conversionRate: label === "alpha" ? "0.11" : "0.19",
      referralsGivenPerMember: "1.5",
      referralsReceivedPerMember: "1.5",
      tyfcbAmount: label === "alpha" ? "123456" : "654321",
    });

    await db.insert(members).values({
      chapterId: id,
      firstName: label,
      lastName: "Tester",
      company: "Test Co",
      bniSeat: "Tester",
      phone: "00000 000000",
      email: `zz-tenancy-${label}-${stamp}@example.test`,
      status: "active",
      slug: `zz-tenancy-${label}-${stamp}`,
    });

    return id;
  }

  try {
    const alpha = await makeChapter("alpha");
    const bravo = await makeChapter("bravo");

    console.log("Each chapter gets its own live session");
    // Created in this order deliberately: bravo's is the newest in the whole
    // database, which is exactly what the old unscoped read returned.
    const liveAlpha = await getLiveSession(alpha);
    const liveBravo = await getLiveSession(bravo);

    check("they are two different sessions", liveAlpha.id !== liveBravo.id);
    check("alpha's belongs to alpha", liveAlpha.chapterId === alpha);
    check("bravo's belongs to bravo", liveBravo.chapterId === bravo);
    // The one that would have failed before: asking again for alpha must not
    // hand back the newer chapter's session.
    check("asking for alpha again still gets alpha's, not the newest",
      (await getLiveSession(alpha)).id === liveAlpha.id);
    check("and asking twice does not create a second",
      (await getLiveSession(alpha)).id === liveAlpha.id);

    console.log("\nThe closing slides argue from this chapter's figures");
    // The four PALMS rates were taken from the chapter; the head count and
    // the referral total were not, so they stayed at the shipped defaults --
    // which are one particular chapter's. Those two are the numbers the room
    // can check, which is what made it the worst of the six to get wrong.
    const alphaNumbers = await liveConstants(liveAlpha);
    check("the head count is this chapter's, not the default 34",
      alphaNumbers.membersToday === 1,
      String(alphaNumbers.membersToday));
    check("the visitor rate is this chapter's",
      alphaNumbers.visitorRate === 0.4, String(alphaNumbers.visitorRate));
    check("the referral total is not the shipped chapter's",
      alphaNumbers.tyfcbLast12Months !== DEFAULT_CONSTANTS.tyfcbLast12Months,
      String(alphaNumbers.tyfcbLast12Months));
    // A session created before the form refused an impossible share still
    // carries it, and the projector is the worst place to find out.
    check("an impossible share never reaches the slide",
      alphaNumbers.visitorRate <= 1, String(alphaNumbers.visitorRate));

    const bravoNumbers = await liveConstants(liveBravo);
    check("and two chapters do not share one set",
      bravoNumbers.conversionRate !== alphaNumbers.conversionRate,
      `${bravoNumbers.conversionRate} vs ${alphaNumbers.conversionRate}`);
    check("a stored 1.6 falls back rather than printing 160%",
      bravoNumbers.visitorRate <= 1, String(bravoNumbers.visitorRate));

    const realChapter = await getChapterBySlug(SITE_CHAPTER_SLUG);
    check("the real chapter's live session is neither of them",
      realChapter
        ? ![liveAlpha.id, liveBravo.id].includes(
            (await getLiveSession(realChapter.id)).id,
          )
        : false);

    console.log("\nNames added to one do not appear in the other");
    await db.insert(workshopContacts).values({
      sessionId: liveAlpha.id,
      contactName: "Alpha Visitor",
      nameKey: "alpha visitor",
      company: "Alpha Co",
      companyKey: "alpha co",
      category: "Builder",
      seatTeam: "pt",
      round: 1,
      seatIndex: 0,
      submitterName: "alpha Tester",
      submitterTeam: "pt",
      points: 1,
    });

    console.log("\nWho added the most, when there are no teams to rank");
    // The board's ticker and its scoreboard both read the submitter's TEAM,
    // and a chapter without power teams records "none" for every row -- so
    // the "just added" strip stayed empty all night while the room filled
    // it, and there was nothing to compete on at all.
    // A row submitted by somebody with NO power team, which is every row in
    // a chapter that runs without them.
    await db.insert(workshopContacts).values({
      sessionId: liveAlpha.id,
      contactName: "Unteamed Visitor",
      nameKey: "unteamed visitor",
      company: "Unteamed Co",
      companyKey: "unteamed co",
      category: "Plumber",
      seatTeam: "pt",
      round: 2,
      seatIndex: 1,
      submitterName: "alpha Tester",
      submitterTeam: NO_TEAM,
      points: 1,
    });

    const board = await getBoardSnapshot(liveAlpha.id, await getChapterTeams(alpha));
    check("a contact from somebody with no power team reaches the ticker",
      board.recent.some((row) => row.byTeam === null),
      JSON.stringify(board.recent.map((r) => r.byTeam)));
    check("and it used to be dropped entirely",
      board.recent.length === 2, String(board.recent.length));
    check("the member is on the standings",
      board.byMember.length === 1 &&
        board.byMember[0]?.name === "alpha Tester",
      JSON.stringify(board.byMember));
    check("with both of their names counted",
      board.byMember[0]?.contacts === 2 && board.byMember[0]?.points === 2,
      JSON.stringify(board.byMember[0]));

    console.log("\nSending a night's contacts to the CRM");
    // Nothing in any interface called the promote action, so this had only
    // ever been done by running a script against the database by hand -- and
    // that script read the deployment's default chapter, so it could not
    // have done it for anybody but the first one.
    const sent = await promoteWorkshopSession(alpha, liveAlpha.id);
    // Both of this session's contacts, counted rather than hardcoded so the
    // section above is free to add another.
    const [{ n: nightCount } = { n: 0 }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(workshopContacts)
      .where(eq(workshopContacts.sessionId, liveAlpha.id))) as { n: number }[];
    check("every contact lands in the pipeline", sent.added === nightCount,
      `${JSON.stringify(sent)} vs ${nightCount}`);

    const inAlpha = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(crmVisitors)
      .where(eq(crmVisitors.chapterId, alpha));
    check("in that chapter's pipeline", (inAlpha[0]?.n ?? 0) === nightCount,
      String(inAlpha[0]?.n));

    const inBravo = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(crmVisitors)
      .where(eq(crmVisitors.chapterId, bravo));
    check("and in nobody else's", (inBravo[0]?.n ?? 0) === 0,
      String(inBravo[0]?.n));

    // Pressing the button twice is the normal case: somebody adds a late
    // name and presses it again.
    const again = await promoteWorkshopSession(alpha, liveAlpha.id);
    check("pressing it twice adds nothing", again.added === 0,
      JSON.stringify(again));
    const stillOne = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(crmVisitors)
      .where(eq(crmVisitors.chapterId, alpha));
    check("so the pipeline does not double", (stillOne[0]?.n ?? 0) === nightCount,
      String(stillOne[0]?.n));

    // The secret is one chapter's, and so is the session it can reach.
    const crossed = await promoteWorkshopSession(bravo, liveAlpha.id);
    check("another chapter cannot promote this session", crossed.added === 0,
      JSON.stringify(crossed));
    const bravoAfter = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(crmVisitors)
      .where(eq(crmVisitors.chapterId, bravo));
    check("and gains nothing by trying", (bravoAfter[0]?.n ?? 0) === 0,
      String(bravoAfter[0]?.n));

    const alphaSessions = await listWorkshopSessions(alpha);
    const bravoSessions = await listWorkshopSessions(bravo);
    check("alpha lists only its own runs",
      alphaSessions.every((s) => s.id === liveAlpha.id), `${alphaSessions.length}`);
    check("bravo cannot see alpha's run",
      !bravoSessions.some((s) => s.id === liveAlpha.id));

    console.log("\nThe portal switcher");
    const alphaPortal = await listPortalSessions(alpha);
    const bravoPortal = await listPortalSessions(bravo);
    check("alpha's switcher offers alpha's run", alphaPortal.some((s) => s.id === liveAlpha.id));
    check("bravo's switcher is empty, since it has no names yet",
      bravoPortal.length === 0, `${bravoPortal.length}`);
    check("and never offers alpha's", !bravoPortal.some((s) => s.id === liveAlpha.id));

    console.log("\nPasting another chapter's session id into the URL");
    // These links get shared in WhatsApp groups. An id from another chapter
    // must fall back to this chapter's own run, not open theirs.
    const resolved = await resolvePortalSessionId(bravo, liveBravo.id, liveAlpha.id);
    check("it does not open the other chapter's run", resolved !== liveAlpha.id, resolved);
    check("it falls back to this chapter's own", resolved === liveBravo.id);
    check("a chapter's own id still resolves",
      (await resolvePortalSessionId(alpha, liveAlpha.id, liveAlpha.id)) === liveAlpha.id);
    check("the default is this chapter's newest with names in it",
      (await getPortalSessionId(alpha, liveAlpha.id)) === liveAlpha.id);

    console.log("\nMembers");
    const alphaBlocked = await getBlockedNames(alpha);
    check("alpha's member is blocked from being added as a visitor",
      alphaBlocked.includes("alpha Tester"));
    check("bravo's member is not in alpha's list",
      !alphaBlocked.includes("bravo Tester"));

    console.log("\nEach chapter names its own seats");
    await createChapterSeats(alpha);
    await createChapterSeats(bravo);
    check("a new chapter starts from the template",
      (await getChapterTeams(alpha))[0]?.seats[0] === TEAMS[0]?.seats[0]);

    // The seat Harry's chapter calls "Builder / General Contractor" is not
    // what every chapter has open.
    await renameSeat(alpha, "pt", 0, "Scaffolder");
    const alphaTeams = await getChapterTeams(alpha);
    const bravoTeams = await getChapterTeams(bravo);
    check("renaming one seat changes only that seat",
      alphaTeams[0]?.seats[0] === "Scaffolder" &&
      alphaTeams[0]?.seats[1] === TEAMS[0]?.seats[1],
      String(alphaTeams[0]?.seats.slice(0, 2)));
    check("and changes nothing for the other chapter",
      bravoTeams[0]?.seats[0] === TEAMS[0]?.seats[0]);
    check("the other nineteen are untouched",
      alphaTeams.flatMap((t) => t.seats).length === 20);

    console.log("\nA chapter sets how many seats it has");
    // Chapters do not all have four neat teams of five open. The 4x5 shape
    // was a template, and it used to be a law.
    await deleteChapterSeats(bravo);
    await createChapterSeats(bravo, [
      { teamId: "pt", seatIndex: 0, name: "Scaffolder" },
      { teamId: "pt", seatIndex: 1, name: "Groundworker" },
      { teamId: "pt", seatIndex: 2, name: "Steel fabricator" },
      { teamId: "hl", seatIndex: 0, name: "Celebrant" },
    ]);
    const lean = await getChapterTeams(bravo);
    const pt = lean.find((team) => team.id === "pt")!;
    const hl = lean.find((team) => team.id === "hl")!;
    check("a team can have three seats", pt.seats.length === 3, String(pt.seats.length));
    check("and another can have one", hl.seats.length === 1, String(hl.seats.length));
    check("the names are the chapter's own",
      pt.seats[2] === "Steel fabricator", String(pt.seats[2]));
    // The target follows the seats, or the board shows a bar that can never
    // fill and a count nobody can reach.
    check("the team's target follows its seats",
      teamTargetFor(pt) === 3 * 4 && teamTargetFor(hl) === 1 * 4,
      `${teamTargetFor(pt)} / ${teamTargetFor(hl)}`);

    console.log("\nA seat the chapter does not have is refused");
    const base = {
      contactName: "Someone New", company: "Co", category: "Scaffolding",
      phone: "", email: "", website: "", notes: "",
      submitterName: "bravo Tester", submitterTeam: "pt" as const,
      seatTeam: "pt" as const,
    };
    check("a seat it has is accepted",
      validateInput({ ...base, seatIndex: 2 }, lean).ok);
    // Seat 3 exists in the template but not in this chapter.
    check("a seat it does not have is refused",
      !validateInput({ ...base, seatIndex: 3 }, lean).ok);
    check("and the refusal is about the seat",
      (() => {
        const result = validateInput({ ...base, seatIndex: 3 }, lean);
        return !result.ok && result.error.toLowerCase().includes("seat");
      })());
    check("the same seat is fine for a chapter that has it",
      validateInput({ ...base, seatIndex: 3 }, TEAMS).ok);

    const snapshot = await getBoardSnapshot(liveBravo.id, lean);
    check("the board is sized to the chapter's seats",
      snapshot.seats.pt?.length === 3 && snapshot.seats.hl?.length === 1,
      JSON.stringify({ pt: snapshot.seats.pt?.length, hl: snapshot.seats.hl?.length }));

    check("a chapter cannot hold more than the maximum",
      MAX_SEATS_PER_TEAM >= 5 && !(await renameSeat(bravo, "pt", MAX_SEATS_PER_TEAM, "Too far")));

    // Put the template back so the checks below read against known seats.
    await deleteChapterSeats(bravo);
    await createChapterSeats(bravo);

    console.log("\nThe CRM map files a trade by ITS chapter's seats");
    const alphaIndex = buildSeatIndex(alphaTeams);
    const bravoIndex = buildSeatIndex(bravoTeams);
    check("alpha files a scaffolder under Property & Trades",
      seatTeamFor(alphaIndex, "Scaffolder") === "pt");
    // The whole point: bravo has no such seat, so for bravo it is a trade
    // nobody holds -- not a fault in the map, which is how it reads when a
    // chapter is matched against somebody else's categories.
    check("bravo has no seat for one, so it stays unseated",
      seatTeamFor(bravoIndex, "Scaffolder") === null);
    check("bravo still files its own seats correctly",
      seatTeamFor(bravoIndex, TEAMS[0]!.seats[0]!) === "pt");

    console.log("\nWho can sign in on the night");
    await db
      .update(members)
      .set({ powerTeam: "pt" })
      .where(and(eq(members.chapterId, alpha), eq(members.status, "active")));
    const alphaRoster = await getWorkshopRoster(alpha);
    const bravoRoster = await getWorkshopRoster(bravo);
    check("a member with a power team is on the list",
      alphaRoster.some((m) => m.name === "alpha Tester"), JSON.stringify(alphaRoster));
    check("the other chapter's member is not",
      !alphaRoster.some((m) => m.name === "bravo Tester"));
    // bravo's member has no power team, so bravo's sign-in list is empty --
    // and must NOT fall back to the real chapter's 34 names.
    check("a chapter with nobody placed gets an empty list, not 34 strangers",
      bravoRoster.length === 0, JSON.stringify(bravoRoster));

    console.log("\nThe workshop admin secret");
    const alphaSecret = "alpha-secret-0123456789";
    const bravoSecret = "bravo-secret-9876543210";
    check("a secret shorter than 16 characters is refused",
      (await setWorkshopAdminSecret(alpha, "tooshort")) === false);
    check("a long enough one is accepted",
      (await setWorkshopAdminSecret(alpha, alphaSecret)) === true);
    await setWorkshopAdminSecret(bravo, bravoSecret);

    check("alpha's secret opens alpha",
      (await isValidAdminSecretFor(alpha, alphaSecret)) === true);
    // The one that matters. One value used to open every chapter's board,
    // export every chapter's contacts and reach a delete that spanned them.
    check("alpha's secret does NOT open bravo",
      (await isValidAdminSecretFor(bravo, alphaSecret)) === false);
    check("bravo's secret does NOT open alpha",
      (await isValidAdminSecretFor(alpha, bravoSecret)) === false);
    check("a wrong secret opens nothing",
      (await isValidAdminSecretFor(alpha, "wrong-secret-0123456789")) === false);
    check("an empty secret opens nothing",
      (await isValidAdminSecretFor(alpha, "")) === false &&
      (await isValidAdminSecretFor(alpha, null)) === false);

    const [stored] = await db
      .select({ hash: chapters.workshopAdminSecretHash })
      .from(chapters)
      .where(eq(chapters.id, alpha));
    check("only the hash is stored, never the secret",
      stored?.hash !== alphaSecret && stored?.hash === hashAdminSecret(alphaSecret),
      String(stored?.hash));
    check("and it looks like a sha256",
      /^[0-9a-f]{64}$/.test(stored?.hash ?? ""));

    console.log("\nThe old environment secret");
    // Kept working for the chapter this deployment's site belongs to, so the
    // bookmarked link and the printed QR poster survive the change -- and for
    // nobody else, which is the whole point.
    process.env.WORKSHOP_ADMIN_SECRET = "legacy-environment-secret";
    const siteChapter = await getChapterBySlug(SITE_CHAPTER_SLUG);
    check("it still opens this deployment's own chapter",
      siteChapter
        ? (await isValidAdminSecretFor(siteChapter.id, "legacy-environment-secret")) === true
        : false);
    check("it opens no other chapter",
      (await isValidAdminSecretFor(bravo, "legacy-environment-secret")) === false);
    // A chapter WITH its own secret ignores the environment entirely, so
    // setting one is how the old shared value gets retired.
    await setWorkshopAdminSecret(bravo, bravoSecret);
    check("a chapter with its own secret ignores the environment",
      (await isValidAdminSecretFor(bravo, "legacy-environment-secret")) === false);
    delete process.env.WORKSHOP_ADMIN_SECRET;
    check("with no environment secret, a chapter without one opens to nothing",
      (await isValidAdminSecretFor(siteChapter!.id, "legacy-environment-secret")) === false);

    console.log("\nDeleting one chapter's workshop leaves the other alone");
    await db
      .delete(workshopSessions)
      .where(eq(workshopSessions.chapterId, alpha));
    check("alpha's sessions are gone",
      (await listWorkshopSessions(alpha)).length === 0);
    check("bravo's survive", (await listWorkshopSessions(bravo)).length === 1);
    const [{ n: contactsLeft } = { n: -1 }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(workshopContacts)
      .where(eq(workshopContacts.sessionId, liveAlpha.id))) as { n: number }[];
    check("and alpha's names went with its session through the cascade",
      contactsLeft === 0, String(contactsLeft));
  } finally {
    for (const id of made) {
      await db.delete(chapters).where(eq(chapters.id, id));
    }
    console.log("\nThrowaway chapters deleted.");
  }

  const after = await realCounts();
  console.log(`AFTER  ${after}`);
  check("the real chapter is untouched", before === after, `${before} -> ${after}`);

  // Belt and braces: the real chapter still has exactly one live session.
  const real = await getChapterBySlug(SITE_CHAPTER_SLUG);
  const [{ n: liveRows } = { n: -1 }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(workshopSessions)
    .where(
      and(
        eq(workshopSessions.chapterId, real!.id),
        eq(workshopSessions.isLive, true),
      ),
    )) as { n: number }[];
  check("and still has exactly one live session", liveRows === 1, String(liveRows));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
