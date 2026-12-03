import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  crmFollowUpActions,
  crmNotes,
  crmVisitors,
  crmVisits,
  members,
} from "@/db/schema";
import { duplicatesIn } from "@/lib/crm/duplicates";
import { toIso } from "@/lib/crm/meeting-calendar";

/**
 * The list of visitors, and the tabs it is cut into.
 *
 * The tabs are not a filing system, they are a work queue -- each one is a
 * pile somebody has to get through, which is why "to rate" comes first and
 * why the counts sit on the tabs rather than somewhere else on the page.
 * On a Wednesday morning the question is "who have I not dealt with", and
 * the screen should answer it before anybody reads a word.
 */

export const FOLLOW_UP_FILTERS = [
  "to_rate",
  "ones",
  "twos",
  "threes",
  "overdue",
  "sent",
  "subs",
  "duplicates",
  "all",
] as const;

export type FollowUpFilter = (typeof FOLLOW_UP_FILTERS)[number];

export const FILTER_LABELS: Record<FollowUpFilter, string> = {
  to_rate: "To rate",
  ones: "1s",
  twos: "2s",
  threes: "3s",
  overdue: "Overdue",
  sent: "Link sent",
  subs: "Subs & guests",
  duplicates: "Duplicates",
  all: "Everyone",
};

export function readFilter(value: string | string[] | undefined): FollowUpFilter {
  return FOLLOW_UP_FILTERS.includes(value as FollowUpFilter)
    ? (value as FollowUpFilter)
    : "to_rate";
}

export type FollowUpRow = {
  id: string;
  name: string;
  firstName: string | null;
  company: string | null;
  profession: string | null;
  email: string | null;
  phone: string | null;
  /** Shown beside the name for reference. Never the follow-up owner. */
  invitedBy: string | null;
  rating: number | null;
  followUpStage: string | null;
  lastVisitDate: string | null;
  lastVisitType: string | null;
  ownerName: string | null;
  removed: boolean;
  openActions: number;
  overdue: boolean;
  possibleDuplicate: boolean;
};

/**
 * Everybody in the chapter's follow-up process, cut by one tab.
 *
 * Substitutes and guests are set aside by their visit TYPE rather than by a
 * removal flag, so that "removed from the VO process" keeps meaning a person
 * decided -- which section 4 of the brief insists on and which the import
 * was careful not to do automatically.
 */
