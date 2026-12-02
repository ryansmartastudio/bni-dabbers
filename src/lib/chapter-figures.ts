import { rateProblem } from "@/lib/platform/rates";

/**
 * The five numbers the closing slides argue from.
 *
 * Separate from the chapter's details, and not just for tidiness. These
 * change on a different clock -- the venue almost never, the referral
 * figures every month when PALMS comes out -- and they fail differently:
 * a wrong venue sends somebody to the wrong hotel, a wrong rate puts a
 * sentence on a projector that the room can check and disbelieve.
 *
 * The head count is NOT here. It is counted live from the active member
 * list, so there is nothing to type and nothing to get out of date.
 *
 * The two rates are typed as PERCENTAGES and stored as fractions, which is
 * the whole subject of lib/platform/rates.ts: a chapter once entered its
 * visitors-per-member-per-year figure of 1.6 into a field that wanted a
 * share, and the projector told the room "160% come along as visitors". The
 * conversion happens on the way in and out, so nobody has to know.
 */

export type ChapterFigures = {
  /** Pounds, last 12 months. Blank means the chapter publishes no figure. */
  tyfcbAmount: string;
  /** "25" for a quarter of a list coming along. */
  visitorRatePercent: string;
  /** "28.3" for the share of visitors who join. */
  conversionRatePercent: string;
  /** Per member, per month. Dabbers runs about 4.6. */
  referralsGivenPerMember: string;
  referralsReceivedPerMember: string;
};

export type FiguresResult = { ok: true } | { ok: false; error: string };

/** "£5,939,467" -> "5939467". Blank stays blank, which means unpublished. */
export function cleanMoney(value: string): string {
  return value.replace(/[£,\s]/g, "").trim();
}

/**
 * More referrals per member per month than this is a typo, not a chapter.
 *
 * A generous ceiling rather than a realistic one: the point is to catch
 * somebody typing a yearly total or a chapter-wide count into a per-member
 * per-month box, which is the same class of mistake as the 1.6 rate.
 */
const MAX_REFERRALS_PER_MONTH = 100;

function countProblem(value: string, what: string): string | null {
  const text = value.trim();
  if (text === "") return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return `"${text}" is not a number.`;
  if (parsed < 0) return `${what} cannot be negative.`;
  if (parsed > MAX_REFERRALS_PER_MONTH) {
    return `${parsed} ${what.toLowerCase()} per member per month is almost certainly a yearly or chapter-wide total. Divide it down, or leave it blank.`;
  }
  return null;
}

/**
 * What is wrong with these, in the words whoever typed them needs.
 *
 * Pure, so the form and the server check one rule rather than two versions
 * of it.
 */
export function figuresProblem(figures: ChapterFigures): string | null {
  const money = cleanMoney(figures.tyfcbAmount);
  if (money !== "") {
    const parsed = Number(money);
    if (!Number.isFinite(parsed)) {
      return `"${figures.tyfcbAmount.trim()}" is not an amount.`;
    }
    if (parsed < 0) return "Thank You For The Business cannot be negative.";
  }

  return (
    rateProblem(figures.visitorRatePercent, "The visitor rate") ??
    rateProblem(figures.conversionRatePercent, "The conversion rate") ??
    countProblem(figures.referralsGivenPerMember, "Referrals given") ??
    countProblem(figures.referralsReceivedPerMember, "Referrals received")
  );
}
