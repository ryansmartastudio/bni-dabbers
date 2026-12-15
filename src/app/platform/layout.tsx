import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Chapters", template: "%s · Chapters" },
  robots: { index: false, follow: false, nocache: true },
  alternates: { canonical: null },
  openGraph: undefined,
  twitter: undefined,
};

/**
 * The platform admin area, where chapters are created.
 *
 * `#crm-root` is reused rather than a third shell: it is what hides the
 * marketing site's header and footer in CSS, and doing that in CSS is what
 * keeps `headers()` out of the root layout and every static page static.
 *
 * It comes with a condition, though. That selector also pins html and body to
 * 100dvh with overflow hidden, because the CRM is an app surface whose page
 * does not scroll -- its columns do. So this layout has to carry its own
 * scroll container, with min-h-0 on the flex child above it, or the page
 * below the fold is simply unreachable. The add-chapter form is long enough
 * that this was not theoretical.
 *
 * Guarded here as well as in the proxy. The proxy can only ask whether
 * anybody is signed in; the question that matters -- whether this is one of
 * the people who may create chapters -- needs a database read and a
 * Clerk-verified email.
 */
export default async function PlatformLayout({
  children,
}: LayoutProps<"/platform">) {
  const admin = await requirePlatformAdmin();

  return (
    <div id="crm-root" className="flex h-dvh flex-col overflow-hidden bg-background">
      <header className="shrink-0 border-b border-border bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/platform" className="text-sm font-bold text-foreground">
            Chapters
          </Link>
          <Link
            href="/platform/access"
            className="text-sm font-semibold text-foreground underline-offset-2 hover:underline"
          >
            Who has used the CRM
          </Link>
          <span className="text-xs text-muted">Signed in as {admin.email}</span>
          <Link
            href="/platform/new"
            className="ml-auto rounded-xl bg-bni px-3 py-2 text-sm font-bold text-white"
          >
            Add a chapter
          </Link>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
    </div>
  );
}
