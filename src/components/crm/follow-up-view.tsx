"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import type { FollowUpCapability } from "@/lib/crm/follow-up-roles";
import {
  FILTER_LABELS,
  FOLLOW_UP_FILTERS,
  type FilterCounts,
  type FollowUpFilter,
  type FollowUpRow,
} from "@/lib/crm/follow-up-list";
import type { FollowUpVisitor } from "@/lib/crm/follow-up-list";
import type { HeadlineStats, WorkQueues } from "@/lib/crm/follow-up-stats";
import { conversionLine } from "@/lib/crm/follow-up-stats";
import { AddVisitorSheet } from "@/components/crm/add-visitor-sheet";
import { FollowUpNav } from "@/components/crm/follow-up-nav";
import { UploadSheet } from "@/components/crm/upload-sheet";
import { VisitorSheet, type SheetMember } from "@/components/crm/visitor-sheet";

/**
 * Visitor follow-up, as somebody sees it at twenty past eight.
 *
 * Built for a phone held in one hand on the way out of the meeting, because
 * that is when it gets used: the room has just emptied, somebody has eight
 * names in their head, and the window for ringing a 1 is twenty-four hours.
 *
 * So the order on a small screen is the opposite of a dashboard's. The two
 * things somebody came to do are at the top as buttons they can hit without
 * looking; the stats, which are interesting rather than urgent, scroll
 * sideways out of the way; and the tabs stick to the top so the pile being
 * worked through never leaves the screen.
 */

export type FollowUpViewProps = {
  rows: FollowUpRow[];
  counts: FilterCounts;
  stats: HeadlineStats;
  queues: WorkQueues;
  filter: FollowUpFilter;
  chapterName: string;
  can: FollowUpCapability[];
  /**
   * Which sheet is open, taken from the URL rather than from state.
   *
   * So Back closes it -- which is what the back gesture means on a phone --
   * and a visitor is a link somebody can send. The list underneath never
   * unmounts either way, so closing returns to the same scroll position and
   * the same tab.
   */
  sheet: "upload" | "add" | null;
  visitor: FollowUpVisitor | null;
  /** The day the chapter last met, which a hand-added visit starts at. */
  lastMeetingDate: string;
  /** Who a follow-up can be given to: anybody in the chapter, per the brief. */
  members: SheetMember[];
  meId: string;
};

