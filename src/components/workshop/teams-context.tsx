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

export function ChapterTeamsProvider({
  teams,
  powerTeams = true,
  children,
}: {
  teams: Team[];
  powerTeams?: boolean;
  children: React.ReactNode;
}) {
  return (
    <ChapterTeamsContext.Provider value={teams}>
      <PowerTeamsContext.Provider value={powerTeams}>
        {children}
      </PowerTeamsContext.Provider>
    </ChapterTeamsContext.Provider>
  );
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
