import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  workshopContacts,
  workshopParticipants,
  workshopSessions,
  type WorkshopSession,
} from "@/db/schema";
import {
  CATEGORY_ROUND_SECONDS,
  DEFAULT_CONSTANTS,
  ROUND_DURATIONS,
  SINGLE_ROUND_SECONDS,
  type WorkshopConstants,
  type WorkshopState,
} from "@/lib/workshop/config";
import { getProjectionInputs } from "@/lib/crm/projections";
import { chapterUsesPowerTeams } from "@/lib/workshop/power-teams";

// Defined in config.ts, beside the sequences it walks through; re-exported
// here because every caller already imports it from the session module.
export type { WorkshopState };

/** States in which the server accepts submissions. */
export function isRoundOpen(state: WorkshopState): boolean {
  return state === "round1" || state === "round2";
}

/**
 * The one state in which the server accepts a CATEGORY.
 *
 * Separate from isRoundOpen rather than folded into it, because the two
 * rounds collect different things and every caller of isRoundOpen means
 * contacts. Folding them together would have let a phone post a contact
 * during the category round, into a seat list that was still being written.
 */
export function isCategoryRoundOpen(state: WorkshopState): boolean {
  return state === "categories";
}

/**
 * Which of the two CONTACT rounds this is, for the stored round column.
 *
 * Still 1 or 2 whatever the room is calling them. The category round has no
 * number here on purpose: it files nothing in workshop_contacts, and the
 * export's two sheets are the two contact rounds.
 */
export function roundNumber(state: WorkshopState): 1 | 2 | null {
  if (state === "round1") return 1;
  if (state === "round2") return 2;
  return null;
}

/**
 * This chapter's live session.
 *
 * The chapter filter is the whole point. Without it this returned whichever
 * session in the database was newest, so two chapters running a workshop on
 * the same Thursday would have had every phone, the board, the admin panel
 * and the portal land on one of them -- the unique index has been per chapter
 * since 0017 and happily allows two live rows, and every reader then picked
 * one.
 */
async function newestLiveSession(
  chapterId: string,
): Promise<WorkshopSession | undefined> {
  const [row] = await db
    .select()
    .from(workshopSessions)
    .where(
      and(
        eq(workshopSessions.chapterId, chapterId),
        eq(workshopSessions.isLive, true),
      ),
    )
    .orderBy(desc(workshopSessions.createdAt))
    .limit(1);
  return row;
}

/**
 * The session everything reads and writes, created on first use.
 *
 * A unique index allows only one live session, so a room full of phones
 * hitting a cold database cannot each create their own and scatter the
 * contacts between them. Losers of that race swallow the conflict and read
 * back the session that won.
 */
export async function getLiveSession(
  chapterId: string,
): Promise<WorkshopSession> {
  const existing = await newestLiveSession(chapterId);
  if (existing) return existing;

  const powerTeams = await chapterUsesPowerTeams(chapterId);

  try {
    await db.insert(workshopSessions).values({
      chapterId,
      round1Seconds: ROUND_DURATIONS.round1,
      // A chapter without power teams runs one extended round instead of
      // two. round2 is already the state that means "every seat is open",
      // which is exactly what that round is, so it is the one that gets the
      // time -- six minutes, the same total the two rounds add up to.
      round2Seconds: powerTeams
        ? ROUND_DURATIONS.round2
        : SINGLE_ROUND_SECONDS,
      categorySeconds: CATEGORY_ROUND_SECONDS,
      // Seeded from the chapter's own PALMS figures. Without this a new
      // chapter's first workshop would close by arguing from the shipped
      // defaults, which describe one particular chapter's returns.
      constants: await chapterConstants(chapterId),
    });
  } catch {
    // Someone else won the race; the unique index on is_live rejected ours.
  }

  const settled = await newestLiveSession(chapterId);
  if (!settled) throw new Error("Could not create a workshop session.");
  return settled;
}

