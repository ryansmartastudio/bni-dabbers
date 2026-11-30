import { sql } from "drizzle-orm";
import { db } from "@/db";
import { chapterCrmHost, chapterWorkshopHost } from "@/lib/chapter-host";

/**
 * Every chapter, with enough to tell at a glance whether one is in trouble.
 *
 * Deliberately the shape of the question being asked, not of the tables: the
 * reason to open this page is "is anybody stuck", and the answers to that are
 * how many members they have, whether anybody has signed in, how big their
 * pipeline is and whether a workshop is running right now.
 *
 * One statement rather than a query per chapter. The counts are small, but a
 * list that gets slower with every chapter sold is a list that stops being
 * opened.
 */

export type ChapterSummary = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  crmHost: string;
  workshopHost: string;
  members: number;
  signedIn: number;
  visitors: number;
  liveWorkshop: boolean;
  hasSettings: boolean;
  hasSeats: boolean;
  hasSecret: boolean;
};

type Row = Record<string, unknown>;

function n(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function listChapters(): Promise<ChapterSummary[]> {
  const result = await db.execute(sql`
    select
      c.id,
      c.name,
      c.slug,
      c.is_active,
      c.created_at,
      c.workshop_admin_secret_hash is not null as has_secret,
      (select count(*)::int from members m
        where m.chapter_id = c.id and m.status = 'active') as members,
      (select count(*)::int from members m
        where m.chapter_id = c.id and m.clerk_user_id is not null) as signed_in,
      (select count(*)::int from crm_visitors v
        where v.chapter_id = c.id and v.archived_at is null) as visitors,
      exists (select 1 from workshop_sessions s
        where s.chapter_id = c.id and s.is_live) as live_workshop,
      exists (select 1 from chapter_settings cs
        where cs.chapter_id = c.id) as has_settings,
      exists (select 1 from chapter_seats cq
        where cq.chapter_id = c.id) as has_seats
    from chapters c
    order by c.created_at asc
  `);

  const rows = (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];

  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    isActive: Boolean(row.is_active),
    createdAt: new Date(String(row.created_at)).toISOString(),
    crmHost: chapterCrmHost(String(row.slug)),
    workshopHost: chapterWorkshopHost(String(row.slug)),
    members: n(row.members),
    signedIn: n(row.signed_in),
    visitors: n(row.visitors),
    liveWorkshop: Boolean(row.live_workshop),
    hasSettings: Boolean(row.has_settings),
    hasSeats: Boolean(row.has_seats),
    hasSecret: Boolean(row.has_secret),
  }));
}
