import type { ChapterSettings } from "@/db/schema";
import { EMAIL_BRAND } from "@/lib/email/brand";
import { renderEmailLayout } from "@/lib/email/layout";

/**
 * One email a morning, covering everything a member owes the chapter.
 *
 * Two things used to be separate: "have you invited the visitor you
 * claimed?" and, now, "this follow-up is due tomorrow". Somebody who is both
 * a claimer and an action owner would have had two emails on the same
 * morning from the same system about the same four people, which is how a
 * reminder becomes something people filter.
 *
 * Every row carries its own one-tap link, because the whole value of this is
 * that it can be answered from a phone on the way in without signing in to
 * anything.
 */

type Settings = Pick<
  ChapterSettings,
  "chapterName" | "chapterLogoUrl" | "websiteUrl" | "meetingDay" | "venueName"
>;

export type DigestVisitor = {
  name: string;
  company: string | null;
  /** Which nudge this is, so the last one can say so. */
  attempt: number;
  maxAttempts: number;
  yesUrl: string;
  noUrl: string;
};

export type DigestAction = {
  visitorName: string;
  action: string;
  dueOn: string;
  dueTime: string | null;
  /** The day before, the day itself, or late. Said differently in each case. */
  when: "tomorrow" | "today" | "late";
  doneUrl: string;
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

function link(href: string, label: string, primary: boolean): string {
  const background = primary ? EMAIL_BRAND.bniRed : "#ffffff";
  const colour = primary ? "#ffffff" : EMAIL_BRAND.textSecondary;
  return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:9px 16px;margin:0 6px 0 0;border-radius:6px;border:1px solid ${primary ? EMAIL_BRAND.bniRedDark : EMAIL_BRAND.border};background:${background};color:${colour};font-size:14px;font-weight:600;text-decoration:none;">${escapeHtml(label)}</a>`;
}

export function buildCrmDigestEmail(input: {
  settings: Settings;
  memberFirstName: string;
  visitors: DigestVisitor[];
  actions: DigestAction[];
}) {
  const { visitors, actions } = input;
  const overdue = actions.filter((action) => action.when === "late").length;
  const today = actions.filter((action) => action.when === "today").length;

  // The subject is the only part most people read, so it says the shape of
  // the morning rather than a generic title.
  const parts: string[] = [];
  if (visitors.length > 0) {
    parts.push(`${visitors.length} ${visitors.length === 1 ? "visitor" : "visitors"} to invite`);
  }
  if (actions.length > 0) {
    parts.push(`${actions.length} follow-${actions.length === 1 ? "up" : "ups"}`);
  }
  // Late beats due-today in the subject, and due-today beats silence: a
  // subject that reads the same whether something is due this morning or
  // next Tuesday is a subject nobody opens on the right day.
  const edge =
    overdue > 0
      ? " — some overdue"
      : today > 0
        ? ` — ${today === 1 ? "one" : today} due today`
        : "";
  const subject = `${input.settings.chapterName}: ${parts.join(" and ") || "nothing outstanding"}${edge}`;

  const visitorRows = visitors
    .map((visitor) => {
      const who = visitor.company
        ? `${escapeHtml(visitor.name)} <span style="color:${EMAIL_BRAND.textSecondary};">at ${escapeHtml(visitor.company)}</span>`
        : escapeHtml(visitor.name);
      const last =
        visitor.attempt >= visitor.maxAttempts
          ? `<p style="margin:4px 0 0;font-size:13px;color:${EMAIL_BRAND.textSecondary};">This is the last reminder for this one.</p>`
          : "";
      return `<tr><td style="padding:14px 0;border-bottom:1px solid ${EMAIL_BRAND.border};">
        <p style="margin:0 0 10px;font-size:16px;font-weight:600;">${who}</p>
        ${link(visitor.yesUrl, "I've invited them", true)}${link(visitor.noUrl, "Not yet", false)}
        ${last}
      </td></tr>`;
    })
    .join("");

  const actionRows = actions
    .map((action) => {
      const at = action.dueTime ? ` at ${escapeHtml(action.dueTime)}` : "";
      const when =
        action.when === "late"
          ? `<span style="color:${EMAIL_BRAND.bniRed};font-weight:600;">Was due ${escapeHtml(niceDate(action.dueOn))}</span>`
          : action.when === "today"
            ? `<span style="color:${EMAIL_BRAND.textPrimary};font-weight:600;">Due today${at}</span>`
            : `Due ${escapeHtml(niceDate(action.dueOn))}${at}`;
      return `<tr><td style="padding:14px 0;border-bottom:1px solid ${EMAIL_BRAND.border};">
        <p style="margin:0 0 4px;font-size:16px;font-weight:600;">${escapeHtml(action.action)}</p>
        <p style="margin:0 0 10px;font-size:14px;color:${EMAIL_BRAND.textSecondary};">${escapeHtml(action.visitorName)} &middot; ${when}</p>
        ${link(action.doneUrl, "Done", true)}
      </td></tr>`;
    })
    .join("");

  const bodyHtml = `
    <h1 style="margin:0 0 16px;font-size:24px;line-height:1.2;font-weight:700;color:${EMAIL_BRAND.textPrimary};">Morning ${escapeHtml(input.memberFirstName)}</h1>
    <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:${EMAIL_BRAND.textSecondary};">
      Everything waiting on you, in one place. You can answer straight from here — no need to sign in.
    </p>
    ${visitors.length > 0 ? `
      <p style="margin:0 0 4px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:${EMAIL_BRAND.textSecondary};">Visitors you put your name to</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${visitorRows}</table>
    ` : ""}
    ${actions.length > 0 ? `
      <p style="margin:${visitors.length > 0 ? "28px" : "0"} 0 4px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:${EMAIL_BRAND.textSecondary};">Your follow-ups</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${actionRows}</table>
    ` : ""}
  `;

  const text = [
    `Morning ${input.memberFirstName},`,
    "",
    "Everything waiting on you, in one place.",
    ...(visitors.length > 0
      ? [
          "",
          "VISITORS YOU PUT YOUR NAME TO",
          ...visitors.flatMap((visitor) => [
            "",
            `${visitor.name}${visitor.company ? ` at ${visitor.company}` : ""}`,
            `  I've invited them: ${visitor.yesUrl}`,
            `  Not yet: ${visitor.noUrl}`,
          ]),
        ]
      : []),
    ...(actions.length > 0
      ? [
          "",
          "YOUR FOLLOW-UPS",
          ...actions.flatMap((action) => [
            "",
            `${action.action} — ${action.visitorName}`,
            `  ${
              action.when === "late"
                ? `Was due ${niceDate(action.dueOn)}`
                : action.when === "today"
                  ? "Due today"
                  : `Due ${niceDate(action.dueOn)}`
            }${action.dueTime ? ` at ${action.dueTime}` : ""}`,
            `  Done: ${action.doneUrl}`,
          ]),
        ]
      : []),
    "",
    `${input.settings.chapterName} · ${input.settings.meetingDay}s · ${input.settings.venueName}`,
  ].join("\n");

  return {
    subject,
    html: renderEmailLayout({
      settings: input.settings,
      title: subject,
      preheader:
        overdue > 0
          ? `${overdue} overdue. Answer from here without signing in.`
          : today > 0
            ? `${today} due today. Answer from here without signing in.`
            : "Answer from here without signing in.",
      bodyHtml,
    }),
    text,
  };
}
