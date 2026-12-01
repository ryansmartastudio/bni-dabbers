"use client";

import { readSeatList, sortSeats } from "@/lib/platform/flat-seats";
import { MAX_SEATS_PER_TEAM, TEAMS } from "@/lib/workshop/config";

const CAPACITY = TEAMS.length * MAX_SEATS_PER_TEAM;

/**
 * The open seats as one list, for a chapter that does not group them.
 *
 * A box to paste into rather than four columns to fill in. A chapter's seat
 * list arrives as a column out of a spreadsheet or a line in an email, and
 * typing it back into four buckets -- in a vocabulary belonging to the
 * chapter next door -- was work we were asking somebody to do for no reason
 * they could see.
 *
 * The A–Z preview sits beside the box rather than reformatting what was
 * pasted, because reordering somebody's text under their cursor is hostile
 * and they cannot then tell what they pasted from what we did. The preview
 * is what the room will see; the box stays theirs.
 */
export function FlatSeatEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const seats = readSeatList(value);
  const shown = sortSeats(seats);
  const over = seats.length > CAPACITY;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="cursor-pointer rounded-xl border border-border bg-white px-3 py-2 text-sm font-semibold text-foreground">
          Choose a file
          <input
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className="hidden"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              onChange(await file.text());
              // Lets the same file be picked again after a correction.
              event.target.value = "";
            }}
          />
        </label>
        <span className="text-xs text-muted">
          Or paste a column from a spreadsheet. One seat per line.
        </span>
      </div>

      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={10}
        placeholder={"Accountant\nBuilder\nCommercial Cleaner\nPlumber"}
        className="w-full rounded-xl border border-border bg-white px-3 py-2 font-mono text-xs text-foreground outline-none transition focus:border-bni focus:ring-2 focus:ring-bni/20"
      />

      {over ? (
        <p
          role="alert"
          className="rounded-xl border border-bni bg-surface-muted p-3 text-xs font-semibold text-bni"
        >
          That is {seats.length} seats. {CAPACITY} is the most a chapter can
          hold.
        </p>
      ) : (
        <p className="text-xs text-muted">
          {seats.length === 0
            ? "No seats yet."
            : `${seats.length} open ${seats.length === 1 ? "seat" : "seats"}. Repeats and blank lines are dropped.`}
        </p>
      )}

      {shown.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface-muted p-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted">
            On the board, A–Z
          </p>
          <ol className="mt-2 grid gap-x-4 gap-y-0.5 text-xs text-foreground sm:grid-cols-2">
            {shown.map((seat) => (
              <li key={seat} className="truncate">
                {seat}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}
