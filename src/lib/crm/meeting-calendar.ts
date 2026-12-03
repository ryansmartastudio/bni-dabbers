/**
 * Which mornings the chapter actually met.
 *
 * "Visitors per meeting" is one of the three numbers on the front page, and
 * it is a division. Get the denominator wrong and a chapter reads its own
 * performance wrong in whichever direction the error points -- counting
 * Christmas as a meeting makes them look worse than they are.
 *
 * Harry asked for "meetings not held in the last 3 months" as something
 * somebody types in. Ryan's idea was better and is what this does: every
 * meeting date is GENERATED from the chapter's meeting day, which the app
 * already stores, and a person only ticks the ones that did not happen. Less
 * typing, it cannot drift out of date, and the exceptions are the short list
 * a human can actually keep right.
 *
 * It also could not have been done the other way. The visitor report only
 * lists dates where somebody visited, so a meeting with no visitors looks
 * exactly like a meeting that did not happen -- the file cannot tell you,
 * and Saltline's shows eight dates across eleven Wednesdays.
 *
 * Everything here works in plain ISO dates and UTC noon. A meeting day is a
 * weekday, and weekdays are the first thing a timezone gets wrong.
 */

const DAY_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

export function weekdayIndex(meetingDay: string): number | null {
  const index = DAY_INDEX[meetingDay.trim().toLowerCase()];
  return index === undefined ? null : index;
}

/** Noon, so no timezone can roll a date back into the day before. */
function atNoon(iso: string): Date {
  return new Date(`${iso}T12:00:00Z`);
}

export function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Every date the chapter would meet between two dates, inclusive.
 *
 * Returns nothing for a day it cannot read rather than guessing at Monday:
 * a chapter whose meeting day is mistyped should show no meetings and make
 * somebody look, not quietly count the wrong mornings.
 */
export function meetingDatesBetween(
  meetingDay: string,
  from: string,
  to: string,
): string[] {
  const weekday = weekdayIndex(meetingDay);
  if (weekday === null) return [];

  const start = atNoon(from);
  const end = atNoon(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  if (start > end) return [];

  // Walk forward to the first matching weekday, then step a week at a time.
  const cursor = new Date(start);
  const gap = (weekday - cursor.getUTCDay() + 7) % 7;
  cursor.setUTCDate(cursor.getUTCDate() + gap);

  const dates: string[] = [];
  while (cursor <= end) {
    dates.push(toIso(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return dates;
}

export type MeetingDate = {
  date: string;
  /** False when somebody has ticked it as a meeting that did not happen. */
  held: boolean;
  /** Already gone, so the calendar can show the year and grey out the past. */
  past: boolean;
};

/**
 * A year of meeting dates, for the screen where somebody unticks the
 * holidays.
 *
 * The whole year rather than the last three months, because that is how a
 * chapter actually knows: somebody sits down once with the calendar and
 * marks off Christmas, Easter and the bank holidays. Asking only about the
 * window the stats cover means doing it again every quarter.
 */
export function meetingYear(input: {
  meetingDay: string;
  year: number;
  notHeld: readonly string[];
  today?: Date;
}): MeetingDate[] {
  const skipped = new Set(input.notHeld);
  const today = toIso(input.today ?? new Date());

  return meetingDatesBetween(
    input.meetingDay,
    `${input.year}-01-01`,
    `${input.year}-12-31`,
  ).map((date) => ({
    date,
    held: !skipped.has(date),
    past: date < today,
  }));
}

/**
 * How many meetings were actually held in a window.
 *
 * The denominator for visitors per meeting. Never zero: dividing by it is
 * the whole point, and a chapter whose settings are half filled in should
 * see a number that is obviously wrong rather than Infinity.
 */
export function meetingsHeld(input: {
  meetingDay: string;
  from: string;
  to: string;
  notHeld: readonly string[];
}): number {
  const skipped = new Set(input.notHeld);
  return meetingDatesBetween(input.meetingDay, input.from, input.to).filter(
    (date) => !skipped.has(date),
  ).length;
}

/** The window the front page reports on: the last three months to today. */
export function lastThreeMonths(today = new Date()): { from: string; to: string } {
  const to = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 12),
  );
  const from = new Date(to);
  from.setUTCMonth(from.getUTCMonth() - 3);
  return { from: toIso(from), to: toIso(to) };
}

/**
 * The last morning the chapter met, today included.
 *
 * What a hand-added visitor's date should start at: somebody typing one in is
 * nearly always catching up on the meeting that has just happened, and
 * today's date would be right only one morning in seven.
 *
 * Falls back to today for a chapter whose meeting day cannot be read, which
 * is wrong but harmless -- the field is editable and visible.
 */
export function lastMeetingOnOrBefore(
  meetingDay: string,
  today = new Date(),
): string {
  const wanted = weekdayIndex(meetingDay);
  // The chapter's today, not the server's: at half past midnight in summer
  // the two are different days, and that would hand back last week.
  const iso = today.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  if (wanted === null) return iso;

  const date = atNoon(iso);
  // At most a week back, so the loop ends whatever the day is.
  for (let step = 0; step < 7; step += 1) {
    if (date.getUTCDay() === wanted) return toIso(date);
    date.setUTCDate(date.getUTCDate() - 1);
  }
  return iso;
}
