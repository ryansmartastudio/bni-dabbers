import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  crmFollowUpActions,
  crmNotes,
  crmVisitors,
  crmVisits,
} from "@/db/schema";

/**
 * Two records, one person.
 *
 * They arrive constantly and from both directions: somebody typed into a
 * phone at a workshop and the same person typed properly into BNI Connect,
 * or a visitor who gave a work email once and a personal one the next time.
 * The import deliberately creates these rather than guessing, because a
 * wrong merge is far worse than a duplicate -- so this is the other half of
 * that decision, where a person says yes.
 *
 * Finding them is loose. Merging them is not: it keeps the record somebody
 * is looking at, fills only its blanks, and never overwrites anything
 * already typed. The record folded in is kept and pointed at the survivor
 * rather than deleted, so a merge made in haste can be read back.
 */

export type DuplicateCandidate = {
  id: string;
  name: string;
  nameKey: string;
  emailKey: string | null;
  phoneKey: string | null;
  /** Shown, unlike the keys, which are normalised beyond recognising. */
  email: string | null;
  phone: string | null;
  company: string | null;
  lastVisitDate: string | null;
  createdAt: string;
};

export type DuplicateGroup = {
  /** What they have in common, for the screen to say so. */
  reason: "name" | "email" | "phone";
  members: DuplicateCandidate[];
};

/**
 * Records that look like the same person.
 *
 * Grouped on each key in turn rather than on all three at once: two records
 * sharing a phone number are the same person whether or not the names match,
 * and saying WHICH thing matched is most of what the screen needs to show.
 *
 * A pair found on two keys is reported once, on the strongest: an email is
 * better evidence than a name.
 */
export function findDuplicateGroups(
  visitors: readonly DuplicateCandidate[],
): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const seenPairs = new Set<string>();

  const pairKey = (a: string, b: string) => [a, b].sort().join("|");

  // Strongest evidence first, so a pair matched on both email and name is
  // reported as an email match.
  const keys: Array<[DuplicateGroup["reason"], (v: DuplicateCandidate) => string | null]> = [
    ["email", (v) => v.emailKey],
    ["phone", (v) => v.phoneKey],
    ["name", (v) => v.nameKey || null],
  ];

  for (const [reason, of] of keys) {
    const byValue = new Map<string, DuplicateCandidate[]>();
    for (const visitor of visitors) {
      const value = of(visitor);
      if (!value) continue;
      byValue.set(value, [...(byValue.get(value) ?? []), visitor]);
    }

    for (const members of byValue.values()) {
      if (members.length < 2) continue;

      // Every pair in this group already reported on a stronger key? Then
      // the group adds nothing.
      const fresh = members.some((a, i) =>
        members.slice(i + 1).some((b) => !seenPairs.has(pairKey(a.id, b.id))),
      );
      if (!fresh) continue;

      members.forEach((a, i) =>
        members.slice(i + 1).forEach((b) => seenPairs.add(pairKey(a.id, b.id))),
      );

      groups.push({
        reason,
        members: [...members].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      });
    }
  }

  return groups;
}

/** Every possible duplicate in one chapter. */
export async function duplicatesIn(chapterId: string): Promise<DuplicateGroup[]> {
  const rows = await db
    .select({
      id: crmVisitors.id,
      name: crmVisitors.name,
      nameKey: crmVisitors.nameKey,
      emailKey: crmVisitors.emailKey,
      phoneKey: crmVisitors.phoneKey,
      email: crmVisitors.email,
      phone: crmVisitors.phone,
      company: crmVisitors.company,
      lastVisitDate: crmVisitors.lastVisitDate,
      createdAt: crmVisitors.createdAt,
    })
    .from(crmVisitors)
    .where(
      and(
        eq(crmVisitors.chapterId, chapterId),
        isNull(crmVisitors.archivedAt),
        // A record already folded into another is not a duplicate of it.
        isNull(crmVisitors.mergedIntoVisitorId),
      ),
    );

  return findDuplicateGroups(
    rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
  );
}

export type MergeResult = { ok: true } | { ok: false; error: string };

/**
 * Fold one record into another.
 *
 * Keeps the record being looked at. Everything the other one has that this
 * one lacks is copied across; nothing already here is overwritten, because
 * the person doing this is looking at the record they chose to keep and did
 * not ask for its contents to change under them.
 *
 * There is no transaction -- the Neon HTTP driver has none -- so the order
 * is chosen so that a crash halfway leaves the two records still separate
 * and still readable, rather than one emptied and the other not yet filled.
 */
