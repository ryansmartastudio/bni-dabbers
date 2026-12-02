import { eq } from "drizzle-orm";
import { db } from "@/db";
import { chapters } from "@/db/schema";
import {
  detailsProblem,
  type ChapterDetails,
  type DetailsResult,
} from "@/lib/chapter-details";
import { getChapterSettingsFor, updateChapterSettings } from "@/lib/settings";

/**
 * Reading and writing the handful of facts a chapter keeps about itself.
 *
 * Next door to create-chapter and update-chapter, because this is the third
 * thing that writes a chapter row -- and the narrowest. Those two belong to
 * whoever sets a chapter up; this one belongs to the chapter.
 *
 * The shape and the validation live in lib/chapter-details.ts, which the form
 * imports too.
 */

export async function getChapterDetails(
  chapterId: string,
): Promise<ChapterDetails> {
  const settings = await getChapterSettingsFor(chapterId);
  return {
    name: settings.chapterName,
    venueName: settings.venueName,
    venueAddress: settings.venueAddress,
    meetingDay: settings.meetingDay,
    meetingStart: settings.meetingStart,
    meetingEnd: settings.meetingEnd,
    websiteUrl: settings.websiteUrl,
  };
}

/**
 * Saves them, for one chapter and only that one.
 *
 * The chapterId is never taken from the form. Every caller gets it from the
 * host and the signed-in member, which is what keeps one chapter's admin out
 * of another chapter's details -- the same rule the rest of the CRM follows,
 * and the one thing here worth being strict about.
 *
 * The name is written to the chapter row as well as its settings, because
 * two tables hold it and the platform's chapter list reads the other one. A
 * chapter that renamed itself and still showed its old name on the admin
 * list would be a bug reported as "the rename did not save".
 */
export async function updateChapterDetails(
  chapterId: string,
  details: ChapterDetails,
): Promise<DetailsResult> {
  const problem = detailsProblem(details);
  if (problem) return { ok: false, error: problem };

  const name = details.name.trim();
  // The day is stored in the spelling the date maths expects, whatever case
  // it arrived in.
  const day =
    details.meetingDay.trim().charAt(0).toUpperCase() +
    details.meetingDay.trim().slice(1).toLowerCase();

  await db.update(chapters).set({ name }).where(eq(chapters.id, chapterId));

  await updateChapterSettings(chapterId, {
    chapterName: name,
    venueName: details.venueName.trim(),
    venueAddress: details.venueAddress.trim(),
    meetingDay: day,
    meetingStart: details.meetingStart.trim(),
    meetingEnd: details.meetingEnd.trim(),
    websiteUrl: details.websiteUrl.trim(),
  });

  return { ok: true };
}
