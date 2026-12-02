import { normaliseText } from "@/lib/workshop/normalise";

/**
 * The trades the chapter's own members already hold.
 *
 * A BNI chapter has one member per classification -- that exclusivity is most
 * of what people pay for. So the category round must not offer the room a
 * trade one of its own members already sits in: a chapter with a web designer
 * in it cannot ask for a web designer, and putting "Web design" on the board
 * as an open seat tells thirty people to go and find one.
 *
 * MATCHING is the whole job here, because the two sides are written by
 * different people. The list in bni-categories.ts says "Web design"; the
 * member record says whatever was typed when the roster was imported -- "Web
 * Designer", "Web design & SEO", "Website Design". So a trade is reduced to a
 * set of lightly stemmed words, and two trades are the same when those sets
 * are equal.
 *
 * EQUAL, not overlapping, and that is the careful bit. A member listed simply
 * as "Solicitor" must not block Probate, Conveyancing, Private client and
 * Commercial solicitor -- those specialisms are separate seats, which is
 * exactly why a chapter lists them separately. Subset matching would have
 * hidden five real openings to protect one.
 *
 * The bias is deliberate: a missed match means the room asks for a seat that
 * is filled, which the host can see on the panel and remove in a second. A
 * false match means a genuinely open seat is hidden from the room all night,
 * and nobody ever finds out.
 */

export type MemberTrade = {
  /** As the member record spells it. */
  trade: string;
  /** Who holds it, so the room is told rather than just refused. */
  member: string;
};

/**
 * Words that say nothing about WHICH trade this is.
 *
 * Two kinds, and the second kind is the one that earns its keep. Joining
 * words first. Then the generic role words -- services, broker, adviser,
 * consultant, management -- because the member record and the list disagree
 * about them constantly and they never distinguish one trade from another.
 * Saltline's roster is the proof: "Commercial Insurance" against the list's
 * "Commercial insurance broker", "IT Support Services" against "IT support",
 * "Social Media" against "Social media management", "Financial Advisor"
 * against "Independent financial adviser". Four filled seats that a stricter
 * rule would have offered the room as open ones.
 *
 * Dropping them cannot merge two real seats, because what is left is the
 * trade itself: "Business consultant" becomes {business} and "Business
 * coach" stays {business, coach}. And a member whose classification is
 * nothing BUT generic -- plain "Consultant" -- reduces to nothing and
 * therefore blocks nothing, which is the right answer to a word that vague.
 */
const NOISE = new Set([
  "and",
  "the",
  "of",
  "a",
  "an",
  "for",
  "to",
  "ltd",
  "limited",
  "llp",
  "co",
  "company",
  "group",
  "services",
  "service",
  "solutions",
  "solution",
  "management",
  "manager",
  "broker",
  "brokers",
  "brokerage",
  "adviser",
  "advisers",
  "advisor",
  "advisors",
  "advice",
  "independent",
  "consultant",
  "consultants",
  "consulting",
  "consultancy",
  "specialist",
  "specialists",
  "agency",
  "agencies",
]);

/**
 * Trailing forms that turn one trade into another spelling of itself.
 *
 * Longest first, and only applied where enough of the word survives, so
 * "plant" does not become "pl" and "print" stays "print".
 */
const ENDINGS = [
  "ancy",
  "ance",
  "ing",
  "ers",
  "ant",
  "ist",
  "ors",
  "er",
  "or",
  "y",
  "s",
];

function stem(word: string): string {
  for (const ending of ENDINGS) {
    if (word.length > ending.length + 3 && word.endsWith(ending)) {
      return word.slice(0, -ending.length);
    }
  }
  return word;
}

/**
 * A trade reduced to what it is, whoever typed it.
 *
 * Sorted, so "design web" and "web design" agree, and joined with a space so
 * the result can be compared as a string or put in a Set.
 */
export function tradeKey(name: string): string {
  return normaliseText(name)
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "" && !NOISE.has(word))
    .map(stem)
    .sort()
    .join(" ");
}

export function isSameTrade(one: string, other: string): boolean {
  const key = tradeKey(one);
  return key !== "" && key === tradeKey(other);
}

/**
 * Who in the chapter already holds this trade, if anybody.
 *
 * Returns the member's name rather than true/false, because "Web design is
 * taken" is a refusal and "Web design is taken -- that's Bex Widdowson" is
 * also a useful thing to learn in a room full of people.
 */
export function tradeHolder(
  trades: readonly MemberTrade[],
  name: string,
): string | null {
  const key = tradeKey(name);
  if (key === "") return null;
  return trades.find((held) => tradeKey(held.trade) === key)?.member ?? null;
}

/**
 * The list with the chapter's filled seats taken out of it.
 *
 * Gone, not greyed. Naming the member who holds a trade was a nice idea in a
 * room where everybody knows everybody, but it turns the list into a roster:
 * a member scrolling for something to ask for has to read past a dozen
 * entries that are not on offer, and the point of the list is the things
 * that ARE. What a chapter already has is not news to the people in it.
 *
 * Seats already on the board stay visible and greyed, which is a different
 * thing -- those are tonight's work, and seeing one is how somebody knows
 * not to type it again.
 */
export function withoutHeldTrades(
  names: readonly string[],
  trades: readonly MemberTrade[],
): string[] {
  if (trades.length === 0) return [...names];
  const held = new Set(
    trades.map((trade) => tradeKey(trade.trade)).filter((key) => key !== ""),
  );
  return names.filter((name) => !held.has(tradeKey(name)));
}
