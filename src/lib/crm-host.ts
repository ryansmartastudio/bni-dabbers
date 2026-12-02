/**
 * The visitor CRM, served from its own subdomain.
 *
 * Routing mirrors the workshop's: `proxy.ts` rewrites every request on the
 * CRM host onto the `/crm` segment, so `crm.bnidabbers.co.uk/` renders
 * `/crm`. The same pages stay reachable at `www.bnidabbers.co.uk/crm`, which
 * matters for two reasons -- it is the fallback if DNS misbehaves, and
 * reminder emails already in people's inboxes point there.
 *
 * The one hard difference from the workshop: the workshop host is public by
 * construction, and this one must not be. Everything here is behind Clerk
 * except the reminder links, which carry their own single-purpose token.
 */

import { chapterCrmHost, routeForHost } from "@/lib/chapter-host";

export const CRM_PATH_PREFIX = "/crm";

/** Host the CRM is served from. Override per environment if needed. */
export const CRM_HOST = process.env.NEXT_PUBLIC_CRM_HOST ?? "crm.bnidabbers.co.uk";

export const CRM_NOINDEX =
  "noindex, nofollow, noarchive, noimageindex, nosnippet";

/**
 * Is this host serving a CRM?
 *
 * Any chapter's, as with the workshop above. Every chapter has its own CRM
 * address, and all of them need the protection this answer switches on, so
 * the question is "is this a CRM host" rather than "is this THE CRM host".
 */
export function isCrmHost(host: string | null | undefined): boolean {
  const route = routeForHost(host);
  return route.kind === "chapter" && route.area === "crm";
}

export function isCrmPath(pathname: string): boolean {
  return (
    pathname === CRM_PATH_PREFIX || pathname.startsWith(`${CRM_PATH_PREFIX}/`)
  );
}

/** Maps a path on the CRM host onto its `/crm` route. */
export function toCrmPath(pathname: string): string {
  if (isCrmPath(pathname)) return pathname;
  if (pathname === "/") return CRM_PATH_PREFIX;
  return `${CRM_PATH_PREFIX}${pathname}`;
}

/**
 * The reminder links, which must work from an email without signing in.
 *
 * Takes the path after rewriting, so one rule covers both hosts: the token
 * in the path is the credential, and everything else on the CRM is private.
 */
export function isCrmReminderPath(pathname: string): boolean {
  return pathname.startsWith(`${CRM_PATH_PREFIX}/r/`);
}

/**
 * Paths that must reach their real route on the CRM host, neither rewritten
 * under /crm nor protected.
 *
 * Without this the host eats its own sign-in page: /sign-in is rewritten to
 * /crm/sign-in, which needs a member, so auth.protect() sends the browser to
 * /sign-in, which is rewritten again. That is an infinite redirect, and it
 * only shows up in a browser -- Clerk answers a request that does not accept
 * HTML with a 404, so a plain curl check reports the host as healthy.
 *
 * /__clerk/ is the frontend-API proxy. The workshop branch has always let it
 * through; the CRM branch did not, which stopped Clerk establishing a session
 * on this host at all.
 */
export function isCrmAuthPassthroughPath(pathname: string): boolean {
  return (
    pathname === "/__clerk" ||
    pathname.startsWith("/__clerk/") ||
    isUnder(pathname, "/sign-in") ||
    isUnder(pathname, "/sign-up")
  );
}

/** Exact match or a child path, never a lookalike like /sign-in-now. */
function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Member pages that live outside /crm but must still work on this host.
 *
 * /my-profile is the one that matters. requireChapterMember() sends anyone
 * it cannot match to it, which is exactly what happens when somebody signs
 * up with a personal address instead of the one the chapter holds. Rewritten
 * under /crm that is a 404, so the most likely mistake a new member can make
 * led to a dead end instead of the screen that explains it.
 *
 * Unlike the auth paths above these are NOT public: the caller still has to
 * protect them.
 */
export function isCrmMemberPassthroughPath(pathname: string): boolean {
  return isUnder(pathname, "/my-profile");
}

/**
 * The chapter's own site-admin pages, served on its CRM host as well.
 *
 * These run the marketing website -- its pages, its enquiries, its member
 * records, its settings. They have always lived on the website's own domain,
 * which stops working the moment Clerk's primary domain moves: cookies do not
 * cross a root domain and satellite domains cost $10 a month each. So the
 * website becomes purely public and everything needing a password is served
 * here instead.
 *
 * Reachable only on the site chapter's own CRM host -- the caller checks
 * that. Another chapter has no marketing site to administer, and its admins
 * are turned away by requireSiteAdmin() even if they find the address.
 */
