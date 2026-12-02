import { getChapterSettingsFor } from "@/lib/settings";
import { powerTeamsFrom } from "@/lib/workshop/power-teams";

/**
 * The four decisions a chapter makes about how its own night reads.
 *
 * Read together, in one query, because every screen on the night needs all
 * three and asking separately meant three round trips to answer one
 * question: what does this room's board look like.
 *
 * They are three separate questions, which is the point. They used to be
 * one: "no power teams" was taken to mean no grouping AND no scoreboard,
 * and a ten-member chapter wanted a flat list of seats but still wanted to
 * see who had added the most. Collapsing them meant the only way to get one
 * was to accept the other.
 *
 * Every fallback is how the first chapter already runs, so a settings row
 * that cannot be read changes nothing rather than quietly reshaping a night
 * that is already in progress.
 */
export type BoardOptions = {
  /** Members belong to a power team, and round one divides the room by it. */
  powerTeams: boolean;
  /** Open seats are grouped under the four team headings, not one list. */
  seatCategories: boolean;
  /** The night is scored, and the board shows who is ahead. */
  leaderboard: boolean;
  /**
   * The night opens with a round that collects CATEGORIES rather than
   * contacts, and what it collects becomes open seats for the rounds after
   * it. This is the one that changes how many rounds there are.
   */
  categoryRound: boolean;
};

export const DEFAULT_BOARD_OPTIONS: BoardOptions = {
  powerTeams: true,
  seatCategories: true,
  leaderboard: true,
  // The only one that defaults off: it adds a round, and a settings row that
  // cannot be read must not add one to a night already in progress.
  categoryRound: false,
};

export function boardOptionsFrom(settings: {
  powerTeamsEnabled: boolean;
  seatCategoriesEnabled: boolean;
  leaderboardEnabled: boolean;
  categoryRoundEnabled: boolean;
}): BoardOptions {
  return {
    powerTeams: powerTeamsFrom(settings),
    seatCategories: settings.seatCategoriesEnabled,
    leaderboard: settings.leaderboardEnabled,
    categoryRound: settings.categoryRoundEnabled,
  };
}

export async function getBoardOptions(chapterId: string): Promise<BoardOptions> {
  try {
    return boardOptionsFrom(await getChapterSettingsFor(chapterId));
  } catch {
    return DEFAULT_BOARD_OPTIONS;
  }
}
