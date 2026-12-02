"use client";

import { useState, useTransition } from "react";
import { saveChapterDetails } from "@/actions/chapter-details";
import {
  detailsProblem,
  type ChapterDetails,
} from "@/lib/chapter-details";
import { MEETING_DAYS } from "@/lib/meeting-date";

/**
 * Where and when the chapter meets, editable by its own admins.
 *
 * These are not settings in the configuration sense. They are the facts the
 * app repeats back to the outside world: the venue in six invite templates,
 * the day and time on the printed poster and the reminder emails, the
 * chapter's name on its board and on every one of its members' screens. So
 * the form says where each one turns up rather than just labelling the field
 * -- somebody changing the venue should be able to see that it is about to
 * change what the whole chapter sends out.
 *
 * Saves the lot in one press. Field-by-field saving would be fewer clicks
 * and would also mean a half-moved venue -- new hotel, old address -- going
 * out in an invitation.
 */
export function ChapterDetailsView({
  initial,
  canEditMore,
}: {
  initial: ChapterDetails;
  /** True for whoever also has the website's own settings screen. */
  canEditMore: boolean;
}) {
  const [details, setDetails] = useState<ChapterDetails>(initial);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof ChapterDetails>(
    key: K,
    value: ChapterDetails[K],
  ) => {
    setDetails((previous) => ({ ...previous, [key]: value }));
    setSaved(false);
    setError(null);
  };

  // The same rule the server applies, so the button goes quiet before the
  // round trip rather than after it.
  const problem = detailsProblem(details);
  const changed = (Object.keys(initial) as Array<keyof ChapterDetails>).some(
    (key) => details[key] !== initial[key],
  );

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveChapterDetails(details);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
    });
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <header className="mb-5">
          <h1 className="text-xl font-bold text-foreground">Chapter details</h1>
          <p className="mt-0.5 text-sm text-muted">
            Where and when the chapter meets. These go into every invitation,
            the printed poster, the reminder emails and the workshop slides, so
            changing them here changes all of it at once. Admins only.
          </p>
        </header>

        <section className="rounded-2xl border border-border bg-white p-4">
          <Field
            label="Chapter name"
            hint="As members see it, on the board and in the CRM."
            value={details.name}
            onChange={(value) => set("name", value)}
          />

          <div className="mt-4">
            <Field
              label="Venue"
              hint="The name people will look for. In every invitation."
              value={details.venueName}
              onChange={(value) => set("venueName", value)}
            />
          </div>

          <div className="mt-4">
            <Field
              label="Venue address"
              hint="Optional. Used where an invitation needs more than the name."
              value={details.venueAddress}
              onChange={(value) => set("venueAddress", value)}
            />
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[13px] font-bold text-foreground">
                Meeting day
              </span>
              <select
                value={details.meetingDay}
                onChange={(event) => set("meetingDay", event.target.value)}
                className={inputClass}
              >
                {/* A list rather than a box. Every invitation says "come
                    along on <date>", and that date is worked out from this
                    word -- so "Thurs" would quietly empty the date out of
                    six messages. */}
                {MEETING_DAYS.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label="Starts"
              hint="24-hour"
              value={details.meetingStart}
              onChange={(value) => set("meetingStart", value)}
              placeholder="06:45"
            />
            <Field
              label="Ends"
              hint="24-hour"
              value={details.meetingEnd}
              onChange={(value) => set("meetingEnd", value)}
              placeholder="08:30"
            />
          </div>

          <div className="mt-4">
            <Field
              label="Website"
              hint="Optional. Where an invitation points somebody who wants to look first."
              value={details.websiteUrl}
              onChange={(value) => set("websiteUrl", value)}
              placeholder="https://"
            />
          </div>
        </section>

        {problem && changed ? (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
          >
            {problem}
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

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending || !changed || problem !== null}
            onClick={save}
            className="rounded-xl bg-bni px-5 py-3 text-sm font-bold text-white transition disabled:opacity-40"
          >
            {pending ? "Saving…" : "Save the details"}
          </button>
          {saved ? (
            <span className="text-sm font-semibold text-[#1F7A3E]">
              Saved. Every invitation and reminder uses these from now on.
            </span>
          ) : !changed ? (
            <span className="text-sm text-muted">Nothing to save yet.</span>
          ) : null}
        </div>

        <p className="mt-5 text-xs text-ink-muted">
          The chapter&rsquo;s open seats, its PALMS figures and how its workshop
          night is shaped are set when a chapter is created, because they change
          what the board and the closing slides say. Ask whoever set the chapter
          up to change those.
          {canEditMore
            ? " The website’s own settings screen covers the public pages, the charity and the logos."
            : ""}
        </p>
      </div>
    </div>
  );
}

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/20";

function Field({
  label,
  hint,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-bold text-foreground">
        {label}
      </span>
      {hint ? (
        <span className="mb-1.5 block text-xs text-muted">{hint}</span>
      ) : null}
      <input
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </label>
  );
}
