import type { ChapterSettings } from "@/db/schema";
import { EMAIL_BRAND } from "@/lib/email/brand";
import { renderEmailButton, renderEmailLayout } from "@/lib/email/layout";

/**
 * "Somebody has given you a follow-up."
 *
 * The one email in this system that is sent the moment something happens
 * rather than at 08:00 the next morning, and it is sent for one reason: the
 * person who has to do the job is not always the person who wrote it down.
 * Being handed work by somebody else, silently, is the case the daily rhythm
 * cannot cover -- you cannot be reminded of something you were never told.
 *
 * It deliberately does NOT carry a "Done" button. That belongs on the day,
 * in the morning email, where the one-tap token already lives. A Done link
 * on a job nobody has started yet invites a tick that means nothing.
 */

type Settings = Pick<
  ChapterSettings,
  "chapterName" | "chapterLogoUrl" | "websiteUrl" | "meetingDay" | "venueName"
>;

type Input = {
  settings: Settings;
  ownerFirstName: string;
  /** The person who assigned it, as the owner knows them. */
  assignedBy: string;
  visitorName: string;
  visitorCompany: string | null;
  action: string;
  dueOn: string;
  dueTime: string | null;
  /** Today where the chapter is, so "due today" is true for the reader. */
  today: string;
  visitorUrl: string;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** "Thu 4 Dec", never a bare ISO date in front of a human. */
function niceDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })
    .replace(",", "");
}

function shiftDay(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * "today", "tomorrow" or a date.
 *
 * Worth the three cases: "due Thu 4 Dec" on Thursday morning is a sentence
 * the reader has to work out, and the whole point of this email is that the
 * urgent ones read as urgent.
 */
export function dueInWords(dueOn: string, today: string): string {
  if (dueOn === today) return "today";
  if (dueOn === shiftDay(today, 1)) return "tomorrow";
  if (dueOn < today) return `${niceDate(dueOn)} — already past`;
  return niceDate(dueOn);
}

export function buildActionAssignedEmail({
  settings,
  ownerFirstName,
  assignedBy,
  visitorName,
  visitorCompany,
  action,
  dueOn,
  dueTime,
  today,
  visitorUrl,
}: Input) {
  const words = dueInWords(dueOn, today);
  const at = dueTime ? ` at ${dueTime}` : "";
  const soon = dueOn <= today;

  // The subject carries the three things that decide whether it gets opened
  // now or later: who asked, who it is about, and whether it is today.
  const subject = `${settings.chapterName}: ${assignedBy} has asked you to follow up with ${visitorName}${
    words === "today" || words === "tomorrow" ? ` ${words}` : ""
  }`;

  const who = visitorCompany
    ? `${escapeHtml(visitorName)} <span style="color:${EMAIL_BRAND.textSecondary};">at ${escapeHtml(visitorCompany)}</span>`
    : escapeHtml(visitorName);

  const bodyHtml = `
    <h1 style="margin:0 0 16px;font-size:24px;line-height:1.2;font-weight:700;color:${EMAIL_BRAND.textPrimary};">A follow-up for you</h1>
    <p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${EMAIL_BRAND.textSecondary};">
      Hi ${escapeHtml(ownerFirstName)}, ${escapeHtml(assignedBy)} has put your name to this one.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;">
      <tr><td style="padding:16px;border-radius:10px;border:1px solid ${EMAIL_BRAND.border};background:${EMAIL_BRAND.surfaceMuted};">
        <p style="margin:0 0 6px;font-size:17px;font-weight:700;color:${EMAIL_BRAND.textPrimary};">${escapeHtml(action)}</p>
        <p style="margin:0 0 6px;font-size:15px;color:${EMAIL_BRAND.textSecondary};">${who}</p>
        <p style="margin:0;font-size:15px;${soon ? `font-weight:700;color:${EMAIL_BRAND.bniRed};` : `color:${EMAIL_BRAND.textSecondary};`}">
          Due ${escapeHtml(words)}${escapeHtml(at)}
        </p>
      </td></tr>
    </table>
    ${renderEmailButton(visitorUrl, "Open their record")}
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${EMAIL_BRAND.textSecondary};">
      Nothing to do from this email. You will get it again in your morning
      round-up as it comes due, with a one-tap <strong style="color:${EMAIL_BRAND.textPrimary};">Done</strong> &mdash;
      or tick it off on the record whenever it is finished.
    </p>
    <p style="margin:0;font-size:15px;line-height:1.6;color:${EMAIL_BRAND.textSecondary};">
      If this should be somebody else, say so to ${escapeHtml(assignedBy)} rather than letting it sit.
    </p>`;

  const text = [
    `Hi ${ownerFirstName},`,
    "",
    `${assignedBy} has put your name to a follow-up.`,
    "",
    action,
    `  ${visitorName}${visitorCompany ? ` at ${visitorCompany}` : ""}`,
    `  Due ${words}${at}`,
    "",
    `Open their record: ${visitorUrl}`,
    "",
    "Nothing to do from this email. It comes round again in your morning round-up as it falls due, with a one-tap Done.",
  ].join("\n");

  return {
    subject,
    text,
    html: renderEmailLayout({
      settings,
      title: subject,
      preheader: `${action} — due ${words}${at}`,
      bodyHtml,
    }),
  };
}
