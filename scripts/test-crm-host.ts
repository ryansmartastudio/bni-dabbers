/**
 * The host helpers, which decide what the CRM subdomain serves and what it
 * lets through without a sign-in. Pure functions, no database.
 */
import {
  CRM_HOST,
  chapterCrmSignUpUrl,
  isCrmAuthPassthroughPath,
  isCrmMemberPassthroughPath,
  chapterCrmUrl,
  isCrmAdminPath,
  isCrmHost,
  isCrmPath,
  isCrmReminderPath,
  isCrmSiteAdminPath,
  crmHostAction,
  toCrmPath,
} from "../src/lib/crm-host";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

console.log("Which host is the CRM");
check("the CRM host matches", isCrmHost(CRM_HOST));
check("a port does not confuse it", isCrmHost(`${CRM_HOST}:443`));
check("case does not matter", isCrmHost(CRM_HOST.toUpperCase()));
check("the main site is not the CRM", !isCrmHost("www.bnidabbers.co.uk"));
check("the apex is not the CRM", !isCrmHost("bnidabbers.co.uk"));
check("the workshop is not the CRM", !isCrmHost("visitorworkshop.bnidabbers.co.uk"));
check("a lookalike suffix is not the CRM", !isCrmHost("evilcrm.bnidabbers.co.uk"));
check("somebody else's host is not the CRM", !isCrmHost("crm.bnidabbers.co.uk.attacker.test"));
check("nothing is not the CRM", !isCrmHost(null) && !isCrmHost("") && !isCrmHost(undefined));

console.log("\nWhere a path lands");
check("root becomes the board", toCrmPath("/") === "/crm");
check("a bare path is prefixed", toCrmPath("/reports") === "/crm/reports");
check("a visitor page is prefixed", toCrmPath("/visitor/abc") === "/crm/visitor/abc");
check("an already-prefixed path is left alone", toCrmPath("/crm") === "/crm");
check("and so is a deeper one", toCrmPath("/crm/visitor/abc") === "/crm/visitor/abc");
check("prefixing is not fooled by a lookalike",
  toCrmPath("/crmsomething") === "/crm/crmsomething", toCrmPath("/crmsomething"));
check("isCrmPath is not fooled either", !isCrmPath("/crmsomething"));

console.log("\nWhat is public");
check("a reminder link is public", isCrmReminderPath("/crm/r/abc/yes"));
check("so is the no page", isCrmReminderPath("/crm/r/abc/no"));
check("the board is not", !isCrmReminderPath("/crm"));
check("reports are not", !isCrmReminderPath("/crm/reports"));
check("a visitor page is not", !isCrmReminderPath("/crm/visitor/abc"));
// The carve-out is a prefix match, so anything that merely starts with the
// letters must not slip through it.
check("a lookalike segment is not public", !isCrmReminderPath("/crm/reports/r/abc"));
check("the bare /crm/r is not public", !isCrmReminderPath("/crm/r"));

console.log("\nWhat needs an admin");
check("reports need admin", isCrmAdminPath("/crm/reports"));
check("and anything under them", isCrmAdminPath("/crm/reports/export"));
check("the board does not", !isCrmAdminPath("/crm"));
check("a visitor page does not", !isCrmAdminPath("/crm/visitor/abc"));
check("reminder links do not", !isCrmAdminPath("/crm/r/abc/yes"));
check("a lookalike does not slip in", !isCrmAdminPath("/crm/reportsomething"));

console.log("\nLinks that go in emails");
// Every one of these is built from a CHAPTER now. The old form took a path
// and nothing else, from one env value naming the first chapter's CRM -- so
// ten members of the second chapter were welcomed to the CRM with three
// links to somebody else's. The slug is required, because a default here is
// precisely what shipped.
const SITE = "dabbers";
check("the root link is the chapter's host",
  chapterCrmUrl(SITE) === `https://${CRM_HOST}`);
check("a reminder link is clean",
  chapterCrmUrl(SITE, "/r/tok/yes") === `https://${CRM_HOST}/r/tok/yes`);
check("a missing slash is added",
  chapterCrmUrl(SITE, "r/tok/no") === `https://${CRM_HOST}/r/tok/no`);
check("no double slash", !chapterCrmUrl(SITE, "/r/tok/yes").includes("co.uk//"));

// The bug, as a test: another chapter's links must not mention this one.
const other = chapterCrmUrl("saltline", "/r/tok/yes");
check("another chapter's link is on ITS OWN host",
  other.startsWith("https://saltline-crm."), other);
check("and nowhere in it does the first chapter appear",
  !other.includes("bnidabbers"), other);
