/**
 * Working out which chapter a request belongs to from its host.
 *
 * Pure functions, no database — which is the point: this runs in the proxy on
 * every request. The tests that matter most here are the negative ones. A
 * host that should NOT resolve to a chapter and does is a data leak, not a
 * routing bug.
 */
import { execFileSync } from "node:child_process";
import {
  getWorkshopJoinUrl,
  getWorkshopPortalUrl,
} from "../src/lib/workshop";
import {
  AUTH_ON_PLATFORM_DOMAIN,
  CHAPTER_SLUG_HEADER,
  PLATFORM_DOMAIN,
  SITE_CHAPTER_SLUG,
  chapterCrmHost,
  chapterSlugProblem,
  chapterWorkshopHost,
  isLegacyCrmHost,
  isPlatformPath,
  isValidChapterSlug,
  platformHost,
  siteAppHost,
  normaliseHost,
  routeForHost,
  toPlatformPath,
} from "../src/lib/chapter-host";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

/** Shorthand: the route a host resolves to, flattened for comparison. */
function route(host: string | null | undefined): string {
  const result = routeForHost(host);
  return result.kind === "chapter"
    ? `${result.area}:${result.slug}`
    : result.kind;
}

console.log("A chapter's two addresses");
check("the bare subdomain is their workshop",
  route(`crewe.${PLATFORM_DOMAIN}`) === "workshop:crewe", route(`crewe.${PLATFORM_DOMAIN}`));
check("the -crm subdomain is their CRM",
  route(`crewe-crm.${PLATFORM_DOMAIN}`) === "crm:crewe", route(`crewe-crm.${PLATFORM_DOMAIN}`));
check("a hyphenated slug still works",
  route(`cheshire-east.${PLATFORM_DOMAIN}`) === "workshop:cheshire-east");
check("and so does its CRM",
  route(`cheshire-east-crm.${PLATFORM_DOMAIN}`) === "crm:cheshire-east");
check("a port does not confuse it",
  route(`crewe.${PLATFORM_DOMAIN}:443`) === "workshop:crewe");
check("case does not matter",
  route(`CREWE.${PLATFORM_DOMAIN.toUpperCase()}`) === "workshop:crewe");

console.log("\nThe platform admin area");
check("admin is the platform, not a chapter",
  route(`admin.${PLATFORM_DOMAIN}`) === "platform");
// The product domain's own root belongs to the product. Serving one
// particular chapter's marketing site there is wrong twice over: it is not
// what the domain is for, and it advertises one customer on the address
// every other customer is given.
check("the product domain's root is the platform, not a chapter's website",
  route(PLATFORM_DOMAIN) === "platform", route(PLATFORM_DOMAIN));
check("and so is www on it",
  route(`www.${PLATFORM_DOMAIN}`) === "platform", route(`www.${PLATFORM_DOMAIN}`));
check("while the chapter's own domain is still its website",
  route("www.bnidabbers.co.uk") === "site" &&
  route("bnidabbers.co.uk") === "site");
// Reserved, so nobody can take the address the admin area answers on.
check("and nobody can be the chapter 'admin'", !isValidChapterSlug("admin"));

console.log("\nWhere the admin host's paths land");
check("its root is the chapter list", toPlatformPath("/") === "/platform");
check("a bare path is prefixed", toPlatformPath("/new") === "/platform/new");
check("an already-prefixed path is left alone",
  toPlatformPath("/platform/new") === "/platform/new");
check("a lookalike is NOT left alone",
  toPlatformPath("/platformer") === "/platform/platformer");
check("the prefix is recognised", isPlatformPath("/platform") && isPlatformPath("/platform/new"));
check("and a lookalike is not", !isPlatformPath("/platformer"));

console.log("\nDabbers' existing addresses keep working");
check("its CRM still resolves",
  route("crm.bnidabbers.co.uk") === `crm:${SITE_CHAPTER_SLUG}`,
  route("crm.bnidabbers.co.uk"));
check("its workshop still resolves",
  route("visitorworkshop.bnidabbers.co.uk") === `workshop:${SITE_CHAPTER_SLUG}`,
  route("visitorworkshop.bnidabbers.co.uk"));
check("the marketing site is still the marketing site",
  route("www.bnidabbers.co.uk") === "site");
check("so is the apex", route("bnidabbers.co.uk") === "site");

