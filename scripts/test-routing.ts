/**
 * Every route, on every host, lands somewhere that exists.
 *
 * Three bugs in this app have had exactly one shape: the proxy rewrote a
 * path into a segment that has no such route, and the visitor got the site's
 * own 404 -- once inside an iframe, where it looked like the feature itself
 * was broken. /sign-in, /my-profile and /api/export/booklet, in that order.
 *
 * Each was fixed on its own. This checks the whole surface instead: it reads
 * the real route table off the filesystem, asks the real routing rules what
 * each host does with each path, and fails if the answer is a path Next.js
 * could not serve.
 *
 * No database, no network, no session -- which matters, because the bug it
 * is chasing only shows up for somebody signed in, and that is exactly who
 * nobody tests as.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { crmHostAction } from "../src/lib/crm-host";
import { toPlatformPath } from "../src/lib/chapter-host";
import { decideChapter } from "../src/lib/member-access";
import { roundNumberFor, stagesFor } from "../src/lib/workshop/config";
import { isWorkshopPath, toWorkshopPath } from "../src/lib/workshop";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

/** Every route Next.js will serve, as path patterns. */
function routePatterns(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      // Route groups such as (app) do not appear in the URL.
      const segment = entry.startsWith("(") && entry.endsWith(")") ? "" : `/${entry}`;
      out.push(...routePatterns(full, `${prefix}${segment}`));
      continue;
    }
    if (/^(page|route)\.tsx?$/.test(entry)) out.push(prefix === "" ? "/" : prefix);
  }
  return out;
}

const PATTERNS = routePatterns("src/app").sort();

/** Does a concrete path match a route pattern, with Next's segment rules? */
function matches(pattern: string, path: string): boolean {
  const p = pattern.split("/").filter(Boolean);
  const q = path.split("/").filter(Boolean);

  for (let i = 0; i < p.length; i++) {
    const segment = p[i]!;
    // [[...rest]] is optional and swallows everything after it.
    if (segment.startsWith("[[...")) return true;
    // [...rest] needs at least one segment and swallows the rest.
    if (segment.startsWith("[...")) return q.length > i;
    if (q[i] === undefined) return false;
    if (segment.startsWith("[")) continue;
    if (segment !== q[i]) return false;
  }
  return q.length === p.length;
}

function exists(path: string): boolean {
  return PATTERNS.some((pattern) => matches(pattern, path));
}

/** A real example of each route, with any dynamic segment filled in. */
function exampleFor(pattern: string): string {
  const filled = pattern
    .split("/")
    .map((segment) =>
      segment.startsWith("[[...")
        ? "example"
        : segment.startsWith("[...")
          ? "example"
          : segment.startsWith("[")
            ? "example"
            : segment,
    )
    .join("/");
  return filled === "" ? "/" : filled;
}

