"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { createChapter, type CreateResult } from "@/lib/platform/create-chapter";
import { MAX_SEATS_PER_TEAM, isTeamId, type TeamId } from "@/lib/workshop/config";
import { readMemberCsv } from "@/lib/platform/member-csv";
import { fractionProblem } from "@/lib/platform/rates";
import {
  addChapterMember,
  importChapterMembers,
  listChapterMembers,
  removeChapterMember,
  updateChapterMember,
  type ChapterMember,
  type ImportResult,
  type MemberEdits,
  type MemberResult,
} from "@/lib/platform/chapter-members";
import {
  rotateWorkshopSecret,
  setChapterActive,
  updateChapter,
  type UpdateResult,
} from "@/lib/platform/update-chapter";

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
  seatCategoriesEnabled: boolean;
  leaderboardEnabled: boolean;
  categoryRoundEnabled: boolean;
  tyfcbAmount: string;
  visitorRate: string;
  conversionRate: string;
  referralsGivenPerMember: string;
  referralsReceivedPerMember: string;
  /** Each team's seat names, in order. Teams may have different counts. */
  seats: Record<string, string[]>;
  /** Pasted or uploaded CSV of members. Empty is a normal answer. */
  membersCsv: string;
  /** False creates the CRM and leaves the workshop for another day. */
  workshopEnabled: boolean;
};

/**
 * Seat names from a form, as rows the database can hold.
 *
 * Blank rows are dropped and the rest renumbered from zero, so a seat
 * removed from the middle does not leave a hole in the board.
 */
function seatsFromForm(
  seats: Record<string, string[]> | undefined,
): Array<{ teamId: TeamId; seatIndex: number; name: string }> {
  return Object.entries(seats ?? {}).flatMap(([teamId, names]) => {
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
  });
}

/**
 * Both rates are a share of a list, so neither can be over 100%.
 *
 * Checked on the server too, not only in the form: a server action is a POST
 * endpoint, and the form's check is a convenience rather than a guarantee.
 * The failure this catches reached a projector -- "160% come along as
 * visitors" -- so it is worth refusing twice.
 */
function rateProblems(values: {
  visitorRate: string;
  conversionRate: string;
}): string | null {
  return (
    fractionProblem(values.visitorRate.trim() || null, "The visitor rate") ??
    fractionProblem(values.conversionRate.trim() || null, "The conversion rate")
  );
}

export async function createChapterAction(
  values: ChapterFormValues,
): Promise<CreateResult> {
  await requirePlatformAdmin();

  const badRate = rateProblems(values);
  if (badRate) return { ok: false, error: badRate };

  const parsedMembers = readMemberCsv(values.membersCsv);
  if (!parsedMembers.ok) return { ok: false, error: parsedMembers.error };

  const seats = seatsFromForm(values.seats);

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
    seatCategoriesEnabled: values.seatCategoriesEnabled,
    leaderboardEnabled: values.leaderboardEnabled,
    categoryRoundEnabled: values.categoryRoundEnabled,
    tyfcbAmount: values.tyfcbAmount.trim() || null,
    visitorRate: values.visitorRate.trim() || null,
    conversionRate: values.conversionRate.trim() || null,
    referralsGivenPerMember: values.referralsGivenPerMember.trim() || null,
    referralsReceivedPerMember: values.referralsReceivedPerMember.trim() || null,
    seats: seats.length > 0 ? seats : undefined,
    members: parsedMembers.rows,
    workshopEnabled: values.workshopEnabled,
  });

  if (result.ok) revalidatePath("/platform");
  return result;
}

export type ChapterEditValues = {
  chapterId: string;
  name: string;
  venueName: string;
  venueAddress: string;
  meetingDay: string;
  meetingStart: string;
  meetingEnd: string;
  websiteUrl: string;
  chapterLogoUrl: string;
  powerTeamsEnabled: boolean;
  seatCategoriesEnabled: boolean;
  leaderboardEnabled: boolean;
  categoryRoundEnabled: boolean;
  tyfcbAmount: string;
  visitorRate: string;
  conversionRate: string;
  referralsGivenPerMember: string;
  referralsReceivedPerMember: string;
  seats: Record<string, string[]>;
};

