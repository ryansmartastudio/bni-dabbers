"use client";

// A hook reads the chapter's name from context, which makes this a client
// component. It renders inside the workshop layout's provider on every
// workshop page, so a server render of it throws -- which is exactly what
// shipped, and took both chapters' workshops down with it. The compiler
// cannot see this; the rule it broke is a runtime one.
import Link from "next/link";
import { useChapterName } from "@/components/workshop/teams-context";

/**
 * Workshop footer. Deliberately quiet — a single line of chapter context and a
 * light-touch build credit, so it never competes with the session itself.
 *
 * The credit used to end "sorry, the web design seat is taken", which was a
 * good joke in exactly one room. Everywhere else it reads as a statement
 * about that chapter's seats -- and it is wrong, because whether a chapter
 * has a web designer is nothing to do with who built this. What survives is
 * the credential rather than the gag: Dabbers' web designer built it, which
 * is true on every chapter's screen and is the useful half anyway.
 */
export function WorkshopFooter() {
  const chapterName = useChapterName();
  return (
    <footer className="mt-auto border-t border-border bg-surface-muted/50">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>{chapterName || "Growth workshop"}</p>
        <p>
          Made by{" "}
          <Link
            href="https://www.smartastudio.com"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-foreground underline decoration-bni/40 underline-offset-4 transition hover:decoration-bni"
          >
            Smartastudio
          </Link>{" "}
          — Dabbers&rsquo; web designer.
        </p>
      </div>
    </footer>
  );
}