const SITE_ADMIN_PREFIXES = [
  "/members",
  "/settings",
  "/pages",
  "/enquiries",
  "/exports",
];

export function isCrmSiteAdminPath(pathname: string): boolean {
  return SITE_ADMIN_PREFIXES.some((prefix) => isUnder(pathname, prefix));
}

/**
 * CRM routes that need the admin role on top of membership.
 *
 * Matched on the path after rewriting so one rule covers both hosts. Without
 * it the subdomain would skip the middleware's admin check entirely, since
 * that check sits after the CRM branch returns.
 */
export function isCrmAdminPath(pathname: string): boolean {
  return (
    isUnder(pathname, `${CRM_PATH_PREFIX}/reports`) ||
    // Member access can email the whole chapter, so it is gated the same way
    // as the reports rather than left to the page guard alone.
    isUnder(pathname, `${CRM_PATH_PREFIX}/members`)
  );
}

/**
 * What the CRM host should do with a path, in one ordered decision.
 *
 * The order matters more than any single rule, and the order was where the
 * bugs were: /sign-in rewritten under /crm became an infinite redirect,
 * /my-profile became a 404, and /api/export/booklet became a 404 rendered
 * inside the meeting sheet's own preview iframe. Each was a rule missing
 * from a sequence nothing tested.
 *
 * So the sequence is a function, and it is tested. The proxy switches on
 * the answer rather than re-deriving it.
 */
export type CrmHostAction =
  /** Clerk's own pages. Served as they are, with no session required. */
  | { kind: "public-passthrough" }
  /** An API route: served where it is, behind a session. */
  | { kind: "api" }
  /** The website's admin, on the chapter that has a website. */
  | { kind: "site-admin" }
  /** A member page outside /crm, such as /my-profile. */
  | { kind: "member" }
  /** A one-click reminder link, which carries its own token. */
  | { kind: "reminder"; target: string }
  /** Anything else: rewritten under /crm, behind a session. */
  | { kind: "crm"; target: string; adminOnly: boolean };

export function crmHostAction(
  pathname: string,
  isSiteChapter: boolean,
): CrmHostAction {
  // First, or the host eats its own sign-in page.
  if (isCrmAuthPassthroughPath(pathname)) return { kind: "public-passthrough" };

  // Before the rewrite, or an API route is moved into a segment that has no
  // such route and answers with the site's 404.
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return { kind: "api" };
  }

  if (isSiteChapter && isCrmSiteAdminPath(pathname)) return { kind: "site-admin" };

  if (isCrmMemberPassthroughPath(pathname)) return { kind: "member" };

  const target = toCrmPath(pathname);
  if (isCrmReminderPath(target)) return { kind: "reminder", target };

  return { kind: "crm", target, adminOnly: isCrmAdminPath(target) };
}

/**
 * Where to send a member of THIS chapter, for links that leave the app.
 *
 * The chapter is required, and that is the whole point of this function. It
 * used to be `getCrmUrl(path)`, built from one env value naming the first
 * chapter's CRM host -- so every chapter's email pointed at Dabbers. Ten
 * Saltline members were welcomed to the CRM with three links to somebody
 * else's, which is how this was found.
 *
 * A signed-in member landing on the wrong host is redirected to their own,
 * so the damage was mostly a journey that reads as broken. The sign-up link
 * is worse: a member who has never signed in creates their account on
 * another chapter's address, on a different root domain from the one Clerk
 * treats as primary.
 *
 * Taking the slug rather than defaulting it is deliberate. A default here is
 * exactly what shipped: correct for one chapter, silently wrong for every
 * other, and invisible until somebody in a different chapter reads their
 * email.
 */
export function chapterCrmUrl(slug: string, path = "/"): string {
  const suffix = path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  return `https://${chapterCrmHost(slug)}${suffix}`;
}

/**
 * Where to send somebody of this chapter who has no account yet.
 *
 * The welcome email used to point at the board. For a member who has never
 * signed in that bounces to /sign-in, which asks for a password they have
 * never set -- so the first person to try it stopped there. This opens the
 * sign-up page instead, and sends them to the board once they are through.
 *
 * The redirect is relative on purpose: same-origin, so it needs no entry in
 * Clerk's allowed-redirect list and cannot be pointed somewhere else.
 */
export function chapterCrmSignUpUrl(slug: string): string {
  return `${chapterCrmUrl(slug, "/sign-up")}?redirect_url=${encodeURIComponent("/")}`;
}
