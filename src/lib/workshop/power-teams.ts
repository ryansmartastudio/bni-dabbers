import { getChapterSettingsFor } from "@/lib/settings";

/**
 * Does this chapter run the workshop with power teams?
 *
 * A ten-member chapter has none to divide, so round one -- which exists to
 * make members fill their OWN team's seats first -- has nothing to enforce.
 * They run one extended round: find your name, pick a seat, add a contact.
 *
 * Reads through its own helper rather than at every call site, because the
 * answer is needed in the middle of several unrelated paths and the fallback
 * matters: a chapter whose settings cannot be read keeps teams, which is how
 * every chapter has always run.
 */
export async function chapterUsesPowerTeams(chapterId: string): Promise<boolean> {
  try {
    const settings = await getChapterSettingsFor(chapterId);
    return powerTeamsFrom(settings);
  } catch {
    return true;
  }
}

/** Reads the flag off a settings row already in hand. */
export function powerTeamsFrom(settings: Record<string, unknown>): boolean {
  // Declared loosely until 0027 has run against production and the column is
  // declared in the schema: an undefined value means "as every chapter has
  // always run", which is with teams.
  const value = settings.powerTeamsEnabled;
  return value === undefined || value === null ? true : Boolean(value);
}
