import type { Metadata } from "next";
import { FollowUpView } from "@/components/crm/follow-up-view";
import { filterCounts, listFollowUpVisitors, readFilter } from "@/lib/crm/follow-up-list";
import { capabilitiesOf, rolesFrom } from "@/lib/crm/follow-up-roles";
import { headlineStats, workQueues } from "@/lib/crm/follow-up-stats";
import { requireChapterMember } from "@/lib/member-access";
import { getChapterSettingsFor } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Visitor follow-up",
  robots: { index: false, follow: false },
};

/**
 * Everyone who has visited, and what is still owed them.
 *
 * Open to every member, which is deliberate and was confirmed rather than
 * assumed: the whole chapter can see the records and the numbers, and what
 * they can CHANGE is decided per capability below. The chapter itself comes
 * from the signed-in member and the host, never from the URL, so nothing
 * here can be pointed at another chapter's visitors.
 */
export default async function FollowUpPage({
  searchParams,
}: PageProps<"/crm/follow-up">) {
  const { member, role, platformAdmin } = await requireChapterMember();
  const { show } = await searchParams;
  const filter = readFilter(show);

  const [rows, counts, stats, queues, settings] = await Promise.all([
    listFollowUpVisitors({ chapterId: member.chapterId, filter }),
    filterCounts(member.chapterId),
    headlineStats(member.chapterId),
    workQueues(member.chapterId),
    getChapterSettingsFor(member.chapterId),
  ]);

  return (
    <FollowUpView
      rows={rows}
      counts={counts}
      stats={stats}
      queues={queues}
      filter={filter}
      chapterName={settings.chapterName}
      // Worked out on the server and passed down, so the screen shows what
      // this person can do rather than everything and a disappointment.
      can={capabilitiesOf({
        roles: rolesFrom(member.followUpRoles),
        isAdmin: role === "admin" || platformAdmin,
      })}
    />
  );
}
