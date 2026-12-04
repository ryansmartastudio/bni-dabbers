import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { crmVisitors, members } from "@/db/schema";
import { getChapterById } from "@/lib/chapters";
import { chapterCrmUrl } from "@/lib/crm-host";
import { buildActionAssignedEmail } from "@/lib/email/crm-action-assigned-email";
import { sendEmail } from "@/lib/email/resend";
import { getChapterSettingsFor } from "@/lib/settings";

/**
 * Telling somebody they have been given a follow-up.
 *
 * Any member may own an action -- the brief is explicit about that -- which
 * means most actions are written by one person for another. Until this
 * existed, the owner was told nothing at the time and nothing on the day
 * either: the morning round-up only spoke the day before and once it was
 * late, so the first they heard of a job was usually that they had missed
 * it. Both halves of that were wrong and both are fixed; this is the half
 * that happens at the moment of assigning.
 *
 * It never throws. A notification that fails must not undo the follow-up it
 * is about -- the row is already written by the time this runs, and the
 * morning round-up will still chase it. So every failure is swallowed and
 * reported back for a log line, not raised.
 */

export type AssignedNotice =
  /** Carries the name so the caller can say who was told, without re-reading. */
  | { sent: true; ownerFirstName: string }
  | { sent: false; why: string };

/**
 * Whether this one is worth an email, and why not when it is not.
 *
 * Pure and exported so the cases can be asserted without a mail server. The
 * one that matters is the second: a leadership-team member working through
 * their own list would otherwise be emailed about every job they just typed
 * in themselves, which is the fastest way to make this a filter rule.
 */
export function skipTellingOwner(input: {
  ownerMemberId: string | null;
  byMemberId: string | null;
  ownerEmail?: string | null;
  ownerStatus?: string | null;
}): string | null {
  if (!input.ownerMemberId) return "nobody owns it";
  if (input.ownerMemberId === input.byMemberId) return "they wrote it themselves";
  if (input.ownerEmail !== undefined && !input.ownerEmail?.includes("@")) {
    return "no email address on their record";
  }
  if (input.ownerStatus !== undefined && input.ownerStatus !== "active") {
    return "not an active member";
  }
  return null;
}

/** Today where the chapter is, not where the server is. */
function today(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
}

/** What this needs of a mail sender, and no more, so a test can stand in. */
type Send = (input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string | null;
}) => Promise<unknown>;

export async function tellOwnerAboutAction(
  input: {
    chapterId: string;
    visitorId: string;
    ownerMemberId: string | null;
    byMemberId: string | null;
    action: string;
    dueOn: string;
    dueTime?: string | null;
  },
  // Injected only so the suite can prove the whole path -- the right
  // address, the right chapter's host in the link -- without putting mail
  // through Resend. Production never passes it.
  send: Send = sendEmail,
): Promise<AssignedNotice> {
  // Cheapest two checks first, before any read: most actions somebody adds
  // are their own.
  const early = skipTellingOwner(input);
  if (early) return { sent: false, why: early };

  try {
    const [owner] = await db
      .select({
        firstName: members.firstName,
        email: members.email,
        status: members.status,
      })
      .from(members)
      .where(
        and(
          eq(members.id, input.ownerMemberId!),
          // Belt and braces: addFollowUpAction has already refused an owner
          // from another chapter, and this would not email one either.
          eq(members.chapterId, input.chapterId),
        ),
      )
      .limit(1);
    if (!owner) return { sent: false, why: "owner not found" };

    const late = skipTellingOwner({
      ...input,
      ownerEmail: owner.email,
      ownerStatus: owner.status,
    });
    if (late) return { sent: false, why: late };

    const [visitor] = await db
      .select({ name: crmVisitors.name, company: crmVisitors.company })
      .from(crmVisitors)
      .where(
        and(
          eq(crmVisitors.id, input.visitorId),
          eq(crmVisitors.chapterId, input.chapterId),
        ),
      )
      .limit(1);
    if (!visitor) return { sent: false, why: "visitor not found" };

    const assigner = input.byMemberId
      ? (
          await db
            .select({ firstName: members.firstName, lastName: members.lastName })
            .from(members)
            .where(eq(members.id, input.byMemberId))
            .limit(1)
        )[0]
      : undefined;

    const chapter = await getChapterById(input.chapterId);
    // No honest link without a slug, and a link to the wrong chapter's CRM
    // is worse than no email at all.
    if (!chapter) return { sent: false, why: "chapter not found" };

    const settings = await getChapterSettingsFor(input.chapterId);
    const email = buildActionAssignedEmail({
      settings,
      ownerFirstName: owner.firstName,
      assignedBy: assigner
        ? `${assigner.firstName} ${assigner.lastName}`.trim()
        : "The leadership team",
      visitorName: visitor.name,
      visitorCompany: visitor.company,
      action: input.action,
      dueOn: input.dueOn,
      dueTime: input.dueTime?.trim() || null,
      today: today(),
      visitorUrl: chapterCrmUrl(
        chapter.slug,
        `/follow-up?visitor=${encodeURIComponent(input.visitorId)}`,
      ),
    });

    await send({
      to: owner.email,
      subject: email.subject,
      html: email.html,
      text: email.text,
      fromName: settings.chapterName,
    });

    return { sent: true, ownerFirstName: owner.firstName };
  } catch (error) {
    return {
      sent: false,
      why: error instanceof Error ? error.message : "unknown",
    };
  }
}
