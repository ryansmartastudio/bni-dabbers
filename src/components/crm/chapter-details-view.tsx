"use client";

import { useState, useTransition } from "react";
import {
  saveChapterDetails,
  saveChapterFigures,
} from "@/actions/chapter-details";
import {
  detailsProblem,
  type ChapterDetails,
} from "@/lib/chapter-details";
import {
  figuresProblem,
  type ChapterFigures,
} from "@/lib/chapter-figures";
import { MEETING_DAYS } from "@/lib/meeting-date";
import {
  conversionRatePreview,
  visitorRatePreview,
} from "@/lib/platform/rates";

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
  initialFigures,
  tyfcbSynced,
  canEditMore,
}: {
  initial: ChapterDetails;
  initialFigures: ChapterFigures;
  /** A BNI Connect URL overwrites the TYFCB figure monthly. */
  tyfcbSynced: boolean;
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

        <ChapterFiguresForm
          initial={initialFigures}
          tyfcbSynced={tyfcbSynced}
        />

        <p className="mt-5 text-xs text-ink-muted">
          The chapter&rsquo;s open seats and how its workshop night is shaped
          are set when a chapter is created, because they change the shape of
          the session itself. Ask whoever set the chapter up to change those.
          {canEditMore
            ? " The website’s own settings screen covers the public pages, the charity and the logos."
            : ""}
        </p>
      </div>
    </div>
  );
}

/**
 * The five numbers the closing slides argue from.
 *
 * Its own form and its own save, because these change on a different clock:
 * the referral figures move every month when PALMS comes out, the venue
 * almost never.
 *
 * The two rates show the sentence the projector will print, live, under the
 * box. That is not decoration either -- a chapter once typed 1.6 into the
 * visitor rate, meaning visitors per member per year, and the number looks
 * perfectly reasonable sitting in an input. It only reads as wrong once it
 * is a sentence: "160% come along as visitors".
 */
function ChapterFiguresForm({
  initial,
  tyfcbSynced,
}: {
  initial: ChapterFigures;
  tyfcbSynced: boolean;
}) {
  const [figures, setFigures] = useState<ChapterFigures>(initial);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof ChapterFigures>(key: K, value: string) => {
    setFigures((previous) => ({ ...previous, [key]: value }));
    setSaved(false);
    setError(null);
  };

  const problem = figuresProblem(figures);
  const changed = (Object.keys(initial) as Array<keyof ChapterFigures>).some(
    (key) => figures[key] !== initial[key],
  );

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveChapterFigures(figures);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
    });
  }

  return (
    <section className="mt-5 rounded-2xl border border-border bg-white p-4">
      <h2 className="text-base font-bold text-foreground">
        The chapter&rsquo;s figures
      </h2>
      <p className="mt-0.5 text-xs leading-relaxed text-muted">
        Straight off PALMS. These drive the workshop&rsquo;s closing slides and
        the &ldquo;what this means&rdquo; panel in the invite toolkit. Leave any
        of them blank and a shipped average is used instead, which is why a
        blank is better than a guess. The member count is not here &mdash; it is
        counted from the roster.
      </p>

      <div className="mt-4">
        <Field
          label="Thank You For The Business, last 12 months"
          hint={
            tyfcbSynced
              ? "Synced from BNI Connect each month, so anything typed here is replaced at the next sync."
              : "In pounds. Leave blank if the chapter publishes no figure."
          }
          value={figures.tyfcbAmount}
          onChange={(value) => set("tyfcbAmount", value)}
          placeholder="5939467"
        />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <Field
            label="Visitor rate"
            hint="Of the names on a list, the share who actually come along. A percentage."
            value={figures.visitorRatePercent}
            onChange={(value) => set("visitorRatePercent", value)}
            placeholder="25"
          />
          <p className="mt-1.5 text-xs text-ink-muted">
            {visitorRatePreview(figures.visitorRatePercent)}
          </p>
        </div>
        <div>
          <Field
            label="Conversion rate"
            hint="Of the visitors who come, the share who join. A percentage."
            value={figures.conversionRatePercent}
            onChange={(value) => set("conversionRatePercent", value)}
            placeholder="28.3"
          />
          <p className="mt-1.5 text-xs text-ink-muted">
            {conversionRatePreview(figures.conversionRatePercent)}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field
          label="Referrals given"
          hint="Per member, per month."
          value={figures.referralsGivenPerMember}
          onChange={(value) => set("referralsGivenPerMember", value)}
          placeholder="4.6"
        />
        <Field
          label="Referrals received"
          hint="Per member, per month."
          value={figures.referralsReceivedPerMember}
          onChange={(value) => set("referralsReceivedPerMember", value)}
          placeholder="4.8"
        />
      </div>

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
          {pending ? "Saving…" : "Save the figures"}
        </button>
        {saved ? (
          <span className="text-sm font-semibold text-[#1F7A3E]">
            Saved. The next workshop argues from these.
          </span>
        ) : !changed ? (
          <span className="text-sm text-muted">Nothing to save yet.</span>
        ) : null}
      </div>
    </section>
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
