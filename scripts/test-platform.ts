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
import { isValidAdminSecretFor } from "../src/lib/workshop/admin";
import { getChapterTeams } from "../src/lib/workshop/seats";
import { getChapterSettingsFor } from "../src/lib/settings";
import { chapterUsesPowerTeams } from "../src/lib/workshop/power-teams";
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
    check("and hands back a workshop secret once", created.secret.length >= 16);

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

    console.log("\nSwitching it off and on");
    await setChapterActive(created.chapterId, false);
    check("it reads as switched off",
      (await listChapters()).find((r) => r.slug === slug)?.isActive === false);
    // Nothing is deleted: that is the whole difference from removing it.
    check("its members are still there",
      (await listChapters()).find((r) => r.slug === slug)?.members === 2);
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
      (await isValidAdminSecretFor(created.chapterId, created.secret)) === false);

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
