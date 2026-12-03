import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { crmNotes, crmVisitors } from "@/db/schema";
import { toIso } from "@/lib/crm/meeting-calendar";

/**
 * The board: everybody rated 1 or 2, moving towards joining.
 *
 * Four columns, and the only thing on a card that is not a fact about the
 * person is the red edge, which means nobody has touched them for longer
 * than this stage allows. That is the whole purpose of the thing -- a
 * chapter does not lose visitors by deciding against them, it loses them by
 * not ringing for a fortnight.
 *
 * Joining is not a column. It takes the card off the board, and the
 * pipeline's own 'joined' stage already means that.
 */

export const BOARD_STAGES = ["follow_up", "link_sent", "applied", "approved"] as const;
export type BoardStage = (typeof BOARD_STAGES)[number];

export const STAGE_LABELS: Record<BoardStage, string> = {
  follow_up: "Follow-up",
  link_sent: "Link sent",
  applied: "Applied",
  approved: "Approved",
};

/**
 * How long a card may sit before it goes red. Harry's numbers.
 *
 * The first column depends on the rating, because a 1 said they were ready
 * to apply and a 2 asked a question -- one of those goes cold in a day.
 */
const CHASE_AFTER_DAYS: Record<BoardStage, number> = {
  follow_up: 2,
  link_sent: 3,
  applied: 2,
  approved: 7,
};

export function chaseAfterDays(stage: BoardStage, rating: number | null): number {
  if (stage === "follow_up") return rating === 1 ? 1 : 2;
  return CHASE_AFTER_DAYS[stage];
}

export function isBoardStage(value: string | null): value is BoardStage {
  return value !== null && (BOARD_STAGES as readonly string[]).includes(value);
}

/** Whole days since the card arrived in this column. */
export function daysInStage(since: Date | null, now = new Date()): number {
  if (!since) return 0;
  const ms = now.getTime() - since.getTime();
  return ms < 0 ? 0 : Math.floor(ms / 86_400_000);
}

/** The red edge: nobody has moved this for longer than the stage allows. */
export function needsChasing(input: {
  stage: BoardStage;
  rating: number | null;
  since: Date | null;
  now?: Date;
}): boolean {
  return (
    daysInStage(input.since, input.now ?? new Date()) >
    chaseAfterDays(input.stage, input.rating)
  );
}

export function nextStage(stage: BoardStage): BoardStage | null {
  const index = BOARD_STAGES.indexOf(stage);
  return BOARD_STAGES[index + 1] ?? null;
}

export function previousStage(stage: BoardStage): BoardStage | null {
  const index = BOARD_STAGES.indexOf(stage);
  return index > 0 ? (BOARD_STAGES[index - 1] ?? null) : null;
}

export type BoardResult = { ok: true } | { ok: false; error: string };

/**
 * The timestamp a stage sets the first time it is ever reached.
 *
 * Never cleared and never rewritten, because the conversion line counts how
 * many EVER got this far: somebody who applied and then went quiet still
 * reached "applied", and moving their card back must not erase that.
 */
const FIRST_REACHED = {
  link_sent: "linkSentAt",
  applied: "appliedAt",
  approved: "approvedAt",
} as const;

/**
 * Move one card.
 *
 * Both directions, because the brief wants back and forward buttons on every
 * card for phones -- dragging works at a desk and not on a bus.
 */
