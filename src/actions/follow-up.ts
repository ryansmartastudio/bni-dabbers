"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { crmNotes, crmVisitors } from "@/db/schema";
import { addWalkIn, type NewWalkIn } from "@/lib/crm/walk-in";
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
}): Promise<ActionResult> {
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

  revalidatePath("/crm/follow-up");
  return { ok: true };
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