/** Saving an existing chapter. Guarded again, as every action must be. */
export async function updateChapterAction(
  values: ChapterEditValues,
): Promise<UpdateResult> {
  await requirePlatformAdmin();

  const badRate = rateProblems(values);
  if (badRate) return { ok: false, error: badRate };

  const result = await updateChapter(values.chapterId, {
    name: values.name,
    venueName: values.venueName,
    venueAddress: values.venueAddress,
    meetingDay: values.meetingDay,
    meetingStart: values.meetingStart,
    meetingEnd: values.meetingEnd,
    websiteUrl: values.websiteUrl,
    chapterLogoUrl: values.chapterLogoUrl.trim() || null,
    powerTeamsEnabled: values.powerTeamsEnabled,
    seatCategoriesEnabled: values.seatCategoriesEnabled,
    leaderboardEnabled: values.leaderboardEnabled,
    categoryRoundEnabled: values.categoryRoundEnabled,
    tyfcbAmount: values.tyfcbAmount.trim() || null,
    visitorRate: values.visitorRate.trim() || null,
    conversionRate: values.conversionRate.trim() || null,
    referralsGivenPerMember: values.referralsGivenPerMember.trim() || null,
    referralsReceivedPerMember: values.referralsReceivedPerMember.trim() || null,
    seats: seatsFromForm(values.seats),
  });

  if (result.ok) revalidatePath("/platform");
  return result;
}

export async function rotateWorkshopSecretAction(
  chapterId: string,
): Promise<{ ok: true; secret: string } | { ok: false; error: string }> {
  await requirePlatformAdmin();
  const secret = await rotateWorkshopSecret(chapterId);
  if (!secret) return { ok: false, error: "Could not generate a new link." };
  revalidatePath("/platform");
  return { ok: true, secret };
}

export async function setChapterActiveAction(
  chapterId: string,
  isActive: boolean,
): Promise<{ ok: true }> {
  await requirePlatformAdmin();
  await setChapterActive(chapterId, isActive);
  revalidatePath("/platform");
  return { ok: true };
}

/**
 * A chapter's roster, after it exists.
 *
 * Every one of these re-checks the platform admin. A server action is a POST
 * endpoint anybody on the internet can call, and these write to a table that
 * decides who gets into a CRM -- guarding only the page that renders the
 * form would guard nothing at all.
 */

export async function updateChapterMemberAction(
  chapterId: string,
  memberId: string,
  edits: MemberEdits,
): Promise<MemberResult> {
  await requirePlatformAdmin();
  const result = await updateChapterMember(chapterId, memberId, edits);
  if (result.ok) revalidatePath("/platform");
  return result;
}

export async function addChapterMemberAction(
  chapterId: string,
  edits: MemberEdits,
): Promise<MemberResult> {
  await requirePlatformAdmin();
  const result = await addChapterMember(chapterId, edits);
  if (result.ok) revalidatePath("/platform");
  return result;
}

export async function removeChapterMemberAction(
  chapterId: string,
  memberId: string,
): Promise<{ ok: true; deleted: boolean } | { ok: false; error: string }> {
  await requirePlatformAdmin();
  const result = await removeChapterMember(chapterId, memberId);
  if (result.ok) revalidatePath("/platform");
  return result;
}

export async function importChapterMembersAction(
  chapterId: string,
  csv: string,
): Promise<ImportResult> {
  await requirePlatformAdmin();
  const result = await importChapterMembers(chapterId, csv);
  if (result.ok) revalidatePath("/platform");
  return result;
}

export async function listChapterMembersAction(
  chapterId: string,
): Promise<ChapterMember[]> {
  await requirePlatformAdmin();
  return listChapterMembers(chapterId);
}