export function FollowUpView({
  rows,
  counts,
  stats,
  filter,
  chapterName,
  can,
  sheet,
  visitor,
  lastMeetingDate,
  members,
  meId,
}: FollowUpViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const may = (capability: FollowUpCapability) => can.includes(capability);

  function show(next: FollowUpFilter) {
    const query = new URLSearchParams(params.toString());
    query.set("show", next);
    // The tab is not a sheet; changing it should not leave one open behind.
    query.delete("open");
    query.delete("visitor");
    startTransition(() =>
      router.push(`${pathname}?${query}`, { scroll: false }),
    );
  }

  /** A link that keeps the tab somebody is on and opens a sheet over it. */
  function sheetHref(key: "open" | "visitor", value: string): string {
    const query = new URLSearchParams(params.toString());
    query.set(key, value);
    return `${pathname}?${query}`;
  }

  /** Closing drops the sheet out of the URL and leaves everything else. */
  function closeSheet() {
    const query = new URLSearchParams(params.toString());
    query.delete("open");
    query.delete("visitor");
    const next = query.toString();
    startTransition(() =>
      router.push(next ? `${pathname}?${next}` : pathname, { scroll: false }),
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-5 sm:px-6">
        <h1 className="mb-3 text-xl font-bold text-foreground">
          Visitor follow-up
        </h1>

        <FollowUpNav current="list" can={can} duplicates={counts.duplicates} />

        {/* Hidden on phones: somebody who opens this at 08:20 knows what it
            is, and the two buttons below are what they came for. */}
        <p className="mb-4 hidden text-sm text-muted sm:block">
          Everyone who has visited {chapterName}, what was said, and who is
          chasing them.
        </p>

        {/* Nothing at all is its own screen, not a stack of zeroes and nine
            empty tabs. Dabbers lands here on day one, and "0 to rate" with
            nine filters reads like something is broken rather than like
            nothing has happened yet. */}
        {counts.all === 0 ? (
          <div className="rounded-2xl border border-border bg-white p-6 text-center">
            <p className="text-base font-bold text-foreground">
              No visitors yet
            </p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
              {may("upload")
                ? "Upload this week's Chapter Visitor Report from BNI Connect and everybody on it appears here, ready to rate."
                : "Once the weekly visitor report goes in, everybody who has visited appears here."}
            </p>
            {may("upload") || may("add_visitor") ? (
              <div className="mx-auto mt-4 flex max-w-sm flex-col gap-2 sm:flex-row">
                {may("upload") ? (
                  <Link
                    href={sheetHref("open", "upload")}
                    scroll={false}
                    className="flex min-h-[3rem] flex-1 items-center justify-center rounded-xl bg-bni px-4 text-sm font-bold text-white"
                  >
                    Upload report
                  </Link>
                ) : null}
                {may("add_visitor") ? (
                  <Link
                    href={sheetHref("open", "add")}
                    scroll={false}
                    className="flex min-h-[3rem] flex-1 items-center justify-center rounded-xl border border-border px-4 text-sm font-bold text-foreground"
                  >
                    Add one by hand
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {counts.all > 0 && (may("upload") || may("add_visitor")) ? (
          <div
            className={`mb-5 grid gap-2 ${
              may("upload") && may("add_visitor")
                ? "grid-cols-2"
                : "grid-cols-1"
            }`}
          >
            {may("upload") ? (
              <Link
                href={sheetHref("open", "upload")}
                scroll={false}
                className="flex min-h-[3.25rem] items-center justify-center rounded-2xl bg-bni px-4 text-center text-sm font-bold text-white"
              >
                Upload report
              </Link>
            ) : null}
            {may("add_visitor") ? (
              <Link
                href={sheetHref("open", "add")}
                scroll={false}
                className="flex min-h-[3.25rem] items-center justify-center rounded-2xl border border-border bg-white px-4 text-center text-sm font-bold text-foreground"
              >
                Add a visitor
              </Link>
            ) : null}
          </div>
        ) : null}

        {counts.all > 0 ? (
          <>
            <Stats stats={stats} />

            {/* Sticky, because the tabs ARE the navigation: scrolling a list of
            eighty and losing the way back to "to rate" is the whole failure
            this screen can have. */}
            <div className="sticky top-0 z-20 -mx-4 mb-3 bg-background/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {FOLLOW_UP_FILTERS.map((key) => {
                  const active = key === filter;
                  const count = counts[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={pending}
                      onClick={() => show(key)}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-[2.5rem] shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition ${
                        active
                          ? "bg-bni text-white"
                          : "border border-border bg-white text-foreground"
                      }`}
                    >
                      {FILTER_LABELS[key]}
                      <span
                        className={`rounded-full px-1.5 text-xs font-bold ${
                          active
                            ? "bg-white/20"
                            : key === "overdue" && count > 0
                              ? "bg-[#FDECEE] text-[#A51A26]"
                              : "bg-surface-muted text-ink-muted"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {rows.length === 0 ? (
              <Empty filter={filter} />
            ) : (
              <ul className="space-y-2">
                {rows.map((row) => (
                  <li key={row.id}>
                    <VisitorRow row={row} href={sheetHref("visitor", row.id)} />
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </div>

      {sheet === "upload" ? <UploadSheet onClose={closeSheet} /> : null}
      {sheet === "add" ? (
        <AddVisitorSheet
          lastMeetingDate={lastMeetingDate}
          onClose={closeSheet}
          // Closing on success is enough: the action revalidated the page, so
          // the list behind has already got them on it.
          onAdded={closeSheet}
        />
      ) : null}
      {visitor ? (
        <VisitorSheet
          visitor={visitor}
          can={can}
          members={members}
          meId={meId}
          onClose={closeSheet}
        />
      ) : null}
    </div>
  );
}

/**
 * The three numbers, sideways on a phone.
 *
 * Interesting rather than urgent, so they get one line and scroll out of the
 * way rather than pushing the work down the page.
 */
function Stats({ stats }: { stats: HeadlineStats }) {
  const cards = [
    {
      label: "First-time visitors",
      value: String(stats.firstTimeVisitors),
      hint: "last 3 months",
    },
    {
      label: "Joined",
      value: `${stats.conversionRate}%`,
      hint: conversionLine(stats),
    },
    {
      label: "Visitors per meeting",
      value: stats.visitorsPerMeeting.toFixed(1),
      hint: `${stats.meetingsHeld} ${stats.meetingDay ?? "meeting"}s held`,
    },
  ];

  return (
    <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0">
      {cards.map((card) => (
        <div
          key={card.label}
          className="min-w-[10.5rem] shrink-0 rounded-2xl border border-border bg-white p-3 sm:min-w-0"
        >
          <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
            {card.label}
          </p>
          <p className="mt-0.5 text-2xl font-bold text-foreground">{card.value}</p>
          <p className="mt-0.5 truncate text-xs text-muted" title={card.hint}>
            {card.hint}
          </p>
        </div>
      ))}
    </div>
  );
}

const RATING_TAG: Record<number, { label: string; className: string }> = {
  1: { label: "1", className: "bg-[#1F7A3E] text-white" },
  2: { label: "2", className: "bg-[#C9A227] text-white" },
  3: { label: "3", className: "bg-surface-muted text-ink-muted" },
};

const VISIT_TYPE_LABEL: Record<string, string> = {
  first_visit: "First visit",
  repeat_visitor: "Repeat",
  substitute: "Substitute",
  guest: "Guest",
};

/**
 * One person.
 *
 * The whole row is the tap target, and it is a link rather than a button so
 * it can be opened in a new tab by whoever is working at a desk. Email and
 * phone are deliberately NOT links here -- on a phone a mis-tap would start
 * a call to a visitor, and the record itself has them as proper tappable
 * actions where that is what you meant to do.
 */
function VisitorRow({ row, href }: { row: FollowUpRow; href: string }) {
  const rating = row.rating ? RATING_TAG[row.rating] : null;

  return (
    <Link
      href={href}
      className={`flex min-h-[4.25rem] items-center gap-3 rounded-2xl border bg-white p-3 transition hover:border-foreground ${
        row.overdue ? "border-bni" : "border-border"
      }`}
    >
      <span
        className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${
          rating ? rating.className : "bg-surface-muted text-ink-muted"
        }`}
        aria-label={row.rating ? `Rated ${row.rating}` : "Not yet rated"}
      >
        {rating ? rating.label : "–"}
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-[15px] font-bold text-foreground">
            {row.name}
          </span>
          {row.possibleDuplicate ? (
            <span className="rounded-full bg-[#FDECEE] px-2 py-0.5 text-[11px] font-bold text-[#A51A26]">
              Possible duplicate
            </span>
          ) : null}
          {row.removed ? (
            <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
              Out of VO
            </span>
          ) : null}
        </span>

        <span className="mt-0.5 block truncate text-xs text-muted">
          {[row.profession, row.company].filter(Boolean).join(" · ") ||
            "No trade recorded"}
        </span>

        <span className="mt-0.5 block truncate text-xs text-ink-muted">
          {row.lastVisitDate ? niceDate(row.lastVisitDate) : "No visit recorded"}
          {row.lastVisitType ? ` · ${VISIT_TYPE_LABEL[row.lastVisitType] ?? ""}` : ""}
          {/* Shown for reference. It is explicitly not the follow-up owner. */}
          {row.invitedBy ? ` · invited by ${row.invitedBy}` : ""}
        </span>
      </span>

      <span className="flex shrink-0 flex-col items-end gap-1">
        {row.overdue ? (
          <span className="rounded-full bg-[#FDECEE] px-2 py-0.5 text-[11px] font-bold text-[#A51A26]">
            Overdue
          </span>
        ) : row.openActions > 0 ? (
          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
            {row.openActions} to do
          </span>
        ) : null}
        {row.ownerName ? (
          <span className="max-w-[7rem] truncate text-[11px] text-ink-muted">
            {row.ownerName}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/** Each pile says what it means when it is empty, not just "nothing here". */
function Empty({ filter }: { filter: FollowUpFilter }) {
  const copy: Record<FollowUpFilter, string> = {
    to_rate: "Nobody is waiting to be rated. Upload this week's report when you have it.",
    ones: "Nobody is ready to apply just yet.",
    twos: "Nobody is sitting on a question.",
    threes: "Nobody on the keep-in-touch list.",
    overdue: "Nothing is late. ",
    sent: "No application links have gone out yet.",
    subs: "No substitutes or guests recorded.",
    duplicates: "No two records look like the same person.",
    all: "No visitors recorded yet. Upload a Chapter Visitor Report to start.",
  };

  return (
    <p className="rounded-2xl border border-dashed border-border bg-white p-6 text-center text-sm text-muted">
      {copy[filter]}
    </p>
  );
}

function niceDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date
    .toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })
    .replace(",", "");
}
