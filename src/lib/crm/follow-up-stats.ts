import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { crmFollowUpActions, crmVisitors, crmVisits } from "@/db/schema";
import { getChapterSettingsFor } from "@/lib/settings";
import { lastThreeMonths, meetingsHeld, toIso } from "@/lib/crm/meeting-calendar";

/**
 * The three numbers on the front page, and the queue counts under them.
 *
 * All three are over the last three months and all three exclude
 * substitutes and guests, which matters more than it sounds: in Saltline's
 * first report fourteen of twenty-two rows were subs or guests, so counting
 * them would roughly triple the visitor figure and divide the conversion
 * rate by the same amount.
 *
 * Every one of them is computed from what is recorded rather than stored and
 * updated, because a stored statistic is only right until the next thing
 * changes and nobody ever notices the moment it stops being right.
 */

export type HeadlineStats = {
  from: string;
  to: string;
  /** Visits typed First Visit in the window. */
  firstTimeVisitors: number;
  /** Of those people, how many have since joined. */
  joined: number;
  applied: number;
  /** joined as a percentage of firstTimeVisitors, rounded. */
  conversionRate: number;
  /** First and repeat visits, divided by meetings actually held. */
  visitorsPerMeeting: number;
  meetingsHeld: number;
  /** Null when the chapter's meeting day cannot be read. */
  meetingDay: string | null;
};

export type WorkQueues = {
  toRate: number;
  subsAndGuests: number;
  ones: number;
  twos: number;
  threes: number;
  applicationsSent: number;
  overdue: number;
};

const REAL_VISITS = sql`${crmVisits.visitType} in ('first_visit', 'repeat_visitor')`;

/**
 * In the follow-up process at all: a real visitor, not taken out by hand.
 *
 * Shared with the list's tabs rather than written twice, because when these
 * two differed the screen showed a tab badge of 0 next to a queue count of 1
 * for the same pile.
 */
const IN_PROCESS = sql`${crmVisitors.voRemovedAt} is null
  and ${crmVisitors.lastVisitType} in ('first_visit','repeat_visitor')`;

export async function headlineStats(
  chapterId: string,
  today = new Date(),
): Promise<HeadlineStats> {
  const { from, to } = lastThreeMonths(today);
  const settings = await getChapterSettingsFor(chapterId);

  const [counts] = await db
    .select({
      firstTime: sql<number>`count(*) filter (where ${crmVisits.visitType} = 'first_visit')::int`,
      real: sql<number>`count(*) filter (where ${REAL_VISITS})::int`,
    })
    .from(crmVisits)
    .innerJoin(crmVisitors, eq(crmVisitors.id, crmVisits.visitorId))
    .where(
      and(
        eq(crmVisitors.chapterId, chapterId),
        isNull(crmVisitors.archivedAt),
        sql`${crmVisits.visitDate} between ${from} and ${to}`,
      ),
    );

  // The conversion question is about PEOPLE whose first visit falls in the
  // window, not about visits -- somebody who first came in August and joined
  // in October belongs to August's cohort, not to this one.
  const [cohort] = await db
    .select({
      people: sql<number>`count(*)::int`,
      joined: sql<number>`count(*) filter (where ${crmVisitors.joinedAt} is not null or ${crmVisitors.stage} = 'joined')::int`,
      applied: sql<number>`count(*) filter (where ${crmVisitors.appliedAt} is not null)::int`,
    })
    .from(crmVisitors)
    .where(
      and(
        eq(crmVisitors.chapterId, chapterId),
        isNull(crmVisitors.archivedAt),
        sql`(
          select min(${crmVisits.visitDate}) from ${crmVisits}
           where ${crmVisits.visitorId} = ${crmVisitors.id}
             and ${REAL_VISITS}
        ) between ${from} and ${to}`,
      ),
    );

  const held = meetingsHeld({
    meetingDay: settings.meetingDay ?? "",
    from,
    to,
    notHeld: (settings.meetingsNotHeld ?? []).map(String),
  });

  const people = cohort?.people ?? 0;
  const joined = cohort?.joined ?? 0;

  return {
    from,
    to,
    firstTimeVisitors: counts?.firstTime ?? 0,
    joined,
    applied: cohort?.applied ?? 0,
    // Of the people who first visited in this window, not of every visit.
    conversionRate: people === 0 ? 0 : Math.round((joined / people) * 100),
    // Never divided by zero: a chapter whose meeting day is unreadable sees
    // the visit count and an obviously missing denominator, not Infinity.
    visitorsPerMeeting:
      held === 0 ? 0 : Number(((counts?.real ?? 0) / held).toFixed(1)),
    meetingsHeld: held,
    meetingDay: settings.meetingDay || null,
  };
}

