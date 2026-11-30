import { asc } from "drizzle-orm";
import { db } from "@/db";
import { charityLinks } from "@/db/schema";
import { DatabaseSetupError } from "@/lib/db-errors";
import { getActiveMembers } from "@/lib/members";

/**
 * The chapter's settings row.
 *
 * This used to CREATE the row when it found none, using the column defaults.
 * Those defaults are Dabbers' own facts -- its name, Wychwood Park, Thursday
 * at 06:45, Genie's Wish -- so once there is more than one chapter, a write
 * on a read path would quietly publish Dabbers' venue and meeting time as a
 * stranger's, in their invite templates and on their board. It is also a
 * write reachable from an unauthenticated marketing page and from both crons,
 * and it reports success for what is really "this chapter was never set up".
 *
 * So it reads, and says so plainly when there is nothing to read. Creating
 * the row belongs to the one place that creates a chapter.
 */
export async function getChapterSettings() {
  const settings = await db.query.chapterSettings.findFirst();
  if (settings) return settings;

  throw new DatabaseSetupError(
    "No chapter settings row exists. Run npm run db:seed to create one.",
  );
}

export async function getCharityLinks() {
  return db.query.charityLinks.findMany({
    orderBy: [asc(charityLinks.sortOrder)],
  });
}

export async function getBookletData() {
  const [settings, links, activeMembers] = await Promise.all([
    getChapterSettings(),
    getCharityLinks(),
    getActiveMembers(),
  ]);

  return { settings, links, members: activeMembers };
}
