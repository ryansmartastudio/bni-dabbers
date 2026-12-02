"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState, useTransition } from "react";
import {
  addWorkshopCategory,
  addWorkshopContact,
  joinWorkshopAsGuest,
  joinWorkshopSession,
  leaveWorkshopSession,
} from "@/actions/workshop";
import { Confetti } from "@/components/workshop/confetti";
import { ContactImport } from "@/components/workshop/contact-import";
import { JoinStep } from "@/components/workshop/join-step";
import { useStoredIdentity } from "@/components/workshop/team-store";
import { formatClock, useSnapshot } from "@/components/workshop/use-snapshot";
import {
  NAMES_PER_SEAT,
  OTHER_SEAT,
  getTeam,
  isTeamId,
  type TeamId,
  type TeamSlot,
} from "@/lib/workshop/config";
import type { WorkshopSnapshot } from "@/lib/workshop/snapshot";
import type { RosterMember } from "@/lib/workshop/roster";
import type { ParsedContact } from "@/lib/workshop/vcard";
import {
  useChapterName,
  useChapterTeams,
  useLeaderboard,
  useNightShape,
  usePowerTeams,
  useSeatCategories,
  useSessionTeams,
} from "@/components/workshop/teams-context";
import { BNI_CATEGORIES, allBniCategories } from "@/lib/workshop/bni-categories";
import {
  tradeHolder,
  type MemberTrade,
} from "@/lib/workshop/member-trades";
import { normaliseText } from "@/lib/workshop/normalise";
import { phoneStageLabel } from "@/lib/workshop/stage-copy";

const POLL_MS = 2500;

type Chosen = { team: TeamId; index: number };
type FormState = { name: string; company: string; category: string; phone: string; email: string };

const EMPTY_FORM: FormState = { name: "", company: "", category: "", phone: "", email: "" };

function buzz(pattern: number | number[]) {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Vibration is a nicety; never let it break a submission.
    }
  }
}

