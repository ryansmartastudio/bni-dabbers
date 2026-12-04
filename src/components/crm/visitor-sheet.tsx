"use client";

import { useState, useTransition } from "react";
import {
  addAction,
  addVisitorNote,
  emailApplicationLink,
  markActionDone,
  noteWhatsAppOpened,
  previewMessage,
  rate,
  type MessagePreview,
} from "@/actions/follow-up";
import { Sheet } from "@/components/crm/sheet";
import type { FollowUpCapability } from "@/lib/crm/follow-up-roles";
import type { FollowUpVisitor } from "@/lib/crm/follow-up-list";
import {
  CONTACT_WITHIN_HOURS,
  RATING_LABELS,
  SUGGESTED_ACTION,
} from "@/lib/crm/follow-up-rules";

export type SheetMember = { id: string; name: string };

/**
 * One visitor, over the list rather than instead of it.
 *
 * The brief wants the 1/2/3 buttons first on a phone, and they are: above
 * the contact details, above the history, above everything. Somebody opening
 * this at twenty past eight is here to rate somebody, and anything placed
 * before that is in the way.
 *
 * Rating opens the follow-up form with the right job, the right owner and
 * the right date already in it, because the rating already decided all three
 * -- a 1 means send them the application within the day. It is pre-filled
 * and not written: the date and the owner are somebody's to change, and a
 * follow-up nobody agreed to is how a board fills up with work that never
 * happens.
 *
 * Email and phone ARE tappable here, unlike in the list. That is the
 * difference between a row somebody is scrolling past and a record they have
 * deliberately opened: here a tap on a number means "ring them", and there
 * it would have meant "I slipped".
 */
