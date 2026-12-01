/**
 * The two rates the closing slides argue from, and how they are typed in.
 *
 * Both are a SHARE, not a count. The workshop's sum is:
 *
 *   contacts listed today  ->  x visitorRate     ->  visitors in the room
 *   visitors in the room   ->  x conversionRate  ->  new members
 *
 * So visitorRate is "of the names on a list, how many actually come along",
 * and nothing else. Dabbers' 0.25 is a quarter of a list turning up; it is
 * not a per-member figure and never was.
 *
 * That distinction cost a real chapter a real slide. The form called the
 * field "Visitor rate, per member per year", which is a genuine PALMS metric
 * but a different one, so a chapter entered 1.6 -- its visitors per member
 * per year -- and the projector told the room that "160% come along as
 * visitors". The number was not wrong; the question was.
 *
 * Two things follow, and they are why this module exists rather than a
 * tidier label:
 *
 * 1. The field is typed as a PERCENTAGE. "25" is how anybody says a quarter;
 *    "0.25" is how a database stores it. The form converts, so nobody has to
 *    wonder whether 25 means a quarter or twenty-five times.
 * 2. Over 100% is refused, here AND on the server. A share above one is not
 *    a bold assumption, it is a different quantity -- which is exactly the
 *    mistake that got made, and the only moment it can be caught is before
 *    it reaches the room.
 *
 * Storage does not change: the database still holds the fraction, so nothing
 * already saved has to be migrated and every reader works as it did.
 */

/** 0.25 -> "25". Trailing zeroes dropped, so 0.1 is "10" and not "10.00". */
export function fractionToPercent(value: string | null): string {
  if (value === null || value.trim() === "") return "";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "";
  // toFixed first, because 0.283 * 100 is 28.299999999999997 in binary.
  return String(Number((parsed * 100).toFixed(4)));
}

/** "25" -> "0.25". Empty stays empty, which means "use the default". */
export function percentToFraction(value: string): string | null {
  const text = value.trim().replace(/%$/, "").trim();
  if (text === "") return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return null;
  return String(Number((parsed / 100).toFixed(6)));
}

export type RateProblem = string | null;

/**
 * Is this a share somebody could actually have measured?
 *
 * Named by what the room would be told, not by the bound that was broken:
 * "160% of the names on a list came along" is the sentence that makes the
 * mistake obvious, and it is the one worth putting in front of whoever typed
 * it.
 */
export function rateProblem(percent: string, what: string): RateProblem {
  const text = percent.trim().replace(/%$/, "").trim();
  if (text === "") return null;

  const parsed = Number(text);
  if (!Number.isFinite(parsed)) {
    return `"${percent.trim()}" is not a number.`;
  }
  if (parsed < 0) return `${what} cannot be negative.`;
  if (parsed > 100) {
    return `${parsed}% would mean more than every name on the list. ${what} is a share of the list, so it cannot be over 100%.`;
  }
  return null;
}

/** The same check, against a stored fraction, for the server to repeat. */
export function fractionProblem(
  value: string | null,
  what: string,
): RateProblem {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return `"${value}" is not a number.`;
  if (parsed < 0) return `${what} cannot be negative.`;
  if (parsed > 1) {
    return `${Math.round(parsed * 100)}% would mean more than every name on the list. ${what} is a share of the list, so it cannot be over 100%.`;
  }
  return null;
}

/**
 * The sentence the projector will actually show, from what is in the box.
 *
 * Shown live under the field, because the error that shipped was not one
 * anybody could have spotted in the input -- 1.6 looks perfectly reasonable.
 * It only reads as wrong once it is a sentence.
 */
export function visitorRatePreview(percent: string): string {
  const text = percent.trim().replace(/%$/, "").trim();
  if (text === "") return "Left blank, the shipped default of 25% is used.";
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return "";
  const rounded = Math.round(parsed);
  return `The slide will read “${rounded}% come along as visitors”. On a list of 100 names, ${rounded} would turn up.`;
}

export function conversionRatePreview(percent: string): string {
  const text = percent.trim().replace(/%$/, "").trim();
  if (text === "") return "Left blank, the shipped default of 28.3% is used.";
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return "";
  const shown = Number(parsed.toFixed(1));
  return `The slide will read “${shown}% join, our actual conversion rate”. Of 100 visitors, about ${Math.round(parsed)} would join.`;
}