export function MemberApp({
  initial,
  roster,
  memberTrades,
}: {
  initial: WorkshopSnapshot;
  roster: RosterMember[];
  /** Trades the chapter's own members hold, so the room is not offered them. */
  memberTrades: MemberTrade[];
}) {
  const reduced = useReducedMotion() ?? false;
  const { snapshot, secondsLeft } = useSnapshot(initial, POLL_MS);

  const [storedIdentity, setIdentity] = useStoredIdentity();
  // A phone that signed in to an earlier session starts again from the list.
  // Carrying it over would have put someone on Harry's lobby for merely
  // opening the page, rather than for being in the room.
  const identity =
    storedIdentity && storedIdentity.sessionId === snapshot.sessionId
      ? storedIdentity
      : null;
  const myTeam = identity?.team ?? null;
  const [joinError, setJoinError] = useState<string | null>(null);
  const [movingTeam, setMovingTeam] = useState(false);
  const [picked, setPicked] = useState<Chosen | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; points: number } | null>(null);
  const [justFilled, setJustFilled] = useState<string | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const [isPending, startTransition] = useTransition();

  function join(name: string, team: TeamSlot) {
    buzz(10);
    setJoinError(null);
    startTransition(async () => {
      const result = await joinWorkshopSession(name, team);
      if (!result.ok) {
        setJoinError(result.error ?? "Couldn't sign you in. Try again.");
        return;
      }
      // Only remember the identity once the server has it, so a failed join
      // doesn't leave the phone thinking it is signed in.
      setIdentity({ name, team, sessionId: snapshot.sessionId });
      setMovingTeam(false);
    });
  }

  const roundOpen = snapshot.state === "round1" || snapshot.state === "round2";

  // Derived rather than cleared in an effect, so a round closing mid-form drops
  // straight back to the holding screen without an extra render.
  const chosen = roundOpen ? picked : null;
  const setChosen = setPicked;

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(id);
  }, [toast]);

  function submit() {
    if (!myTeam || !chosen) return;
    setError(null);
    buzz(10);

    startTransition(async () => {
      const result = await addWorkshopContact({
        submitterName: identity?.name,
        submitterTeam: myTeam,
        seatTeam: chosen.team,
        seatIndex: chosen.index,
        contactName: form.name,
        company: form.company,
        category: form.category,
        phone: form.phone,
        email: form.email,
      });

      if (!result.ok) {
        setError(result.error ?? "Something went wrong. Try again.");
        buzz([40, 60, 40]);
        return;
      }

      // Celebrate only once the server has actually accepted it — a duplicate
      // or a blocked member must never get confetti first and a retraction after.
      setConfettiKey((k) => k + 1);
      buzz([12, 40, 18]);
      setToast({
        text:
          result.points === 3
            ? "Seat already full — triple points!"
            : `Added to ${result.category}`,
        points: result.points ?? 1,
      });
      setJustFilled(`${result.seatTeam}:${result.seatIndex}`);
      setForm(EMPTY_FORM);
      setChosen(null);
      window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    });
  }

  /**
   * Puts one trade on the board.
   *
   * No confetti and no points: this round is not scored, and dressing it up
   * as scoring would start a race to type anything at all. The feedback that
   * matters is the trade appearing on the wall, which the board does.
   */
  function addCategory(name: string) {
    setError(null);
    buzz(8);
    startTransition(async () => {
      const result = await addWorkshopCategory(name, identity?.name);
      if (!result.ok) {
        setError(result.error ?? "Couldn't add that. Try again.");
        buzz([40, 60, 40]);
        return;
      }
      setToast({ text: `${result.name} added to the board`, points: 0 });
    });
  }

  function joinAsGuest(name: string, company: string, team: TeamSlot) {
    buzz(10);
    setJoinError(null);
    startTransition(async () => {
      const result = await joinWorkshopAsGuest(name, company, team);
      if (!result.ok) {
        setJoinError(result.error ?? "Couldn't sign you in. Try again.");
        return;
      }
      setIdentity({
        name: `${name.trim()} (${company.trim()})`,
        team,
        sessionId: snapshot.sessionId,
      });
    });
  }

  function notMe() {
    const previous = identity;
    setIdentity(null);
    setMovingTeam(false);
    if (!previous) return;
    // Take them off the board as well, or the lobby keeps counting them.
    startTransition(async () => {
      await leaveWorkshopSession(previous.name);
    });
  }

  function applyImport(contact: ParsedContact) {
    setForm((current) => ({
      ...current,
      name: contact.name || current.name,
      company: contact.company || current.company,
      phone: contact.phone || current.phone,
      email: contact.email || current.email,
    }));
    setError(null);
    buzz(8);

    // The phone's contact picker cannot return a company — the spec has no
    // such property — so an import from it always leaves that one field
    // empty. Put the cursor there, so the only thing left to do is obvious.
    if (!contact.company) {
      requestAnimationFrame(() => {
        const field = document.getElementById("workshop-contact-company");
        if (field instanceof HTMLInputElement) {
          field.focus();
          field.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
        }
      });
    }
  }

  const powerTeams = usePowerTeams();
  const leaderboard = useLeaderboard();
  const chapterName = useChapterName();
  const shape = useNightShape();
  // Tonight's seats, not just the chapter's: a seat the room added two
  // minutes ago has to be tappable on this phone without a reload.
  const allTeams = useSessionTeams(snapshot.addedSeats);
  const seatCount = allTeams.reduce((n, team) => n + team.seats.length, 0);
  // The same wording the board and the panel use, so the phone cannot be
  // calling this round 2 while the projector calls it round 3.
  const statusLabel = phoneStageLabel(snapshot.state, shape);

  return (
    <div className="min-h-dvh bg-surface pb-24">
      <Confetti fireKey={confettiKey} reduced={reduced} />

      <header className="bg-bni px-5 pb-4 pt-6 text-white">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/85">
          {chapterName ? `${chapterName} · Growth Workshop` : "Growth Workshop"}
        </p>
        <h1 className="mt-1 text-2xl font-bold">Who should we invite?</h1>
      </header>

      <div className="flex items-center justify-between border-b border-border bg-white px-5 py-3">
        <span className="text-sm font-semibold text-foreground">{statusLabel}</span>
        {roundOpen ? (
          <span
            className={`workshop-timer ${secondsLeft !== null && secondsLeft <= 30 ? "text-bni" : "text-foreground"}`}
          >
            {formatClock(secondsLeft)}
          </span>
        ) : null}
      </div>

      <main className="px-5 py-5">
        <AnimatePresence initial={false}>
          {!myTeam ? (
            <Step key="join" reduced={reduced}>
              <OutsideBniNote />
              <div className="mt-4">
                <JoinStep
                  roster={roster}
                  reduced={reduced}
                  pending={isPending}
                  error={joinError}
                  onJoin={join}
                  onJoinAsGuest={joinAsGuest}
                />
              </div>
            </Step>
          ) : snapshot.state === "categories" ? (
            /* The round that collects seats rather than contacts. Its own
               step rather than a mode of the contact form: nothing about
               the form applies -- no seat to pick, no name, no company, no
               scoring -- and the thing being asked for is a one-word
               answer the room already has in its head. */
            <Step key="categories" reduced={reduced}>
              <TeamChip
                identity={identity}
                moving={movingTeam}
                pending={isPending}
                reduced={reduced}
                onNotYou={notMe}
                onMove={() => setMovingTeam((v) => !v)}
                onPickTeam={(team) => identity && join(identity.name, team)}
              />
              <CategoryStep
                snapshot={snapshot}
                teams={allTeams}
                memberTrades={memberTrades}
                pending={isPending}
                error={error}
                reduced={reduced}
                onAdd={addCategory}
              />
            </Step>
          ) : !roundOpen ? (
            <Step key="hold" reduced={reduced}>
              <TeamChip
                identity={identity}
                moving={movingTeam}
                pending={isPending}
                reduced={reduced}
                onNotYou={notMe}
                onMove={() => setMovingTeam((v) => !v)}
                onPickTeam={(team) => identity && join(identity.name, team)}
              />
              <HoldingScreen
                state={snapshot.state}
                scored={powerTeams && leaderboard}
                categoryRound={shape.categoryRound}
                seatCount={seatCount}
                points={isTeamId(myTeam) ? (snapshot.points[myTeam] ?? 0) : 0}
                // The clock shows the length of whatever starts next, which
                // depends both on the chapter's shape and on where it is.
                nextRoundSeconds={
                  snapshot.state === "waiting" && shape.categoryRound
                    ? snapshot.categorySeconds
                    : powerTeams
                      ? snapshot.round1Seconds
                      : snapshot.round2Seconds
                }
              />
            </Step>
          ) : !chosen ? (
            <Step key="seats" reduced={reduced}>
              <TeamChip
                identity={identity}
                moving={movingTeam}
                pending={isPending}
                reduced={reduced}
                onNotYou={notMe}
                onMove={() => setMovingTeam((v) => !v)}
                onPickTeam={(team) => identity && join(identity.name, team)}
              />
              <OutsideBniNote />
              <h2 className="mt-4 text-xl font-bold text-foreground">Step 1: pick a key seat</h2>
              <p className="mt-1 text-sm text-muted">
                {snapshot.state === "round1"
                  ? "This round shows your own team's seats."
                  : `All ${seatCount} seats are open. Aim for the gaps.`}{" "}
                Seats with {NAMES_PER_SEAT} names already score{" "}
                <strong className="text-bni">triple points</strong>.
              </p>
              <SeatList
                snapshot={snapshot}
                myTeam={myTeam}
                allTeams={snapshot.state === "round2"}
                justFilled={justFilled}
                reduced={reduced}
                onPick={(pick) => {
                  buzz(8);
                  setChosen(pick);
                  setError(null);
                  setJustFilled(null);
                }}
              />
            </Step>
          ) : (
            <Step key="form" reduced={reduced}>
              <ChosenSeat
                chosen={chosen}
                snapshot={snapshot}
                onBack={() => {
                  setChosen(null);
                  setError(null);
                }}
              />
              <OutsideBniNote compact />
              <div className="mt-4">
                <ContactImport onImport={applyImport} />
              </div>
              <p className="mt-3 text-xs text-ink-muted">Or type the details below.</p>

              <div className="mt-2 space-y-3">
                <Field id="workshop-contact-name" label="Contact name" value={form.name} autoComplete="name"
                  onChange={(v) => setForm((f) => ({ ...f, name: v }))} />
                <Field id="workshop-contact-company" label="Company" hint="optional"
                  value={form.company} autoComplete="organization"
                  onChange={(v) => setForm((f) => ({ ...f, company: v }))} />
                {chosen.index === OTHER_SEAT ? (
                  <Field label="Category" hint="e.g. Plumber, Dentist" value={form.category}
                    onChange={(v) => setForm((f) => ({ ...f, category: v }))} />
                ) : null}
                <Field label="Phone" hint="optional" type="tel" inputMode="tel" autoComplete="tel"
                  value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} />
                <Field label="Email" hint="optional" type="email" inputMode="email" autoComplete="email"
                  value={form.email} onChange={(v) => setForm((f) => ({ ...f, email: v }))} />
              </div>

              <AnimatePresence>
                {error ? (
                  <motion.p
                    role="alert"
                    initial={reduced ? false : { opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="mt-4 rounded-xl bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
                  >
                    {error}
                  </motion.p>
                ) : null}
              </AnimatePresence>

              <motion.button
                type="button"
                onClick={submit}
                disabled={isPending}
                whileTap={reduced ? undefined : { scale: 0.98 }}
                className="mt-5 w-full rounded-2xl bg-bni py-4 text-lg font-bold text-white disabled:opacity-70"
              >
                {isPending ? "Adding…" : "Add contact"}
              </motion.button>
              <button
                type="button"
                onClick={() => setChosen(null)}
                className="mt-3 w-full py-3 text-sm text-muted underline"
              >
                Back to all seats
              </button>
            </Step>
          )}
        </AnimatePresence>
      </main>

      <AnimatePresence>
        {toast ? (
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 70 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 70 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="fixed inset-x-4 bottom-5 z-40 flex items-center justify-between rounded-2xl bg-[#1F7A3E] px-5 py-4 font-bold text-white shadow-[0_18px_40px_-20px_rgba(0,0,0,0.6)]"
          >
            <span className="text-base">{toast.text}</span>
            {/* The category round scores nothing, so "+0" would be a score
                it does not have. */}
            {toast.points > 0 ? (
              <span className="text-2xl">+{toast.points}</span>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/**
 * One step of the member flow.
 *
 * `AnimatePresence` deliberately runs without `mode="wait"`: the team is read
 * from localStorage, so the key changes on the very first client render and a
 * waiting exit never completes, leaving the page blank. Exit is instant
 * instead, which also stops the outgoing and incoming steps sharing layout.
 */
function Step({ children, reduced }: { children: React.ReactNode; reduced: boolean }) {
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, transition: { duration: 0 } }}
      transition={{ type: "spring", stiffness: 460, damping: 38 }}
    >
      {children}
    </motion.div>
  );
}

function OutsideBniNote({ compact = false }: { compact?: boolean }) {
  return (
    <p
      className={`${compact ? "mt-3" : "mt-4"} rounded-xl border-2 border-bni bg-[#FDECEE] px-4 py-2.5 text-sm font-bold text-[#A51A26]`}
    >
      People outside BNI only. Please don&rsquo;t add members of this chapter or any other BNI chapter.
    </p>
  );
}

/**
 * Who this phone belongs to, plus the way out if either is wrong.
 *
 * Moving team is deliberately a two-step with a nudge to speak to Harry
 * first: teams need to stay roughly even, and he is standing right there.
 * The nudge is social rather than enforced — blocking it in software would
 * just mean someone sitting on the wrong team all session.
 */
function TeamChip({
  identity,
  moving,
  pending,
  reduced,
  onNotYou,
  onMove,
  onPickTeam,
}: {
  identity: { name: string; team: TeamSlot } | null;
  moving: boolean;
  pending: boolean;
  reduced: boolean;
  onNotYou: () => void;
  onMove: () => void;
  onPickTeam: (team: TeamId) => void;
}) {
  const pickableTeams = useChapterTeams();
  const powerTeams = usePowerTeams();
  const t = identity ? getTeam(identity.team) : null;
  // Without teams there is no chip to show -- but there is still a name,
  // and still the need to say "that is not me". Returning null here would
  // have taken the only way out with it.
  if (!identity) return null;
  if (powerTeams && !t) return null;

  return (
    <div className="rounded-xl bg-surface-muted px-4 py-2.5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate font-bold text-foreground">{identity.name}</span>
          {t ? (
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <span className="h-2 w-2 rounded-full" style={{ background: t.accent }} />
              {t.name}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 gap-3">
          {powerTeams ? (
            <button type="button" onClick={onMove} className="text-xs text-muted underline">
              {moving ? "Cancel" : "Move team"}
            </button>
          ) : null}
          <button type="button" onClick={onNotYou} className="text-xs text-muted underline">
            Not you?
          </button>
        </span>
      </div>

      {moving ? (
        <motion.div
          initial={reduced ? false : { opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          className="overflow-hidden"
        >
          <p className="mt-3 rounded-lg border border-[#C9A227] bg-[#FFFBEF] px-3 py-2 text-xs font-semibold text-foreground">
            Have a quick word with whoever is running the session before you
            move — they&rsquo;re keeping the teams
            even.
          </p>
          <div className="mt-2 grid gap-1.5">
            {pickableTeams.filter((team) => team.id !== identity.team).map((team) => (
              <button
                key={team.id}
                type="button"
                disabled={pending}
                onClick={() => onPickTeam(team.id)}
                className="flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-bold text-white disabled:opacity-60"
                style={{ background: team.accent }}
              >
                {team.name}
                <span className="text-[11px] font-semibold opacity-85">Move here</span>
              </button>
            ))}
          </div>
        </motion.div>
      ) : null}
    </div>
  );
}

/**
 * The round that collects seats instead of contacts.
 *
 * Two ways in, and the order matters. The list comes first because almost
 * everything a BNI room wants is on it, and a room of thirty typing
 * "Commercial insurance broker" on phones against a two-minute clock
 * produces four spellings of it on the wall. The free-text box comes second
 * because the seat a chapter really needs is often the one nobody else
 * thought of -- it just should not be the first thing somebody reaches for.
 *
 * What is already up there is shown as unavailable rather than hidden. A
 * trade disappearing from the list the moment somebody else taps it reads as
 * a bug on a phone; "already on the board" reads as the room agreeing.
 */
function CategoryStep({
  snapshot,
  teams,
  memberTrades,
  pending,
  error,
  reduced,
  onAdd,
}: {
  snapshot: WorkshopSnapshot;
  teams: ReturnType<typeof useChapterTeams>;
  memberTrades: MemberTrade[];
  pending: boolean;
  error: string | null;
  reduced: boolean;
  onAdd: (name: string) => void;
}) {
  const seatCategories = useSeatCategories();
  const [search, setSearch] = useState("");
  const [typed, setTyped] = useState("");

  // Everything already on the board, however it got there: the chapter's own
  // seats and whatever the room has asked for so far.
  const taken = new Set(
    teams.flatMap((team) => team.seats.map((seat) => normaliseText(seat))),
  );

  const query = normaliseText(search);
  const matches = (name: string) =>
    query === "" || normaliseText(name).includes(query);

  const groups = seatCategories
    ? BNI_CATEGORIES.map((group) => ({
        heading: teams.find((team) => team.id === group.teamId)?.name ?? "",
        categories: group.categories.filter(matches),
      })).filter((group) => group.categories.length > 0)
    : [{ heading: "", categories: allBniCategories().filter(matches) }];

  // A trade one of the chapter's own members sits in is not one the room can
  // ask for: BNI gives a classification to one member, so putting it up as an
  // open seat would send thirty people looking for somebody to fill a seat
  // that is filled. Named rather than hidden, because "that's Bex" is a
  // useful thing to learn in a room.
  const holderOf = (name: string) => tradeHolder(memberTrades, name);

  const typedHolder = typed.trim().length >= 2 ? holderOf(typed) : null;
  const typedOnBoard =
    typed.trim().length >= 2 && taken.has(normaliseText(typed));
  const typedIsNew =
    typed.trim().length >= 2 && !typedOnBoard && typedHolder === null;

  return (
    <div>
      <h2 className="mt-4 text-xl font-bold text-foreground">
        What do you want sitting in this room?
      </h2>
      <p className="mt-1 text-sm text-muted">
        Tap the trades you&rsquo;d like in the chapter. They go straight onto
        the board as open seats, and the next round is about who you know for
        them. Add as many as you like.
      </p>

      {snapshot.addedSeats.length > 0 ? (
        <p className="mt-3 rounded-xl bg-surface-muted px-4 py-2.5 text-sm font-semibold text-foreground">
          {snapshot.addedSeats.length} asked for so far ·{" "}
          <span className="font-normal text-muted">
            {snapshot.addedSeats
              .slice(-3)
              .reverse()
              .map((seat) => seat.name)
              .join(", ")}
          </span>
        </p>
      ) : null}

      <AnimatePresence>
        {error ? (
          <motion.p
            role="alert"
            initial={reduced ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-3 rounded-xl bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>

      <div className="mt-4 rounded-2xl border-2 border-dashed border-border bg-white p-4">
        <p className="text-[13px] font-bold text-foreground">
          Something not on the list?
        </p>
        <div className="mt-2 flex gap-2">
          <input
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="e.g. Sign language interpreter"
            className="min-w-0 flex-1 rounded-xl border-[1.5px] border-[#BDBDC1] bg-white px-3 py-3 text-base outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/25"
          />
          <button
            type="button"
            disabled={pending || !typedIsNew}
            onClick={() => {
              onAdd(typed);
              setTyped("");
            }}
            className="shrink-0 rounded-xl bg-bni px-5 py-3 text-base font-bold text-white disabled:opacity-40"
          >
            Add
          </button>
        </div>
        {/* Say why rather than just going dead. A button that stops working
            with no reason reads as the app being broken, and this is the one
            place somebody can type a trade the chapter cannot have. */}
        {typedHolder ? (
          <p className="mt-2 text-xs font-semibold text-[#A51A26]">
            {typedHolder} has that one — a chapter can only have one of each.
          </p>
        ) : typedOnBoard ? (
          <p className="mt-2 text-xs font-semibold text-ink-muted">
            That one is already on the board.
          </p>
        ) : null}
      </div>

      <label className="mt-5 block">
        <span className="mb-1.5 block text-[13px] font-bold text-foreground">
          Find a trade
        </span>
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search the list"
          className="w-full rounded-xl border-[1.5px] border-[#BDBDC1] bg-white px-3 py-3 text-base outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/25"
        />
      </label>

      {groups.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          Nothing in the list matches that. Add it as your own above.
        </p>
      ) : (
        <div className="mt-4 space-y-5">
          {groups.map((group) => (
            <div key={group.heading || "all"}>
              {group.heading ? (
                <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
                  {group.heading}
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                {group.categories.map((name) => {
                  const holder = holderOf(name);
                  const already = holder !== null || taken.has(normaliseText(name));
                  return (
                    <motion.button
                      key={name}
                      type="button"
                      disabled={pending || already}
                      onClick={() => onAdd(name)}
                      whileTap={reduced || already ? undefined : { scale: 0.97 }}
                      className={`min-h-[3rem] rounded-xl border-2 px-3 py-2.5 text-left text-[13px] font-medium ${
                        already
                          ? "border-border bg-surface-muted text-muted"
                          : "border-border bg-white text-foreground"
                      }`}
                    >
                      {name}
                      {holder ? (
                        <span className="mt-0.5 block truncate text-[11px] font-semibold text-ink-muted">
                          {holder} has this
                        </span>
                      ) : already ? (
                        <span className="mt-0.5 block text-[11px] font-semibold text-ink-muted">
                          On the board
                        </span>
                      ) : null}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


function HoldingScreen({
  state,
  scored,
  categoryRound,
  seatCount,
  points,
  nextRoundSeconds,
}: {
  state: WorkshopSnapshot["state"];
  /** Whether to show this member's team score, which not every night has. */
  scored: boolean;
  categoryRound: boolean;
  seatCount: number;
  points: number;
  nextRoundSeconds: number;
}) {
  const copy = {
    waiting: [
      "Get ready",
      // A chapter that collects its own seats does not open on contacts, so
      // telling the room to have its contacts handy is telling it the wrong
      // thing to be ready for.
      categoryRound
        ? "First we'll ask what you want sitting in this room. Contacts come after that."
        : "We start in a moment. Have your phone contacts handy.",
    ],
    break: [
      "Time's up!",
      `Look at the big screen. The next round opens all ${seatCount} seats to everyone.`,
    ],
    seatsReady: [
      "Seats are set",
      `Look at the big screen. ${seatCount} open ${seatCount === 1 ? "seat" : "seats"} to fill — have a think about who you know.`,
    ],
    categories: ["", ""],
    ended: ["Thank you!", "Every contact you added is on the list for a visitor invitation."],
    slide1: ["Thank you!", "Every contact you added is on the list for a visitor invitation."],
    slide2: ["Thank you!", "Every contact you added is on the list for a visitor invitation."],
    round1: ["", ""],
    round2: ["", ""],
  }[state];

  const display =
    state === "waiting" || state === "seatsReady"
      ? formatClock(nextRoundSeconds)
      : state === "break"
        ? "0:00"
        : "✓";

  return (
    <div className="mt-10 text-center">
      <p className="text-6xl font-extrabold text-bni">{display}</p>
      <h2 className="mt-4 text-xl font-bold text-foreground">{copy[0]}</h2>
      <p className="mx-auto mt-2 max-w-xs text-sm text-muted">{copy[1]}</p>
      {/* Team points mean nothing to a chapter that has no teams, nor to one
          that has switched scoring off -- and a member of either would be
          told their team has zero. */}
      {scored ? (
        <p className="mt-6 text-sm text-muted">
          Your team has <strong className="text-foreground">{points}</strong>{" "}
          {points === 1 ? "point" : "points"}.
        </p>
      ) : null}
    </div>
  );
}

function SeatList({
  snapshot,
  myTeam,
  allTeams,
  justFilled,
  reduced,
  onPick,
}: {
  snapshot: WorkshopSnapshot;
  myTeam: TeamSlot;
  allTeams: boolean;
  justFilled: string | null;
  reduced: boolean;
  onPick: (pick: Chosen) => void;
}) {
  // Tonight's list, which may include seats the room asked for an hour ago.
  const chapterTeams = useSessionTeams(snapshot.addedSeats);
  const seatCategories = useSeatCategories();
  // Somebody with no power team has no "own team" to be restricted to, so
  // every seat is theirs to fill -- which is the whole shape of the night
  // for a chapter that does not run teams.
  const teams =
    allTeams || !isTeamId(myTeam)
      ? chapterTeams
      : chapterTeams.filter((t) => t.id === myTeam);

  // One flat list when the chapter does not group its seats. The headings
  // and the per-team "Other" button both go: four headings over two seats
  // each is an organising principle getting in the way of a list, and four
  // ways to say "someone else" is three too many.
  if (!seatCategories) {
    // A-Z on the phone too, and for the same reason: scrolling a list for
    // the trade you have in mind is alphabetical or it is nothing.
    const rows = teams
      .flatMap((t) => t.seats.map((seat, index) => ({ team: t.id, index, seat })))
      .sort((a, b) =>
        a.seat.localeCompare(b.seat, "en-GB", { sensitivity: "base" }),
      );
    return (
      <div className="mt-4 space-y-2">
        {rows.map((row) => {
          const count = snapshot.seats[row.team]?.[row.index] ?? 0;
          const full = count >= NAMES_PER_SEAT;
          const key = `${row.team}:${row.index}`;
          return (
            <motion.button
              key={key}
              type="button"
              onClick={() => onPick({ team: row.team, index: row.index })}
              whileTap={reduced ? undefined : { scale: 0.98 }}
              animate={
                justFilled === key && !reduced
                  ? { scale: [1, 1.03, 1], transition: { duration: 0.45 } }
                  : {}
              }
              className={`flex min-h-[3rem] w-full items-center justify-between gap-3 rounded-xl border-2 bg-white px-4 py-3 text-left ${
                justFilled === key ? "border-bni bg-[#FDF1F2]" : "border-border"
              }`}
            >
              <span className="text-[15px] font-medium text-foreground">
                {row.seat}
              </span>
              {full ? (
                <span className="shrink-0 rounded-full bg-bni px-2.5 py-1 text-[11px] font-extrabold text-white">
                  3× POINTS
                </span>
              ) : (
                <Pips count={count} reduced={reduced} />
              )}
            </motion.button>
          );
        })}
        {/* One "someone else", carried on the first team. Which team it
            carries is cosmetic: the pipeline map files a contact from the
            category the member types, not from this. */}
        <button
          type="button"
          onClick={() =>
            onPick({ team: teams[0]!.id, index: OTHER_SEAT })
          }
          className="flex min-h-[3rem] w-full items-center justify-between gap-3 rounded-xl border-2 border-dashed border-border bg-white px-4 py-3 text-left"
        >
          <span>
            <span className="text-[15px] font-medium text-foreground">
              Someone else
            </span>
            <span className="block text-xs text-muted">
              Someone useful outside these seats. You&rsquo;ll add their
              category.
            </span>
          </span>
          <span className="shrink-0 text-[11px] font-bold text-ink-muted">
            1 PT
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-5">
      {teams.map((t) => (
        <div key={t.id}>
          {allTeams ? (
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
              {t.name}
            </p>
          ) : null}
          <div className="space-y-2">
            {t.seats.map((seat, index) => {
              const count = snapshot.seats[t.id]?.[index] ?? 0;
              const full = count >= NAMES_PER_SEAT;
              const key = `${t.id}:${index}`;
              return (
                <motion.button
                  key={key}
                  type="button"
                  onClick={() => onPick({ team: t.id, index })}
                  whileTap={reduced ? undefined : { scale: 0.98 }}
                  animate={
                    justFilled === key && !reduced
                      ? { scale: [1, 1.03, 1], transition: { duration: 0.45 } }
                      : {}
                  }
                  className={`flex min-h-[3rem] w-full items-center justify-between gap-3 rounded-xl border-2 bg-white px-4 py-3 text-left ${
                    justFilled === key ? "border-bni bg-[#FDF1F2]" : "border-border"
                  }`}
                >
                  <span className="text-[15px] font-medium text-foreground">{seat}</span>
                  {full ? (
                    <span className="shrink-0 rounded-full bg-bni px-2.5 py-1 text-[11px] font-extrabold text-white">
                      3× POINTS
                    </span>
                  ) : (
                    <Pips count={count} reduced={reduced} />
                  )}
                </motion.button>
              );
            })}
            <button
              type="button"
              onClick={() => onPick({ team: t.id, index: OTHER_SEAT })}
              className="flex min-h-[3rem] w-full items-center justify-between gap-3 rounded-xl border-2 border-dashed border-border bg-white px-4 py-3 text-left"
            >
              <span>
                <span className="text-[15px] font-medium text-foreground">
                  Other {allTeams ? `${t.name} ` : ""}contact
                </span>
                <span className="block text-xs text-muted">
                  Someone useful outside these seats. You&rsquo;ll add their category.
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-bold text-ink-muted">1 PT</span>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Pips({ count, reduced }: { count: number; reduced: boolean }) {
  return (
    <span className="flex shrink-0 gap-1">
      {Array.from({ length: NAMES_PER_SEAT }, (_, i) => (
        <motion.i
          key={i}
          animate={{ scale: i < count ? 1 : 0.82 }}
          transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 24, delay: i * 0.04 }}
          className={`block h-2.5 w-2.5 rounded-full border-2 border-[#C9A227] ${i < count ? "bg-[#C9A227]" : ""}`}
        />
      ))}
    </span>
  );
}

function ChosenSeat({
  chosen,
  snapshot,
  onBack,
}: {
  chosen: Chosen;
  snapshot: WorkshopSnapshot;
  onBack: () => void;
}) {
  // The chapter's own seat name, not the constant's: this is the line the
  // member reads back before they commit a contact to a seat. Tonight's
  // additions included, or a contact added to one would read as blank.
  const teams = useSessionTeams(snapshot.addedSeats);
  const team = teams.find((candidate) => candidate.id === chosen.team) ?? getTeam(chosen.team);
  const isOther = chosen.index === OTHER_SEAT;
  const name = isOther ? `Other ${team?.name} contact` : (team?.seats[chosen.index] ?? "");
  const count = isOther ? 0 : (snapshot.seats[chosen.team]?.[chosen.index] ?? 0);
  const full = count >= NAMES_PER_SEAT;

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-bni bg-[#FDF1F2] px-4 py-3">
      <div className="min-w-0">
        <p className="text-xs text-muted">Step 2: adding someone for</p>
        <p className="truncate text-lg font-bold text-foreground">{name}</p>
        <p className="text-xs text-muted">
          {isOther
            ? "Scores 1 point. Tell us their category below."
            : full
              ? "Seat full — this contact scores triple points"
              : `${count} of ${NAMES_PER_SEAT} names so far`}
        </p>
      </div>
      <button
        type="button"
        onClick={onBack}
        className="shrink-0 rounded-lg border border-border bg-white px-3 py-2 text-sm font-semibold"
      >
        Change
      </button>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  value,
  onChange,
  type = "text",
  inputMode,
  autoComplete,
}: {
  id?: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  inputMode?: "tel" | "email" | "text";
  autoComplete?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-bold text-foreground">
        {label}
        {hint ? <em className="ml-1 font-normal not-italic text-muted">({hint})</em> : null}
      </span>
      <input
        id={id}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border-[1.5px] border-[#BDBDC1] bg-white px-3 py-3 text-base outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/25"
      />
    </label>
  );
}
