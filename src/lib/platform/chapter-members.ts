import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { members } from "@/db/schema";
import { slugifyMemberName } from "@/lib/members";
import { readMemberCsv } from "@/lib/platform/member-csv";
import { isTeamId } from "@/lib/workshop/config";

/** The three the table allows. "former" is how somebody leaves a chapter. */
export const MEMBER_STATUSES = ["active", "on_leave", "former"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export function isMemberStatus(value: string): value is MemberStatus {
  return (MEMBER_STATUSES as readonly string[]).includes(value);
}

/**
 * A chapter's roster, after it exists.
 *
 * Members could only be set at creation, from a pasted CSV, and never
 * touched again -- so a chapter that joined with a typo in somebody's email,
 * or that gained a member the week after, had no way to say so. The CRM's
 * own member editing is for a member editing their own profile and lives
 * behind that chapter's sign-in; this is the platform admin fixing a roster
 * for a chapter they are setting up, often before anybody there has signed
 * in at all.
 *
 * Every function takes a chapterId and uses it in the WHERE clause, not just
 * to find the row. A member id is a uuid somebody could paste, and "update
 * where id = ?" would let one chapter's roster be edited from another
 * chapter's page.
 */

export type ChapterMember = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  company: string;
  bniSeat: string;
  phone: string;
  powerTeam: string | null;
  status: MemberStatus;
  clerkUserId: string | null;
};

export type MemberEdits = {
  firstName: string;
  lastName: string;
  email: string;
  company: string;
  bniSeat: string;
  phone: string;
  powerTeam: string | null;
  status: MemberStatus;
};

export type MemberResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

export async function listChapterMembers(
  chapterId: string,
): Promise<ChapterMember[]> {
  const rows = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      email: members.email,
      company: members.company,
      bniSeat: members.bniSeat,
      phone: members.phone,
      powerTeam: members.powerTeam,
      status: members.status,
      clerkUserId: members.clerkUserId,
    })
    .from(members)
    .where(eq(members.chapterId, chapterId))
    .orderBy(asc(members.lastName), asc(members.firstName));

  return rows.map((row) => ({
    ...row,
    company: row.company ?? "",
    bniSeat: row.bniSeat ?? "",
    phone: row.phone ?? "",
  }));
}

/** Checks the shape of what was typed, and says which field is wrong. */
function problemWith(edits: MemberEdits): string | null {
  if (edits.firstName.trim() === "") return "A first name is needed.";
  const email = edits.email.trim().toLowerCase();
  if (email === "") return "An email address is needed.";
  if (!email.includes("@") || email.includes(" ")) {
    return `"${edits.email.trim()}" is not an email address.`;
  }
  if (!isMemberStatus(edits.status)) {
    return "That is not a status this chapter uses.";
  }
  return null;
}

/**
 * The email is the member's identity here.
 *
 * It is what the CRM allowlist matches a Clerk sign-in against, so two
 * members sharing one would mean whoever signs in gets whichever row the
 * database happened to return.
 */
