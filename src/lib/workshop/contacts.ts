import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { members, workshopContacts, type WorkshopContact } from "@/db/schema";
import {
  NAMES_PER_SEAT,
  OTHER_SEAT,
  POINTS_NORMAL,
  POINTS_TRIPLE,
  TEAMS,
  getTeam,
  NO_TEAM,
  isTeamId,
  type Team,
  type TeamSlot,
  type TeamId,
} from "@/lib/workshop/config";
import {
  emailKey,
  isSamePerson,
  normaliseText,
  phoneKey,
} from "@/lib/workshop/normalise";

/**
 * Names from Harry's spec, kept as a floor under the live roster.
 *
 * The live roster is the real source (it has since grown to 36, and a member
 * missing from this list must still be blocked), but if the roster query fails
 * mid-session we would rather over-block than let a member through.
 */
const SPEC_ROSTER = [
  "Benjamin Warr-Barnes", "Daniel Corden", "Danny Bland", "James Starkey",
  "Roy Chesworth", "Dale Cox", "Daniel Scott", "Oliver Cooper", "Travis Alcott",
  "Lauren Tudor", "Jon Griffiths", "Layla Dean", "Kyle Watt", "Richard Capener",
  "Megan Gilsenan", "Joel Dovey", "Penelope Trotman", "Matt Fludgate",
  "Jason Munnelly", "Jamie Riseley", "Jack Beaumont", "Cheryl Mckay",
  "Robert Adams", "Jez Touch", "Harry Heath", "Martin Neal", "Bex Widdowson",
  "Heather Pritchett", "Lee Taylor", "Lisa Gallimore", "Ryan McCandless",
  "Darren Page", "Sam Taylor", "Marc Halstead",
];

/** Current members, from the live roster where available, else the spec list. */
export async function getBlockedNames(chapterId: string): Promise<string[]> {
  try {
    const rows = await db
      .select({ first: members.firstName, last: members.lastName })
      .from(members)
      .where(
        and(
          eq(members.chapterId, chapterId),
          eq(members.status, "active"),
        ),
      );
    const live = rows.map((r) => `${r.first} ${r.last}`);
    return [...new Set([...live, ...SPEC_ROSTER])];
  } catch {
    return SPEC_ROSTER;
  }
}

export type SubmitInput = {
  /** The member who suggested this contact; they make the invitation. */
  submitterName?: string;
  submitterTeam: string;
  seatTeam: string;
  seatIndex: number;
  contactName: string;
  company: string;
  category: string;
  phone: string;
  email: string;
};

export type SubmitResult =
  | { ok: true; contact: WorkshopContact }
  | { ok: false; error: string };

type ValidInput = Omit<SubmitInput, "submitterTeam" | "seatTeam"> & {
  // May be NO_TEAM: the seat always has a team, the submitter need not.
  submitterTeam: TeamSlot;
  seatTeam: TeamId;
};

/** Shape checks that do not need the database. */
export function validateInput(
  input: SubmitInput,
  teams: readonly Team[] = TEAMS,
  powerTeams = true,
): { ok: true; value: ValidInput } | { ok: false; error: string } {
  // The SEAT always belongs to a team: seats stay grouped under the four
  // headings whether or not anybody belongs to one. The SUBMITTER only does
  // when the chapter runs power teams.
  if (!isTeamId(input.seatTeam)) {
    return { ok: false, error: "Pick which key seat this contact fits." };
  }
  const submitterOk = powerTeams
    ? isTeamId(input.submitterTeam)
    : input.submitterTeam === NO_TEAM;
  if (!submitterOk) {
    return {
      ok: false,
      error: powerTeams
        ? "Pick your power team before adding a contact."
        : "Sign in before adding a contact.",
    };
  }

  // Bounded by THIS team's seats rather than by a constant five. A chapter
  // with six seats in a team could not have used the sixth, and one with
  // three would have accepted a contact into a seat it does not have.
  const seatCount =
    teams.find((team) => team.id === input.seatTeam)?.seats.length ?? 0;
  const isOther = input.seatIndex === OTHER_SEAT;
  if (!isOther && (input.seatIndex < 0 || input.seatIndex >= seatCount)) {
    return { ok: false, error: "Pick which key seat this contact fits." };
  }

  const name = input.contactName.trim();
  const company = input.company.trim();
  const category = input.category.trim();

  // The name is the only thing we insist on. Company, phone and email are all
  // optional: in the room people are adding someone they know from memory, and
  // a field they cannot fill is a reason to give up on the name altogether.
  // A name on its own is still a name Harry can chase.
  if (!name) {
    return { ok: false, error: "A contact name is needed." };
  }
  if (isOther && !category) {
    return {
      ok: false,
      error: "Add what this person does, so we know which seat they'd fill.",
    };
  }

  return {
    ok: true,
    value: {
      ...input,
      submitterTeam: input.submitterTeam as TeamSlot,
      seatTeam: input.seatTeam,
      contactName: name,
      company,
      category,
    },
  };
}

