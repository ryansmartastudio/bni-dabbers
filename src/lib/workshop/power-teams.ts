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
export function powerTeamsFrom(settings: { powerTeamsEnabled: boolean }): boolean {
  return settings.powerTeamsEnabled;
}
