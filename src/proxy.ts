import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import {
  NextRequest,
  NextResponse,
  type NextFetchEvent,
} from "next/server";
import {
  AUTH_ON_PLATFORM_DOMAIN,
  PLATFORM_DOMAIN,
  CHAPTER_AREA_HEADER,
  CHAPTER_SLUG_HEADER,
  SITE_CHAPTER_SLUG,
  isLegacyCrmHost,
  platformHost,
  routeForHost,
  siteAppHost,
  toPlatformPath,
  type HostRoute,
} from "@/lib/chapter-host";
import { isClerkProxyEnabled } from "@/lib/clerk-config";
import {
  CRM_NOINDEX,
  isCrmAdminPath,
  isCrmAuthPassthroughPath,
  isCrmMemberPassthroughPath,
  isCrmReminderPath,
  isCrmSiteAdminPath,
  toCrmPath,
} from "@/lib/crm-host";
import {
  WORKSHOP_NOINDEX,
  isWorkshopPath,
  toWorkshopPath,
} from "@/lib/workshop";

const isAdminRoute = createRouteMatcher([
  "/crm/reports(.*)",
  "/members/new(.*)",
  "/members/(.*)/edit(.*)",
  "/settings(.*)",
  "/pages(.*)",
  "/enquiries(.*)",
]);

/**
 * The one-tap reminder links, which must work from an email without signing
 * in. The token in the path is the credential: it is single-purpose, expires,
 * and only its hash is stored. Listed before the protected matcher below so
 * the exception is impossible to miss when editing that list.
 */
const isReminderLink = createRouteMatcher(["/crm/r/(.*)"]);

const isProtectedRoute = createRouteMatcher([
  // The CRM holds visitors' names, numbers and emails — other people's
  // personal data — so it is members-only. Note it must stay on the main
  // domain: handleWorkshopRequest() returns early below, before
  // auth.protect() is ever reached, so anything served on the workshop host
  // is public by construction. /crm/r/... is the one exception, carved out
  // above rather than by narrowing this pattern, so a new /crm page is
  // protected by default.
  "/crm(.*)",
  // The platform area is reachable on the main domain too, as the fallback
  // if DNS for the admin host misbehaves. It must be protected there as well.
  "/platform(.*)",
  "/members(.*)",
  "/exports(.*)",
  "/settings(.*)",
  "/my-profile(.*)",
  "/pages(.*)",
  "/enquiries(.*)",
]);

const WORKSHOP_ROBOTS_TXT = "User-agent: *\nDisallow: /\n";

/** The chapter admin area, which moves to its own host rather than the CRM. */
function isPlatformPathname(pathname: string): boolean {
  return pathname === "/platform" || pathname.startsWith("/platform/");
}

/**
 * Tells the page which chapter the host resolved to.
 *
 * Set on every request this file handles and DELETED on every other one. A
 * browser can send whatever headers it likes, so without that delete, posting
 * `x-chapter-slug: someone-else` at the marketing site would be enough to
 * read another chapter's data. Trust comes from the hostname, never from the
 * request.
 */
function chapterHeaders(req: NextRequest, slug: string | null, area?: string) {
  const headers = new Headers(req.headers);
  headers.delete(CHAPTER_SLUG_HEADER);
  headers.delete(CHAPTER_AREA_HEADER);
  if (slug) {
    headers.set(CHAPTER_SLUG_HEADER, slug);
    if (area) headers.set(CHAPTER_AREA_HEADER, area);
  }
  return { request: { headers } };
}

/**
 * Serves the visitor workshop from its own subdomain and keeps it out of search.
 *
 * Returns a response when the request belongs to the workshop, otherwise `null`
 * so the normal site (including Clerk route protection) handles it.
 */
function handleWorkshopRequest(
  req: NextRequest,
  route: HostRoute,
): NextResponse | null {
  const onWorkshopHost = route.kind === "chapter" && route.area === "workshop";
  const { pathname } = req.nextUrl;

  if (!onWorkshopHost && !isWorkshopPath(pathname)) {
    return null;
  }

  // On the main domain's /workshop fallback there is no chapter in the host,
  // so it serves this deployment's own chapter -- which is what that fallback
  // has always meant.
  const slug = onWorkshopHost && route.kind === "chapter"
    ? route.slug
    : SITE_CHAPTER_SLUG;
  const forward = chapterHeaders(req, slug, "workshop");

  // Clerk's optional frontend-API proxy must keep working untouched.
  if (pathname.startsWith("/__clerk/")) {
    return null;
  }

  // The subdomain gets its own robots.txt, not the main site's.
  if (onWorkshopHost && pathname === "/robots.txt") {
    return new NextResponse(WORKSHOP_ROBOTS_TXT, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "x-robots-tag": WORKSHOP_NOINDEX,
      },
    });
  }

  let response: NextResponse;
  if (onWorkshopHost && !isWorkshopPath(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = toWorkshopPath(pathname);
    response = NextResponse.rewrite(url, forward);
  } else {
    response = NextResponse.next(forward);
  }

  response.headers.set("x-robots-tag", WORKSHOP_NOINDEX);
  return response;
}

