import type { Metadata } from "next";
import { ChapterDetailsView } from "@/components/crm/chapter-details-view";
import { getSiteChapterId } from "@/lib/chapters";
import { getChapterDetails } from "@/lib/platform/chapter-details";
import { getChapterFigures } from "@/lib/platform/chapter-figures";
import { requireChapterAdmin } from "@/lib/member-access";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chapter details",
  robots: { index: false, follow: false },
};

/**
 * Where and when the chapter meets, for its own admins to keep current.
 *
 * Doubled guard, as with the reports and the member list: the proxy checks
 * the role on both hosts and so does this. requireChapterAdmin also decides
 * WHICH chapter -- from the host and the signed-in member -- so the page can
 * neither read nor write another chapter's details.
 *
 * Platform admins come through the same door, which is right: they administer
 * every chapter, and the address they are on says which one.
 */
export default async function CrmChapterPage() {
  const { member } = await requireChapterAdmin();
  const [details, figures, siteChapterId] = await Promise.all([
    getChapterDetails(member.chapterId),
    getChapterFigures(member.chapterId),
    getSiteChapterId(),
  ]);

  return (
    <ChapterDetailsView
      initial={details}
      initialFigures={figures.figures}
      tyfcbSynced={figures.tyfcbSynced}
      canEditMore={member.chapterId === siteChapterId}
    />
  );
}
