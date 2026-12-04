"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  saveFollowUpSettings,
  setMeetingsNotHeld,
} from "@/actions/follow-up";
import { FollowUpNav } from "@/components/crm/follow-up-nav";
import { MeetingCalendar } from "@/components/crm/meeting-calendar";
import type { MeetingDate } from "@/lib/crm/meeting-calendar";
import type { FollowUpCapability } from "@/lib/crm/follow-up-roles";

/**
 * The three things a chapter has to fill in for itself.
 *
 * The application link is the one that matters most: it is what a visitor
 * rated 1 is sent, every chapter's is on a different host, and there is no
 * template to fall back on. A chapter that has not set it cannot send
 * anybody anything, so that is said at the top rather than discovered when
 * a message goes out with a hole in it.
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
  duplicates,
  can,
}: {
  applicationUrl: string;
  messageSignOff: string;
  meetingDay: string;
  year: number;
  meetings: MeetingDate[];
  duplicates: number;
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

  // A Save button that is always live gives no answer to "did that go in?".
  const changed = url !== applicationUrl || signOff !== messageSignOff;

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

    // Shown at once and put back if the server disagrees. A calendar cell
    // that waits for a round trip feels broken when you are ticking off six
    // of them.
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

  const held = meetings.length - notHeld.length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 pb-16 pt-5 sm:px-6">
        <h1 className="mb-3 text-xl font-bold text-foreground">
          Visitor follow-up
        </h1>

        <FollowUpNav current="settings" can={can} duplicates={duplicates} />

        {applicationUrl === "" ? (
          <p className="mb-4 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]">
            No application link yet, so nobody can be sent one. It is the
            first thing a visitor rated 1 should get.
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
          >
            {error}
          </p>
        ) : null}

        <section className="rounded-2xl border border-border bg-white p-4">
          <h2 className="text-sm font-bold text-foreground">
            What goes out to visitors
          </h2>

          <label className="mt-3 block">
            <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
              The application link
            </span>
            <input
              value={url}
              disabled={!mayEdit}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="https://bni-…/applicationregistration?chapterId=…"
              onChange={(event) => {
                setUrl(event.target.value);
                setSaved(false);
              }}
              className={INPUT}
            />
            <span className="mt-1 block text-xs text-ink-muted">
              Straight from your own chapter&rsquo;s BNI page. It goes out by
              email and by WhatsApp exactly as written here.
            </span>
          </label>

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
            <div className="mt-3 flex items-center gap-3">
              <button
                type="button"
                disabled={pending || !changed}
                onClick={save}
                className="min-h-[2.75rem] rounded-xl bg-bni px-5 text-sm font-bold text-white transition disabled:opacity-30"
              >
                {pending ? "Saving…" : "Save"}
              </button>
              {saved && !changed ? (
                <span className="text-sm font-semibold text-[#1F7A3E]">
                  Saved
                </span>
              ) : changed ? (
                <span className="text-sm text-ink-muted">Not saved yet</span>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-xs text-ink-muted">
              Changing these is the VO coordinator&rsquo;s and the DC&rsquo;s.
            </p>
          )}
        </section>

        <section className="mt-6">
          <h2 className="text-sm font-bold text-foreground">
            {year}: the mornings you met
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {notHeld.length === 0 ? (
              <>
                Every {meetingDay} counts as a meeting. Tap the ones you did
                not meet &mdash; Christmas, Easter, the bank holidays &mdash;
                and the numbers will divide by what is left.
              </>
            ) : (
              <>
                {notHeld.length}{" "}
                {notHeld.length === 1 ? "morning is" : "mornings are"} ticked
                off, so the numbers divide by {held} rather than{" "}
                {meetings.length}.
              </>
            )}
          </p>

          <div className="mt-3">
            <MeetingCalendar
              year={year}
              meetings={meetings}
              notHeld={notHeld}
              canEdit={mayEdit}
              pending={pending}
              onToggle={toggleMeeting}
            />
          </div>
        </section>

        {mayEdit ? (
          <Link
            href="/crm/follow-up/who"
            className="mt-6 flex min-h-[3.25rem] items-center justify-between gap-3 rounded-2xl border border-border bg-white px-4 text-sm font-semibold text-foreground"
          >
            <span>
              Who runs the follow-up
              <span className="block text-xs font-normal text-muted">
                Who can rate, send and move cards
              </span>
            </span>
            <span aria-hidden className="text-bni">
              &rarr;
            </span>
          </Link>
        ) : null}
      </div>
    </div>
  );
}

const INPUT =
  "mt-1 block min-h-[2.75rem] w-full rounded-xl border border-border bg-white px-3 text-base text-foreground outline-none focus:border-bni disabled:opacity-60";
