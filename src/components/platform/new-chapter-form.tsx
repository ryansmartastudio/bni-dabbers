"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { createChapterAction, type ChapterFormValues } from "@/actions/platform";
import { ImageUpload } from "@/components/ui/image-upload";
import { memberCsvTemplate } from "@/lib/platform/member-csv";
import { FlatSeatEditor } from "@/components/platform/flat-seat-editor";
import { RateField } from "@/components/platform/rate-field";
import { assignSeatsToTeams, readSeatList } from "@/lib/platform/flat-seats";
import {
  conversionRatePreview,
  percentToFraction,
  rateProblem,
  visitorRatePreview,
} from "@/lib/platform/rates";
import { chapterCrmHost, chapterWorkshopHost, chapterSlugProblem } from "@/lib/chapter-host";
import { MAX_SEATS_PER_TEAM, type Team } from "@/lib/workshop/config";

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
 *
 * The first question is what they are getting, because the answer removes
 * most of the page. A chapter being launched wants the CRM working and its
 * members in it; the workshop is a later decision and sometimes never a
 * decision at all, and making somebody name twenty seats and four PALMS
 * figures to get a pipeline was asking them to set up a thing they had not
 * asked for.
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
    visitorRate: "",
    conversionRate: "",
    referralsGivenPerMember: "",
    referralsReceivedPerMember: "",
    membersCsv: "",
  });
  // What they are getting. CRM-only hides everything about the night, and
  // the workshop can be switched on later from the chapter's own page.
  const [workshop, setWorkshop] = useState(true);
  // A big chapter divides into power teams and runs two rounds; a small one
  // has nothing to divide and runs one.
  const [powerTeams, setPowerTeams] = useState(true);
  const [seatCategories, setSeatCategories] = useState(true);
  const [leaderboard, setLeaderboard] = useState(true);
  const [categoryRound, setCategoryRound] = useState(false);
  // A list per team, not a fixed grid: chapters have different numbers of
  // seats open, and the twenty here are only a starting point.
  const [seats, setSeats] = useState<Record<string, string[]>>(() => {
    const initial: Record<string, string[]> = {};
    for (const team of template) initial[team.id] = [...team.seats];
    return initial;
  });
  // The same seats as one list, for a chapter that does not group them.
  // Starts empty rather than from the template: a chapter entering a flat
  // list is pasting its own, and twenty of somebody else's to delete first
  // is worse than a blank box.
  const [flatSeats, setFlatSeats] = useState("");
  const [csvName, setCsvName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    slug: string;
    /** Null when they were created as a CRM and nothing else. */
    secret: string | null;
    members: number;
  } | null>(null);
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
      // Refused here as well as on the server, so the message arrives beside
      // the field rather than after a round trip.
      const bad =
        rateProblem(values.visitorRate, "The visitor rate") ??
        rateProblem(values.conversionRate, "The conversion rate");
      if (bad) {
        setError(bad);
        return;
      }

      // A chapter that does not group its seats enters them as one list, and
      // the team each seat needs is worked out rather than asked for.
      let seatRows = seats;
      if (workshop && !seatCategories) {
        const assigned = assignSeatsToTeams(readSeatList(flatSeats));
        if (!assigned.ok) {
          setError(assigned.error);
          return;
        }
        seatRows = {};
        for (const row of assigned.seats) {
          (seatRows[row.teamId] ??= []).push(row.name);
        }
      }

      const payload: ChapterFormValues = {
        ...values,
        // Typed as a percentage, stored as the fraction every reader expects.
        visitorRate: percentToFraction(values.visitorRate) ?? "",
        conversionRate: percentToFraction(values.conversionRate) ?? "",
        seats: seatRows,
        powerTeamsEnabled: powerTeams,
        seatCategoriesEnabled: seatCategories,
        leaderboardEnabled: leaderboard,
        categoryRoundEnabled: categoryRound,
        workshopEnabled: workshop,
      };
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
          {done.members === 0
            ? "Nobody is in it yet. Add them on the chapter's own page — by hand or from a spreadsheet — and they sign in with the address on their member record."
            : `${done.members} ${done.members === 1 ? "member" : "members"} added. They sign in with the address on their own member record.`}
        </p>

        <dl className="mt-5 space-y-3">
          <Fact label="Their CRM" value={`https://${chapterCrmHost(done.slug)}`} />
          {done.secret ? (
            <>
              <Fact
                label="Their workshop"
                value={`https://${chapterWorkshopHost(done.slug)}`}
              />
              <Fact
                label="Workshop admin link"
                value={`https://${chapterWorkshopHost(done.slug)}/admin/${done.secret}`}
              />
            </>
          ) : null}
        </dl>

        {done.secret ? (
          <p className="mt-4 rounded-2xl border border-bni bg-surface-muted p-3 text-sm font-semibold text-foreground">
            Copy that admin link somewhere safe now. Only its fingerprint is
            stored, so it cannot be shown again — if it is lost, generate another.
          </p>
        ) : (
          <p className="mt-4 rounded-2xl border border-border bg-surface-muted p-3 text-sm text-foreground">
            No workshop yet, which is what you asked for. Their page can
            generate the admin link whenever they want one, and the seats and
            the night&rsquo;s options are all editable there.
          </p>
        )}

        {/* The one thing somebody always asks next, and the answer is on a
            different host from the page they are reading. */}
        <p className="mt-4 rounded-2xl border border-border bg-surface-muted p-3 text-sm text-foreground">
          <span className="font-bold">To get them in:</span> add their members
          below, then open{" "}
          <span className="break-all font-mono text-xs">
            {chapterCrmHost(done.slug)}/members
          </span>{" "}
          and send the welcome email. It tells each of them where their
          pipeline is and how to sign in.
        </p>

        <p className="mt-4 text-xs text-muted">
          Their addresses need DNS pointing at this app before they resolve.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link
            href={`/platform/${done.slug}`}
            className="inline-block rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white"
          >
            {done.members === 0 ? "Add their members" : "Open the chapter"}
          </Link>
          <Link href="/platform" className="text-sm font-semibold text-muted">
            Back to the chapters
          </Link>
        </div>
      </div>
    );
  }

  const ready =
    values.name.trim() !== "" && values.slug.trim() !== "" && !slugProblem;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
      <h1 className="text-xl font-bold text-foreground">Add a chapter</h1>
      <p className="mt-0.5 text-sm text-muted">
        They get their own members and their own data, and none of it is
        visible to any other chapter. Only the name and the web address are
        required — everything else can be filled in later on their own page.
      </p>

      <Section
        title="What they are getting"
        note="Not a decision to agonise over: the workshop can be switched on from their own page whenever they want it."
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice
            picked={!workshop}
            onPick={() => setWorkshop(false)}
            title="The CRM only"
            what="Their visitor pipeline, their members and their follow-ups. Nothing about the night to fill in."
          />
          <Choice
            picked={workshop}
            onPick={() => setWorkshop(true)}
            title="The CRM and the workshop"
            what="Both, with the night's options, its open seats and their own figures set below."
          />
        </div>
      </Section>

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
        {/* Up here rather than with the workshop's figures, because the CRM
            puts it at the top of every email it sends on their behalf. A
            chapter with no workshop still needs it. */}
        <ImageUpload
          label="Chapter logo"
          description="Optional. Shown on their board, their printed poster and the top of their emails. PNG or SVG with a transparent background works best."
          value={values.chapterLogoUrl}
          onChange={(url) => set("chapterLogoUrl", url)}
          folder="logos/chapter"
          aspect="square"
        />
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

      {workshop ? (
      <>
      <Section
        title="Their numbers"
        note="From their own PALMS. The workshop's closing argument is built entirely on these, so a chapter that knows its figures should give them — anything left blank falls back to Dabbers'."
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
        <div className="grid gap-3 sm:grid-cols-2">
          <RateField
            label="Visitor rate"
            what="The visitor rate"
            value={values.visitorRate}
            onChange={(value) => set("visitorRate", value)}
            preview={visitorRatePreview}
            placeholder="25"
          />
          <RateField
            label="Conversion rate"
            what="The conversion rate"
            value={values.conversionRate}
            onChange={(value) => set("conversionRate", value)}
            preview={conversionRatePreview}
            placeholder="28.3"
          />
          <Field label="Referrals given" hint="Per member, per month.">
            <input
              value={values.referralsGivenPerMember}
              onChange={(event) =>
                set("referralsGivenPerMember", event.target.value)
              }
              placeholder="4.6"
              inputMode="decimal"
              className={inputClass}
            />
          </Field>
          <Field label="Referrals received" hint="Per member, per month.">
            <input
              value={values.referralsReceivedPerMember}
              onChange={(event) =>
                set("referralsReceivedPerMember", event.target.value)
              }
              placeholder="4.8"
              inputMode="decimal"
              className={inputClass}
            />
          </Field>
        </div>
      </Section>

      <Section
        title="How their night runs"
        note="Round one exists to make members fill their own power team's seats first. A chapter too small to have power teams has nothing to divide, so it runs one longer round instead."
      >
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={powerTeams}
            onChange={(event) => setPowerTeams(event.target.checked)}
            className="mt-0.5 size-4 shrink-0"
          />
          <span>
            <span className="block text-sm font-bold text-foreground">
              They have power teams
            </span>
            <span className="block text-xs text-muted">
              {powerTeams
                ? "Two rounds: four minutes on their own team's seats, then two on any seat. Teams are scored against each other."
                : "One round of six minutes, any seat, with no team scoring \u2014 just a total for the room. Members sign in, pick a seat and add a contact."}
            </span>
          </span>
        </label>

        <NightToggle
          checked={seatCategories}
          onChange={setSeatCategories}
          title="Group the open seats by power team"
          on="Seats sit under the four headings, on the board and on the phone."
          off="One flat list of open seats. Each seat keeps its team behind the scenes, so the pipeline map still files a trade correctly."
        />

        <NightToggle
          checked={categoryRound}
          onChange={setCategoryRound}
          title="Open with a round that collects seats"
          on={
            powerTeams
              ? "Three rounds: the room names the trades it wants, then fills its own team's seats, then any seat. What the room asks for becomes open seats for the two rounds after it."
              : "Two rounds: the room names the trades it wants, then fills any seat. What the room asks for becomes open seats for the round after it."
          }
          off="The night starts on the seats set below, and the room's job is to fill them."
        />

        <NightToggle
          checked={leaderboard}
          onChange={setLeaderboard}
          title="Score the workshop"
          on={
            powerTeams
              ? "The board shows each power team's points, and who is ahead."
              : "The board shows who has added the most, and their points."
          }
          off="No scoring. The board shows the room's running total against its target."
        />
      </Section>

      <Section
        title="Their open seats"
        note={
          powerTeams
            ? "Pre-filled with Dabbers' twenty as a starting point. Rename any that do not match — the pipeline map files a visitor's trade by these names."
            : seatCategories
              ? "Pre-filled with Dabbers' twenty as a starting point. The four headings stay as a way of grouping seats on the board, even though nobody belongs to one."
              : "One list, shown A\u2013Z on the board and on the phone. Each seat is still filed under a power team behind the scenes, so the pipeline map keeps working \u2014 nobody in the chapter sees it."
        }
      >
        {!seatCategories ? (
          <FlatSeatEditor value={flatSeats} onChange={setFlatSeats} />
        ) : (
        <div className="space-y-4">
          {template.map((team) => {
            const rows = seats[team.id] ?? [];
            return (
              <div key={team.id}>
                <p
                  className="text-[11px] font-bold uppercase tracking-[0.08em]"
                  style={{ color: team.accent }}
                >
                  {team.name}
                  <span className="ml-2 font-semibold text-muted">
                    {rows.length} {rows.length === 1 ? "seat" : "seats"}
                  </span>
                </p>
                <div className="mt-1.5 space-y-1.5">
                  {rows.map((seat, index) => (
                    <div key={`${team.id}:${index}`} className="flex gap-1.5">
                      <input
                        value={seat}
                        onChange={(event) =>
                          setSeats((previous) => ({
                            ...previous,
                            [team.id]: (previous[team.id] ?? []).map((value, at) =>
                              at === index ? event.target.value : value,
                            ),
                          }))
                        }
                        className={inputClass}
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${seat || "this seat"}`}
                        onClick={() =>
                          setSeats((previous) => ({
                            ...previous,
                            [team.id]: (previous[team.id] ?? []).filter(
                              (_, at) => at !== index,
                            ),
                          }))
                        }
                        className="shrink-0 rounded-xl border border-border px-3 text-sm font-bold text-muted transition hover:text-bni"
                      >
                        &minus;
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={rows.length >= MAX_SEATS_PER_TEAM}
                  onClick={() =>
                    setSeats((previous) => ({
                      ...previous,
                      [team.id]: [...(previous[team.id] ?? []), ""],
                    }))
                  }
                  className="mt-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-bold text-foreground disabled:opacity-50"
                >
                  Add a seat
                </button>
              </div>
            );
          })}
        </div>
        )}
      </Section>
      </>
      ) : null}

      <Section
        title="Their members"
        note="Optional, and often better done afterwards. Paste from a spreadsheet — a header row of Name, Email, Company, Seat is enough; Phone and Power team are optional. Leave it empty and the chapter is created with nobody in it, ready for its list whenever it arrives."
      >
        <div className="flex flex-wrap items-center gap-3">
          <label className="cursor-pointer rounded-xl border border-border px-3 py-2 text-sm font-semibold text-foreground">
            Choose a CSV
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setCsvName(file.name);
                set("membersCsv", await file.text());
                // Lets the same file be picked again after a correction.
                event.target.value = "";
              }}
            />
          </label>
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(memberCsvTemplate())}`}
            download="chapter-members-template.csv"
            className="text-sm font-semibold text-foreground underline underline-offset-2"
          >
            Download the template
          </a>
          {csvName ? (
            <span className="text-xs text-muted">{csvName}</span>
          ) : null}
        </div>
        <textarea
          value={values.membersCsv}
          onChange={(event) => {
            setCsvName(null);
            set("membersCsv", event.target.value);
          }}
          rows={8}
          placeholder={"Name,Email,Company,Seat\nJane Smith,jane@example.co.uk,Smith Ltd,Accountant"}
          className={`${inputClass} font-mono text-xs`}
        />
        {/* The file simply fills the box. Seeing what was read beats a file
            name and a promise, and a wrong column is obvious at a glance. */}
        <p className="text-xs text-muted">
          A chosen file fills the box above, so you can see what was read
          before anything is created.
        </p>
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


/** One of two answers to a question, picked by clicking it. */
function Choice({
  picked,
  onPick,
  title,
  what,
}: {
  picked: boolean;
  onPick: () => void;
  title: string;
  what: string;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={picked}
      className={`rounded-xl border p-3 text-left transition ${
        picked
          ? "border-bni bg-surface-muted"
          : "border-border bg-white hover:border-bni/40"
      }`}
    >
      <span className="block text-sm font-bold text-foreground">{title}</span>
      <span className="mt-0.5 block text-xs text-muted">{what}</span>
    </button>
  );
}

/** One decision about how the night reads, explaining both answers. */
function NightToggle({
  checked,
  onChange,
  title,
  on,
  off,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  on: string;
  off: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 shrink-0"
      />
      <span>
        <span className="block text-sm font-bold text-foreground">{title}</span>
        <span className="block text-xs text-muted">{checked ? on : off}</span>
      </span>
    </label>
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
