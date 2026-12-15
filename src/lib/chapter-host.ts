/**
 * Which chapter a request belongs to, worked out from the host alone.
 *
 * Every chapter gets two addresses off one wildcard:
 *
 *   crewe.bnivisitorworkshop.co.uk       their workshop  (public)
 *   crewe-crm.bnivisitorworkshop.co.uk   their CRM       (members only)
 *   admin.bnivisitorworkshop.co.uk       the platform admin area
 *
 * This is deliberately string work and nothing else. It runs in the proxy on
 * every single request, so it must not touch the database: a lookup there
 * would put a query in front of every page load for the sake of a fact the
 * hostname already carries. An unknown slug is not this file's problem — the
 * page resolves it and 404s.
 *
 * The CRM and the workshop must stay on SEPARATE hosts rather than two paths
 * on one. The proxy's workshop branch returns before auth.protect() ever
 * runs, so anything served on a workshop host is public by construction.
 */

/** The domain every chapter's addresses hang off. */
export const PLATFORM_DOMAIN =
  process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "bnivisitorworkshop.co.uk";

/**
 * The chapter this deployment's marketing site belongs to.
 *
 * Lives here rather than in `chapters.ts` so the proxy can read it without
 * importing the database layer.
 */
export const SITE_CHAPTER_SLUG =
  process.env.DEFAULT_CHAPTER_SLUG?.trim() || "dabbers";

/** What the CRM subdomain adds to a chapter's slug. */
const CRM_LABEL_SUFFIX = "-crm";

/**
 * The addresses this deployment's own chapter had before the platform domain
 * existed. They are on a printed QR poster and in members' inboxes, so they
 * keep working and they stay the addresses we hand out for that chapter.
 */
const LEGACY_CRM_HOST = (process.env.NEXT_PUBLIC_CRM_HOST ?? "crm.bnidabbers.co.uk")
  .trim()
  .toLowerCase();
const LEGACY_WORKSHOP_HOST = (
  process.env.NEXT_PUBLIC_WORKSHOP_HOST ?? "visitorworkshop.bnidabbers.co.uk"
)
  .trim()
  .toLowerCase();

/**
 * Labels that can never be a chapter.
 *
 * `admin` is the platform area. The rest are the names infrastructure tends
 * to claim, and a chapter owning one of them would be a nuisance to undo
 * once its links are in people's inboxes.
 */
const RESERVED_LABELS = new Set([
  // Clerk's own hosts. They are CNAMEs to Clerk's infrastructure, so they
  // never reach this app while the records exist -- but a chapter holding
  // the slug would make removing or mistyping one of those records a
  // confusing outage rather than an obvious one.
  "accounts",
  "clerk",
  "clkmail",
  "admin",
  // Not a routing conflict, whatever it looks like: this list is hostname
  // labels, and the admin area's /platform/access is a path on the admin
  // host, which no chapter slug can reach. Held back because a label naming
  // a function rather than a chapter reads as infrastructure, and
  // access.<domain> is the sort of name worth keeping spare.
  "access",
  "api",
  "app",
  "assets",
  "blog",
  "cdn",
  "crm",
  "dev",
  "ftp",
  "localhost",
  "mail",
  "preview",
  "www",
  "staging",
  "static",
  "support",
  "test",
]);

export type ChapterArea = "crm" | "workshop";

export type HostRoute =
  /** A chapter's own CRM or workshop. */
  | { kind: "chapter"; slug: string; area: ChapterArea }
  /** The platform admin area, where chapters are created. */
  | { kind: "platform" }
  /** Anything else: the marketing site, as before. */
  | { kind: "site" };

/** Strips the port and normalises case so host comparisons are reliable. */
export function normaliseHost(host: string | null | undefined): string {
  if (!host) return "";
  const [name] = host.trim().toLowerCase().split(":");
  return name ?? "";
}

