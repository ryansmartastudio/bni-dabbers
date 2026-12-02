"use server";

import { getRequestChapterId } from "@/lib/chapter-request";
import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { workshopContacts, workshopParticipants, workshopSessions } from "@/db/schema";
import { requireAdminSecretFor } from "@/lib/workshop/admin";
import { promoteWorkshopSession } from "@/lib/crm/visitors";
import {
  CATEGORY_ROUND_SECONDS,
  ROUND_DURATIONS,
  type WorkshopConstants,
} from "@/lib/workshop/config";
import { getLiveSession, resolveState, type WorkshopState } from "@/lib/workshop/session";
import { getChapterTeams } from "@/lib/workshop/seats";
import { canRemoveAskedSeat } from "@/lib/workshop/added-seats";
import { removeSessionSeat } from "@/lib/workshop/session-seats";

/**
 * Checks the secret against THIS chapter, and hands back the chapter.
 *
 * Both halves matter. A secret is only ever valid for one chapter now, and
 * every action below needs to know which chapter it is acting on anyway --
 * returning it here means no action can check one chapter's secret and then
 * go and change another's data.
 */
async function requireWorkshopAdmin(secret: string): Promise<string> {
  const chapterId = await getRequestChapterId();
  await requireAdminSecretFor(chapterId, secret);
  return chapterId;
}


type Result = { ok: boolean; error?: string };

async function bump(
  chapterId: string,
  sessionId: string,
  patch: Record<string, unknown>,
) {
  const session = await getLiveSession(chapterId);
  await db
    .update(workshopSessions)
    .set({ ...patch, version: session.version + 1, updatedAt: new Date() })
    .where(eq(workshopSessions.id, sessionId));
  revalidatePath("/workshop/board");
  revalidatePath("/workshop");
}

export async function setWorkshopState(
  secret: string,
  next: WorkshopState,
): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);

  const patch: Record<string, unknown> = { state: next };
  // Starting a round stamps the server clock; every client derives its
  // countdown from this rather than trusting its own.
  if (next === "categories") patch.categoryStartedAt = new Date();
  if (next === "round1") patch.round1StartedAt = new Date();
  if (next === "round2") patch.round2StartedAt = new Date();

  await bump(chapterId, session.id, patch);
  return { ok: true };
}

/** Ends whichever round is running, without waiting for the buzzer. */
export async function endRoundEarly(secret: string): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);
  const resolved = resolveState(session);

  // The category round ends on the list the room just made, not on a
  // scoreboard: the next thing anybody sees is the seats they asked for.
  if (resolved.state === "categories") {
    await bump(chapterId, session.id, { state: "seatsReady" });
    return { ok: true };
  }
  if (resolved.state === "round1") {
    await bump(chapterId, session.id, { state: "break" });
    return { ok: true };
  }
  if (resolved.state === "round2") {
    await bump(chapterId, session.id, { state: "ended" });
    return { ok: true };
  }
  return { ok: false, error: "No round is running." };
}

export async function updateWorkshopConstants(
  secret: string,
  constants: Partial<WorkshopConstants>,
): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);
  await bump(chapterId, session.id, { constants });
  return { ok: true };
}

export async function updateRoundLengths(
  secret: string,
  round1Seconds: number,
  round2Seconds: number,
  categorySeconds?: number,
): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);
  const clamp = (n: number, fallback: number) =>
    Number.isFinite(n) && n >= 15 && n <= 3600 ? Math.round(n) : fallback;

  await bump(chapterId, session.id, {
    round1Seconds: clamp(round1Seconds, ROUND_DURATIONS.round1),
    round2Seconds: clamp(round2Seconds, ROUND_DURATIONS.round2),
    // Left alone rather than defaulted when the panel does not ask for it,
    // so a chapter that runs no category round cannot have its length reset
    // by saving the two it does run.
    ...(categorySeconds === undefined
      ? {}
      : { categorySeconds: clamp(categorySeconds, CATEGORY_ROUND_SECONDS) }),
  });
  return { ok: true };
}

/**
 * Takes one of the room's own suggestions back off the board.
 *
 * This round puts free text somebody typed on a projector, so the host has
 * to be able to remove something daft -- or a trade the chapter is not
 * allowed to have -- in front of the room.
 *
 * Refused once a contact round has started, and that is not timidity:
 * removing a seat closes the gap behind it, and renumbering a seat that
 * contacts are already filed against would quietly re-label somebody else's
 * contact on the wall.
 */
