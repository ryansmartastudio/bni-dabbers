import { createHash, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { chapters } from "@/db/schema";
import { getSiteChapterId } from "@/lib/chapters";

/**
 * Admin access to the workshop is a secret path segment, not Clerk: Harry and
 * Matt run the session from their own phones and have no accounts on this app.
 *
 * It used to be ONE value in the environment, shared by every chapter. That
 * secret drove the board, exported the contacts and reached a delete that
 * spanned every chapter, and there was no way to take it back from one
 * chapter without taking it from all of them. It is per chapter now, and the
 * answer to "is this secret valid" has to be "valid for whom".
 *
 * Only the sha256 is stored. The secret travels in a URL path and gets pasted
 * into messages, so the database should not be a second place it can leak
 * from -- the same reasoning as the reminder tokens.
 *
 * Every server action re-checks it. Actions are POST endpoints that anyone
 * can call, so guarding only the page would guard nothing.
 */

const MIN_SECRET_LENGTH = 16;

export function hashAdminSecret(secret: string): string {
  return createHash("sha256").update(secret.trim(), "utf8").digest("hex");
}

/**
 * The old environment secret.
 *
 * Still accepted, but ONLY for the chapter this deployment's site belongs to,
 * and only while that chapter has no secret of its own. That keeps the
 * bookmarked admin link and the printed QR poster working through this
 * change; setting a secret for the chapter retires it, and so does removing
 * the variable.
 */
function environmentSecret(): string | null {
  const secret = process.env.WORKSHOP_ADMIN_SECRET?.trim();
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

/** @deprecated Only for reporting setup state; it says nothing about a chapter. */
export function getAdminSecret(): string | null {
  return environmentSecret();
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  // timingSafeEqual throws on a length mismatch, and the length itself is not
  // worth protecting here.
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function isValidAdminSecretFor(
  chapterId: string,
  candidate: string | undefined | null,
): Promise<boolean> {
  if (!candidate || candidate.trim().length < MIN_SECRET_LENGTH) return false;

  const [chapter] = await db
    .select({ hash: chapters.workshopAdminSecretHash })
    .from(chapters)
    .where(eq(chapters.id, chapterId))
    .limit(1);
  if (!chapter) return false;

  if (chapter.hash) {
    return constantTimeEqual(hashAdminSecret(candidate), chapter.hash);
  }

  // No secret of its own. Only the site's own chapter may fall back to the
  // environment; for anybody else a missing secret means no access, not
  // access with somebody else's key.
  const legacy = environmentSecret();
  if (!legacy) return false;
  if (chapterId !== (await getSiteChapterId())) return false;
  return constantTimeEqual(candidate.trim(), legacy);
}

export class AdminDenied extends Error {
  constructor() {
    super("Not authorised");
    this.name = "AdminDenied";
  }
}

export async function requireAdminSecretFor(
  chapterId: string,
  candidate: string,
): Promise<void> {
  if (!(await isValidAdminSecretFor(chapterId, candidate))) throw new AdminDenied();
}

/** Stores a chapter's secret as a hash. Returns false if it is too short. */
export async function setWorkshopAdminSecret(
  chapterId: string,
  secret: string,
): Promise<boolean> {
  if (secret.trim().length < MIN_SECRET_LENGTH) return false;
  await db
    .update(chapters)
    .set({ workshopAdminSecretHash: hashAdminSecret(secret) })
    .where(eq(chapters.id, chapterId));
  return true;
}
