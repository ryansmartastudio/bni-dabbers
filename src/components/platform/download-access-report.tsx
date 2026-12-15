"use client";

/**
 * The spreadsheet, fetched in a throwaway tab.
 *
 * A plain `<a>` is what this wants to be, and it is not one for a dull
 * reason: the route lives under /api, so Next's lint rule reads the href as
 * a page and refuses it. Opening it is the same thing the roster and booklet
 * exports already do, so this follows them rather than inventing a third
 * answer. The response is an attachment, so no tab ever renders.
 */
export function DownloadAccessReport() {
  return (
    <button
      type="button"
      onClick={() => window.open("/api/export/member-access", "_blank")}
      className="shrink-0 rounded-xl bg-bni px-3 py-2 text-sm font-bold text-white"
    >
      Download as Excel
    </button>
  );
}
