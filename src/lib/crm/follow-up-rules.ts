/**
 * The rules of the rating, with no database behind them.
 *
 * Separate from follow-up.ts purely so the screens can have them: that
 * module reaches the database, and a client component importing it drags the
 * Neon driver into the browser bundle. The same three numbers decide what a
 * phone shows and what the server writes, which is the point of them living
 * in one file rather than two.
 */

/** Ratings are 1, 2 or 3 and nothing else, whatever arrives. */
export function isRating(value: number): value is 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3;
}

export const RATING_LABELS: Record<1 | 2 | 3, string> = {
  1: "Ready to apply",
  2: "Interested, with questions",
  3: "Not right now",
};

/** How long before somebody should have been contacted. Harry's numbers. */
export const CONTACT_WITHIN_HOURS: Record<1 | 2 | 3, number> = {
  1: 24,
  2: 48,
  3: 48,
};

/** What a rating asks somebody to do next, pre-filled rather than prescribed. */
export const SUGGESTED_ACTION: Record<1 | 2 | 3, string> = {
  1: "Send the application link",
  2: "Ring them to talk it through",
  3: "Keep in touch — invite them back",
};
