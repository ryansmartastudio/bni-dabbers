import {
  cleanMoney,
  figuresProblem,
  type ChapterFigures,
  type FiguresResult,
} from "@/lib/chapter-figures";
import {
  fractionToPercent,
  percentToFraction,
} from "@/lib/platform/rates";
import { getChapterSettingsFor, updateChapterSettings } from "@/lib/settings";

/**
 * Reading and writing the numbers behind the closing slides.
 *
 * The conversion between a typed percentage and a stored fraction happens
 * here, on both sides, so there is exactly one place that knows which is
 * which. Every reader of these columns -- the workshop's slides, the CRM's
 * projection panel -- still gets the fraction it has always got.
 */

export async function getChapterFigures(chapterId: string): Promise<{
  figures: ChapterFigures;
  /**
   * True when a BNI Connect URL overwrites the TYFCB figure every month, so
   * the form can say that typing one here will not stick.
   */
  tyfcbSynced: boolean;
}> {
  const settings = await getChapterSettingsFor(chapterId);
  return {
    figures: {
      tyfcbAmount: settings.tyfcbAmount ?? "",
      visitorRatePercent: fractionToPercent(settings.visitorRate),
      conversionRatePercent: fractionToPercent(settings.conversionRate),
      referralsGivenPerMember: settings.referralsGivenPerMember ?? "",
      referralsReceivedPerMember: settings.referralsReceivedPerMember ?? "",
    },
    tyfcbSynced: Boolean(settings.tyfcbSourceUrl?.trim()),
  };
}

/**
 * Saves them, for one chapter and only that one.
 *
 * Blank is stored as null rather than zero, and that distinction is the
 * whole reason this cannot just write what it is given: null means "use the
 * shipped default", which is a defensible average, while zero would quietly
 * tell a chapter it is worth nothing and put that on a projector.
 */
export async function updateChapterFigures(
  chapterId: string,
  figures: ChapterFigures,
): Promise<FiguresResult> {
  const problem = figuresProblem(figures);
  if (problem) return { ok: false, error: problem };

  const count = (value: string): string | null => {
    const text = value.trim();
    return text === "" ? null : String(Number(text));
  };

  await updateChapterSettings(chapterId, {
    tyfcbAmount: cleanMoney(figures.tyfcbAmount) || null,
    visitorRate: percentToFraction(figures.visitorRatePercent),
    conversionRate: percentToFraction(figures.conversionRatePercent),
    referralsGivenPerMember: count(figures.referralsGivenPerMember),
    referralsReceivedPerMember: count(figures.referralsReceivedPerMember),
  });

  return { ok: true };
}
