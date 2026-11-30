"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { createChapterAction, type ChapterFormValues } from "@/actions/platform";
import { chapterCrmHost, chapterWorkshopHost, chapterSlugProblem } from "@/lib/chapter-host";
import type { Team } from "@/lib/workshop/config";

/**
 * Adding a chapter.
 *
 * One page rather than a wizard. Everything here is a fact somebody already
 * has in front of them when they sit down to do this, and splitting it over
 * four steps would only hide how little there is.
 *
 * The two addresses are shown as they are typed, because the slug is the one
 * decision that is awkward to change later -- it is in every link the chapter
 * will ever be sent.
 */
export function NewChapterForm({ template }: { template: Team[] }) {
  const [values, setValues] = useState({
    name: "",
    slug: "",
    venueName: "",
    venueAddress: "",
    meetingDay: "Thursday",
    meetingStart: "06:45",
    meetingEnd: "08:30",
    websiteUrl: "",
    chapterLogoUrl: "",
    tyfcbAmount: "",
    membersCsv: "",
  });
  const [seats, setSeats] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const team of template) {
      team.seats.forEach((seat, index) => {
        initial[`${team.id}:${index}`] = seat;
      });
    }
    return initial;
  });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ slug: string; secret: string; members: number } | null>(null);
  const [pending, startTransition] = useTransition();

  const slugProblem = useMemo(
    () => (values.slug.trim() === "" ? null : chapterSlugProblem(values.slug.trim().toLowerCase())),
    [values.slug],
  );

  function set(key: keyof typeof values, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
    setError(null);
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const payload: ChapterFormValues = { ...values, seats };
      const result = await createChapterAction(payload);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDone({ slug: result.slug, secret: result.secret, members: result.members });
    });
  }

  if (done) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <h1 className="text-xl font-bold text-foreground">
          {values.name} is set up.
        </h1>
        <p className="mt-1 text-sm text-muted">
          {done.members} {done.members === 1 ? "member" : "members"} added. They
          sign in with the address on their own member record.
        </p>

        <dl className="mt-5 space-y-3">
          <Fact label="Their CRM" value={`https://${chapterCrmHost(done.slug)}`} />
          <Fact label="Their workshop" value={`https://${chapterWorkshopHost(done.slug)}`} />
          <Fact
            label="Workshop admin link"
            value={`https://${chapterWorkshopHost(done.slug)}/admin/${done.secret}`}
          />
        </dl>

        <p className="mt-4 rounded-2xl border border-bni bg-surface-muted p-3 text-sm font-semibold text-foreground">
          Copy that admin link somewhere safe now. Only its fingerprint is
          stored, so it cannot be shown again — if it is lost, generate another.
        </p>

        <p className="mt-4 text-xs text-muted">
          Their addresses need DNS pointing at this app before they resolve.
        </p>

        <Link
          href="/platform"
          className="mt-5 inline-block rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white"
        >
          Back to the chapters
        </Link>
      </div>
    );
  }

  const ready =
    values.name.trim() !== "" && values.slug.trim() !== "" && !slugProblem;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
      <h1 className="text-xl font-bold text-foreground">Add a chapter</h1>
      <p className="mt-0.5 text-sm text-muted">
        They get their own CRM, their own workshop and their own members. None
        of it is visible to any other chapter.
      </p>

      <Section title="The chapter">
        <Field label="Name" hint="As they say it. It appears on their board and in their emails.">
          <input
            value={values.name}
            onChange={(event) => set("name", event.target.value)}
            placeholder="BNI Crewe"
            className={inputClass}
          />
        </Field>
        <Field
          label="Web address"
          hint="Lowercase letters, numbers and hyphens. Awkward to change later."
        >
          <input
            value={values.slug}
            onChange={(event) => set("slug", event.target.value.toLowerCase())}
            placeholder="crewe"
            className={inputClass}
          />
          {slugProblem ? (
            <p className="mt-1 text-xs font-semibold text-bni">{slugProblem}</p>
          ) : values.slug.trim() ? (
            <p className="mt-1 text-xs text-muted">
              {chapterWorkshopHost(values.slug.trim())} ·{" "}
              {chapterCrmHost(values.slug.trim())}
            </p>
          ) : null}
        </Field>
      </Section>

      <Section title="When and where they meet">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Venue">
            <input
              value={values.venueName}
              onChange={(event) => set("venueName", event.target.value)}
              placeholder="The Grand Hotel"
              className={inputClass}
            />
          </Field>
          <Field label="Address">
            <input
              value={values.venueAddress}
              onChange={(event) => set("venueAddress", event.target.value)}
              placeholder="Crewe, CW1 2AB"
              className={inputClass}
            />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Day">
            <input
              value={values.meetingDay}
              onChange={(event) => set("meetingDay", event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="From">
            <input
              value={values.meetingStart}
              onChange={(event) => set("meetingStart", event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="To">
            <input
              value={values.meetingEnd}
              onChange={(event) => set("meetingEnd", event.target.value)}
              className={inputClass}
            />
          </Field>
        </div>
        <Field label="Their BNI page" hint="Optional.">
          <input
            value={values.websiteUrl}
            onChange={(event) => set("websiteUrl", event.target.value)}
            placeholder="www.bni-ce.co.uk/…"
            className={inputClass}
          />
        </Field>
      </Section>

      <Section
        title="Their numbers"
        note="Typed in, not synced. New chapters have no BNI Connect link here."
      >
        <Field label="Referred business, last 12 months" hint="Optional. Just the number.">
          <input
            value={values.tyfcbAmount}
            onChange={(event) => set("tyfcbAmount", event.target.value)}
            placeholder="1250000"
            inputMode="numeric"
            className={inputClass}
          />
        </Field>
        <Field label="Logo URL" hint="Optional. Shown on their board and poster.">
          <input
            value={values.chapterLogoUrl}
            onChange={(event) => set("chapterLogoUrl", event.target.value)}
            className={inputClass}
          />
        </Field>
      </Section>

      <Section
        title="Their open seats"
        note="Pre-filled with Dabbers' twenty as a starting point. Rename any that do not match — the pipeline map files a visitor's trade by these names."
      >
        <div className="space-y-4">
          {template.map((team) => (
            <div key={team.id}>
              <p
                className="text-[11px] font-bold uppercase tracking-[0.08em]"
                style={{ color: team.accent }}
              >
                {team.name}
              </p>
              <div className="mt-1.5 space-y-1.5">
                {team.seats.map((_, index) => (
                  <input
                    key={`${team.id}:${index}`}
                    value={seats[`${team.id}:${index}`] ?? ""}
                    onChange={(event) =>
                      setSeats((previous) => ({
                        ...previous,
                        [`${team.id}:${index}`]: event.target.value,
                      }))
                    }
                    className={inputClass}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Their members"
        note="Paste from a spreadsheet. A header row of Name, Email, Company, Seat is enough; Phone and Power team are optional."
      >
        <textarea
          value={values.membersCsv}
          onChange={(event) => set("membersCsv", event.target.value)}
          rows={8}
          placeholder={"Name,Email,Company,Seat\nJane Smith,jane@example.co.uk,Smith Ltd,Accountant"}
          className={`${inputClass} font-mono text-xs`}
        />
      </Section>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl border border-border bg-surface-muted p-3 text-sm font-semibold text-bni"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          disabled={!ready || pending}
          onClick={submit}
          className="rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          {pending ? "Setting it up" : "Create the chapter"}
        </button>
        <Link href="/platform" className="text-sm font-semibold text-muted">
          Cancel
        </Link>
      </div>
    </div>
  );
}

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-foreground outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/20";

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6 rounded-2xl border border-border bg-white p-4">
      <h2 className="text-sm font-bold text-foreground">{title}</h2>
      {note ? <p className="mt-0.5 text-xs text-muted">{note}</p> : null}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-xs font-bold text-foreground">{label}</span>
      {hint ? <span className="ml-2 text-[11px] text-muted">{hint}</span> : null}
      <div className="mt-1">{children}</div>
    </label>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-white p-3">
      <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
        {label}
      </dt>
      <dd className="mt-1 break-all font-mono text-xs text-foreground">{value}</dd>
    </div>
  );
}