/**
 * Does Clerk serve this host?
 *
 * Once the primary domain moves, Clerk serves the product domain and nothing
 * else. Running its middleware on the old domain is not merely pointless --
 * a browser that signed in there still holds a __client_uat cookie, so Clerk
 * sees "there should be a session here", starts a handshake against the new
 * Frontend API, and that API rejects the redirect because the old domain is
 * not one of its allowed origins. The visitor gets a JSON error instead of a
 * page, on a host that is supposed to be public by construction.
 *
 * So Clerk only runs where Clerk lives. Nothing on the old domain needs a
 * session any more: its private paths redirect to the product domain before
 * any of this, and the rest is a public website.
 */
function clerkServesHost(host: string | null | undefined): boolean {
  if (!AUTH_ON_PLATFORM_DOMAIN) return true;
  const normalised = (host ?? "").trim().toLowerCase().split(":")[0] ?? "";
  return (
    normalised === PLATFORM_DOMAIN ||
    normalised.endsWith(`.${PLATFORM_DOMAIN}`)
  );
}

const withClerk = clerkMiddleware(
  async (auth, req) => {
    const route = routeForHost(req.headers.get("host"));

    // The old CRM address is on the website's domain, which stops being able
    // to sign anybody in once Clerk moves. It is on a printed poster and in
    // members' inboxes, so it keeps working -- by sending people to where the
    // CRM now answers.
    if (AUTH_ON_PLATFORM_DOMAIN && isLegacyCrmHost(req.headers.get("host"))) {
      const url = new URL(req.url);
      url.host = siteAppHost();
      url.protocol = "https:";
      url.port = "";
      return NextResponse.redirect(url, 307);
    }

    const workshopResponse = handleWorkshopRequest(req, route);
    if (workshopResponse) {
      return workshopResponse;
    }

    // The CRM subdomain. Unlike the workshop above, this does NOT return
    // before auth: the CRM holds other people's names, numbers and emails, so
    // the rewrite happens here, after protection, and the decision is made on
    // the rewritten path. Anything on this host that is not a reminder link
    // needs a signed-in member, so a route added later is private by default.
    if (route.kind === "chapter" && route.area === "crm") {
      const forward = chapterHeaders(req, route.slug, "crm");
      // Clerk's own pages and its frontend-API proxy serve themselves on this
      // host. Rewriting them under /crm makes the sign-in page require a
      // sign-in, which is an infinite redirect.
      if (isCrmAuthPassthroughPath(req.nextUrl.pathname)) {
        const passthrough = NextResponse.next(forward);
        passthrough.headers.set("x-robots-tag", CRM_NOINDEX);
        return passthrough;
      }

      // The marketing site's own admin, served here as well as there. After
      // Clerk's primary domain moves, the website cannot sign anybody in, so
      // this becomes the only place these pages work. Only on this
      // deployment's own chapter: nobody else has a website to administer.
      if (
        route.slug === SITE_CHAPTER_SLUG &&
        isCrmSiteAdminPath(req.nextUrl.pathname)
      ) {
        await auth.protect();
        const adminPage = NextResponse.next(forward);
        adminPage.headers.set("x-robots-tag", CRM_NOINDEX);
        return adminPage;
      }

      // Member pages that are not under /crm but have to work here, such as
      // the "we don't recognise you" screen at /my-profile. Protected, but
      // served from their own route rather than rewritten into a 404.
      if (isCrmMemberPassthroughPath(req.nextUrl.pathname)) {
        await auth.protect();
        const memberPage = NextResponse.next(forward);
        memberPage.headers.set("x-robots-tag", CRM_NOINDEX);
        return memberPage;
      }

      const target = toCrmPath(req.nextUrl.pathname);

      if (!isCrmReminderPath(target)) {
        await auth.protect();

        // The admin check below this block is never reached on this host,
        // because the branch returns. Reports are chapter-wide figures about
        // who is doing what, so they get the same gate on both hosts.
        if (isCrmAdminPath(target)) {
          const { sessionClaims } = await auth();
          const role = (sessionClaims?.metadata as { role?: string } | undefined)
            ?.role;
          if (role !== "admin") {
            return Response.redirect(new URL("/", req.url));
          }
        }
      }

      let response: NextResponse;
      if (target === req.nextUrl.pathname) {
        response = NextResponse.next(forward);
      } else {
        const url = req.nextUrl.clone();
        url.pathname = target;
        response = NextResponse.rewrite(url, forward);
      }

      response.headers.set("x-robots-tag", CRM_NOINDEX);
      return response;
    }

    // The platform admin area, where chapters are created. Protected like
    // the CRM and then checked again on the page: the middleware can only ask
    // "is anybody signed in", and the answer that matters -- "is this one of
    // the two people who may create chapters" -- needs a database read and a
    // Clerk-verified email, which is the page's job.
    if (route.kind === "platform") {
      const forward = chapterHeaders(req, null);

      if (isCrmAuthPassthroughPath(req.nextUrl.pathname)) {
        const passthrough = NextResponse.next(forward);
        passthrough.headers.set("x-robots-tag", CRM_NOINDEX);
        return passthrough;
      }

      await auth.protect();

      const target = toPlatformPath(req.nextUrl.pathname);
      let response: NextResponse;
      if (target === req.nextUrl.pathname) {
        response = NextResponse.next(forward);
      } else {
        const url = req.nextUrl.clone();
        url.pathname = target;
        response = NextResponse.rewrite(url, forward);
      }
      response.headers.set("x-robots-tag", CRM_NOINDEX);
      return response;
    }

    // Everything that needs a password has moved to the product domain, so
    // send it there rather than trying to authenticate on a domain Clerk no
    // longer serves. Reminder links are left alone: they carry their own
    // token, work without a session, and are already in people's inboxes.
    if (
      AUTH_ON_PLATFORM_DOMAIN &&
      isProtectedRoute(req) &&
      !isReminderLink(req)
    ) {
      const url = new URL(req.url);
      url.host = isPlatformPathname(req.nextUrl.pathname)
        ? platformHost()
        : siteAppHost();
      url.protocol = "https:";
      url.port = "";
      return NextResponse.redirect(url, 307);
    }

    if (isProtectedRoute(req) && !isReminderLink(req)) {
      await auth.protect();
    }

    if (isAdminRoute(req)) {
      const { sessionClaims } = await auth();
      const role = (sessionClaims?.metadata as { role?: string } | undefined)
        ?.role;
      if (role !== "admin") {
        return Response.redirect(new URL("/members", req.url));
      }
    }

    // Everything else is this deployment's own site, including the /crm
    // fallback that reminder emails still point at. Returned explicitly
    // rather than falling through, because this is what strips a chapter
    // header somebody tried to send us.
    return NextResponse.next(chapterHeaders(req, SITE_CHAPTER_SLUG, "site"));
  },
  {
    frontendApiProxy: {
      enabled: isClerkProxyEnabled(),
    },
  },
);

