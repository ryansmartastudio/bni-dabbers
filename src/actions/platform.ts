"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import {
  createChapter,
  type CreateResult,
  type NewChapter,
} from "@/lib/platform/create-chapter";
import { isTeamId, type TeamId } from "@/lib/workshop/config";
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
  tyfcbAmount: string;
  /** Twenty seat names keyed "pt:0" … "mv:4". */
  seats: Record<string, string>;
  /** Pasted or uploaded CSV of members. */
  membersCsv: string;
};

export async function createChapterAction(
  values: ChapterFormValues,
): Promise<CreateResult> {
  await requirePlatformAdmin();

  const parsedMembers = readMemberCsv(values.membersCsv);
  if (!parsedMembers.ok) return { ok: false, error: parsedMembers.error };

  const seats: NewChapter["seats"] = Object.entries(values.seats ?? {}).flatMap(
    ([key, name]) => {
      const [teamId, index] = key.split(":");
      const seatIndex = Number(index);
      if (!teamId || !isTeamId(teamId) || !Number.isInteger(seatIndex)) return [];
      if (!name || name.trim() === "") return [];
      return [{ teamId: teamId as TeamId, seatIndex, name: name.trim() }];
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
    tyfcbAmount: values.tyfcbAmount.trim() || null,
    seats: seats.length > 0 ? seats : undefined,
    members: parsedMembers.rows,
  });

  if (result.ok) revalidatePath("/platform");
  return result;
}
