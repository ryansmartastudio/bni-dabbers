/**
 * Contact Collector — every tunable number in one place.
 *
 * Source of truth: Harry Heath's build spec and web app brief for the Dabbers
 * Growth Workshop, 19 November 2026. These deliberately differ from the live
 * chapter data on bnidabbers.co.uk (36 active members, £5,939,467 TYFCB synced
 * from BNI Connect on 1 Nov 2026) because Harry is presenting from the printed
 * Growth Plan. He is aware of the gap.
 *
 * Harry can override any of these from the admin screen on the day; the values
 * here are the defaults a fresh session starts with.
 */

export type WorkshopConstants = {
  /** Chapter head count the slides count up from. */
  membersToday: number;
  /** Share of listed contacts expected to attend as visitors. */
  visitorRate: number;
  /** Share of visitors who join — the chapter's actual conversion rate. */
  conversionRate: number;
  /** Referrals given per member per month (PALMS, Mar–Aug 2026: 739 / 160). */
  referralsGivenPerMemberMonth: number;
  /** Referrals received per member per month (PALMS, Mar–Aug 2026: 764 / 160). */
  referralsReceivedPerMemberMonth: number;
  /** Thank You For The Business, last 12 months. */
  tyfcbLast12Months: number;
};

export const DEFAULT_CONSTANTS: WorkshopConstants = {
  membersToday: 34,
  visitorRate: 0.25,
  conversionRate: 0.283,
  referralsGivenPerMemberMonth: 739 / 160,
  referralsReceivedPerMemberMonth: 764 / 160,
  tyfcbLast12Months: 6_331_609,
};

/** Names per seat before it is "full" and extra names start scoring triple. */
export const NAMES_PER_SEAT = 4;
export const POINTS_NORMAL = 1;
export const POINTS_TRIPLE = 3;

/** Round lengths in seconds. Round 2 only starts when an admin presses the button. */
/**
 * One extended round, for a chapter that runs no power teams.
 *
 * Six minutes: the same total time on the clock as the two rounds it
 * replaces, which is a known quantity rather than a guess.
 */
export const SINGLE_ROUND_SECONDS = 360;

export const ROUND_DURATIONS = { round1: 240, round2: 120 } as const;

/**
 * The category round's length.
 *
 * Two minutes: long enough for a room to call out the trades it wants, short
 * enough that it does not eat the round that collects the actual names.
 */
export const CATEGORY_ROUND_SECONDS = 120;

/** A full-screen celebration fires on the board every time this many land. */
export const MILESTONE_EVERY = 10;

export type TeamId = "pt" | "hl" | "bs" | "mv";

export type Team = {
  id: TeamId;
  name: string;
  /** Accent used for the team's identity across phone, board and export. */
  accent: string;
  /** Column background on the board. */
  surface: string;
  /** Column needs a visible edge when its surface is white. */
  outlined?: boolean;
  seats: string[];
};

export const TEAMS: Team[] = [
  {
    id: "pt",
    name: "Property & Trades",
    accent: "#CF2030",
    surface: "#FBE8EA",
    seats: [
      "Builder / General Contractor",
      "Architect / Arch. Technician",
      "Roofer",
      "Kitchen & Bathroom Installer",
      "CCTV & Security",
    ],
  },
  {
    id: "hl",
    name: "Home & Life Events",
    accent: "#8E1520",
    surface: "#FFFFFF",
    outlined: true,
    seats: [
      "Estate & Lettings Agent",
      "Conveyancing Solicitor",
      "Removals & Storage",
      "Later-Life Care Provider",
      "Interior Designer",
    ],
  },
  {
    id: "bs",
    name: "Business Services",
    accent: "#3D3F43",
    surface: "#DCDCDD",
    seats: [
      "Energy & Utilities Broker",
      "Commercial Cleaning",
      "Office Supplies",
      "Commercial Solicitor",
      "Cyber Security",
    ],
  },
  {
    id: "mv",
    name: "Marketing & Visual",
    accent: "#7A7C80",
    surface: "#F4F4F4",
    seats: [
      "Commercial Photographer",
      "Videographer",
      "Promotional Products",
      "Event Planner",
      "SEO / Lead Gen",
    ],
  },
];

/** Sentinel seat index for a team's free-text "Other" contact. */
export const OTHER_SEAT = -1;

/**
 * How many seats the TEMPLATE offers a new chapter, not how many a chapter
 * may have. Chapters add and remove seats, so anything deriving a target
 * from this is answering for the template rather than for the chapter in
 * front of it -- use seatCountsFor() / teamTargetFor() with the chapter's
 * own teams instead.
 */
export const SEATS_PER_TEAM = 5;

/** The most a chapter may hold in one team. A guard, not an expectation. */
export const MAX_SEATS_PER_TEAM = 12;

export const TEAM_TARGET = SEATS_PER_TEAM * NAMES_PER_SEAT;
export const CHAPTER_TARGET = TEAM_TARGET * TEAMS.length;

/** How many names a team can take, given that team's own seats. */
export function teamTargetFor(team: Pick<Team, "seats">): number {
  return team.seats.length * NAMES_PER_SEAT;
}