export async function mergeVisitors(input: {
  chapterId: string;
  keepId: string;
  mergeId: string;
  byMemberId: string | null;
}): Promise<MergeResult> {
  if (input.keepId === input.mergeId) {
    return { ok: false, error: "That is the same record." };
  }

  const both = await db
    .select()
    .from(crmVisitors)
    .where(
      and(
        eq(crmVisitors.chapterId, input.chapterId),
        sql`${crmVisitors.id} in (${input.keepId}, ${input.mergeId})`,
      ),
    );

  const keep = both.find((row) => row.id === input.keepId);
  const merge = both.find((row) => row.id === input.mergeId);
  if (!keep || !merge) {
    return { ok: false, error: "One of those records is no longer there." };
  }
  if (merge.mergedIntoVisitorId) {
    return { ok: false, error: "That record has already been merged." };
  }

  // 1. The history moves first. A visit on the wrong record is recoverable;
  //    a visit on no record is not.
  //    Dates the survivor already has would break the unique index, so they
  //    are dropped rather than duplicated.
  await db
    .update(crmVisits)
    .set({ visitorId: input.keepId })
    .where(
      and(
        eq(crmVisits.visitorId, input.mergeId),
        sql`${crmVisits.visitDate} not in (select visit_date from crm_visits where visitor_id = ${input.keepId})`,
      ),
    );
  await db.delete(crmVisits).where(eq(crmVisits.visitorId, input.mergeId));

  await db
    .update(crmFollowUpActions)
    .set({ visitorId: input.keepId })
    .where(eq(crmFollowUpActions.visitorId, input.mergeId));

  await db
    .update(crmNotes)
    .set({ visitorId: input.keepId })
    .where(eq(crmNotes.visitorId, input.mergeId));

  // 2. Blanks only. Everything already on the kept record stays as it is.
  const fill = <T>(mine: T, theirs: T): T =>
    mine === null || mine === undefined || mine === "" ? theirs : mine;

  const dates = await db
    .select({ visitDate: crmVisits.visitDate, visitType: crmVisits.visitType, invitedBy: crmVisits.invitedBy })
    .from(crmVisits)
    .where(eq(crmVisits.visitorId, input.keepId))
    .orderBy(sql`${crmVisits.visitDate} desc`);
  const latest = dates[0];

  await db
    .update(crmVisitors)
    .set({
      company: fill(keep.company, merge.company),
      email: fill(keep.email, merge.email),
      emailKey: fill(keep.emailKey, merge.emailKey),
      phone: fill(keep.phone, merge.phone),
      phoneKey: fill(keep.phoneKey, merge.phoneKey),
      category: fill(keep.category, merge.category),
      firstName: fill(keep.firstName, merge.firstName),
      lastName: fill(keep.lastName, merge.lastName),
      // The brief: take the other's rating, owner and stage if this one has
      // none. A record with a rating keeps it.
      rating: fill(keep.rating, merge.rating),
      ratedAt: fill(keep.ratedAt, merge.ratedAt),
      followUpStage: fill(keep.followUpStage, merge.followUpStage),
      followUpStageAt: fill(keep.followUpStageAt, merge.followUpStageAt),
      followUpOwnerMemberId: fill(keep.followUpOwnerMemberId, merge.followUpOwnerMemberId),
      ownerMemberId: fill(keep.ownerMemberId, merge.ownerMemberId),
      // First-reached timestamps take the EARLIER of the two, since both
      // describe the same person getting that far.
      linkSentAt: earlier(keep.linkSentAt, merge.linkSentAt),
      appliedAt: earlier(keep.appliedAt, merge.appliedAt),
      approvedAt: earlier(keep.approvedAt, merge.approvedAt),
      joinedAt: earlier(keep.joinedAt, merge.joinedAt),
      // Rebuilt from the combined history rather than copied from either.
      ...(latest
        ? {
            lastVisitDate: latest.visitDate,
            lastVisitType: latest.visitType,
            lastInvitedBy: latest.invitedBy,
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(crmVisitors.id, input.keepId));

  // 3. The folded record is kept, pointed at the survivor and hidden. Not
  //    deleted: a merge somebody regrets has to be readable afterwards.
  await db
    .update(crmVisitors)
    .set({
      mergedIntoVisitorId: input.keepId,
      archivedAt: new Date(),
      archivedByMemberId: input.byMemberId,
      updatedAt: new Date(),
    })
    .where(eq(crmVisitors.id, input.mergeId));

  await db.insert(crmNotes).values({
    chapterId: input.chapterId,
    visitorId: input.keepId,
    authorMemberId: input.byMemberId,
    kind: "merged",
    body: `Merged "${merge.name}" into this record. Their visits, notes and follow-ups came with them.`,
  });

  return { ok: true };
}

function earlier(mine: Date | null, theirs: Date | null): Date | null {
  if (!mine) return theirs;
  if (!theirs) return mine;
  return mine < theirs ? mine : theirs;
}