export function VisitorSheet({
  visitor,
  can,
  members,
  meId,
  onClose,
}: {
  visitor: FollowUpVisitor;
  can: FollowUpCapability[];
  members: SheetMember[];
  meId: string;
  onClose: () => void;
}) {
  const may = (capability: FollowUpCapability) => can.includes(capability);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  /** The follow-up form, open only when there is a reason for it to be. */
  const [draft, setDraft] = useState<{
    action: string;
    ownerMemberId: string;
    dueOn: string;
  } | null>(null);

  /**
   * Who was emailed about the last follow-up added here.
   *
   * Said out loud because the alternative is a chapter inventing its own
   * protocol: without this, the person assigning a job cannot tell whether
   * the owner has been told, so the careful ones text them as well and the
   * rest assume somebody else has. Null when nobody needed telling -- most
   * often because they gave the job to themselves.
   */
  const [told, setTold] = useState<string | null>(null);

  const [note, setNote] = useState("");

  /** The application message, once somebody has asked to see it. */
  const [preview, setPreview] = useState<MessagePreview | null>(null);
  /**
   * How the link went, which is not the same as whether it arrived.
   *
   * WhatsApp opens on the sender's own phone with the text waiting; whether
   * they press send is between them and their thumb. Saying "sent" for that
   * would put a confident lie on the screen and in the log.
   */
  const [sent, setSent] = useState<{ to: string; how: "email" | "whatsapp" } | null>(
    null,
  );

  function run(work: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const outcome = await work();
      if (!outcome.ok) setError(outcome.error ?? "That didn't work.");
    });
  }

  function chooseRating(value: 1 | 2 | 3) {
    setError(null);
    setTold(null);
    startTransition(async () => {
      const outcome = await rate(visitor.id, value);
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      // What the rating implies, ready to be agreed or changed.
      setDraft({
        action: SUGGESTED_ACTION[value],
        ownerMemberId: meId,
        dueOn: inHours(CONTACT_WITHIN_HOURS[value]),
      });
    });
  }

  return (
    <Sheet
      tall
      title={visitor.name}
      subtitle={
        [visitor.profession, visitor.company].filter(Boolean).join(" · ") ||
        undefined
      }
      onClose={onClose}
    >
      {/* First, because this is what somebody came to do. */}
      <section>
        <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          {visitor.rating ? "Rated" : "How did they seem?"}
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {([1, 2, 3] as const).map((value) => {
            const chosen = visitor.rating === value;
            return (
              <button
                key={value}
                type="button"
                disabled={!may("rate") || pending}
                aria-pressed={chosen}
                onClick={() => chooseRating(value)}
                className={`min-h-[4.5rem] rounded-2xl border-2 px-2 py-2 text-left transition disabled:opacity-50 ${
                  chosen ? "border-bni bg-[#FDF1F2]" : "border-border bg-white"
                }`}
              >
                <span className="block text-xl font-extrabold text-foreground">
                  {value}
                </span>
                <span className="block text-[11px] leading-tight text-muted">
                  {RATING_LABELS[value]}
                </span>
              </button>
            );
          })}
        </div>
        {!may("rate") ? (
          <p className="mt-2 text-xs text-ink-muted">
            Only the leadership team, VO, or whoever owns a follow-up on this
            record can change it.
          </p>
        ) : null}
      </section>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
        >
          {error}
        </p>
      ) : null}

      {draft && may("act") ? (
        <div className="mt-3 rounded-2xl border-2 border-bni bg-white p-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            What happens next
          </p>
          <input
            value={draft.action}
            onChange={(event) =>
              setDraft({ ...draft, action: event.target.value })
            }
            className={`${INPUT} mt-1.5`}
          />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] font-semibold text-ink-muted">
                Who
              </span>
              <select
                value={draft.ownerMemberId}
                onChange={(event) =>
                  setDraft({ ...draft, ownerMemberId: event.target.value })
                }
                className={INPUT}
              >
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.id === meId ? `${member.name} (you)` : member.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-ink-muted">
                By when
              </span>
              <input
                type="date"
                value={draft.dueOn}
                onChange={(event) =>
                  setDraft({ ...draft, dueOn: event.target.value })
                }
                className={INPUT}
              />
            </label>
          </div>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="min-h-[2.75rem] flex-1 rounded-xl border border-border px-3 text-sm font-semibold text-muted"
            >
              Not now
            </button>
            <button
              type="button"
              disabled={pending || draft.action.trim().length === 0}
              onClick={() =>
                run(async () => {
                  const outcome = await addAction({
                    visitorId: visitor.id,
                    action: draft.action,
                    ownerMemberId: draft.ownerMemberId,
                    dueOn: draft.dueOn,
                  });
                  if (outcome.ok) {
                    setDraft(null);
                    setTold(outcome.data.told);
                  }
                  return outcome;
                })
              }
              className="min-h-[2.75rem] flex-1 rounded-xl bg-bni px-3 text-sm font-bold text-white disabled:opacity-40"
            >
              {pending ? "Saving…" : "Add follow-up"}
            </button>
          </div>
        </div>
      ) : null}

      {told ? (
        <p className="mt-3 rounded-xl border border-[#1F7A3E] bg-[#F1F8F3] px-4 py-3 text-sm font-semibold text-[#1F7A3E]">
          {told} has been emailed about it, and will get it again in their
          morning round-up as it falls due.
        </p>
      ) : null}

      {!draft && may("act") ? (
        <button
          type="button"
          onClick={() => {
            setTold(null);
            setDraft({
              action: "",
              ownerMemberId: meId,
              dueOn: inHours(48),
            });
          }}
          className="mt-3 min-h-[2.75rem] w-full rounded-xl border border-border bg-white px-4 text-sm font-semibold text-foreground"
        >
          Add a follow-up
        </button>
      ) : null}

      {/* The application link. This is what a rating of 1 is FOR, so it sits
          with the rating rather than three screens away. */}
      {may("send") ? (
        <div className="mt-3">
          {sent ? (
            <p className="rounded-xl border border-[#1F7A3E] bg-[#F1F8F3] px-4 py-3 text-sm font-semibold text-[#1F7A3E]">
              {sent.how === "email"
                ? `Application link emailed to ${sent.to}.`
                : `WhatsApp opened with the message ready for ${sent.to}. Press send in WhatsApp.`}{" "}
              They have moved to &ldquo;Link sent&rdquo; on the board.
            </p>
          ) : preview ? (
            <SendPanel
              preview={preview}
              pending={pending}
              onCancel={() => setPreview(null)}
              onEmail={() =>
                run(async () => {
                  const outcome = await emailApplicationLink(visitor.id);
                  if (outcome.ok) {
                    setSent({ to: outcome.data.to, how: "email" });
                    setPreview(null);
                  }
                  return outcome;
                })
              }
              onWhatsApp={() => {
                // Opened first, recorded second. The window has to be opened
                // by the tap itself or the phone blocks it.
                window.open(preview.whatsApp!, "_blank", "noopener");
                run(() => noteWhatsAppOpened(visitor.id));
                setSent({ to: visitor.phone ?? "them", how: "whatsapp" });
                setPreview(null);
              }}
            />
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const outcome = await previewMessage(visitor.id);
                  if (outcome.ok) setPreview(outcome.data);
                  return outcome;
                })
              }
              className="min-h-[2.75rem] w-full rounded-xl border border-bni bg-white px-4 text-sm font-bold text-bni disabled:opacity-40"
            >
              Send the application link
            </button>
          )}
        </div>
      ) : null}

      <Divider />

      <section>
        <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          Getting hold of them
        </p>
        <div className="mt-2 space-y-2">
          {visitor.email ? (
            <a
              href={`mailto:${visitor.email}`}
              className="flex min-h-[3rem] items-center rounded-xl border border-border bg-white px-3 text-sm font-semibold text-foreground"
            >
              <span className="truncate">{visitor.email}</span>
            </a>
          ) : null}
          {visitor.phone ? (
            <a
              href={`tel:${visitor.phone.replace(/\s+/g, "")}`}
              className="flex min-h-[3rem] items-center rounded-xl border border-border bg-white px-3 text-sm font-semibold text-foreground"
            >
              {visitor.phone}
            </a>
          ) : null}
          {!visitor.email && !visitor.phone ? (
            <p className="text-sm text-muted">
              No email or phone on record. The report had neither.
            </p>
          ) : null}
        </div>
      </section>

      <Divider />

      <section>
        <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          Visits
        </p>
        {visitor.visits.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No visits recorded.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {visitor.visits.map((visit) => (
              <li
                key={visit.visitDate}
                className="rounded-xl bg-white px-3 py-2 text-sm"
              >
                <span className="font-semibold text-foreground">
                  {niceDate(visit.visitDate)}
                </span>
                <span className="text-muted">
                  {" "}
                  &middot; {VISIT_TYPE[visit.visitType] ?? visit.visitType}
                </span>
                {/* Reference only. Never the follow-up owner. */}
                {visit.invitedBy ? (
                  <span className="block text-xs text-ink-muted">
                    Invited by {visit.invitedBy}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {visitor.actions.length > 0 ? (
        <>
          <Divider />
          <section>
            <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
              Follow-ups
            </p>
            <ul className="mt-2 space-y-1.5">
              {visitor.actions.map((action) => (
                <li
                  key={action.id}
                  className={`rounded-xl border bg-white px-3 py-2 ${
                    action.overdue ? "border-bni" : "border-border"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">
                        {action.action}
                      </p>
                      <p className="text-xs text-muted">
                        {action.doneAt
                          ? `Done ${niceDate(action.doneAt.slice(0, 10))}`
                          : `${action.overdue ? "Was due" : "Due"} ${niceDate(action.dueOn)}`}
                        {action.dueTime && !action.doneAt
                          ? ` at ${action.dueTime}`
                          : ""}
                        {action.ownerName ? ` · ${action.ownerName}` : ""}
                      </p>
                    </div>
                    {!action.doneAt && may("act") ? (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          run(() => markActionDone(visitor.id, action.id))
                        }
                        className="min-h-[2.5rem] shrink-0 rounded-xl border border-border px-3 text-xs font-bold text-foreground disabled:opacity-40"
                      >
                        Done
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}

      <Divider />

      <section>
        <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          Everything that has happened
        </p>

        {may("rate") ? (
          <div className="mt-2">
            <textarea
              value={note}
              rows={2}
              placeholder="What was said?"
              onChange={(event) => setNote(event.target.value)}
              className={`${INPUT} py-2`}
            />
            {note.trim().length > 0 ? (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const outcome = await addVisitorNote(visitor.id, note);
                    if (outcome.ok) setNote("");
                    return outcome;
                  })
                }
                className="mt-2 min-h-[2.75rem] w-full rounded-xl bg-bni px-4 text-sm font-bold text-white disabled:opacity-40"
              >
                {pending ? "Saving…" : "Save note"}
              </button>
            ) : null}
          </div>
        ) : null}

        {visitor.activity.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nothing recorded yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {visitor.activity.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="text-sm">
                <p className="text-foreground">{entry.body}</p>
                <p className="text-xs text-ink-muted">
                  {niceDateTime(entry.at)}
                  {entry.author ? ` · ${entry.author}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Sheet>
  );
}

/**
 * The message, in full, before it goes.
 *
 * Shown rather than summarised: it is a personal message with somebody's
 * name in it, and the one way to know it reads right is to read it. The
 * chapter's own link and sign-off are in there, so a chapter that has not
 * set them never reaches this panel at all -- the preview refuses first.
 */
function SendPanel({
  preview,
  pending,
  onCancel,
  onEmail,
  onWhatsApp,
}: {
  preview: MessagePreview;
  pending: boolean;
  onCancel: () => void;
  onEmail: () => void;
  onWhatsApp: () => void;
}) {
  return (
    <div className="rounded-2xl border-2 border-bni bg-white p-3">
      <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
        {preview.subject}
      </p>
      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
        {preview.body}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[2.75rem] flex-1 rounded-xl border border-border px-3 text-sm font-semibold text-muted"
        >
          Not yet
        </button>
        {preview.whatsApp ? (
          <button
            type="button"
            disabled={pending}
            onClick={onWhatsApp}
            className="min-h-[2.75rem] flex-1 rounded-xl bg-[#1F7A3E] px-3 text-sm font-bold text-white disabled:opacity-40"
          >
            WhatsApp
          </button>
        ) : null}
        {preview.email ? (
          <button
            type="button"
            disabled={pending}
            onClick={onEmail}
            className="min-h-[2.75rem] flex-1 rounded-xl bg-bni px-3 text-sm font-bold text-white disabled:opacity-40"
          >
            {pending ? "Sending…" : "Email it"}
          </button>
        ) : null}
      </div>

      {!preview.email && !preview.whatsApp ? (
        <p className="mt-2 text-xs text-ink-muted">
          No email or phone on this record, so there is nowhere to send it.
        </p>
      ) : null}
    </div>
  );
}

const INPUT =
  "block min-h-[2.75rem] w-full rounded-xl border border-border bg-white px-3 text-base text-foreground outline-none focus:border-bni";

const VISIT_TYPE: Record<string, string> = {
  first_visit: "First visit",
  repeat_visitor: "Repeat visit",
  substitute: "Substitute",
  guest: "Guest",
};

function Divider() {
  return <hr className="my-4 border-border" />;
}

/** A due date so many hours from now, as a plain date. */
function inHours(hours: number): string {
  const when = new Date(Date.now() + hours * 60 * 60 * 1000);
  return when.toLocaleDateString("en-CA");
}

function niceDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })
    .replace(",", "");
}

function niceDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
