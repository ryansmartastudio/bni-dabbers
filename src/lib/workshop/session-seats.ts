import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { workshopSessionSeats } from "@/db/schema";
import { buildSeatIndex, seatTeamFor } from "@/lib/crm/map-adapter";
import { matchBniCategory } from "@/lib/workshop/bni-categories";
import {
  MAX_SEATS_PER_TEAM,
  TEAMS,
  isTeamId,
  type Team,
  type TeamId,
} from "@/lib/workshop/config";
import {
  cleanCategory,
  mergeSessionSeats,
  type SessionSeat,
} from "@/lib/workshop/added-seats";
import {
  tradeHolder,
  type MemberTrade,
} from "@/lib/workshop/member-trades";
import { normaliseText } from "@/lib/workshop/normalise";

/**
 * Reading and writing the seats a room asks for on the night.
 *
 * The category round collects trades rather than contacts, and what it
 * collects has to become real open seats within about thirty seconds -- the
 * room is looking at the board while it happens. So these rows are the
 * chapter's seat list for the rest of that one session only, merged on top
 * of the seats it maintains in the admin screen.
 *
 * The merge itself, and the shape of a seat, are in added-seats.ts, which
 * the browser imports. A slot is handed out once, at insert, and the only
 * time these rows may be renumbered is before a contact round has started --
 * the only time there is nothing filed against them.
 */

export type AddSeatResult =
  | { ok: true; seat: SessionSeat }
  | { ok: false; error: string };

/** What the room has asked for so far, oldest first. */
export async function listSessionSeats(
  sessionId: string,
): Promise<SessionSeat[]> {
  try {
    const rows = await db
      .select({
        teamId: workshopSessionSeats.teamId,
        seatIndex: workshopSessionSeats.seatIndex,
        name: workshopSessionSeats.name,
        addedBy: workshopSessionSeats.addedBy,
      })
      .from(workshopSessionSeats)
      .where(eq(workshopSessionSeats.sessionId, sessionId))
      .orderBy(asc(workshopSessionSeats.createdAt));

    return rows.flatMap((row) =>
      isTeamId(row.teamId)
        ? [{ ...row, teamId: row.teamId as TeamId }]
        : [],
    );
  } catch {
    // A chapter that does not run the category round has no rows here, and a
    // chapter that does would rather run its night on the seats it already
    // has than not run it at all.
    return [];
  }
}

/** Both lists in one call, for the places that need the night's seats. */
export async function getSessionTeams(
  chapterTeams: readonly Team[],
  sessionId: string,
): Promise<Team[]> {
  return mergeSessionSeats(chapterTeams, await listSessionSeats(sessionId));
}

/**
 * Which power team a trade belongs in.
 *
 * The predefined list answers this for itself, which is most of the traffic
 * and the only answer worth trusting. For something somebody typed, the same
 * word matcher the CRM map uses has a go -- against the chapter's own seats
 * first, since those are the names this room thinks in, then the shipped
 * template.
 *
 * It will often not know, and that is fine rather than a failure: a chapter
 * running this round is usually one that does not group its seats at all, so
 * nobody sees the grouping, and the pipeline map files a visitor from the
 * category typed on the night rather than from the seat's team.
 */
function teamFor(name: string, chapterTeams: readonly Team[]): TeamId | null {
  const known = matchBniCategory(name);
  if (known) return known.teamId;
  return (
    seatTeamFor(buildSeatIndex(chapterTeams), name) ??
    seatTeamFor(buildSeatIndex(TEAMS), name)
  );
}

/** How many seats each team is holding, chapter's own plus tonight's. */
function heldBy(
  chapterTeams: readonly Team[],
  added: readonly SessionSeat[],
): Map<TeamId, number> {
  const held = new Map<TeamId, number>();
  for (const team of chapterTeams) {
    held.set(
      team.id,
      team.seats.length + added.filter((seat) => seat.teamId === team.id).length,
    );
  }
  return held;
}

/**
 * Adds one trade the room asked for.
 *
 * Refuses a repeat rather than silently merging it: somebody who has just
 * typed a seat that is already up there should be told it is already up
 * there, because otherwise they type it again.
 */
