import { requireRequestChapter } from "@/lib/chapter-request";
import { Board } from "@/components/workshop/board";
import { getWorkshopJoinUrl, getWorkshopPortalUrl } from "@/lib/workshop";
import { isValidAdminSecretFor } from "@/lib/workshop/admin";
import { MILESTONE_EVERY } from "@/lib/workshop/config";
import { getBoardSnapshot } from "@/lib/workshop/contacts";
import { listParticipants } from "@/lib/workshop/participants";
import {
  getLiveSession,
  resolveState,
  liveConstants,
  settleExpiredState,
} from "@/lib/workshop/session";
import { getChapterBranding } from "@/lib/settings";
import type { WorkshopSnapshot } from "@/lib/workshop/snapshot";
import { getChapterTeams } from "@/lib/workshop/seats";
import { mergeSessionSeats } from "@/lib/workshop/added-seats";
import { listSessionSeats } from "@/lib/workshop/session-seats";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Board",
};

export default async function WorkshopBoardPage({
  searchParams,
}: PageProps<"/workshop/board">) {
  const query = await searchParams;
  // The projector laptop drives the session when opened with the admin key.
  const key = typeof query.key === "string" ? query.key : "";
  const chapter = await requireRequestChapter();
  const chapterId = chapter.id;
  const controlSecret = (await isValidAdminSecretFor(chapterId, key))
    ? key
    : null;

  const session = await getLiveSession(chapterId);
  // The chapter's own seats PLUS anything the room asked for tonight.
  // Everything downstream sizes itself from this list -- the seat counts,
  // the progress bars, the bounds the submit handler checks -- so a seat
  // the category round added has to be in it before any of them run.
  const addedSeats = await listSessionSeats(session.id);
  const teams = mergeSessionSeats(await getChapterTeams(chapterId), addedSeats);
  const resolved = resolveState(session);
  await settleExpiredState(session, resolved);

  const [board, settings, participants] = await Promise.all([
    getBoardSnapshot(session.id, teams),
    getChapterBranding(session.chapterId),
    listParticipants(session.id),
  ]);

  const revealed =
    resolved.state === "ended" || resolved.state === "slide1" || resolved.state === "slide2";

  const initial: WorkshopSnapshot = {
    sessionId: session.id,
    version: session.version,
    state: resolved.state,
    secondsLeft: resolved.secondsLeft,
    round1Seconds: session.round1Seconds,
    round2Seconds: session.round2Seconds,
    categorySeconds: session.categorySeconds,
    addedSeats,
    totalContacts: revealed ? board.totalContacts : null,
    points: board.points,
    byMember: board.byMember,
    seats: board.seats,
    recent: board.recent,
    participants,
    milestones: Math.floor(board.totalContacts / MILESTONE_EVERY),
  };

  return (
    <Board
      initial={initial}
      joinUrl={getWorkshopJoinUrl(chapter.slug)}
      portalUrl={getWorkshopPortalUrl(chapter.slug)}
      portalPassword={session.portalPassword}
      chapterLogoUrl={settings.chapterLogoUrl}
      constants={await liveConstants(session)}
      controlSecret={controlSecret}
    />
  );
}