check("its toolkit link too",
  !chapterCrmUrl("saltline", "/toolkit").includes("bnidabbers"));
check("and its sign-up link, which is the one that creates an account",
  !chapterCrmSignUpUrl("saltline").includes("bnidabbers"),
  chapterCrmSignUpUrl("saltline"));
// The first chapter keeps the address that is already in people's inboxes.
check("while the site chapter keeps its original address",
  chapterCrmUrl(SITE).includes(CRM_HOST));
// What an email link resolves to once the proxy has rewritten it.
check("an email link lands on a real route",
  toCrmPath("/r/tok/yes") === "/crm/r/tok/yes" && isCrmReminderPath(toCrmPath("/r/tok/yes")));

console.log("\nClerk's own paths on the CRM host");
// The subdomain rewrites everything under /crm and protects it. Left to that
// rule, /sign-in becomes /crm/sign-in, which needs a member, so the browser is
// sent to /sign-in and round it goes. This is that infinite redirect.
check("the sign-in page serves itself", isCrmAuthPassthroughPath("/sign-in"));
check("and its catch-all segments", isCrmAuthPassthroughPath("/sign-in/factor-two"));
check("the sign-up page too", isCrmAuthPassthroughPath("/sign-up"));
check("and its catch-all segments", isCrmAuthPassthroughPath("/sign-up/verify-email-address"));
check("the frontend-API proxy is untouched", isCrmAuthPassthroughPath("/__clerk/v1/client"));
check("including its root", isCrmAuthPassthroughPath("/__clerk"));
// If any of these became a passthrough the CRM would be readable signed out.
check("the board is NOT a passthrough", !isCrmAuthPassthroughPath("/"));
check("the toolkit is NOT a passthrough", !isCrmAuthPassthroughPath("/toolkit"));
check("reports are NOT a passthrough", !isCrmAuthPassthroughPath("/reports"));
check("a visitor page is NOT a passthrough", !isCrmAuthPassthroughPath("/visitor/abc"));
check("a lookalike is NOT a passthrough", !isCrmAuthPassthroughPath("/sign-in-now"));
check("nor is a nested lookalike", !isCrmAuthPassthroughPath("/crm/sign-in"));
check("nor is a clerk lookalike", !isCrmAuthPassthroughPath("/__clerkish/x"));

// The whole loop in one assertion: what the proxy would have done before.
check("without the exemption, sign-in needs a sign-in",
  toCrmPath("/sign-in") === "/crm/sign-in" && !isCrmReminderPath(toCrmPath("/sign-in")));
check("with it, sign-in is never rewritten", isCrmAuthPassthroughPath("/sign-in"));

console.log("\nMember access is admin-only on both hosts");
// This page can email the whole chapter, so it gets the same gate as the
// reports rather than relying on the page guard alone.
check("member access needs admin", isCrmAdminPath("/crm/members"));
check("and anything under it", isCrmAdminPath("/crm/members/anything"));
check("reports still need admin", isCrmAdminPath("/crm/reports"));
check("the board does not", !isCrmAdminPath("/crm"));
check("the toolkit does not", !isCrmAdminPath("/crm/toolkit"));
check("import does not", !isCrmAdminPath("/crm/import"));
check("the archive does not", !isCrmAdminPath("/crm/archive"));
check("a visitor page does not", !isCrmAdminPath("/crm/visitor/abc"));
// The subdomain rewrites first, so the check must see the rewritten path.
check("the subdomain path maps onto the admin rule",
  isCrmAdminPath(toCrmPath("/members")) && isCrmAdminPath(toCrmPath("/reports")));
check("a lookalike is not admin-gated into existence",
  !isCrmAdminPath("/crm/membership"));

console.log("\nThe holding page has to be reachable on this host");
// requireChapterMember() sends anyone it cannot match to /my-profile, which
// is exactly what happens when somebody signs up with a personal address.
// Rewritten under /crm that is a 404, so the likeliest mistake a new member
// can make used to end at a dead page instead of the screen explaining it.
check("/my-profile serves itself", isCrmMemberPassthroughPath("/my-profile"));
check("and anything under it", isCrmMemberPassthroughPath("/my-profile/edit"));
check("it is NOT one of the public auth paths",
  !isCrmAuthPassthroughPath("/my-profile"));
check("the board is not a member passthrough",
  !isCrmMemberPassthroughPath("/"));
check("nor the toolkit", !isCrmMemberPassthroughPath("/toolkit"));
check("nor a lookalike", !isCrmMemberPassthroughPath("/my-profiles"));
check("without it, the holding page is a 404 route",
  toCrmPath("/my-profile") === "/crm/my-profile");