/**
 * A usable chapter slug: lowercase letters, digits and single hyphens.
 *
 * `-crm` endings are refused because they are ambiguous — a chapter called
 * `foo-crm` would claim `foo-crm.domain`, which is already `foo`'s CRM, and
 * whichever rule ran first would quietly win.
 */
export function isValidChapterSlug(slug: string): boolean {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return false;
  if (slug.length < 2 || slug.length > 40) return false;
  if (slug.endsWith(CRM_LABEL_SUFFIX)) return false;
  return !RESERVED_LABELS.has(slug);
}

/** The reason a slug was refused, for the chapter form to show. */
export function chapterSlugProblem(slug: string): string | null {
  if (slug.trim() === "") return "Give the chapter a short name for its web address.";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return "Use lowercase letters, numbers and hyphens only.";
  }
  if (slug.length < 2) return "That is too short to be a web address.";
  if (slug.length > 40) return "That is too long to be a web address.";
  if (slug.endsWith(CRM_LABEL_SUFFIX)) {
    return `A slug cannot end in "${CRM_LABEL_SUFFIX}" — that is how the CRM address is built.`;
  }
  if (RESERVED_LABELS.has(slug)) return `"${slug}" is reserved.`;
  return null;
}

/**
 * Hosts that belong to a chapter but do not follow the pattern.
 *
 * Dabbers was here before the platform domain existed, and its two addresses
 * are already in members' inboxes and on a printed QR poster. They keep
 * working for as long as they are pointed here.
 */
function legacyHosts(): Map<string, HostRoute> {
  const map = new Map<string, HostRoute>();
  const crm = normaliseHost(LEGACY_CRM_HOST);
  const workshop = normaliseHost(LEGACY_WORKSHOP_HOST);
  if (crm) map.set(crm, { kind: "chapter", slug: SITE_CHAPTER_SLUG, area: "crm" });
  if (workshop) {
    map.set(workshop, { kind: "chapter", slug: SITE_CHAPTER_SLUG, area: "workshop" });
  }
  return map;
}

/** Which chapter and which half of the product a host is asking for. */
export function routeForHost(host: string | null | undefined): HostRoute {
  const normalised = normaliseHost(host);
  if (normalised === "") return { kind: "site" };

  const legacy = legacyHosts().get(normalised);
  if (legacy) return legacy;

  const domain = normaliseHost(PLATFORM_DOMAIN);
  if (domain === "") return { kind: "site" };

  // The product domain's own root belongs to the product, not to the chapter
  // whose marketing site happens to share this deployment. Landing on
  // bnivisitorworkshop.co.uk and being shown one particular chapter's website
  // is wrong twice over: it is not what that domain is for, and it quietly
  // advertises one customer on the address every other customer is given.
  if (normalised === domain) return { kind: "platform" };

  if (!normalised.endsWith(`.${domain}`)) {
    return { kind: "site" };
  }

  const label = normalised.slice(0, -(domain.length + 1));
  // Only one label deep. `a.b.domain` is nobody's address, and treating it as
  // chapter "a.b" would hand out a certificate-less host that silently works
  // in development and fails in production.
  if (label === "" || label.includes(".")) return { kind: "site" };

  if (label === "admin" || label === "www") return { kind: "platform" };

  if (label.endsWith(CRM_LABEL_SUFFIX)) {
    const slug = label.slice(0, -CRM_LABEL_SUFFIX.length);
    return isValidChapterSlug(slug)
      ? { kind: "chapter", slug, area: "crm" }
      : { kind: "site" };
  }

  return isValidChapterSlug(label)
    ? { kind: "chapter", slug: label, area: "workshop" }
    : { kind: "site" };
}

