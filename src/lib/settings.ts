import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chapterSettings, charityLinks } from "@/db/schema";
import { getSiteChapterId } from "@/lib/chapters";
import { DatabaseSetupError } from "@/lib/db-errors";
import { getActiveMembers } from "@/lib/members";

/**
 * A chapter's settings: its name, venue, meeting times, logo, charity, TYFCB.
 *
 * There are two ways to ask for this and they are not interchangeable:
 *
 *   getSiteChapterSettings()     this deployment's MARKETING SITE, which is
 *                                always Dabbers. Marketing pages, SEO routes,
 *                                the booklet, the site admin.
 *   getChapterSettingsFor(id)    the chapter in hand. The only correct call
 *                                inside the CRM and the workshop.
 *
 * The old no-argument `getChapterSettings` was deleted rather than kept as an
 * alias, so the compiler had to name every one of the thirty-seven files that
 * read it. An alias would have left the dangerous call spelled exactly the
 * way it always was.
 */

export type ChapterSettings = typeof chapterSettings.$inferSelect;

/** The chapter in hand. */
export async function getChapterSettingsFor(
  chapterId: string,
): Promise<ChapterSettings> {
  const settings = await db.query.chapterSettings.findFirst({
    where: eq(chapterSettings.chapterId, chapterId),
  });
  if (settings) return settings;

  // Deliberately not created here. Creating it on a read path is how a new
  // chapter would quietly inherit Dabbers' venue and meeting time from the
  // column defaults; creation belongs to whatever creates the chapter.
  throw new DatabaseSetupError(
    `No settings for chapter ${chapterId}. The chapter was never finished being set up.`,
  );
}

/** This deployment's own marketing site. Safe on a statically rendered page. */
export async function getSiteChapterSettings(): Promise<ChapterSettings> {
  return getChapterSettingsFor(await getSiteChapterId());
}

/**
 * Just the name and logo, for the board and the printed poster.
 *
 * Replaces the second, independent reader that used to live in
 * `lib/workshop/settings.ts`. That one fell back to the literal "BNI Dabbers"
 * when the database hiccupped — harmless with one chapter, and with two it
 * puts Dabbers' name on somebody else's projector screen. It falls back to no
 * name now, and the board already handles rendering without one.
 */
export async function getChapterBranding(
  chapterId: string,
): Promise<{ chapterName: string; chapterLogoUrl: string | null }> {
  try {
    const [row] = await db
      .select({
        chapterName: chapterSettings.chapterName,
        chapterLogoUrl: chapterSettings.chapterLogoUrl,
      })
      .from(chapterSettings)
      .where(eq(chapterSettings.chapterId, chapterId))
      .limit(1);

    return {
      chapterName: row?.chapterName ?? "",
      chapterLogoUrl: row?.chapterLogoUrl ?? null,
    };
  } catch {
    return { chapterName: "", chapterLogoUrl: null };
  }
}

/**
 * The one place a settings row is created.
 *
 * Every caller supplies the chapter's own facts. The columns still carry
 * Dabbers' values as defaults until 0022 drops them, so leaving a field out
 * here is exactly the mistake this function exists to prevent.
 */
export async function createChapterSettings(
  chapterId: string,
  values: Partial<typeof chapterSettings.$inferInsert> & { chapterName: string },
): Promise<ChapterSettings | null> {
  const [created] = await db
    .insert(chapterSettings)
    .values({ ...values, chapterId })
    .onConflictDoNothing({ target: chapterSettings.chapterId })
    .returning();
  return created ?? null;
}

/**
 * The one place a settings row is written.
 *
 * Keyed on the chapter rather than the row id, so a caller cannot hold a
 * settings object from one chapter and update another. Reads and writes both
 * go through this module; nothing else may touch the table, which the lint
 * rule in eslint.config.mjs enforces.
 */
export async function updateChapterSettings(
  chapterId: string,
  patch: Partial<typeof chapterSettings.$inferInsert>,
): Promise<void> {
  await db
    .update(chapterSettings)
    .set({ ...patch, updatedAt: patch.updatedAt ?? new Date() })
    .where(eq(chapterSettings.chapterId, chapterId));
}

/** The shape of a settings write, for callers assembling one. */
export type ChapterSettingsPatch = Partial<typeof chapterSettings.$inferInsert>;

export async function getCharityLinks() {
  return db.query.charityLinks.findMany({
    orderBy: [asc(charityLinks.sortOrder)],
  });
}

/**
 * The printed booklet's data.
 *
 * Takes a chapter because its member list does: without one it drew from
 * every member in the database, so a second chapter's people would be printed
 * into Dabbers' booklet.
 */
export async function getBookletData(chapterId: string) {
  const [settings, links, activeMembers] = await Promise.all([
    getChapterSettingsFor(chapterId),
    getCharityLinks(),
    getActiveMembers(chapterId),
  ]);

  return { settings, links, members: activeMembers };
}
