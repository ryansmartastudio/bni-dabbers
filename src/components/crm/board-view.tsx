"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  cardJoined,
  cardNotProceeding,
  moveCard,
} from "@/actions/follow-up";
import { Sheet } from "@/components/crm/sheet";
import {
  BOARD_STAGES,
  NOT_PROCEEDING_LABELS,
  STAGE_LABELS,
  nextStage,
  previousStage,
  type BoardCard,
  type BoardStage,
  type ConversionCounts,
} from "@/lib/crm/board-rules";
import type { FollowUpCapability } from "@/lib/crm/follow-up-roles";

/**
 * The conversion board.
 *
 * Four columns that scroll sideways and snap, one at a time on a phone and
 * all four at once from a tablet up. No dragging: dragging works at a desk
 * and not on a bus, and this gets opened on a bus. Every card carries a back
 * and a forward button instead, which is also how a mis-tap gets undone.
 *
 * The red edge is the only thing on a card that is not a fact about the
 * person. It means nobody has touched them for longer than this column
 * allows, and it is the whole point of the board: a chapter does not lose
 * visitors by deciding against them, it loses them by not ringing for a
 * fortnight.
 */
export function BoardView({
  cards,
  counts,
  can,
  chapterName,
}: {
  cards: BoardCard[];
  counts: ConversionCounts;
  can: FollowUpCapability[];
  chapterName: string;
}) {
  const mayMove = can.includes("move");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** The card whose "not proceeding" sheet is open. */
  const [closing, setClosing] = useState<BoardCard | null>(null);

  function run(work: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const outcome = await work();
      if (!outcome.ok) setError(outcome.error ?? "That didn't work.");
    });
  }

  const chasing = cards.filter((card) => card.chase).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-xl font-bold text-foreground">
            Conversion board
          </h1>
          <Link
            href="/crm/follow-up"
            className="shrink-0 text-sm font-semibold text-bni"
          >
            The list
          </Link>
        </div>

        <p className="mt-0.5 text-sm text-muted">
          {cards.length === 0
            ? `Nobody is on ${chapterName}'s board yet.`
            : chasing === 0
              ? `${cards.length} on the board, all up to date.`
              : `${cards.length} on the board. ${chasing} ${
                  chasing === 1 ? "needs" : "need"
                } chasing.`}
        </p>

        <Line counts={counts} />

        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
          >
            {error}
          </p>
        ) : null}
      </div>

      {/* Scroll-snap rather than a carousel: the browser already does this
          properly, including with a trackpad and a keyboard. */}
      <div className="mt-4 min-h-0 flex-1 overflow-x-auto overflow-y-hidden pb-6">
        <div className="mx-auto flex h-full w-full max-w-6xl snap-x snap-mandatory gap-3 px-4 sm:px-6">
          {BOARD_STAGES.map((stage) => (
            <Column
              key={stage}
              stage={stage}
              cards={cards.filter((card) => card.stage === stage)}
              mayMove={mayMove}
              pending={pending}
              onMove={(card, to) => run(() => moveCard(card.id, to))}
              onJoined={(card) => run(() => cardJoined(card.id))}
              onClose={(card) => setClosing(card)}
            />
          ))}
        </div>
      </div>

      {closing ? (
        <NotProceedingSheet
          card={closing}
          pending={pending}
          onCancel={() => setClosing(null)}
          onChoose={(reason, keep) =>
            run(async () => {
              const outcome = await cardNotProceeding(closing.id, reason, keep);
              if (outcome.ok) setClosing(null);
              return outcome;
            })
          }
        />
      ) : null}
    </div>
  );
}

