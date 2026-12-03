"use client";

import { useState, useTransition } from "react";
import { addWalkInVisitor, type NewWalkIn } from "@/actions/follow-up";
import { Sheet, SheetActions } from "@/components/crm/sheet";

/**
 * Somebody who turned up and is not on the report.
 *
 * Deliberately short. The only fields that are required are the ones the
 * process cannot run without -- a name, and the day they came -- because
 * this gets filled in at a table with a coffee in the other hand, and a form
 * that asks for a profession before it will accept a visitor is a form that
 * gets skipped and a visitor that gets lost.
 *
 * The date defaults to the chapter's most recent meeting rather than to
 * today, since the person typing is usually catching up on Thursday
 * afternoon or Friday morning.
 */
export function AddVisitorSheet({
  lastMeetingDate,
  onClose,
  onAdded,
}: {
  lastMeetingDate: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [form, setForm] = useState<NewWalkIn>({
    name: "",
    visitDate: lastMeetingDate,
    visitType: "first_visit",
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function set<K extends keyof NewWalkIn>(key: K, value: NewWalkIn[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const outcome = await addWalkInVisitor(form);
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      onAdded();
    });
  }

  return (
    <Sheet
      tall
      title="Add a visitor"
      subtitle="Somebody who is not on the report yet"
      onClose={onClose}
      footer={
        <SheetActions onCancel={onClose}>
          <button
            type="button"
            disabled={pending || form.name.trim().length === 0}
            onClick={save}
            className="min-h-[2.75rem] flex-1 rounded-xl bg-bni px-4 text-sm font-bold text-white transition disabled:opacity-40"
          >
            {pending ? "Adding…" : "Add them"}
          </button>
        </SheetActions>
      }
    >
      <div className="space-y-3">
        <Field label="Name" required>
          <input
            autoFocus
            value={form.name}
            onChange={(event) => set("name", event.target.value)}
            autoCapitalize="words"
            className={INPUT}
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Company">
            <input
              value={form.company ?? ""}
              onChange={(event) => set("company", event.target.value)}
              autoCapitalize="words"
              className={INPUT}
            />
          </Field>
          <Field label="What they do">
            <input
              value={form.profession ?? ""}
              onChange={(event) => set("profession", event.target.value)}
              className={INPUT}
            />
          </Field>
        </div>

        <Field label="Email">
          <input
            type="email"
            inputMode="email"
            autoCapitalize="off"
            autoCorrect="off"
            value={form.email ?? ""}
            onChange={(event) => set("email", event.target.value)}
            className={INPUT}
          />
        </Field>

        <Field label="Phone">
          <input
            type="tel"
            inputMode="tel"
            value={form.phone ?? ""}
            onChange={(event) => set("phone", event.target.value)}
            className={INPUT}
          />
        </Field>

        <Field label="Date they visited" required>
          <input
            type="date"
            value={form.visitDate}
            max={lastMeetingDate > todayISO() ? lastMeetingDate : todayISO()}
            onChange={(event) => set("visitDate", event.target.value)}
            className={INPUT}
          />
        </Field>

        <Field label="Which kind of visit">
          <div className="grid grid-cols-2 gap-2">
            {VISIT_TYPES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={form.visitType === value}
                onClick={() => set("visitType", value)}
                className={`min-h-[2.75rem] rounded-xl border-2 px-3 text-sm font-semibold transition ${
                  form.visitType === value
                    ? "border-bni bg-[#FDF1F2] text-foreground"
                    : "border-border bg-white text-muted"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>

        {/* Reference only, never the follow-up owner -- same as the report. */}
        <Field label="Who brought them">
          <input
            value={form.invitedBy ?? ""}
            onChange={(event) => set("invitedBy", event.target.value)}
            autoCapitalize="words"
            className={INPUT}
          />
        </Field>

        <p className="text-xs text-ink-muted">
          Substitutes and guests are recorded but stay out of the follow-up
          process, exactly as they would from the report.
        </p>

        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
          >
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}

const INPUT =
  "mt-1 block min-h-[2.75rem] w-full rounded-xl border border-border bg-white px-3 text-base text-foreground outline-none focus:border-bni";

const VISIT_TYPES: Array<[NewWalkIn["visitType"], string]> = [
  ["first_visit", "First visit"],
  ["repeat_visitor", "Been before"],
  ["substitute", "Substitute"],
  ["guest", "Guest"],
];

function Field({
  label,
  required = false,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
        {label}
        {required ? <span className="text-bni"> *</span> : null}
      </span>
      {children}
    </label>
  );
}

/** The browser's own today, which is the one the person is looking at. */
function todayISO(): string {
  return new Date().toLocaleDateString("en-CA");
}
