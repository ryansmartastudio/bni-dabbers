"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  rotateWorkshopSecretAction,
  setChapterActiveAction,
  updateChapterAction,
  type ChapterEditValues,
} from "@/actions/platform";
import { ImageUpload } from "@/components/ui/image-upload";
import { FlatSeatEditor } from "@/components/platform/flat-seat-editor";
import { RateField } from "@/components/platform/rate-field";
import {
  assignSeatsToTeams,
  flattenSeats,
  readSeatList,
} from "@/lib/platform/flat-seats";
import {
  conversionRatePreview,
  fractionToPercent,
  percentToFraction,
  rateProblem,
  visitorRatePreview,
} from "@/lib/platform/rates";
import { MAX_SEATS_PER_TEAM, type Team } from "@/lib/workshop/config";

export type ChapterForEdit = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  crmHost: string;
  workshopHost: string;
  members: number;
  visitors: number;
  liveWorkshop: boolean;
  settings: {
    venueName: string;
    venueAddress: string;
    meetingDay: string;
    meetingStart: string;
    meetingEnd: string;
    websiteUrl: string;
    chapterLogoUrl: string | null;
    powerTeamsEnabled: boolean;
    seatCategoriesEnabled: boolean;
    leaderboardEnabled: boolean;
    categoryRoundEnabled: boolean;
    tyfcbAmount: string | null;
    visitorRate: string | null;
    conversionRate: string | null;
    referralsGivenPerMember: string | null;
    referralsReceivedPerMember: string | null;
  };
  teams: Team[];
};

/**
 * Changing a chapter after it exists.
 *
 * The same fields as creating one, minus the two that cannot move: the slug,
 * which is in every link the chapter has been sent and on its printed
 * poster, and the member list, which is a different job with different
 * consequences.
 *
 * Saving is one button for the whole page rather than a save per section.
 * Somebody fixing a venue usually fixes the postcode too, and three
 * confirmations for one correction is worse than one.
 */
