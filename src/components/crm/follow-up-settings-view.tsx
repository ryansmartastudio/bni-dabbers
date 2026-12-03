"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  saveFollowUpSettings,
  setMeetingsNotHeld,
} from "@/actions/follow-up";
import type { MeetingDate } from "@/lib/crm/meeting-calendar";
import type { FollowUpCapability } from "@/lib/crm/follow-up-roles";

/**
 * The three things a chapter has to fill in for itself.
 *
 * The application link is the one that matters most: it is what a visitor
 * rated 1 is sent, and every chapter's is on a different host, so there is
 * no template to fall back on. A chapter that has not set it cannot send
 * anybody anything, so this screen says so at the top rather than letting
 * somebody find out when a message goes out with a hole in it.
 *
 * The calendar is the denominator. "Visitors per meeting" divides by the
 * meetings that actually happened, and only the exceptions are stored --
 * Christmas, Easter, the bank holidays -- because that is the short list a
 * person can keep right.
 */
export function FollowUpSettingsView({
  applicationUrl,
  messageSignOff,
  meetingDay,
  year,
  meetings,
  can,
}: {
  applicationUrl: string;
  messageSignOff: string;
  meetingDay: string;
  year: number;
  meetings: MeetingDate[];
  can: FollowUpCapability[];
}) {
  const mayEdit = can.includes("edit_settings");

  const [url, setUrl] = useState(applicationUrl);
  const [signOff, setSignOff] = useState(messageSignOff);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [notHeld, setNotHeld] = useState<string[]>(
    meetings.filter((meeting) => !meeting.held).map((meeting) => meeting.date),
  );

  function save() {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const outcome = await saveFollowUpSettings({
        applicationUrl: url,
        messageSignOff: signOff,
      });
      if (outcome.ok) setSaved(true);
      else setError(outcome.error);
    });
  }

  function toggleMeeting(date: string) {
    const next = notHeld.includes(date)
      ? notHeld.filter((one) => one !== date)
      : [...notHeld, date];

    const previous = notHeld;
    setNotHeld(next);
    setError(null);

    startTransition(async () => {
      const outcome = await setMeetingsNotHeld(next);
      if (!outcome.ok) {
        setNotHeld(previous);
        setError(outcome.error);
      }
    });
  }

  const byMonth = groupByMonth(meetings);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-5 sm:px-6">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-xl font-bold text-foreground">
            Follow-up settings
          </h1>
          <Link
            href="/crm/follow-up"
            className="shrink-0 text-sm font-semibold text-bni"
          >
            The list
          </Link>
        </div>

        {applicationUrl === "" ? (
          <p className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]">
            No application link yet, so nobody can be sent one. It is the
            first thing a visitor rated 1 should get.
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
          >
            {error}
          </p>
        ) : null}

        <section className="mt-4 rounded-2xl border border-border bg-white p-3">
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
              The application link
            </span>
            <input
              value={url}
              disabled={!mayEdit}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              placeholder="https://bni-…/applicationregistration?chapterId=…"
              onChange={(event) => {
                setUrl(event.target.value);
                setSaved(false);
              }}
              className={INPUT}
            />
          </label>
          <p className="mt-1 text-xs text-ink-muted">
            Straight from your own chapter&rsquo;s BNI page. It goes out by
            email and by WhatsApp exactly as it is written here.
          </p>

          <label className="mt-3 block">
            <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
              How messages sign off
            </span>
            <input
              value={signOff}
              disabled={!mayEdit}
              placeholder="The Visitor Host Team"
              onChange={(event) => {
                setSignOff(event.target.value);
                setSaved(false);
              }}
              className={INPUT}
            />
          </label>

          {mayEdit ? (
            <button
              type="button"
              disabled={pending}
              onClick={save}
              className="mt-3 min-h-[2.75rem] w-full rounded-xl bg-bni px-4 text-sm font-bold text-white disabled:opacity-40"
            >
              {pending ? "Saving…" : saved ? "Saved" : "Save"}
            </button>
          ) : (
            <p className="mt-3 text-xs text-ink-muted">
              Changing these is the VO coordinator&rsquo;s and the DC&rsquo;s.
            </p>
          )}
        </section>

        <h2 className="mt-6 text-sm font-bold text-foreground">
          {year}: the mornings you did not meet
        </h2>
        <p className="mt-0.5 text-sm text-muted">
          Every {meetingDay} is a meeting unless you untick it. {notHeld.length}{" "}
          {notHeld.length === 1 ? "has" : "have"} been ticked off, so the
          numbers divide by {meetings.length - notHeld.length} rather than{" "}
          {meetings.length}.
        </p>

        <div className="mt-3 space-y-3">
          {byMonth.map(([month, dates]) => (
            <section key={month}>
              <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                {month}
              </h3>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {dates.map((meeting) => {
                  const held = !notHeld.includes(meeting.date);
                  return (
                    <button
                      key={meeting.date}
                      type="button"
                      disabled={!mayEdit || pending}
                      aria-pressed={!held}
                      onClick={() => toggleMeeting(meeting.date)}
                      className={`min-h-[2.5rem] min-w-[3rem] rounded-xl border-2 px-2.5 text-sm font-bold transition disabled:opacity-50 ${
                        held
                          ? "border-border bg-white text-foreground"
                          : "border-transparent bg-surface-muted text-ink-muted line-through"
                      } ${meeting.past ? "opacity-60" : ""}`}
                    >
                      {meeting.date.slice(8)}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {can.includes("edit_settings") ? (
          <Link
            href="/crm/follow-up/who"
            className="mt-6 flex min-h-[3rem] items-center justify-center rounded-xl border border-border bg-white px-4 text-sm font-semibold text-foreground"
          >
            Who runs the follow-up
          </Link>
        ) : null}
      </div>
    </div>
  );
}

const INPUT =
  "mt-1 block min-h-[2.75rem] w-full rounded-xl border border-border bg-white px-3 text-base text-foreground outline-none focus:border-bni disabled:opacity-60";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Twelve rows of four, rather than fifty-two buttons in one heap. */
function groupByMonth(meetings: MeetingDate[]): Array<[string, MeetingDate[]]> {
  const byMonth = new Map<string, MeetingDate[]>();
  for (const meeting of meetings) {
    const month = MONTHS[Number(meeting.date.slice(5, 7)) - 1] ?? meeting.date.slice(5, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), meeting]);
  }
  return [...byMonth.entries()];
}