/** Internal hrefs rendered by components in a directory. */
function internalLinks(dir: string): string[] {
  const found = new Set<string>();
  const walk = (at: string) => {
    for (const entry of readdirSync(at)) {
      const full = join(at, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (!/\.tsx?$/.test(entry)) continue;
      const source = readFileSync(full, "utf8");
      for (const match of source.matchAll(/href=["`](\/[^"`?#${}]*)/g)) {
        found.add(match[1]!.replace(/\/$/, "") || "/");
      }
    }
  };
  walk(dir);
  return [...found].sort();
}

function main() {
  console.log(`Route table: ${PATTERNS.length} routes\n`);
  check("the table was actually read", PATTERNS.length > 20, `${PATTERNS.length}`);
  check("and it contains the ones this is about",
    exists("/api/export/booklet") && exists("/exports") && exists("/crm"));
  check("a path with no route is reported missing",
    !exists("/crm/api/export/booklet") && !exists("/nonsense/at/all"));

  console.log("\nThe CRM host sends every path it is asked for somewhere real");
  // Scoped to what this host is actually asked for. A marketing page such
  // as /trades 404s here and should: it is reached on the website, and the
  // CRM links out to it by absolute URL. The links are checked below, so a
  // CRM page that starts pointing at one would be caught there.
  const crmPaths = new Set<string>();
  for (const pattern of PATTERNS) {
    const path = exampleFor(pattern);
    if (path.startsWith("/crm")) {
      crmPaths.add(path);
      crmPaths.add(path.replace(/^\/crm/, "") || "/");
    }
    if (path.startsWith("/api")) crmPaths.add(path);
  }
  for (const path of ["/my-profile", "/sign-in", "/sign-up", "/exports",
    "/members", "/settings", "/pages", "/enquiries"]) {
    crmPaths.add(path);
  }

  let crmBad = 0;
  for (const asked of [...crmPaths].sort()) {
    const action = crmHostAction(asked, true);
    const landed =
      action.kind === "crm" || action.kind === "reminder" ? action.target : asked;
    if (!exists(landed)) {
      check(`${asked} -> ${landed}`, false, `(${action.kind}) no such route`);
      crmBad++;
    }
  }
  check(`every one of the ${crmPaths.size} paths resolves`, crmBad === 0);

  console.log("\nEvery link the CRM renders resolves on the host it is on");
  // The sidebar now links out to the website's admin. If one of those were
  // wrong it would 404 for a signed-in admin and nobody else -- the exact
  // blind spot the three bugs lived in.
  let linkBad = 0;
  const links = internalLinks("src/components/crm");
  for (const href of links) {
    const action = crmHostAction(href, true);
    const landed =
      action.kind === "crm" || action.kind === "reminder" ? action.target : href;
    if (!exists(landed)) {
      check(`link ${href} -> ${landed}`, false, "no such route");
      linkBad++;
    }
  }
  check(`all ${links.length} links in the CRM resolve`, linkBad === 0);

  console.log("\nThe workshop host sends every path somewhere that exists");
  let workshopBad = 0;
  for (const pattern of PATTERNS) {
    const path = exampleFor(pattern);
    const landed = isWorkshopPath(path) ? path : toWorkshopPath(path);
    // Only paths a workshop visitor would actually ask for: the host serves
    // its own app, and the rest are reached on their own hosts.
    if (!path.startsWith("/workshop")) continue;
    if (!exists(landed)) {
      check(`${path} -> ${landed}`, false, "no such route");
      workshopBad++;
    }
  }
  check("every workshop path resolves to a real route", workshopBad === 0);

  console.log("\nThe admin host sends every path somewhere that exists");
  let platformBad = 0;
  for (const pattern of PATTERNS.filter((p) => p.startsWith("/platform"))) {
    const path = exampleFor(pattern);
    for (const asked of new Set([path, path.replace(/^\/platform/, "") || "/"])) {
      const landed = toPlatformPath(asked);
      if (!exists(landed)) {
        check(`${asked} -> ${landed}`, false, "no such route");
        platformBad++;
      }
    }
  }
  check("every admin-host path resolves to a real route", platformBad === 0);

  console.log("\nThe three that actually broke");
  // Written out by name, so a regression says which one came back.
  check("/sign-in is not rewritten under /crm",
    crmHostAction("/sign-in", true).kind === "public-passthrough");
  check("/my-profile is not rewritten under /crm",
    crmHostAction("/my-profile", true).kind === "member");
  check("/api/export/booklet is not rewritten under /crm",
    crmHostAction("/api/export/booklet", true).kind === "api");
  check("/api/upload/file is not rewritten under /platform",
    toPlatformPath("/api/upload/file") === "/platform/api/upload/file" &&
    exists("/api/upload/file"));

  // ---- Which chapter a CRM request is for -------------------------------
  // The host decides, not the signed-in member. That sentence has been got
  // wrong twice in production: first the member decided it outright, then
  // the right chapter was returned beside a member still carrying the wrong
  // one -- and every CRM page reads the member's. Both showed one chapter's
  // pipeline at another chapter's address.
  console.log("\nThe host decides which chapter a CRM request is for");
  const DABBERS = "chapter-dabbers";
  const SALTLINE = "chapter-saltline";

  const ownAddress = decideChapter({
    requestedId: DABBERS,
    memberChapterId: DABBERS,
    memberActive: true,
    isPlatformAdmin: false,
  });
  check("a member on their own address gets their chapter",
    ownAddress.kind === "use" && ownAddress.chapterId === DABBERS);
  check("and is not treated as a platform admin",
    ownAddress.kind === "use" && ownAddress.platformAdmin === false);

  const wrongAddress = decideChapter({
    requestedId: SALTLINE,
    memberChapterId: DABBERS,
    memberActive: true,
    isPlatformAdmin: false,
  });
  check("a member on another chapter's address is sent to their own",
    wrongAddress.kind === "theirs", wrongAddress.kind);

  const superAdmin = decideChapter({
    requestedId: SALTLINE,
    memberChapterId: DABBERS,
    memberActive: true,
    isPlatformAdmin: true,
  });
  check("a platform admin gets the chapter the ADDRESS names",
    superAdmin.kind === "use" && superAdmin.chapterId === SALTLINE,
    JSON.stringify(superAdmin));
  check("never the one their own member row belongs to",
    !(superAdmin.kind === "use" && superAdmin.chapterId === DABBERS));
  check("and is flagged as one, so admin-only pages open",
    superAdmin.kind === "use" && superAdmin.platformAdmin === true);

  check("an inactive member gets in nowhere, platform admin or not",
    decideChapter({
      requestedId: SALTLINE,
      memberChapterId: DABBERS,
      memberActive: false,
      isPlatformAdmin: true,
    }).kind === "no-member");
  check("nor does somebody with no member row",
    decideChapter({
      requestedId: SALTLINE,
      memberChapterId: null,
      memberActive: false,
      isPlatformAdmin: true,
    }).kind === "no-member");

  // ---- The stages a night walks through -----------------------------------
  // A chapter with no power teams ran TWO rounds in a rehearsal. Its buttons
  // were right: the admin panel knew to skip round one. The board's arrow
  // keys were a second copy of the same list that did not -- and the arrow
  // key is how the night is actually driven, because nobody stands at the
  // projector tapping a panel on their phone. One list now, in config, so
  // the two cannot disagree again.
  console.log("\nThe stages a night walks through");
  const withTeams = stagesFor(true);
  const without = stagesFor(false);

  check("with power teams, two rounds and a break",
    withTeams.includes("round1") && withTeams.includes("break"),
    withTeams.join(" "));
  check("without, no round 1", !without.includes("round1"), without.join(" "));
  check("and no break between rounds", !without.includes("break"),
    without.join(" "));
  check("but still the open round, which IS the single extended one",
    without.includes("round2"));
  check("both end on the closing slides",
    withTeams[withTeams.length - 1] === "slide2" &&
      without[without.length - 1] === "slide2");
  check("both start waiting", withTeams[0] === "waiting" && without[0] === "waiting");
  // Walking forward from waiting is what the arrow key does.
  check("one press from waiting opens the round, not round 1",
    without[without.indexOf("waiting") + 1] === "round2",
    String(without[without.indexOf("waiting") + 1]));
  check("with teams, one press starts round 1",
    withTeams[withTeams.indexOf("waiting") + 1] === "round1");

  // The real bug was two copies of this list. Nothing stops a third being
  // written, but a test that reads the components catches it.
  const boardSource = readFileSync("src/components/workshop/board.tsx", "utf8");
  const panelSource = readFileSync(
    "src/components/workshop/admin-panel.tsx",
    "utf8",
  );
  const writesItsOwn = (text: string) =>
    /\[\s*"waiting",\s*"round1",/.test(text);
  check("the board does not keep its own copy of the sequence",
    !writesItsOwn(boardSource));
  check("nor does the admin panel", !writesItsOwn(panelSource));
  check("and both ask config for it",
    boardSource.includes("stagesFor(") && panelSource.includes("stagesFor("));
  // Both arguments, not just the first. Asking only about power teams would
  // give a chapter that collects its own seats a walk with no collecting
  // round in it -- buttons for a night the projector refuses to run.
  check("and both pass the whole shape of the night, not half of it",
    boardSource.includes("stagesFor(powerTeams, categoryRound)") &&
      panelSource.includes("stagesFor(powerTeams, categoryRound)"));

  // The third round, and the numbering that moves with it.
  const three = stagesFor(true, true);
  check("a chapter that collects its own seats walks three rounds",
    three.join(" ") ===
      "waiting categories seatsReady round1 break round2 ended slide1 slide2",
    three.join(" "));
  check("and the collecting round pauses on the list the room just made",
    three[three.indexOf("categories") + 1] === "seatsReady");
  check("with no stage twice, or the arrow keys cannot walk it",
    new Set(three).size === three.length);
  check("the own-team round is called round 2 when it is the second one",
    roundNumberFor("round1", { powerTeams: true, categoryRound: true }) === 2);
  check("and round 1 when it is the first",
    roundNumberFor("round1", { powerTeams: true, categoryRound: false }) === 1);

  // ---- Hooks only run on the client -------------------------------------
  // A fourth bug of its own shape. Two presentational components were given
  // a hook that reads the chapter's name, and neither carried "use client".
  // Nothing catches that: tsc is happy, eslint is happy, the production
  // build succeeds -- it throws on the first render, and it took both
  // chapters' workshops down. So the rule gets checked the only way it can
  // be, by reading the files.
  console.log("\nA component that uses a hook says so");
  const HOOK =
    /\buse(State|Effect|LayoutEffect|Context|Transition|Memo|Callback|Ref|Reducer|ReducedMotion|Router|SearchParams|Pathname|ChapterName|ChapterTeams|PowerTeams|SeatLabel|SeatCategories|Leaderboard|CategoryRound|NightShape|SessionTeams|Snapshot|StoredIdentity|BoardKeys)\s*\(/;

  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) return walk(full);
      return full.endsWith(".tsx") || full.endsWith(".ts") ? [full] : [];
    });
  }

  const offenders = [...walk("src/components"), ...walk("src/app")].filter(
    (file) => {
      const text = readFileSync(file, "utf8");
      if (!HOOK.test(text)) return false;
      // The directive has to be the first thing in the file, before imports.
      return !/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(
        text,
      );
    },
  );
  check("no server component calls a hook", offenders.length === 0,
    offenders.join(", "));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main();