export function EditChapterForm({ chapter }: { chapter: ChapterForEdit }) {
  const [values, setValues] = useState({
    name: chapter.name,
    venueName: chapter.settings.venueName,
    venueAddress: chapter.settings.venueAddress,
    meetingDay: chapter.settings.meetingDay,
    meetingStart: chapter.settings.meetingStart,
    meetingEnd: chapter.settings.meetingEnd,
    websiteUrl: chapter.settings.websiteUrl,
    chapterLogoUrl: chapter.settings.chapterLogoUrl ?? "",
    tyfcbAmount: chapter.settings.tyfcbAmount ?? "",
    visitorRate: fractionToPercent(chapter.settings.visitorRate),
    conversionRate: fractionToPercent(chapter.settings.conversionRate),
    referralsGivenPerMember: chapter.settings.referralsGivenPerMember ?? "",
    referralsReceivedPerMember: chapter.settings.referralsReceivedPerMember ?? "",
  });
  const [powerTeams, setPowerTeams] = useState(chapter.settings.powerTeamsEnabled);
  const [seatCategories, setSeatCategories] = useState(
    chapter.settings.seatCategoriesEnabled,
  );
  const [leaderboard, setLeaderboard] = useState(
    chapter.settings.leaderboardEnabled,
  );
  const [categoryRound, setCategoryRound] = useState(
    chapter.settings.categoryRoundEnabled,
  );
  const [seats, setSeats] = useState<Record<string, string[]>>(() => {
    const initial: Record<string, string[]> = {};
    for (const team of chapter.teams) initial[team.id] = [...team.seats];
    return initial;
  });
  // The same seats, as one list. Held alongside the grouped state rather
  // than replacing it, so switching the grouping toggle back and forth does
  // not throw away what was typed in either.
  const [flatSeats, setFlatSeats] = useState(() =>
    flattenSeats(
      Object.fromEntries(chapter.teams.map((team) => [team.id, team.seats])),
    ).join("\n"),
  );
  const [active, setActive] = useState(chapter.isActive);
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function set(key: keyof typeof values, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
    setSaved(false);
    setError(null);
  }

  function save() {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      // Refused here as well as on the server, so the message arrives beside
      // the field rather than at the top of the page after a round trip.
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
      if (!seatCategories) {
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

      const payload: ChapterEditValues = {
        chapterId: chapter.id,
        ...values,
        // Typed as a percentage, stored as the fraction every reader expects.
        visitorRate: percentToFraction(values.visitorRate) ?? "",
        conversionRate: percentToFraction(values.conversionRate) ?? "",
        powerTeamsEnabled: powerTeams,
        seatCategoriesEnabled: seatCategories,
        leaderboardEnabled: leaderboard,
        categoryRoundEnabled: categoryRound,
        seats: seatRows,
      };
      const result = await updateChapterAction(payload);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
    });
  }

  const seatsChanged =
    JSON.stringify(seats) !==
    JSON.stringify(
      Object.fromEntries(chapter.teams.map((team) => [team.id, team.seats])),
    );

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-xl font-bold text-foreground">{chapter.name}</h1>
        <span className="text-xs font-semibold text-ink-muted">{chapter.slug}</span>
        {chapter.liveWorkshop ? (
          <span className="rounded-lg bg-bni px-2 py-0.5 text-[11px] font-bold text-white">
            Workshop live
          </span>
        ) : null}
        <Link href="/platform" className="ml-auto text-sm font-semibold text-muted">
          All chapters
        </Link>
      </div>
      <p className="mt-0.5 text-sm text-muted">
        {chapter.members} {chapter.members === 1 ? "member" : "members"} ·{" "}
        {chapter.visitors} in the pipeline ·{" "}
        <a
          href={`https://${chapter.crmHost}`}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          their CRM
        </a>{" "}
        ·{" "}
        {/* The step after adding somebody below, and it lives on a different
            host from this page -- so it is a link rather than an instruction
            to go and find it. */}
        <a
          href={`https://${chapter.crmHost}/members`}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          invite them
        </a>{" "}
        ·{" "}
        <a
          href={`https://${chapter.workshopHost}`}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          their workshop
        </a>
      </p>

      <Section title="The chapter">
        <Field label="Name">
          <input
            value={values.name}
            onChange={(event) => set("name", event.target.value)}
            className={inputClass}
          />
        </Field>
        <p className="text-xs text-muted">
          The web address stays <strong>{chapter.slug}</strong>. It is in every
          link they have been sent and on their printed poster, so changing it
          would break all of them.
        </p>
      </Section>

      <Section title="When and where they meet">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Venue">
            <input
              value={values.venueName}
              onChange={(event) => set("venueName", event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Address">
            <input
              value={values.venueAddress}
              onChange={(event) => set("venueAddress", event.target.value)}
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
            className={inputClass}
          />
        </Field>
      </Section>

      <Section
        title="Their numbers"
        note="From their own PALMS. The workshop's closing argument is built on these; anything left blank falls back to the shipped defaults."
      >
        <Field label="Referred business, last 12 months">
          <input
            value={values.tyfcbAmount}
            onChange={(event) => set("tyfcbAmount", event.target.value)}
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
              inputMode="decimal"
              className={inputClass}
            />
          </Field>
        </div>
        <ImageUpload
          label="Chapter logo"
          description="Shown on their board and printed poster."
          value={values.chapterLogoUrl}
          onChange={(url) => set("chapterLogoUrl", url)}
          folder="logos/chapter"
          aspect="square"
        />
      </Section>

      <Section
        title="How their night runs"
        note="Round one exists to make members fill their own power team's seats first. A chapter too small to have power teams has nothing to divide, so it runs one longer round instead."
      >
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={powerTeams}
            onChange={(event) => {
              setPowerTeams(event.target.checked);
              setSaved(false);
            }}
            className="mt-0.5 size-4 shrink-0"
          />
          <span>
            <span className="block text-sm font-bold text-foreground">
              They have power teams
            </span>
            <span className="block text-xs text-muted">
              {powerTeams
                ? "Two rounds, own team's seats first, teams scored against each other."
                : "One round of six minutes, any seat, a total for the room and no ranking."}
            </span>
          </span>
        </label>
        <NightToggle
          checked={seatCategories}
          onChange={(value) => {
            setSeatCategories(value);
            setSaved(false);
          }}
          title="Group the open seats by power team"
          on="Seats sit under the four headings, on the board and on the phone."
          off="One flat list of open seats. Each seat keeps its team behind the scenes, so the pipeline map still files a trade correctly."
        />

        <NightToggle
          checked={categoryRound}
          onChange={(value) => {
            setCategoryRound(value);
            setSaved(false);
          }}
          title="Open with a round that collects seats"
          on={
            powerTeams
              ? "Three rounds: the room names the trades it wants, then fills its own team's seats, then any seat. What the room asks for becomes open seats for the two rounds after it, for that session only."
              : "Two rounds: the room names the trades it wants, then fills any seat. What the room asks for becomes open seats for the round after it, for that session only."
          }
          off="The night starts on the seats set below, and the room's job is to fill them."
        />

        <NightToggle
          checked={leaderboard}
          onChange={(value) => {
            setLeaderboard(value);
            setSaved(false);
          }}
          title="Score the workshop"
          on={
            powerTeams
              ? "The board shows each power team's points, and who is ahead."
              : "The board shows who has added the most, and their points."
          }
          off="No scoring. The board shows the room's running total against its target."
        />

        {(powerTeams !== chapter.settings.powerTeamsEnabled ||
          seatCategories !== chapter.settings.seatCategoriesEnabled ||
          leaderboard !== chapter.settings.leaderboardEnabled ||
          categoryRound !== chapter.settings.categoryRoundEnabled) &&
        chapter.liveWorkshop ? (
          <p className="rounded-xl border border-bni bg-surface-muted p-3 text-xs font-semibold text-foreground">
            A workshop is running right now. Changing this mid-session changes
            what the phones and the board are showing.
          </p>
        ) : null}
      </Section>

      <Section
        title="Their open seats"
        note={
          seatCategories
            ? "The four headings stay as a way of grouping seats on the board and filing a trade in the pipeline map, whether or not anybody belongs to one."
            : "One list, shown A\u2013Z on the board and on the phone. Each seat is still filed under a power team behind the scenes, so the pipeline map keeps working \u2014 nobody in the chapter sees it."
        }
      >
        {seatsChanged && chapter.liveWorkshop ? (
          <p className="rounded-xl border border-bni bg-surface-muted p-3 text-xs font-semibold text-foreground">
            A workshop is running. Names already added are filed by seat
            position, so removing a seat re-labels the ones after it.
          </p>
        ) : null}
        {!seatCategories ? (
          <FlatSeatEditor value={flatSeats} onChange={setFlatSeats} />
        ) : (
        <div className="space-y-4">
          {chapter.teams.map((team) => {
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
                        onChange={(event) => {
                          setSaved(false);
                          setSeats((previous) => ({
                            ...previous,
                            [team.id]: (previous[team.id] ?? []).map((value, at) =>
                              at === index ? event.target.value : value,
                            ),
                          }));
                        }}
                        className={inputClass}
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${seat || "this seat"}`}
                        onClick={() => {
                          setSaved(false);
                          setSeats((previous) => ({
                            ...previous,
                            [team.id]: (previous[team.id] ?? []).filter(
                              (_, at) => at !== index,
                            ),
                          }));
                        }}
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
                  onClick={() => {
                    setSaved(false);
                    setSeats((previous) => ({
                      ...previous,
                      [team.id]: [...(previous[team.id] ?? []), ""],
                    }));
                  }}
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

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl border border-border bg-surface-muted p-3 text-sm font-semibold text-bni"
        >
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className="mt-4 rounded-2xl border border-border bg-surface-muted p-3 text-sm font-semibold text-foreground">
          Saved.
        </p>
      ) : null}

      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={save}
          className="rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          {pending ? "Saving" : "Save changes"}
        </button>
        <Link href="/platform" className="text-sm font-semibold text-muted">
          Back
        </Link>
      </div>

      <Section
        title="Their workshop link"
        note="Only its fingerprint is stored, so the current one cannot be shown again. Generating a new one stops the old one working immediately."
      >
        {newSecret ? (
          <div className="rounded-xl border border-bni bg-white p-3">
            <p className="break-all font-mono text-xs text-foreground">
              https://{chapter.workshopHost}/admin/{newSecret}
            </p>
            <p className="mt-2 text-xs font-semibold text-foreground">
              Copy it now. It will not be shown again.
            </p>
          </div>
        ) : null}
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await rotateWorkshopSecretAction(chapter.id);
              if (result.ok) setNewSecret(result.secret);
              else setError(result.error);
            })
          }
          className="rounded-xl border border-border px-3 py-2 text-sm font-semibold text-foreground disabled:opacity-50"
        >
          Generate a new link
        </button>
      </Section>

      <Section
        title={active ? "Switch this chapter off" : "Switch this chapter back on"}
        note={
          active
            ? "Their addresses stop answering. Nothing is deleted — their members, pipeline and workshop history stay exactly as they are."
            : "Their addresses start answering again, with everything as they left it."
        }
      >
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await setChapterActiveAction(chapter.id, !active);
              setActive(!active);
            })
          }
          className={`rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-50 ${
            active
              ? "border border-bni text-bni"
              : "bg-bni text-white"
          }`}
        >
          {active ? "Switch off" : "Switch back on"}
        </button>
      </Section>
    </div>
  );
}


/**
 * One decision about how the night reads, as a checkbox that explains both
 * answers.
 *
 * The description changes with the state rather than describing only the
 * "on" case, because whoever is setting a chapter up has never seen either
 * board and "Score the night" alone does not say what the alternative is.
 */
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
