"use client";

import { useMemo, useState, useTransition } from "react";
import { addMember, sendWelcomeTo, setAdmin } from "@/actions/crm";
import type { WelcomeRecipient, WelcomeSendResult } from "@/lib/crm/welcome";

function when(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Who in the chapter knows the CRM exists, and who still needs telling.
 *
 * The send button is the only thing in here that reaches outside the app, so
 * it is deliberately slow to press: you pick people, the button counts them
 * back at you, and then it asks once more. Nobody should be able to email
 * thirty-six people by clicking the wrong thing.
 *
 * Adding somebody opens by itself when the chapter is empty, because that is
 * a new chapter's first screen and every other control here needs a member to
 * act on. It stays open after each one: a chapter being set up is adding a
 * list of people, not one.
 */
export function MemberAccessView({
  recipients,
}: {
  recipients: WelcomeRecipient[];
}) {
  const notTold = useMemo(
    () => recipients.filter((r) => !r.signedIn && !r.emailedAt),
    [recipients],
  );
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  // Open from the start for a chapter with nobody in it -- there is nothing
  // else to do on the page, so hiding it behind a button is a dead end.
  const [adding, setAdding] = useState(recipients.length === 0);
  const [fresh, setFresh] = useState(blankPerson);
  const [freshAdmin, setFreshAdmin] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<WelcomeSendResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const signedIn = recipients.filter((r) => r.signedIn).length;
  const admins = recipients.filter((r) => r.isAdmin).length;
  const emailed = recipients.filter((r) => r.emailedAt).length;

  function toggle(id: string) {
    setChosen((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirming(false);
  }

  function selectAllNotTold() {
    setChosen(new Set(notTold.map((r) => r.id)));
    setConfirming(false);
  }

  function clear() {
    setChosen(new Set());
    setConfirming(false);
  }

  function setFreshField(key: keyof typeof fresh, value: string) {
    setFresh((previous) => ({ ...previous, [key]: value }));
    setError(null);
  }

  function addSomebody() {
    setError(null);
    setAdded(null);
    startTransition(async () => {
      const outcome = await addMember({ ...fresh, makeAdmin: freshAdmin });
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      setAdded(
        outcome.data.admin
          ? `${outcome.data.name} is in, and runs the chapter.`
          : `${outcome.data.name} is in.`,
      );
      // Cleared rather than closed: the next one is usually right behind.
      setFresh(blankPerson);
      setFreshAdmin(false);
    });
  }

  function toggleAdmin(id: string, next: boolean) {
    setError(null);
    startTransition(async () => {
      const outcome = await setAdmin(id, next);
      if (!outcome.ok) setError(outcome.error);
    });
  }

  function send() {
    setError(null);
    setResult(null);
    startTransition(async () => {
      const outcome = await sendWelcomeTo([...chosen]);
      setConfirming(false);
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      setResult(outcome.data);
      setChosen(new Set());
    });
  }

  const count = chosen.size;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-4xl">
        <header className="mb-5">
          <h1 className="text-xl font-bold text-foreground">Member access</h1>
          <p className="mt-0.5 text-sm text-muted">
            Who can get into the pipeline, who still needs telling, and who
            runs it. Admins only.
          </p>
        </header>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure value={recipients.length} label="active members" />
          <Figure value={signedIn} label="have signed in" />
          <Figure value={emailed} label="have been emailed" />
          <Figure value={admins} label="chapter admins" />
        </div>

        <section className="mt-4 rounded-2xl border border-border bg-white p-4">
          {adding ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-foreground">
                    Add somebody to the chapter
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    Admin can be set now, before they have an account — it
                    takes effect the first time they sign in. Nothing is
                    emailed until you send the welcome below.
                  </p>
                </div>
                {recipients.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    className="shrink-0 text-xs font-semibold text-muted hover:text-foreground"
                  >
                    Close
                  </button>
                ) : null}
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <input
                  value={fresh.firstName}
                  onChange={(event) => setFreshField("firstName", event.target.value)}
                  placeholder="First name"
                  aria-label="First name"
                  className={inputClass}
                />
                <input
                  value={fresh.lastName}
                  onChange={(event) => setFreshField("lastName", event.target.value)}
                  placeholder="Last name"
                  aria-label="Last name"
                  className={inputClass}
                />
                <input
                  value={fresh.email}
                  onChange={(event) => setFreshField("email", event.target.value)}
                  placeholder="Email address"
                  aria-label="Email address"
                  type="email"
                  autoComplete="off"
                  className={inputClass}
                />
                <input
                  value={fresh.bniSeat}
                  onChange={(event) => setFreshField("bniSeat", event.target.value)}
                  placeholder="Seat, e.g. Accountant"
                  aria-label="Seat"
                  className={inputClass}
                />
                <input
                  value={fresh.company}
                  onChange={(event) => setFreshField("company", event.target.value)}
                  placeholder="Company"
                  aria-label="Company"
                  className={`${inputClass} sm:col-span-2`}
                />
              </div>

              {/* The email is how a sign-in is matched to this row, which is
                  why it is the one field besides a first name that cannot be
                  left out. */}
              <label className="mt-3 flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={freshAdmin}
                  onChange={(event) => setFreshAdmin(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>
                  <span className="block text-sm font-bold text-foreground">
                    Make them a chapter admin
                  </span>
                  <span className="block text-xs text-muted">
                    They get the reports and this page, for this chapter only.
                  </span>
                </span>
              </label>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    pending ||
                    fresh.firstName.trim() === "" ||
                    !fresh.email.includes("@")
                  }
                  onClick={addSomebody}
                  className="rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                >
                  {pending ? "Adding" : freshAdmin ? "Add as an admin" : "Add them"}
                </button>
                {added ? (
                  <span className="text-xs font-semibold text-foreground">
                    {added}
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="text-sm font-bold text-foreground underline underline-offset-2"
            >
              Add somebody to the chapter
            </button>
          )}
        </section>

        {result ? (
          <section className="mt-4 rounded-2xl border border-border bg-surface-muted p-4">
            <p className="text-sm font-bold text-foreground">
              {result.sent} {result.sent === 1 ? "email" : "emails"} sent.
            </p>
            {result.failures.length > 0 ? (
              <div className="mt-2">
                <p className="text-xs font-bold text-bni">
                  {result.failures.length} did not go:
                </p>
                <ul className="mt-1 space-y-0.5">
                  {result.failures.map((failure) => (
                    <li key={failure.email} className="text-xs text-muted">
                      {failure.name} &lt;{failure.email}&gt; &mdash;{" "}
                      {failure.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {result.skipped.length > 0 ? (
              <div className="mt-2">
                <p className="text-xs font-bold text-foreground">
                  {result.skipped.length} skipped:
                </p>
                <ul className="mt-1 space-y-0.5">
                  {result.skipped.map((skip) => (
                    <li key={skip.name} className="text-xs text-muted">
                      {skip.name} &mdash; {skip.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-2xl border border-border bg-surface-muted p-3 text-sm font-semibold text-bni"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selectAllNotTold}
            disabled={notTold.length === 0}
            className="rounded-xl border border-border px-3 py-2 text-sm font-semibold text-foreground disabled:opacity-50"
          >
            Select the {notTold.length} not told yet
          </button>
          {count > 0 ? (
            <button
              type="button"
              onClick={clear}
              className="rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:text-foreground"
            >
              Clear
            </button>
          ) : null}
        </div>

        {count > 0 ? (
          <div className="mt-3 rounded-2xl border border-bni bg-white p-4">
            {confirming ? (
              <>
                <p className="text-sm font-bold text-foreground">
                  Send the welcome email to {count}{" "}
                  {count === 1 ? "person" : "people"}?
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  It goes out now, from the chapter, and cannot be recalled.
                  Each one is told to sign in with the address on their own
                  member record.
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={send}
                    className="rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {pending ? "Sending" : `Yes, send ${count}`}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setConfirming(false)}
                    className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="w-full rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white"
              >
                Send the welcome email to {count}{" "}
                {count === 1 ? "person" : "people"}
              </button>
            )}
          </div>
        ) : null}

        {recipients.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-border bg-surface-muted p-4 text-sm text-muted">
            Nobody is in this chapter yet. Add whoever is going to run it
            above, tick the admin box, and they can take it from there.
          </p>
        ) : null}

        <ul className="mt-4 space-y-1.5">
          {recipients.map((person) => {
            const picked = chosen.has(person.id);
            return (
              <li key={person.id}>
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                    picked
                      ? "border-bni bg-surface-muted"
                      : "border-border bg-white"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={picked}
                    onChange={() => toggle(person.id)}
                    className="size-4 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-foreground">
                      {person.name}
                      <span className="ml-2 font-semibold text-ink-muted">
                        {person.seat}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {person.email}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-[11px] font-semibold">
                    {person.signedIn ? (
                      <span className="text-foreground">Signed in</span>
                    ) : person.emailedAt ? (
                      <span className="text-ink-muted">
                        Emailed {when(person.emailedAt)}
                      </span>
                    ) : (
                      <span className="text-bni">Not told yet</span>
                    )}
                  </span>
                  {/* A button inside the label would be caught by the
                      label's own click, so it stops the event rather than
                      silently ticking the checkbox as well. */}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      toggleAdmin(person.id, !person.isAdmin);
                    }}
                    aria-pressed={person.isAdmin}
                    title={
                      person.isAdmin
                        ? "Sees the reports and this page. Press to remove."
                        : "Press to let them see the reports and this page."
                    }
                    className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
                      person.isAdmin
                        ? "bg-bni text-white"
                        : "border border-border text-ink-muted hover:text-foreground"
                    }`}
                  >
                    {person.isAdmin ? "Admin" : "Make admin"}
                  </button>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

const blankPerson = {
  firstName: "",
  lastName: "",
  email: "",
  company: "",
  bniSeat: "",
};

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-foreground outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/20";

function Figure({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-xl border border-border bg-white px-3 py-2">
      <p className="text-xl font-bold tabular-nums leading-none text-foreground">
        {value}
      </p>
      <p className="mt-0.5 text-[11px] font-semibold text-muted">{label}</p>
    </div>
  );
}