/** How many names the whole room can take. */
export function chapterTargetFor(teams: readonly Team[]): number {
  return teams.reduce((total, team) => total + teamTargetFor(team), 0);
}

export function getTeam(id: string): Team | undefined {
  return TEAMS.find((team) => team.id === id);
}

export function isTeamId(value: string): value is TeamId {
  return TEAMS.some((team) => team.id === value);
}

/**
 * A member who belongs to no power team.
 *
 * Not a missing value and not a fifth team: a chapter of ten has no power
 * teams to divide, so round one -- which exists to make members fill their
 * OWN team's seats first -- has nothing to divide either. Their members sign
 * in, pick a seat and add a contact.
 *
 * The SEATS stay grouped under the four headings, because that is how the
 * board reads and how the CRM map files a trade. It is only people who stop
 * belonging to one.
 *
 * Stored rather than left null so the column keeps its NOT NULL and every
 * scoring path skips it naturally -- isTeamId says no, which is the right
 * answer to "which team gets these points".
 */
export const NO_TEAM = "none";

export type TeamSlot = TeamId | typeof NO_TEAM;

export function isTeamSlot(value: string): value is TeamSlot {
  return value === NO_TEAM || isTeamId(value);
}

/** The seat's display name, or the typed category for an "Other" contact. */
export function seatLabel(teamId: string, seatIndex: number): string | null {
  const team = getTeam(teamId);
  if (!team) return null;
  if (seatIndex === OTHER_SEAT) return "Other";
  return team.seats[seatIndex] ?? null;
}

/**
 * Where a session is, and the order it walks through.
 *
 * The type lives here, next to the sequences, rather than in session.ts --
 * the two belong together, and config.ts is what everything else already
 * imports.
 */
export type WorkshopState =
  | "waiting"
  /** The optional opening round: the room says what it wants sitting in it. */
  | "categories"
  /** The pause after it, where the board shows the list the room just made. */
  | "seatsReady"
  | "round1"
  | "break"
  | "round2"
  | "ended"
  | "slide1"
  | "slide2";

/**
 * The order a night walks through, forwards.
 *
 * Here rather than in a component because there were TWO copies: the admin
 * panel's, which knew that a chapter with no power teams skips round one,
 * and the board's arrow-key sequence, which did not. So the buttons did the
 * right thing and the projector did not -- and the projector is what the
 * room watches. A chapter with ten members and no teams ran two rounds in a
 * rehearsal because the arrow key is how you actually drive the night.
 *
 * Round 2 is the state that means "every seat is open", which is exactly
 * what the single extended round is, so a chapter without teams starts
 * there and never enters round 1 or the break between them.
 *
 * Built from pieces rather than written out, because there are now four
 * shapes of night rather than two and the written-out lists would have been
 * four copies of the same ordering. Each piece is a decision the chapter
 * made:
 *
 *   waiting  → [categories, seatsReady] → [round1, break] → round2 → ...
 *              the category round             own-team round
 *
 * So one chapter runs one round, another three, out of the same list.
 */
const CATEGORY_STAGES: readonly WorkshopState[] = ["categories", "seatsReady"];
const OWN_TEAM_STAGES: readonly WorkshopState[] = ["round1", "break"];
/**
 * Round 2 is the state that means "every seat is open", which is exactly
 * what a single extended round is -- so a chapter without teams starts
 * there, and the closing stages are the same for everybody.
 */
const OPEN_STAGES: readonly WorkshopState[] = [
  "round2",
  "ended",
  "slide1",
  "slide2",
];

export function stagesFor(
  powerTeams: boolean,
  categoryRound = false,
): readonly WorkshopState[] {
  return [
    "waiting",
    ...(categoryRound ? CATEGORY_STAGES : []),
    ...(powerTeams ? OWN_TEAM_STAGES : []),
    ...OPEN_STAGES,
  ];
}

export const FULL_STAGES: readonly WorkshopState[] = stagesFor(true);
export const STAGES_WITHOUT_TEAMS: readonly WorkshopState[] = stagesFor(false);

/** How many rounds this chapter's night actually has. 1, 2 or 3. */
export function roundCountFor(shape: {
  powerTeams: boolean;
  categoryRound: boolean;
}): number {
  return 1 + (shape.powerTeams ? 1 : 0) + (shape.categoryRound ? 1 : 0);
}

/**
 * Which round of the night this state is, as the room counts them.
 *
 * The numbering moves with the chapter's own shape, which is the whole
 * reason this is a function. Turning the category round on makes the
 * own-team round "round 2" and the free-for-all "round 3" -- and the board,
 * the phone and the admin panel all have to agree about that, or the
 * projector says round 2 while the host says round 3.
 *
 * null for anything that is not a round, and for a chapter with only one
 * round at all: "Round 1 of 1" is a number nobody needs.
 */
export function roundNumberFor(
  state: WorkshopState,
  shape: { powerTeams: boolean; categoryRound: boolean },
): number | null {
  if (roundCountFor(shape) === 1) return null;
  const offset = shape.categoryRound ? 1 : 0;
  if (state === "categories") return shape.categoryRound ? 1 : null;
  if (state === "round1") return shape.powerTeams ? offset + 1 : null;
  if (state === "round2") return offset + (shape.powerTeams ? 2 : 1);
  return null;
}
