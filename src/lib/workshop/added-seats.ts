import type { Team, TeamId, WorkshopState } from "@/lib/workshop/config";

/**
 * The seats a room asked for on the night, and how they join the board.
 *
 * Pure on purpose, with no database in it: the board and every phone merge
 * these into the seat list themselves, from the payload they poll, so this
 * module is imported into the browser bundle. The reads and writes live
 * next door in session-seats.ts, which the client never touches.
 *
 * The one thing to be careful about is the SLOT. Everything downstream --
 * the seat progress, the pips, the scoring, the export -- files a contact
 * against two integers, (team, index). A seat whose index moves after a
 * contact has been filed against it does not look broken; it looks like
 * somebody else's contact.
 */

export type SessionSeat = {
  teamId: TeamId;
  seatIndex: number;
  name: string;
  addedBy: string | null;
};

/**
 * The chapter's seats with the night's additions in place.
 *
 * Idempotent on purpose: the server renders the merged list and the client
 * merges again from what it polls, so the same addition arrives twice and
 * must land in the same slot both times. Keyed by index, so it does.
 *
 * A slot past the end of the list is appended rather than left as a hole.
 * That can only happen if somebody edits the chapter's own seats while a
 * session is live -- which already moves every seat under every contact
 * filed tonight -- and a blank row on a projected board reads as broken.
 */
export function mergeSessionSeats(
  teams: readonly Team[],
  added: readonly SessionSeat[],
): Team[] {
  if (added.length === 0) return teams as Team[];

  return teams.map((team) => {
    const mine = added
      .filter((seat) => seat.teamId === team.id)
      .sort((a, b) => a.seatIndex - b.seatIndex);
    if (mine.length === 0) return team;

    const seats = [...team.seats];
    for (const seat of mine) {
      if (seat.seatIndex <= seats.length) seats[seat.seatIndex] = seat.name;
      else seats.push(seat.name);
    }
    return { ...team, seats };
  });
}

/** Trims, collapses whitespace, strips control characters, caps the length. */
export function cleanCategory(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
}

/**
 * Whether a seat the room asked for may still be taken back off the board.
 *
 * Only before the first contact round. Removing one closes the gap behind
 * it, and renumbering a seat that contacts are already filed against would
 * quietly re-label somebody else's contact on the wall.
 *
 * Pure and separate so it can be tested without a session, and so the panel
 * and the action that enforces it are reading the same rule rather than two
 * copies of it.
 */
export function canRemoveAskedSeat(state: WorkshopState): boolean {
  return state === "categories" || state === "seatsReady";
}