console.log("\nHosts that must NOT become a chapter");
check("nothing at all", route(null) === "site" && route("") === "site" && route(undefined) === "site");
// A second label would need a certificate the wildcard does not cover, and
// treating it as a chapter works locally and fails in production.
check("a two-level subdomain", route(`a.b.${PLATFORM_DOMAIN}`) === "site");
check("a lookalike domain",
  route(`crewe.${PLATFORM_DOMAIN}.attacker.test`) === "site");
check("a domain that merely ends in the same letters",
  route(`crewe.not${PLATFORM_DOMAIN}`) === "site");
check("an empty label", route(`.${PLATFORM_DOMAIN}`) === "site");
check("a bare -crm with no chapter in front",
  route(`-crm.${PLATFORM_DOMAIN}`) === "site");
check("a reserved label", route(`api.${PLATFORM_DOMAIN}`) === "site");
check("an underscore, which is not a legal slug",
  route(`bad_slug.${PLATFORM_DOMAIN}`) === "site");
check("localhost", route("localhost:3000") === "site");

console.log("\nSlugs that are refused");
check("uppercase", !isValidChapterSlug("Crewe"));
check("a leading hyphen", !isValidChapterSlug("-crewe"));
check("a trailing hyphen", !isValidChapterSlug("crewe-"));
check("a double hyphen", !isValidChapterSlug("cre--we"));
check("a single character", !isValidChapterSlug("c"));
check("spaces", !isValidChapterSlug("bni crewe"));
check("a dot", !isValidChapterSlug("bni.crewe"));
// This is the ambiguous one: "foo-crm" as a chapter would claim the host
// that is already foo's CRM, and whichever rule ran first would win.
check("a slug ending in -crm", !isValidChapterSlug("foo-crm"));
check("every reserved label", ["admin", "www", "api", "crm", "mail"]
  .every((word) => !isValidChapterSlug(word)));
// Clerk's own hosts, which are CNAMEs to its infrastructure. A chapter
// holding one of these slugs would turn a mistyped DNS record into a
// confusing outage instead of an obvious one.
check("and Clerk's own hosts", ["accounts", "clerk", "clkmail"]
  .every((word) => !isValidChapterSlug(word)));
check("a good slug passes", isValidChapterSlug("cheshire-east-2"));

console.log("\nThe refusal says why");
check("blank is explained", (chapterSlugProblem("") ?? "").length > 0);
check("uppercase is explained",
  (chapterSlugProblem("Crewe") ?? "").includes("lowercase"));
check("-crm is explained",
  (chapterSlugProblem("foo-crm") ?? "").includes("-crm"));
check("reserved is explained",
  (chapterSlugProblem("admin") ?? "").includes("reserved"));
check("a good slug has no problem", chapterSlugProblem("crewe") === null);

console.log("\nThis deployment's own chapter keeps its original addresses");
// The pattern-built host is a promise about DNS somebody still has to make.
// The original one is in members' inboxes and resolves today.
check("its CRM host is the one that already works",
  chapterCrmHost(SITE_CHAPTER_SLUG) === "crm.bnidabbers.co.uk",
  chapterCrmHost(SITE_CHAPTER_SLUG));
check("its workshop host is too",
  chapterWorkshopHost(SITE_CHAPTER_SLUG) === "visitorworkshop.bnidabbers.co.uk",
  chapterWorkshopHost(SITE_CHAPTER_SLUG));
check("and both still resolve back to it",
  route(chapterCrmHost(SITE_CHAPTER_SLUG)) === `crm:${SITE_CHAPTER_SLUG}` &&
  route(chapterWorkshopHost(SITE_CHAPTER_SLUG)) === `workshop:${SITE_CHAPTER_SLUG}`);
check("another chapter gets the pattern, not this one's domain",
  !chapterCrmHost("crewe").includes("bnidabbers"),
  chapterCrmHost("crewe"));

console.log("\nBuilding a chapter's addresses back");
check("the workshop host round-trips",
  route(chapterWorkshopHost("crewe")) === "workshop:crewe");
check("the CRM host round-trips",
  route(chapterCrmHost("crewe")) === "crm:crewe");
check("an override wins for the CRM",
  chapterCrmHost("dabbers", "crm.bnidabbers.co.uk") === "crm.bnidabbers.co.uk");
check("an override wins for the workshop",
  chapterWorkshopHost("dabbers", "visitorworkshop.bnidabbers.co.uk") ===
    "visitorworkshop.bnidabbers.co.uk");
check("a blank override is ignored",
  chapterCrmHost("crewe", "") === `crewe-crm.${PLATFORM_DOMAIN}`);
check("a null override is ignored",
  chapterCrmHost("crewe", null) === `crewe-crm.${PLATFORM_DOMAIN}`);

