/**
 * Creating a chapter.
 *
 * The write that matters most in the whole app: it touches five tables and
 * cannot be a transaction, because the Neon HTTP driver has none. So the
 * tests here are mostly about what is left behind when something goes wrong
 * halfway, and about the pasted member list, which is the part a human types
 * and therefore the part that will be wrong.
 *
 * Everything is cleaned up, and the real chapter's row counts are compared
 * before and after.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { chapterSeats, chapterSettings, chapters, members } from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import { listChapters } from "../src/lib/platform/list-chapters";
import { readMemberCsv } from "../src/lib/platform/member-csv";
import {
  fractionProblem,
  fractionToPercent,
  percentToFraction,
  rateProblem,
  visitorRatePreview,
} from "../src/lib/platform/rates";
import {
  addChapterMember,
  importChapterMembers,
  listChapterMembers,
  removeChapterMember,
  updateChapterMember,
} from "../src/lib/platform/chapter-members";
import { getChapterBySlug } from "../src/lib/chapters";
import { SITE_CHAPTER_SLUG } from "../src/lib/chapter-host";
import { isValidAdminSecretFor } from "../src/lib/workshop/admin";
import { getChapterTeams } from "../src/lib/workshop/seats";
import { getChapterSettingsFor } from "../src/lib/settings";
import { chapterUsesPowerTeams } from "../src/lib/workshop/power-teams";
import { getBoardOptions } from "../src/lib/workshop/board-options";
import { detailsProblem } from "../src/lib/chapter-details";
import { figuresProblem } from "../src/lib/chapter-figures";
import {
  getChapterFigures,
  updateChapterFigures,
} from "../src/lib/platform/chapter-figures";
import {
  getChapterDetails,
  updateChapterDetails,
} from "../src/lib/platform/chapter-details";
import { shortChapterName } from "../src/lib/workshop/toolkit";
import {
  assignSeatsToTeams,
  readSeatList,
  sortSeats,
} from "../src/lib/platform/flat-seats";
import {
  rotateWorkshopSecret,
  setChapterActive,
  updateChapter,
} from "../src/lib/platform/update-chapter";
import { getWorkshopRoster } from "../src/lib/workshop/roster";
import { validateInput } from "../src/lib/workshop/contacts";
import { NO_TEAM } from "../src/lib/workshop/config";
import { getProjectionInputs } from "../src/lib/crm/projections";
import { DEFAULT_CONSTANTS, TEAMS } from "../src/lib/workshop/config";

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
           (select count(*)::int from chapter_settings) s,
           (select count(*)::int from chapter_seats) q
  `);
  const rows = (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
  return JSON.stringify(rows[0]);
}

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}\n`);

  console.log("Reading a pasted member list");
  const good = readMemberCsv(
    "Name,Email,Company,Seat\nJane Smith,JANE@Example.co.uk ,Smith Ltd,Accountant\nBob De Vries,bob@example.co.uk,Vries Co,Builder",
  );
  check("it reads the rows", good.ok && good.rows.length === 2);
  check("a full name is split on the last word",
    good.ok && good.rows[1]?.firstName === "Bob De" && good.rows[1]?.lastName === "Vries",
    good.ok ? JSON.stringify(good.rows[1]) : "");
  check("the email is lowercased and trimmed",
    good.ok && good.rows[0]?.email === "jane@example.co.uk");

  const split = readMemberCsv(
    "First name,Last name,Email,Power team\nAmy,Tester,amy@example.co.uk,pt\nBen,Tester,ben@example.co.uk,nonsense",
  );
  check("separate first and last name columns work", split.ok && split.rows.length === 2);
  check("a known power team is kept", split.ok && split.rows[0]?.powerTeam === "pt");
  // A typo in that column must not become a team: it would put somebody on
  // the wrong board column all night.
  check("an unknown one is dropped, not guessed",
    split.ok && split.rows[1]?.powerTeam === undefined);

  const quoted = readMemberCsv(
    'Name,Email,Company\n"Smith, Jane",jane@example.co.uk,"Acme, Ltd"',
  );
  check("commas inside quotes survive",
    quoted.ok && quoted.rows[0]?.company === "Acme, Ltd", JSON.stringify(quoted));

  const noEmail = readMemberCsv("Name,Company\nJane Smith,Smith Ltd");
  check("a list with no email column is refused", !noEmail.ok);
  check("and says what it needs",
    !noEmail.ok && noEmail.error.toLowerCase().includes("email"));

  const badRow = readMemberCsv("Name,Email\nJane Smith,not-an-email");
  check("a bad address is refused", !badRow.ok);
  check("and names the row, so it can be found in a spreadsheet",
    !badRow.ok && badRow.error.includes("Row 2"), !badRow.ok ? badRow.error : "");

  check("an empty list is fine, not an error",
    readMemberCsv("").ok && readMemberCsv("   ").ok);

  console.log("\nThe two rates are a share of a list, so never over 100%");
  // "160% come along as visitors" reached a projector, because the field was
  // labelled "visitors per member per year" -- a real figure, a different
  // question -- and nothing refused the answer.
  check("a quarter reads back as 25%", fractionToPercent("0.25") === "25",
    fractionToPercent("0.25"));
  check("and binary floating point does not leak into it",
    fractionToPercent("0.283") === "28.3", fractionToPercent("0.283"));
  check("25 is stored as a quarter", percentToFraction("25") === "0.25",
    String(percentToFraction("25")));
  check("a percent sign is tolerated", percentToFraction("25%") === "0.25");
  check("blank stays blank, which means use the default",
    percentToFraction("") === null);
  check("a round trip changes nothing",
    percentToFraction(fractionToPercent("0.107")) === "0.107",
    String(percentToFraction(fractionToPercent("0.107"))));

  check("160% is refused as a percentage",
    rateProblem("160", "The visitor rate") !== null);
  check("and the message says why, in the room's words",
    (rateProblem("160", "The visitor rate") ?? "").includes("every name"));
  check("100% is allowed -- everybody turning up is unlikely, not impossible",
    rateProblem("100", "The visitor rate") === null);
  check("a negative share is refused",
    rateProblem("-5", "The visitor rate") !== null);
  check("words are refused", rateProblem("loads", "The visitor rate") !== null);
  check("1.6 stored as a FRACTION is refused on the server",
    fractionProblem("1.6", "The visitor rate") !== null);
  check("0.25 is not", fractionProblem("0.25", "The visitor rate") === null);

  // The preview is what makes a wrong answer visible: 1.6 looks fine in a
  // box and absurd in a sentence.
  check("the preview quotes the slide",
    visitorRatePreview("25").includes("25% come along as visitors"),
    visitorRatePreview("25"));

  const refusedRate = await createChapter({
    name: "Too Many Visitors",
    slug: `zz-rate-${Date.now()}`,
    venueName: "Hall",
    venueAddress: "Nowhere",
    meetingDay: "Tuesday",
    meetingStart: "07:00",
    meetingEnd: "08:30",
    visitorRate: "1.6",
  });
  check("and a chapter cannot be created with one",
    !refusedRate.ok, JSON.stringify(refusedRate));

  console.log("\nRefusing a bad chapter before anything is written");
  const chaptersBefore = (await listChapters()).length;
  check("a blank name is refused", !(await createChapter({
    name: "", slug: "zz-nope", venueName: "", venueAddress: "",
    meetingDay: "", meetingStart: "", meetingEnd: "",
  })).ok);
  check("a reserved slug is refused", !(await createChapter({
    name: "Nope", slug: "admin", venueName: "", venueAddress: "",
    meetingDay: "", meetingStart: "", meetingEnd: "",
  })).ok);
  check("a slug ending in -crm is refused", !(await createChapter({
    name: "Nope", slug: "foo-crm", venueName: "", venueAddress: "",
    meetingDay: "", meetingStart: "", meetingEnd: "",
  })).ok);
  check("an existing slug is refused", !(await createChapter({
    name: "Nope", slug: "dabbers", venueName: "", venueAddress: "",
    meetingDay: "", meetingStart: "", meetingEnd: "",
  })).ok);
  check("and none of them left a chapter behind",
    (await listChapters()).length === chaptersBefore);

  console.log("\nWhat a chapter calls itself");
  // "What this means for Dabbers" was on every chapter's own CRM page.
  check("the BNI prefix comes off for a heading members read",
    shortChapterName("BNI Dabbers") === "Dabbers" &&
      shortChapterName("BNI Saltline") === "Saltline");
  check("and a chapter that does not use the prefix keeps its name",
    shortChapterName("Saltline") === "Saltline");
  check("an empty name stays empty rather than becoming a stray prefix",
    shortChapterName("") === "");

  console.log("\nCreating one properly");
  const slug = `zz-platform-${Date.now()}`;
  const created = await createChapter({
    name: "Throwaway Platform Test",
    slug,
    venueName: "The Test Rooms",
    venueAddress: "Nowhere, NW1 1AA",
    meetingDay: "Tuesday",
    meetingStart: "07:00",
    meetingEnd: "08:30",
    tyfcbAmount: "1250000",
    visitorRate: "0.4",
    conversionRate: "0.5",
    referralsGivenPerMember: "6",
    seats: [
      { teamId: "pt", seatIndex: 0, name: "Scaffolder" },
      { teamId: "pt", seatIndex: 1, name: "Groundworker" },
    ],
    members: good.ok ? good.rows : [],
  });

  if (!created.ok) {
    check("it was created", false, created.error);
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(1);
  }

  try {
    check("it was created", created.ok);
    check("it reports how many members went in", created.members === 2);
    check("and hands back a workshop secret once", (created.secret?.length ?? 0) >= 16);

    const settings = await getChapterSettingsFor(created.chapterId);
    check("its settings are its own", settings.chapterName === "Throwaway Platform Test");
    check("with its own venue", settings.venueName === "The Test Rooms");
    check("and its own meeting day", settings.meetingDay === "Tuesday");
    check("the typed figure is stored", Number(settings.tyfcbAmount) === 1250000);
    // Blank on purpose: a chapter with no BNI Connect link must be skipped by
    // the sync, not fall back to another chapter's total.
    check("and it has no sync URL to inherit somebody else's total",
      settings.tyfcbSourceUrl === null, String(settings.tyfcbSourceUrl));

    console.log("\nA chapter can run without power teams");
    check("a chapter created with them keeps them",
      (await chapterUsesPowerTeams(created.chapterId)) === true);

    const small = await createChapter({
      name: "Throwaway Small Test",
      slug: `${slug}-small`,
      venueName: "A Room", venueAddress: "Nowhere",
      meetingDay: "Tuesday", meetingStart: "07:00", meetingEnd: "08:30",
      powerTeamsEnabled: false,
      members: [
        { firstName: "Tess", lastName: "Small", email: `${slug}-tess@example.test` },
      ],
    });
    if (!small.ok) {
      check("the small chapter was created", false, small.error);
    } else {
      try {
        check("the small chapter was created", true);
        check("and it runs without power teams",
          (await chapterUsesPowerTeams(small.chapterId)) === false);

        // The thing that would otherwise break first: the sign-in list drops
        // members who have no power team, so a chapter with none would have
        // had a workshop nobody could join.
        // Called the way the workshop page calls it -- with no flag -- which
        // is where this broke: every call site defaulted to "with teams", so
        // a teamless chapter's sign-in screen said "0 members in the
        // chapter" on the night. The function asks the chapter now.
        const roster = await getWorkshopRoster(small.chapterId);
        check("everybody is on the sign-in list anyway",
          roster.length === 1 && roster[0]?.name === "Tess Small",
          JSON.stringify(roster));
        check("and they belong to no team", roster[0]?.team === NO_TEAM);
        check("with teams on, the same member is dropped",
          (await getWorkshopRoster(small.chapterId, true)).length === 0);
        // And the chapter that DOES run teams still gets the filtered list
        // when asked the same way, so the default is not simply "everybody".
        check("a chapter that runs teams still filters, asked the same way",
          (await getWorkshopRoster(created.chapterId)).length === 0,
          String((await getWorkshopRoster(created.chapterId)).length));

        const contact = {
          contactName: "A Visitor", company: "Co", category: "Builder",
          phone: "", email: "", website: "", notes: "",
          submitterName: "Tess Small", seatTeam: "pt" as const, seatIndex: 0,
        };
        check("somebody with no team may still add a contact",
          validateInput({ ...contact, submitterTeam: NO_TEAM }, TEAMS, false).ok);
        // And the reverse, so the flag is not merely decorative.
        check("but not in a chapter that runs teams",
          !validateInput({ ...contact, submitterTeam: NO_TEAM }, TEAMS, true).ok);
        check("where a real team is still required",
          validateInput({ ...contact, submitterTeam: "pt" }, TEAMS, true).ok);
      } finally {
        await db.delete(chapters).where(eq(chapters.id, small.chapterId));
      }
    }

    console.log("\nIts own PALMS figures, not this chapter's");
    check("the visitor rate is its own", Number(settings.visitorRate) === 0.4);
    check("so is the conversion rate", Number(settings.conversionRate) === 0.5);
    check("and the referrals given", Number(settings.referralsGivenPerMember) === 6);
    // Left blank, so it falls back rather than becoming zero -- a zero would
    // tell the chapter its members receive no referrals at all.
    check("one left blank is null, not zero",
      settings.referralsReceivedPerMember === null,
      String(settings.referralsReceivedPerMember));

    const projection = await getProjectionInputs(created.chapterId);
    check("the projection uses its visitor rate",
      projection.constants.visitorRate === 0.4,
      String(projection.constants.visitorRate));
    check("and its conversion rate",
      projection.constants.conversionRate === 0.5);
    check("the blank one falls back to the default, not to zero",
      projection.constants.referralsReceivedPerMemberMonth ===
        DEFAULT_CONSTANTS.referralsReceivedPerMemberMonth,
      String(projection.constants.referralsReceivedPerMemberMonth));
    // The whole point: this chapter's closing slide must not argue from
    // another chapter's returns.
    check("and none of it is this deployment's chapter's rate",
      projection.constants.visitorRate !== DEFAULT_CONSTANTS.visitorRate &&
      projection.constants.conversionRate !== DEFAULT_CONSTANTS.conversionRate);

    const teams = await getChapterTeams(created.chapterId);
    check("the seats it named are its own",
      teams[0]?.seats[0] === "Scaffolder" && teams[0]?.seats[1] === "Groundworker",
      JSON.stringify(teams[0]?.seats.slice(0, 2)));
    // Only the team it named is its own. A team it said nothing about falls
    // back to the template rather than to an empty column -- "we were not
    // told" is not the same as "this chapter has no marketing seats", and an
    // empty column on the board reads as broken.
    check("the team it named holds exactly what it was given",
      teams.find((team) => team.id === "pt")?.seats.length === 2,
      String(teams.find((team) => team.id === "pt")?.seats.length));
    check("a team it said nothing about keeps the template",
      teams
        .filter((team) => team.id !== "pt")
        .every((team) => team.seats.length === 5));

    const [{ n: seatRows } = { n: 0 }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(chapterSeats)
      .where(eq(chapterSeats.chapterId, created.chapterId))) as { n: number }[];
    check("only the seats it was given were written", seatRows === 2, String(seatRows));

    check("its secret opens its workshop",
      (await isValidAdminSecretFor(created.chapterId, created.secret)) === true);
    // The same secret must be useless anywhere else.
    const real = await db.query.chapters.findFirst({ where: eq(chapters.slug, "dabbers") });
    check("and opens nobody else's",
      (await isValidAdminSecretFor(real!.id, created.secret)) === false);

    const roster = await db
      .select({ email: members.email })
      .from(members)
      .where(eq(members.chapterId, created.chapterId));
    check("its members are attached to it", roster.length === 2);

    const listed = (await listChapters()).find((row) => row.slug === slug);
    check("it appears in the list", Boolean(listed));
    check("with its member count", listed?.members === 2);
    check("and is not flagged as unfinished",
      Boolean(listed?.hasSettings && listed?.hasSeats && listed?.hasSecret));

    console.log("\nEditing it after the fact");
    const edited = await updateChapter(created.chapterId, {
      name: "Renamed Chapter",
      venueName: "A Different Hall",
      venueAddress: "Elsewhere",
      meetingDay: "Friday",
      meetingStart: "07:15",
      meetingEnd: "08:45",
      websiteUrl: "",
      chapterLogoUrl: null,
      powerTeamsEnabled: false,
      seatCategoriesEnabled: false,
      leaderboardEnabled: false,
      categoryRoundEnabled: false,
      tyfcbAmount: "999",
      visitorRate: "0.9",
      conversionRate: null,
      referralsGivenPerMember: null,
      referralsReceivedPerMember: null,
      seats: [
        { teamId: "pt", seatIndex: 0, name: "Thatcher" },
        { teamId: "pt", seatIndex: 1, name: "Stonemason" },
        { teamId: "hl", seatIndex: 0, name: "Florist" },
      ],
    });
    check("the edit succeeds", edited.ok, edited.ok ? "" : edited.error);

    const after = await getChapterSettingsFor(created.chapterId);
    check("the name changed", after.chapterName === "Renamed Chapter");
    check("so did the venue", after.venueName === "A Different Hall");
    check("and the meeting day", after.meetingDay === "Friday");
    check("a figure can be cleared", after.conversionRate === null,
      String(after.conversionRate));
    check("and another set", Number(after.visitorRate) === 0.9);
    check("power teams can be switched off after creation",
      (await chapterUsesPowerTeams(created.chapterId)) === false);

    const afterTeams = await getChapterTeams(created.chapterId);
    check("the seats are replaced, not merged",
      afterTeams.find((t) => t.id === "pt")?.seats.join("|") ===
        "Thatcher|Stonemason",
      JSON.stringify(afterTeams.find((t) => t.id === "pt")?.seats));
    // The chapter row's own name moves too, or the list still shows the old
    // one while its settings say otherwise.
    const renamed = (await listChapters()).find((row) => row.slug === slug);
    check("the chapter list shows the new name",
      renamed?.name === "Renamed Chapter", String(renamed?.name));

    // ---- What a chapter's own admins may change ------------------------
    // Until now this was two screens and neither reached most of the people
    // who need it: the platform area, which only Ryan and Harry can open, and
    // the website's settings screen, which belongs to one chapter because it
    // IS that chapter's website. A chapter that moved venue had to ask.
    console.log("\nA chapter's own admins changing where it meets");
    const details = await getChapterDetails(created.chapterId);
    check("they are read back as they stand",
      details.venueName === "A Different Hall" && details.meetingDay === "Friday",
      JSON.stringify(details));

    const moved = await updateChapterDetails(created.chapterId, {
      ...details,
      name: "Moved Chapter",
      venueName: "The New Hotel",
      venueAddress: "2 New Road",
      meetingDay: "tuesday",
      meetingStart: "07:00",
      meetingEnd: "08:30",
      websiteUrl: "https://example.co.uk",
    });
    check("the move saves", moved.ok, moved.ok ? "" : moved.error);

    const movedSettings = await getChapterSettingsFor(created.chapterId);
    check("the venue moved", movedSettings.venueName === "The New Hotel");
    // Stored in the spelling the date maths expects whatever case it arrived
    // in, because every invitation works the meeting date out from this word.
    check("the day is stored so the date maths can read it",
      movedSettings.meetingDay === "Tuesday", movedSettings.meetingDay);
    check("and the chapter row's name moves with it",
      (await listChapters()).find((row) => row.slug === slug)?.name ===
        "Moved Chapter");

    // The night's shape, the figures and the seats are deliberately out of
    // reach here: they change what the board and the closing slides say.
    check("the open seats are untouched by a details save",
      (await getChapterTeams(created.chapterId))
        .find((t) => t.id === "pt")?.seats.join("|") === "Thatcher|Stonemason");
    check("so are the chapter's figures",
      Number((await getChapterSettingsFor(created.chapterId)).visitorRate) === 0.9);
    check("and so is how its night runs",
      (await getBoardOptions(created.chapterId)).powerTeams === false);

    console.log("\nAnd what it refuses");
    const bad = (patch: Partial<typeof details>) =>
      detailsProblem({ ...details, ...patch });
    check("a chapter with no name", bad({ name: "  " }) !== null);
    check("a venue nobody can look for", bad({ venueName: "" }) !== null);
    // "Thurs" would quietly empty the date out of six invite templates.
    check("a day the date maths cannot parse",
      bad({ meetingDay: "Thurs" }) !== null, String(bad({ meetingDay: "Thurs" })));
    check("a time that is not a time", bad({ meetingStart: "quarter to 7" }) !== null);
    check("a meeting that ends before it starts",
      bad({ meetingStart: "08:30", meetingEnd: "06:45" }) !== null);
    check("and a website that is not a URL",
      bad({ websiteUrl: "bnidabbers" }) !== null);
    check("but a blank website is fine, because it is optional",
      bad({ websiteUrl: "" }) === null);
    check("and a day in any case is fine",
      bad({ meetingDay: "WEDNESDAY" }) === null);

    // ---- And the numbers the closing slides argue from -----------------
    console.log("\nA chapter's own admins changing its PALMS figures");
    const read = await getChapterFigures(created.chapterId);
    // Stored as a fraction, typed as a percentage. Nobody should have to
    // know which is which, so the round trip is what gets tested.
    check("a stored fraction reads back as a percentage",
      read.figures.visitorRatePercent === "90",
      read.figures.visitorRatePercent);
    check("and a chapter with no sync URL is told it may type a TYFCB figure",
      read.tyfcbSynced === false);

    const figured = await updateChapterFigures(created.chapterId, {
      tyfcbAmount: "£1,250,000",
      visitorRatePercent: "25",
      conversionRatePercent: "28.3",
      referralsGivenPerMember: "4.6",
      referralsReceivedPerMember: "",
    });
    check("the figures save", figured.ok, figured.ok ? "" : figured.error);

    const savedFigures = await getChapterSettingsFor(created.chapterId);
    check("a percentage is stored as the fraction every reader expects",
      Number(savedFigures.visitorRate) === 0.25,
      String(savedFigures.visitorRate));
    // 0.283 * 100 is 28.299999999999997 in binary, which is how a rate ends
    // up one ten-thousandth off after a round trip.
    check("and survives the round trip without binary drift",
      fractionToPercent(savedFigures.conversionRate) === "28.3",
      String(fractionToPercent(savedFigures.conversionRate)));
    check("pounds lose their punctuation",
      savedFigures.tyfcbAmount === "1250000", String(savedFigures.tyfcbAmount));
    // Blank means "use the shipped average", which is defensible. Zero would
    // quietly tell a chapter it is worth nothing, on a projector.
    check("a blank figure is cleared rather than zeroed",
      savedFigures.referralsReceivedPerMember === null,
      String(savedFigures.referralsReceivedPerMember));
    check("the workshop reads the new rate",
      (await getProjectionInputs(created.chapterId)).constants.visitorRate === 0.25);
    check("and the venue is untouched by a figures save",
      savedFigures.venueName === "The New Hotel");

    console.log("\nAnd what it refuses");
    const badFigure = (patch: Partial<typeof read.figures>) =>
      figuresProblem({ ...read.figures, ...patch });
    // The one that reached a projector: "160% come along as visitors".
    check("a share of a list over 100%",
      badFigure({ visitorRatePercent: "160" }) !== null,
      String(badFigure({ visitorRatePercent: "160" })));
    check("and it says what the room would have been told",
      (badFigure({ visitorRatePercent: "160" }) ?? "").includes("share of the list"));
    check("a negative rate", badFigure({ conversionRatePercent: "-5" }) !== null);
    check("something that is not a number",
      badFigure({ visitorRatePercent: "a quarter" }) !== null);
    // A yearly or chapter-wide total typed into a per-member per-month box is
    // the same mistake in a different field.
    check("a referral count that cannot be per member per month",
      badFigure({ referralsGivenPerMember: "550" }) !== null,
      String(badFigure({ referralsGivenPerMember: "550" })));
    check("but a real one is fine",
      badFigure({ referralsGivenPerMember: "4.6" }) === null);
    check("a TYFCB that is not an amount",
      badFigure({ tyfcbAmount: "loads" }) !== null);
    check("and blanks everywhere, which mean use the default",
      figuresProblem({
        tyfcbAmount: "",
        visitorRatePercent: "",
        conversionRatePercent: "",
        referralsGivenPerMember: "",
        referralsReceivedPerMember: "",
      }) === null);

    console.log("\nOpen seats as one list, for a chapter that does not group");
    // A chapter entering a flat list should not have to file its own seats
    // into four buckets it does not think in. The team each seat needs is
    // worked out instead, using the same matcher the pipeline map uses.
    check("a pasted column is read", readSeatList("Plumber\n Builder \n\n").length === 2);
    check("commas work too, for a row out of a spreadsheet",
      readSeatList("Plumber, Builder, Roofer").length === 3);
    check("repeats are dropped, whatever the case",
      readSeatList("Plumber\nPLUMBER").length === 1);
    check("quotes around a pasted cell come off",
      readSeatList('"Commercial Cleaner"')[0] === "Commercial Cleaner",
      readSeatList('"Commercial Cleaner"')[0]);
    check("the list reads back A-Z",
      sortSeats(["Roofer", "accountant", "Builder"]).join("|") ===
        "accountant|Builder|Roofer",
      sortSeats(["Roofer", "accountant", "Builder"]).join("|"));

    // "Roofer" and "Commercial Cleaning" are in the shipped template;
    // "Plumber" is not, which is the ordinary case for a chapter pasting its
    // own list -- the template is one chapter's twenty categories.
    const assigned = assignSeatsToTeams([
      "Plumber",
      "Commercial Cleaning",
      "Roofer",
    ]);
    check("a flat list is assigned to teams", assigned.ok,
      assigned.ok ? "" : assigned.error);
    if (assigned.ok) {
      check("every seat keeps its name",
        assigned.seats.length === 3 &&
          ["Plumber", "Commercial Cleaning", "Roofer"].every((name) =>
            assigned.seats.some((row) => row.name === name),
          ),
        JSON.stringify(assigned.seats));
      // The matcher is the one the pipeline map already uses, so a trade it
      // recognises lands in the power team it actually belongs to.
      check("a roofer lands in property and trades",
        assigned.seats.find((row) => row.name === "Roofer")?.teamId === "pt",
        String(assigned.seats.find((row) => row.name === "Roofer")?.teamId));
      check("and commercial cleaning in business services",
        assigned.seats.find((row) => row.name === "Commercial Cleaning")
          ?.teamId === "bs",
        String(
          assigned.seats.find((row) => row.name === "Commercial Cleaning")
            ?.teamId,
        ));
      // One the template has never heard of still gets a team, because every
      // seat row needs one -- and nobody in such a chapter ever sees it.
      check("one the template does not know is still placed",
        Boolean(assigned.seats.find((row) => row.name === "Plumber")?.teamId));
      // Seat indexes must be 0..n-1 within each team, with no gaps, or the
      // board draws a seat nobody can fill.
      const byTeam = new Map<string, number[]>();
      for (const row of assigned.seats) {
        byTeam.set(row.teamId, [...(byTeam.get(row.teamId) ?? []), row.seatIndex]);
      }
      check("seat indexes start at zero with no gaps",
        [...byTeam.values()].every((indexes) =>
          indexes.sort((a, b) => a - b).every((value, at) => value === at),
        ),
        JSON.stringify([...byTeam.entries()]));
    }

    // A trade the template has never heard of still has to go somewhere.
    const odd = assignSeatsToTeams(["Falconer", "Thatcher", "Cooper"]);
    check("a trade nobody has heard of is still placed", odd.ok &&
      odd.seats.length === 3, odd.ok ? "" : odd.error);

    const tooMany = assignSeatsToTeams(
      Array.from({ length: 60 }, (_, i) => `Seat ${i}`),
    );
    check("but there is a limit, and it says so", !tooMany.ok);

    console.log("\nThe three decisions about how a night reads");
    // They used to be one. "No power teams" was taken to mean no grouping
    // AND no scoreboard, so a ten-member chapter that wanted a flat list of
    // seats could not also have a competition -- and it wanted one, per
    // member rather than per team.
    const nightOptions = await getBoardOptions(created.chapterId);
    check("they are read together, in one go",
      typeof nightOptions.powerTeams === "boolean" &&
        typeof nightOptions.seatCategories === "boolean" &&
        typeof nightOptions.leaderboard === "boolean");
    check("and the edit above switched all three off",
      !nightOptions.powerTeams &&
        !nightOptions.seatCategories &&
        !nightOptions.leaderboard,
      JSON.stringify(nightOptions));

    // The combination that caused this: no teams, flat seats, but SCORED.
    const scoredFlat = await updateChapter(created.chapterId, {
      name: "Renamed Chapter",
      venueName: "A Different Hall",
      venueAddress: "Elsewhere",
      meetingDay: "Friday",
      meetingStart: "07:15",
      meetingEnd: "08:45",
      websiteUrl: "",
      chapterLogoUrl: null,
      powerTeamsEnabled: false,
      seatCategoriesEnabled: false,
      leaderboardEnabled: true,
      categoryRoundEnabled: false,
      tyfcbAmount: "999",
      visitorRate: "0.25",
      conversionRate: null,
      referralsGivenPerMember: null,
      referralsReceivedPerMember: null,
      seats: [{ teamId: "pt", seatIndex: 0, name: "Thatcher" }],
    });
    check("a chapter can be unteamed, ungrouped AND scored", scoredFlat.ok,
      scoredFlat.ok ? "" : scoredFlat.error);
    const mixed = await getBoardOptions(created.chapterId);
    check("no power teams", !mixed.powerTeams);
    check("no grouping", !mixed.seatCategories);
    check("but still a competition", mixed.leaderboard);

    // A chapter whose settings cannot be read keeps how it already runs.
    const unknown = await getBoardOptions("00000000-0000-0000-0000-000000000000");
    check("an unreadable chapter falls back to how everybody already runs",
      unknown.powerTeams && unknown.seatCategories && unknown.leaderboard,
      JSON.stringify(unknown));

    console.log("\nEditing the roster after the fact");
    // The roster could only be set at creation, so a typo in an email was
    // permanent and a member who joined the week after could not be added.
    const rosterNow = await listChapterMembers(created.chapterId);
    check("the imported members are listed", rosterNow.length === 2,
      String(rosterNow.length));

    const jane = rosterNow.find((person) => person.email.startsWith("jane"));
    check("with their seat and company", Boolean(jane?.bniSeat), String(jane?.bniSeat));

    const fixed = await updateChapterMember(created.chapterId, jane!.id, {
      firstName: "Jane",
      lastName: "Smithe",
      email: "jane.smithe@example.test",
      company: "Smithe Ltd",
      bniSeat: "Accountant",
      phone: "07700 900111",
      powerTeam: "bs",
      status: "active",
    });
    check("one can be corrected", fixed.ok, fixed.ok ? "" : fixed.error);

    const clash = await updateChapterMember(created.chapterId, jane!.id, {
      firstName: "Jane",
      lastName: "Smithe",
      // The other imported member's address. Two members sharing one would
      // mean whoever signs in gets whichever row the database returned.
      email: rosterNow.find((person) => person.id !== jane!.id)!.email,
      company: "",
      bniSeat: "",
      phone: "",
      powerTeam: null,
      status: "active",
    });
    check("two members cannot share an email", !clash.ok);

    const added = await addChapterMember(created.chapterId, {
      firstName: "Late",
      lastName: "Joiner",
      email: "late.joiner@example.test",
      company: "Joiner & Co",
      bniSeat: "Carpenter",
      phone: "",
      powerTeam: null,
      status: "active",
    });
    check("one can be added", added.ok, added.ok ? "" : added.error);

    const noEmail = await addChapterMember(created.chapterId, {
      firstName: "No",
      lastName: "Address",
      email: "not an email",
      company: "",
      bniSeat: "",
      phone: "",
      powerTeam: null,
      status: "active",
    });
    check("but not without a real email", !noEmail.ok);

    // A second CSV over a roster that already has people in it. The normal
    // way to fix several rows at once is to re-upload a corrected export, so
    // an existing member must be updated rather than duplicated.
    const reimport = await importChapterMembers(
      created.chapterId,
      [
        "Name,Email,Company,Seat",
        "Jane Smithe,jane.smithe@example.test,Smithe Limited,Chartered Accountant",
        "Brand New,brand.new@example.test,New Ltd,Plumber",
      ].join("\n"),
    );
    check("a second CSV imports", reimport.ok, reimport.ok ? "" : reimport.error);
    check("it updates rather than duplicates",
      reimport.ok && reimport.added === 1 && reimport.updated === 1,
      reimport.ok ? `${reimport.added} added, ${reimport.updated} updated` : "");

    const afterImport = await listChapterMembers(created.chapterId);
    check("so the roster grew by one, not two", afterImport.length === 4,
      String(afterImport.length));
    check("and the updated row took the new company",
      afterImport.find((p) => p.email === "jane.smithe@example.test")?.company ===
        "Smithe Limited");

    const gone = await removeChapterMember(created.chapterId, added.ok ? added.id : "");
    check("somebody who never signed in is deleted",
      gone.ok && gone.deleted, JSON.stringify(gone));
    check("and leaves the roster", (await listChapterMembers(created.chapterId)).length === 3);

    // The chapter is in the WHERE clause, not only the lookup: a member id is
    // a uuid somebody could paste from another chapter's page.
    const otherChapter = await getChapterBySlug(SITE_CHAPTER_SLUG);
    const theirs = otherChapter
      ? await listChapterMembers(otherChapter.id)
      : [];
    if (theirs.length > 0) {
      const crossed = await updateChapterMember(created.chapterId, theirs[0]!.id, {
        firstName: "Hijacked",
        lastName: "",
        email: "hijacked@example.test",
        company: "",
        bniSeat: "",
        phone: "",
        powerTeam: null,
        status: "active",
      });
      check("another chapter's member cannot be edited from here", !crossed.ok);
      const stillTheirs = await listChapterMembers(otherChapter!.id);
      check("and their row is untouched",
        stillTheirs.find((p) => p.id === theirs[0]!.id)?.firstName ===
          theirs[0]!.firstName);
      const cutCross = await removeChapterMember(created.chapterId, theirs[0]!.id);
      check("nor removed from here", !cutCross.ok);
      check("and they are still on their own roster",
        (await listChapterMembers(otherChapter!.id)).length === theirs.length);
    }

    console.log("\nSwitching it off and on");
    // Counted before, not hardcoded: the roster above is edited, so a fixed
    // number here would only ever be testing how many rows that section left.
    const rosterSize = (await listChapterMembers(created.chapterId)).filter(
      (person) => person.status === "active",
    ).length;
    await setChapterActive(created.chapterId, false);
    check("it reads as switched off",
      (await listChapters()).find((r) => r.slug === slug)?.isActive === false);
    // Nothing is deleted: that is the whole difference from removing it.
    check("its members are still there",
      (await listChapters()).find((r) => r.slug === slug)?.members === rosterSize,
      `${(await listChapters()).find((r) => r.slug === slug)?.members} vs ${rosterSize}`);
    await setChapterActive(created.chapterId, true);
    check("and it comes back on",
      (await listChapters()).find((r) => r.slug === slug)?.isActive === true);

    console.log("\nRotating the workshop link");
    const rotated = await rotateWorkshopSecret(created.chapterId);
    check("a new secret is issued", Boolean(rotated) && rotated!.length >= 16);
    check("the new one opens the workshop",
      (await isValidAdminSecretFor(created.chapterId, rotated!)) === true);
    // The point of rotating: the old one must stop immediately.
    check("and the old one no longer does",
      (await isValidAdminSecretFor(created.chapterId, created.secret!)) === false);

    console.log("\nA chapter that is only a CRM");
    // What launching one actually looks like: an address and a pipeline, and
    // the list of members arriving some other day.
    const bareSlug = `throwaway-crm-only-${Date.now()}`;
    const bare = await createChapter({
      name: "Throwaway CRM Only",
      slug: bareSlug,
      venueName: "",
      venueAddress: "",
      meetingDay: "",
      meetingStart: "",
      meetingEnd: "",
      workshopEnabled: false,
    });
    check("it is created with nothing but a name and an address", bare.ok,
      bare.ok ? "" : bare.error);
    if (bare.ok) {
      try {
        check("with nobody in it", bare.members === 0);
        check("and no workshop secret to copy down", bare.secret === null);
        // The important half: no secret must mean no entry, not entry with
        // the environment's key, which only the site's own chapter may use.
        check("so nothing opens its workshop admin",
          (await isValidAdminSecretFor(bare.chapterId, "a".repeat(24))) === false);

        // getChapterTeams falls back to the shipped TEAMS for a chapter with
        // no seats of its own, so a chapter created without them would quietly
        // show Dabbers' twenty on its pipeline map. It gets its own rows.
        const [{ n: bareSeats } = { n: -1 }] = (await db
          .select({ n: sql<number>`count(*)::int` })
          .from(chapterSeats)
          .where(eq(chapterSeats.chapterId, bare.chapterId))) as { n: number }[];
        check("it still has seats of its own to file trades under", bareSeats > 0,
          String(bareSeats));

        // The CRM signs its emails with these, so they cannot be skipped.
        const bareSettings = await getChapterSettingsFor(bare.chapterId);
        check("its settings carry its own name",
          bareSettings.chapterName === "Throwaway CRM Only", bareSettings.chapterName);

        // Nobody is locked out of the workshop forever: it is a later
        // decision, not a permanent one.
        const later = await rotateWorkshopSecret(bare.chapterId);
        check("and the workshop can be switched on afterwards",
          Boolean(later) && (await isValidAdminSecretFor(bare.chapterId, later!)) === true);

        // The reason the form stops asking for a list: it can be done here.
        const joined = await addChapterMember(bare.chapterId, {
          firstName: "Nina", lastName: "Patel", email: "nina@example.co.uk",
          company: "Patel Signs", bniSeat: "Signwriter", phone: "", status: "active",
          powerTeam: null,
        });
        check("and members can be added to it afterwards", joined.ok,
          joined.ok ? "" : joined.error);
        check("who land in that chapter and no other",
          (await listChapterMembers(bare.chapterId)).length === 1);
      } finally {
        await db.delete(chapters).where(eq(chapters.id, bare.chapterId));
      }
    }

    console.log("\nA second one with the same slug");
    const again = await createChapter({
      name: "Duplicate", slug, venueName: "", venueAddress: "",
      meetingDay: "", meetingStart: "", meetingEnd: "",
    });
    check("is refused", !again.ok);
    check("and says where the clash is",
      !again.ok && again.error.includes(slug), !again.ok ? again.error : "");

    console.log("\nDeleting a chapter takes everything with it");
    await db.delete(chapters).where(eq(chapters.id, created.chapterId));
    const [{ n: settingsLeft } = { n: -1 }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(chapterSettings)
      .where(eq(chapterSettings.chapterId, created.chapterId))) as { n: number }[];
    const [{ n: seatsLeft } = { n: -1 }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(chapterSeats)
      .where(eq(chapterSeats.chapterId, created.chapterId))) as { n: number }[];
    const [{ n: membersLeft } = { n: -1 }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(members)
      .where(eq(members.chapterId, created.chapterId))) as { n: number }[];
    // This cascade is what makes a half-finished create safe to undo.
    check("its settings went with it", settingsLeft === 0);
    check("its seats went with it", seatsLeft === 0);
    check("its members went with it", membersLeft === 0);
  } finally {
    await db.delete(chapters).where(eq(chapters.id, created.chapterId));
  }

  const after = await realCounts();
  console.log(`\nAFTER  ${after}`);
  check("the real chapter is untouched", before === after, `${before} -> ${after}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
