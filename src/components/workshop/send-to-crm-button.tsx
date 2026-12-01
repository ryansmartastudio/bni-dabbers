"use client";

import { useState } from "react";
import { promoteSessionToCrm } from "@/actions/workshop-admin";

/**
 * Sends one past run's contacts to the CRM, from the session list.
 *
 * The live panel has its own copy of this for the night itself; this one is
 * for the run somebody forgot to send, which is the case that needed it most
 * -- until now those names stayed in the workshop tables permanently, because
 * the only way to move them was a command run against the database by hand.
 *
 * Reports counts rather than "done". Pressing it twice is the normal case,
 * and "1 added, 23 already there" is the useful answer where silence is not.
 */
export function SendToCrmButton({
  secret,
  sessionId,
  contacts,
}: {
  secret: string;
  sessionId: string;
  contacts: number;
}) {
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "busy" }
    | { kind: "done"; text: string }
    | { kind: "error"; text: string }
  >({ kind: "idle" });

  if (contacts === 0) return null;

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={state.kind === "busy"}
        onClick={async () => {
          setState({ kind: "busy" });
          const result = await promoteSessionToCrm(secret, sessionId);
          if (!result.ok) {
            setState({
              kind: "error",
              text: result.error ?? "That did not work.",
            });
            return;
          }
          const added = result.added ?? 0;
          const skipped = result.skipped ?? 0;
          setState({
            kind: "done",
            text:
              added === 0 && skipped > 0
                ? `All ${skipped} already in the CRM`
                : `${added} sent${skipped > 0 ? `, ${skipped} already there` : ""}`,
          });
        }}
        className="rounded-lg border border-bni bg-white px-4 py-2.5 text-sm font-bold text-bni transition hover:bg-surface-muted disabled:opacity-60"
      >
        {state.kind === "busy" ? "Sending" : "Send to CRM"}
      </button>
      {state.kind === "done" ? (
        <span className="text-xs font-semibold text-foreground">{state.text}</span>
      ) : state.kind === "error" ? (
        <span role="alert" className="text-xs font-semibold text-bni">
          {state.text}
        </span>
      ) : null}
    </span>
  );
}
