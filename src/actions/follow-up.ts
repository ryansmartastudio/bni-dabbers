"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { crmNotes, crmVisitors, members } from "@/db/schema";
import { updateChapterSettings } from "@/lib/settings";
import { addWalkIn, type NewWalkIn } from "@/lib/crm/walk-in";
import { mergeVisitors } from "@/lib/crm/duplicates";
import {
  previewApplicationMessage,
  recordWhatsAppOpened,
  sendApplicationEmail,
} from "@/lib/crm/send-application";
import {
  NOT_PROCEEDING_LABELS,
  isBoardStage,
  markJoined,
  markNotProceeding,
  moveToStage,
} from "@/lib/crm/conversion-board";
import { importVisitorReport } from "@/lib/crm/visitor-import-apply";
import {
  can,
  rolesFrom,
  type FollowUpCapability,
} from "@/lib/crm/follow-up-roles";
import {
  addFollowUpAction,
  completeFollowUpAction,
  isRating,
  ownsOpenAction,
  rateVisitor,
} from "@/lib/crm/follow-up";
import { tellOwnerAboutAction } from "@/lib/crm/action-assigned";
import { requireChapterMember } from "@/lib/member-access";

/**
 * Everything the follow-up screens can do, checked on the server.
 *
 * The brief asks for permissions to be enforced here and not only in the UI,
 * and the reason is worth stating: the screen hides what somebody cannot do,
 * which is a courtesy, not a lock. A server action is a public HTTP endpoint
 * with a stable name, so the check has to be in the action or it is nowhere.
 *
 * The chapter comes from the signed-in member and the host, never from an
 * argument, so there is nothing in any of these payloads that could point at
 * another chapter's visitors.
 */

export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string };

/**
 * The member, their chapter, and whether they may do this.
 *
 * `visitorId` matters for the fourth kind of person: somebody with no role
 * at all may still work a record they own an open action on, which cannot be
 * known from the member alone.
 */
async function allowed(capability: FollowUpCapability, visitorId?: string) {
  const { member, role, platformAdmin } = await requireChapterMember();

  const ownsAction = visitorId
    ? await ownsOpenAction(visitorId, member.id)
    : false;

  const may = can(
    {
      roles: rolesFrom(member.followUpRoles),
      isAdmin: role === "admin" || platformAdmin,
      ownsAction,
    },
    capability,
  );

  return { member, may };
}

export type UploadSummary = {
  summary: string;
  added: number;
  visitsAdded: number;
  unchanged: number;
  needsReview: number;
  intoProcess: number;
  setAside: number;
};

/**
 * Take this week's Chapter Visitor Report in.
 *
 * The file arrives as text rather than as a File, because the parser reads
 * XML and CSV and both are text -- and because sending text means the
 * browser has already failed on anything unreadable before the server is
 * asked. The .xls BNI Connect hands out is XML despite its name.
 *
 * Nothing is stored of the file itself beyond what it says about visitors.
 */
