import Link from "next/link";
import { getAuthContext } from "@/lib/auth";
import { isLinkedMember } from "@/lib/member-access";
import { AuthButtons } from "@/components/layout/auth-buttons";
import {
  AUTH_ON_PLATFORM_DOMAIN,
  siteAppHost,
} from "@/lib/chapter-host";
import { MobileNav } from "@/components/layout/mobile-nav";

const navLinks = [
  { href: "/", label: "Home", public: true },
  { href: "/networking-groups", label: "Networking", public: true },
  { href: "/directory", label: "Directory", public: true },
  { href: "/trades", label: "Trades", public: true },
  { href: "/insights", label: "Insights", public: true },
  { href: "/visit", label: "Visit", public: true },
  // linkedMember, not auth: the pipeline needs an active member row, so
  // showing it to a signed-in stranger would only bounce them to /my-profile.
  { href: "/crm", label: "Pipeline", linkedMember: true },
  { href: "/members", label: "Members", auth: true },
  { href: "/my-profile", label: "My profile", linkedMember: true },
  { href: "/exports", label: "Exports", auth: true },
  { href: "/pages", label: "Pages", admin: true },
  { href: "/enquiries", label: "Enquiries", admin: true },
  { href: "/settings", label: "Settings", admin: true },
];

export async function Header() {
  const { isSignedIn, role } = await getAuthContext();
  const linkedMember = isSignedIn ? await isLinkedMember() : false;

  const visibleLinks = navLinks.filter((link) => {
    if (link.public) return true;
    if (link.auth && !isSignedIn) return false;
    if (link.admin && role !== "admin") return false;
    if (link.linkedMember && !linkedMember) return false;
    return true;
  });

  return (
    <header className="relative border-b border-border bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-bni text-sm font-bold text-white">
            BNI
          </span>
          <div>
            <p className="text-sm font-semibold tracking-wide text-foreground">
              BNI Dabbers
            </p>
            <p className="text-xs text-muted">Cheshire East</p>
          </div>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {visibleLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md px-3 py-2 text-sm font-medium text-foreground transition hover:bg-surface-muted"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {visibleLinks.length > 1 ? (
            <MobileNav links={visibleLinks} />
          ) : null}
          <AuthButtons
            appSignInUrl={
              AUTH_ON_PLATFORM_DOMAIN
                ? `https://${siteAppHost()}/`
                : undefined
            }
          />
        </div>
      </div>
    </header>
  );
}
