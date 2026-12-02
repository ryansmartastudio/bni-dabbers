import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { members } from "@/db/schema";
import { getSiteChapterId } from "@/lib/chapters";
import { chapterUsesPowerTeams } from "@/lib/workshop/power-teams";
import {
  NO_TEAM,
  isTeamId,
  type TeamId,
  type TeamSlot,
} from "@/lib/workshop/config";
import { isSamePerson, normaliseText } from "@/lib/workshop/normalise";
import type { MemberTrade } from "@/lib/workshop/member-trades";

/**
 * Power team membership, taken from page 2 of the Dabbers Growth Plan 2026/27.
 *
 * Members pick their own name when they join and their team comes from here,
 * so nobody has to remember which power team they are in at 06:45.
 */
export const TEAM_BY_MEMBER: Array<{ team: TeamId; names: string[] }> = [
  {
    team: "pt",
    names: [
      "Benjamin Warr-Barnes", "Daniel Corden", "Danny Bland", "James Starkey",
      "Roy Chesworth", "Dale Cox", "Daniel Scott", "Oliver Cooper",
    ],
  },
  {
    team: "hl",
    names: [
      "Travis Alcott", "Lauren Tudor", "Jon Griffiths", "Layla Dean",
      "Kyle Watt", "Richard Capener", "Megan Gilsenan", "Joel Dovey",
    ],
  },
  {
    team: "bs",
    names: [
      "Penelope Trotman", "Matt Fludgate", "Jason Munnelly", "Jamie Riseley",
      "Jack Beaumont", "Cheryl Mckay", "Robert Adams", "Jez Touch",
      "Harry Heath", "Martin Neal",
    ],
  },
  {
    team: "mv",
    names: [
      "Bex Widdowson", "Heather Pritchett", "Lee Taylor", "Lisa Gallimore",
      "Ryan McCandless", "Darren Page", "Sam Taylor", "Marc Halstead",
    ],
  },
];

/** The 34 from the plan, used if the live roster can't be read. */
const FALLBACK_ROSTER: RosterMember[] = TEAM_BY_MEMBER.flatMap((group) =>
  group.names.map((name) => ({ name, seat: "", team: group.team })),
);

export type RosterMember = {
  name: string;
  seat: string;
  team: TeamSlot;
};

export function teamForMember(name: string): TeamId | null {
  for (const group of TEAM_BY_MEMBER) {
    if (group.names.some((known) => isSamePerson(name, known))) return group.team;
  }
  return null;
}

export function memberKey(name: string): string {
  return normaliseText(name);
}

/**
 * Everyone who could be in the room.
 *
 * The power team comes off the member record now, not a list of 34 names in
 * this file. That list was this chapter's own, so for anybody else it was 34
 * strangers -- and because it doubled as the sign-in allowlist, a chapter
 * whose members were not on it had a workshop nobody could sign in to.
 *
 * A member with no power team is still left out of the sign-in list, which is
 * the behaviour the night was built around. The difference is that it is now
 * a fact about them that an admin can change, rather than a fact about a
 * constant in the source.
 */
export async function getWorkshopRoster(
  chapterId: string,
  /**
   * Left undefined, the chapter is asked. That default is deliberate: this
   * has five call sites, every one of them had to be told, and a wrong
   * answer here is a workshop whose sign-in screen says "0 members in the
   * chapter" on the night. A default that is silently wrong for a new
   * chapter is worse than no default, so there isn't one any more.
   */
  powerTeams?: boolean,
): Promise<RosterMember[]> {
  const usesTeams = powerTeams ?? (await chapterUsesPowerTeams(chapterId));
  try {
    const rows = await db
      .select({
        first: members.firstName,
        last: members.lastName,
        seat: members.bniSeat,
        powerTeam: members.powerTeam,
      })
      .from(members)
      .where(
        and(
          eq(members.chapterId, chapterId),
          eq(members.status, "active"),
        ),
      );

    if (rows.length === 0) return await fallbackRoster(chapterId);

    return rows
      .flatMap((row) => {
        const name = `${row.first} ${row.last}`.trim();
        // Without power teams there is nothing to be left out of, so the
        // sign-in list is simply everybody. With them, a member who has not
        // been placed stays off it, as the night has always worked.
        if (!usesTeams) {
          return [{ name, seat: row.seat ?? "", team: NO_TEAM as TeamSlot }];
        }
        const team = isTeamId(row.powerTeam ?? "") ? (row.powerTeam as TeamId) : null;
        return team ? [{ name, seat: row.seat ?? "", team }] : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  } catch {
    return await fallbackRoster(chapterId);
  }
}

/**
 * Which trades the chapter's own members already hold.
 *
 * Its own read rather than taken off the roster above, and the reason is the
 * roster's one exclusion: with power teams on it leaves out a member who has
 * not been placed in one, because they cannot sign in. They still hold their
 * classification, though, and a seat the chapter cannot have is a seat the
 * room must not be asked to fill.
 *
 * A member with no classification typed in contributes nothing rather than an
 * empty trade that would match every other blank.
 */
export async function getChapterTrades(
  chapterId: string,
): Promise<MemberTrade[]> {
  try {
    const rows = await db
      .select({
        first: members.firstName,
        last: members.lastName,
        seat: members.bniSeat,
      })
      .from(members)
      .where(and(eq(members.chapterId, chapterId), eq(members.status, "active")));

    return rows.flatMap((row) => {
      const trade = (row.seat ?? "").trim();
      if (trade === "") return [];
      return [{ trade, member: `${row.first} ${row.last}`.trim() }];
    });
  } catch {
    // Better to offer a trade that turns out to be taken than to refuse the
    // round because one query failed.
    return [];
  }
}

/**
 * The safety net for the night, and only for the chapter it belongs to.
 *
 * These are real people's names. Handing them to another chapter because a
 * query failed would be worse than showing an empty list, so everybody else
 * gets nothing and a visibly broken sign-in rather than 34 strangers.
 */
async function fallbackRoster(chapterId: string): Promise<RosterMember[]> {
  try {
    return chapterId === (await getSiteChapterId()) ? FALLBACK_ROSTER : [];
  } catch {
    return [];
  }
}
