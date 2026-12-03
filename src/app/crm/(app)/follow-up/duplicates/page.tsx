import type { Metadata } from "next";
import { DuplicatesView } from "@/components/crm/duplicates-view";
import { duplicatesIn } from "@/lib/crm/duplicates";
import { capabilitiesOf, rolesFrom } from "@/lib/crm/follow-up-roles";
import { requireChapterMember } from "@/lib/member-access";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Possible duplicates",
  robots: { index: false, follow: false },
};

/**
 * Records that look like the same person.
 *
 * Visible to everyone, mergeable by the people who run the process. Finding
 * them is loose on purpose and merging them is not, which is why this is a
 * screen rather than something the import does quietly.
 */
export default async function DuplicatesPage() {
  const { member, role, platformAdmin } = await requireChapterMember();

  return (
    <DuplicatesView
      groups={await duplicatesIn(member.chapterId)}
      can={capabilitiesOf({
        roles: rolesFrom(member.followUpRoles),
        isAdmin: role === "admin" || platformAdmin,
      })}
    />
  );
}
