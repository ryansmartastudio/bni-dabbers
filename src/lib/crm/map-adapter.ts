import { TEAMS, type Team, type TeamId } from "@/lib/workshop/config";
import { normaliseText } from "@/lib/workshop/normalise";
import type { PortalContact } from "@/lib/workshop/portal";
import type { PipelineVisitor } from "@/lib/crm/visitors";

/**
 * Pipeline visitors, in the shape the workshop's invite map already draws.
 *
 * The radial tree is a thousand lines of worked-out geometry -- minimum arc
 * spans so a one-person category is still labelled, short names for seats
 * that never fit, hover handling that lets the pointer reach the card. None
 * of that is CRM-specific, so this adapts the data rather than drawing a
 * second chart.
 */

/**
 * Seat name -> the power team that owns it, for ONE chapter's seats.
 *
 * Built per chapter rather than once from the constant. The constant is this
 * chapter's own twenty categories, so another chapter matching its visitors
 * against them would file most of its pipeline under "Other trades" -- which
 * is exactly the complaint that started this work, in a different guise.
 */
export type SeatIndex = {
  byName: Map<string, TeamId>;
  byDistinctiveWord: Map<string, TeamId>;
};

/**
 * Crude stemmer, enough to see that "building", "builder" and "build" are
 * the same word and that "brokerage" is a "broker".
 *
 * Deliberately not a real stemmer. It only has to connect the handful of
 * endings people vary when they type a trade into a box, and anything
 * cleverer would start merging words that are genuinely different.
 */
function stem(word: string): string {
  let out = word;
  // "y" is in here for the -grapher/-graphy pair: without it "Videography"
  // misses the Videographer seat and "Commercial photography" misses
  // Commercial Photographer, which are exactly the words people type.
  for (const suffix of ["ages", "age", "ings", "ing", "ers", "er", "s", "y"]) {
    if (out.length > suffix.length + 2 && out.endsWith(suffix)) {
      out = out.slice(0, -suffix.length);
      break;
    }
  }
  return out;
}

function words(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2)
    .map(stem);
}

/**
 * Words that belong to exactly one seat, and which seat.
 *
 * The distinctiveness test is what stops "Commercial flooring" being filed
 * under Commercial Cleaning. "Commercial" is in three seat names, so it
 * carries no information; "cleaning" is in one, so it does. Matching on
 * shared words without this would put a flooring company in with the
 * cleaners and nobody would notice until a member rang them.
 */
export function buildSeatIndex(teams: readonly Team[] = TEAMS): SeatIndex {
  const byName = new Map<string, TeamId>();
  const seen = new Map<string, Set<TeamId>>();

  for (const team of teams) {
    for (const seat of team.seats) {
      byName.set(normaliseText(seat), team.id);
      for (const word of words(seat)) {
        const owners = seen.get(word) ?? new Set<TeamId>();
        owners.add(team.id);
        seen.set(word, owners);
      }
    }
  }

  // A word shared by two teams cannot decide between them.
  const byDistinctiveWord = new Map<string, TeamId>();
  for (const [word, owners] of seen) {
    if (owners.size === 1) byDistinctiveWord.set(word, [...owners][0]!);
  }

  return { byName, byDistinctiveWord };
}

/**
 * Which team's seat a visitor's trade belongs to.
 *
 * Exact match first. Failing that, a trade counts as the same seat when it
 * shares a word that belongs to one team and no word that belongs to
 * another -- so "Energy & Utilities Brokerage" finds the Energy & Utilities
 * Broker seat, and "Kitchen installer" finds Kitchen & Bathroom Installer,
 * while "Loft Ladders" and "Landscaper" correctly find nothing, because the
 * chapter has no seat for them.
 *
 * Before this, every one of those sat in the same grey "no seat" lump, which
 * read as a fault in the map rather than as a trade nobody holds.
 */
export function seatTeamFor(
  index: SeatIndex,
  category: string | null,
): TeamId | null {
  if (!category) return null;

  const exact = index.byName.get(normaliseText(category));
  if (exact) return exact;

  const matched = new Set<TeamId>();
  for (const word of words(category)) {
    const team = index.byDistinctiveWord.get(word);
    if (team) matched.add(team);
  }

  // Two teams means the trade straddles them, which is not something to
  // guess at: it goes in the unseated group with its own label.
  return matched.size === 1 ? [...matched][0]! : null;
}

export function toMapContacts(
  visitors: PipelineVisitor[],
  teams: readonly Team[] = TEAMS,
): PortalContact[] {
  const index = buildSeatIndex(teams);
  return visitors.map((visitor) => ({
    id: visitor.id,
    contactName: visitor.name,
    company: visitor.company ?? "",
    phone: visitor.phone,
    email: visitor.email,
    website: visitor.website,
    // The CRM's notes are a timeline, not a field. The map only ever shows a
    // line of text, so it gets the count rather than a note it cannot render.
    notes:
      visitor.noteCount > 0
        ? `${visitor.noteCount} note${visitor.noteCount === 1 ? "" : "s"} on their page`
        : null,
    category: visitor.category ?? "Other",
    seat: visitor.category ?? "Other",
    seatTeam: seatTeamFor(index, visitor.category),
    submitterName: null,
    claimedBy: visitor.ownerName,
    claimedAt: visitor.ownerClaimedAt,
    invitedAt: visitor.invitedAt,
    round: 1,
  }));
}