/**
 * A chapter's figures, for a session that is about to exist.
 *
 * All six of them, from the same read the CRM uses. It used to take only the
 * four PALMS rates, so the two biggest numbers on the closing slides -- the
 * head count and the referral total -- stayed at the shipped defaults, which
 * are one particular chapter's. A new chapter typed its figures in at
 * creation and then watched the projector tell the room it had 34 members
 * and had passed £6.3 million. Those are the two numbers people in the room
 * can check, which is what made it worse than a rounding error.
 *
 * Falls back to nothing rather than failing: a chapter can reach its
 * workshop before somebody has finished filling in its settings, and a
 * missing figure should mean "use the default", not "no workshop tonight".
 */
async function chapterConstants(
  chapterId: string,
): Promise<Partial<WorkshopConstants>> {
  try {
    return (await getProjectionInputs(chapterId)).constants;
  } catch {
    return {};
  }
}

export type TimedState = {
  state: WorkshopState;
  /** Whole seconds left in the current round, or null outside a round. */
  secondsLeft: number | null;
  /** True when the stored state has been overtaken by the clock. */
  expired: boolean;
};

/**
 * Anything that can be asked what time it is.
 *
 * The category columns are optional rather than required so the handful of
 * places that build a session-shaped object to test the clock keep
 * compiling; a session read from the database always has them.
 */
type Timed = Pick<
  WorkshopSession,
  "state" | "round1StartedAt" | "round2StartedAt" | "round1Seconds" | "round2Seconds"
> & {
  categoryStartedAt?: Date | null;
  categorySeconds?: number | null;
};

/**
 * The three timed states, and where each one lands when its clock runs out.
 *
 * A table rather than a chain of ifs because there are three of them now and
 * the thing that matters is that every row says all three facts: which stamp
 * starts it, how long it runs, and what the night becomes afterwards. A
 * chain of ifs is where a third round gets added with a clock and no
 * landing state, and the session simply stops.
 */
const CLOCKS: Partial<
  Record<
    WorkshopState,
    {
      startedAt: (session: Timed) => Date | null;
      seconds: (session: Timed) => number;
      next: WorkshopState;
    }
  >
> = {
  // The category round pauses on the list the room just made, so somebody
  // can stand up and say "right -- these are your seats".
  categories: {
    startedAt: (session) => session.categoryStartedAt ?? null,
    seconds: (session) => session.categorySeconds ?? CATEGORY_ROUND_SECONDS,
    next: "seatsReady",
  },
  // Round 1 running out pauses for the explanation; round 2 ends the session.
  round1: {
    startedAt: (session) => session.round1StartedAt,
    seconds: (session) => session.round1Seconds,
    next: "break",
  },
  round2: {
    startedAt: (session) => session.round2StartedAt,
    seconds: (session) => session.round2Seconds,
    next: "ended",
  },
};

/**
 * Resolves the session's real state from the server clock.
 *
 * There is no scheduler: a round that has run out of time still reads as
 * `round1`/`round2` in the database until something notices. Every read
 * resolves it here instead, so the board, the phones and the submit handler
 * can never disagree about whether a round is open.
 */
export function resolveState(
  session: Timed,
  now: Date = new Date(),
): TimedState {
  const state = session.state as WorkshopState;
  const clock = CLOCKS[state];
  if (!clock) return { state, secondsLeft: null, expired: false };

  const started = clock.startedAt(session);
  if (!started) return { state, secondsLeft: null, expired: false };

  const elapsed = Math.floor((now.getTime() - started.getTime()) / 1000);
  const left = clock.seconds(session) - elapsed;

  if (left > 0) return { state, secondsLeft: left, expired: false };

  return { state: clock.next, secondsLeft: 0, expired: true };
}