/**
 * Has sign-in moved to the product domain?
 *
 * Clerk cookies cannot cross a root domain, and satellite domains are $10 a
 * month each. So rather than buy them, everything that needs a password
 * moves to the product domain and the chapter's own site becomes purely
 * public.
 *
 * It is a switch because it has to flip at the same moment Clerk's primary
 * domain changes -- not before, or the admin pages point somewhere that
 * cannot sign anybody in; not after, or they point somewhere that no longer
 * can. Set NEXT_PUBLIC_AUTH_ON_PLATFORM_DOMAIN=1 in the same deploy that
 * carries the new publishable key.
 */
export const AUTH_ON_PLATFORM_DOMAIN =
  (process.env.NEXT_PUBLIC_AUTH_ON_PLATFORM_DOMAIN ?? "").trim() === "1" ||
  // The unprefixed name is accepted too, because it is the obvious thing to
  // type and the prefix is a Next.js detail, not a meaningful one. It only
  // reaches the server, which is where every decision this flag drives is
  // actually made -- the browser is handed the result, never the flag.
  (process.env.AUTH_ON_PLATFORM_DOMAIN ?? "").trim() === "1";

/** Where this deployment's own signed-in pages live, wherever that is today. */
export function siteAppHost(): string {
  return AUTH_ON_PLATFORM_DOMAIN
    ? `${SITE_CHAPTER_SLUG}${CRM_LABEL_SUFFIX}.${PLATFORM_DOMAIN}`
    : normaliseHost(LEGACY_CRM_HOST);
}

/** Where the chapter admin area lives. */
export function platformHost(): string {
  return `admin.${PLATFORM_DOMAIN}`;
}

/** Somebody still using the old CRM address after the move. */
export function isLegacyCrmHost(host: string | null | undefined): boolean {
  const normalised = normaliseHost(host);
  return normalised !== "" && normalised === normaliseHost(LEGACY_CRM_HOST);
}

/**
 * Where a chapter's CRM lives, for links that leave the app.
 *
 * The site's own chapter keeps its original address rather than being told
 * about a new one: that host is in members' inboxes and resolves today, while
 * the pattern-built one is a promise about DNS somebody still has to make.
 */
export function chapterCrmHost(slug: string, override?: string | null): string {
  const chosen = normaliseHost(override);
  if (chosen) return chosen;
  if (slug === SITE_CHAPTER_SLUG) {
    const legacy = normaliseHost(LEGACY_CRM_HOST);
    if (legacy) return legacy;
  }
  return `${slug}${CRM_LABEL_SUFFIX}.${PLATFORM_DOMAIN}`;
}

/** Where a chapter's workshop lives, for the QR poster and the board. */
export function chapterWorkshopHost(
  slug: string,
  override?: string | null,
): string {
  const chosen = normaliseHost(override);
  if (chosen) return chosen;
  if (slug === SITE_CHAPTER_SLUG) {
    const legacy = normaliseHost(LEGACY_WORKSHOP_HOST);
    if (legacy) return legacy;
  }
  return `${slug}.${PLATFORM_DOMAIN}`;
}

/** Where the platform admin area lives, as a path on this app. */
export const PLATFORM_PATH_PREFIX = "/platform";

export function isPlatformPath(pathname: string): boolean {
  return (
    pathname === PLATFORM_PATH_PREFIX ||
    pathname.startsWith(`${PLATFORM_PATH_PREFIX}/`)
  );
}

/** Maps a path on the admin host onto its `/platform` route. */
export function toPlatformPath(pathname: string): string {
  if (isPlatformPath(pathname)) return pathname;
  if (pathname === "/") return PLATFORM_PATH_PREFIX;
  return `${PLATFORM_PATH_PREFIX}${pathname}`;
}

/**
 * The header the proxy uses to tell the page which chapter it resolved.
 *
 * A request can carry anything it likes, so the proxy SETS this on every
 * request it handles and DELETES it otherwise. Without that, sending
 * `x-chapter-slug: someone-else` to the marketing host would be enough to
 * read another chapter's data.
 */
export const CHAPTER_SLUG_HEADER = "x-chapter-slug";
export const CHAPTER_AREA_HEADER = "x-chapter-area";