type PgErrorish = { code?: string; constraint?: string; message?: string; cause?: unknown };

/**
 * Drizzle wraps driver errors in a DrizzleQueryError, so the Postgres `code`
 * and `constraint` sit on the cause rather than the error we catch.
 */
function rootCause(error: unknown): PgErrorish {
  let current = error as PgErrorish;
  const seen = new Set<unknown>();
  while (current && typeof current === "object" && current.cause && !seen.has(current)) {
    seen.add(current);
    current = current.cause as PgErrorish;
  }
  return current ?? {};
}

function constraintOf(error: unknown): string {
  const cause = rootCause(error);
  const text = `${cause.constraint ?? ""} ${cause.message ?? ""} ${(error as PgErrorish)?.message ?? ""}`;
  if (text.includes("person_idx")) return "person";
  if (text.includes("phone_idx")) return "phone";
  if (text.includes("email_idx")) return "email";
  return "";
}

function isUniqueViolation(error: unknown): boolean {
  const cause = rootCause(error);
  if (cause.code === "23505" || (error as PgErrorish)?.code === "23505") return true;
  const text = `${cause.message ?? ""} ${(error as PgErrorish)?.message ?? ""}`;
  return text.includes("duplicate key");
}

/**
 * Inserts a contact, awarding triple points when the seat is already full.
 *
 * Points are decided inside the INSERT so two phones filling the last slot at
 * the same moment cannot both read "3 names so far". Duplicates are caught by
 * the unique indexes rather than a read-then-write, for the same reason.
 */
export async function submitContact(
  sessionId: string,
  round: 1 | 2,
  input: SubmitInput,
  blockedNames: string[],
  teams: readonly Team[] = TEAMS,
  powerTeams = true,
): Promise<SubmitResult> {
  const parsed = validateInput(input, teams, powerTeams);
  if (!parsed.ok) return parsed;
  const value = parsed.value;

  const clash = blockedNames.find((member) => isSamePerson(value.contactName, member));
  if (clash) {
    return {
      ok: false,
      error: `${value.contactName} is already a member of this chapter. We're looking for people outside BNI.`,
    };
  }

  const isOther = value.seatIndex === OTHER_SEAT;
  const seatName = isOther
    ? value.category
    : (teams.find((team) => team.id === value.seatTeam)?.seats[value.seatIndex] ??
       value.category);

  const nameKey = normaliseText(value.contactName);
  const companyKey = normaliseText(value.company);
  const pKey = phoneKey(value.phone);
  const eKey = emailKey(value.email);

  // The scoring numbers are inlined rather than bound as parameters: the Neon
  // HTTP driver sends every parameter as text, so a CASE whose branches are
  // both parameters resolves to text and Postgres refuses to store it in an
  // integer column. These are module constants, never user input.
  const seatFull = sql.raw(String(NAMES_PER_SEAT));
  const triple = sql.raw(String(POINTS_TRIPLE));
  const single = sql.raw(String(POINTS_NORMAL));

  // "Other" never fills a seat, so it always scores a single point.
  const pointsExpr = isOther
    ? sql`${single}`
    : sql`(case when (
        select count(*) from ${workshopContacts}
        where ${workshopContacts.sessionId} = ${sessionId}
          and ${workshopContacts.seatTeam} = ${value.seatTeam}
          and ${workshopContacts.seatIndex} = ${value.seatIndex}
      ) >= ${seatFull} then ${triple} else ${single} end)`;

  try {
    const [row] = await db
      .insert(workshopContacts)
      .values({
        sessionId,
        round,
        submitterTeam: value.submitterTeam,
        seatTeam: value.seatTeam,
        seatIndex: value.seatIndex,
        category: seatName,
        contactName: value.contactName,
        company: value.company,
        phone: value.phone.trim() || null,
        email: value.email.trim() || null,
        submitterName: value.submitterName?.trim() || null,
        points: pointsExpr as unknown as number,
        nameKey,
        companyKey,
        phoneKey: pKey,
        emailKey: eKey,
      })
      .returning();

    return { ok: true, contact: row! };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;

    const which = constraintOf(error);
    const existing = await findExisting(sessionId, { nameKey, companyKey, pKey, eKey, which });
    const byTeam = existing ? getTeam(existing.submitterTeam)?.name : null;

    if (which === "phone") {
      return { ok: false, error: `That phone number is already on the list${byTeam ? `, added by ${byTeam}` : ""}.` };
    }
    if (which === "email") {
      return { ok: false, error: `That email address is already on the list${byTeam ? `, added by ${byTeam}` : ""}.` };
    }
    // Name and company together are what make a person unique here, so with
    // no company two different people of the same name collide. Say how to
    // tell them apart rather than just refusing, and never read out "at "
    // with nothing after it.
    const who = value.company
      ? `${value.contactName} at ${value.company}`
      : value.contactName;
    const added = byTeam ? `, added by ${byTeam}` : "";
    return {
      ok: false,
      error: value.company
        ? `${who} is already on the list${added}.`
        : `${who} is already on the list${added}. If yours is a different ${value.contactName}, add their company to tell them apart.`,
    };
  }
}

