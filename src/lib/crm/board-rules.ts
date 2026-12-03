/**
 * The board's rules, with no database behind them.
 *
 * Split out of conversion-board.ts for the same reason the rating rules
 * were: the screens need the column names, the chase thresholds and the
 * order of things, and a client component importing the module that reaches
 * the database drags the Neon driver into the browser bundle.
 *
 * The numbers are Harry's. They live here once, so what a phone draws red
 * and what a cron job counts as overdue cannot drift apart.
 */

export const BOARD_STAGES = ["follow_up", "link_sent", "applied", "approved"] as const;
export type BoardStage = (typeof BOARD_STAGES)[number];

export const STAGE_LABELS: Record<BoardStage, string> = {
  follow_up: "Follow-up",
  link_sent: "Link sent",
  applied: "Applied",
  approved: "Approved",
};

/**
 * How long a card may sit before it goes red. Harry's numbers.
 *
 * The first column depends on the rating, because a 1 said they were ready
 * to apply and a 2 asked a question -- one of those goes cold in a day.
 */
const CHASE_AFTER_DAYS: Record<BoardStage, number> = {
  follow_up: 2,
  link_sent: 3,
  applied: 2,
  approved: 7,
};

export function chaseAfterDays(stage: BoardStage, rating: number | null): number {
  if (stage === "follow_up") return rating === 1 ? 1 : 2;
  return CHASE_AFTER_DAYS[stage];
}

export function isBoardStage(value: string | null): value is BoardStage {
  return value !== null && (BOARD_STAGES as readonly string[]).includes(value);
}

/** Whole days since the card arrived in this column. */
export function daysInStage(since: Date | null, now = new Date()): number {
  if (!since) return 0;
  const ms = now.getTime() - since.getTime();
  return ms < 0 ? 0 : Math.floor(ms / 86_400_000);
}

/** The red edge: nobody has moved this for longer than the stage allows. */
export function needsChasing(input: {
  stage: BoardStage;
  rating: number | null;
  since: Date | null;
  now?: Date;
}): boolean {
  return (
    daysInStage(input.since, input.now ?? new Date()) >
    chaseAfterDays(input.stage, input.rating)
  );
}

export function nextStage(stage: BoardStage): BoardStage | null {
  const index = BOARD_STAGES.indexOf(stage);
  return BOARD_STAGES[index + 1] ?? null;
}

export function previousStage(stage: BoardStage): BoardStage | null {
  const index = BOARD_STAGES.indexOf(stage);
  return index > 0 ? (BOARD_STAGES[index - 1] ?? null) : null;
}

export const NOT_PROCEEDING_LABELS: Record<string, string> = {
  timing: "Timing",
  cost: "Cost",
  meeting_time: "Meeting time",
  category_clash: "Category clash",
  went_quiet: "Went quiet",
  joined_another: "Joined another chapter",
  other: "Other",
};

export type ConversionCounts = {
  interested: number;
  linkSent: number;
  applied: number;
  approved: number;
  joined: number;
};

export type BoardCard = {
  id: string;
  name: string;
  profession: string | null;
  invitedBy: string | null;
  rating: number | null;
  stage: BoardStage;
  ownerMemberId: string | null;
  daysHere: number;
  chase: boolean;
};
