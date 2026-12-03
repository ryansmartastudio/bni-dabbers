import { and, eq, isNull, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { crmNotes, crmVisitors, crmVisits } from "@/db/schema";
import { emailKey, normaliseText, phoneKey } from "@/lib/workshop/normalise";

/** What the Add-a-visitor sheet sends. */
export type NewWalkIn = {
  name: string;
  company?: string;
  profession?: string;
  email?: string;
  phone?: string;
  visitDate: string;
  visitType: "first_visit" | "repeat_visitor" | "substitute" | "guest";
  invitedBy?: string;
};

export type WalkInResult =
  | { ok: true; data: { id: string } }
  | { ok: false; error: string };

/**
 * Somebody who turned up and is not on the report yet.
 *
 * This exists because the report is weekly and the room is not: a walk-in on
 * Thursday morning would otherwise sit unrated until the following week, by
 * which time the conversation everybody remembers has gone cold.
 *
 * It writes exactly what an import writes -- a person, a visit, a log entry --
 * so a record added by hand and a record that came out of the spreadsheet
 * behave identically from here on, including when next week's upload finds
 * them and adds a second visit rather than a second person.
 */
export async function addWalkIn(args: {
  chapterId: string;
  byMemberId: string | null;
  byName: string;
  visitor: NewWalkIn;
}): Promise<WalkInResult> {
  const input = args.visitor;
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!name) return { ok: false, error: "A name is needed." };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.visitDate)) {
    return { ok: false, error: "Pick the date they visited." };
  }
  // Visiting is something that has happened. A date in the future is a
  // mis-typed year, and it would sort to the top of every list for a decade.
  if (input.visitDate > today()) {
    return { ok: false, error: "That date is in the future." };
  }

  const email = input.email?.trim().slice(0, 160) || null;
  const phone = input.phone?.trim().slice(0, 40) || null;

  // A duplicate is refused rather than merged. Merging is a deliberate act
  // with its own screen, and somebody typing a name into a form has not
  // chosen to fold two histories together.
  const clash = await findSamePerson({
    chapterId: args.chapterId,
    emailKey: emailKey(email),
    phoneKey: phoneKey(phone),
  });
  if (clash) {
    return {
      ok: false,
      error: `${clash.name} is already on the list with that ${clash.on}. Open their record and add the visit there.`,
    };
  }

  const [created] = await db
    .insert(crmVisitors)
    .values({
      chapterId: args.chapterId,
      name,
      firstName: firstWord(name),
      lastName: restOfName(name),
      company: input.company?.trim().slice(0, 120) || null,
      category: input.profession?.trim().slice(0, 120) || null,
      email,
      phone,
      stage: "visited" as const,
      visitedAt: new Date(`${input.visitDate}T12:00:00Z`),
      lastVisitDate: input.visitDate,
      lastVisitType: input.visitType,
      lastInvitedBy: input.invitedBy?.trim().slice(0, 120) || null,
      addedByMemberId: args.byMemberId,
      nameKey: normaliseText(name),
      companyKey: normaliseText(input.company ?? ""),
      phoneKey: phoneKey(phone),
      emailKey: emailKey(email),
    })
    .returning({ id: crmVisitors.id });

  if (!created) return { ok: false, error: "Couldn't add them. Try again." };

  await db
    .insert(crmVisits)
    .values({
      visitorId: created.id,
      visitDate: input.visitDate,
      visitType: input.visitType,
      invitedBy: input.invitedBy?.trim().slice(0, 120) || null,
    })
    .onConflictDoNothing();

  await db.insert(crmNotes).values({
    chapterId: args.chapterId,
    visitorId: created.id,
    authorMemberId: args.byMemberId,
    kind: "system",
    body: `${args.byName || "Somebody"} added this one by hand`,
  });

  return { ok: true, data: { id: created.id } };
}

/** Today where the chapter is, not where the server is. */
function today(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
}

function firstWord(name: string): string {
  return name.split(" ")[0] ?? name;
}

function restOfName(name: string): string {
  return name.split(" ").slice(1).join(" ");
}

/**
 * The same person already on this chapter's list.
 *
 * Email and phone only. A shared name is not a duplicate -- two Dave Joneses
 * is an ordinary Thursday -- and refusing on one would send somebody away
 * with nowhere to put a real visitor.
 */
async function findSamePerson(input: {
  chapterId: string;
  emailKey: string | null;
  phoneKey: string | null;
}): Promise<{ name: string; on: string } | null> {
  const tests = [
    input.emailKey ? { on: "email address", where: eq(crmVisitors.emailKey, input.emailKey) } : null,
    input.phoneKey ? { on: "phone number", where: eq(crmVisitors.phoneKey, input.phoneKey) } : null,
  ].filter((test): test is { on: string; where: SQL } => test !== null);

  for (const test of tests) {
    const [found] = await db
      .select({ name: crmVisitors.name })
      .from(crmVisitors)
      .where(
        and(
          eq(crmVisitors.chapterId, input.chapterId),
          isNull(crmVisitors.archivedAt),
          test.where,
        ),
      )
      .limit(1);
    if (found) return { name: found.name, on: test.on };
  }
  return null;
}