async function findExisting(
  sessionId: string,
  keys: { nameKey: string; companyKey: string; pKey: string | null; eKey: string | null; which: string },
) {
  const match =
    keys.which === "phone" && keys.pKey
      ? eq(workshopContacts.phoneKey, keys.pKey)
      : keys.which === "email" && keys.eKey
        ? eq(workshopContacts.emailKey, keys.eKey)
        : and(
            eq(workshopContacts.nameKey, keys.nameKey),
            eq(workshopContacts.companyKey, keys.companyKey),
          );

  const [row] = await db
    .select()
    .from(workshopContacts)
    .where(and(eq(workshopContacts.sessionId, sessionId), match))
    .limit(1);
  return row;
}

export type SeatProgress = { filled: number; total: number };

export type BoardSnapshot = {
  totalContacts: number;
  points: Record<TeamId, number>;
  /** Names per seat, capped at NAMES_PER_SEAT for display. */
  seats: Record<TeamId, number[]>;
  /** Uncapped counts, so the admin and export can see the real numbers. */
  seatsRaw: Record<TeamId, number[]>;
  byMember: Array<{ name: string; contacts: number; points: number }>;
  recent: Array<{
    id: string;
    category: string;
    byTeam: TeamId | null;
    seatTeam: TeamId;
    seatIndex: number;
    points: number;
  }>;
};

export async function getBoardSnapshot(
  sessionId: string,
  teams: readonly Team[] = TEAMS,
): Promise<BoardSnapshot> {
  const rows = await db
    .select()
    .from(workshopContacts)
    .where(eq(workshopContacts.sessionId, sessionId))
    .orderBy(asc(workshopContacts.createdAt));

  const points = {} as Record<TeamId, number>;
  const seats = {} as Record<TeamId, number[]>;
  const seatsRaw = {} as Record<TeamId, number[]>;
  for (const team of teams) {
    points[team.id] = 0;
    // Sized to the team's own seats. A fixed five showed a chapter with six
    // a column that could never fill, and one with three two phantom seats.
    seats[team.id] = team.seats.map(() => 0);
    seatsRaw[team.id] = team.seats.map(() => 0);
  }

  for (const row of rows) {
    if (isTeamId(row.submitterTeam)) points[row.submitterTeam] += row.points;
    const seatCount = seats[row.seatTeam as TeamId]?.length ?? 0;
    if (isTeamId(row.seatTeam) && row.seatIndex >= 0 && row.seatIndex < seatCount) {
      seatsRaw[row.seatTeam][row.seatIndex]! += 1;
      seats[row.seatTeam][row.seatIndex] = Math.min(
        NAMES_PER_SEAT,
        seatsRaw[row.seatTeam][row.seatIndex]!,
      );
    }
  }

  // Per member, for a chapter with no teams to compete between. Grouped on
  // the name the room signed in with, which is the only name the board has.
  const tally = new Map<string, { contacts: number; points: number }>();
  for (const row of rows) {
    const name = row.submitterName?.trim();
    if (!name) continue;
    const current = tally.get(name) ?? { contacts: 0, points: 0 };
    tally.set(name, {
      contacts: current.contacts + 1,
      points: current.points + row.points,
    });
  }
  const byMember = [...tally.entries()]
    .map(([name, totals]) => ({ name, ...totals }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.contacts - a.contacts ||
        a.name.localeCompare(b.name, "en-GB"),
    );

  const recent = rows
    .slice(-7)
    .reverse()
    // The team is nullable now rather than a filter. It used to drop any row
    // whose submitter had no power team -- which is EVERY row in a chapter
    // that runs without them, so their "just added" ticker was permanently
    // empty while the room was filling it.
    .map((row) => ({
      id: row.id,
      category: row.category,
      byTeam: isTeamId(row.submitterTeam) ? (row.submitterTeam as TeamId) : null,
      seatTeam: row.seatTeam as TeamId,
      seatIndex: row.seatIndex,
      points: row.points,
    }));

  return { totalContacts: rows.length, points, seats, seatsRaw, byMember, recent };
}