export async function moveToStage(input: {
  chapterId: string;
  visitorId: string;
  stage: BoardStage;
  byMemberId: string | null;
  now?: Date;
}): Promise<BoardResult> {
  const now = input.now ?? new Date();

  const [visitor] = await db
    .select({
      id: crmVisitors.id,
      stage: crmVisitors.followUpStage,
      linkSentAt: crmVisitors.linkSentAt,
      appliedAt: crmVisitors.appliedAt,
      approvedAt: crmVisitors.approvedAt,
    })
    .from(crmVisitors)
    .where(
      and(
        eq(crmVisitors.id, input.visitorId),
        eq(crmVisitors.chapterId, input.chapterId),
        isNull(crmVisitors.archivedAt),
      ),
    )
    .limit(1);

  if (!visitor) return { ok: false, error: "That visitor is no longer there." };
  if (visitor.stage === input.stage) return { ok: true };

  const firstReached = FIRST_REACHED[input.stage as keyof typeof FIRST_REACHED];
  const already = firstReached ? visitor[firstReached] : null;

  await db
    .update(crmVisitors)
    .set({
      followUpStage: input.stage,
      followUpStageAt: now,
      // Stamped only if it has never been stamped. Moving a card backwards
      // and forwards again must not make somebody look freshly applied.
      ...(firstReached && !already ? { [firstReached]: now } : {}),
      updatedAt: now,
    })
    .where(eq(crmVisitors.id, input.visitorId));

  await log(input.chapterId, input.visitorId, input.byMemberId,
    "follow_up_stage_change",
    `Moved to ${STAGE_LABELS[input.stage]}${visitor.stage ? ` from ${STAGE_LABELS[visitor.stage as BoardStage] ?? visitor.stage}` : ""}.`);

  return { ok: true };
}

/**
 * They joined.
 *
 * Off the board, and the pipeline says so too. This is the number the whole
 * thing exists to produce, so it is recorded in both places the chapter
 * might read it from.
 */
export async function markJoined(input: {
  chapterId: string;
  visitorId: string;
  byMemberId: string | null;
  now?: Date;
}): Promise<BoardResult> {
  const now = input.now ?? new Date();
  const updated = await db
    .update(crmVisitors)
    .set({
      stage: "joined",
      joinedAt: sql`coalesce(${crmVisitors.joinedAt}, ${now})`,
      followUpStage: null,
      followUpStageAt: null,
      closedAt: now,
      updatedAt: now,
    })
    .where(
      and(eq(crmVisitors.id, input.visitorId), eq(crmVisitors.chapterId, input.chapterId)),
    )
    .returning({ id: crmVisitors.id });

  if (updated.length === 0) return { ok: false, error: "That visitor is no longer there." };
  await log(input.chapterId, input.visitorId, input.byMemberId, "follow_up_stage_change",
    "Joined the chapter.");
  return { ok: true };
}

export const NOT_PROCEEDING_LABELS: Record<string, string> = {
  timing: "Timing",
  cost: "Cost",
  meeting_time: "Meeting time",
  category_clash: "Category clash",
  went_quiet: "Went quiet",
  joined_another: "Joined another chapter",
  other: "Other",
};

/**
 * Not proceeding, for now or for good.
 *
 * Two endings on purpose. "Keep" drops them to a 3 and into the
 * keep-in-touch list, which is where most of these belong: timing and cost
 * are both answers that change. "Close" is for the ones that will not.
 */
export async function markNotProceeding(input: {
  chapterId: string;
  visitorId: string;
  reason: NonNullable<typeof crmVisitors.$inferSelect.notProceedingReason>;
  keep: boolean;
  byMemberId: string | null;
  now?: Date;
}): Promise<BoardResult> {
  const now = input.now ?? new Date();

  const updated = await db
    .update(crmVisitors)
    .set({
      notProceedingReason: input.reason,
      notProceedingAt: now,
      // Either way they come off the board: they are not being converted.
      followUpStage: null,
      followUpStageAt: null,
      ...(input.keep
        ? { rating: 3 as const }
        : { stage: "not_now" as const, closedAt: now }),
      updatedAt: now,
    })
    .where(
      and(eq(crmVisitors.id, input.visitorId), eq(crmVisitors.chapterId, input.chapterId)),
    )
    .returning({ id: crmVisitors.id });

  if (updated.length === 0) return { ok: false, error: "That visitor is no longer there." };

  await log(input.chapterId, input.visitorId, input.byMemberId, "follow_up_stage_change",
    `Not proceeding — ${NOT_PROCEEDING_LABELS[input.reason] ?? input.reason}. ` +
      (input.keep ? "Kept in touch with as a 3." : "Closed."));
  return { ok: true };
}

