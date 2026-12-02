import { headers } from "next/headers";
import { notFound } from "next/navigation";
import {
  CHAPTER_AREA_HEADER,
  CHAPTER_SLUG_HEADER,
  SITE_CHAPTER_SLUG,
} from "@/lib/chapter-host";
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

/**
 * Which half of the product this request's host asked for.
 *
 * Needed by the pages that sit OUTSIDE both app shells and are reachable from
 * either: sign-in and sign-up. On the marketing host they are part of that
 * site and should look like it. On a chapter's CRM host they are the front
 * door to that chapter's pipeline, and looking like the marketing site means
 * looking like a DIFFERENT CHAPTER -- which is what was happening, header,
 * footer, venue and all, on the page the welcome email sends people to.
 *
 * "site" when the header is missing, which is the marketing site and how
 * every one of these pages behaved before chapters existed.
 */
export async function getRequestArea(): Promise<"crm" | "workshop" | "site"> {
  const area = (await headers()).get(CHAPTER_AREA_HEADER)?.trim();
  return area === "crm" || area === "workshop" ? area : "site";
}
