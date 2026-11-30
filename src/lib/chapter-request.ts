import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { CHAPTER_SLUG_HEADER, SITE_CHAPTER_SLUG } from "@/lib/chapter-host";
import { getChapterBySlug } from "@/lib/chapters";
import type { Chapter } from "@/db/schema";

/**
 * The chapter whose host this request arrived on.
 *
 * Separate from `chapters.ts` because it reads `next/headers`, which may only
 * appear in the App Router's server graph. `chapters.ts` is imported by
 * settings and members, which reach PDF documents and client components, so
 * keeping this apart is what lets those import a chapter at all.
 *
 * Reading a header also makes a route dynamic, which is another reason
 * marketing pages must not call this: they would lose static rendering. They
 * want `getSiteChapter()`.
 */

/**
 * Null means the host named a chapter that does not exist, or one switched
 * off. Both are a 404 rather than a quiet fallback — falling back would mean
 * showing somebody another chapter's board.
 *
 * The slug comes from the header the proxy sets, and the proxy sets it from
 * the hostname alone, never from anything the caller sent.
 */
export async function getRequestChapter(): Promise<Chapter | null> {
  const slug = (await headers()).get(CHAPTER_SLUG_HEADER);
  const row = await getChapterBySlug(slug?.trim() || SITE_CHAPTER_SLUG);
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
