import { buildSeatIndex, seatTeamFor } from "@/lib/crm/map-adapter";
import {
  MAX_SEATS_PER_TEAM,
  TEAMS,
  type TeamId,
} from "@/lib/workshop/config";

/**
 * A chapter's open seats as one A–Z list, and the teams they still need.
 *
 * A chapter that does not group its seats should not have to enter them in
 * four buckets it does not think in -- that was asking somebody to do the
 * filing by hand, in a vocabulary belonging to the chapter next door.
 *
 * But the seats still have to GO somewhere: every seat row carries a team,
 * and the board and the export read it. So the team is worked out rather
 * than asked for, using the same matcher the pipeline map already uses to
 * decide which power team a trade belongs to. "Roofer" lands in Property &
 * Trades whether or not the chapter ever sees the words.
 *
 * It will often not know. The matcher reads the SHIPPED template, which is
 * one chapter's twenty categories, so a trade outside those -- or one that
 * straddles two teams -- is spread across whichever teams still have room.
 * That is fine, and worth saying why rather than leaving as a surprise:
 * nobody in such a chapter sees the grouping, and the pipeline map files a
 * visitor from the category typed on the night rather than from this. An
 * arbitrary placement here costs nothing. Running out of room everywhere is
 * the one case that does, so it is reported rather than silently dropping
 * the tail of somebody's list.
 */

export type FlatSeatResult =
  | { ok: true; seats: Array<{ teamId: TeamId; seatIndex: number; name: string }> }
  | { ok: false; error: string };

/** One seat per line. Blank lines and duplicates go; order is kept for errors. */
export function readSeatList(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  // Commas as well as newlines, because a list pasted out of a spreadsheet
  // row arrives comma-separated and a list pasted from a column does not.
  for (const raw of input.split(/[\n,]/)) {
    const name = raw.trim().replace(/^["']|["']$/g, "").trim();
    if (name === "") continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** The list as the chapter will read it back: A–Z, case-insensitively. */
export function sortSeats(names: string[]): string[] {
  return [...names].sort((a, b) => a.localeCompare(b, "en-GB", { sensitivity: "base" }));
}

export function assignSeatsToTeams(names: string[]): FlatSeatResult {
  const wanted = sortSeats(names);
  const capacity = TEAMS.length * MAX_SEATS_PER_TEAM;
  if (wanted.length > capacity) {
    return {
      ok: false,
      error: `That is ${wanted.length} seats. ${capacity} is the most a chapter can hold.`,
    };
  }

  const index = buildSeatIndex(TEAMS);
  const buckets = new Map<TeamId, string[]>(TEAMS.map((team) => [team.id, []]));

  const unplaced: string[] = [];
  for (const name of wanted) {
    const team = seatTeamFor(index, name);
    const bucket = team ? buckets.get(team) : undefined;
    if (bucket && bucket.length < MAX_SEATS_PER_TEAM) bucket.push(name);
    else unplaced.push(name);
  }

  // Whatever the matcher could not place goes wherever there is room, always
  // into the emptiest team so a long unmatched list spreads rather than
  // filling one bucket and then failing.
  for (const name of unplaced) {
    const target = [...buckets.entries()]
      .filter(([, held]) => held.length < MAX_SEATS_PER_TEAM)
      .sort((a, b) => a[1].length - b[1].length)[0];
    if (!target) {
      return {
        ok: false,
        error: `There is no room left for "${name}". Each of the four groups holds ${MAX_SEATS_PER_TEAM}.`,
      };
    }
    target[1].push(name);
  }

  const seats = [...buckets.entries()].flatMap(([teamId, held]) =>
    held.map((name, seatIndex) => ({ teamId, seatIndex, name })),
  );

  return { ok: true, seats };
}

/** Every seat a chapter holds, flattened and sorted, for the list editor. */
export function flattenSeats(seats: Record<string, string[]>): string[] {
  return sortSeats(
    Object.values(seats).flatMap((names) =>
      names.map((name) => name.trim()).filter(Boolean),
    ),
  );
}
