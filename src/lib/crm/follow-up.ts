import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  crmFollowUpActions,
  crmNotes,
  crmVisitors,
  members,
  type CrmFollowUpAction,
} from "@/db/schema";

/**
 * Rating a visitor, and what follows from it.
 *
 * The VO Coordinator gives each visitor a 1, a 2 or a 3 out of Visitor
 * Orientation, and the rest of the process hangs off that one number: a 1
 * gets the application link within 24 hours, a 2 gets a call, a 3 gets
 * keeping in touch with.
 *
 * Every write here lands in the activity log beside it. That is not
 * bookkeeping for its own sake -- several people work the same records on
 * the same morning, and "who moved this and when" is the question somebody
 * asks on the Wednesday after.
 *
 * Nothing in this file decides who is ALLOWED to do any of it. That lives in
 * follow-up-roles.ts and is checked by the actions that call in here, so the
 * rule exists in one place and is not re-stated, slightly differently, at
 * every write.
 */

export type FollowUpResult = { ok: true } | { ok: false; error: string };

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

/**
 * One visitor's rating, written with the log entry that explains it.
 *
 * Re-rating is allowed and is not an edge case: somebody rated 2 who then
 * visits again comes back round to be re-rated, which is the whole reason
 * the import clears it.
 */
export async function rateVisitor(input: {
  chapterId: string;
  visitorId: string;
  rating: 1 | 2 | 3;
  notes?: string;
  byMemberId: string | null;
}): Promise<FollowUpResult> {
  if (!isRating(input.rating)) {
    return { ok: false, error: "A visitor is rated 1, 2 or 3." };
  }

  // Scoped by chapter as well as by id, so an id from somewhere else is
  // simply not found rather than quietly updated.
  const updated = await db
    .update(crmVisitors)
    .set({
      rating: input.rating,
      ratedAt: new Date(),
      ratedByMemberId: input.byMemberId,
      // Rating somebody puts them on the board, and rating them 3 takes
      // them off it -- including somebody who was already on it and has now
      // been rated down. The board is 1s and 2s; a 3 is not being converted,
      // they are being kept in touch with, and a card left behind for them
      // is how a board stops being believed.
      ...(input.rating === 3
        ? { followUpStage: null, followUpStageAt: null }
        : { followUpStage: "follow_up" as const, followUpStageAt: new Date() }),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(crmVisitors.id, input.visitorId),
        eq(crmVisitors.chapterId, input.chapterId),
        isNull(crmVisitors.archivedAt),
      ),
    )
    .returning({ id: crmVisitors.id });

  if (updated.length === 0) {
    return { ok: false, error: "That visitor is no longer there." };
  }

  await log(input.chapterId, input.visitorId, input.byMemberId, "rated",
    `Rated ${input.rating} — ${RATING_LABELS[input.rating]}.` +
      (input.notes?.trim() ? ` ${input.notes.trim()}` : ""));

  return { ok: true };
}

/**
 * A job, an owner and a date.
 *
 * The same shape serves the call after a 2, the chosen action after a 3 and
 * the formal follow-up when somebody is taken out of the process, because
 * they are the same thing wearing three names.
 */
export async function addFollowUpAction(input: {
  chapterId: string;
  visitorId: string;
  action: string;
  kind?: CrmFollowUpAction["kind"];
  ownerMemberId: string | null;
  dueOn: string;
  dueTime?: string | null;
  byMemberId: string | null;
}): Promise<FollowUpResult> {
  const action = input.action.trim();
  if (action === "") return { ok: false, error: "Say what needs doing." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueOn)) {
    return { ok: false, error: "That due date isn't a date." };
  }

  // The visitor has to belong to this chapter. The action table has no
  // chapter of its own -- it hangs off the visitor -- so this is where that
  // is enforced.
  const [visitor] = await db
    .select({ id: crmVisitors.id })
    .from(crmVisitors)
    .where(
      and(eq(crmVisitors.id, input.visitorId), eq(crmVisitors.chapterId, input.chapterId)),
    )
    .limit(1);
  if (!visitor) return { ok: false, error: "That visitor is no longer there." };

  if (input.ownerMemberId) {
    const [owner] = await db
      .select({ id: members.id })
      .from(members)
      .where(
        and(eq(members.id, input.ownerMemberId), eq(members.chapterId, input.chapterId)),
      )
      .limit(1);
    // Any member may own an action -- the brief is explicit -- but only a
    // member of THIS chapter.
    if (!owner) return { ok: false, error: "That isn't somebody in this chapter." };
  }

  await db.insert(crmFollowUpActions).values({
    visitorId: input.visitorId,
    kind: input.kind ?? null,
    action,
    ownerMemberId: input.ownerMemberId,
    dueOn: input.dueOn,
    dueTime: input.dueTime?.trim() || null,
    createdByMemberId: input.byMemberId,
  });

  await log(input.chapterId, input.visitorId, input.byMemberId, "action_added",
    `${action} — due ${input.dueOn}${input.dueTime ? ` at ${input.dueTime}` : ""}.`);

  return { ok: true };
}

/** Done. Recorded with who, because "it says done" is the next question. */
export async function completeFollowUpAction(input: {
  chapterId: string;
  actionId: string;
  byMemberId: string | null;
}): Promise<FollowUpResult> {
  const [action] = await db
    .select({
      id: crmFollowUpActions.id,
      visitorId: crmFollowUpActions.visitorId,
      action: crmFollowUpActions.action,
      doneAt: crmFollowUpActions.doneAt,
    })
    .from(crmFollowUpActions)
    .innerJoin(crmVisitors, eq(crmVisitors.id, crmFollowUpActions.visitorId))
    .where(
      and(
        eq(crmFollowUpActions.id, input.actionId),
        eq(crmVisitors.chapterId, input.chapterId),
      ),
    )
    .limit(1);

  if (!action) return { ok: false, error: "That action is no longer there." };
  // Pressing it twice is not an error, and saying so would be noise.
  if (action.doneAt) return { ok: true };

  await db
    .update(crmFollowUpActions)
    .set({ doneAt: new Date(), doneByMemberId: input.byMemberId })
    .where(eq(crmFollowUpActions.id, input.actionId));

  await log(input.chapterId, action.visitorId, input.byMemberId, "action_done",
    `Done: ${action.action}`);

  return { ok: true };
}

