"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import {
  createChapter,
  type CreateResult,
  type NewChapter,
} from "@/lib/platform/create-chapter";
import { MAX_SEATS_PER_TEAM, isTeamId, type TeamId } from "@/lib/workshop/config";
import { readMemberCsv } from "@/lib/platform/member-csv";

/**
 * Creating a chapter, from the form.
 *
 * Re-checks the platform admin rather than trusting the page that rendered
 * the form: a server action is a POST endpoint anybody can call, so guarding
 * only the page guards nothing.
 */

export type ChapterFormValues = {
  name: string;
  slug: string;
  venueName: string;
  venueAddress: string;
  meetingDay: string;
  meetingStart: string;
  meetingEnd: string;
  websiteUrl: string;
  chapterLogoUrl: string;
  powerTeamsEnabled: boolean;
  tyfcbAmount: string;
  visitorRate: string;
  conversionRate: string;
  referralsGivenPerMember: string;
  referralsReceivedPerMember: string;
  /** Each team's seat names, in order. Teams may have different counts. */
  seats: Record<string, string[]>;
  /** Pasted or uploaded CSV of members. */
  membersCsv: string;
};

export async function createChapterAction(
  values: ChapterFormValues,
): Promise<CreateResult> {
  await requirePlatformAdmin();

  const parsedMembers = readMemberCsv(values.membersCsv);
  if (!parsedMembers.ok) return { ok: false, error: parsedMembers.error };

  // Blank rows are dropped and the rest are renumbered from zero, so a seat
  // removed from the middle does not leave a hole in the board.
  const seats: NewChapter["seats"] = Object.entries(values.seats ?? {}).flatMap(
    ([teamId, names]) => {
      if (!isTeamId(teamId) || !Array.isArray(names)) return [];
      return names
        .map((name) => name.trim())
        .filter((name) => name !== "")
        .slice(0, MAX_SEATS_PER_TEAM)
        .map((name, seatIndex) => ({
          teamId: teamId as TeamId,
          seatIndex,
          name,
        }));
    },
  );

  const result = await createChapter({
    name: values.name,
    slug: values.slug,
    venueName: values.venueName,
    venueAddress: values.venueAddress,
    meetingDay: values.meetingDay,
    meetingStart: values.meetingStart,
    meetingEnd: values.meetingEnd,
    websiteUrl: values.websiteUrl,
    chapterLogoUrl: values.chapterLogoUrl.trim() || null,
    powerTeamsEnabled: values.powerTeamsEnabled,
    tyfcbAmount: values.tyfcbAmount.trim() || null,
    visitorRate: values.visitorRate.trim() || null,
    conversionRate: values.conversionRate.trim() || null,
    referralsGivenPerMember: values.referralsGivenPerMember.trim() || null,
    referralsReceivedPerMember: values.referralsReceivedPerMember.trim() || null,
    seats: seats.length > 0 ? seats : undefined,
    members: parsedMembers.rows,
  });

  if (result.ok) revalidatePath("/platform");
  return result;
}
