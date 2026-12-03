import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { crmNotes, crmVisitors } from "@/db/schema";
import { moveToStage } from "@/lib/crm/conversion-board";
import {
  applicationMessageHtml,
  applicationMessageProblem,
  buildApplicationMessage,
  whatsAppLink,
} from "@/lib/crm/follow-up-message";
import { sendEmail } from "@/lib/email/resend";
import { getChapterSettingsFor } from "@/lib/settings";

/**
 * The application link, to one visitor.
 *
 * This is what a rating of 1 is FOR, so it is the one path that must not
 * half-work. Three things are true of it and each is deliberate:
 *
 * The chapter's own link, never a template with an id slotted in -- the
 * chapters' BNI forms are on different hosts entirely. A chapter that has
 * not set one is refused before anything is sent, rather than emailing a
 * warm message with a blank line where the link should be.
 *
 * The card moves to "Link sent" as part of sending, because a board that
 * has to be updated by hand afterwards is a board that is wrong by Friday.
 *
 * And WhatsApp is not sending. wa.me opens WhatsApp on the sender's own
 * phone with the text waiting; whether they press the button is between
 * them and their thumb, so that is logged as "opened" and never as "sent".
 */

export type SendResult =
  | { ok: true; to: string }
  | { ok: false; error: string };

/** The facts a message needs, read for one visitor in one chapter. */
async function factsFor(chapterId: string, visitorId: string) {
  const [visitor] = await db
    .select({
      id: crmVisitors.id,
      name: crmVisitors.name,
      firstName: crmVisitors.firstName,
      email: crmVisitors.email,
      phone: crmVisitors.phone,
      lastVisitDate: crmVisitors.lastVisitDate,
    })
    .from(crmVisitors)
    .where(
      and(
        eq(crmVisitors.id, visitorId),
        eq(crmVisitors.chapterId, chapterId),
        isNull(crmVisitors.archivedAt),
      ),
    )
    .limit(1);

  if (!visitor) return null;

  const settings = await getChapterSettingsFor(chapterId);
  return {
    visitor,
    settings,
    facts: {
      // The report splits names; a record typed in a hurry might not have.
      firstName: visitor.firstName || visitor.name.split(" ")[0] || "",
      chapterShortName: shortName(settings.chapterName),
      applicationUrl: settings.applicationUrl ?? "",
      signOff: settings.messageSignOff ?? "",
      visitDate: visitor.lastVisitDate,
    },
  };
}

/**
 * "Saltline", not "BNI Saltline".
 *
 * What the room calls itself. A message that says "great to see you at BNI
 * Saltline" reads like a letter from head office.
 */
function shortName(chapterName: string): string {
  return chapterName.replace(/^BNI\s+/i, "").trim();
}

/** The message as it will go out, for a screen to show before it does. */
export async function previewApplicationMessage(input: {
  chapterId: string;
  visitorId: string;
}): Promise<
  | { ok: true; subject: string; body: string; email: string | null; whatsApp: string | null }
  | { ok: false; error: string }
> {
  const found = await factsFor(input.chapterId, input.visitorId);
  if (!found) return { ok: false, error: "That visitor is no longer there." };

  const problem = applicationMessageProblem(found.facts);
  if (problem) return { ok: false, error: problem };

  const message = buildApplicationMessage(found.facts);
  return {
    ok: true,
    subject: message.subject,
    body: message.body,
    email: found.visitor.email,
    whatsApp: found.visitor.phone
      ? whatsAppLink(found.visitor.phone, message.body)
      : null,
  };
}

/** Send it by email, log it, and move the card. */
export async function sendApplicationEmail(input: {
  chapterId: string;
  visitorId: string;
  byMemberId: string | null;
}): Promise<SendResult> {
  const found = await factsFor(input.chapterId, input.visitorId);
  if (!found) return { ok: false, error: "That visitor is no longer there." };
  if (!found.visitor.email) {
    return { ok: false, error: "There is no email address on this record." };
  }

  const problem = applicationMessageProblem(found.facts);
  if (problem) return { ok: false, error: problem };

  const message = buildApplicationMessage(found.facts);

  try {
    await sendEmail({
      to: found.visitor.email,
      subject: message.subject,
      html: applicationMessageHtml(message.body),
      text: message.body,
      fromName: found.settings.chapterName,
    });
  } catch (error) {
    // Said plainly rather than swallowed: nothing has been logged or moved,
    // so the record is exactly as it was and the send can be tried again.
    return {
      ok: false,
      error: error instanceof Error ? error.message : "The email didn't go.",
    };
  }

  await logMessage(
    input.chapterId,
    input.visitorId,
    input.byMemberId,
    `Application link emailed to ${found.visitor.email}.`,
  );

  // After the send, never before. A card reading "Link sent" for a link that
  // bounced is the one thing a board must not do.
  await moveToStage({
    chapterId: input.chapterId,
    visitorId: input.visitorId,
    stage: "link_sent",
    byMemberId: input.byMemberId,
  });

  return { ok: true, to: found.visitor.email };
}

/**
 * WhatsApp was opened with the message in it.
 *
 * Recorded as opened, and the card still moves -- somebody who went to the
 * trouble of opening WhatsApp sent it. The log keeps the distinction so that
 * a visitor who says they never got anything can be answered honestly.
 */
export async function recordWhatsAppOpened(input: {
  chapterId: string;
  visitorId: string;
  byMemberId: string | null;
}): Promise<SendResult> {
  const found = await factsFor(input.chapterId, input.visitorId);
  if (!found) return { ok: false, error: "That visitor is no longer there." };

  // Checked here as well as in the preview. A server action is a public
  // endpoint, so "the screen would not have let you" is not a check -- and
  // without this, a card could reach "Link sent" for a chapter that has no
  // link to send.
  const problem = applicationMessageProblem(found.facts);
  if (problem) return { ok: false, error: problem };

  await logMessage(
    input.chapterId,
    input.visitorId,
    input.byMemberId,
    `Application link opened in WhatsApp for ${found.visitor.phone ?? "this visitor"}.`,
  );

  await moveToStage({
    chapterId: input.chapterId,
    visitorId: input.visitorId,
    stage: "link_sent",
    byMemberId: input.byMemberId,
  });

  return { ok: true, to: found.visitor.phone ?? "" };
}

async function logMessage(
  chapterId: string,
  visitorId: string,
  authorMemberId: string | null,
  body: string,
): Promise<void> {
  try {
    await db.insert(crmNotes).values({
      chapterId,
      visitorId,
      authorMemberId,
      kind: "message_sent",
      body,
    });
  } catch {
    // Losing a log line must never undo the thing it described.
  }
}
