import type { Metadata } from "next";
import { CrmSidebar } from "@/components/crm/crm-sidebar";
import { getSiteChapterId } from "@/lib/chapters";
import { countPipeline } from "@/lib/crm/visitors";
import { requireChapterMember } from "@/lib/member-access";
import { getChapterSettingsFor } from "@/lib/settings";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Visitor CRM", template: "%s · Visitor CRM" },
  robots: { index: false, follow: false, nocache: true },
  alternates: { canonical: null },
  openGraph: undefined,
  twitter: undefined,
};

/**
 * The CRM's own shell.
 *
 * `#crm-root` is what hides the marketing site's header and footer, the same
 * trick the workshop uses: doing it in CSS keeps `headers()` out of the root
 * layout, which would otherwise drag every statically generated page into
 * dynamic rendering.
 *
 * The reminder pages at /crm/r/... are deliberately NOT inside this layout --
 * they are reached from an email without signing in, and this layout requires
 * a member. They live in their own segment.
 */
export default async function CrmLayout({ children }: LayoutProps<"/crm">) {
  const { member, role, platformAdmin } = await requireChapterMember();
  const [counts, settings] = await Promise.all([
    countPipeline(member.chapterId, member.id),
    getChapterSettingsFor(member.chapterId),
  ]);

  return (
    <div id="crm-root" className="flex h-dvh flex-col overflow-hidden bg-background lg:flex-row">
      <CrmSidebar
        meName={`${member.firstName} ${member.lastName}`.trim()}
        chapterName={settings.chapterName}
        counts={counts}
        // A platform admin administers every chapter, so the admin links
        // belong to them too. Their Clerk role is about one chapter's website
        // and says nothing about the chapter whose address this is -- which
        // meant Harry could open /crm/reports by URL but could not see a link
        // to it.
        isAdmin={role === "admin" || platformAdmin}
        isSiteChapter={member.chapterId === (await getSiteChapterId())}
        // Where "back to the website" goes, for the one chapter that has
        // one here. It was written into the sidebar, so every other
        // chapter's members were offered a link to the first chapter's site.
        siteUrl={getSiteUrl()}
      />
      {/* min-h-0 is load-bearing below `lg`, where #crm-root is a COLUMN:
          a flex child defaults to min-height:auto, so without it this wrapper
          grows to fit the page and every inner overflow-y-auto has nothing to
          scroll within. Above `lg` the row's stretch alignment hides the
          mistake, which is how it survived a desktop-only check. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
