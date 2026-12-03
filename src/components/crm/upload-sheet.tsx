"use client";

import { useRef, useState, useTransition } from "react";
import { uploadVisitorReport, type UploadSummary } from "@/actions/follow-up";
import { Sheet, SheetActions } from "@/components/crm/sheet";

/**
 * This week's Chapter Visitor Report, going in.
 *
 * The file is read in the browser and sent as text. BNI Connect hands out
 * something called .xls that is actually XML, so the one thing this must not
 * do is trust the extension -- and reading it here means anything unreadable
 * fails in front of the person who picked it, rather than as a server error
 * thirty seconds later.
 *
 * The result is the whole point of the screen. "22 rows" would be a lie by
 * omission: most of a visitor report is substitutes, so the counts say what
 * went where, and the set-aside number is spelled out rather than left for
 * somebody to discover as a missing fourteen.
 */
export function UploadSheet({ onClose }: { onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadSummary | null>(null);
  const [pending, startTransition] = useTransition();

  async function pick(file: File | undefined) {
    setError(null);
    setResult(null);
    if (!file) return;
    setFileName(file.name);
    try {
      setText(await file.text());
    } catch {
      setText(null);
      setError("That file could not be read. Try downloading it again.");
    }
  }

  function send() {
    if (!text) return;
    setError(null);
    startTransition(async () => {
      const outcome = await uploadVisitorReport(text);
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      setResult(outcome.data);
      setText(null);
    });
  }

  return (
    <Sheet
      title="Upload the visitor report"
      subtitle={result ? undefined : "From BNI Connect → Chapter Visitor Report"}
      onClose={onClose}
      footer={
        result ? (
          <button
            type="button"
            onClick={onClose}
            className="min-h-[2.75rem] w-full rounded-xl bg-bni px-4 text-sm font-bold text-white"
          >
            Done
          </button>
        ) : (
          <SheetActions onCancel={onClose}>
            <button
              type="button"
              disabled={!text || pending}
              onClick={send}
              className="min-h-[2.75rem] flex-1 rounded-xl bg-bni px-4 text-sm font-bold text-white transition disabled:opacity-40"
            >
              {pending ? "Reading…" : "Upload"}
            </button>
          </SheetActions>
        )
      }
    >
      {result ? (
        <Result result={result} />
      ) : (
        <>
          <ol className="space-y-2 text-sm text-muted">
            <li>
              <b className="text-foreground">1.</b> In BNI Connect, open
              Reports &rarr; Chapter &rarr; Chapter Visitor Report.
            </li>
            <li>
              <b className="text-foreground">2.</b> Set the dates you want and
              download it.
            </li>
            <li>
              <b className="text-foreground">3.</b> Pick that file below. It
              will be called something like{" "}
              <span className="break-all font-mono text-xs">
                chapter-visitor-report.xls
              </span>
              .
            </li>
          </ol>

          <label className="mt-4 block cursor-pointer rounded-2xl border-2 border-dashed border-border bg-white p-5 text-center">
            <input
              ref={input}
              type="file"
              accept=".xls,.xlsx,.csv,.xml,text/csv,text/xml,application/xml"
              className="hidden"
              onChange={(event) => {
                void pick(event.target.files?.[0]);
                // Lets the same file be chosen again after a correction.
                event.target.value = "";
              }}
            />
            <span className="block text-sm font-bold text-foreground">
              {fileName ?? "Choose the report"}
            </span>
            <span className="mt-1 block text-xs text-muted">
              {fileName
                ? "Tap to choose a different one"
                : ".xls from BNI Connect, or a CSV"}
            </span>
          </label>

          <p className="mt-3 text-xs text-ink-muted">
            Uploading the same report twice is safe — anybody already
            recorded is left exactly as they are.
          </p>

          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
            >
              {error}
            </p>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

/**
 * What the file did.
 *
 * Counted out rather than summarised, because the honest number surprises
 * people: of Saltline's first twenty-two rows, fourteen were substitutes or
 * guests. "8 to rate" on its own reads as a bug.
 */
function Result({ result }: { result: UploadSummary }) {
  const rows: Array<[string, number, string]> = [
    ["New visitors", result.added, "people this chapter had no record of"],
    ["Repeat visits added", result.visitsAdded, "already known, new visit recorded"],
    ["Already recorded", result.unchanged, "nothing to do"],
    ["Into the follow-up process", result.intoProcess, "first visits and repeats"],
    ["Set aside", result.setAside, "substitutes and guests"],
  ];

  return (
    <div>
      <p className="rounded-2xl border border-[#1F7A3E] bg-[#F1F8F3] px-4 py-3 text-sm font-semibold text-[#1F7A3E]">
        {result.summary}
      </p>

      <dl className="mt-4 space-y-1">
        {rows.map(([label, value, hint]) => (
          <div
            key={label}
            className="flex items-baseline justify-between gap-3 rounded-xl bg-white px-3 py-2.5"
          >
            <dt className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">
                {label}
              </span>
              <span className="block text-xs text-muted">{hint}</span>
            </dt>
            <dd className="shrink-0 text-xl font-bold text-foreground">{value}</dd>
          </div>
        ))}
      </dl>

      {result.needsReview > 0 ? (
        <p className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]">
          {result.needsReview} {result.needsReview === 1 ? "person shares" : "people share"}{" "}
          a name with somebody already on the list. Nothing was merged — have
          a look under Duplicates.
        </p>
      ) : null}
    </div>
  );
}
