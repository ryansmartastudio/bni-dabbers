import type { Metadata } from "next";
import { FollowUpSettingsView } from "@/components/crm/follow-up-settings-view";
import { capabilitiesOf, rolesFrom } from "@/lib/crm/follow-up-roles";
import { meetingYear } from "@/lib/crm/meeting-calendar";
import { requireChapterMember } from "@/lib/member-access";
import { getChapterSettingsFor } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Follow-up settings",
  robots: { index: false, follow: false },
};

/**
 * The application link, the sign-off, and which mornings the chapter met.
 *
 * The meeting day drives the calendar, which is why chapters have one: a
 * year of dates is generated from it and only the exceptions are stored.
 */
export default async function FollowUpSettingsPage() {
  const { member, role, platformAdmin } = await requireChapterMember();
  const settings = await getChapterSettingsFor(member.chapterId);

  const year = new Date().getFullYear();

  return (
    <FollowUpSettingsView
      applicationUrl={settings.applicationUrl ?? ""}
      messageSignOff={settings.messageSignOff ?? ""}
      meetingDay={settings.meetingDay}
      year={year}
      meetings={meetingYear({
        meetingDay: settings.meetingDay,
        year,
        notHeld: settings.meetingsNotHeld,
      })}
      can={capabilitiesOf({
        roles: rolesFrom(member.followUpRoles),
        isAdmin: role === "admin" || platformAdmin,
      })}
    />
  );
}
