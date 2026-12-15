import { sql } from "drizzle-orm";
import { db } from "@/db";
import { normaliseText } from "@/lib/workshop/normalise";

/**
 * Who has and has not used the CRM, for every live chapter.
 *
 * Harry's question, and it is a fair one to want answered without asking
 * anybody to run a script. What the database can actually answer is narrower
 * than the question, so every reader of this -- the page, the spreadsheet,
 * the script -- says so rather than implying more:
 *
 *   - "Signed in" is certain. A member row holds a Clerk user id from the
 *     moment they first sign in and link, and nothing clears it. Blank means
 *     they have never been in.
 *   - "Last seen" is NOT recorded anywhere. There is no session log, so this
 *     cannot say who signed in once in October and never again. `activity`
 *     and `lastActive` are the nearest honest substitute: they show what
 *     somebody has actually DONE, with the date of the most recent thing.
 *   - Answering a reminder needs no sign-in at all -- the link in the
 *     morning email carries its own token. So somebody can be ticking jobs
 *     off every week and still show as never signed in. That is why
 *     `remindersAnswered` and `atWorkshop` travel with every chasing row: a
 *     member who answers every nudge should not get an email telling them
 *     they have never used the thing.
 *
 * Platform-wide by design -- it reads every chapter's members -- so every
 * caller is gated on `platform_admins`, never on a chapter role.
 */

export type MemberAccess = {
  chapterId: string;
  chapterName: string;
  chapterSlug: string;
  firstName: string;
  lastName: string;
  name: string;
  company: string;
  bniSeat: string;
  email: string;
  status: string;
  /** Has signed in at least once. The one certain signal here. */
  hasAccount: boolean;
  crmWelcomeSentAt: string | null;
  inviteSentAt: string | null;
  inviteStatus: string | null;
  inviteAcceptedAt: string | null;
  /** Notes somebody typed, as opposed to the log writing itself down. */
  notesTyped: number;
  /** Everything else on the timeline: a rating, an upload, a card moved. */
  thingsLogged: number;
  visitorsAdded: number;
  visitorsRated: number;
  actionsWritten: number;
  actionsDone: number;
  remindersAnswered: number;
  lastActive: string | null;
  /** Everything they have actually done, added up. */
  activity: number;
  /** Turned up to a workshop, matched on name. See the join below. */
  atWorkshop: boolean;
  /** Never sent a welcome email or an invite, so chasing them is unfair. */
  neverInvited: boolean;
};

export type ChapterAccess = {
  chapterId: string;
  chapterName: string;
  chapterSlug: string;
  activeMembers: number;
  signedIn: number;
  yetToSignIn: number;
  haveDoneSomething: number;
  neverInvited: number;
  /** Null when a chapter has no active members, so no caller divides by zero. */
  percentSignedIn: number | null;
  /** This chapter's active members who have never signed in, in name order. */
  waiting: MemberAccess[];
};

export type MemberAccessReport = {
  generatedAt: string;
  /** Every member of every live chapter, by chapter then surname. */
  members: MemberAccess[];
  chapters: ChapterAccess[];
  activeMembers: number;
  yetToSignIn: number;
};

type Row = Record<string, unknown>;

function rows<T = Row>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}

function n(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** dd/mm/yyyy, which is how everybody reading this writes a date. */
export function ukDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
}

/** When they were last told the CRM exists, or that nobody ever told them. */
export function invitedWhen(one: MemberAccess): string {
  // Chasing somebody who was never invited is the chaser's mistake.
  return ukDate(one.crmWelcomeSentAt) || ukDate(one.inviteSentAt) || "Never invited";
}