/** Persists a state the clock has already moved past, so the board agrees. */
export async function settleExpiredState(
  session: WorkshopSession,
  resolved: TimedState,
): Promise<void> {
  if (!resolved.expired || resolved.state === session.state) return;
  await db
    .update(workshopSessions)
    .set({
      state: resolved.state,
      version: session.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(workshopSessions.id, session.id));
}

/**
 * A share of a list cannot be over 1, whatever is stored.
 *
 * One chapter's settings held 1.6 -- a real figure of theirs, visitors per
 * week, answering a question the slide does not ask -- and the projector
 * told the room that "160% come along as visitors". The form now refuses it,
 * but a session created before that refusal still carries it, and the
 * projector is the worst possible place to find out. Falling back to the
 * shipped assumption is wrong by some amount; printing 160% is wrong in a
 * way the room can see.
 */
function sane(constants: WorkshopConstants): WorkshopConstants {
  const share = (value: number, fallback: number) =>
    Number.isFinite(value) && value > 0 && value <= 1 ? value : fallback;
  return {
    ...constants,
    visitorRate: share(constants.visitorRate, DEFAULT_CONSTANTS.visitorRate),
    conversionRate: share(
      constants.conversionRate,
      DEFAULT_CONSTANTS.conversionRate,
    ),
  };
}

export function sessionConstants(session: WorkshopSession): WorkshopConstants {
  return sane({ ...DEFAULT_CONSTANTS, ...(session.constants ?? {}) });
}

/**
 * The same, but with the chapter underneath instead of the shipped defaults.
 *
 * What the session stored still wins, because an admin who typed a figure
 * into the panel meant it. The difference is what fills the gaps: a session
 * created before a figure was asked for has nothing stored for it, and the
 * shipped default is one particular chapter's. This is also what repairs the
 * sessions that are already live -- the alternative was asking every chapter
 * to reset its workshop, which would archive the contacts it had collected.
 */
export async function liveConstants(
  session: WorkshopSession,
): Promise<WorkshopConstants> {
  let chapter: Partial<WorkshopConstants> = {};
  try {
    chapter = (await getProjectionInputs(session.chapterId)).constants;
  } catch {
    chapter = {};
  }
  return sane({ ...DEFAULT_CONSTANTS, ...chapter, ...(session.constants ?? {}) });
}

export type ArchivedSession = {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  state: WorkshopState;
  isLive: boolean;
  contacts: number;
  participants: number;
  round1Contacts: number;
  round2Contacts: number;
};

/**
 * Every run, newest first, with its headline counts.
 *
 * Reset archives a session rather than deleting it, so the chapter can run the
 * workshop again without losing the last set of names before the export is
 * taken.
 */
export async function listWorkshopSessions(
  chapterId: string,
): Promise<ArchivedSession[]> {
  const rows = await db
    .select({
      id: workshopSessions.id,
      createdAt: workshopSessions.createdAt,
      updatedAt: workshopSessions.updatedAt,
      state: workshopSessions.state,
      isLive: workshopSessions.isLive,
    })
    .from(workshopSessions)
    .where(eq(workshopSessions.chapterId, chapterId))
    .orderBy(desc(workshopSessions.createdAt));

  if (rows.length === 0) return [];

  const contactCounts = await db
    .select({
      sessionId: workshopContacts.sessionId,
      round: workshopContacts.round,
      total: count(),
    })
    .from(workshopContacts)
    .groupBy(workshopContacts.sessionId, workshopContacts.round);

  const participantCounts = await db
    .select({
      sessionId: workshopParticipants.sessionId,
      total: count(),
    })
    .from(workshopParticipants)
    .groupBy(workshopParticipants.sessionId);

  return rows.map((row) => {
    const mine = contactCounts.filter((c) => c.sessionId === row.id);
    const round1 = mine.find((c) => c.round === 1)?.total ?? 0;
    const round2 = mine.find((c) => c.round === 2)?.total ?? 0;
    return {
      ...row,
      state: row.state as WorkshopState,
      contacts: round1 + round2,
      round1Contacts: round1,
      round2Contacts: round2,
      participants:
        participantCounts.find((p) => p.sessionId === row.id)?.total ?? 0,
    };
  });
}