export async function uploadVisitorReport(
  fileText: string,
): Promise<ActionResult<UploadSummary>> {
  const { member, may } = await allowed("upload");
  if (!may) {
    return { ok: false, error: "Only the leadership team and VO can upload a report." };
  }

  // A whole spreadsheet of nothing is a mis-click, not an import.
  if (fileText.trim().length < 20) {
    return { ok: false, error: "That file is empty." };
  }

  const result = await importVisitorReport({
    chapterId: member.chapterId,
    fileText,
    byMemberId: member.id,
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/crm/follow-up");
  return {
    ok: true,
    data: {
      summary: result.summary,
      added: result.plan.added,
      visitsAdded: result.plan.visitsAdded,
      unchanged: result.plan.unchanged,
      needsReview: result.plan.needsReview,
      intoProcess: result.plan.intoProcess,
      setAside: result.plan.setAside,
    },
  };
}

/**
 * Somebody who turned up and is not on the report yet.
 *
 * Permission here, the writing next door, which is how everything else in
 * this file is shaped: the rules can then be run against a throwaway chapter
 * in a test without a signed-in person to pretend to be.
 */
export type { NewWalkIn };

export async function addWalkInVisitor(
  input: NewWalkIn,
): Promise<ActionResult<{ id: string }>> {
  const { member, may } = await allowed("add_visitor");
  if (!may) {
    return { ok: false, error: "Only the leadership team and VO can add a visitor." };
  }

  const outcome = await addWalkIn({
    chapterId: member.chapterId,
    byMemberId: member.id,
    byName: `${member.firstName} ${member.lastName}`.trim(),
    visitor: input,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up");
  return outcome;
}

/**
 * Rate somebody 1, 2 or 3.
 *
 * The rating is the hinge of the whole process -- it decides what happens
 * next, how soon, and whether a card appears on the board -- so it is one
 * click with no confirmation, and changing it later is an ordinary thing to
 * do rather than a correction.
 */
export async function rate(
  visitorId: string,
  rating: number,
  notes?: string,
): Promise<ActionResult> {
  const { member, may } = await allowed("rate", visitorId);
  if (!may) {
    return { ok: false, error: "You can rate the visitors whose follow-up is yours." };
  }
  if (!isRating(rating)) return { ok: false, error: "A visitor is rated 1, 2 or 3." };

  const outcome = await rateVisitor({
    chapterId: member.chapterId,
    visitorId,
    rating,
    notes,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up");
  return { ok: true };
}

/** A job, an owner and a date, from the record's own screen. */
export async function addAction(input: {
  visitorId: string;
  action: string;
  ownerMemberId: string | null;
  dueOn: string;
  dueTime?: string | null;
}): Promise<ActionResult<{ told: string | null }>> {
  const { member, may } = await allowed("act", input.visitorId);
  if (!may) {
    return { ok: false, error: "You can add follow-ups to the visitors that are yours." };
  }

  const outcome = await addFollowUpAction({
    chapterId: member.chapterId,
    visitorId: input.visitorId,
    action: input.action,
    ownerMemberId: input.ownerMemberId,
    dueOn: input.dueOn,
    dueTime: input.dueTime,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  // After the row, never instead of it: the follow-up exists whether or not
  // the email leaves, and tellOwnerAboutAction does not throw. Somebody
  // given a job by somebody else should not have to find out by opening the
  // CRM, which is what happened before this.
  const notice = await tellOwnerAboutAction({
    chapterId: member.chapterId,
    visitorId: input.visitorId,
    ownerMemberId: input.ownerMemberId,
    byMemberId: member.id,
    action: input.action,
    dueOn: input.dueOn,
    dueTime: input.dueTime,
  });

  revalidatePath("/crm/follow-up");
  return { ok: true, data: { told: notice.sent ? notice.ownerFirstName : null } };
}

/**
 * Mark a follow-up done.
 *
 * `visitorId` is passed so the ownership check can run before the action is
 * looked up: somebody who owns this record's action may tick it off whether
 * or not they hold a role.
 */
export async function markActionDone(
  visitorId: string,
  actionId: string,
): Promise<ActionResult> {
  const { member, may } = await allowed("act", visitorId);
  if (!may) {
    return { ok: false, error: "You can tick off the follow-ups that are yours." };
  }

  const outcome = await completeFollowUpAction({
    chapterId: member.chapterId,
    actionId,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up");
  return { ok: true };
}

/** A note on the record, which is most of what a follow-up actually is. */
export async function addVisitorNote(
  visitorId: string,
  body: string,
): Promise<ActionResult> {
  const { member, may } = await allowed("rate", visitorId);
  if (!may) {
    return { ok: false, error: "You can write notes on the visitors that are yours." };
  }

  const text = body.trim().slice(0, 4000);
  if (!text) return { ok: false, error: "Nothing to save." };

  // Scoped on the way in: a visitor id from another chapter writes nothing.
  const [visitor] = await db
    .select({ id: crmVisitors.id })
    .from(crmVisitors)
    .where(
      and(eq(crmVisitors.id, visitorId), eq(crmVisitors.chapterId, member.chapterId)),
    )
    .limit(1);
  if (!visitor) return { ok: false, error: "That visitor is no longer there." };

  await db.insert(crmNotes).values({
    chapterId: member.chapterId,
    visitorId,
    authorMemberId: member.id,
    kind: "note",
    body: text,
  });

  revalidatePath("/crm/follow-up");
  return { ok: true };
}

/**
 * Move a card, in either direction.
 *
 * Both directions matter: dragging works at a desk and not on a bus, so
 * every card carries a back button as well as a forward one, and a mis-tap
 * is undone with one press rather than a support request.
 */
export async function moveCard(
  visitorId: string,
  stage: string,
): Promise<ActionResult> {
  const { member, may } = await allowed("move", visitorId);
  if (!may) {
    return { ok: false, error: "You can move the cards whose follow-up is yours." };
  }
  if (!isBoardStage(stage)) return { ok: false, error: "That isn't a column." };

  const outcome = await moveToStage({
    chapterId: member.chapterId,
    visitorId,
    stage,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up/board");
  revalidatePath("/crm/follow-up");
  return { ok: true };
}

/** They joined. The number the whole thing exists to produce. */
export async function cardJoined(visitorId: string): Promise<ActionResult> {
  const { member, may } = await allowed("move", visitorId);
  if (!may) {
    return { ok: false, error: "You can move the cards whose follow-up is yours." };
  }

  const outcome = await markJoined({
    chapterId: member.chapterId,
    visitorId,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up/board");
  revalidatePath("/crm/follow-up");
  return { ok: true };
}

/**
 * Not proceeding -- kept in touch with, or closed.
 *
 * `keep` is the difference between "not now" and "no". Timing and cost are
 * both answers that change, so most of these should be kept.
 */
export async function cardNotProceeding(
  visitorId: string,
  reason: string,
  keep: boolean,
): Promise<ActionResult> {
  const { member, may } = await allowed("move", visitorId);
  if (!may) {
    return { ok: false, error: "You can close the cards whose follow-up is yours." };
  }
  if (!(reason in NOT_PROCEEDING_LABELS)) {
    return { ok: false, error: "Pick a reason." };
  }

  const outcome = await markNotProceeding({
    chapterId: member.chapterId,
    visitorId,
    reason: reason as Parameters<typeof markNotProceeding>[0]["reason"],
    keep,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up/board");
  revalidatePath("/crm/follow-up");
  return { ok: true };
}

/**
 * Fold one or more records into one.
 *
 * Done here one pair at a time rather than all at once, because there is no
 * transaction: each merge is complete on its own, so a failure halfway
 * leaves the ones already done correct and the rest still separate, which is
 * the state a person can act on.
 */
export async function mergeDuplicates(
  keepId: string,
  mergeIds: string[],
): Promise<ActionResult<{ merged: number }>> {
  const { member, may } = await allowed("merge");
  if (!may) {
    return { ok: false, error: "Only the leadership team and VO can merge records." };
  }
  if (mergeIds.length === 0) return { ok: false, error: "Nothing to merge." };

  let merged = 0;
  for (const mergeId of mergeIds) {
    const outcome = await mergeVisitors({
      chapterId: member.chapterId,
      keepId,
      mergeId,
      byMemberId: member.id,
    });
    if (!outcome.ok) {
      // What has already been folded in stays folded in; say how far it got.
      return {
        ok: false,
        error: merged === 0
          ? outcome.error
          : `${merged} merged, then: ${outcome.error}`,
      };
    }
    merged += 1;
  }

  revalidatePath("/crm/follow-up/duplicates");
  revalidatePath("/crm/follow-up");
  return { ok: true, data: { merged } };
}

/**
 * Who runs the follow-up process.
 *
 * Roles are stored per member rather than read off their BNI title, which
 * was Ryan's call and stands up: chapter_roles is free text typed per
 * member, Saltline has none of it filled in, and a permission that depends
 * on somebody spelling "Visitor Orientation" the same way twice is not a
 * permission.
 *
 * Narrower than running the process on purpose: handing out roles is how
 * somebody gives themselves one.
 */
export async function setFollowUpRoles(
  memberId: string,
  roles: string[],
): Promise<ActionResult> {
  const { member, may } = await allowed("edit_settings");
  if (!may) {
    return { ok: false, error: "Only the VO coordinator and DC can change who runs the process." };
  }

  // Only the roles this app knows, so a stray string grants nothing.
  const wanted = rolesFrom(roles);

  const updated = await db
    .update(members)
    .set({ followUpRoles: wanted, updatedAt: new Date() })
    .where(and(eq(members.id, memberId), eq(members.chapterId, member.chapterId)))
    .returning({ id: members.id });

  if (updated.length === 0) {
    return { ok: false, error: "That isn't somebody in this chapter." };
  }

  revalidatePath("/crm/follow-up/who");
  return { ok: true };
}

/**
 * The chapter's application link and how its messages sign off.
 *
 * A narrower gate than running the process, because these two change what
 * every message to every visitor says. The link in particular is the whole
 * point of a rating of 1, and it is per chapter rather than a template with
 * an id slotted in: the chapters' forms are on different hosts entirely.
 */
export async function saveFollowUpSettings(input: {
  applicationUrl: string;
  messageSignOff: string;
}): Promise<ActionResult> {
  const { member, may } = await allowed("edit_settings");
  if (!may) {
    return { ok: false, error: "Only the VO coordinator and DC can change these." };
  }

  const url = input.applicationUrl.trim();
  if (url !== "") {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return { ok: false, error: "That application link isn't a web address." };
    }
    // A link that goes out by email and WhatsApp has to be one a phone will
    // open. Anything else is a broken message nobody finds out about.
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, error: "The application link needs to start with https://" };
    }
  }

  // Through the settings module, never the table: that is the one place a
  // settings row is written, and the lint rule exists because the second
  // reader of this table was written before the rule was.
  await updateChapterSettings(member.chapterId, {
    applicationUrl: url || null,
    messageSignOff: input.messageSignOff.trim().slice(0, 120) || null,
  });

  revalidatePath("/crm/follow-up/settings");
  revalidatePath("/crm/follow-up");
  return { ok: true };
}

/**
 * The mornings the chapter did not meet.
 *
 * Only the exceptions are stored: every other meeting date is generated
 * from the chapter's meeting day. That is the short list a human can keep
 * right, and it is what makes "visitors per meeting" divide by a true
 * number rather than by every Thursday in the year.
 */
export async function setMeetingsNotHeld(
  dates: string[],
): Promise<ActionResult> {
  const { member, may } = await allowed("edit_settings");
  if (!may) {
    return { ok: false, error: "Only the VO coordinator and DC can change the calendar." };
  }

  const clean = [...new Set(dates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)))]
    .sort();

  await updateChapterSettings(member.chapterId, { meetingsNotHeld: clean });

  revalidatePath("/crm/follow-up/settings");
  revalidatePath("/crm/follow-up");
  return { ok: true };
}

export type MessagePreview = {
  subject: string;
  body: string;
  email: string | null;
  whatsApp: string | null;
};

/** The message as it will go out, before it does. */
export async function previewMessage(
  visitorId: string,
): Promise<ActionResult<MessagePreview>> {
  const { member, may } = await allowed("send", visitorId);
  if (!may) {
    return { ok: false, error: "You can send to the visitors whose follow-up is yours." };
  }

  const outcome = await previewApplicationMessage({
    chapterId: member.chapterId,
    visitorId,
  });
  if (!outcome.ok) return outcome;

  return {
    ok: true,
    data: {
      subject: outcome.subject,
      body: outcome.body,
      email: outcome.email,
      whatsApp: outcome.whatsApp,
    },
  };
}

/** Email it, log it, move the card. */
export async function emailApplicationLink(
  visitorId: string,
): Promise<ActionResult<{ to: string }>> {
  const { member, may } = await allowed("send", visitorId);
  if (!may) {
    return { ok: false, error: "You can send to the visitors whose follow-up is yours." };
  }

  const outcome = await sendApplicationEmail({
    chapterId: member.chapterId,
    visitorId,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up");
  revalidatePath("/crm/follow-up/board");
  return { ok: true, data: { to: outcome.to } };
}

/**
 * They opened WhatsApp with the message in it.
 *
 * Called after the link is opened, not instead of opening it. The log says
 * "opened" rather than "sent" because that is all this can honestly know.
 */
export async function noteWhatsAppOpened(
  visitorId: string,
): Promise<ActionResult> {
  const { member, may } = await allowed("send", visitorId);
  if (!may) {
    return { ok: false, error: "You can send to the visitors whose follow-up is yours." };
  }

  const outcome = await recordWhatsAppOpened({
    chapterId: member.chapterId,
    visitorId,
    byMemberId: member.id,
  });
  if (!outcome.ok) return outcome;

  revalidatePath("/crm/follow-up");
  revalidatePath("/crm/follow-up/board");
  return { ok: true };
}
