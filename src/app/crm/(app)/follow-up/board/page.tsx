import type { Metadata } from "next";
import { BoardView } from "@/components/crm/board-view";
import { boardCards, conversionCounts } from "@/lib/crm/conversion-board";
import { duplicatesIn } from "@/lib/crm/duplicates";
import { capabilitiesOf, rolesFrom } from "@/lib/crm/follow-up-roles";
import { requireChapterMember } from "@/lib/member-access";
import { getChapterSettingsFor } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Conversion board",
  robots: { index: false, follow: false },
};

/**
 * Everybody rated 1 or 2, moving towards joining.
 *
 * Open to every member like the list is, and for the same reason: the whole
 * chapter can see where its visitors have got to. What they can MOVE is
 * decided per capability, on the server, in the actions.
 */
export default async function BoardPage() {
  const { member, role, platformAdmin } = await requireChapterMember();

  const [cards, counts, settings, duplicates] = await Promise.all([
    boardCards(member.chapterId),
    conversionCounts(member.chapterId),
    getChapterSettingsFor(member.chapterId),
    duplicatesIn(member.chapterId),
  ]);

  return (
    <BoardView
      cards={cards}
      counts={counts}
      chapterName={settings.chapterName}
      duplicates={duplicates.length}
      can={capabilitiesOf({
        roles: rolesFrom(member.followUpRoles),
        isAdmin: role === "admin" || platformAdmin,
      })}
    />
  );
}