export async function removeWorkshopCategory(
  secret: string,
  teamId: string,
  seatIndex: number,
): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);
  const state = resolveState(session).state;

  if (!canRemoveAskedSeat(state)) {
    return {
      ok: false,
      error: "Seats can only be removed before the first contact round.",
    };
  }

  const result = await removeSessionSeat({
    sessionId: session.id,
    chapterTeams: await getChapterTeams(chapterId),
    teamId,
    seatIndex,
  });
  if (!result.ok) return result;

  await bump(chapterId, session.id, {});
  return { ok: true };
}

/**
 * Clears the session and starts a fresh one, for wiping rehearsal data before
 * the live run. The old rows are archived rather than dropped, so a mistaken
 * press during the session is recoverable.
 */

/**
 * Archives a run and opens its successor, carrying the settings across.
 *
 * The unique index allows one live session, so the old row has to give the
 * slot up before the new one takes it.
 */
async function handOverToFreshSession(session: {
  id: string;
  chapterId: string;
  round1Seconds: number;
  round2Seconds: number;
  categorySeconds: number;
  constants: unknown;
  portalPassword: string | null;
}) {
  await db
    .update(workshopSessions)
    .set({ isLive: false, updatedAt: new Date() })
    .where(eq(workshopSessions.id, session.id));

  await db.insert(workshopSessions).values({
    // Carried, not looked up: the new run belongs to whoever ran the old one.
    chapterId: session.chapterId,
    round1Seconds: session.round1Seconds,
    round2Seconds: session.round2Seconds,
    categorySeconds: session.categorySeconds,
    constants: session.constants as never,
    // Carried over so starting a new session doesn't lock members out of the
    // portal while they are still working the previous run's list.
    portalPassword: session.portalPassword,
  });
}

export async function resetWorkshop(secret: string): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);
  await handOverToFreshSession(session);

  revalidatePath("/workshop/board");
  revalidatePath("/workshop");
  return { ok: true };
}

/**
 * Permanently removes every contact across all sessions. Intended for after the
 * export is taken, since these are third parties who did not hand their details
 * over themselves.
 */
export async function deleteAllWorkshopData(secret: string): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  // Scoped to this chapter. It used to be three unqualified deletes, so one
  // chapter's admin pressing "delete all data" wiped every chapter's workshop
  // history. Contacts and participants go through the cascade on their
  // session, which is how they were always meant to be reached.
  await db
    .delete(workshopSessions)
    .where(eq(workshopSessions.chapterId, chapterId));
  revalidatePath("/workshop/board");
  revalidatePath("/workshop");
  return { ok: true };
}

const SIM_FIRST = [
  "Alex", "Sam", "Chris", "Jordan", "Kate", "Lucy", "Paul", "Rachel",
  "Steve", "Gemma", "Neil", "Hannah", "Ian", "Claire", "Zoe", "Owen",
];
const SIM_LAST = [
  "Hartley", "Bowden", "Ferris", "Latham", "Prentice", "Ashworth",
  "Quinn", "Sutcliffe", "Mallory", "Beck", "Rowntree", "Vance",
];

/**
 * Adds one fake contact, for rehearsing the board.
 *
 * One per call on purpose: the admin screen calls it on a short interval so
 * contacts trickle in and the board animates each arrival, the way it will on
 * the night. Inserting a batch would make everything jump at once and prove
 * nothing about the micro-interactions.
 *
 * Simulated contacts are named so they are obvious in the export, and the
 * controls are hidden unless the admin URL carries ?sim=1.
 */
export async function simulateWorkshopContact(
  secret: string,
  index: number,
): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);
  const resolved = resolveState(session);
  const round = resolved.state === "round1" ? 1 : resolved.state === "round2" ? 2 : null;
  if (!round) return { ok: false, error: "Start a round first." };

  const { TEAMS: teams, OTHER_SEAT: other } = await import("@/lib/workshop/config");
  const { submitContact } = await import("@/lib/workshop/contacts");

  const by = teams[Math.floor(Math.random() * teams.length)]!;
  // Round 1 locks members to their own team's seats; mirror that here.
  const seatTeam = round === 1 ? by : teams[Math.floor(Math.random() * teams.length)]!;
  const seatIndex = Math.floor(Math.random() * 5);

  const first = SIM_FIRST[index % SIM_FIRST.length];
  const last = SIM_LAST[(index * 5) % SIM_LAST.length];
  const name = `${first} ${last} ${index}`;

  const result = await submitContact(
    session.id,
    round,
    {
      // Marked so rehearsal rows are obvious in the export's "Added by" column.
      submitterName: "(simulated)",
      submitterTeam: by.id,
      seatTeam: seatTeam.id,
      seatIndex: seatIndex === 5 ? other : seatIndex,
      contactName: name,
      company: `Demo Co ${index}`,
      category: "",
      phone: "",
      email: "",
    },
    [],
  );

  if (!result.ok) return { ok: false, error: result.error };

  await bump(chapterId, session.id, {});
  return { ok: true };
}