export async function listFollowUpVisitors(input: {
  chapterId: string;
  filter: FollowUpFilter;
  today?: Date;
}): Promise<FollowUpRow[]> {
  const iso = toIso(input.today ?? new Date());

  const real = sql`${crmVisitors.lastVisitType} in ('first_visit','repeat_visitor')`;
  const inProcess = sql`${crmVisitors.voRemovedAt} is null and ${real}`;

  const where = {
    to_rate: sql`${inProcess} and ${crmVisitors.rating} is null`,
    ones: sql`${inProcess} and ${crmVisitors.rating} = 1`,
    twos: sql`${inProcess} and ${crmVisitors.rating} = 2`,
    threes: sql`${inProcess} and ${crmVisitors.rating} = 3`,
    sent: sql`${crmVisitors.linkSentAt} is not null`,
    subs: sql`${crmVisitors.lastVisitType} in ('substitute','guest') or ${crmVisitors.voRemovedAt} is not null`,
    overdue: sql`exists (
      select 1 from ${crmFollowUpActions} a
       where a.visitor_id = ${crmVisitors.id}
         and a.done_at is null
         and a.due_on < ${iso}
    )`,
    // Everybody who has actually visited. Somebody still sitting on the
    // invite list from a workshop is not part of this process yet.
    all: sql`${crmVisitors.lastVisitDate} is not null`,
    duplicates: sql`${crmVisitors.lastVisitDate} is not null`,
  }[input.filter];

  const rows = await db
    .select({
      id: crmVisitors.id,
      name: crmVisitors.name,
      firstName: crmVisitors.firstName,
      company: crmVisitors.company,
      profession: crmVisitors.category,
      email: crmVisitors.email,
      phone: crmVisitors.phone,
      invitedBy: crmVisitors.lastInvitedBy,
      rating: crmVisitors.rating,
      followUpStage: crmVisitors.followUpStage,
      lastVisitDate: crmVisitors.lastVisitDate,
      lastVisitType: crmVisitors.lastVisitType,
      removed: sql<boolean>`${crmVisitors.voRemovedAt} is not null`,
      ownerFirst: members.firstName,
      ownerLast: members.lastName,
      openActions: sql<number>`(
        select count(*)::int from ${crmFollowUpActions} a
         where a.visitor_id = ${crmVisitors.id} and a.done_at is null
      )`,
      overdue: sql<boolean>`exists (
        select 1 from ${crmFollowUpActions} a
         where a.visitor_id = ${crmVisitors.id}
           and a.done_at is null and a.due_on < ${iso}
      )`,
    })
    .from(crmVisitors)
    .leftJoin(members, eq(members.id, crmVisitors.followUpOwnerMemberId))
    .where(
      and(
        eq(crmVisitors.chapterId, input.chapterId),
        isNull(crmVisitors.archivedAt),
        where,
      ),
    )
    // Newest visit first: the people somebody met this morning are the
    // people somebody is about to ring.
    .orderBy(desc(crmVisitors.lastVisitDate), crmVisitors.name);

  // One pass over the chapter rather than a check per row, so the red tag
  // costs the same whether the list is eight people or eight hundred.
  const flagged = new Set(
    (await duplicatesIn(input.chapterId)).flatMap((group) =>
      group.members.map((member) => member.id),
    ),
  );

  const mapped = rows.map((row) => ({
    id: row.id,
    name: row.name,
    firstName: row.firstName,
    company: row.company,
    profession: row.profession,
    email: row.email,
    phone: row.phone,
    invitedBy: row.invitedBy,
    rating: row.rating,
    followUpStage: row.followUpStage,
    lastVisitDate: row.lastVisitDate,
    lastVisitType: row.lastVisitType,
    ownerName: row.ownerFirst
      ? `${row.ownerFirst} ${row.ownerLast ?? ""}`.trim()
      : null,
    removed: row.removed,
    openActions: row.openActions,
    overdue: row.overdue,
    possibleDuplicate: flagged.has(row.id),
  }));

  return input.filter === "duplicates"
    ? mapped.filter((row) => row.possibleDuplicate)
    : mapped;
}

export type FilterCounts = Record<FollowUpFilter, number>;

/**
 * What is in each pile, for the numbers on the tabs.
 *
 * One query rather than nine. The counts are the point of the tabs -- a tab
 * that does not say how many are behind it is a tab somebody has to click to
 * find out there was nothing there.
 */
export async function filterCounts(
  chapterId: string,
  today = new Date(),
): Promise<FilterCounts> {
  const iso = toIso(today);
  const real = sql`${crmVisitors.lastVisitType} in ('first_visit','repeat_visitor')`;
  const inProcess = sql`${crmVisitors.voRemovedAt} is null and ${real}`;
  const overdue = sql`exists (
    select 1 from ${crmFollowUpActions} a
     where a.visitor_id = ${crmVisitors.id}
       and a.done_at is null and a.due_on < ${iso}
  )`;

  const [row] = await db
    .select({
      to_rate: sql<number>`count(*) filter (where ${inProcess} and ${crmVisitors.rating} is null)::int`,
      ones: sql<number>`count(*) filter (where ${inProcess} and ${crmVisitors.rating} = 1)::int`,
      twos: sql<number>`count(*) filter (where ${inProcess} and ${crmVisitors.rating} = 2)::int`,
      threes: sql<number>`count(*) filter (where ${inProcess} and ${crmVisitors.rating} = 3)::int`,
      sent: sql<number>`count(*) filter (where ${crmVisitors.linkSentAt} is not null)::int`,
      subs: sql<number>`count(*) filter (where ${crmVisitors.lastVisitType} in ('substitute','guest') or ${crmVisitors.voRemovedAt} is not null)::int`,
      overdue: sql<number>`count(*) filter (where ${overdue})::int`,
      all: sql<number>`count(*) filter (where ${crmVisitors.lastVisitDate} is not null)::int`,
    })
    .from(crmVisitors)
    .where(
      and(eq(crmVisitors.chapterId, chapterId), isNull(crmVisitors.archivedAt)),
    );

  const duplicates = (await duplicatesIn(chapterId)).length;

  return {
    to_rate: row?.to_rate ?? 0,
    ones: row?.ones ?? 0,
    twos: row?.twos ?? 0,
    threes: row?.threes ?? 0,
    sent: row?.sent ?? 0,
    subs: row?.subs ?? 0,
    overdue: row?.overdue ?? 0,
    duplicates,
    all: row?.all ?? 0,
  };
}

