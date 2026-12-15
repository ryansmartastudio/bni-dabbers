"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { crmVisitors } from "@/db/schema";
import {
  addTimelineEntry,
  archiveVisitor,
  claimVisitor,
  deleteVisitor,
  findPossibleDuplicates,
  isCrmStage,
  promoteWorkshopSession,
  releaseVisitor,
  restoreVisitor,
  setStage,
  updateVisitorDetails,
  type DuplicateMatch,
  type PromotionSummary,
  type VisitorEdits,
} from "@/lib/crm/visitors";
import {
  planImport,
  runImport,
  type ImportOutcome,
  type ImportPlan,
} from "@/lib/crm/import";
import { setChapterAdmin } from "@/lib/crm/chapter-admins";
import { addChapterMember } from "@/lib/platform/chapter-members";
import {
  sendWelcomeEmails,
  type WelcomeSendResult,
} from "@/lib/crm/welcome";
import { requireChapterAdmin, requireChapterMember } from "@/lib/member-access";
import { emailKey, normaliseText, phoneKey } from "@/lib/workshop/normalise";

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Every action resolves the chapter from the signed-in member rather than
 * taking it as an argument. A chapter id in a request body would be a request
 * to read someone else's data.
 */
async function acting() {
  const { member } = await requireChapterMember();
  return {
    chapterId: member.chapterId,
    memberId: member.id,
    memberName: `${member.firstName} ${member.lastName}`.trim(),
  };
}

/**
 * Next signals redirect() and notFound() by throwing, so a blanket catch
 * turns an expired session into "something went wrong" rather than a trip to
 * the sign-in page. Those two are rethrown; everything else is a real fault.
 */
function isControlFlow(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("digest" in error)) {
    return false;
  }
  const digest = (error as { digest?: unknown }).digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") || digest === "NEXT_NOT_FOUND")
  );
}

function fail(error: unknown): { ok: false; error: string } {
  if (isControlFlow(error)) throw error;
  console.error("CRM action failed", error);
  return { ok: false, error: "Something went wrong. Try again." };
}

