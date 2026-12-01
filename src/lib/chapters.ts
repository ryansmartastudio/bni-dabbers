import { eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { chapters, type Chapter } from "@/db/schema";
import { SITE_CHAPTER_SLUG } from "@/lib/chapter-host";

/**
 * Which chapter a request belongs to.
 *
 * Two different questions live here, and mixing them up is how a chapter ends
 * up reading another chapter's data:
 *
 *   getSiteChapter()     the chapter this deployment's MARKETING SITE is.
 *                        Always Dabbers. Safe on a statically rendered page.
 *   getRequestChapter()  the chapter THIS REQUEST is for, from the host.
 *                        The only correct answer inside the CRM, the workshop
 *                        and the platform admin area.
 *
 * The second one lives in `chapter-request.ts`, not here, and the split is
 * load-bearing rather than tidiness: it reads `next/headers`, which may only
 * appear in the App Router's server graph. This module is imported by
 * settings and members, which are imported by nearly everything including
 * PDF documents and client components, so importing `next/headers` here
 * failed the build outright.
 */

/** Kept for existing callers; the slug of this deployment's own chapter. */
export const DEFAULT_CHAPTER_SLUG = SITE_CHAPTER_SLUG;

/**
 * One lookup per chapter per request.
 *
 * Deliberately NOT a module-level cache. The old one held a single chapter
 * for the life of the process, which is both wrong now that there are several
 * and stale when one is renamed or switched off. React's cache gives the
 * dedupe without the staleness, and the lookup is a unique-index hit.
 */
export const getChapterBySlug = cache(async (
  slug: string,
): Promise<Chapter | null> => {
  const row = await db.query.chapters.findFirst({
    where: eq(chapters.slug, slug),
  });
  return row ?? null;
});

/** One chapter by id, for turning a member's chapter into an address. */
export const getChapterById = cache(async (id: string): Promise<Chapter | null> => {
  const row = await db.query.chapters.findFirst({ where: eq(chapters.id, id) });
  return row ?? null;
});

/** The chapter this deployment's marketing site belongs to. */
export async function getSiteChapter(): Promise<Chapter> {
  const row = await getChapterBySlug(SITE_CHAPTER_SLUG);
  if (!row) {
    throw new Error(
      `No chapter with slug "${SITE_CHAPTER_SLUG}". Run the 0017 migration, which creates it.`,
    );
  }
  return row;
}

export async function getSiteChapterId(): Promise<string> {
  return (await getSiteChapter()).id;
}

/** @deprecated Say which chapter you mean: getSiteChapter or getRequestChapter. */
export const getDefaultChapter = getSiteChapter;
/** @deprecated Say which chapter you mean: getSiteChapterId or getRequestChapterId. */
export const getDefaultChapterId = getSiteChapterId;