export async function addSessionSeat(input: {
  sessionId: string;
  chapterTeams: readonly Team[];
  /**
   * The trades the chapter's own members already hold. A BNI chapter has one
   * member per classification, so a seat one of them sits in is not a seat
   * the room can ask for -- and the phone's list is only half of this, since
   * somebody can type anything into the box beside it.
   */
  memberTrades: readonly MemberTrade[];
  name: string;
  addedBy: string | null;
}): Promise<AddSeatResult> {
  const cleaned = cleanCategory(input.name);
  if (cleaned.length < 2) {
    return { ok: false, error: "Say what trade you'd like in the room." };
  }

  // The list's own spelling where it has one, so "accountant" typed and
  // Accountant tapped are one seat rather than two rows on the wall.
  const known = matchBniCategory(cleaned);
  const name = known?.name ?? cleaned;
  const key = normaliseText(name);

  // The phone takes these out of the list it offers, so this is the other
  // half of the same rule: the box beside that list will take anything, and a
  // chapter with a web designer in it cannot ask for a web designer. The
  // member who holds it is deliberately not named -- the list hides them
  // rather than announcing them, and the refusal should read the same way.
  if (tradeHolder(input.memberTrades, name)) {
    return {
      ok: false,
      error: `The chapter already has ${name} covered.`,
    };
  }

  const already = input.chapterTeams.some((team) =>
    team.seats.some((seat) => normaliseText(seat) === key),
  );
  if (already) {
    return { ok: false, error: `${name} is already on the board.` };
  }

  const added = await listSessionSeats(input.sessionId);
  if (added.some((seat) => normaliseText(seat.name) === key)) {
    return { ok: false, error: `${name} is already on the board.` };
  }

  const held = heldBy(input.chapterTeams, added);
  const wanted = teamFor(name, input.chapterTeams);

  // The team the trade belongs to, or -- when the matcher cannot tell, or
  // that team is full -- whichever has the most room left, so a long list
  // spreads rather than filling one column and then failing.
  const roomy = [...held.entries()]
    .filter(([, count]) => count < MAX_SEATS_PER_TEAM)
    .sort((a, b) => a[1] - b[1]);

  const target =
    wanted && (held.get(wanted) ?? MAX_SEATS_PER_TEAM) < MAX_SEATS_PER_TEAM
      ? wanted
      : roomy[0]?.[0];

  if (!target) {
    return {
      ok: false,
      error: "The board is full. Nothing more will fit on it tonight.",
    };
  }

  const seat: SessionSeat = {
    teamId: target,
    seatIndex: held.get(target) ?? 0,
    name,
    addedBy: input.addedBy?.trim() || null,
  };

  try {
    await db.insert(workshopSessionSeats).values({
      sessionId: input.sessionId,
      teamId: seat.teamId,
      seatIndex: seat.seatIndex,
      name: seat.name,
      nameKey: key,
      addedBy: seat.addedBy,
    });
    return { ok: true, seat };
  } catch {
    // Two phones in the same second. Either they both asked for the same
    // trade, or they both reached for the same free slot. Re-reading answers
    // which, and the honest reply to the first is that it is already there.
    const settled = await listSessionSeats(input.sessionId);
    const mine = settled.find((row) => normaliseText(row.name) === key);
    if (mine) return { ok: false, error: `${name} is already on the board.` };
    return {
      ok: false,
      error: "Somebody else got that slot. Try again.",
    };
  }
}

/**
 * Takes one back off the board.
 *
 * Needed because this is free text on a projector: somebody will type
 * something daft, or a trade the chapter cannot have, and the host has to be
 * able to remove it in front of the room.
 *
 * Only before a contact round has started, and that is not a convenience --
 * removing a seat renumbers the ones after it, and renumbering a seat that
 * contacts are already filed against would quietly re-label somebody else's
 * contact. Before the first contact round there is nothing filed against
 * them, so it is free.
 */
export async function removeSessionSeat(input: {
  sessionId: string;
  chapterTeams: readonly Team[];
  teamId: string;
  seatIndex: number;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isTeamId(input.teamId)) return { ok: false, error: "No such seat." };
  const teamId = input.teamId as TeamId;

  const deleted = await db
    .delete(workshopSessionSeats)
    .where(
      and(
        eq(workshopSessionSeats.sessionId, input.sessionId),
        eq(workshopSessionSeats.teamId, teamId),
        eq(workshopSessionSeats.seatIndex, input.seatIndex),
      ),
    )
    .returning({ id: workshopSessionSeats.id });

  if (deleted.length === 0) return { ok: false, error: "That seat has gone." };

  // Close the gap. Ascending, so every slot being moved into was vacated by
  // the move before it -- which is what lets this run as separate statements
  // on a driver that has no transaction to hold them together.
  const base =
    input.chapterTeams.find((team) => team.id === teamId)?.seats.length ?? 0;
  const remaining = (await listSessionSeats(input.sessionId))
    .filter((seat) => seat.teamId === teamId)
    .sort((a, b) => a.seatIndex - b.seatIndex);

  for (const [position, seat] of remaining.entries()) {
    const index = base + position;
    if (seat.seatIndex === index) continue;
    await db
      .update(workshopSessionSeats)
      .set({ seatIndex: index })
      .where(
        and(
          eq(workshopSessionSeats.sessionId, input.sessionId),
          eq(workshopSessionSeats.teamId, teamId),
          eq(workshopSessionSeats.seatIndex, seat.seatIndex),
        ),
      );
  }

  return { ok: true };
}
