/**
 * The round where the room says what it wants in it.
 *
 * Three things here are worth testing and one of them is worth testing
 * hard.
 *
 * The easy two are the numbering -- a chapter that runs this round calls the
 * own-team round "round 2", and the board, the phone and the panel have to
 * agree -- and the walk, which is what the arrow keys do at the projector.
 *
 * The one that matters is the SLOT. A seat the room asks for becomes two
 * integers, (team, index), and every contact collected for it is filed
 * against those integers. If an index moves after a contact has been filed,
 * nothing errors: the board simply shows somebody else's contact under the
 * wrong trade, in front of the room. So the tests below spend most of their
 * time on what happens to indexes -- when a seat is added, when two phones
 * race, and when the host removes one.
 *
 * Everything runs against a throwaway chapter and is cleaned up, with the
 * real chapters' row counts compared before and after.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { chapters, workshopSessions } from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import {
  canRemoveAskedSeat,
  cleanCategory,
  mergeSessionSeats,
  type SessionSeat,
} from "../src/lib/workshop/added-seats";
import {
  addSessionSeat,
  getSessionTeams,
  listSessionSeats,
  removeSessionSeat,
} from "../src/lib/workshop/session-seats";
import {
  CATEGORY_ROUND_SECONDS,
  MAX_SEATS_PER_TEAM,
  TEAMS,
  roundCountFor,
  roundNumberFor,
  stagesFor,
  type Team,
} from "../src/lib/workshop/config";
import {
  adminStageLabel,
  boardStageLabel,
  nextStage,
  phoneStageLabel,
} from "../src/lib/workshop/stage-copy";
import { resolveState } from "../src/lib/workshop/session";
import { getBoardOptions } from "../src/lib/workshop/board-options";
import { getBoardSnapshot, submitContact } from "../src/lib/workshop/contacts";
import { getChapterTeams } from "../src/lib/workshop/seats";
import {
  allBniCategories,
  matchBniCategory,
} from "../src/lib/workshop/bni-categories";
import {
  isSameTrade,
  tradeHolder,
  tradeKey,
  withoutHeldTrades,
  type MemberTrade,
} from "../src/lib/workshop/member-trades";
import { getChapterTrades } from "../src/lib/workshop/roster";
import { addChapterMember } from "../src/lib/platform/chapter-members";
import { NO_TEAM } from "../src/lib/workshop/config";

let pass = 0,
  fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    pass++;
    console.log(`  PASS  ${label}`);
  } else {
    fail++;
    console.log(`  FAIL  ${label} ${detail}`);
  }
}

type Row = Record<string, unknown>;
async function realCounts(): Promise<string> {
  const result = await db.execute(sql`
    select (select count(*)::int from chapters) c,
           (select count(*)::int from workshop_sessions) s,
           (select count(*)::int from workshop_session_seats) q,
           (select count(*)::int from workshop_contacts) k
  `);
  const rows = (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
  return JSON.stringify(rows[0]);
}

const THREE: Team[] = [
  { ...TEAMS[0]!, seats: ["Roofer", "Plasterer"] },
  { ...TEAMS[1]!, seats: ["Estate agent"] },
  { ...TEAMS[2]!, seats: [] },
  { ...TEAMS[3]!, seats: [] },
];

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  // ---- The walk ----------------------------------------------------------
  console.log("How many rounds a night has");
  const plain = { powerTeams: false, categoryRound: false };
  const teamsOnly = { powerTeams: true, categoryRound: false };
  const catOnly = { powerTeams: false, categoryRound: true };
  const all = { powerTeams: true, categoryRound: true };

  check("one round for a small chapter", roundCountFor(plain) === 1);
  check("two with power teams", roundCountFor(teamsOnly) === 2);
  check("two with the category round instead", roundCountFor(catOnly) === 2);
  check("and three with both -- the shape Harry asked for",
    roundCountFor(all) === 3);

  const walkAll = stagesFor(true, true);
  check("the three-round walk collects seats first, then fills them",
    walkAll.join(" ") ===
      "waiting categories seatsReady round1 break round2 ended slide1 slide2",
    walkAll.join(" "));
  const walkCat = stagesFor(false, true);
  check("without power teams it is collect, then one open round",
    walkCat.join(" ") === "waiting categories seatsReady round2 ended slide1 slide2",
    walkCat.join(" "));
  check("a chapter that did not ask for it never enters the round",
    !stagesFor(true, false).includes("categories") &&
      !stagesFor(false, false).includes("categories"));
  check("and its walk is exactly what it was before",
    stagesFor(true, false).join(" ") ===
      "waiting round1 break round2 ended slide1 slide2");
  // The pause after the category round is what the whole extra state is for.
  check("the collecting round is followed by a pause, not a clock",
    walkAll[walkAll.indexOf("categories") + 1] === "seatsReady");
  check("every stage appears once, or the arrow keys cannot walk it",
    new Set(walkAll).size === walkAll.length);

  // ---- The numbering -----------------------------------------------------
  console.log("\nWhat the rounds are called");
  check("with everything on, collecting is round 1",
    roundNumberFor("categories", all) === 1);
  check("the own-team round becomes round 2",
    roundNumberFor("round1", all) === 2);
  check("and the free-for-all round 3",
    roundNumberFor("round2", all) === 3);
  check("without the category round, the own-team round is round 1 again",
    roundNumberFor("round1", teamsOnly) === 1 &&
      roundNumberFor("round2", teamsOnly) === 2);
  check("a one-round night numbers nothing",
    roundNumberFor("round2", plain) === null);

  // This is the failure that matters: the projector saying one thing while
  // the host says another, in front of the room.
  check("the board and the phone agree that it is round 3",
    boardStageLabel("round2", all).includes("Round 3") &&
      phoneStageLabel("round2", all).includes("Round 3"),
    `${boardStageLabel("round2", all)} / ${phoneStageLabel("round2", all)}`);
  check("and so does the panel",
    adminStageLabel("round2", all).includes("Round 3"),
    adminStageLabel("round2", all));
  check("a one-round chapter is never told a number",
    !boardStageLabel("round2", plain).match(/round/i) &&
      !phoneStageLabel("round2", plain).match(/round/i),
    boardStageLabel("round2", plain));

  console.log("\nThe one button that is right from here");
  check("waiting starts the collecting round",
    nextStage("waiting", all)?.state === "categories");
  check("the pause after it starts the own-team round",
    nextStage("seatsReady", all)?.state === "round1");
  check("and without power teams, the open one",
    nextStage("seatsReady", catOnly)?.state === "round2");
  check("a chapter without the round is unchanged",
    nextStage("waiting", teamsOnly)?.state === "round1" &&
      nextStage("waiting", plain)?.state === "round2");

  // ---- The clock ---------------------------------------------------------
  console.log("\nThe collecting round has a clock of its own");
  const started = new Date("2026-12-04T06:45:00Z");
  const timed = {
    state: "categories" as const,
    round1StartedAt: null,
    round2StartedAt: null,
    round1Seconds: 240,
    round2Seconds: 120,
    categoryStartedAt: started,
    categorySeconds: 120,
  };
  check("it counts down",
    resolveState(timed, new Date(started.getTime() + 30_000)).secondsLeft === 90,
    String(resolveState(timed, new Date(started.getTime() + 30_000)).secondsLeft));
  const over = resolveState(timed, new Date(started.getTime() + 200_000));
  check("and lands on the pause when it runs out, not on a round",
    over.state === "seatsReady" && over.expired, over.state);
  // Borrowing round one's stamp would have meant starting this round
  // silently restarting a contact round's timer.
  check("starting it does not touch round one's clock",
    resolveState({ ...timed, state: "round1" }).secondsLeft === null);
  check("a session from before this existed still runs",
    resolveState({ ...timed, categorySeconds: null }, new Date(started.getTime() + 1000))
      .secondsLeft === CATEGORY_ROUND_SECONDS - 1);

  // ---- The merge ---------------------------------------------------------
  console.log("\nThe chapter's seats, plus tonight's");
  const asked: SessionSeat[] = [
    { teamId: "pt", seatIndex: 2, name: "Plumber", addedBy: "Amy" },
    { teamId: "hl", seatIndex: 1, name: "Dentist", addedBy: "Ben" },
  ];
  const merged = mergeSessionSeats(THREE, asked);
  check("an addition lands at the index it was given",
    merged[0]?.seats[2] === "Plumber", JSON.stringify(merged[0]?.seats));
  check("and the chapter's own seats are untouched",
    merged[0]?.seats[0] === "Roofer" && merged[0]?.seats[1] === "Plasterer");
  check("a team that was asked for nothing is unchanged",
    merged[3]?.seats.length === 0);
  // The server renders the merged list and the client merges again from the
  // payload it polls, so the same seat arrives twice.
  check("merging twice changes nothing",
    JSON.stringify(mergeSessionSeats(merged, asked)) === JSON.stringify(merged));
  check("nothing asked for means the very same list",
    mergeSessionSeats(THREE, []) === THREE);
  // A hole on a projected board reads as the app being broken.
  check("a slot past the end is appended rather than left blank",
    mergeSessionSeats(THREE, [
      { teamId: "hl", seatIndex: 7, name: "Florist", addedBy: null },
    ])[1]?.seats.join("|") === "Estate agent|Florist");

  console.log("\nWhat somebody typed into a phone");
  check("whitespace collapses", cleanCategory("  Sign   writer ") === "Sign writer");
  check("control characters go", cleanCategory("Plum\u0007ber") === "Plum ber");
  check("and it cannot be longer than a board row",
    cleanCategory("x".repeat(90)).length === 48);

  console.log("\nThe list of trades a room picks from");
  check("it has a few hundred between them", allBniCategories().length > 90);
  check("it is A-Z, because that is how somebody scans a list",
    allBniCategories()[0]!.localeCompare(allBniCategories()[1]!, "en-GB") <= 0);
  check("typing a trade finds the list's own spelling",
    matchBniCategory("  ACCOUNTANT ")?.name === "Accountant");
  check("and the list already knows which team it belongs to",
    matchBniCategory("Roofer")?.teamId === "pt" &&
      matchBniCategory("Accountant")?.teamId === "bs");
  check("something not on it is not guessed at",
    matchBniCategory("Alpaca farmer") === null);

  console.log("\nA trade one of the chapter's own members sits in");
  // BNI gives a classification to one member, so this is not a seat the room
  // can ask for -- and the two sides are spelled by different people.
  check("the list's wording and a member record's agree",
    isSameTrade("Web design", "Web Designer"), tradeKey("Web Designer"));
  check("however the ending is written",
    isSameTrade("Roofer", "Roofing") && isSameTrade("Builder", "Building"));
  // The real roster is the test that matters. These are the exact pairs
  // Saltline's member list throws at the shipped category list.
  check("a generic role word does not hide a real clash",
    isSameTrade("IT Support Services", "IT support") &&
      isSameTrade("Commercial Insurance", "Commercial insurance broker") &&
      isSameTrade("Social Media", "Social media management") &&
      isSameTrade("Financial Advisor", "Independent financial adviser"),
    [
      tradeKey("IT Support Services"),
      tradeKey("Commercial insurance broker"),
      tradeKey("Social media management"),
      tradeKey("Independent financial adviser"),
    ].join(" | "));
  check("and a classification that is nothing but a role word blocks nothing",
    tradeKey("Consultant") === "" && tradeKey("Services Ltd") === "",
    `${tradeKey("Consultant")} / ${tradeKey("Services Ltd")}`);
  check("no entry on the shipped list reduces to nothing",
    allBniCategories().every((name) => tradeKey(name) !== ""),
    allBniCategories().filter((name) => tradeKey(name) === "").join(", "));
  // One member's trade must never match two entries that are real
  // alternatives to each other.
  check("a member's trade matches at most one entry on the list",
    allBniCategories().filter((name) =>
      isSameTrade(name, "Web Design"),
    ).length === 1);
  check("and whatever the trade is called this week",
    isSameTrade("Accountant", "Accountancy") &&
      isSameTrade("Accountant", "Accounting"),
    `${tradeKey("Accountant")} / ${tradeKey("Accountancy")}`);
  check("word order does not matter",
    isSameTrade("Design, web", "Web design"));
  check("nor does a company suffix",
    isSameTrade("Web Design Ltd", "Web design"));

  // The careful half. A member listed as "Solicitor" must not take five real
  // openings with them -- those specialisms are separate seats, which is why
  // a chapter lists them separately in the first place.
  check("a general trade does not swallow its specialisms",
    !isSameTrade("Solicitor", "Probate solicitor") &&
      !isSameTrade("Solicitor", "Conveyancing solicitor"));
  check("and two specialisms are not each other",
    !isSameTrade("Probate solicitor", "Commercial solicitor"));
  check("nor are two consultants",
    !isSameTrade("HR consultant", "Business consultant"));
  check("short words survive being stemmed",
    tradeKey("Print") === tradeKey("Printing") &&
      tradeKey("Plant hire") !== tradeKey("Plan hire"),
    `${tradeKey("Print")} / ${tradeKey("Printing")}`);
  check("an empty classification matches nothing, not everything",
    !isSameTrade("", "") && !isSameTrade("  ", "Accountant"));

  const held: MemberTrade[] = [
    { trade: "Web Designer", member: "Bex Widdowson" },
    { trade: "Solicitor", member: "Jez Touch" },
  ];
  check("the holder is found",
    tradeHolder(held, "Web design") === "Bex Widdowson",
    String(tradeHolder(held, "Web design")));
  check("while a specialism is still free",
    tradeHolder(held, "Probate solicitor") === null);

  // Gone from the list, not greyed in it: a member scrolling for something to
  // ask for should be reading things that are on offer.
  const offered = withoutHeldTrades(allBniCategories(), held);
  check("a trade a member holds is not in the list at all",
    !offered.includes("Web design"),
    offered.filter((name) => name.startsWith("Web")).join(", "));
  check("but its specialisms still are",
    offered.includes("Probate solicitor") &&
      offered.includes("Conveyancing solicitor"));
  check("and everything else survives",
    offered.length === allBniCategories().length - 1,
    `${offered.length} of ${allBniCategories().length}`);
  check("a chapter with nothing recorded is offered the whole list",
    withoutHeldTrades(allBniCategories(), []).length ===
      allBniCategories().length);

  console.log("\nTaking a seat back off the board");
  check("allowed while the room is still naming them",
    canRemoveAskedSeat("categories") && canRemoveAskedSeat("seatsReady"));
  // Once contacts are filed against a seat, renumbering re-labels them.
  check("refused once a contact round has started",
    !canRemoveAskedSeat("round1") && !canRemoveAskedSeat("round2"));
  check("and after the session has ended", !canRemoveAskedSeat("ended"));

  // ---- Against the database ---------------------------------------------
  const slug = `cat-test-${Date.now().toString(36)}`;
  const created = await createChapter({
    name: "Category Round Test",
    slug,
    venueName: "Nowhere",
    venueAddress: "Nowhere",
    meetingDay: "Thursday",
    meetingStart: "06:45",
    meetingEnd: "08:30",
    powerTeamsEnabled: false,
    seatCategoriesEnabled: false,
    leaderboardEnabled: true,
    categoryRoundEnabled: true,
    // One seat in every team on purpose. A team the chapter says nothing
    // about keeps the shipped template rather than becoming an empty column
    // on the board -- which is right, and would make this test measure the
    // template instead of the chapter.
    seats: [
      { teamId: "pt", seatIndex: 0, name: "Roofer" },
      { teamId: "pt", seatIndex: 1, name: "Plasterer" },
      { teamId: "hl", seatIndex: 0, name: "Estate agent" },
      { teamId: "bs", seatIndex: 0, name: "Bookkeeper" },
      { teamId: "mv", seatIndex: 0, name: "Web design" },
    ],
  });

  if (!created.ok) {
    check("the throwaway chapter was created", false, created.error);
  } else {
    try {
      console.log("\nA chapter that asked for the round");
      const options = await getBoardOptions(created.chapterId);
      check("reads back as running it", options.categoryRound);
      check("and still decides the other three for itself",
        !options.powerTeams && !options.seatCategories && options.leaderboard);

      const chapterTeams = await getChapterTeams(created.chapterId);
      check("with its own five seats and nobody else's",
        chapterTeams.reduce((n, team) => n + team.seats.length, 0) === 5,
        JSON.stringify(chapterTeams.map((team) => team.seats)));

      console.log("\nAnd with members who already hold trades");
      // The classification is typed by whoever imported the roster, so this
      // is deliberately not spelled the way the list spells it.
      for (const person of [
        { firstName: "Bex", lastName: "Widdowson", email: "bex@example.co.uk", seat: "Web Designer" },
        { firstName: "Jez", lastName: "Touch", email: "jez@example.co.uk", seat: "Solicitor" },
        { firstName: "Noel", lastName: "Seat", email: "noel@example.co.uk", seat: "" },
      ]) {
        await addChapterMember(created.chapterId, {
          firstName: person.firstName,
          lastName: person.lastName,
          email: person.email,
          company: "Test Co",
          bniSeat: person.seat,
          phone: "",
          powerTeam: null,
          status: "active",
        } as never);
      }

      const memberTrades = await getChapterTrades(created.chapterId);
      check("their trades are read back", memberTrades.length === 2,
        JSON.stringify(memberTrades));
      check("and a member with no classification typed in is left out",
        !memberTrades.some((trade) => trade.trade === ""),
        JSON.stringify(memberTrades));

      const [session] = await db
        .insert(workshopSessions)
        .values({ chapterId: created.chapterId, state: "categories" })
        .returning();
      const sessionId = session!.id;

      console.log("\nThe room asks for seats");
      const first = await addSessionSeat({
        sessionId,
        chapterTeams,
        memberTrades,
        name: "accountant",
        addedBy: "Amy Tester",
      });
      check("a trade off the list is accepted", first.ok);
      check("spelled the way the list spells it, not the way it was typed",
        first.ok && first.seat.name === "Accountant",
        first.ok ? first.seat.name : first.error);
      check("and filed in the team the list says it belongs to",
        first.ok && first.seat.teamId === "bs",
        first.ok ? first.seat.teamId : "");
      // That team has one seat of the chapter's own, so this is the next.
      check("taking the first free slot in that team",
        first.ok && first.seat.seatIndex === 1,
        first.ok ? String(first.seat.seatIndex) : "");

      const own = await addSessionSeat({
        sessionId,
        chapterTeams,
        memberTrades,
        name: "Alpaca shearing",
        addedBy: "Ben Tester",
      });
      check("so is something nobody else would have thought of", own.ok);
      check("and it goes wherever there is room rather than being refused",
        own.ok && own.seat.name === "Alpaca shearing");

      const repeat = await addSessionSeat({
        sessionId,
        chapterTeams,
        memberTrades,
        name: "  ACCOUNTANT  ",
        addedBy: "Cara Tester",
      });
      check("asking twice is refused", !repeat.ok);
      check("and says it is already up there, so nobody types it again",
        !repeat.ok && repeat.error.includes("already on the board"),
        !repeat.ok ? repeat.error : "");

      const existing = await addSessionSeat({
        sessionId,
        chapterTeams,
        memberTrades,
        name: "Roofer",
        addedBy: "Dan Tester",
      });
      check("a seat the chapter already has is refused too", !existing.ok);

      check("and so is an empty one",
        !(
          await addSessionSeat({
            sessionId,
            chapterTeams,
            memberTrades,
            name: " ",
            addedBy: null,
          })
        ).ok);

      const sitting = await addSessionSeat({
        sessionId,
        chapterTeams,
        memberTrades,
        name: "Web design",
        addedBy: "Dan Tester",
      });
      check("a trade a member already sits in is refused", !sitting.ok);
      // The list hides what the chapter already holds rather than announcing
      // who holds it, so the refusal must not name them either.
      check("without naming the member, as the list does not either",
        !sitting.ok && !sitting.error.includes("Bex Widdowson"),
        !sitting.ok ? sitting.error : "");

      const specialism = await addSessionSeat({
        sessionId,
        chapterTeams,
        memberTrades,
        name: "Probate solicitor",
        addedBy: "Dan Tester",
      });
      check("but a specialism of a member's general trade is still open",
        specialism.ok, specialism.ok ? "" : specialism.error);

      console.log("\nWhat the room asked for becomes a real seat");
      const nightTeams = await getSessionTeams(chapterTeams, sessionId);
      const seatCount = nightTeams.reduce((n, team) => n + team.seats.length, 0);
      check("the night now has eight open seats, not five", seatCount === 8,
        String(seatCount));
      check("with the room's own words on the board",
        nightTeams.some((team) => team.seats.includes("Alpaca shearing")));

      const board = await getBoardSnapshot(sessionId, nightTeams);
      check("the board counts are sized to tonight's list",
        (board.seats.bs?.length ?? 0) === 2,
        JSON.stringify(board.seats));

      // The whole point of the round: somebody can add a contact for a seat
      // the room invented ten minutes ago.
      const bsSeat = (await listSessionSeats(sessionId)).find(
        (seat) => seat.name === "Accountant",
      )!;
      const filed = await submitContact(
        sessionId,
        2,
        {
          submitterName: "Amy Tester",
          submitterTeam: NO_TEAM,
          seatTeam: bsSeat.teamId,
          seatIndex: bsSeat.seatIndex,
          contactName: "Pat Example",
          company: "Example Ltd",
          category: "",
          phone: "",
          email: "",
        },
        [],
        nightTeams,
        false,
      );
      check("a contact can be added to it", filed.ok,
        filed.ok ? "" : filed.error);
      check("and it is filed under the trade the room asked for",
        filed.ok && filed.contact.category === "Accountant",
        filed.ok ? filed.contact.category : "");
      // Without the merge the bounds check would have refused this, and the
      // member would have been tapping a seat the board was showing.
      check("the same contact against the chapter's own seats would not fit",
        !(
          await submitContact(
            sessionId,
            2,
            {
              submitterName: "Amy Tester",
              submitterTeam: NO_TEAM,
              seatTeam: bsSeat.teamId,
              seatIndex: bsSeat.seatIndex,
              contactName: "Another Person",
              company: "",
              category: "",
              phone: "",
              email: "",
            },
            [],
            chapterTeams,
            false,
          )
        ).ok);

      console.log("\nFilling a team up");
      // Fill 'bs' with trades the list files there until it cannot take any
      // more, and watch where the next one goes.
      const bsTrades = [
        "Bookkeeper", "Business coach", "Business consultant",
        "Commercial cleaning", "Commercial solicitor", "Cyber security",
        "Employment solicitor", "HR consultant", "IT support",
        "Office supplies", "Print", "Recruitment", "Telecoms",
      ];
      let spilled: string | null = null;
      for (const trade of bsTrades) {
        const result = await addSessionSeat({
          sessionId,
          chapterTeams,
          memberTrades,
          name: trade,
          addedBy: null,
        });
        if (result.ok && result.seat.teamId !== "bs" && spilled === null) {
          spilled = trade;
        }
      }
      const held = (await listSessionSeats(sessionId)).filter(
        (seat) => seat.teamId === "bs",
      );
      check(`a team never holds more than ${MAX_SEATS_PER_TEAM}`,
        held.length <= MAX_SEATS_PER_TEAM, String(held.length));
      check("once it is full the next trade goes somewhere there is room",
        spilled !== null, "nothing spilled");
      check("no two seats share a slot",
        new Set(held.map((seat) => seat.seatIndex)).size === held.length);

      console.log("\nThe host takes one back off");
      const beforeRemoval = (await listSessionSeats(sessionId)).filter(
        (seat) => seat.teamId === "pt",
      );
      // 'pt' has the chapter's two seats, so anything asked for there starts
      // at index 2.
      check("a team's additions start after its own seats",
        beforeRemoval.every((seat) => seat.seatIndex >= 2),
        JSON.stringify(beforeRemoval.map((seat) => seat.seatIndex)));

      const target = (await listSessionSeats(sessionId)).find(
        (seat) => seat.name === "Alpaca shearing",
      )!;
      const removed = await removeSessionSeat({
        sessionId,
        chapterTeams,
        teamId: target.teamId,
        seatIndex: target.seatIndex,
      });
      check("it goes", removed.ok, removed.error ?? "");
      const after = await listSessionSeats(sessionId);
      check("and is off the list",
        !after.some((seat) => seat.name === "Alpaca shearing"));

      // A gap would mean the seat after it rendering in the wrong row.
      const sameTeam = after
        .filter((seat) => seat.teamId === target.teamId)
        .map((seat) => seat.seatIndex)
        .sort((a, b) => a - b);
      const base =
        chapterTeams.find((team) => team.id === target.teamId)?.seats.length ?? 0;
      check("the slots behind it close up rather than leaving a hole",
        sameTeam.every((index, position) => index === base + position),
        JSON.stringify(sameTeam));
      check("so the merged board has no blank rows",
        (await getSessionTeams(chapterTeams, sessionId)).every((team) =>
          team.seats.every((seat) => typeof seat === "string" && seat !== ""),
        ));
      check("removing something that has already gone says so",
        !(
          await removeSessionSeat({
            sessionId,
            chapterTeams,
            teamId: target.teamId,
            seatIndex: 99,
          })
        ).ok);

      console.log("\nIt is one night's list, not the chapter's");
      const stillTheirs = await getChapterTeams(created.chapterId);
      check("the chapter's own seats are exactly as they were",
        stillTheirs.reduce((n, team) => n + team.seats.length, 0) === 5,
        JSON.stringify(stillTheirs.map((team) => team.seats)));

      const [second] = await db
        .insert(workshopSessions)
        .values({ chapterId: created.chapterId, state: "categories", isLive: false })
        .returning();
      check("and the next session starts from a clean list",
        (await listSessionSeats(second!.id)).length === 0);
    } finally {
      await db.delete(chapters).where(eq(chapters.id, created.chapterId));
    }

    const [{ n: leftover } = { n: -1 }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(workshopSessions)
      .where(eq(workshopSessions.chapterId, created.chapterId))) as { n: number }[];
    check("deleting the chapter took its sessions and their seats with it",
      leftover === 0, String(leftover));
  }

  const after = await realCounts();
  console.log(`\nAFTER  ${after}`);
  check("every real chapter is as it was", before === after, `${before} -> ${after}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
