import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chapterSeats } from "@/db/schema";
import {
  MAX_SEATS_PER_TEAM,
  TEAMS,
  isTeamId,
  type Team,
  type TeamId,
} from "@/lib/workshop/config";

/**
 * A chapter's own seat names.
 *
 * The four power teams, their colours and the five-seats-each shape are fixed:
 * the scoring, the seat-index bounds and the radial map all assume them, and
 * nothing about them is chapter-specific. The twenty NAMES are, and they are
 * not decoration -- the CRM map files a trade by its seat name, so a chapter
 * looking at somebody else's categories gets its visitors filed under "Other
 * trades". That is the complaint that started this.
 *
 * The constant in config.ts stays as the template a new chapter starts from,
 * and as the fallback if the table cannot be read. It is no longer the answer
 * for anybody but this chapter.
 */

export type ChapterTeams = Team[];

/** The template a new chapter is offered, and the shape everything assumes. */
export function templateSeats(): Array<{ teamId: TeamId; seatIndex: number; name: string }> {
  return TEAMS.flatMap((team) =>
    team.seats.map((name, seatIndex) => ({ teamId: team.id, seatIndex, name })),
  );
}

/**
 * This chapter's teams, with its own seat names filled in.
 *
 * Falls back to the template per seat rather than wholesale: a chapter that
 * has renamed fifteen of its twenty seats should keep those fifteen and show
 * the template for the rest, not lose the lot because one row is missing.
 */
export async function getChapterTeams(chapterId: string): Promise<ChapterTeams> {
  let rows: { teamId: string; seatIndex: number; name: string }[] = [];
  try {
    rows = await db
      .select({
        teamId: chapterSeats.teamId,
        seatIndex: chapterSeats.seatIndex,
        name: chapterSeats.name,
      })
      .from(chapterSeats)
      .where(eq(chapterSeats.chapterId, chapterId))
      .orderBy(asc(chapterSeats.teamId), asc(chapterSeats.seatIndex));
  } catch {
    return TEAMS;
  }

  if (rows.length === 0) return TEAMS;

  const bySlot = new Map<string, string>();
  for (const row of rows) {
    if (!isTeamId(row.teamId)) continue;
    if (row.seatIndex < 0 || row.seatIndex >= MAX_SEATS_PER_TEAM) continue;
    bySlot.set(`${row.teamId}:${row.seatIndex}`, row.name);
  }

  // The chapter's own seats, in its own number of them. Gaps are closed
  // rather than rendered as blanks: deleting seat 2 of 5 leaves indexes
  // 0,1,3,4 behind, and a board with a hole in it looks broken.
  return TEAMS.map((team) => {
    const named: string[] = [];
    for (let index = 0; index < MAX_SEATS_PER_TEAM; index++) {
      const name = bySlot.get(`${team.id}:${index}`);
      if (name) named.push(name);
    }
    // A team the chapter said nothing about keeps the template rather than
    // becoming an empty column. "We were not told" is not the same as "this
    // chapter has no marketing seats", and an empty column reads as broken.
    return { ...team, seats: named.length > 0 ? named : team.seats };
  });
}

/** Replaces one seat's name. */
export async function renameSeat(
  chapterId: string,
  teamId: TeamId,
  seatIndex: number,
  name: string,
): Promise<boolean> {
  const trimmed = name.trim();
  if (trimmed === "") return false;
  if (seatIndex < 0 || seatIndex >= MAX_SEATS_PER_TEAM) return false;

  await db
    .insert(chapterSeats)
    .values({ chapterId, teamId, seatIndex, name: trimmed })
    .onConflictDoUpdate({
      target: [chapterSeats.chapterId, chapterSeats.teamId, chapterSeats.seatIndex],
      set: { name: trimmed, updatedAt: new Date() },
    });
  return true;
}

/** Gives a new chapter its twenty seats. Idempotent. */
export async function createChapterSeats(
  chapterId: string,
  seats: Array<{ teamId: TeamId; seatIndex: number; name: string }> = templateSeats(),
): Promise<number> {
  const usable = seats.filter(
    (seat) =>
      seat.name.trim() !== "" &&
      seat.seatIndex >= 0 &&
      seat.seatIndex < MAX_SEATS_PER_TEAM,
  );
  if (usable.length === 0) return 0;

  await db
    .insert(chapterSeats)
    .values(
      usable.map((seat) => ({
        chapterId,
        teamId: seat.teamId,
        seatIndex: seat.seatIndex,
        name: seat.name.trim(),
      })),
    )
    .onConflictDoNothing();
  return usable.length;
}

/** One seat's name, for a stored team id and index. */
export function seatNameIn(teams: ChapterTeams, teamId: string, seatIndex: number): string {
  const team = teams.find((candidate) => candidate.id === teamId);
  return team?.seats[seatIndex] ?? "";
}

export async function deleteChapterSeats(chapterId: string): Promise<void> {
  await db.delete(chapterSeats).where(and(eq(chapterSeats.chapterId, chapterId)));
}
