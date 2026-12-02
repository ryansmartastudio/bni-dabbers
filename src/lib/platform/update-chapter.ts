import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { chapters, workshopSessions } from "@/db/schema";
import { updateChapterSettings } from "@/lib/settings";
import { fractionProblem } from "@/lib/platform/rates";
import { setWorkshopAdminSecret } from "@/lib/workshop/admin";
import {
  createChapterSeats,
  deleteChapterSeats,
} from "@/lib/workshop/seats";
import type { TeamId } from "@/lib/workshop/config";

/**
 * Changing a chapter after it exists.
 *
 * Until now a chapter was created and then frozen: a mistyped venue meant
 * deleting it and starting again, which is no answer once it has members and
 * a pipeline. Every field the create form offers can be changed here, which
 * is also what stops each new setting becoming another thing you can only
 * decide once.
 *
 * Seats are the one part that is not simply a value. They are replaced
 * wholesale, and a contact already filed under seat 3 keeps its index -- so
 * removing a seat from the middle re-labels the contacts after it. That is
 * worth knowing before a live workshop rather than after, which is why the
 * page says so when one is running.
 */

export type ChapterEdits = {
  name: string;
  venueName: string;
  venueAddress: string;
  meetingDay: string;
  meetingStart: string;
  meetingEnd: string;
  websiteUrl: string;
  chapterLogoUrl: string | null;
  powerTeamsEnabled: boolean;
  seatCategoriesEnabled: boolean;
  leaderboardEnabled: boolean;
  categoryRoundEnabled: boolean;
  tyfcbAmount: string | null;
  visitorRate: string | null;
  conversionRate: string | null;
  referralsGivenPerMember: string | null;
  referralsReceivedPerMember: string | null;
  seats: Array<{ teamId: TeamId; seatIndex: number; name: string }>;
};

export type UpdateResult =
  | { ok: true; seats: number }
  | { ok: false; error: string };

export async function updateChapter(
  chapterId: string,
  edits: ChapterEdits,
): Promise<UpdateResult> {
  const name = edits.name.trim();
  if (name === "") return { ok: false, error: "Give the chapter a name." };

  const badRate =
    fractionProblem(edits.visitorRate, "The visitor rate") ??
    fractionProblem(edits.conversionRate, "The conversion rate");
  if (badRate) return { ok: false, error: badRate };

  const chapter = await db.query.chapters.findFirst({
    where: eq(chapters.id, chapterId),
  });
  if (!chapter) return { ok: false, error: "That chapter no longer exists." };

  // The slug is deliberately not editable. It is in every link the chapter
  // has been sent, on its printed poster and in its members' inboxes, so
  // changing it silently breaks all of them.
  await db
    .update(chapters)
    .set({ name })
    .where(eq(chapters.id, chapterId));

  await updateChapterSettings(chapterId, {
    chapterName: name,
    venueName: edits.venueName.trim(),
    venueAddress: edits.venueAddress.trim(),
    meetingDay: edits.meetingDay.trim(),
    meetingStart: edits.meetingStart.trim(),
    meetingEnd: edits.meetingEnd.trim(),
    websiteUrl: edits.websiteUrl.trim(),
    chapterLogoUrl: edits.chapterLogoUrl,
    powerTeamsEnabled: edits.powerTeamsEnabled,
    seatCategoriesEnabled: edits.seatCategoriesEnabled,
    leaderboardEnabled: edits.leaderboardEnabled,
    categoryRoundEnabled: edits.categoryRoundEnabled,
    tyfcbAmount: edits.tyfcbAmount,
    visitorRate: edits.visitorRate,
    conversionRate: edits.conversionRate,
    referralsGivenPerMember: edits.referralsGivenPerMember,
    referralsReceivedPerMember: edits.referralsReceivedPerMember,
  });

  let seats = 0;
  if (edits.seats.length > 0) {
    await deleteChapterSeats(chapterId);
    seats = await createChapterSeats(chapterId, edits.seats);
  }

  return { ok: true, seats };
}

/** Is a workshop running right now? Changing seats mid-session re-labels names. */
export async function hasLiveWorkshop(chapterId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: workshopSessions.id })
    .from(workshopSessions)
    .where(
      and(
        eq(workshopSessions.chapterId, chapterId),
        eq(workshopSessions.isLive, true),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** How many names are already filed under a seat, for the warning above. */
export async function contactsInLiveWorkshop(chapterId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(workshopSessions)
    .where(
      and(
        eq(workshopSessions.chapterId, chapterId),
        eq(workshopSessions.isLive, true),
      ),
    );
  return row?.n ?? 0;
}

/** Switches a chapter off without deleting anything it holds. */
export async function setChapterActive(
  chapterId: string,
  isActive: boolean,
): Promise<void> {
  await db.update(chapters).set({ isActive }).where(eq(chapters.id, chapterId));
}

/** A fresh workshop admin link. The old one stops working immediately. */
export async function rotateWorkshopSecret(
  chapterId: string,
): Promise<string | null> {
  const alphabet = "abcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const secret = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return (await setWorkshopAdminSecret(chapterId, secret)) ? secret : null;
}
