"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import QRCode from "react-qr-code";
import { setWorkshopState } from "@/actions/workshop-admin";
import { Leaderboard } from "@/components/workshop/leaderboard";
import { useBoardKeys } from "@/components/workshop/use-board-keys";
import { MembersSlide, NetworkSlide } from "@/components/workshop/slides";
import { Odometer } from "@/components/workshop/odometer";
import { formatClock, useSnapshot } from "@/components/workshop/use-snapshot";
import {
  NAMES_PER_SEAT,
  chapterTargetFor,
  stagesFor,
  type Team,
  teamTargetFor,
  getTeam,
  type WorkshopConstants,
} from "@/lib/workshop/config";
import type { WorkshopSnapshot } from "@/lib/workshop/snapshot";
import type { WorkshopState } from "@/lib/workshop/session";
import {
  useCategoryRound,
  useChapterName,
  useChapterTeams,
  useLeaderboard,
  useNightShape,
  usePowerTeams,
  useSeatCategories,
  useSessionTeams,
} from "@/components/workshop/teams-context";
import { boardStageLabel } from "@/lib/workshop/stage-copy";

const POLL_MS = 1000;

type BoardProps = {
  initial: WorkshopSnapshot;
  joinUrl: string;
  portalUrl: string;
  /** Shown on the last slide so the room can get in without asking. */
  portalPassword: string | null;
  chapterLogoUrl: string | null;
  constants: WorkshopConstants;
  /** Present when the board was opened with ?key=<admin secret>. */
  controlSecret: string | null;
};

/**
 * The order the arrow keys walk through.
 *
 * Taken from the shared list rather than written out here again. This copy
 * named all seven states regardless of the chapter, so a chapter with no
 * power teams -- whose buttons correctly offered one extended round -- still
 * walked waiting, round 1, break, round 2 when somebody drove the night with
 * the arrow key. Which is how the night IS driven: nobody stands at the
 * projector clicking a panel on their phone.
 */

/** Steps within each slide, walked through before moving on. */
const SLIDE_STEPS: Partial<Record<WorkshopState, number>> = {
  slide1: 5,
  // Three cards, the footnote, then the hand-off to the portal.
  slide2: 5,
};

function stepsFor(state: WorkshopState): number {
  return SLIDE_STEPS[state] ?? 0;
}