export type VisitRecord = {
  visitDate: string;
  visitType: string;
  invitedBy: string | null;
};

export type ActivityRecord = {
  kind: string;
  body: string;
  at: string;
  author: string | null;
};

export type OpenActionRecord = {
  id: string;
  action: string;
  dueOn: string;
  dueTime: string | null;
  ownerName: string | null;
  doneAt: string | null;
  overdue: boolean;
};

export type FollowUpVisitor = FollowUpRow & {
  visits: VisitRecord[];
  actions: OpenActionRecord[];
  activity: ActivityRecord[];
  notProceedingReason: string | null;
  voRemovedReason: string | null;
};

/**
 * One visitor, with everything said about them.
 *
 * Fetched whole rather than in pieces because it opens in a sheet over the
 * list: there is one render, and a record that filled in section by section
 * would flicker through three layouts on a phone.
 *
 * Scoped by chapter as well as by id, so an id from somewhere else is simply
 * not found.
 */
export async function getFollowUpVisitor(input: {
  chapterId: string;
  visitorId: string;
  today?: Date;
}): Promise<FollowUpVisitor | null> {
  const rows = await listFollowUpVisitors({
    chapterId: input.chapterId,
    filter: "all",
    today: input.today,
  });
  const row = rows.find((candidate) => candidate.id === input.visitorId);

  // Not in the "all" list means they have never visited -- still on the
  // invite pipeline, or another chapter's entirely. Either way, not here.
  if (!row) return null;

  const iso = toIso(input.today ?? new Date());

  const [extra] = await db
    .select({
      notProceedingReason: crmVisitors.notProceedingReason,
      voRemovedReason: crmVisitors.voRemovedReason,
    })
    .from(crmVisitors)
    .where(eq(crmVisitors.id, input.visitorId))
    .limit(1);

  const visits = await db
    .select({
      visitDate: crmVisits.visitDate,
      visitType: crmVisits.visitType,
      invitedBy: crmVisits.invitedBy,
    })
    .from(crmVisits)
    .where(eq(crmVisits.visitorId, input.visitorId))
    .orderBy(desc(crmVisits.visitDate));

  const actions = await db
    .select({
      id: crmFollowUpActions.id,
      action: crmFollowUpActions.action,
      dueOn: crmFollowUpActions.dueOn,
      dueTime: crmFollowUpActions.dueTime,
      doneAt: crmFollowUpActions.doneAt,
      ownerFirst: members.firstName,
      ownerLast: members.lastName,
    })
    .from(crmFollowUpActions)
    .leftJoin(members, eq(members.id, crmFollowUpActions.ownerMemberId))
    .where(eq(crmFollowUpActions.visitorId, input.visitorId))
    .orderBy(crmFollowUpActions.dueOn);

  const activity = await db
    .select({
      kind: crmNotes.kind,
      body: crmNotes.body,
      at: crmNotes.createdAt,
      authorFirst: members.firstName,
      authorLast: members.lastName,
    })
    .from(crmNotes)
    .leftJoin(members, eq(members.id, crmNotes.authorMemberId))
    .where(eq(crmNotes.visitorId, input.visitorId))
    .orderBy(desc(crmNotes.createdAt));

  return {
    ...row,
    notProceedingReason: extra?.notProceedingReason ?? null,
    voRemovedReason: extra?.voRemovedReason ?? null,
    visits,
    actions: actions.map((action) => ({
      id: action.id,
      action: action.action,
      dueOn: action.dueOn,
      dueTime: action.dueTime,
      doneAt: action.doneAt?.toISOString() ?? null,
      ownerName: action.ownerFirst
        ? `${action.ownerFirst} ${action.ownerLast ?? ""}`.trim()
        : null,
      overdue: action.doneAt === null && action.dueOn < iso,
    })),
    activity: activity.map((entry) => ({
      kind: entry.kind,
      body: entry.body,
      at: entry.at.toISOString(),
      author: entry.authorFirst
        ? `${entry.authorFirst} ${entry.authorLast ?? ""}`.trim()
        : null,
    })),
  };
}
