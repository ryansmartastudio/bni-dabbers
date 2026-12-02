"use server";

import { getRequestChapterId } from "@/lib/chapter-request";
import {
  getBlockedNames,
  submitContact,
  type SubmitInput,
} from "@/lib/workshop/contacts";
import { joinWorkshop, leaveWorkshop } from "@/lib/workshop/participants";
import { getChapterTrades, getWorkshopRoster } from "@/lib/workshop/roster";
import { isSamePerson, normaliseText } from "@/lib/workshop/normalise";
import {
  getLiveSession,
  isCategoryRoundOpen,
  resolveState,
  roundNumber,
} from "@/lib/workshop/session";
import { getChapterTeams } from "@/lib/workshop/seats";
import { chapterUsesPowerTeams } from "@/lib/workshop/power-teams";
import { getBoardOptions } from "@/lib/workshop/board-options";
import {
  addSessionSeat,
  getSessionTeams,
} from "@/lib/workshop/session-seats";

export type SubmitResponse = {
  ok: boolean;
  error?: string;
  points?: number;
  seatIndex?: number;
  seatTeam?: string;
  category?: string;
};

/**
 * Adds one contact. The round is re-checked here against the server clock, so
 * a phone that lagged past the buzzer cannot slip a late submission through.
 */
export async function addWorkshopContact(
  input: SubmitInput,
): Promise<SubmitResponse> {
  const session = await getLiveSession(await getRequestChapterId());
  const resolved = resolveState(session);
  const round = roundNumber(resolved.state);

  if (!round) {
    return { ok: false, error: "That round has closed. Look at the big screen." };
  }

  const chapterId = await getRequestChapterId();
  const [blocked, chapterTeams, powerTeams] = await Promise.all([
    getBlockedNames(chapterId),
    getChapterTeams(chapterId),
    chapterUsesPowerTeams(chapterId),
  ]);

  // The seats the room asked for tonight count as seats. Without them the
  // bounds check below would refuse every contact added to one -- the member
  // would be tapping a seat the board is showing and being told to pick a
  // seat.
  const teams = await getSessionTeams(chapterTeams, session.id);

  // Round 1 is own-team only; the client hides other teams but the server
  // decides. A chapter without power teams has no own team, and no round 1
  // either -- the rule has nothing to enforce.
  if (powerTeams && round === 1 && input.seatTeam !== input.submitterTeam) {
    return { ok: false, error: "Round 1 is your own team's seats only." };
  }

  const result = await submitContact(
    session.id,
    round,
    input,
    blocked,
    teams,
    powerTeams,
  );

  if (!result.ok) return { ok: false, error: result.error };

  return {
    ok: true,
    points: result.contact.points,
    seatIndex: result.contact.seatIndex,
    seatTeam: result.contact.seatTeam,
    category: result.contact.category,
  };
}


export type CategoryResponse = {
  ok: boolean;
  error?: string;
  /** The seat as it went on the board, which may not be how it was typed. */
  name?: string;
};

/**
 * Adds one trade the room wants sitting in it.
 *
 * The round is re-checked here against the server clock for the same reason
 * contacts are: a phone that lagged past the buzzer must not slip a seat onto
 * a list the room has already been shown.
 *
 * The TEAM is never taken from the request. The phone knows which group it
 * showed the member, but a seat's team decides which members may fill it in
 * the own-team round, so it is worked out on the server from the trade's own
 * name -- and for most of the traffic that means the predefined list
 * answering for itself.
 */
export async function addWorkshopCategory(
  name: string,
  submitterName?: string,
): Promise<CategoryResponse> {
  const chapterId = await getRequestChapterId();
  const session = await getLiveSession(chapterId);
  const resolved = resolveState(session);

  if (!isCategoryRoundOpen(resolved.state)) {
    return {
      ok: false,
      error: "That round has closed. Look at the big screen.",
    };
  }

  // Belt and braces: a chapter that never asked for this round cannot be in
  // that state, but a seat list is what the rest of the night runs on.
  const options = await getBoardOptions(chapterId);
  if (!options.categoryRound) {
    return { ok: false, error: "This chapter isn't collecting seats tonight." };
  }

  const [chapterTeams, memberTrades] = await Promise.all([
    getChapterTeams(chapterId),
    getChapterTrades(chapterId),
  ]);

  const result = await addSessionSeat({
    sessionId: session.id,
    chapterTeams,
    memberTrades,
    name,
    addedBy: submitterName ?? null,
  });

  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, name: result.seat.name };
}

/**
 * Signs a member into the room so the board can show who is here.
 *
 * The submitted name is resolved back to the roster and stored in the roster's
 * own spelling. The lobby is projected to the room, so nothing reaches it
 * straight from a request body — and it keeps one member's display name stable
 * however they typed it or whichever device they used.
 */
export async function joinWorkshopSession(
  name: string,
  team: string,
): Promise<{ ok: boolean; error?: string }> {
  const roster = await getWorkshopRoster(await getRequestChapterId());
  const key = normaliseText(name);
  const match =
    roster.find((member) => normaliseText(member.name) === key) ??
    roster.find((member) => isSamePerson(member.name, name));

  if (!match) {
    return { ok: false, error: "Pick your name from the list." };
  }

  const session = await getLiveSession(await getRequestChapterId());
  return joinWorkshop(session.id, match.name, team);
}


/**
 * Signs a member out of the room.
 *
 * Used by "Not you?", so a phone handed to the wrong person, or picked from
 * the list by mistake, takes that name off Harry's lobby rather than leaving a
 * ghost in the count he is reading to decide when to start.
 */
export async function leaveWorkshopSession(
  name: string,
): Promise<{ ok: boolean }> {
  const trimmed = name.trim();
  if (!trimmed) return { ok: true };
  const session = await getLiveSession(await getRequestChapterId());
  await leaveWorkshop(session.id, trimmed);
  return { ok: true };
}


/** Trims, collapses whitespace and strips control characters. */
function cleanField(value: string, max: number): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Signs a visitor in. They are not on the roster, so they give their own name
 * and company and pick a team.
 *
 * Both fields are cleaned rather than trusted: this is the one place where
 * free text a stranger typed ends up projected on the wall, so control
 * characters go and the length is capped at something that still fits the
 * lobby.
 */
export async function joinWorkshopAsGuest(
  name: string,
  company: string,
  team: string,
): Promise<{ ok: boolean; error?: string }> {
  const cleanName = cleanField(name, 40);
  const cleanCompany = cleanField(company, 40);

  if (cleanName.length < 2) {
    return { ok: false, error: "Please add your name." };
  }
  if (cleanCompany.length < 2) {
    return { ok: false, error: "Please add your company." };
  }

  const session = await getLiveSession(await getRequestChapterId());
  // Company rides along in the display name: the lobby and the export both
  // want it, and it saves a column that only visitors would ever fill in.
  return joinWorkshop(session.id, `${cleanName} (${cleanCompany})`, team);
}
