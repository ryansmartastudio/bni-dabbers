import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { chapters, type Chapter } from "@/db/schema";
import { CHAPTER_SLUG_HEADER, SITE_CHAPTER_SLUG } from "@/lib/chapter-host";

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
 * `getRequestChapter()` reads a request header, so calling it from a
 * marketing page would drag that page out of static rendering — the same trap
 * the CRM layout avoids by hiding the site chrome in CSS rather than reading
 * headers in the root layout. Marketing pages want `getSiteChapter()`.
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
const loadBySlug = cache(async (slug: string): Promise<Chapter | null> => {
  const row = await db.query.chapters.findFirst({
    where: eq(chapters.slug, slug),
  });
  return row ?? null;
});

/** The chapter this deployment's marketing site belongs to. */
export async function getSiteChapter(): Promise<Chapter> {
  const row = await loadBySlug(SITE_CHAPTER_SLUG);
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

/**
 * The chapter whose host this request arrived on.
 *
 * The slug comes from the header the proxy sets, and the proxy sets it from
 * the hostname alone — never from anything the caller sent. Null means the
 * host named a chapter that does not exist, or one that has been switched
 * off; both are a 404 rather than a silent fallback, because falling back
 * would mean showing somebody another chapter's board.
 */
export async function getRequestChapter(): Promise<Chapter | null> {
  const slug = (await headers()).get(CHAPTER_SLUG_HEADER);
  const row = await loadBySlug(slug?.trim() || SITE_CHAPTER_SLUG);
  if (!row || !row.isActive) return null;
  return row;
}

export async function requireRequestChapter(): Promise<Chapter> {
  const chapter = await getRequestChapter();
  if (!chapter) notFound();
  return chapter;
}

export async function getRequestChapterId(): Promise<string> {
  return (await requireRequestChapter()).id;
}
