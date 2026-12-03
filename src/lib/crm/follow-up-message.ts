import { whatsAppNumber } from "@/lib/crm/visitor-report";

/**
 * The message a visitor rated 1 gets, within 24 hours.
 *
 * Harry's wording, kept almost exactly, because it is the part of this he
 * wrote himself and it is good: warm, short, and it says how long the form
 * takes. What is parameterised is only what differs between two chapters and
 * two days.
 *
 * It is editable before it is sent. This builds the starting point, not the
 * final text, which is why nothing here tries to be clever: somebody is
 * going to read it and change a word, and a template that fights that is
 * worse than no template.
 */

export type ApplicationMessageFacts = {
  firstName: string;
  /** "Saltline", not "BNI Saltline" -- what the room calls itself. */
  chapterShortName: string;
  applicationUrl: string;
  signOff: string;
  /** The visit this is about, so "today" can be literally true. */
  visitDate: string | null;
};

/**
 * "today", or "on Wed 2 Dec".
 *
 * Saying "today" on the wrong day is the kind of small wrongness that makes
 * a warm message read as a mail-merge, so it is only used when the visit
 * really was today.
 */
export function whenPhrase(visitDate: string | null, now = new Date()): string {
  if (!visitDate) return "at the meeting";

  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
  if (visitDate === today) return "today";

  // Noon UTC so no timezone can roll the day back.
  const date = new Date(`${visitDate}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return "at the meeting";

  const label = date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return `on ${label.replace(",", "")}`;
}

/**
 * What stops this being sent at all.
 *
 * A chapter that has not set its application link would otherwise send a
 * warm message with a blank line where the link should be, and the visitor
 * would have no idea anything was missing.
 */
export function applicationMessageProblem(
  facts: Pick<ApplicationMessageFacts, "applicationUrl" | "signOff" | "chapterShortName">,
): string | null {
  if (!facts.applicationUrl.trim()) {
    return "This chapter has no application link set yet. Add one in Chapter details first.";
  }
  if (!/^https?:\/\/\S+\.\S+/.test(facts.applicationUrl.trim())) {
    return "That application link doesn't look like a web address.";
  }
  if (!facts.signOff.trim()) {
    return "This chapter has no message sign-off set yet. Add one in Chapter details first.";
  }
  if (!facts.chapterShortName.trim()) {
    return "This chapter has no name set.";
  }
  return null;
}

export function buildApplicationMessage(
  facts: ApplicationMessageFacts,
  now = new Date(),
): { subject: string; body: string } {
  const when = whenPhrase(facts.visitDate, now);
  const name = facts.firstName.trim() || "there";

  const body = [
    `Hi ${name},`,
    "",
    `It was great to see you ${when} at ${facts.chapterShortName}. Thanks for coming along, and it's great to hear that you enjoyed the meeting.`,
    "",
    "We're really pleased you'd like to take the next step. Here's your application link:",
    "",
    facts.applicationUrl.trim(),
    "",
    "It only takes about 10 minutes. Once it's in, our Membership Committee will be in touch to arrange a friendly chat to find out more about you and your business.",
    "",
    "Any questions at all, please let us know. Looking forward to seeing you again soon.",
    "",
    facts.signOff.trim(),
  ].join("\n");

  return {
    subject: `Your application link for ${facts.chapterShortName}`,
    body,
  };
}

/**
 * A click-to-chat link, with the message already typed.
 *
 * What this cannot do is send anything, and the log says so. wa.me opens
 * WhatsApp on the sender's own device with the text waiting; whether they
 * press the button is between them and their thumb. Recording it as "sent"
 * would put a confident lie in the activity log, and the one thing a
 * follow-up log has to be is believable.
 */
export function whatsAppLink(phone: string, body: string): string | null {
  const number = whatsAppNumber(phone);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(body)}`;
}

/** HTML for the emailed version. Plain, because it is a personal message. */
export function applicationMessageHtml(body: string): string {
  const escape = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  return body
    .split("\n")
    .map((line) => {
      const text = escape(line);
      if (/^https?:\/\//.test(line.trim())) {
        return `<p style="margin:0 0 14px;"><a href="${text}">${text}</a></p>`;
      }
      return line.trim() === ""
        ? ""
        : `<p style="margin:0 0 14px;line-height:1.6;">${text}</p>`;
    })
    .filter(Boolean)
    .join("\n");
}
