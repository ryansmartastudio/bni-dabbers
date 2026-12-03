"use client";

import { useEffect, useRef } from "react";

/**
 * The one overlay everything in follow-up opens into.
 *
 * A drawer down the right on a desktop, a bottom sheet on a phone, and the
 * same component either way -- two implementations would drift, and the half
 * that drifted would be the phone, which is where this is actually used.
 *
 * The list underneath never unmounts. That is the point of a sheet rather
 * than a page: somebody working down "to rate" opens a visitor, rates them,
 * closes it and is still exactly where they were, at the same scroll
 * position, with the same tab selected. A page navigation loses all three
 * and on a phone it loses them visibly.
 *
 * Open state belongs in the URL, not in here. Back then closes the sheet,
 * which is what the back gesture means on a phone, and a link to a visitor
 * is a link somebody can send.
 */
export function Sheet({
  title,
  subtitle,
  onClose,
  footer,
  children,
  /** Full height on a phone, for the record rather than a short dialog. */
  tall = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
  tall?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Escape closes it, as it does every other dialog anybody has used.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);

    // The page behind must not scroll while a sheet is over it: on iOS that
    // is what makes an overlay feel like a broken page rather than a layer.
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    // Focus moves in, so the keyboard and a screen reader follow.
    panel.current?.focus();

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Clicking away closes it. A button rather than a div so it is
          reachable without a mouse. */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-foreground/30 backdrop-blur-[1px]"
      />

      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`relative ml-auto flex w-full flex-col bg-surface shadow-[0_-12px_40px_-16px_rgba(0,0,0,0.4)] outline-none
          max-sm:mt-auto max-sm:rounded-t-3xl ${tall ? "max-sm:h-[94dvh]" : "max-sm:max-h-[88dvh]"}
          sm:h-full sm:max-w-[30rem] sm:rounded-none sm:shadow-[-12px_0_40px_-16px_rgba(0,0,0,0.35)]`}
      >
        {/* The grab handle is decoration, but it is the decoration that tells
            somebody this can be pulled down rather than only closed. */}
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border sm:hidden" />

        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-foreground">{title}</h2>
            {subtitle ? (
              <p className="mt-0.5 truncate text-xs text-muted">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-xl text-2xl leading-none text-muted transition hover:bg-surface-muted hover:text-foreground"
          >
            &times;
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {children}
        </div>

        {/* Pinned, and padded past the home indicator. A save button that
            scrolls away on a phone is a save button people do not find. */}
        {footer ? (
          <div className="shrink-0 border-t border-border bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The standard pair of buttons, so every sheet closes the same way. */
export function SheetActions({
  onCancel,
  children,
}: {
  onCancel: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={onCancel}
        className="min-h-[2.75rem] flex-1 rounded-xl border border-border bg-white px-4 text-sm font-semibold text-foreground"
      >
        Cancel
      </button>
      {children}
    </div>
  );
}