/** How many ever got this far. Not how many are sitting there today. */
function Line({ counts }: { counts: ConversionCounts }) {
  const steps: Array<[string, number]> = [
    ["Interested", counts.interested],
    ["Link sent", counts.linkSent],
    ["Applied", counts.applied],
    ["Approved", counts.approved],
    ["Joined", counts.joined],
  ];

  return (
    <ol className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
      {steps.map(([label, value]) => (
        <li
          key={label}
          className="min-w-[4.5rem] flex-1 rounded-xl bg-white px-2.5 py-2"
        >
          <span className="block text-lg font-bold text-foreground">
            {value}
          </span>
          <span className="block text-[11px] leading-tight text-muted">
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Column({
  stage,
  cards,
  mayMove,
  pending,
  onMove,
  onJoined,
  onClose,
}: {
  stage: BoardStage;
  cards: BoardCard[];
  mayMove: boolean;
  pending: boolean;
  onMove: (card: BoardCard, to: BoardStage) => void;
  onJoined: (card: BoardCard) => void;
  onClose: (card: BoardCard) => void;
}) {
  return (
    <section className="flex w-[82vw] shrink-0 snap-start flex-col sm:w-auto sm:flex-1">
      <h2 className="flex items-baseline gap-2 px-1 pb-2">
        <span className="text-sm font-bold text-foreground">
          {STAGE_LABELS[stage]}
        </span>
        <span className="text-sm font-semibold text-ink-muted">
          {cards.length}
        </span>
      </h2>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto rounded-2xl bg-surface-muted/60 p-2">
        {cards.length === 0 ? (
          <p className="px-1 py-6 text-center text-xs text-ink-muted">
            Nobody here.
          </p>
        ) : (
          cards.map((card) => (
            <Card
              key={card.id}
              card={card}
              mayMove={mayMove}
              pending={pending}
              onMove={onMove}
              onJoined={onJoined}
              onClose={onClose}
            />
          ))
        )}
      </div>
    </section>
  );
}

function Card({
  card,
  mayMove,
  pending,
  onMove,
  onJoined,
  onClose,
}: {
  card: BoardCard;
  mayMove: boolean;
  pending: boolean;
  onMove: (card: BoardCard, to: BoardStage) => void;
  onJoined: (card: BoardCard) => void;
  onClose: (card: BoardCard) => void;
}) {
  const back = previousStage(card.stage);
  const forward = nextStage(card.stage);

  return (
    <article
      className={`rounded-xl border-l-4 bg-white p-2.5 shadow-sm ${
        card.chase ? "border-l-bni" : "border-l-transparent"
      }`}
    >
      <Link
        href={`/crm/follow-up?visitor=${card.id}`}
        className="block"
        scroll={false}
      >
        <p className="text-sm font-bold text-foreground">{card.name}</p>
        {card.profession ? (
          <p className="truncate text-xs text-muted">{card.profession}</p>
        ) : null}
      </Link>

      <p className="mt-1 text-[11px] text-ink-muted">
        {card.rating ? `Rated ${card.rating}` : "Unrated"}
        {" · "}
        {card.daysHere === 0
          ? "moved today"
          : `${card.daysHere} ${card.daysHere === 1 ? "day" : "days"} here`}
        {card.chase ? " · needs chasing" : ""}
      </p>

      {mayMove ? (
        <div className="mt-2 flex gap-1.5">
          <button
            type="button"
            disabled={pending || !back}
            onClick={() => back && onMove(card, back)}
            aria-label={back ? `Move back to ${STAGE_LABELS[back]}` : "Already first"}
            className="min-h-[2.25rem] w-9 rounded-lg border border-border text-sm font-bold text-foreground disabled:opacity-30"
          >
            &larr;
          </button>
          {forward ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => onMove(card, forward)}
              className="min-h-[2.25rem] flex-1 rounded-lg bg-bni px-2 text-xs font-bold text-white disabled:opacity-40"
            >
              {STAGE_LABELS[forward]}
            </button>
          ) : (
            // The end of the board is not a column: joining takes the card
            // off it, and the pipeline's own 'joined' already means that.
            <button
              type="button"
              disabled={pending}
              onClick={() => onJoined(card)}
              className="min-h-[2.25rem] flex-1 rounded-lg bg-[#1F7A3E] px-2 text-xs font-bold text-white disabled:opacity-40"
            >
              They joined
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => onClose(card)}
            aria-label="Not proceeding"
            className="min-h-[2.25rem] w-9 rounded-lg border border-border text-sm font-bold text-ink-muted disabled:opacity-30"
          >
            &times;
          </button>
        </div>
      ) : null}
    </article>
  );
}

/**
 * Why they are not proceeding, and whether that is "not now" or "no".
 *
 * Two endings on purpose. Timing and cost are both answers that change, so
 * "keep in touch" drops them to a 3 and leaves them on the list; "close" is
 * for the ones that will not change.
 */
function NotProceedingSheet({
  card,
  pending,
  onCancel,
  onChoose,
}: {
  card: BoardCard;
  pending: boolean;
  onCancel: () => void;
  onChoose: (reason: string, keep: boolean) => void;
}) {
  const [reason, setReason] = useState<string>("timing");

  return (
    <Sheet
      title={`${card.name} isn't proceeding`}
      subtitle="Which is it, and do we keep in touch?"
      onClose={onCancel}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => onChoose(reason, false)}
            className="min-h-[2.75rem] flex-1 rounded-xl border border-border bg-white px-3 text-sm font-semibold text-foreground disabled:opacity-40"
          >
            Close it
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => onChoose(reason, true)}
            className="min-h-[2.75rem] flex-1 rounded-xl bg-bni px-3 text-sm font-bold text-white disabled:opacity-40"
          >
            Keep in touch
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {Object.entries(NOT_PROCEEDING_LABELS).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={reason === value}
            onClick={() => setReason(value)}
            className={`min-h-[2.75rem] rounded-xl border-2 px-3 text-sm font-semibold transition ${
              reason === value
                ? "border-bni bg-[#FDF1F2] text-foreground"
                : "border-border bg-white text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <p className="mt-3 text-xs text-ink-muted">
        Keeping in touch drops them to a 3 and leaves them on the list.
        Closing takes them out of the process. Either can be undone.
      </p>
    </Sheet>
  );
}
