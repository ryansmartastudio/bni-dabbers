"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import QRCode from "react-qr-code";
import { NetworkWeb } from "@/components/workshop/network-web";
import { useChapterName } from "@/components/workshop/teams-context";
import { Odometer } from "@/components/workshop/odometer";
import type { WorkshopConstants } from "@/lib/workshop/config";
import {
  connections,
  formatCount,
  formatMoney,
  projectMemberValue,
  projectNetwork,
} from "@/lib/workshop/projections";

/** Slide 1 — how today's list grows the network. */
export function NetworkSlide({
  contacts,
  constants,
  revealed,
}: {
  contacts: number;
  constants: WorkshopConstants;
  /** 1 contacts · 2 visitors · 3 new members · 4 the web grows · 5 the law. */
  revealed: number;
}) {
  const reduced = useReducedMotion() ?? false;
  const chapterName = useChapterName();
  const p = projectNetwork(contacts, constants);
  const [liveMembers, setLiveMembers] = useState(p.membersToday);

  const liveConnections = connections(Math.round(liveMembers));
  const growth =
    p.connectionsToday === 0
      ? 0
      : ((liveConnections - p.connectionsToday) / p.connectionsToday) * 100;

  const steps = [
    { value: p.contacts, label: "contacts listed today" },
    { value: p.visitors, label: "visitors in the room" },
    { value: p.newMembers, label: "new members" },
  ];
  const arrows = [
    `${Math.round(constants.visitorRate * 100)}% come along as visitors`,
    `${(constants.conversionRate * 100).toFixed(1)}% join, our actual conversion rate`,
  ];

  return (
    <div className="workshop-slide">
      <div className="workshop-slide-left">
        <p className="workshop-board-brand">
          {chapterName ? `${chapterName.toUpperCase()} · ` : ""}WHY WE GROW
        </p>
        <h2 className="workshop-slide-title">How today&rsquo;s list grows our network</h2>

        {steps.map((step, index) => {
          // Every step is laid out from the start and only revealed on cue, so
          // nothing below it shifts as Harry works down the slide.
          const shown = revealed > index;
          return (
            <div key={step.label}>
              {index > 0 ? (
                <motion.p
                  className="workshop-slide-arrow"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: shown ? 1 : 0 }}
                  transition={{ duration: reduced ? 0 : 0.35 }}
                >
                  {arrows[index - 1]}
                </motion.p>
              ) : null}
              <motion.div
                className="workshop-slide-step"
                initial={{ opacity: 0, x: -24 }}
                animate={{ opacity: shown ? 1 : 0, x: shown ? 0 : -24 }}
                transition={{ type: "spring", stiffness: 280, damping: 30 }}
              >
                {shown ? (
                  <CountUp to={step.value} delay={0} />
                ) : (
                  <span className="workshop-slide-step-value" aria-hidden="true" />
                )}
                <span className="workshop-slide-step-label">{step.label}</span>
              </motion.div>
            </div>
          );
        })}

        <motion.div
          className="workshop-slide-step is-total"
          initial={{ opacity: 0, x: -24 }}
          animate={{
            opacity: revealed >= 4 ? 1 : 0,
            x: revealed >= 4 ? 0 : -24,
          }}
          transition={{ type: "spring", stiffness: 280, damping: 30 }}
        >
          <b className="workshop-slide-step-value">{Math.round(liveMembers)}</b>
          <span className="workshop-slide-step-label">
            members
            <span className="workshop-slide-step-sub">
              {formatCount(liveConnections)} connections, up from{" "}
              {formatCount(p.connectionsToday)} ({growth >= 0 ? "+" : ""}
              {Math.round(growth)}%)
            </span>
          </span>
        </motion.div>
      </div>

      <div className="workshop-slide-right">
        <NetworkWeb
          membersToday={p.membersToday}
          newMembers={p.newMembers}
          reduced={reduced}
          active={revealed >= 4}
          onProgress={setLiveMembers}
        />
        <div className="workshop-slide-legend">
          <span>
            <i /> Today&rsquo;s {p.membersToday} members
          </span>
          <span>
            <i className="is-new" /> New members
          </span>
        </div>
        <motion.p
          className="workshop-slide-foot"
          initial={{ opacity: 0 }}
          animate={{ opacity: revealed >= 5 ? 1 : 0 }}
          transition={{ duration: reduced ? 0 : 0.4 }}
        >
          <b>Metcalfe&rsquo;s Law:</b> a network&rsquo;s value grows with the connections
          between its members, n × (n − 1) ÷ 2. Each new member connects to every one of
          us, so our network grows faster than our head count.
        </motion.p>
      </div>
    </div>
  );
}

