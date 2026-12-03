import type { Metadata } from "next";
import { RolesView, type RoleMember } from "@/components/crm/roles-view";
import { capabilitiesOf, rolesFrom } from "@/lib/crm/follow-up-roles";
import { requireChapterMember } from "@/lib/member-access";
import { getActiveMembers } from "@/lib/members";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Who runs the follow-up",
  robots: { index: false, follow: false },
};

/**
 * The permissions screen, as an explicit screen rather than a guess.
 *
 * Ryan chose this over inferring roles from each member's BNI title, and the
 * reason holds: those titles are free text typed per member, and a
 * permission that depends on spelling is not a permission.
 */
export default async function WhoPage() {
  const { member, role, platformAdmin } = await requireChapterMember();
  const chapterMembers = await getActiveMembers(member.chapterId);

  const rows: RoleMember[] = chapterMembers.map((one) => ({
    id: one.id,
    name: `${one.firstName} ${one.lastName}`.trim(),
    seat: one.bniSeat || null,
    roles: rolesFrom(one.followUpRoles),
    isAdmin: one.isChapterAdmin === true,
  }));

  return (
    <RolesView
      members={rows}
      can={capabilitiesOf({
        roles: rolesFrom(member.followUpRoles),
        isAdmin: role === "admin" || platformAdmin,
      })}
    />
  );
}
