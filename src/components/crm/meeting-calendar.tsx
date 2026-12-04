"use client";

import { useState } from "react";
import type { MeetingDate } from "@/lib/crm/meeting-calendar";

/**
 * The year, as a calendar rather than a bag of numbers.
 *
 * The first version listed every meeting date as a loose button under a
 * month heading, which asked somebody to work out from "05 12 19 26" which
 * Thursday was Easter. A calendar answers that by being one: the days sit in
 * the columns they sit in on a wall calendar, so the week before Christmas
 * is visibly the week before Christmas.
 *
 * Only the meeting days are pressable. Every other date is drawn faintly and
 * is not a button at all -- a chapter that meets on Thursdays cannot cancel
 * a Tuesday, and a grid of 365 buttons where 312 do nothing is a grid nobody
 * trusts.
 *
 * It opens on the months that are still to come, because that is what gets
 * changed: somebody sits down in November and marks off Christmas. The rest
 * of the year is one tap away for when a number looks wrong and the reason
 * is a meeting in March that never happened.
 */
export function MeetingCalendar({
  year,
  meetings,
  notHeld,
  canEdit,
  pending,
  onToggle,
}: {
  year: number;
  meetings: MeetingDate[];
  /** Held by the parent, so a tap shows immediately and can be put back. */
  notHeld: string[];
  canEdit: boolean;
  pending: boolean;
  onToggle: (date: string) => void;
}) {
  const todayMonth =
    new Date().getFullYear() === year ? new Date().getMonth() : 0;
  const [showPast, setShowPast] = useState(todayMonth === 0);

  const byMonth = new Map<number, MeetingDate[]>();
  for (const meeting of meetings) {
    const month = Number(meeting.date.slice(5, 7)) - 1;
    byMonth.set(month, [...(byMonth.get(month) ?? []), meeting]);
  }

  const months = [...Array(12).keys()].filter(
    (month) => showPast || month >= todayMonth,
  );

  return (
    <div>
      {!showPast ? (
        <button
          type="button"
          onClick={() => setShowPast(true)}
          className="mb-3 text-sm font-semibold text-bni"
        >
          Show January to {MONTHS[todayMonth]}
        </button>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {months.map((month) => (
          <Month
            key={month}
            year={year}
            month={month}
            meetings={byMonth.get(month) ?? []}
            notHeld={notHeld}
            canEdit={canEdit}
            pending={pending}
            onToggle={onToggle}
          />
        ))}
      </div>

      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3.5 w-3.5 rounded border-2 border-bni bg-[#FDF1F2]" />
          Met
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3.5 w-3.5 rounded bg-surface-muted" />
          Did not meet
        </span>
      </p>
    </div>
  );
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Monday first, as a UK wall calendar has it. */
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

function Month({
  year,
  month,
  meetings,
  notHeld,
  canEdit,
  pending,
  onToggle,
}: {
  year: number;
  month: number;
  meetings: MeetingDate[];
  notHeld: string[];
  canEdit: boolean;
  pending: boolean;
  onToggle: (date: string) => void;
}) {
  const meetingDays = new Map(
    meetings.map((meeting) => [Number(meeting.date.slice(8)), meeting]),
  );

  const skipped = meetings.filter((meeting) =>
    notHeld.includes(meeting.date),
  ).length;

  // Noon, so no timezone can roll a date into the day before.
  const first = new Date(Date.UTC(year, month, 1, 12));
  const days = new Date(Date.UTC(year, month + 1, 0, 12)).getUTCDate();
  // getUTCDay has Sunday at 0; this grid starts on Monday.
  const blanks = (first.getUTCDay() + 6) % 7;
  const today = new Date().toLocaleDateString("en-CA");

  return (
    <section className="rounded-2xl border border-border bg-white p-3">
      <h3 className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-bold text-foreground">
          {MONTHS[month]}
        </span>
        {skipped > 0 ? (
          <span className="text-xs font-semibold text-ink-muted">
            {skipped} off
          </span>
        ) : null}
      </h3>

      <div className="mt-2 grid grid-cols-7 gap-1">
        {WEEKDAYS.map((day, index) => (
          <span
            key={index}
            aria-hidden
            className="text-center text-[10px] font-bold uppercase text-ink-muted"
          >
            {day}
          </span>
        ))}

        {Array.from({ length: blanks }, (_, index) => (
          <span key={`blank-${index}`} />
        ))}

        {Array.from({ length: days }, (_, index) => {
          const day = index + 1;
          const meeting = meetingDays.get(day);
          const date = `${year}-${pad(month + 1)}-${pad(day)}`;
          const isToday = date === today;

          if (!meeting) {
            return (
              <span
                key={day}
                className={`flex aspect-square items-center justify-center text-xs text-ink-muted/60 ${
                  isToday ? "rounded-lg ring-1 ring-ink-muted/40" : ""
                }`}
              >
                {day}
              </span>
            );
          }

          const held = !notHeld.includes(date);

          return (
            <button
              key={day}
              type="button"
              disabled={!canEdit || pending}
              aria-pressed={!held}
              aria-label={`${day} ${MONTHS[month]} — ${held ? "met" : "did not meet"}`}
              onClick={() => onToggle(date)}
              className={`flex aspect-square items-center justify-center rounded-lg text-xs font-bold transition disabled:cursor-default ${
                held
                  ? "border-2 border-bni bg-[#FDF1F2] text-foreground"
                  : "bg-surface-muted text-ink-muted line-through"
              } ${meeting.past ? "opacity-60" : ""} ${
                isToday ? "ring-2 ring-foreground ring-offset-1" : ""
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