async function emailTaken(
  chapterId: string,
  email: string,
  exceptId?: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: members.id })
    .from(members)
    .where(
      and(
        eq(members.chapterId, chapterId),
        sql`lower(${members.email}) = ${email}`,
        exceptId ? ne(members.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return Boolean(row);
}

export async function updateChapterMember(
  chapterId: string,
  memberId: string,
  edits: MemberEdits,
): Promise<MemberResult> {
  const problem = problemWith(edits);
  if (problem) return { ok: false, error: problem };

  const email = edits.email.trim().toLowerCase();
  if (await emailTaken(chapterId, email, memberId)) {
    return { ok: false, error: `Somebody in this chapter already uses ${email}.` };
  }

  const [row] = await db
    .update(members)
    .set({
      firstName: edits.firstName.trim(),
      lastName: edits.lastName.trim(),
      email,
      company: edits.company.trim(),
      bniSeat: edits.bniSeat.trim(),
      phone: edits.phone.trim(),
      powerTeam: isTeamId(edits.powerTeam ?? "") ? edits.powerTeam : null,
      status: edits.status,
    })
    // The chapter is in the WHERE clause, not only in the lookup.
    .where(and(eq(members.id, memberId), eq(members.chapterId, chapterId)))
    .returning({ id: members.id });

  if (!row) return { ok: false, error: "That member is not in this chapter." };
  return { ok: true, id: row.id };
}

/** A unique slug, in the same shape the public directory already uses. */
function slugFor(firstName: string, lastName: string, email: string): string {
  const base =
    slugifyMemberName({ firstName, lastName }) ||
    email.replace(/[^a-z0-9]+/g, "-");
  return `${base}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function addChapterMember(
  chapterId: string,
  edits: MemberEdits,
): Promise<MemberResult> {
  const problem = problemWith(edits);
  if (problem) return { ok: false, error: problem };

  const email = edits.email.trim().toLowerCase();
  if (await emailTaken(chapterId, email)) {
    return { ok: false, error: `Somebody in this chapter already uses ${email}.` };
  }

  const firstName = edits.firstName.trim();
  const lastName = edits.lastName.trim();

  const [row] = await db
    .insert(members)
    .values({
      chapterId,
      firstName,
      lastName,
      email,
      company: edits.company.trim(),
      bniSeat: edits.bniSeat.trim(),
      // NOT NULL on the table, and a roster being typed in rarely has
      // everybody's number to hand.
      phone: edits.phone.trim(),
      powerTeam: isTeamId(edits.powerTeam ?? "") ? edits.powerTeam : null,
      status: edits.status,
      slug: slugFor(firstName, lastName, email),
    })
    .returning({ id: members.id });

  if (!row) return { ok: false, error: "Could not add that member." };
  return { ok: true, id: row.id };
}

/**
 * Removing somebody.
 *
 * A member who has signed in is marked "former" rather than deleted: their
 * Clerk account is linked to this row, and deleting it would leave them
 * signed in to a CRM that no longer knows who they are. Nobody has signed in
 * for most of a chapter being set up, which is when a wrongly imported row
 * actually wants deleting.
 */
export async function removeChapterMember(
  chapterId: string,
  memberId: string,
): Promise<{ ok: true; deleted: boolean } | { ok: false; error: string }> {
  const [row] = await db
    .select({ id: members.id, clerkUserId: members.clerkUserId })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.chapterId, chapterId)))
    .limit(1);

  if (!row) return { ok: false, error: "That member is not in this chapter." };

  if (row.clerkUserId) {
    await db
      .update(members)
      .set({ status: "former" })
      .where(and(eq(members.id, memberId), eq(members.chapterId, chapterId)));
    return { ok: true, deleted: false };
  }

  await db
    .delete(members)
    .where(and(eq(members.id, memberId), eq(members.chapterId, chapterId)));
  return { ok: true, deleted: true };
}

export type ImportSummary = {
  added: number;
  updated: number;
  skipped: number;
};

export type ImportResult =
  | ({ ok: true } & ImportSummary)
  | { ok: false; error: string };

/**
 * A second CSV, over a roster that already has people in it.
 *
 * Matched on email, and an existing member is UPDATED rather than duplicated
 * -- re-uploading a corrected export is the normal way to fix several rows at
 * once, and a run that doubled the roster every time would make the feature
 * unusable. Nobody is removed for being absent from the file: a partial list
 * is far more likely than a deliberate purge, and the roster has a Remove
 * button for the other case.
 */
export async function importChapterMembers(
  chapterId: string,
  csv: string,
): Promise<ImportResult> {
  const parsed = readMemberCsv(csv);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (parsed.rows.length === 0) {
    return { ok: false, error: "There were no rows in that list." };
  }

  const existing = await listChapterMembers(chapterId);
  const byEmail = new Map(existing.map((row) => [row.email.toLowerCase(), row]));

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const row of parsed.rows) {
    const email = row.email.trim().toLowerCase();
    const current = byEmail.get(email);

    // Each row is its own statement: the HTTP driver has no transaction, so
    // a half-finished import is a possibility either way, and this way the
    // rows that worked are in rather than lost.
    if (current) {
      const result = await updateChapterMember(chapterId, current.id, {
        firstName: row.firstName,
        lastName: row.lastName,
        email,
        // A column the file leaves out keeps what is already stored, rather
        // than blanking a phone number somebody typed in by hand.
        company: row.company?.trim() || current.company,
        bniSeat: row.bniSeat?.trim() || current.bniSeat,
        phone: row.phone?.trim() || current.phone,
        powerTeam: row.powerTeam ?? current.powerTeam,
        status: current.status,
      });
      if (result.ok) updated++;
      else skipped++;
      continue;
    }

    const result = await addChapterMember(chapterId, {
      firstName: row.firstName,
      lastName: row.lastName,
      email,
      company: row.company ?? "",
      bniSeat: row.bniSeat ?? "",
      phone: row.phone ?? "",
      powerTeam: row.powerTeam ?? null,
      status: "active",
    });
    if (result.ok) {
      added++;
      byEmail.set(email, {
        id: result.id,
        firstName: row.firstName,
        lastName: row.lastName,
        email,
        company: row.company ?? "",
        bniSeat: row.bniSeat ?? "",
        phone: row.phone ?? "",
        powerTeam: row.powerTeam ?? null,
        status: "active",
        clerkUserId: null,
      });
    } else {
      skipped++;
    }
  }

  return { ok: true, added, updated, skipped };
}
