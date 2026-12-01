"use client";

import { createContext, useContext } from "react";
import { TEAMS, type Team } from "@/lib/workshop/config";

/**
 * The chapter's own seat names, for everything on the night.
 *
 * The board, the phone's seat picker and the admin panel all used to import
 * the constant directly. That constant names this chapter's twenty open
 * categories, so another chapter would have run its whole workshop against
 * somebody else's seats -- adding names to "Kitchen & Bathroom Installer"
 * when what it actually has open is something else entirely.
 *
 * A context rather than props because these components are nested several
 * deep and almost all of them need it; threading a prop through every layer
 * would be twenty touch points for one fact that never changes mid-session.
 *
 * The default is the constant, so a component rendered outside the provider
 * behaves exactly as it did before rather than crashing.
 */
const ChapterTeamsContext = createContext<Team[]>(TEAMS);

/**
 * Whether this chapter runs the night with power teams.
 *
 * Travels with the seats because every screen that asks one asks the other,
 * and because they come from the same place and change at the same time.
 * Defaults to true -- with teams is how every chapter has always run.
 */
const PowerTeamsContext = createContext<boolean>(true);

/**
 * Whether the open seats are grouped under the four team headings.
 *
 * Separate from whether the chapter HAS power teams, because they are
 * separate questions and collapsing them meant a chapter could not have one
 * without the other. Defaults to grouped -- how every chapter has run.
 */
const SeatCategoriesContext = createContext<boolean>(true);

/**
 * Whether the night is scored at all.
 *
 * This used to ride on power teams too: a chapter with no teams was assumed
 * to want no scoreboard. It does want one -- per member rather than per
 * team, because there are ten people in the room and they all know each
 * other.
 */
const LeaderboardContext = createContext<boolean>(true);

/**
 * The chapter's own name, for everything the room reads.
 *
 * Every screen on the night said "BNI Dabbers" in plain text. Harmless while
 * there was one chapter; the first real second chapter saw another chapter's
 * name on its own board, which is worse than saying nothing at all.
 */
const ChapterNameContext = createContext<string>("");

export function ChapterTeamsProvider({
  teams,
  powerTeams = true,
  seatCategories = true,
  leaderboard = true,
  chapterName = "",
  children,
}: {
  teams: Team[];
  powerTeams?: boolean;
  seatCategories?: boolean;
  leaderboard?: boolean;
  chapterName?: string;
  children: React.ReactNode;
}) {
  return (
    <ChapterTeamsContext.Provider value={teams}>
      <PowerTeamsContext.Provider value={powerTeams}>
        <SeatCategoriesContext.Provider value={seatCategories}>
          <LeaderboardContext.Provider value={leaderboard}>
            <ChapterNameContext.Provider value={chapterName}>
              {children}
            </ChapterNameContext.Provider>
          </LeaderboardContext.Provider>
        </SeatCategoriesContext.Provider>
      </PowerTeamsContext.Provider>
    </ChapterTeamsContext.Provider>
  );
}

/** Are the open seats grouped by power team, or shown as one list? */
export function useSeatCategories(): boolean {
  return useContext(SeatCategoriesContext);
}

/** Is the night scored? */
export function useLeaderboard(): boolean {
  return useContext(LeaderboardContext);
}

/** The chapter's name, or "" if it could not be read. Never another one's. */
export function useChapterName(): string {
  return useContext(ChapterNameContext);
}

export function usePowerTeams(): boolean {
  return useContext(PowerTeamsContext);
}

export function useChapterTeams(): Team[] {
  return useContext(ChapterTeamsContext);
}

/** One seat's name, as this chapter calls it. */
export function useSeatLabel(): (teamId: string, seatIndex: number) => string {
  const teams = useChapterTeams();
  return (teamId, seatIndex) => {
    const team = teams.find((candidate) => candidate.id === teamId);
    return team?.seats[seatIndex] ?? "";
  };
}