export async function moveVisitor(
  visitorId: string,
  stage: string,
): Promise<Result<null>> {
  try {
    if (!isCrmStage(stage)) return { ok: false, error: "That isn't a stage." };
    const { chapterId, memberId } = await acting();
    const result = await setStage(chapterId, visitorId, memberId, stage);
    if (!result.ok) return result;

    revalidatePath("/crm");
    revalidatePath(`/crm/visitor/${visitorId}`);
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

export async function claimForMe(visitorId: string): Promise<Result<null>> {
  try {
    const { chapterId, memberId, memberName } = await acting();
    const result = await claimVisitor(chapterId, visitorId, memberId, memberName);
    if (!result.ok) return result;

    revalidatePath("/crm");
    revalidatePath(`/crm/visitor/${visitorId}`);
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

export async function releaseMine(visitorId: string): Promise<Result<null>> {
  try {
    const { chapterId, memberId, memberName } = await acting();
    const result = await releaseVisitor(chapterId, visitorId, memberId, memberName);
    if (!result.ok) return result;

    revalidatePath("/crm");
    revalidatePath(`/crm/visitor/${visitorId}`);
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Archiving is open to any member, like notes and details.
 *
 * It is reversible and it leaves the timeline intact, so the cost of a wrong
 * archive is one click to put it back. Making it admin-only would mean a
 * board full of people nobody can tidy away until Ryan is at a computer.
 */
export async function archiveForChapter(
  visitorId: string,
  reason?: string,
): Promise<Result<null>> {
  try {
    const { chapterId, memberId, memberName } = await acting();
    const result = await archiveVisitor(
      chapterId,
      visitorId,
      memberId,
      memberName,
      reason,
    );
    if (!result.ok) return result;

    revalidatePath("/crm");
    revalidatePath("/crm/archive");
    revalidatePath(`/crm/visitor/${visitorId}`);
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

export async function restoreToChapter(
  visitorId: string,
): Promise<Result<null>> {
  try {
    const { chapterId, memberId, memberName } = await acting();
    const result = await restoreVisitor(chapterId, visitorId, memberId, memberName);
    if (!result.ok) return result;

    revalidatePath("/crm");
    revalidatePath("/crm/archive");
    revalidatePath(`/crm/visitor/${visitorId}`);
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Naming another member a chapter admin, or taking it back.
 *
 * Admin-only, obviously. Works on somebody who has never signed in, which
 * is the point: the chapter decides who runs it before they get round to
 * making an account.
 */
export async function setAdmin(
  memberId: string,
  shouldBeAdmin: boolean,
): Promise<Result<{ name: string; applied: boolean }>> {
  try {
    const { member, userId } = await requireChapterAdmin();
    const result = await setChapterAdmin(
      member.chapterId,
      memberId,
      shouldBeAdmin,
      userId,
    );
    if (!result.ok) return result;

    revalidatePath("/crm/members");
    return { ok: true, data: result.data };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Putting somebody into the chapter, optionally as an admin.
 *
 * A new chapter starts with nobody in it, and until this existed its own
 * member page was four zeroes and an empty list: everything there acts on
 * members, so with no members there was nothing to act on and no way from
 * that page to change it. Somebody had to be added in the platform area
 * first, which only two people in the country can reach.
 *
 * The chapter it goes into is the one the signed-in admin is on, never an
 * argument -- a chapter id in a request body would be a request to write
 * into somebody else's chapter.
 *
 * Admin is set in the same step on purpose. The first person added to a new
 * chapter is whoever is going to run it, and they have no account yet, so
 * the row is the only place to record it; setChapterAdmin writes the row now
 * and Clerk picks it up the first time they sign in.
 */
export async function addMember(input: {
  firstName: string;
  lastName: string;
  email: string;
  company: string;
  bniSeat: string;
  makeAdmin: boolean;
}): Promise<Result<{ name: string; admin: boolean }>> {
  try {
    const { member, userId } = await requireChapterAdmin();

    const added = await addChapterMember(member.chapterId, {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      company: input.company,
      bniSeat: input.bniSeat,
      // Not asked for here. This screen exists to get somebody in and signed
      // in; the rest of their record is editable afterwards.
      phone: "",
      powerTeam: null,
      status: "active",
    });
    if (!added.ok) return added;

    let admin = false;
    if (input.makeAdmin) {
      const promoted = await setChapterAdmin(
        member.chapterId,
        added.id,
        true,
        userId,
      );
      // They are in the chapter either way. Saying the second half did not
      // take beats implying the whole thing failed and having somebody add
      // them again.
      if (!promoted.ok) {
        revalidatePath("/crm/members");
        return promoted;
      }
      admin = true;
    }

    revalidatePath("/crm/members");
    return {
      ok: true,
      data: {
        name: `${input.firstName.trim()} ${input.lastName.trim()}`.trim(),
        admin,
      },
    };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Permanent, and admin-only.
 *
 * Unlike every other action here this one destroys the timeline as well as
 * the person, so it is gated on the role rather than on membership. The
 * confirmation the UI asks for is not the safeguard -- this is.
 */
export async function deleteForever(
  visitorId: string,
): Promise<Result<{ name: string }>> {
  try {
    const { member } = await requireChapterAdmin();
    const result = await deleteVisitor(member.chapterId, visitorId);
    if (!result.ok) return result;

    revalidatePath("/crm");
    revalidatePath("/crm/archive");
    return { ok: true, data: { name: result.data.name } };
  } catch (error) {
    return fail(error);
  }
}

/** Notes are open to any member of the chapter, unlike the stage. */
export async function addNote(
  visitorId: string,
  body: string,
): Promise<Result<null>> {
  try {
    const trimmed = body.replace(/\s+/g, " ").trim().slice(0, 2000);
    if (!trimmed) return { ok: false, error: "Write something first." };

    const { chapterId, memberId } = await acting();

    // Scoped check: without it, a visitor id from another chapter would get a
    // note attached to it.
    const owned = await db.query.crmVisitors.findFirst({
      where: (visitor, { and, eq }) =>
        and(eq(visitor.id, visitorId), eq(visitor.chapterId, chapterId)),
    });
    if (!owned) return { ok: false, error: "That visitor is no longer on the list." };

    await addTimelineEntry({
      chapterId,
      visitorId,
      authorMemberId: memberId,
      kind: "note",
      body: trimmed,
    });

    revalidatePath(`/crm/visitor/${visitorId}`);
    revalidatePath("/crm");
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Correct a visitor's details. Open to any member of the chapter, like
 * notes and unlike the stage, with every change recorded on the timeline.
 */
export async function editVisitor(
  visitorId: string,
  edits: VisitorEdits,
): Promise<Result<null>> {
  try {
    const { chapterId, memberId, memberName } = await acting();
    const result = await updateVisitorDetails(
      chapterId,
      visitorId,
      memberId,
      memberName,
      edits,
    );
    if (!result.ok) return result;

    revalidatePath("/crm");
    revalidatePath(`/crm/visitor/${visitorId}`);
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

export type NewVisitorInput = {
  name: string;
  company?: string;
  phone?: string;
  email?: string;
  category?: string;
  claimForMe?: boolean;
};

export async function checkForDuplicates(
  input: NewVisitorInput,
): Promise<Result<DuplicateMatch[]>> {
  try {
    const { chapterId } = await acting();
    const matches = await findPossibleDuplicates(chapterId, {
      name: input.name,
      company: input.company,
      phone: input.phone,
      email: input.email,
    });
    return { ok: true, data: matches };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Add somebody who did not come out of a workshop.
 *
 * Duplicates are a warning shown before this is called, never a refusal here:
 * two people really can share a name.
 */
export async function addVisitor(
  input: NewVisitorInput,
): Promise<Result<{ id: string }>> {
  try {
    const name = input.name.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!name) return { ok: false, error: "A name is needed." };

    const { chapterId, memberId, memberName } = await acting();
    const company = input.company?.trim().slice(0, 80) || null;
    const phone = input.phone?.trim().slice(0, 40) || null;
    const email = input.email?.trim().slice(0, 120) || null;
    const now = new Date();

    const [created] = await db
      .insert(crmVisitors)
      .values({
        chapterId,
        name,
        company,
        phone,
        email,
        category: input.category?.trim().slice(0, 80) || null,
        addedByMemberId: memberId,
        ownerMemberId: input.claimForMe ? memberId : null,
        ownerClaimedAt: input.claimForMe ? now : null,
        nameKey: normaliseText(name),
        companyKey: normaliseText(company ?? ""),
        phoneKey: phoneKey(phone),
        emailKey: emailKey(email),
      })
      .returning({ id: crmVisitors.id });

    if (!created) return { ok: false, error: "Couldn't add them. Try again." };

    await addTimelineEntry({
      chapterId,
      visitorId: created.id,
      authorMemberId: memberId,
      kind: "system",
      body: `${memberName} added this one by hand`,
    });

    if (input.claimForMe) {
      await addTimelineEntry({
        chapterId,
        visitorId: created.id,
        authorMemberId: memberId,
        kind: "claim",
        body: `${memberName} took this one on`,
      });
    }

    revalidatePath("/crm");
    return { ok: true, data: { id: created.id } };
  } catch (error) {
    return fail(error);
  }
}

/**
 * What a spreadsheet would do, without doing any of it.
 *
 * Open to any member, like adding one by hand. It writes nothing, so the
 * worst a mistake here costs is a second look at the preview.
 */
export async function previewImport(text: string): Promise<Result<ImportPlan>> {
  try {
    const { chapterId } = await acting();
    const result = await planImport(chapterId, text);
    if (!result.ok) return result;
    return { ok: true, data: result.data };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Commit the import.
 *
 * Takes the file text again rather than the previewed rows. The preview is a
 * description of what would happen, not the instruction -- re-planning
 * server-side means an edited payload cannot write rows the member never saw.
 */
export async function confirmImport(
  text: string,
  skipDuplicates: boolean,
): Promise<Result<ImportOutcome>> {
  try {
    const { chapterId, memberId, memberName } = await acting();
    const result = await runImport(chapterId, memberId, memberName, text, {
      skipDuplicates,
    });
    if (!result.ok) return result;

    revalidatePath("/crm");
    return { ok: true, data: result.data };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Email members to tell them the CRM is open.
 *
 * Admin only and outward-facing: this puts a message in other people's
 * inboxes under the chapter's name. The ids come from the screen the admin
 * was looking at, so the number they confirmed is the number that is sent.
 */
export async function sendWelcomeTo(
  memberIds: string[],
): Promise<Result<WelcomeSendResult>> {
  try {
    const { member } = await requireChapterAdmin();
    const result = await sendWelcomeEmails(member.chapterId, memberIds);
    if (!result.ok) return result;

    revalidatePath("/crm/members");
    return { ok: true, data: result.data };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Copy a workshop's contacts into the pipeline. Admin only, because it is a
 * chapter-wide action rather than one member's.
 */
export async function promoteSession(
  sessionId: string,
): Promise<Result<PromotionSummary>> {
  try {
    // Their own chapter, from their member record. It used to be the
    // deployment's default chapter, so another chapter's admin would have
    // promoted their workshop into this chapter's pipeline.
    const { chapterId } = await requireChapterAdmin();
    const summary = await promoteWorkshopSession(chapterId, sessionId);

    revalidatePath("/crm");
    return { ok: true, data: summary };
  } catch (error) {
    return fail(error);
  }
}
