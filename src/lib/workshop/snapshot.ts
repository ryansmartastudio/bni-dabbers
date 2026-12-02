import type { TeamId, TeamSlot } from "@/lib/workshop/config";
import type { WorkshopState } from "@/lib/workshop/session";
import type { SessionSeat } from "@/lib/workshop/added-seats";

/**
 * The single payload every client polls for.
 *
 * Deliberately carries no contact names: the board renders straight from this,
 * and nothing in it should be unsafe to project onto a wall.
 */
export type WorkshopSnapshot = {
  /**
   * Which run this is. Phones remember who they are, so they need to notice
   * when a new session has started and sign in again.
   */
  sessionId: string;
  version: number;
  state: WorkshopState;
  secondsLeft: number | null;
  round1Seconds: number;
  round2Seconds: number;
  categorySeconds: number;
  /**
   * The seats the room asked for tonight, on top of the chapter's own.
   *
   * Carried in the polled payload rather than only rendered on the server,
   * because they appear WHILE the board and every phone are already open.
   * The seat list comes from a context fetched when the page loaded, so
   * without this a category added at 06:52 would not show up on anybody's
   * phone until they reloaded it -- and nobody reloads a page in a room.
   *
   * Safe to project: a trade and the name of the member who asked for it,
   * which is already on the board in the lobby.
   */
  addedSeats: SessionSeat[];
  /** Hidden from the board until the session ends. */
  totalContacts: number | null;
  points: Record<TeamId, number>;
  seats: Record<TeamId, number[]>;
  /**
   * Who has added what, best first.
   *
   * Per MEMBER rather than per team, for a chapter that has no teams to
   * compete between but still wants a competition. Carries no contact
   * names -- only the member's own, which is already on the board in the
   * lobby -- so it stays safe to project.
   */
  byMember: Array<{ name: string; contacts: number; points: number }>;
  recent: Array<{
    id: string;
    category: string;
    byTeam: TeamId | null;
    seatTeam: TeamId;
    seatIndex: number;
    points: number;
  }>;
  /** Who has signed in, so Harry can see the room filling before he starts. */
  participants: Array<{ name: string; team: TeamSlot }>;
  /**
   * How many groups of ten have landed. Lets the board fire its celebration
   * without being told the running total, which stays hidden until the end.
   */
  milestones: number;
};