export function Board({
  initial,
  joinUrl,
  portalUrl,
  portalPassword,
  chapterLogoUrl,
  constants,
  controlSecret,
}: BoardProps) {
  const reduced = useReducedMotion() ?? false;
  const { snapshot, secondsLeft } = useSnapshot(initial, POLL_MS);
  const [milestone, setMilestone] = useState(false);
  const lastMilestone = useRef(initial.milestones);
  // Step is held per state, so moving between slides naturally starts each one
  // at its first step without an effect reconciling it.
  const [stepByState, setStepByState] = useState<Partial<Record<WorkshopState, number>>>({});
  const [, startTransition] = useTransition();
  // Read up here because the arrow keys below need it: which stages this
  // chapter walks through depends on whether it has power teams at all.
  const powerTeams = usePowerTeams();
  const categoryRound = useCategoryRound();
  const shape = useNightShape();
  const seatCategories = useSeatCategories();
  const leaderboard = useLeaderboard();

  const canControl = Boolean(controlSecret);

  const totalSteps = stepsFor(snapshot.state);
  // A slide opened from the admin screen rather than the arrow keys still shows
  // its first step rather than nothing.
  // Slides open on an empty frame; the first press reveals the first element.
  const slideStep =
    totalSteps === 0
      ? 0
      : Math.min(Math.max(stepByState[snapshot.state] ?? 0, 0), totalSteps);

  const goTo = useCallback(
    (next: WorkshopState) => {
      if (!controlSecret) return;
      startTransition(async () => {
        await setWorkshopState(controlSecret, next);
      });
    },
    [controlSecret],
  );

  // The chapter's own walk: a chapter with no power teams never enters
  // round 1 or the break, because it has no teams to divide the room by,
  // and only a chapter that asked for it opens by collecting categories.
  const sequence = stagesFor(powerTeams, categoryRound);

  const forward = useCallback(() => {
    const state = snapshot.state;
    // A slide reveals its own steps before the session moves on.
    if (slideStep < stepsFor(state)) {
      setStepByState((prev) => ({ ...prev, [state]: slideStep + 1 }));
      return;
    }
    const next = sequence[sequence.indexOf(state) + 1];
    if (next) goTo(next);
  }, [snapshot.state, slideStep, goTo, sequence]);

  const back = useCallback(() => {
    const state = snapshot.state;
    if (slideStep > 0) {
      setStepByState((prev) => ({ ...prev, [state]: slideStep - 1 }));
      return;
    }
    const previous = sequence[sequence.indexOf(state) - 1];
    if (!previous) return;
    // Stepping back into a slide lands on its last step, ready to review.
    setStepByState((prev) => ({ ...prev, [previous]: stepsFor(previous) }));
    goTo(previous);
  }, [snapshot.state, slideStep, goTo, sequence]);

  useBoardKeys({ enabled: canControl, onForward: forward, onBack: back });



  // Every tenth contact gets a celebration that never reveals the running total.
  useEffect(() => {
    if (snapshot.milestones <= lastMilestone.current) {
      lastMilestone.current = snapshot.milestones;
      return;
    }
    lastMilestone.current = snapshot.milestones;
    setMilestone(true);
    const id = setTimeout(() => setMilestone(false), 2800);
    return () => clearTimeout(id);
  }, [snapshot.milestones]);

  // The chapter's seats plus whatever the room added tonight. From the
  // polled payload rather than the context, because seats arrive while this
  // screen is already up on the wall.
  const teams = useSessionTeams(snapshot.addedSeats);
  const chapterName = useChapterName();
  // The gold ring marks the team in front, so it belongs to the scoring
  // toggle rather than to having teams at all: a chapter with teams that has
  // switched scoring off is not in front of anybody.
  const leaderPoints =
    powerTeams && leaderboard
      ? Math.max(...teams.map((t) => snapshot.points[t.id] ?? 0))
      : 0;
  const roundOpen = snapshot.state === "round1" || snapshot.state === "round2";
  // The category round has a clock of its own, so the countdown ticks for it
  // too -- it is a round the room is racing, not a pause.
  const clockRunning = roundOpen || snapshot.state === "categories";
  const latest = snapshot.recent[0];

  // One shared source for what the rounds are called, because the numbering
  // moves: with the category round on, the own-team round is round 2 and the
  // free-for-all is round 3. Three hand-written maps could not be relied on
  // to agree about that, and the projector disagreeing with the host is the
  // kind of thing a room notices.
  const roundLabel = boardStageLabel(snapshot.state, shape);

  // Anywhere a phone could still be used. Not the lobby, which already has a
  // QR the size of a dinner plate, and not the closing slides, where nothing
  // more can be added and the portal's address is the link that matters.
  const canStillJoin =
    snapshot.state === "categories" ||
    snapshot.state === "seatsReady" ||
    snapshot.state === "round1" ||
    snapshot.state === "break" ||
    snapshot.state === "round2";

  // Waiting and the pauses show the length of the round they are about to
  // start, so the room can see what it is in for. Which round that is
  // depends on the chapter's shape.
  const displayClock = clockRunning
    ? formatClock(secondsLeft)
    : snapshot.state === "waiting"
      ? formatClock(
          categoryRound
            ? snapshot.categorySeconds
            : powerTeams
              ? snapshot.round1Seconds
              : snapshot.round2Seconds,
        )
      : snapshot.state === "seatsReady"
        ? formatClock(
            powerTeams ? snapshot.round1Seconds : snapshot.round2Seconds,
          )
        : snapshot.state === "break"
          ? formatClock(snapshot.round2Seconds)
          : "0:00";

  return (
    <div className="workshop-board">
      <div className="workshop-board-rule" />

      <header className="workshop-board-head">
        <div className="min-w-0">
          <div className="flex items-center gap-[1.6cqi]">
            {chapterLogoUrl ? (
              <Image
                src={chapterLogoUrl}
                alt={chapterName}
                width={1350}
                height={480}
                className="h-[3.4cqi] w-auto"
                priority
                unoptimized
              />
            ) : (
              <span className="workshop-board-brand">
                {chapterName.toUpperCase()}
              </span>
            )}
            <span className="workshop-board-brand">GROWTH WORKSHOP</span>
          </div>
          <h1 className="workshop-board-title">Fill the key seats</h1>
          <p className="workshop-board-pill">
            Seat full? Keep going: every extra name scores <b>TRIPLE POINTS</b>
            <span className="opacity-60"> · </span>People outside BNI only
          </p>
        </div>

        <div className="text-right">
          <p className="workshop-board-round">{roundLabel}</p>
          <p
            className={`workshop-board-clock ${
              clockRunning && secondsLeft !== null && secondsLeft <= 30 ? "text-bni" : ""
            }`}
          >
            {displayClock}
          </p>
        </div>
      </header>

      {!seatCategories ? (
        /* One flat list. A chapter that does not run power teams does not
           think in those four groups either -- it has a list of seats it
           wants filled, and four headings over two seats each is an
           organising principle getting in the way of a list. Each seat still
           carries its team on the row, so the pipeline map is unaffected. */
        <FlatSeats
          teams={teams}
          snapshot={snapshot}
          latest={latest}
          reduced={reduced}
        />
      ) : (
      <div className="workshop-board-cols">
        {teams.map((team) => {
          const seats = snapshot.seats[team.id] ?? team.seats.map(() => 0);
          // This team's own target, not a fixed four teams of five: a
          // chapter with six seats in a team can never fill a bar sized
          // for five, and one with three fills it before it is done.
          const target = teamTargetFor(team);
          const filled = seats.reduce((a, b) => a + b, 0);
          const points = snapshot.points[team.id] ?? 0;
          const leads = leaderPoints > 0 && points === leaderPoints;
          const allFull = seats.every((n) => n >= NAMES_PER_SEAT);

          return (
            <div
              key={team.id}
              className="workshop-board-col"
              style={{
                background: team.surface,
                color: team.accent,
                borderColor: team.outlined ? team.accent : "transparent",
              }}
            >
              {leads ? (
                <motion.span
                  // One shared element, so the gold ring slides between columns
                  // as the lead changes rather than blinking on and off.
                  layoutId="board-leader"
                  className="workshop-board-leader"
                  transition={
                    reduced ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 30 }
                  }
                />
              ) : null}

              <h2 className="workshop-board-team">{team.name}</h2>

              <div className="flex items-baseline justify-between">
                {powerTeams && leaderboard ? (
                  <>
                    <Odometer value={points} className="workshop-board-points" />
                    <span className="workshop-board-points-label">points</span>
                  </>
                ) : null}
              </div>

              <div className="workshop-board-bar">
                <motion.b
                  animate={{ width: `${(filled / target) * 100}%` }}
                  transition={
                    reduced ? { duration: 0 } : { type: "spring", stiffness: 160, damping: 26 }
                  }
                  style={{ background: "currentColor" }}
                />
              </div>
              <p className="workshop-board-progress">
                {filled} / {target} seats filled
              </p>

              <div className="workshop-board-slots">
                {team.seats.map((seat, index) => {
                  const count = seats[index] ?? 0;
                  const full = count >= NAMES_PER_SEAT;
                  const justLanded =
                    latest?.seatTeam === team.id && latest?.seatIndex === index;

                  return (
                    <Slot
                      key={seat}
                      seat={seat}
                      count={count}
                      full={full}
                      justLanded={justLanded}
                      reduced={reduced}
                    />
                  );
                })}
              </div>

              {allFull ? (
                <p className="workshop-board-allfull">
                  Every seat full: all extra names score 3× points
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      )}

      <div className="workshop-board-ticker">
        <span className="workshop-board-ticker-key">JUST ADDED</span>
        <AnimatePresence initial={false}>
          {snapshot.recent.map((item) => (
            <motion.span
              key={item.id}
              layout={!reduced}
              initial={reduced ? false : { opacity: 0, x: -18, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="workshop-board-chip"
            >
              <b>{item.category}</b>
              {item.byTeam ? ` · ${getTeam(item.byTeam)?.name ?? ""}` : ""} +
              {item.points}
            </motion.span>
          ))}
        </AnimatePresence>
      </div>

      {/* The way back in, on every slide where there is still something to
          join. Rendered after the overlay and above it, so it survives the
          pauses -- which is when somebody actually asks for the link. */}
      {canStillJoin ? <RejoinCode joinUrl={joinUrl} /> : null}

      <BoardOverlay snapshot={snapshot} joinUrl={joinUrl} reduced={reduced} />

      {snapshot.state === "slide1" ? (
        <NetworkSlide
          contacts={snapshot.totalContacts ?? 0}
          constants={constants}
          revealed={slideStep}
        />
      ) : null}
      {snapshot.state === "slide2" ? (
        <MembersSlide
          contacts={snapshot.totalContacts ?? 0}
          constants={constants}
          revealed={slideStep}
          portalUrl={portalUrl}
          portalPassword={portalPassword}
        />
      ) : null}

      {canControl ? <ControlHint /> : null}

      <AnimatePresence>
        {milestone ? <Milestone reduced={reduced} /> : null}
      </AnimatePresence>
    </div>
  );
}


/**
 * One open seat, with its four pips.
 *
 * Its own component because the board draws these two ways now -- grouped
 * under the four power-team headings, or as one flat list for a chapter that
 * does not think in those groups. Two copies of this markup would drift, and
 * the thing that would drift is what the room is looking at.
 */
function Slot({
  seat,
  count,
  full,
  justLanded,
  reduced,
}: {
  seat: string;
  count: number;
  full: boolean;
  justLanded: boolean;
  reduced: boolean;
}) {
  return (
    <motion.div
      className={`workshop-board-slot ${full ? "is-full" : ""}`}
      animate={justLanded && !reduced ? { scale: [1, 1.045, 1] } : { scale: 1 }}
      transition={{ duration: 0.45 }}
    >
      <span>{seat}</span>
      {full ? (
        <span className="workshop-board-triple">3× POINTS</span>
      ) : (
        <span className="workshop-board-pips">
          {Array.from({ length: NAMES_PER_SEAT }, (_, i) => (
            <motion.i
              key={i}
              animate={{ scale: i < count ? 1 : 0.78 }}
              transition={
                reduced
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 420, damping: 22 }
              }
              className={i < count ? "is-on" : ""}
            />
          ))}
        </span>
      )}
    </motion.div>
  );
}


/**
 * Every open seat as one list, for a chapter that does not run power teams.
 *
 * One bar for the room rather than four, because with nothing to compare
 * between there is nothing four bars could say that one does not.
 *
 * A-Z, because the team order they are stored in is an order nobody in the
 * room can see the logic of -- and somebody scanning a wall for the trade
 * they have in mind is doing it alphabetically or not at all.
 */
function FlatSeats({
  teams,
  snapshot,
  latest,
  reduced,
}: {
  teams: Team[];
  snapshot: WorkshopSnapshot;
  latest: WorkshopSnapshot["recent"][number] | undefined;
  reduced: boolean;
}) {
  const rows = teams
    .flatMap((team) => {
      const counts = snapshot.seats[team.id] ?? team.seats.map(() => 0);
      return team.seats.map((seat, index) => ({
        key: `${team.id}-${index}`,
        seat,
        count: counts[index] ?? 0,
        justLanded: latest?.seatTeam === team.id && latest?.seatIndex === index,
      }));
    })
    .sort((a, b) =>
      a.seat.localeCompare(b.seat, "en-GB", { sensitivity: "base" }),
    );

  const target = rows.length * NAMES_PER_SEAT;
  const filled = rows.reduce((total, row) => total + row.count, 0);

  return (
    <div className="workshop-board-flat">
      <div className="workshop-board-flat-head">
        <div className="workshop-board-bar">
          <motion.b
            animate={{ width: `${target > 0 ? (filled / target) * 100 : 0}%` }}
            transition={
              reduced
                ? { duration: 0 }
                : { type: "spring", stiffness: 160, damping: 26 }
            }
            style={{ background: "currentColor" }}
          />
        </div>
        <p className="workshop-board-progress">
          {filled} / {target} names added across {rows.length} open{" "}
          {rows.length === 1 ? "seat" : "seats"}
        </p>
      </div>

      <div className="workshop-board-flat-slots">
        {rows.map((row) => (
          <Slot
            key={row.key}
            seat={row.seat}
            count={row.count}
            full={row.count >= NAMES_PER_SEAT}
            justLanded={row.justLanded}
            reduced={reduced}
          />
        ))}
      </div>
    </div>
  );
}

function BoardOverlay({
  snapshot,
  joinUrl,
  reduced,
}: {
  snapshot: WorkshopSnapshot;
  joinUrl: string;
  reduced: boolean;
}) {
  const powerTeams = usePowerTeams();
  const scored = useLeaderboard();
  const shape = useNightShape();
  // Tonight's seats, not just the chapter's: the count in "all N seats are
  // now open" is wrong the moment the room has added any.
  const overlayTeams = useSessionTeams(snapshot.addedSeats);
  const roomTarget = chapterTargetFor(overlayTeams);
  // Twenty was this app's first chapter. Every chapter sets its own now.
  const seatCount = overlayTeams.reduce((n, team) => n + team.seats.length, 0);
  const show =
    snapshot.state === "waiting" ||
    snapshot.state === "categories" ||
    snapshot.state === "seatsReady" ||
    snapshot.state === "break" ||
    snapshot.state === "ended";
  if (!show) return null;

  const ended = snapshot.state === "ended";

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      className="workshop-board-overlay"
    >
      {snapshot.state === "waiting" ? (
        <Lobby snapshot={snapshot} joinUrl={joinUrl} reduced={reduced} />
      ) : snapshot.state === "categories" ? (
        <CategoryCollection snapshot={snapshot} reduced={reduced} />
      ) : snapshot.state === "seatsReady" ? (
        <SeatsAgreed
          snapshot={snapshot}
          seatCount={seatCount}
          nextLabel={
            powerTeams
              ? boardStageLabel("round1", shape)
              : boardStageLabel("round2", shape)
          }
          reduced={reduced}
        />
      ) : snapshot.state === "break" ? (
        <>
          <h2>
            {boardStageLabel("round2", shape).replace(" · ", ": ")}
          </h2>
          <p>
            All {seatCount} seats are now open to everyone.
            {powerTeams ? " Fill the gaps for other teams." : " Fill the gaps."} Seats
            that are already full score triple points.
          </p>
        </>
      ) : ended ? (
        <>
          <Odometer
            value={snapshot.totalContacts ?? 0}
            className="workshop-board-total is-compact"
          />
          <p className="workshop-board-total-label">potential new visitors to invite</p>
          {/* Whether the night is scored is the chapter's own call now. It
              used to follow power teams, which meant a small chapter could
              not have a competition at all -- and it wanted one, just per
              member rather than per team, because ten people who all know
              each other compete as themselves. */}
          {!scored ? (
            <p className="workshop-board-progress">
              {snapshot.totalContacts ?? 0} of {roomTarget} seats filled across
              the room
            </p>
          ) : powerTeams ? (
            <Leaderboard points={snapshot.points} reduced={reduced} />
          ) : (
            <MemberStandings rows={snapshot.byMember} reduced={reduced} />
          )}
        </>
      ) : null}
    </motion.div>
  );
}


/**
 * A small QR in the corner, for anybody who needs to get back in.
 *
 * The lobby's QR assumes everybody arrives at the start and stays. They do
 * not: phones lock, tabs get dropped, people walk in late. What happened
 * then was somebody asking their neighbour for the link, which takes two
 * people out of the round rather than one.
 *
 * Small on purpose. It has to be scannable from a seat without competing
 * with the thing the room is supposed to be looking at.
 */
function RejoinCode({ joinUrl }: { joinUrl: string }) {
  return (
    <div className="workshop-board-rejoin">
      <span className="workshop-board-rejoin-code">
        <QRCode
          value={joinUrl}
          size={192}
          style={{ width: "100%", height: "100%" }}
        />
      </span>
      <span className="workshop-board-rejoin-text">
        <b>Scan to join</b>
        <span>{joinUrl.replace("https://", "")}</span>
      </span>
    </div>
  );
}


/**
 * The round where the room says what it wants sitting in it.
 *
 * The list IS the slide. Nothing else is on this screen, because the thing
 * that makes this round work is thirty people watching their own suggestion
 * appear on the wall with their name under it -- which is also why the name
 * is there rather than just the trade.
 *
 * Newest first. Alphabetical would be tidier and would move every chip
 * every time one landed, which on a projector reads as a page reloading.
 */
function CategoryCollection({
  snapshot,
  reduced,
}: {
  snapshot: WorkshopSnapshot;
  reduced: boolean;
}) {
  const asked = [...snapshot.addedSeats].reverse();

  return (
    <>
      <h2>What do you want sitting in this room?</h2>
      <p>
        Pick a trade on your phone, or type one of your own. These become open
        seats for the rest of the session.
      </p>
      {asked.length === 0 ? (
        <p className="workshop-board-progress">
          Nothing yet. The first one goes up here.
        </p>
      ) : (
        <>
          <span className="workshop-board-asks-count">
            <Odometer value={asked.length} />
          </span>
          <ul className="workshop-board-asks">
            <AnimatePresence initial={false}>
              {asked.map((seat, index) => (
                <motion.li
                  key={`${seat.teamId}:${seat.seatIndex}`}
                  layout={!reduced}
                  initial={reduced ? false : { opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className={`workshop-board-ask ${index === 0 ? "is-new" : ""}`}
                >
                  <b>{seat.name}</b>
                  <span>{seat.addedBy ?? "\u00a0"}</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
    </>
  );
}


/**
 * The pause between naming the seats and filling them.
 *
 * Worth a screen of its own rather than rolling straight into the next
 * round. The room has just written the board, and somebody has to be able to
 * stand in front of it and say "right -- these are your seats, now who do
 * you know?". Going straight to a clock would waste the one moment where
 * everybody is looking at a list they feel responsible for.
 */
function SeatsAgreed({
  snapshot,
  seatCount,
  nextLabel,
  reduced,
}: {
  snapshot: WorkshopSnapshot;
  seatCount: number;
  nextLabel: string;
  reduced: boolean;
}) {
  const added = snapshot.addedSeats;

  return (
    <>
      <h2>
        {added.length === 0
          ? "These are the seats"
          : `${added.length} ${added.length === 1 ? "seat" : "seats"} you asked for`}
      </h2>
      <p>
        {seatCount} open {seatCount === 1 ? "seat" : "seats"} on the board now.
        Next up: {nextLabel.replace(/^Next: /, "").toLowerCase()} — who do you
        know for them?
      </p>
      {added.length > 0 ? (
        <ul className="workshop-board-asks">
          {added.map((seat, index) => (
            <motion.li
              key={`${seat.teamId}:${seat.seatIndex}`}
              initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduced ? 0 : index * 0.05 }}
              className="workshop-board-ask"
            >
              <b>{seat.name}</b>
              <span>{seat.addedBy ?? "\u00a0"}</span>
            </motion.li>
          ))}
        </ul>
      ) : null}
    </>
  );
}


/**
 * Who added the most, for a chapter with no teams to rank.
 *
 * Only the top few, because the point is a winner rather than a full table:
 * a room of ten where everybody knows everybody does not need the bottom of
 * the list projected onto a wall. Ties share a place rather than being
 * broken arbitrarily.
 */
function MemberStandings({
  rows,
  reduced,
}: {
  rows: WorkshopSnapshot["byMember"];
  reduced: boolean;
}) {
  if (rows.length === 0) {
    return (
      <p className="workshop-board-progress">
        Nobody added a name tonight.
      </p>
    );
  }

  const best = rows[0]?.points ?? 0;
  // Places worked out before the render rather than during it, so a tie
  // shares a place without a row having to remember the one above it.
  const top: Array<WorkshopSnapshot["byMember"][number] & { place: number }> =
    [];
  rows.slice(0, 5).forEach((row, index) => {
    const previous = top[index - 1];
    top.push({
      ...row,
      place:
        previous && previous.points === row.points ? previous.place : index + 1,
    });
  });

  return (
    <ol className="workshop-board-standings">
      {top.map((row, index) => {
        const leads = row.points === best && best > 0;
        return (
          <motion.li
            key={row.name}
            layout={!reduced}
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduced ? 0 : index * 0.12 }}
            className={leads ? "is-leader" : ""}
          >
            <span className="workshop-board-standings-place">{row.place}</span>
            <span className="workshop-board-standings-name">{row.name}</span>
            <span className="workshop-board-standings-count">
              {row.contacts} {row.contacts === 1 ? "name" : "names"}
            </span>
            <span className="workshop-board-standings-points">
              {row.points}
            </span>
          </motion.li>
        );
      })}
    </ol>
  );
}

function Milestone({ reduced }: { reduced: boolean }) {
  const pieces = Array.from({ length: 70 }, (_, i) => i);
  const colours = ["#CF2030", "#C9A227", "#64666A", "#1F7A3E", "#ffffff"];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="workshop-board-milestone"
    >
      <motion.div
        initial={reduced ? false : { scale: 0, rotate: -6 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
        className="workshop-board-milestone-card"
      >
        <b>Another 10 contacts in!</b>
        <span>Keep going</span>
      </motion.div>
      {!reduced
        ? pieces.map((i) => (
            <i
              key={i}
              className="workshop-board-milestone-piece"
              style={{
                left: `${(i * 1.7 + (i % 7) * 5) % 100}%`,
                background: colours[i % colours.length],
                animationDelay: `${(i % 9) * 0.06}s`,
              }}
            />
          ))
        : null}
    </motion.div>
  );
}

/**
 * The holding screen before kick-off.
 *
 * The joined list is the point: Harry needs to see the room signing in so he
 * knows when to start, rather than guessing from a show of hands.
 */
function Lobby({
  snapshot,
  joinUrl,
  reduced,
}: {
  snapshot: WorkshopSnapshot;
  joinUrl: string;
  reduced: boolean;
}) {
  const lobbyTeams = useChapterTeams();
  const powerTeams = usePowerTeams();
  const joined = snapshot.participants;

  return (
    <div className="workshop-lobby">
      <div className="workshop-lobby-left">
        <div className="workshop-board-qr">
          <QRCode value={joinUrl} size={256} style={{ width: "100%", height: "100%" }} />
        </div>
        <h2>Scan to join</h2>
        <p>
          Find your name, then add the people you know for
          {powerTeams ? " your team\u2019s key seats" : " the key seats"}. People
          outside BNI only.
        </p>
        <p className="workshop-board-url">{joinUrl.replace("https://", "")}</p>
      </div>

      <div className="workshop-lobby-right">
        <div className="workshop-lobby-head">
          <span className="workshop-lobby-count">
            <Odometer value={joined.length} />
          </span>
          <span className="workshop-lobby-label">
            {joined.length === 1 ? "member is in" : "members are in"}
          </span>
        </div>

        {joined.length === 0 ? (
          <p className="workshop-lobby-empty">
            Nobody has scanned yet. Names appear here as they join.
          </p>
        ) : !powerTeams ? (
          /* Nobody has a power team, so every name would fall outside all
             four groups and the host would watch an empty board fill with
             nothing. One list, in the order they arrived. */
          <div className="workshop-lobby-teams">
            <div className="workshop-lobby-team">
              <ul>
                <AnimatePresence initial={false}>
                  {joined.map((person) => (
                    <motion.li
                      key={person.name}
                      layout={!reduced}
                      initial={reduced ? false : { opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    >
                      {person.name}
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </div>
          </div>
        ) : (
          <div className="workshop-lobby-teams">
            {lobbyTeams.map((team) => {
              const mine = joined.filter((p) => p.team === team.id);
              return (
                <div key={team.id} className="workshop-lobby-team">
                  <p className="workshop-lobby-team-head" style={{ color: team.accent }}>
                    <span className="workshop-lobby-team-name">{team.name}</span>
                    <span className="workshop-lobby-team-count">{mine.length}</span>
                  </p>
                  <ul>
                    <AnimatePresence initial={false}>
                      {mine.map((person) => (
                        <motion.li
                          key={person.name}
                          layout={!reduced}
                          initial={reduced ? false : { opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, transition: { duration: 0.12 } }}
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        >
                          {person.name}
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** A quiet reminder that the arrow keys drive this screen. */
function ControlHint() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const id = setTimeout(() => setVisible(false), 6000);
    return () => clearTimeout(id);
  }, []);

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="workshop-board-hint"
        >
          ← → to move through the session
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