export async function getMemberAccessReport(): Promise<MemberAccessReport> {
  const raw = rows(
    await db.execute(sql`
      select
        c.name as chapter_name,
        c.slug as chapter_slug,
        c.id   as chapter_id,
        m.first_name, m.last_name, m.company, m.bni_seat, m.email, m.status,
        (m.clerk_user_id is not null) as has_account,
        m.crm_welcome_sent_at,
        i.sent_at     as invite_sent_at,
        i.status::text as invite_status,
        i.accepted_at as invite_accepted_at,
        coalesce(n.typed, 0)     as notes_typed,
        coalesce(n.logged, 0)    as things_logged,
        coalesce(va.added, 0)    as visitors_added,
        coalesce(vr.rated, 0)    as visitors_rated,
        coalesce(aw.written, 0)  as actions_written,
        coalesce(ad.done, 0)     as actions_done,
        coalesce(r.answered, 0)  as reminders_answered,
        greatest(n.last_at, va.last_at, vr.last_at, aw.last_at, ad.last_at, r.last_at)
          as last_active
      from members m
      join chapters c on c.id = m.chapter_id
      left join lateral (
        select sent_at, status, accepted_at from member_invites
         where member_id = m.id order by sent_at desc limit 1
      ) i on true
      left join lateral (
        -- Split deliberately. Every kind but 'note' is the log writing
        -- itself down as somebody worked -- a rating, an upload, a card
        -- moved -- so counting them as "notes written" would credit a
        -- member with typing seventy-seven notes they never typed.
        select count(*) filter (where kind = 'note')::int typed,
               count(*) filter (where kind <> 'note')::int logged,
               max(created_at) last_at
          from crm_notes where author_member_id = m.id
      ) n on true
      left join lateral (
        select count(*)::int added, max(created_at) last_at
          from crm_visitors where added_by_member_id = m.id
      ) va on true
      left join lateral (
        select count(*)::int rated, max(rated_at) last_at
          from crm_visitors where rated_by_member_id = m.id
      ) vr on true
      left join lateral (
        select count(*)::int written, max(created_at) last_at
          from crm_follow_up_actions where created_by_member_id = m.id
      ) aw on true
      left join lateral (
        select count(*)::int done, max(done_at) last_at
          from crm_follow_up_actions where done_by_member_id = m.id
      ) ad on true
      left join lateral (
        select count(*)::int answered, max(answered_at) last_at
          from crm_reminders where member_id = m.id and answered_at is not null
      ) r on true
      where c.is_active = true
      order by c.name, m.last_name, m.first_name
    `),
  );

  // The workshop is the other half of "the platforms", and it records a
  // normalised NAME rather than a member id -- nobody signs in to it. So the
  // join is done here, with the same normaliser the app uses, and it is
  // reported as a separate field rather than folded into the CRM answer.
  const seen = rows<{ chapter_id: string; member_key: string }>(
    await db.execute(sql`
      select s.chapter_id, p.member_key
        from workshop_participants p
        join workshop_sessions s on s.id = p.session_id
       group by s.chapter_id, p.member_key
    `),
  );
  const workshop = new Set(seen.map((one) => `${one.chapter_id}:${one.member_key}`));

  const members: MemberAccess[] = raw.map((row) => {
    const chapterId = String(row.chapter_id);
    const firstName = String(row.first_name ?? "");
    const lastName = String(row.last_name ?? "");
    const notesTyped = n(row.notes_typed);
    const thingsLogged = n(row.things_logged);
    const visitorsAdded = n(row.visitors_added);
    const visitorsRated = n(row.visitors_rated);
    const actionsWritten = n(row.actions_written);
    const actionsDone = n(row.actions_done);
    const remindersAnswered = n(row.reminders_answered);
    const crmWelcomeSentAt = iso(row.crm_welcome_sent_at);
    const inviteSentAt = iso(row.invite_sent_at);

    return {
      chapterId,
      chapterName: String(row.chapter_name ?? ""),
      chapterSlug: String(row.chapter_slug ?? ""),
      firstName,
      lastName,
      name: `${firstName} ${lastName}`.trim(),
      company: String(row.company ?? ""),
      bniSeat: String(row.bni_seat ?? ""),
      email: String(row.email ?? ""),
      status: String(row.status ?? ""),
      hasAccount: Boolean(row.has_account),
      crmWelcomeSentAt,
      inviteSentAt,
      inviteStatus: row.invite_status === null || row.invite_status === undefined
        ? null
        : String(row.invite_status),
      inviteAcceptedAt: iso(row.invite_accepted_at),
      notesTyped,
      thingsLogged,
      visitorsAdded,
      visitorsRated,
      actionsWritten,
      actionsDone,
      remindersAnswered,
      lastActive: iso(row.last_active),
      activity:
        notesTyped + thingsLogged + visitorsAdded + visitorsRated +
        actionsWritten + actionsDone + remindersAnswered,
      atWorkshop: workshop.has(
        `${chapterId}:${normaliseText(`${firstName} ${lastName}`)}`,
      ),
      neverInvited: !crmWelcomeSentAt && !inviteSentAt,
    };
  });

  // Grouped in the order the query returned, so the page and the spreadsheet
  // list chapters the same way round without either of them sorting again.
  const chapters: ChapterAccess[] = [];
  for (const one of members) {
    if (chapters.some((chapter) => chapter.chapterId === one.chapterId)) continue;
    const mine = members.filter(
      (other) => other.chapterId === one.chapterId && other.status === "active",
    );
    const signedIn = mine.filter((other) => other.hasAccount).length;
    chapters.push({
      chapterId: one.chapterId,
      chapterName: one.chapterName,
      chapterSlug: one.chapterSlug,
      activeMembers: mine.length,
      signedIn,
      yetToSignIn: mine.length - signedIn,
      haveDoneSomething: mine.filter((other) => other.activity > 0).length,
      neverInvited: mine.filter((other) => other.neverInvited).length,
      percentSignedIn:
        mine.length === 0 ? null : Math.round((signedIn / mine.length) * 100),
      waiting: mine.filter((other) => !other.hasAccount),
    });
  }

  const active = members.filter((one) => one.status === "active");

  return {
    generatedAt: new Date().toISOString(),
    members,
    chapters,
    activeMembers: active.length,
    yetToSignIn: active.filter((one) => !one.hasAccount).length,
  };
}