console.log("\nWhere a brand-new member is sent");
const signUp = chapterCrmSignUpUrl(SITE);
// Pointing at the board bounces somebody with no account to /sign-in, which
// asks for a password they have never set. That is where Harry stopped.
check("it is the sign-up page, not the board", signUp.includes("/sign-up"));
check("it is not the sign-in page", !signUp.includes("/sign-in"));
check("it is on the CRM host", signUp.startsWith(`https://${CRM_HOST}/`));
check("it carries a redirect back", signUp.includes("redirect_url="));
check("the redirect is relative, so it cannot point elsewhere",
  signUp.endsWith("redirect_url=%2F"), signUp);
check("sign-up itself is never rewritten under /crm",
  isCrmAuthPassthroughPath("/sign-up"));

console.log("\nThe website's admin, served on the CRM host too");
// After Clerk's primary domain moves, the website cannot sign anybody in,
// so this becomes the only place these pages work.
for (const path of ["/settings", "/pages", "/enquiries", "/exports", "/members"]) {
  check(`${path.padEnd(12)} is served here`, isCrmSiteAdminPath(path));
}
check("and so are their child paths",
  isCrmSiteAdminPath("/members/abc/edit") && isCrmSiteAdminPath("/pages/new"));
// Lookalikes must not slip through: these paths are passed straight to the
// route rather than rewritten under /crm, so a loose match serves the wrong
// page entirely.
check("a lookalike does not", !isCrmSiteAdminPath("/settings-export"));
check("nor does another lookalike", !isCrmSiteAdminPath("/membersomething"));
check("the CRM's own paths are not in this set", !isCrmSiteAdminPath("/crm"));
check("nor is the member's own profile",
  !isCrmSiteAdminPath("/my-profile"));
check("nor the site's public pages",
  !isCrmSiteAdminPath("/") && !isCrmSiteAdminPath("/directory"));

console.log("\nWhat the CRM host does with a path, in order");
// The ORDER is where every routing bug in this app has been: /sign-in
// rewritten under /crm was an infinite redirect, /my-profile was a 404,
// and /api/export/booklet was a 404 rendered inside the meeting sheet's
// own preview iframe. One rule missing from a sequence nothing tested.
const act = (path: string, site = true) => crmHostAction(path, site).kind;

check("sign-in is served as it is, before anything else",
  act("/sign-in") === "public-passthrough");
check("so is sign-up", act("/sign-up") === "public-passthrough");
check("and Clerk's proxy path", act("/__clerk/foo") === "public-passthrough");
check("an API route is served where it is",
  act("/api/export/booklet") === "api", act("/api/export/booklet"));
check("and so is an upload", act("/api/upload/file") === "api");
check("the website's admin is served here on its own chapter",
  act("/exports") === "site-admin" && act("/settings") === "site-admin");
check("but not on anybody else's chapter",
  act("/exports", false) === "crm" && act("/settings", false) === "crm");
check("a member's own profile is served as it is",
  act("/my-profile") === "member");
check("a reminder link needs no session",
  act("/r/abc123") === "reminder" && act("/crm/r/abc123") === "reminder");
check("everything else is rewritten under /crm",
  act("/") === "crm" && act("/visitor/abc") === "crm");
check("the root becomes the board",
  (() => {
    const action = crmHostAction("/", true);
    return action.kind === "crm" && action.target === "/crm";
  })());
check("reports still need the admin gate",
  (() => {
    const action = crmHostAction("/reports", true);
    return action.kind === "crm" && action.adminOnly;
  })());
check("the board does not",
  (() => {
    const action = crmHostAction("/", true);
    return action.kind === "crm" && !action.adminOnly;
  })());
// The ordering trap in miniature: /api/... would be moved by toCrmPath, so
// it has to be caught before the rewrite gets a chance.
check("an API path would otherwise have been rewritten",
  toCrmPath("/api/export/booklet") === "/crm/api/export/booklet");

console.log("\nAPI routes are not part of any one area");
// Rewriting them the way pages are rewritten sent /api/export/booklet to
// /crm/api/export/booklet, which does not exist -- so the meeting sheet
// preview rendered the site's own 404 inside its iframe.
check("an API route is not a site-admin path",
  !isCrmSiteAdminPath("/api/export/booklet"));
check("nor is it rewritten by toCrmPath without being noticed",
  toCrmPath("/api/export/booklet") === "/crm/api/export/booklet");
// That last line is the bug, written down: toCrmPath WOULD move it, so the
// proxy has to catch API paths before it gets the chance.

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
