import { eq } from "drizzle-orm";
import { db } from "@/db";
import { chapters, members } from "@/db/schema";
import { chapterSlugProblem } from "@/lib/chapter-host";
import { fractionProblem } from "@/lib/platform/rates";
import { createChapterSettings } from "@/lib/settings";
import { setWorkshopAdminSecret } from "@/lib/workshop/admin";
import { createChapterSeats } from "@/lib/workshop/seats";
import { isTeamId, type TeamId } from "@/lib/workshop/config";
import { slugifyMemberName } from "@/lib/members";

/**
 * Creating a chapter.
 *
 * This writes up to five things -- the chapter, its settings, its twenty
 * seats, its members and its workshop admin secret -- and it CANNOT be a
 * transaction, because the Neon HTTP driver has none.
 *
 * Only the first two are compulsory. A chapter can be created as a CRM and
 * nothing else, with nobody in it yet, which is what launching one actually
 * looks like: the address and the pipeline come first, the list of members
 * follows, and the workshop may never follow at all.
 *
 * So it is built to be safe without one. Everything hangs off the chapter row
 * by a cascading foreign key, which means a failure anywhere after the first
 * insert is undone completely by deleting that one row. The alternative --
 * leaving a half-built chapter in the list for somebody to find later and
 * wonder about -- is worse than failing cleanly.
 */

export type NewMember = {
  firstName: string;
  lastName: string;
  email: string;
  company?: string;
  bniSeat?: string;
  phone?: string;
  powerTeam?: string;
};

export type NewChapter = {
  name: string;
  slug: string;
  venueName: string;
  venueAddress: string;
  meetingDay: string;
  meetingStart: string;
  meetingEnd: string;
  websiteUrl?: string;
  chapterLogoUrl?: string | null;
  /** The twenty seat names, in team order. Falls back to the template. */
  seats?: Array<{ teamId: TeamId; seatIndex: number; name: string }>;
  members?: NewMember[];
  /**
   * Whether they are running the visitor workshop as well as the CRM.
   *
   * A chapter being launched wants the CRM first and the workshop weeks
   * later, if at all, so this exists to let the setup stop at the half they
   * actually need. False skips only the admin secret: there is no workshop
   * to administer until somebody generates one, and the chapter page can do
   * that whenever they are ready.
   *
   * It deliberately does NOT skip the seats. `getChapterTeams` falls back to
   * the shipped TEAMS when a chapter has none of its own, so a chapter
   * created without seats would quietly show Dabbers' twenty on its pipeline
   * map -- the exact "right for one chapter, silently wrong for the rest"
   * failure this app keeps having. Its own rows, editable and visibly
   * its own, are the lesser evil, and the form says so.
   */
  workshopEnabled?: boolean;
  /**
   * Whether they run the workshop with power teams.
   *
   * A small chapter has none to divide, so round one has nothing to divide
   * either: they run one extended round instead.
   */
  powerTeamsEnabled?: boolean;
  /** Open seats grouped under the four headings, or one flat list. */
  seatCategoriesEnabled?: boolean;
  /** Whether the night is scored and the board shows who is ahead. */
  leaderboardEnabled?: boolean;
  /**
   * Whether the night opens by asking the room what it wants in it, which
   * is the one option that changes how many rounds there are.
   */
  categoryRoundEnabled?: boolean;
  /** Typed in, since new chapters do not sync from BNI Connect. */
  tyfcbAmount?: string | null;
  /**
   * The chapter's own PALMS figures. Left out, they fall back to the shipped
   * defaults -- which describe one particular chapter, so a chapter that
   * knows its own numbers should always give them.
   */
  visitorRate?: string | null;
  conversionRate?: string | null;
  referralsGivenPerMember?: string | null;
  referralsReceivedPerMember?: string | null;
};

export type CreateResult =
  | {
      ok: true;
      chapterId: string;
      slug: string;
      /** Null for a CRM-only chapter: there is no workshop to administer. */
      secret: string | null;
      members: number;
    }
  | { ok: false; error: string };

function randomSecret(): string {
  // No look-alike characters: this gets read aloud and typed on a phone.
  const alphabet = "abcdefghijkmnopqrstuvwxyz23456789";
  let out = "";
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
}