/**
 * Clerk cookies left behind on a domain Clerk no longer serves.
 *
 * A browser that signed in on the old domain still holds __client_uat there.
 * Clerk's middleware reads it, concludes "there should be a session here",
 * and starts a handshake against the new Frontend API -- which rejects it,
 * because the old domain is not one of its allowed origins. The visitor gets
 * a JSON error instead of a page, on hosts that are meant to be public.
 *
 * Clerk still has to run: the site header calls auth() on every page, so
 * skipping the middleware entirely turns every one of them into a 500. So
 * the cookies are stripped from the request before Clerk sees it -- it then
 * reads a plainly signed-out request and gets on with it -- and expired on
 * the response, so the browser stops sending them at all.
 */
const STALE_CLERK_COOKIES = [
  "__client_uat",
  "__session",
  "__clerk_db_jwt",
  "__client",
];

function isStaleClerkCookie(name: string): boolean {
  return STALE_CLERK_COOKIES.some(
    (stale) => name === stale || name.startsWith(`${stale}_`),
  );
}

function stripStaleClerkCookies(req: NextRequest): NextRequest {
  const cookie = req.headers.get("cookie");
  if (!cookie) return req;

  const kept = cookie
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "" && !isStaleClerkCookie(part.split("=")[0] ?? ""));

  if (kept.length === cookie.split(";").filter((p) => p.trim() !== "").length) {
    return req;
  }

  const headers = new Headers(req.headers);
  if (kept.length > 0) headers.set("cookie", kept.join("; "));
  else headers.delete("cookie");
  return new NextRequest(req, { headers });
}

function expireStaleClerkCookies(req: NextRequest, response: Response): Response {
  const cookie = req.headers.get("cookie");
  if (!cookie) return response;

  for (const part of cookie.split(";")) {
    const name = part.trim().split("=")[0] ?? "";
    if (!isStaleClerkCookie(name)) continue;
    // Both scopes: Clerk sets some on the apex and some on the exact host.
    response.headers.append(
      "set-cookie",
      `${name}=; Path=/; Max-Age=0; SameSite=Lax`,
    );
  }
  return response;
}

export default async function proxy(req: NextRequest, event: NextFetchEvent) {
  if (clerkServesHost(req.headers.get("host"))) {
    return withClerk(req, event);
  }

  // Signing in on a host Clerk does not serve cannot work: the session
  // cookie would have to be set for a domain Clerk no longer owns. A
  // bookmark or an old link lands here, so it is sent on rather than shown
  // a form that can never complete. The workshop is exempt -- nothing under
  // it is a sign-in page, and it is public by construction.
  if (
    isCrmAuthPassthroughPath(req.nextUrl.pathname) &&
    !isWorkshopPath(req.nextUrl.pathname) &&
    !req.nextUrl.pathname.startsWith("/__clerk")
  ) {
    const url = new URL(req.url);
    url.host = siteAppHost();
    url.protocol = "https:";
    url.port = "";
    return NextResponse.redirect(url, 307);
  }

  const cleaned = stripStaleClerkCookies(req);
  const response = await withClerk(cleaned, event);
  return response instanceof Response
    ? expireStaleClerkCookies(req, response)
    : response;
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/(.*)",
  ],
};