console.log("\nWhere the signed-in pages live");
// Off by default, so none of this changes until the day Clerk's primary
// domain moves and the flag is set in the same deploy.
check("the move is off by default", AUTH_ON_PLATFORM_DOMAIN === false);
check("so the app is still on the original CRM host",
  siteAppHost() === "crm.bnidabbers.co.uk", siteAppHost());
check("the old CRM host is recognised as the old one",
  isLegacyCrmHost("crm.bnidabbers.co.uk") && isLegacyCrmHost("CRM.bnidabbers.co.uk:443"));
check("and the product domain's CRM host is not",
  !isLegacyCrmHost(`dabbers-crm.${PLATFORM_DOMAIN}`));
check("nothing is not the old host",
  !isLegacyCrmHost(null) && !isLegacyCrmHost(""));
check("the chapter admin area is on the product domain",
  platformHost() === `admin.${PLATFORM_DOMAIN}`, platformHost());

// The flag is read at module load, so the other side of it needs its own
// process. Worth the awkwardness: this is the switch the whole migration
// turns on, and testing only the off state would test nothing.
const moved = JSON.parse(
  execFileSync(
    "node",
    [
      "--env-file=.env.local",
      "node_modules/tsx/dist/cli.mjs",
      "scripts/probe-auth-host.ts",
    ],
    {
      env: { ...process.env, NEXT_PUBLIC_AUTH_ON_PLATFORM_DOMAIN: "1" },
      encoding: "utf8",
    },
  ).trim(),
) as { moved: boolean; app: string; platform: string };

check("with the flag set, the move is on", moved.moved === true);

// The unprefixed name works too. NEXT_PUBLIC_ is a Next.js detail rather
// than a meaningful one, and it is the obvious thing to leave off when
// typing this into a hosting dashboard at speed.
const unprefixed = JSON.parse(
  execFileSync(
    "node",
    [
      "--env-file=.env.local",
      "node_modules/tsx/dist/cli.mjs",
      "scripts/probe-auth-host.ts",
    ],
    {
      env: {
        ...process.env,
        NEXT_PUBLIC_AUTH_ON_PLATFORM_DOMAIN: "",
        AUTH_ON_PLATFORM_DOMAIN: "1",
      },
      encoding: "utf8",
    },
  ).trim(),
) as { moved: boolean; app: string };
check("the unprefixed name turns it on as well", unprefixed.moved === true);
check("and moves the app with it",
  unprefixed.app === `dabbers-crm.${PLATFORM_DOMAIN}`, unprefixed.app);
check("and the app moves to the product domain",
  moved.app === `dabbers-crm.${PLATFORM_DOMAIN}`, moved.app);
check("while the admin area stays where it was",
  moved.platform === `admin.${PLATFORM_DOMAIN}`, moved.platform);

console.log("\nHost normalising");
check("a port is stripped", normaliseHost("example.com:3000") === "example.com");
check("case is lowered", normaliseHost("Example.COM") === "example.com");
check("whitespace is trimmed", normaliseHost("  example.com  ") === "example.com");
check("nothing stays nothing", normaliseHost(null) === "" && normaliseHost("") === "");

console.log("\nThe links printed on the night");
// Every one of these used to come from a single env value, so the QR code on
// the board and the A4 poster on the wall sent every chapter's room to the
// Dabbers workshop. The fourth bug of exactly this shape, so it gets a test.
check("the join URL follows the chapter",
  getWorkshopJoinUrl("saltline") === `https://saltline.${PLATFORM_DOMAIN}`,
  getWorkshopJoinUrl("saltline"));
check("and the portal with it",
  getWorkshopPortalUrl("saltline") === `https://saltline.${PLATFORM_DOMAIN}/portal`,
  getWorkshopPortalUrl("saltline"));
check("two chapters never share one",
  getWorkshopJoinUrl("saltline") !== getWorkshopJoinUrl(SITE_CHAPTER_SLUG));
check("the site chapter keeps its old address, which is already on posters",
  getWorkshopJoinUrl(SITE_CHAPTER_SLUG) ===
    `https://${chapterWorkshopHost(SITE_CHAPTER_SLUG)}`,
  getWorkshopJoinUrl(SITE_CHAPTER_SLUG));

console.log("\nThe header the proxy sets");
check("it is lowercase, as headers are compared",
  CHAPTER_SLUG_HEADER === CHAPTER_SLUG_HEADER.toLowerCase());
check("it is namespaced", CHAPTER_SLUG_HEADER.startsWith("x-"));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
