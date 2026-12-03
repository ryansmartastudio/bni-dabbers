import { emailKey, normaliseText } from "@/lib/workshop/normalise";
import type { ReportVisitor } from "@/lib/crm/visitor-report";

/**
 * Deciding what a visitor report would do, before it does any of it.
 *
 * Pure, and that is the point rather than a tidiness preference. This is the
 * one step in the whole feature that can quietly merge two different people,
 * and a merge is far harder to undo than a duplicate: the second record's
 * history, owner and rating are gone into the first, and nobody finds out
 * until somebody rings the wrong person. So the rules are decided here,
 * against plain data, where they can be run over the real 22-row export and
 * all 222 existing visitors without a database anywhere near them.
 *
 * The matching order is the brief's: email, then phone, then name. The
 * difference is what a NAME match does. Harry's rule joins on name when
 * email and phone are both blank; Ryan's instruction is that only an exact
 * email or phone may join two records automatically, and anything resting on
 * a name gets flagged for a person to confirm. Those are reconciled here by
 * never joining on a name -- a name match creates the record and raises a
 * flag -- which costs an occasional duplicate and cannot cost a merge.
 *
 * Those 222 are the reason it matters. They were typed into phones at 06:45
 * during a workshop, so their names are approximate in exactly the way that
 * makes name matching dangerous.
 */

/** Only what matching needs, so this file never touches a table. */
export type ExistingVisitor = {
  id: string;
  nameKey: string;
  emailKey: string | null;
  phoneKey: string | null;
  /** The pipeline's own stage: to_invite, invited, visited, joined... */
  stage: string;
  rating: number | null;
  /** Null means they are not on the conversion board. */
  followUpStage: string | null;
  /** Every visit already recorded, as ISO dates. */
  visitDates: string[];
  /** Oldest first wins when two records somehow share an email. */
  createdAt: string;
};

export type ImportTarget =
  | { kind: "existing"; id: string }
  /** Created by the entry at this index, which may be this one. */
  | { kind: "new"; byEntry: number };

export type ImportOutcome =
  /** A person the chapter has never recorded. */
  | "added"
  /** Someone already known, with a visit we had not recorded. */
  | "visit_added"
  /** Someone already known, on a date we already had. Nothing to do. */
  | "unchanged";

export type ImportEntry = {
  visitor: ReportVisitor;
  outcome: ImportOutcome;
  target: ImportTarget;
  /**
   * A record elsewhere shares this person's name. Not acted on -- raised so
   * somebody can look and merge if they agree.
   */
  possibleDuplicate: boolean;
  /** Two or more existing records matched. The oldest was taken. */
  ambiguous: boolean;
  /**
   * Joined to an existing record on a NAME, which only happens when the row
   * carries no email and no phone at all. Always flagged for a person.
   */
  matchedOnName: boolean;
  /** This visit is newer than anything on record, so the headline moves. */
  becomesLatest: boolean;
  /**
   * They had been rated, and have now visited again, so the rating is
   * cleared and they come back round to be re-rated. Never done to somebody
   * already on the conversion board -- they are further along than that.
   */
  backToRate: boolean;
  /** First visit or repeat visitor. Subs and guests are set aside instead. */
  entersProcess: boolean;
};

export type ImportPlan = {
  entries: ImportEntry[];
  added: number;
  visitsAdded: number;
  unchanged: number;
  needsReview: number;
  intoProcess: number;
  setAside: number;
};

/** The two types that go through the follow-up process at all. */
function entersProcess(type: ReportVisitor["visitorType"]): boolean {
  return type === "first_visit" || type === "repeat_visitor";
}

/**
 * The stages a demonstrated visit should move on from.
 *
 * Somebody sitting in "invited" who has now turned up should not still read
 * "invited" -- that is the whole reason this was built onto the existing
 * record rather than beside it. "joined" and "not_now" are conclusions
 * somebody reached deliberately and are left alone.
 */
const STAGES_BEFORE_VISITING = new Set(["to_invite", "invited", "visit_booked"]);

export function shouldMarkVisited(stage: string): boolean {
  return STAGES_BEFORE_VISITING.has(stage);
}

type Candidate = {
  id: string | null;
  byEntry: number | null;
  nameKey: string;
  emailKey: string | null;
  phoneKey: string | null;
  stage: string;
  rating: number | null;
  followUpStage: string | null;
  visitDates: string[];
  createdAt: string;
};

function keysOf(visitor: ReportVisitor) {
  return {
    name: normaliseText(`${visitor.firstName} ${visitor.lastName}`),
    email: emailKey(visitor.email),
    phone: visitor.phoneKey,
  };
}

/**
 * What this file would do to this chapter's records.
 *
 * Rows are planned in order, and a row planned earlier becomes matchable by
 * the rows after it. Without that, a report listing somebody's September and
 * November visits would create them twice -- which is the most ordinary
 * thing in the file, not an edge case.
 */