export async function createChapter(input: NewChapter): Promise<CreateResult> {
  const name = input.name.trim();
  if (name === "") return { ok: false, error: "Give the chapter a name." };

  // A share of a list cannot be over 100%. Refused at this boundary rather
  // than only in the form, because the form is one caller of several and the
  // mistake this catches reached a projector.
  const badRate =
    fractionProblem(input.visitorRate ?? null, "The visitor rate") ??
    fractionProblem(input.conversionRate ?? null, "The conversion rate");
  if (badRate) return { ok: false, error: badRate };

  const slug = input.slug.trim().toLowerCase();
  const slugError = chapterSlugProblem(slug);
  if (slugError) return { ok: false, error: slugError };

  const existing = await db.query.chapters.findFirst({
    where: eq(chapters.slug, slug),
  });
  if (existing) {
    return { ok: false, error: `There is already a chapter at "${slug}".` };
  }

  const [chapter] = await db
    .insert(chapters)
    .values({ name, slug })
    .returning();
  if (!chapter) return { ok: false, error: "Could not create the chapter." };

  try {
    await createChapterSettings(chapter.id, {
      chapterName: name,
      venueName: input.venueName.trim(),
      venueAddress: input.venueAddress.trim(),
      meetingDay: input.meetingDay.trim(),
      meetingStart: input.meetingStart.trim(),
      meetingEnd: input.meetingEnd.trim(),
      websiteUrl: input.websiteUrl?.trim() || "",
      chapterLogoUrl: input.chapterLogoUrl ?? null,
      powerTeamsEnabled: input.powerTeamsEnabled ?? true,
      seatCategoriesEnabled: input.seatCategoriesEnabled ?? true,
      leaderboardEnabled: input.leaderboardEnabled ?? true,
      // Off unless asked for: it adds a round to the night.
      categoryRoundEnabled: input.categoryRoundEnabled ?? false,
      tyfcbAmount: input.tyfcbAmount ?? null,
      visitorRate: input.visitorRate ?? null,
      conversionRate: input.conversionRate ?? null,
      referralsGivenPerMember: input.referralsGivenPerMember ?? null,
      referralsReceivedPerMember: input.referralsReceivedPerMember ?? null,
      // Nothing to sync from: the figure is typed in, and a blank source URL
      // means the nightly job skips this chapter rather than fetching
      // somebody else's total.
      tyfcbSourceUrl: null,
    });

    // Always, even CRM-only -- see workshopEnabled above.
    await createChapterSeats(chapter.id, input.seats);

    // Nobody has to be added now. A chapter is often created before its list
    // is to hand, and the members can be added or imported on its own page
    // afterwards.
    const written = await addMembers(chapter.id, input.members ?? []);

    const secret = (input.workshopEnabled ?? true) ? randomSecret() : null;
    if (secret) await setWorkshopAdminSecret(chapter.id, secret);

    return { ok: true, chapterId: chapter.id, slug, secret, members: written };
  } catch (error) {
    // Everything cascades from the chapter row, so this undoes all of it.
    await db.delete(chapters).where(eq(chapters.id, chapter.id)).catch(() => undefined);
    return {
      ok: false,
      error:
        error instanceof Error
          ? `Could not finish setting up the chapter: ${error.message}`
          : "Could not finish setting up the chapter.",
    };
  }
}

async function addMembers(chapterId: string, people: NewMember[]): Promise<number> {
  const usable = people.filter(
    (person) => person.firstName.trim() !== "" && person.email.trim() !== "",
  );
  if (usable.length === 0) return 0;

  const seen = new Set<string>();
  const rows = usable.flatMap((person) => {
    const email = person.email.trim().toLowerCase();
    // A duplicate email in a pasted list is a typo, not two people. Taking
    // the first silently is kinder than refusing the whole import.
    if (seen.has(email)) return [];
    seen.add(email);

    const firstName = person.firstName.trim();
    const lastName = person.lastName.trim();
    // Reuses the site's own member-slug rule so a chapter that later gets a
    // directory has URLs in the same shape as this one's.
    const base =
      slugifyMemberName({ firstName, lastName }) ||
      email.replace(/[^a-z0-9]+/g, "-");

    return [
      {
        chapterId,
        firstName,
        lastName,
        email,
        company: person.company?.trim() || "",
        bniSeat: person.bniSeat?.trim() || "",
        // NOT NULL on the table, and a chapter being set up rarely has
        // everybody's number to hand.
        phone: person.phone?.trim() || "",
        status: "active" as const,
        powerTeam: isTeamId(person.powerTeam ?? "") ? person.powerTeam : null,
        slug: `${base}-${Math.random().toString(36).slice(2, 7)}`,
      },
    ];
  });

  if (rows.length === 0) return 0;
  await db.insert(members).values(rows);
  return rows.length;
}
