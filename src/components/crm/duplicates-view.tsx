"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { mergeDuplicates } from "@/actions/follow-up";
import type { DuplicateGroup } from "@/lib/crm/duplicates";
import type { FollowUpCapability } from "@/lib/crm/follow-up-roles";

/**
 * Two records, one person.
 *
 * The import deliberately creates these rather than guessing, because a
 * wrong merge is far worse than a duplicate. This is the other half of that
 * decision: the place where somebody says yes.
 *
 * So nothing here happens on one tap. You choose which record survives --
 * it is pre-selected as the one with the most on it, which is usually right
 * and occasionally is not -- and the button says whose name is being folded
 * into whose, because "Merge" on its own does not tell you what you are
 * about to lose.
 */
export function DuplicatesView({
  groups,
  can,
}: {
  groups: DuplicateGroup[];
  can: FollowUpCapability[];
}) {
  const mayMerge = can.includes("merge");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-5 sm:px-6">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-xl font-bold text-foreground">
            Possible duplicates
          </h1>
          <Link
            href="/crm/follow-up"
            className="shrink-0 text-sm font-semibold text-bni"
          >
            The list
          </Link>
        </div>

        <p className="mt-0.5 text-sm text-muted">
          {groups.length === 0
            ? "Nothing looks doubled up."
            : `${groups.length} ${groups.length === 1 ? "set" : "sets"} of records that might be the same person. Nothing is merged until you say so.`}
        </p>

        {!mayMerge && groups.length > 0 ? (
          <p className="mt-3 rounded-xl bg-white px-4 py-3 text-sm text-muted">
            Merging is the leadership team&rsquo;s and the VO
            coordinator&rsquo;s. You can see what is doubled up.
          </p>
        ) : null}

        <div className="mt-4 space-y-4">
          {groups.map((group) => (
            <Group
              key={group.members.map((one) => one.id).join("-")}
              group={group}
              mayMerge={mayMerge}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const REASON: Record<DuplicateGroup["reason"], string> = {
  email: "Same email address",
  phone: "Same phone number",
  name: "Same name",
};

function Group({
  group,
  mayMerge,
}: {
  group: DuplicateGroup;
  mayMerge: boolean;
}) {
  // The fullest record is the one worth keeping: merging only fills blanks,
  // so choosing the emptier one throws nothing away but does more work.
  const [keepId, setKeepId] = useState<string>(
    [...group.members].sort((a, b) => filled(b) - filled(a))[0]!.id,
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const keep = group.members.find((one) => one.id === keepId);
  const others = group.members.filter((one) => one.id !== keepId);

  if (done) {
    return (
      <section className="rounded-2xl border border-[#1F7A3E] bg-[#F1F8F3] px-4 py-3">
        <p className="text-sm font-semibold text-[#1F7A3E]">
          Merged into {keep?.name}. Their visits, notes and follow-ups came
          with them.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-white p-3">
      <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
        {REASON[group.reason]}
      </p>

      <div className="mt-2 space-y-2">
        {group.members.map((one) => {
          const chosen = one.id === keepId;
          return (
            <label
              key={one.id}
              className={`flex cursor-pointer gap-3 rounded-xl border-2 p-2.5 transition ${
                chosen ? "border-bni bg-[#FDF1F2]" : "border-border bg-white"
              }`}
            >
              <input
                type="radio"
                name={`keep-${group.members[0]!.id}`}
                checked={chosen}
                onChange={() => setKeepId(one.id)}
                className="mt-1 h-4 w-4 shrink-0 accent-[#CF2030]"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-foreground">
                  {one.name}
                </span>
                {one.company ? (
                  <span className="block truncate text-xs text-muted">
                    {one.company}
                  </span>
                ) : null}
                <span className="mt-0.5 block truncate text-xs text-ink-muted">
                  {[one.email, one.phone].filter(Boolean).join(" · ") ||
                    "No email or phone"}
                </span>
                <span className="block text-xs text-ink-muted">
                  {one.lastVisitDate
                    ? `Last visit ${one.lastVisitDate}`
                    : "No visit recorded"}
                  {chosen ? " · kept" : ""}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-xl border border-bni bg-[#FDECEE] px-3 py-2 text-sm font-semibold text-[#A51A26]"
        >
          {error}
        </p>
      ) : null}

      {mayMerge ? (
        <div className="mt-3 flex gap-2">
          <Link
            href={`/crm/follow-up?visitor=${keepId}`}
            className="flex min-h-[2.75rem] flex-1 items-center justify-center rounded-xl border border-border px-3 text-sm font-semibold text-foreground"
          >
            Open the record
          </Link>
          <button
            type="button"
            disabled={pending || others.length === 0}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const outcome = await mergeDuplicates(
                  keepId,
                  others.map((one) => one.id),
                );
                if (outcome.ok) setDone(true);
                else setError(outcome.error);
              });
            }}
            className="min-h-[2.75rem] flex-1 rounded-xl bg-bni px-3 text-sm font-bold text-white disabled:opacity-40"
          >
            {pending
              ? "Merging…"
              : others.length === 1
                ? `Fold ${firstName(others[0]!.name)} in`
                : `Fold ${others.length} in`}
          </button>
        </div>
      ) : null}

      <p className="mt-2 text-xs text-ink-muted">
        Only blanks are filled &mdash; nothing already on the kept record is
        overwritten. The other record is hidden rather than deleted.
      </p>
    </section>
  );
}

/** How much a record actually has on it, for picking the one to keep. */
function filled(one: DuplicateGroup["members"][number]): number {
  return [one.email, one.phone, one.company, one.lastVisitDate].filter(Boolean)
    .length;
}

function firstName(name: string): string {
  return name.split(" ")[0] ?? name;
}
