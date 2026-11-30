import { auth, clerkClient } from "@clerk/nextjs/server";
import { eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { platformAdmins } from "@/db/schema";

/**
 * Who may create and manage chapters.
 *
 * The third kind of admin here, and the one with the most reach, so it is
 * deliberately the narrowest:
 *
 *   platform admin   creates chapters. Sees every chapter's name and size.
 *   site admin       runs this chapter's marketing site.
 *   chapter admin    sees their own chapter's CRM reports.
 *
 * Matched on a CLERK-VERIFIED email address. The table can name somebody
 * before they have ever signed in -- which is how Harry gets access without
 * anybody minting him a credential -- and Clerk is what proves the address is
 * actually theirs. Exactly the reasoning behind the CRM's member allowlist,
 * and it rests on the same thing: that verification is real.
 *
 * Nothing here trusts a role claim. Clerk's `role` is a single flat string
 * with no chapter and no platform dimension, so an admin of any chapter would
 * otherwise walk straight in.
 */

/** Every address Clerk has verified for this user. */
async function verifiedEmails(userId: string): Promise<string[]> {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  return user.emailAddresses
    .filter((address) => address.verification?.status === "verified")
    .map((address) => address.emailAddress.trim().toLowerCase())
    .filter(Boolean);
}

const matchAdmin = cache(async (emails: string[]) => {
  if (emails.length === 0) return null;
  const [row] = await db
    .select({ id: platformAdmins.id, email: platformAdmins.email })
    .from(platformAdmins)
    .where(inArray(platformAdmins.email, emails))
    .limit(1);
  return row ?? null;
});

export type PlatformAdmin = { id: string; email: string; userId: string };

export async function getPlatformAdmin(): Promise<PlatformAdmin | null> {
  const { userId } = await auth();
  if (!userId) return null;

  let emails: string[];
  try {
    emails = await verifiedEmails(userId);
  } catch {
    // Clerk unreachable. Denying is the only safe answer for the one role
    // that can create chapters and read every chapter's figures.
    return null;
  }

  const row = await matchAdmin(emails);
  if (!row) return null;

  // Remember who they turned out to be, so the list can show it. Failing
  // here must not fail the sign-in.
  if (row.id) {
    await db
      .update(platformAdmins)
      .set({ clerkUserId: userId })
      .where(eq(platformAdmins.id, row.id))
      .catch(() => undefined);
  }

  return { id: row.id, email: row.email, userId };
}

export async function isPlatformAdmin(): Promise<boolean> {
  return (await getPlatformAdmin()) !== null;
}

/**
 * A 404, not a redirect.
 *
 * Two reasons, and the second one bites. Somebody who is not a platform admin
 * should not learn that this area exists, and a redirect tells them it does.
 *
 * More practically: on the product domain the root IS this area, so the
 * redirect to "/" this used to do sent a signed-in member who is not a
 * platform admin straight back to the page that rejected them, forever. The
 * comment here always said 404; the code did not.
 */
export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) notFound();
  return admin;
}
