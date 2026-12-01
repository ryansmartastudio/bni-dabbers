"use client";

import { useState, useTransition } from "react";
import {
  addChapterMemberAction,
  importChapterMembersAction,
  listChapterMembersAction,
  removeChapterMemberAction,
  updateChapterMemberAction,
} from "@/actions/platform";
import { memberCsvTemplate } from "@/lib/platform/member-csv";
import type {
  ChapterMember,
  MemberEdits,
  MemberStatus,
} from "@/lib/platform/chapter-members";
import { TEAMS } from "@/lib/workshop/config";

/**
 * A chapter's roster, editable.
 *
 * Members could only be set at creation, from a CSV pasted once, which meant
 * a chapter that joined with a typo in somebody's email had no way to say
 * so -- and a chapter that gained a member the week after had to be deleted
 * and rebuilt. Both are ordinary, and both were impossible.
 *
 * Each row saves itself rather than joining the page's one Save button.
 * Correcting one person is a complete act, and batching it with a venue
 * change makes it unclear what a failure means.
 *
 * The list is reloaded from the server after every change rather than
 * patched locally. It is a page somebody opens to fix something and then
 * leaves, and a list that reflects what is actually stored is worth more
 * here than one that never flickers.
 */
export function ChapterMembersEditor({
  chapterId,
  initial,
  powerTeams,
}: {
  chapterId: string;
  initial: ChapterMember[];
  powerTeams: boolean;
}) {
  const [people, setPeople] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [csv, setCsv] = useState("");
  const [csvName, setCsvName] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function reload() {
    setPeople(await listChapterMembersAction(chapterId));
  }

  const active = people.filter((person) => person.status === "active").length;

  return (
    <section className="mt-6 rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-sm font-bold text-foreground">Their members</h2>
        <span className="text-xs text-muted">
          {people.length} on the roster, {active} active
        </span>
        <button
          type="button"
          onClick={() => {
            setAdding((value) => !value);
            setEditing(null);
            setImporting(false);
          }}
          className="ml-auto rounded-xl border border-border px-3 py-1.5 text-xs font-bold text-foreground"
        >
          {adding ? "Cancel" : "Add a member"}
        </button>
        <button
          type="button"
          onClick={() => {
            setImporting((value) => !value);
            setEditing(null);
            setAdding(false);
          }}
          className="rounded-xl border border-border px-3 py-1.5 text-xs font-bold text-foreground"
        >
          {importing ? "Cancel" : "Upload a CSV"}
        </button>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-border bg-surface-muted p-3 text-sm font-semibold text-bni"
        >
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="mt-3 rounded-xl border border-border bg-surface-muted p-3 text-sm font-semibold text-foreground">
          {note}
        </p>
      ) : null}

      {adding ? (
        <MemberFields
          powerTeams={powerTeams}
          busy={pending}
          submitLabel="Add them"
          onCancel={() => setAdding(false)}
          onSubmit={(edits) =>
            startTransition(async () => {
              setError(null);
              setNote(null);
              const result = await addChapterMemberAction(chapterId, edits);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              setAdding(false);
              setNote(`${edits.firstName} is on the roster.`);
              await reload();
            })
          }
        />
      ) : null}

      {importing ? (
        <div className="mt-3 rounded-xl border border-border bg-surface-muted p-3">
          <p className="text-xs text-muted">
            Matched on email: somebody already on the roster is updated, not
            added twice. Nobody is removed for being missing from the file.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <label className="cursor-pointer rounded-xl border border-border bg-white px-3 py-2 text-sm font-semibold text-foreground">
              Choose a CSV
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                className="hidden"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setCsvName(file.name);
                  setCsv(await file.text());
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
            {csvName ? <span className="text-xs text-muted">{csvName}</span> : null}
          </div>
          <textarea
            value={csv}
            onChange={(event) => {
              setCsvName(null);
              setCsv(event.target.value);
            }}
            rows={7}
            placeholder={
              "Name,Email,Company,Seat\nJane Smith,jane@example.co.uk,Smith Ltd,Accountant"
            }
            className={`${inputClass} mt-2 font-mono text-xs`}
          />
          <button
            type="button"
            disabled={pending || csv.trim() === ""}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                setNote(null);
                const result = await importChapterMembersAction(chapterId, csv);
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                setNote(
                  `${result.added} added, ${result.updated} updated` +
                    (result.skipped > 0
                      ? `, ${result.skipped} skipped — check those rows for a missing name or a repeated email.`
                      : "."),
                );
                setCsv("");
                setCsvName(null);
                setImporting(false);
                await reload();
              })
            }
            className="mt-2 rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {pending ? "Reading" : "Import them"}
          </button>
        </div>
      ) : null}

      {people.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          Nobody yet. Add them one at a time, or upload the chapter&rsquo;s list.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {people.map((person) =>
            editing === person.id ? (
              <li key={person.id} className="py-2">
                <MemberFields
                  person={person}
                  powerTeams={powerTeams}
                  busy={pending}
                  submitLabel="Save them"
                  onCancel={() => setEditing(null)}
                  onSubmit={(edits) =>
                    startTransition(async () => {
                      setError(null);
                      setNote(null);
                      const result = await updateChapterMemberAction(
                        chapterId,
                        person.id,
                        edits,
                      );
                      if (!result.ok) {
                        setError(result.error);
                        return;
                      }
                      setEditing(null);
                      setNote("Saved.");
                      await reload();
                    })
                  }
                  onRemove={() =>
                    startTransition(async () => {
                      setError(null);
                      setNote(null);
                      const result = await removeChapterMemberAction(
                        chapterId,
                        person.id,
                      );
                      if (!result.ok) {
                        setError(result.error);
                        return;
                      }
                      setEditing(null);
                      setNote(
                        result.deleted
                          ? `${person.firstName} was removed.`
                          : `${person.firstName} has signed in before, so they were marked former rather than deleted.`,
                      );
                      await reload();
                    })
                  }
                />
              </li>
            ) : (
              <li
                key={person.id}
                className="flex flex-wrap items-baseline gap-x-2 py-2"
              >
                <span className="text-sm font-semibold text-foreground">
                  {person.firstName} {person.lastName}
                </span>
                <span className="text-xs text-muted">{person.email}</span>
                {person.bniSeat ? (
                  <span className="text-xs text-ink-muted">{person.bniSeat}</span>
                ) : null}
                {person.status === "active" ? null : (
                  <span className="rounded-lg border border-border px-1.5 text-[11px] font-bold text-muted">
                    {person.status === "on_leave" ? "On leave" : "Former"}
                  </span>
                )}
                {person.clerkUserId ? (
                  <span className="text-[11px] text-muted">signed in</span>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setEditing(person.id);
                    setAdding(false);
                    setImporting(false);
                  }}
                  className="ml-auto text-xs font-bold text-foreground underline underline-offset-2"
                >
                  Edit
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

/**
 * One member's fields, for both adding and editing.
 *
 * The same form either way, because they are the same fields and a separate
 * add form is a second place for a column to be forgotten.
 */
function MemberFields({
  person,
  powerTeams,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
  onRemove,
}: {
  person?: ChapterMember;
  powerTeams: boolean;
  busy: boolean;
  submitLabel: string;
  onSubmit: (edits: MemberEdits) => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const [edits, setEdits] = useState<MemberEdits>({
    firstName: person?.firstName ?? "",
    lastName: person?.lastName ?? "",
    email: person?.email ?? "",
    company: person?.company ?? "",
    bniSeat: person?.bniSeat ?? "",
    phone: person?.phone ?? "",
    powerTeam: person?.powerTeam ?? null,
    status: person?.status ?? "active",
  });
  const [confirming, setConfirming] = useState(false);

  function set(key: keyof MemberEdits, value: string | null) {
    setEdits((previous) => ({ ...previous, [key]: value }));
  }

  return (
    <div className="mt-3 rounded-xl border border-border bg-surface-muted p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="First name">
          <input
            value={edits.firstName}
            onChange={(event) => set("firstName", event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Last name">
          <input
            value={edits.lastName}
            onChange={(event) => set("lastName", event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Email" hint="how they get into the CRM">
          <input
            value={edits.email}
            onChange={(event) => set("email", event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Phone">
          <input
            value={edits.phone}
            onChange={(event) => set("phone", event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Company">
          <input
            value={edits.company}
            onChange={(event) => set("company", event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Seat">
          <input
            value={edits.bniSeat}
            onChange={(event) => set("bniSeat", event.target.value)}
            className={inputClass}
          />
        </Field>
        {/* A chapter that runs no power teams has nothing to pick from, and
            offering four would put members on teams the night never uses. */}
        {powerTeams ? (
          <Field label="Power team">
            <select
              value={edits.powerTeam ?? ""}
              onChange={(event) => set("powerTeam", event.target.value || null)}
              className={inputClass}
            >
              <option value="">None</option>
              {TEAMS.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="Status">
          <select
            value={edits.status}
            onChange={(event) =>
              set("status", event.target.value as MemberStatus)
            }
            className={inputClass}
          >
            <option value="active">Active</option>
            <option value="on_leave">On leave</option>
            <option value="former">Former</option>
          </select>
        </Field>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => onSubmit(edits)}
          className="rounded-xl bg-bni px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? "Saving" : submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-semibold text-muted"
        >
          Cancel
        </button>
        {onRemove ? (
          confirming ? (
            <button
              type="button"
              disabled={busy}
              onClick={onRemove}
              className="ml-auto rounded-xl border border-bni px-3 py-2 text-xs font-bold text-bni disabled:opacity-50"
            >
              {person?.clerkUserId
                ? "Yes, mark them former"
                : "Yes, remove them"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="ml-auto text-xs font-semibold text-muted underline underline-offset-2"
            >
              Remove
            </button>
          )
        ) : null}
      </div>
      {confirming && person?.clerkUserId ? (
        <p className="mt-2 text-xs text-muted">
          They have signed in before, so their row is kept and marked former
          rather than deleted — deleting it would leave them signed in to a CRM
          that no longer knows who they are.
        </p>
      ) : null}
    </div>
  );
}

const inputClass =
  "w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-foreground outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/20";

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