/** Closed records can be reopened; nothing here is final. */
export async function reopen(input: {
  chapterId: string;
  visitorId: string;
  byMemberId: string | null;
}): Promise<BoardResult> {
  const updated = await db
    .update(crmVisitors)
    .set({
      notProceedingReason: null,
      notProceedingAt: null,
      closedAt: null,
      stage: "visited",
      updatedAt: new Date(),
    })
    .where(
      and(eq(crmVisitors.id, input.visitorId), eq(crmVisitors.chapterId, input.chapterId)),
    )
    .returning({ id: crmVisitors.id });

  if (updated.length === 0) return { ok: false, error: "That visitor is no longer there." };
  await log(input.chapterId, input.visitorId, input.byMemberId, "follow_up_stage_change",
    "Reopened.");
  return { ok: true };
}

export type ConversionCounts = {
  interested: number;
  linkSent: number;
  applied: number;
  approved: number;
  joined: number;
};

/**
 * How many have EVER reached each step.
 *
 * Every one of these reads a first-reached timestamp rather than the current
 * stage, which is the only way the line makes sense: somebody who applied
 * and then went quiet still reached "applied", and a count of who is sitting
 * in each column today would quietly shrink every time somebody moved on.
 */
export async function conversionCounts(
  chapterId: string,
  since?: string,
): Promise<ConversionCounts> {
  const window = since
    ? sql`and (${crmVisitors.lastVisitDate} is null or ${crmVisitors.lastVisitDate} >= ${since})`
    : sql``;

  const [row] = await db
    .select({
      interested: sql<number>`count(*) filter (where ${crmVisitors.rating} in (1,2))::int`,
      linkSent: sql<number>`count(*) filter (where ${crmVisitors.linkSentAt} is not null)::int`,
      applied: sql<number>`count(*) filter (where ${crmVisitors.appliedAt} is not null)::int`,
      approved: sql<number>`count(*) filter (where ${crmVisitors.approvedAt} is not null)::int`,
      joined: sql<number>`count(*) filter (where ${crmVisitors.joinedAt} is not null or ${crmVisitors.stage} = 'joined')::int`,
    })
    .from(crmVisitors)
    .where(
      sql`${crmVisitors.chapterId} = ${chapterId} and ${crmVisitors.archivedAt} is null ${window}`,
    );

  return (
    row ?? { interested: 0, linkSent: 0, applied: 0, approved: 0, joined: 0 }
  );
}

export type BoardCard = {
  id: string;
  name: string;
  profession: string | null;
  invitedBy: string | null;
  rating: number | null;
  stage: BoardStage;
  ownerMemberId: string | null;
  daysHere: number;
  chase: boolean;
};

/** Everybody currently on the board, oldest in their column first. */
export async function boardCards(
  chapterId: string,
  now = new Date(),
): Promise<BoardCard[]> {
  const rows = await db
    .select({
      id: crmVisitors.id,
      name: crmVisitors.name,
      profession: crmVisitors.category,
      invitedBy: crmVisitors.lastInvitedBy,
      rating: crmVisitors.rating,
      stage: crmVisitors.followUpStage,
      ownerMemberId: crmVisitors.followUpOwnerMemberId,
      since: crmVisitors.followUpStageAt,
    })
    .from(crmVisitors)
    .where(
      and(
        eq(crmVisitors.chapterId, chapterId),
        isNull(crmVisitors.archivedAt),
        isNull(crmVisitors.voRemovedAt),
        sql`${crmVisitors.followUpStage} is not null`,
      ),
    )
    .orderBy(crmVisitors.followUpStageAt);

  return rows.flatMap((row) => {
    if (!isBoardStage(row.stage)) return [];
    return [{
      id: row.id,
      name: row.name,
      profession: row.profession,
      invitedBy: row.invitedBy,
      rating: row.rating,
      stage: row.stage,
      ownerMemberId: row.ownerMemberId,
      daysHere: daysInStage(row.since, now),
      chase: needsChasing({ stage: row.stage, rating: row.rating, since: row.since, now }),
    }];
  });
}

/** Today, for the board's own sense of "how long has this been sitting here". */
export function todayIso(now = new Date()): string {
  return toIso(now);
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
    // Losing a log line must never undo the change it described.
  }
}
