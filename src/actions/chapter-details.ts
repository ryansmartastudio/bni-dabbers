"use server";

import { revalidatePath } from "next/cache";
import type { ChapterDetails, DetailsResult } from "@/lib/chapter-details";
import type { ChapterFigures, FiguresResult } from "@/lib/chapter-figures";
import { updateChapterDetails } from "@/lib/platform/chapter-details";
import { updateChapterFigures } from "@/lib/platform/chapter-figures";
import { requireChapterAdmin } from "@/lib/member-access";

/**
 * A chapter's own admins changing where and when it meets.
 *
 * The chapter is taken from the signed-in member and the host, never from the
 * form. That is the whole security model of this action: there is no chapter
 * id to tamper with, so a chapter admin cannot reach another chapter's
 * details however the request is shaped.
 *
 * requireChapterAdmin lets platform admins through as well, which is correct
 * and intended -- Ryan and Harry administer every chapter, and the host they
 * are on decides which one they are editing.
 */
export async function saveChapterDetails(
  details: ChapterDetails,
): Promise<DetailsResult> {
  const { member } = await requireChapterAdmin();
  const result = await updateChapterDetails(member.chapterId, details);
  if (!result.ok) return result;

  // These facts are read by the CRM shell, the invite toolkit, the reminder
  // emails and the chapter's own marketing pages. Nothing is cached hard
  // enough to need more than this, and the pages that matter most on the day
  // are dynamic anyway.
  revalidatePath("/crm", "layout");
  revalidatePath("/");
  return { ok: true };
}

/**
 * The same door, for the numbers behind the closing slides.
 *
 * Its own action rather than a second half of the one above, because these
 * change on a different clock: the referral figures move every month when
 * PALMS comes out, the venue almost never. Saving one should not mean
 * re-validating the other.
 *
 * The chapter comes from the host and the member here too, so there is
 * nothing in the payload that could point at somebody else's figures.
 */
export async function saveChapterFigures(
  figures: ChapterFigures,
): Promise<FiguresResult> {
  const { member } = await requireChapterAdmin();
  const result = await updateChapterFigures(member.chapterId, figures);
  if (!result.ok) return result;

  // The projection panel in the toolkit reads these, and so does any
  // workshop session that has not had them overridden on the night.
  revalidatePath("/crm", "layout");
  return { ok: true };
}