/**
 * Ends the session from wherever it has got to, jumping straight to the final
 * reveal.
 *
 * Deliberately does not archive: the board stays on the scores while the room
 * is still in it, and members see the thank-you rather than the join screen.
 * Starting the next session is a separate, explicit step.
 */
export async function endWorkshopSession(
  secret: string,
): Promise<Result & { contacts?: number }> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);

  const [row] = await db
    .select({ total: count() })
    .from(workshopContacts)
    .where(eq(workshopContacts.sessionId, session.id));

  await bump(chapterId, session.id, { state: "ended" });
  return { ok: true, contacts: row?.total ?? 0 };
}

/**
 * Sets the password members use to reach the portal.
 *
 * Clearing it closes the portal, which is the right default between sessions:
 * a new run starts with no password until Harry sets one.
 */
export async function setPortalPassword(
  secret: string,
  password: string,
): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  const session = await getLiveSession(chapterId);
  const cleaned = password.trim().slice(0, 64);

  if (cleaned !== "" && cleaned.length < 4) {
    return { ok: false, error: "Use at least 4 characters." };
  }

  await bump(chapterId, session.id, { portalPassword: cleaned === "" ? null : cleaned });
  return { ok: true };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Removes an archived run and everything in it.
 *
 * The live session is refused rather than handled: deleting the one the room
 * is using would take the board, the phones and the portal with it, and the
 * recovery is "start a new session", which is a button of its own. Contacts
 * and participants go with it through the cascade on their foreign keys.
 */
export async function deleteWorkshopSession(
  secret: string,
  sessionId: string,
): Promise<Result> {
  const chapterId = await requireWorkshopAdmin(secret);
  if (!UUID.test(sessionId)) return { ok: false, error: "That isn't a session id." };

  // Looked up within the chapter, so another chapter's session id is "not
  // found" rather than deleted.
  const [row] = await db
    .select({ id: workshopSessions.id })
    .from(workshopSessions)
    .where(
      and(
        eq(workshopSessions.id, sessionId),
        eq(workshopSessions.chapterId, chapterId),
      ),
    )
    .limit(1);
  if (!row) return { ok: false, error: "That session has already gone." };

  const live = await getLiveSession(chapterId);
  if (sessionId === live.id) {
    // Ending a session leaves it holding the live slot on purpose: the board
    // has to stay on the final scores while the room is still looking at it.
    // So deleting the current run is allowed only once it is over, and it
    // hands the slot to a fresh session before going.
    const finished = resolveState(live).state;
    if (finished !== "ended" && finished !== "slide1" && finished !== "slide2") {
      return {
        ok: false,
        error: "This run is still going. End the session first, then delete it.",
      };
    }
    await handOverToFreshSession(live);
  }

  await db
    .delete(workshopSessions)
    .where(
      and(
        eq(workshopSessions.id, sessionId),
        eq(workshopSessions.chapterId, chapterId),
      ),
    );
  revalidatePath("/workshop/admin/[secret]", "page");
  revalidatePath("/workshop/board");
  revalidatePath("/workshop");
  return { ok: true };
}

/**
 * Send a finished session's contacts to the CRM, from the workshop panel.
 *
 * There was already a `promoteSession` action for the CRM, but nothing in
 * any interface called it, so the only way this had ever been done was me
 * running `npm run crm:promote` against the database by hand -- and that
 * script read the deployment's default chapter, so it could not have done it
 * for anybody but the first chapter anyway. For every other chapter the
 * contacts simply sat in the workshop tables.
 *
 * Gated on the workshop secret rather than a CRM sign-in, because that is
 * what whoever ran the night actually has in their hand: they are on the
 * projector laptop with the admin link, not signed in as a member. The
 * secret is already only valid for one chapter, and the chapter comes from
 * the host, so this cannot reach another chapter's pipeline.
 *
 * Idempotent on the contact id, so pressing it twice after a late addition
 * adds only what is new. The room's own record is never modified.
 */
export async function promoteSessionToCrm(
  secret: string,
  sessionId?: string,
): Promise<Result & { added?: number; skipped?: number }> {
  const chapterId = await requireWorkshopAdmin(secret);

  // No id given means the one on screen: the panel's own live session.
  const id = sessionId ?? (await getLiveSession(chapterId)).id;

  try {
    const summary = await promoteWorkshopSession(chapterId, id);
    revalidatePath("/crm");
    return { ok: true, added: summary.added, skipped: summary.skipped };
  } catch {
    return { ok: false, error: "Could not send those to the CRM." };
  }
}