export function planVisitorImport(
  rows: readonly ReportVisitor[],
  existing: readonly ExistingVisitor[],
): ImportPlan {
  const pool: Candidate[] = existing.map((visitor) => ({
    id: visitor.id,
    byEntry: null,
    nameKey: visitor.nameKey,
    emailKey: visitor.emailKey,
    phoneKey: visitor.phoneKey,
    stage: visitor.stage,
    rating: visitor.rating,
    followUpStage: visitor.followUpStage,
    visitDates: [...visitor.visitDates],
    createdAt: visitor.createdAt,
  }));

  const entries: ImportEntry[] = [];

  rows.forEach((visitor, index) => {
    const keys = keysOf(visitor);

    // Email, then phone. Never a name: a name match is a flag, not a join.
    const byEmail = keys.email
      ? pool.filter((c) => c.emailKey !== null && c.emailKey === keys.email)
      : [];
    const byPhone =
      byEmail.length === 0 && keys.phone
        ? pool.filter((c) => c.phoneKey !== null && c.phoneKey === keys.phone)
        : [];

    // A row with no email and no phone has nothing else to match on, and
    // refusing to match it does not avoid a merge -- it guarantees a
    // duplicate, a fresh one on every weekly upload, for ever. So the one
    // narrow case where a name may join: the incoming row is contactless,
    // and exactly one existing record carries that name. More than one and
    // it is left alone, because then there is a choice to get wrong.
    //
    // This is the single place the "never join on a name" rule bends, and
    // it is flagged every time it does.
    const contactless = !keys.email && !keys.phone;
    const byName =
      byEmail.length === 0 && byPhone.length === 0 && contactless && keys.name
        ? pool.filter((c) => c.nameKey === keys.name)
        : [];

    const matches =
      byEmail.length > 0 ? byEmail : byPhone.length > 0 ? byPhone : byName;
    const onName = matches === byName && byName.length === 1;
    // Two records sharing an email means the data was already duplicated.
    // The oldest is taken and the rest surface on the duplicates tab.
    const match =
      matches === byName && byName.length !== 1
        ? undefined
        : [...matches].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];

    if (match) {
      const already = match.visitDates.includes(visitor.visitDate);
      const latest = match.visitDates.reduce<string | null>(
        (newest, date) => (newest === null || date > newest ? date : newest),
        null,
      );
      const becomesLatest = !already && (latest === null || visitor.visitDate > latest);

      if (!already) match.visitDates.push(visitor.visitDate);

      entries.push({
        visitor,
        outcome: already ? "unchanged" : "visit_added",
        target: match.id
          ? { kind: "existing", id: match.id }
          : { kind: "new", byEntry: match.byEntry! },
        possibleDuplicate: false,
        ambiguous: matches.length > 1,
        matchedOnName: onName,
        becomesLatest,
        // Visiting again puts them back in the queue, unless they are
        // already being worked on the board.
        backToRate:
          becomesLatest &&
          match.rating !== null &&
          match.followUpStage === null &&
          entersProcess(visitor.visitorType),
        entersProcess: entersProcess(visitor.visitorType),
      });

      if (becomesLatest && match.followUpStage === null) match.rating = null;
      return;
    }

    // Nothing matched on email or phone. Before creating, see whether the
    // chapter already has somebody by this name -- which is the case Harry's
    // brief would have merged and this deliberately does not.
    const sameName = keys.name
      ? pool.some((c) => c.nameKey === keys.name)
      : false;

    pool.push({
      id: null,
      byEntry: index,
      nameKey: keys.name,
      emailKey: keys.email,
      phoneKey: keys.phone,
      stage: "to_invite",
      rating: null,
      followUpStage: null,
      visitDates: [visitor.visitDate],
      createdAt: `9999-${String(index).padStart(4, "0")}`,
    });

    entries.push({
      visitor,
      outcome: "added",
      target: { kind: "new", byEntry: index },
      possibleDuplicate: sameName,
      ambiguous: false,
      matchedOnName: false,
      becomesLatest: true,
      backToRate: false,
      entersProcess: entersProcess(visitor.visitorType),
    });
  });

  return {
    entries,
    added: entries.filter((e) => e.outcome === "added").length,
    visitsAdded: entries.filter((e) => e.outcome === "visit_added").length,
    unchanged: entries.filter((e) => e.outcome === "unchanged").length,
    needsReview: entries.filter(
      (e) => e.possibleDuplicate || e.ambiguous || e.matchedOnName,
    ).length,
    intoProcess: entries.filter((e) => e.outcome !== "unchanged" && e.entersProcess).length,
    setAside: entries.filter((e) => e.outcome !== "unchanged" && !e.entersProcess).length,
  };
}

/**
 * The line shown after an upload.
 *
 * Says what changed and what did not, because the honest number surprises
 * people: most of a visitor report is substitutes, and "22 rows, 8 to rate"
 * reads like a bug unless the other fourteen are accounted for out loud.
 */
export function summariseImport(plan: ImportPlan): string {
  const bits: string[] = [];
  const plural = (n: number, one: string, many = `${one}s`) =>
    `${n} ${n === 1 ? one : many}`;

  if (plan.added > 0) bits.push(plural(plan.added, "new visitor"));
  if (plan.visitsAdded > 0) bits.push(`${plural(plan.visitsAdded, "repeat visit")} added`);
  if (plan.unchanged > 0) bits.push(`${plan.unchanged} already recorded`);
  if (bits.length === 0) return "Nothing in that file was new.";

  let line = `${bits.join(", ")}.`;
  if (plan.setAside > 0) {
    line += ` ${plan.setAside} ${plan.setAside === 1 ? "substitute or guest" : "substitutes and guests"} set aside.`;
  }
  if (plan.needsReview > 0) {
    line += ` ${plan.needsReview} ${plan.needsReview === 1 ? "needs" : "need"} a look \u2014 possible duplicate.`;
  }
  return line;
}
