import { notFound } from "next/navigation";
import { ChapterMembersEditor } from "@/components/platform/chapter-members-editor";
import { EditChapterForm } from "@/components/platform/edit-chapter-form";
import { getChapterBySlug } from "@/lib/chapters";
import { chapterCrmHost, chapterWorkshopHost } from "@/lib/chapter-host";
import { listChapters } from "@/lib/platform/list-chapters";
import { hasLiveWorkshop } from "@/lib/platform/update-chapter";
import { getChapterSettingsFor } from "@/lib/settings";
import { getChapterTeams } from "@/lib/workshop/seats";
import { listChapterMembers } from "@/lib/platform/chapter-members";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/platform/[slug]">) {
  const { slug } = await params;
  const chapter = await getChapterBySlug(slug);
  return { title: chapter?.name ?? "Chapter" };
}

/**
 * One chapter, editable.
 *
 * Until this existed a chapter was created and then frozen: a mistyped venue
 * meant deleting it and starting again, which is no answer once it has
 * members and a pipeline.
 */
export default async function ChapterPage({ params }: PageProps<"/platform/[slug]">) {
  const { slug } = await params;
  const chapter = await getChapterBySlug(slug);
  if (!chapter) notFound();

  const [settings, teams, live, summary, people] = await Promise.all([
    getChapterSettingsFor(chapter.id),
    getChapterTeams(chapter.id),
    hasLiveWorkshop(chapter.id),
    listChapters(),
    listChapterMembers(chapter.id),
  ]);

  const counts = summary.find((row) => row.id === chapter.id);

  return (
    <>
    <EditChapterForm
      chapter={{
        id: chapter.id,
        name: chapter.name,
        slug: chapter.slug,
        isActive: chapter.isActive,
        crmHost: chapterCrmHost(chapter.slug),
        workshopHost: chapterWorkshopHost(chapter.slug),
        members: counts?.members ?? 0,
        visitors: counts?.visitors ?? 0,
        liveWorkshop: live,
        settings: {
          venueName: settings.venueName,
          venueAddress: settings.venueAddress,
          meetingDay: settings.meetingDay,
          meetingStart: settings.meetingStart,
          meetingEnd: settings.meetingEnd,
          websiteUrl: settings.websiteUrl,
          chapterLogoUrl: settings.chapterLogoUrl,
          powerTeamsEnabled: settings.powerTeamsEnabled,
          seatCategoriesEnabled: settings.seatCategoriesEnabled,
          leaderboardEnabled: settings.leaderboardEnabled,
          categoryRoundEnabled: settings.categoryRoundEnabled,
          tyfcbAmount: settings.tyfcbAmount,
          visitorRate: settings.visitorRate,
          conversionRate: settings.conversionRate,
          referralsGivenPerMember: settings.referralsGivenPerMember,
          referralsReceivedPerMember: settings.referralsReceivedPerMember,
        },
        teams,
      }}
    />
    <div className="mx-auto max-w-2xl px-4 pb-10 sm:px-6">
      <ChapterMembersEditor
        chapterId={chapter.id}
        initial={people}
        powerTeams={settings.powerTeamsEnabled}
      />
    </div>
    </>
  );
}
