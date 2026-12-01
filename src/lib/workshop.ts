/**
 * Visitor workshop — an interactive session app that piggybacks on this
 * Next.js app but is served from its own subdomain and kept out of search.
 *
 * Routing: `proxy.ts` rewrites every request on the workshop host onto the
 * `/workshop` segment, so `visitorworkshop.bnidabbers.co.uk/step-2` renders
 * `/workshop/step-2`. The same pages stay reachable at `bnidabbers.co.uk/workshop`
 * as a fallback if DNS misbehaves on the day — both are noindexed.
 */

import {
  chapterWorkshopHost,
  normaliseHost,
  routeForHost,
} from "@/lib/chapter-host";

export const WORKSHOP_PATH_PREFIX = "/workshop";

export { normaliseHost };

/** Host the workshop is served from. Override per environment if needed. */
export const WORKSHOP_HOST =
  process.env.NEXT_PUBLIC_WORKSHOP_HOST ?? "visitorworkshop.bnidabbers.co.uk";

export const WORKSHOP_NOINDEX =
  "noindex, nofollow, noarchive, noimageindex, nosnippet";

/**
 * Is this host serving a workshop?
 *
 * Any chapter's workshop, not just this deployment's own. The host carries
 * which chapter it is; `routeForHost` is the one place that decides, so a
 * second chapter's address answers here without a second rule to keep in
 * step with this one.
 */
export function isWorkshopHost(host: string | null | undefined): boolean {
  const route = routeForHost(host);
  return route.kind === "chapter" && route.area === "workshop";
}

export function isWorkshopPath(pathname: string): boolean {
  return (
    pathname === WORKSHOP_PATH_PREFIX ||
    pathname.startsWith(`${WORKSHOP_PATH_PREFIX}/`)
  );
}

/** Maps a path on the workshop host onto its `/workshop` route. */
export function toWorkshopPath(pathname: string): string {
  if (isWorkshopPath(pathname)) return pathname;
  if (pathname === "/") return WORKSHOP_PATH_PREFIX;
  return `${WORKSHOP_PATH_PREFIX}${pathname}`;
}

/**
 * Public URL members scan to join. Used on the board and the printed poster.
 *
 * Takes the chapter rather than reading one env value, and takes it as a
 * required argument rather than defaulting. The default was this deployment's
 * own host, so every chapter's QR code -- on the board, on the A4 poster
 * pinned to the wall -- sent the room to the Dabbers workshop. The same shape
 * of mistake as the roster and the CRM host: right for the first chapter,
 * silently wrong for the second. A required argument is what makes the
 * compiler find the next one.
 */
export function getWorkshopJoinUrl(slug: string): string {
  return `https://${chapterWorkshopHost(slug)}`;
}

/**
 * The members' portal, shown on the last slide and shared afterwards.
 *
 * Always the subdomain, even when the board is being served from the
 * main-domain fallback: this URL ends up in the chapter WhatsApp group and
 * outlives whatever went wrong with DNS on the day.
 */
export function getWorkshopPortalUrl(slug: string): string {
  return `https://${chapterWorkshopHost(slug)}/portal`;
}
