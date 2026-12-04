"use client";

import Link from "next/link";
import type { FollowUpCapability } from "@/lib/crm/follow-up-roles";

/**
 * One bar across all four follow-up screens.
 *
 * Before this, each screen had a lone "The list" link back and the list had
 * three text links out, so the section read as four pages that happened to
 * be near each other rather than one thing with four views. Which it is.
 *
 * Duplicates only appears when there are some. A tab that is empty every
 * week trains people to stop looking at it, and then it is useless on the
 * week it is not empty.
 */
export type FollowUpTab = "list" | "board" | "duplicates" | "settings";

export function FollowUpNav({
  current,
  can,
  duplicates = 0,
}: {
  current: FollowUpTab;
  can: FollowUpCapability[];
  duplicates?: number;
}) {
  const tabs: Array<{ key: FollowUpTab; href: string; label: string; count?: number }> = [
    { key: "list", href: "/crm/follow-up", label: "Visitors" },
    { key: "board", href: "/crm/follow-up/board", label: "Board" },
  ];

  if (duplicates > 0 || current === "duplicates") {
    tabs.push({
      key: "duplicates",
      href: "/crm/follow-up/duplicates",
      label: "Duplicates",
      count: duplicates,
    });
  }

  if (can.includes("edit_settings")) {
    tabs.push({
      key: "settings",
      href: "/crm/follow-up/settings",
      label: "Settings",
    });
  }

  return (
    <nav
      aria-label="Visitor follow-up"
      className="-mx-4 mb-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
    >
      <ul className="flex gap-1.5">
        {tabs.map((tab) => {
          const here = tab.key === current;
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                aria-current={here ? "page" : undefined}
                className={`flex min-h-[2.5rem] items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-bold transition ${
                  here
                    ? "bg-foreground text-white"
                    : "bg-white text-muted hover:text-foreground"
                }`}
              >
                {tab.label}
                {tab.count ? (
                  <span
                    className={`rounded-full px-1.5 text-[11px] ${
                      here ? "bg-white/20" : "bg-[#FDECEE] text-[#A51A26]"
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