/**
 * The counts under the headline: what there is to do.
 *
 * "To rate" is the one that drives the morning. It is everybody who has
 * visited as a real visitor, has not been taken out of the process, and has
 * no rating yet -- which is exactly what the import leaves behind, including
 * somebody who visited again and had their rating cleared.
 */
export async function workQueues(
  chapterId: string,
  today = new Date(),
): Promise<WorkQueues> {
  const iso = toIso(today);

  const [row] = await db
    .select({
      toRate: sql<number>`count(*) filter (where ${crmVisitors.rating} is null and ${IN_PROCESS})::int`,
      subsAndGuests: sql<number>`count(*) filter (
        where ${crmVisitors.lastVisitType} in ('substitute','guest')
          and ${crmVisitors.voRemovedAt} is null
      )::int`,
      // The same "real visitor" rule the tabs use, which these did not have
      // and which made them disagree: a substitute carrying an old rating
      // counted here and not there, so the badge on the tab said 0 while the
      // queue count beside it said 1.
      ones: sql<number>`count(*) filter (where ${crmVisitors.rating} = 1 and ${IN_PROCESS})::int`,
      twos: sql<number>`count(*) filter (where ${crmVisitors.rating} = 2 and ${IN_PROCESS})::int`,
      threes: sql<number>`count(*) filter (where ${crmVisitors.rating} = 3 and ${IN_PROCESS})::int`,
      applicationsSent: sql<number>`count(*) filter (where ${crmVisitors.linkSentAt} is not null)::int`,
    })
    .from(crmVisitors)
    .where(
      and(eq(crmVisitors.chapterId, chapterId), isNull(crmVisitors.archivedAt)),
    );

  const [late] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(crmFollowUpActions)
    .innerJoin(crmVisitors, eq(crmVisitors.id, crmFollowUpActions.visitorId))
    .where(
      and(
        eq(crmVisitors.chapterId, chapterId),
        isNull(crmVisitors.archivedAt),
        isNull(crmFollowUpActions.doneAt),
        sql`${crmFollowUpActions.dueOn} < ${iso}`,
      ),
    );

  return {
    toRate: row?.toRate ?? 0,
    subsAndGuests: row?.subsAndGuests ?? 0,
    ones: row?.ones ?? 0,
    twos: row?.twos ?? 0,
    threes: row?.threes ?? 0,
    applicationsSent: row?.applicationsSent ?? 0,
    overdue: late?.n ?? 0,
  };
}

/**
 * The sentence under the conversion figure.
 *
 * Harry asked for "x joined, y applied, of z". Spelled out rather than left
 * as a percentage because a percentage of a small number is a way of not
 * saying how small it is: "33%" and "1 joined, of 3" are the same fact and
 * only one of them is honest about the sample.
 */
export function conversionLine(stats: HeadlineStats): string {
  if (stats.firstTimeVisitors === 0) {
    return "No first-time visitors in the last three months.";
  }
  return `${stats.joined} joined, ${stats.applied} applied, of ${stats.firstTimeVisitors}.`;
}