/** Slide 2 — what that growth is worth to each member. */
export function MembersSlide({
  contacts,
  constants,
  revealed,
  portalUrl,
  portalPassword,
}: {
  contacts: number;
  constants: WorkshopConstants;
  /** How many cards to show. Harry advances these one at a time. */
  revealed: number;
  /** Where the room goes next, revealed on the last press. */
  portalUrl: string;
  /** Put on the screen so thirty-five people aren't typing it from memory. */
  portalPassword: string | null;
}) {
  const reduced = useReducedMotion() ?? false;
  const chapterName = useChapterName();
  const { membersAfter, rows } = projectMemberValue(contacts, constants);


  return (
    <div className="workshop-members-slide">
      <p className="workshop-board-brand">
        {chapterName ? `${chapterName.toUpperCase()} · ` : ""}WHAT OUR GROWTH
        MEANS FOR MEMBERS
      </p>
      <h2 className="workshop-members-title">
        With <span>{membersAfter}</span> members, every year we could see…
      </h2>

      <div className="workshop-member-cards" data-count={rows.length}>
        {rows.map((row, index) => {
          const format = row.money ? formatMoney : formatCount;
          const max = Math.max(row.after, row.today) * 1.05 || 1;
          // Cards hold their grid cells from the start, so the slide opens on
          // an empty frame of the right shape and nothing moves as they land.
          const shown = revealed > index;

          return (
            <motion.div
              key={row.key}
              className={`workshop-member-card ${row.money ? "is-headline" : ""}`}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: shown ? 1 : 0, y: shown ? 0 : 24 }}
              transition={{ type: "spring", stiffness: 260, damping: 28 }}
              aria-hidden={!shown}
            >
              <span className="workshop-member-label">{row.label}</span>
              <CountUp
                to={shown ? row.after : row.today}
                from={row.today}
                delay={0.25}
                format={format}
                className="workshop-member-value"
              />
              <CountUp
                to={shown ? row.delta : 0}
                delay={0.25}
                format={(v) => `+${format(v)} a year`}
                className="workshop-member-delta"
              />

              <div className="workshop-member-bars">
                <div>
                  <motion.i
                    className="is-today"
                    animate={{ width: shown ? `${(row.today / max) * 100}%` : "0%" }}
                    transition={{ delay: 0.15, duration: reduced ? 0 : 1.2, ease: "easeOut" }}
                  />
                  <span>
                    Today, {constants.membersToday} members: <em>{format(row.today)}</em>
                  </span>
                </div>
                <div>
                  <motion.i
                    className="is-after"
                    animate={{ width: shown ? `${(row.after / max) * 100}%` : "0%" }}
                    transition={{ delay: 0.35, duration: reduced ? 0 : 1.4, ease: "easeOut" }}
                  />
                  <span>With growth</span>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      <motion.p
        className="workshop-members-foot"
        initial={{ opacity: 0 }}
        animate={{ opacity: revealed > rows.length ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : 0.4 }}
      >
        <b>If we keep up our momentum.</b> Based on the chapter&rsquo;s own PALMS
        2026: each member gave{" "}
        {constants.referralsGivenPerMemberMonth.toFixed(1)} referrals and received{" "}
        {constants.referralsReceivedPerMemberMonth.toFixed(1)} a month. TYFTB:{" "}
        {formatCount(constants.tyfcbLast12Months) === "0"
          ? "—"
          : `£${formatCount(constants.tyfcbLast12Months)}`}{" "}
        in the last 12 months, scaled up in line with member numbers.
      </motion.p>

      {/* The last thing on the screen is the thing the room has to do next. */}
      <motion.div
        className="workshop-slide-cta"
        initial={{ opacity: 0, y: 18 }}
        animate={{
          opacity: revealed > rows.length + 1 ? 1 : 0,
          y: revealed > rows.length + 1 ? 0 : 18,
        }}
        transition={{ type: "spring", stiffness: 240, damping: 28 }}
        aria-hidden={revealed <= rows.length + 1}
      >
        <div className="workshop-slide-cta-qr">
          <QRCode value={portalUrl} size={256} style={{ width: "100%", height: "100%" }} />
        </div>
        <div>
          <b>Now go and claim them</b>
          <p>
            Every name from today is in the members&rsquo; portal. Take on the people
            you know, get the opening message, and invite them.
          </p>
          <span className="workshop-slide-cta-url">
            {portalUrl.replace("https://", "")}
          </span>
          {portalPassword ? (
            <em>
              Password: <b>{portalPassword}</b>
            </em>
          ) : (
            <em>Ask whoever is running the session for the password</em>
          )}
        </div>
      </motion.div>
    </div>
  );
}

/**
 * Counts from one figure to another once its delay has elapsed.
 *
 * Driven by a spring on a plain number rather than CSS, so the value the room
 * reads is always the value being animated.
 */
function CountUp({
  to,
  from = 0,
  delay,
  format,
  className,
}: {
  to: number;
  from?: number;
  delay: number;
  format?: (value: number) => string;
  className?: string;
}) {
  const reduced = useReducedMotion() ?? false;
  // Under reduced motion the final figure is the initial state, so nothing
  // has to be set from inside the effect.
  const [value, setValue] = useState(reduced ? to : from);

  useEffect(() => {
    if (reduced) return;

    let frame = 0;
    let cancelled = false;
    const started = performance.now() + delay * 1000;
    const duration = 1100;

    const tick = (now: number) => {
      if (cancelled) return;
      if (now < started) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(from + (to - from) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [to, from, delay, reduced]);

  if (format) return <b className={className}>{format(value)}</b>;
  return <Odometer value={value} className={className ?? "workshop-slide-step-value"} />;
}