/**
 * Out of the VO process: a substitute, a guest, an existing member, a
 * duplicate, or somebody who is not a fit.
 *
 * Never automatic, which is why it is a function somebody calls rather than
 * a consequence of a visitor type. A sub arriving on the report is set aside
 * by what they are; this is for a person deciding.
 */
export async function removeFromVo(input: {
  chapterId: string;
  visitorId: string;
  reason: NonNullable<typeof crmVisitors.$inferSelect.voRemovedReason>;
  byMemberId: string | null;
}): Promise<FollowUpResult> {
  const updated = await db
    .update(crmVisitors)
    .set({
      voRemovedAt: new Date(),
      voRemovedReason: input.reason,
      voRemovedByMemberId: input.byMemberId,
      // They come off the board as well. Leaving a card there for somebody
      // who has been taken out of the process is how a board stops being
      // believed.
      followUpStage: null,
      followUpStageAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(eq(crmVisitors.id, input.visitorId), eq(crmVisitors.chapterId, input.chapterId)),
    )
    .returning({ id: crmVisitors.id });

  if (updated.length === 0) return { ok: false, error: "That visitor is no longer there." };

  await log(input.chapterId, input.visitorId, input.byMemberId, "vo_removed",
    `Taken out of the VO process: ${input.reason.replace(/_/g, " ")}.`);
  return { ok: true };
}

/** And back in again, because people press things by mistake. */
export async function restoreToVo(input: {
  chapterId: string;
  visitorId: string;
  byMemberId: string | null;
}): Promise<FollowUpResult> {
  const updated = await db
    .update(crmVisitors)
    .set({
      voRemovedAt: null,
      voRemovedReason: null,
      voRemovedByMemberId: null,
      updatedAt: new Date(),
    })
    .where(
      and(eq(crmVisitors.id, input.visitorId), eq(crmVisitors.chapterId, input.chapterId)),
    )
    .returning({ id: crmVisitors.id });

  if (updated.length === 0) return { ok: false, error: "That visitor is no longer there." };

  await log(input.chapterId, input.visitorId, input.byMemberId, "vo_restored",
    "Put back into the VO process.");
  return { ok: true };
}

export type OpenAction = {
  id: string;
  visitorId: string;
  visitorName: string;
  action: string;
  dueOn: string;
  dueTime: string | null;
  overdue: boolean;
};

/**
 * What one member still has to do.
 *
 * Overdue is worked out here rather than stored, because it is a question
 * about today: a flag written last week would say "due" on a morning when
 * it is already late.
 */
export async function openActionsFor(
  chapterId: string,
  memberId: string,
  today = new Date(),
): Promise<OpenAction[]> {
  const iso = today.toISOString().slice(0, 10);

  const rows = await db
    .select({
      id: crmFollowUpActions.id,
      visitorId: crmFollowUpActions.visitorId,
      visitorName: crmVisitors.name,
      action: crmFollowUpActions.action,
      dueOn: crmFollowUpActions.dueOn,
      dueTime: crmFollowUpActions.dueTime,
    })
    .from(crmFollowUpActions)
    .innerJoin(crmVisitors, eq(crmVisitors.id, crmFollowUpActions.visitorId))
    .where(
      and(
        eq(crmVisitors.chapterId, chapterId),
        eq(crmFollowUpActions.ownerMemberId, memberId),
        isNull(crmFollowUpActions.doneAt),
        isNull(crmVisitors.archivedAt),
      ),
    )
    .orderBy(crmFollowUpActions.dueOn);

  return rows.map((row) => ({ ...row, overdue: row.dueOn < iso }));
}

/** How many open actions in this chapter are already late. */
export async function overdueCount(
  chapterId: string,
  today = new Date(),
): Promise<number> {
  const iso = today.toISOString().slice(0, 10);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(crmFollowUpActions)
    .innerJoin(crmVisitors, eq(crmVisitors.id, crmFollowUpActions.visitorId))
    .where(
      and(
        eq(crmVisitors.chapterId, chapterId),
        isNull(crmFollowUpActions.doneAt),
        isNull(crmVisitors.archivedAt),
        lt(crmFollowUpActions.dueOn, iso),
      ),
    );
  return row?.n ?? 0;
}

/** Does this member own an open action on this record? Decides what they may do. */
export async function ownsOpenAction(
  visitorId: string,
  memberId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: crmFollowUpActions.id })
    .from(crmFollowUpActions)
    .where(
      and(
        eq(crmFollowUpActions.visitorId, visitorId),
        eq(crmFollowUpActions.ownerMemberId, memberId),
        isNull(crmFollowUpActions.doneAt),
      ),
    )
    .limit(1);
  return Boolean(row);
}

async function log(
  chapterId: string,
  visitorId: string,
  authorMemberId: string | null,
  kind: typeof crmNotes.$inferInsert.kind,
  body: string,
): Promise<void> {
  try {
    await db.insert(crmNotes).values({ chapterId, visitorId, authorMemberId, kind, body });
  } catch {
    // The log is the least important thing in any of these writes. Losing a
    // line of it must never undo the change it was describing.
  }
}
