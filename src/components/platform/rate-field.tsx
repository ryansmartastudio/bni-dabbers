"use client";

import { rateProblem } from "@/lib/platform/rates";

/**
 * One of the two rates, typed as a percentage, with the slide's own sentence
 * underneath.
 *
 * Shared by the create and edit forms because the mistake it prevents was
 * made in a field that existed in both, with different wording in each. A
 * number like 1.6 looks entirely reasonable in a box; it only reads as wrong
 * once it is the sentence the room will see, which is why the preview is not
 * decoration.
 */
export function RateField({
  label,
  what,
  value,
  onChange,
  preview,
  placeholder,
}: {
  label: string;
  /** How the rate is named back to whoever typed it, in an error. */
  what: string;
  value: string;
  onChange: (value: string) => void;
  preview: (value: string) => string;
  placeholder: string;
}) {
  const problem = rateProblem(value, what);
  const sentence = problem ? "" : preview(value);

  return (
    <label className="block">
      <span className="text-xs font-bold text-foreground">{label}</span>
      <span className="ml-2 text-[11px] text-muted">
        A share of the list, as a percentage.
      </span>
      <div className="relative mt-1">
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          inputMode="decimal"
          aria-invalid={problem ? true : undefined}
          className={`w-full rounded-xl border bg-white py-2 pl-3 pr-8 text-sm text-foreground outline-none transition focus:ring-2 ${
            problem
              ? "border-bni focus:border-bni focus:ring-bni/20"
              : "border-border focus:border-bni focus:ring-bni/20"
          }`}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted"
        >
          %
        </span>
      </div>
      {problem ? (
        <p role="alert" className="mt-1 text-[11px] font-semibold text-bni">
          {problem}
        </p>
      ) : sentence ? (
        <p className="mt-1 text-[11px] text-muted">{sentence}</p>
      ) : null}
    </label>
  );
}
