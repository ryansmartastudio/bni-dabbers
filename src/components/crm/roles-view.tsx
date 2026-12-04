"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { setFollowUpRoles } from "@/actions/follow-up";
import { FollowUpNav } from "@/components/crm/follow-up-nav";
import {
  FOLLOW_UP_ROLES,
  ROLE_LABELS,
  type FollowUpCapability,
  type FollowUpRole,
} from "@/lib/crm/follow-up-roles";

export type RoleMember = {
  id: string;
  name: string;
  seat: string | null;
  roles: FollowUpRole[];
  isAdmin: boolean;
};

/**
 * Who runs the follow-up process.
 *
 * Worth being plain about, because the shape of it surprises people: every
 * member of the chapter can SEE everything here -- every visitor, every
 * phone number, the board and the numbers -- and almost none of them can
 * change anything. That is what Harry asked for and Ryan confirmed out loud.
 *
 * So this screen says what each role can do rather than just naming it. A
 * permissions screen that lists three initials and a checkbox is a screen
 * nobody can audit.
 */
export function RolesView({
  members,
  can,
}: {
  members: RoleMember[];
  can: FollowUpCapability[];
}) {
  const mayEdit = can.includes("edit_settings");
  const [error, setError] = useState<string | null>(null);

  const withRoles = members.filter((one) => one.roles.length > 0);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-5 sm:px-6">
        <h1 className="mb-3 text-xl font-bold text-foreground">
          Visitor follow-up
        </h1>

        <FollowUpNav current="settings" can={can} />

        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-bold text-foreground">
            Who runs the follow-up
          </h2>
          <Link
            href="/crm/follow-up/settings"
            className="shrink-0 text-sm font-semibold text-bni"
          >
            Settings
          </Link>
        </div>

        <p className="mt-0.5 text-sm text-muted">
          Everybody in the chapter can see the visitors, the board and the
          numbers. These are the people who can change them.
        </p>

        <dl className="mt-4 space-y-2">
          {FOLLOW_UP_ROLES.map((role) => (
            <div key={role} className="rounded-xl bg-white px-3 py-2.5">
              <dt className="text-sm font-bold text-foreground">
                {ROLE_LABELS[role]}
              </dt>
              <dd className="text-xs text-muted">{WHAT_THEY_DO[role]}</dd>
            </div>
          ))}
          <div className="rounded-xl bg-white px-3 py-2.5">
            <dt className="text-sm font-bold text-foreground">
              Whoever a follow-up belongs to
            </dt>
            <dd className="text-xs text-muted">
              No role needed. If your name is on an action, you can rate,
              note, send and move that one visitor &mdash; otherwise the
              person doing the work has to ask the person who assigned it to
              press the buttons.
            </dd>
          </div>
        </dl>

        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-bni bg-[#FDECEE] px-4 py-3 text-sm font-semibold text-[#A51A26]"
          >
            {error}
          </p>
        ) : null}

        <h2 className="mt-6 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          {withRoles.length === 0
            ? "Nobody has been given a role yet"
            : `${withRoles.length} of ${members.length} have a role`}
        </h2>

        {!mayEdit ? (
          <p className="mt-2 rounded-xl bg-white px-4 py-3 text-sm text-muted">
            Changing these is the VO coordinator&rsquo;s and the DC&rsquo;s.
          </p>
        ) : null}

        <ul className="mt-2 space-y-2">
          {members.map((one) => (
            <Row
              key={one.id}
              member={one}
              mayEdit={mayEdit}
              onError={setError}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}

const WHAT_THEY_DO: Record<FollowUpRole, string> = {
  lt: "Rate visitors, add and complete follow-ups, send the application link, move cards, upload the weekly report, add a walk-in and merge duplicates.",
  vo: "Everything the leadership team can do, plus the chapter's application link, sign-off and meeting calendar — and this screen.",
  dc: "Everything the VO coordinator can do, plus hiding a record. Hiding takes something away from everybody else, so it stays here.",
};

function Row({
  member,
  mayEdit,
  onError,
}: {
  member: RoleMember;
  mayEdit: boolean;
  onError: (message: string | null) => void;
}) {
  const [roles, setRoles] = useState<FollowUpRole[]>(member.roles);
  const [pending, startTransition] = useTransition();

  function toggle(role: FollowUpRole) {
    const next = roles.includes(role)
      ? roles.filter((one) => one !== role)
      : [...roles, role];

    // Shown straight away and put back if the server disagrees: a checkbox
    // that waits for a round trip feels broken on a phone.
    const previous = roles;
    setRoles(next);
    onError(null);

    startTransition(async () => {
      const outcome = await setFollowUpRoles(member.id, next);
      if (!outcome.ok) {
        setRoles(previous);
        onError(outcome.error);
      }
    });
  }

  return (
    <li className="rounded-xl border border-border bg-white p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-bold text-foreground">
          {member.name}
        </span>
        {member.seat ? (
          <span className="text-xs text-ink-muted">{member.seat}</span>
        ) : null}
      </div>

      {member.isAdmin ? (
        <p className="mt-1 text-xs text-ink-muted">
          A chapter admin, so they can do all of this anyway.
        </p>
      ) : null}

      <div className="mt-2 flex flex-wrap gap-2">
        {FOLLOW_UP_ROLES.map((role) => {
          const on = roles.includes(role);
          return (
            <button
              key={role}
              type="button"
              disabled={!mayEdit || pending}
              aria-pressed={on}
              onClick={() => toggle(role)}
              className={`min-h-[2.5rem] rounded-xl border-2 px-3 text-xs font-bold uppercase tracking-[0.04em] transition disabled:opacity-50 ${
                on
                  ? "border-bni bg-[#FDF1F2] text-foreground"
                  : "border-border bg-white text-ink-muted"
              }`}
            >
              {role}
            </button>
          );
        })}
      </div>
    </li>
  );
}
