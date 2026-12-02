import type { Metadata } from "next";
import { getRequestChapterId } from "@/lib/chapter-request";
import { getChapterBranding } from "@/lib/settings";
import { MemberApp } from "@/components/workshop/member-app";
import { getBoardSnapshot } from "@/lib/workshop/contacts";
import { getChapterTrades, getWorkshopRoster } from "@/lib/workshop/roster";
import { getLiveSession, resolveState, settleExpiredState } from "@/lib/workshop/session";
import type { WorkshopSnapshot } from "@/lib/workshop/snapshot";
import { getChapterTeams } from "@/lib/workshop/seats";
import { mergeSessionSeats } from "@/lib/workshop/added-seats";
import { listSessionSeats } from "@/lib/workshop/session-seats";

export const dynamic = "force-dynamic";

/**
 * An absolute title, because a layout's template does not reach its own page.
 *
 * The workshop layout sets `%s · <chapter> growth workshop`, and every page
 * BELOW it gets that. This page sits in the same segment as the layout, so
 * Next falls through to the root template instead -- which names the chapter
 * whose marketing site shares this deployment. The phone of every other
 * chapter's member had another chapter's name in its tab.
 */
export async function generateMetadata(): Promise<Metadata> {
  let name = "";
  try {
    name = (await getChapterBranding(await getRequestChapterId())).chapterName;
  } catch {
    name = "";
  }
  return {
    title: {
      absolute: name ? `Add a contact · ${name} growth workshop` : "Add a contact",
    },
  };
}

export default async function WorkshopMemberPage() {
  const chapterId = await getRequestChapterId();
  const session = await getLiveSession(chapterId);
  // The chapter's own seats PLUS anything the room asked for tonight.
  // Everything downstream sizes itself from this list -- the seat counts,
  // the progress bars, the bounds the submit handler checks -- so a seat
  // the category round added has to be in it before any of them run.
  const addedSeats = await listSessionSeats(session.id);
  const teams = mergeSessionSeats(await getChapterTeams(chapterId), addedSeats);
  const resolved = resolveState(session);
  await settleExpiredState(session, resolved);
  const [board, roster, memberTrades] = await Promise.all([
    getBoardSnapshot(session.id, teams),
    getWorkshopRoster(chapterId),
    // What the chapter's own members already sit in. The category round must
    // not offer the room a trade it cannot have, and the phone is where that
    // list is read.
    getChapterTrades(chapterId),
  ]);

  const initial: WorkshopSnapshot = {
    sessionId: session.id,
    version: session.version,
    state: resolved.state,
    secondsLeft: resolved.secondsLeft,
    round1Seconds: session.round1Seconds,
    round2Seconds: session.round2Seconds,
    categorySeconds: session.categorySeconds,
    addedSeats,
    totalContacts: null,
    points: board.points,
    byMember: board.byMember,
    seats: board.seats,
    recent: [],
    participants: [],
    milestones: 0,
  };

  return (
    <MemberApp initial={initial} roster={roster} memberTrades={memberTrades} />
  );
}
