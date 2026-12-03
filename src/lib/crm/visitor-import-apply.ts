import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { crmNotes, crmVisitors, crmVisits } from "@/db/schema";
import { getChapterSettingsFor } from "@/lib/settings";
import {
  planVisitorImport,
  shouldMarkVisited,
  summariseImport,
  type ExistingVisitor,
  type ImportPlan,
} from "@/lib/crm/visitor-import";
import {
  parseVisitorReport,
  reportMatchesChapter,
  type ReportVisitor,
} from "@/lib/crm/visitor-report";
import { emailKey, normaliseText } from "@/lib/workshop/normalise";

/**
 * Turning a visitor report into records.
 *
 * The decisions are all made next door in visitor-import.ts, against plain
 * data. This only writes what that decided, which is deliberate: the rules
 * can then be run over the real file and the real records as often as
 * anybody likes without a database being touched, and the part that CAN do
 * damage is small enough to read in one sitting.
 *
 * There is no transaction -- the Neon HTTP driver has none -- so the order
 * matters. People are written first and their visits second, because a visit
 * with nobody attached is unreachable while a person with a missing visit is
 * simply picked up by the next upload. Nothing here deletes or overwrites a
 * field somebody typed.
 */

export type ImportResult =
  | { ok: true; plan: ImportPlan; summary: string }
  | { ok: false; error: string };

/** What the planner needs, read for one chapter. */
async function existingVisitors(chapterId: string): Promise<ExistingVisitor[]> {
  const rows = await db
    .select({
      id: crmVisitors.id,
      nameKey: crmVisitors.nameKey,
      emailKey: crmVisitors.emailKey,
      phoneKey: crmVisitors.phoneKey,
      stage: crmVisitors.stage,
      rating: crmVisitors.rating,
      followUpStage: crmVisitors.followUpStage,
      createdAt: crmVisitors.createdAt,
    })
    .from(crmVisitors)
    .where(
      and(eq(crmVisitors.chapterId, chapterId), isNull(crmVisitors.archivedAt)),
    );

  if (rows.length === 0) return [];

  // Their visits, in one more query rather than one per visitor.
  const visits = await db
    .select({ visitorId: crmVisits.visitorId, visitDate: crmVisits.visitDate })
    .from(crmVisits)
    .where(inArray(crmVisits.visitorId, rows.map((row) => row.id)));

  const byVisitor = new Map<string, string[]>();
  for (const visit of visits) {
    const dates = byVisitor.get(visit.visitorId) ?? [];
    dates.push(visit.visitDate);
    byVisitor.set(visit.visitorId, dates);
  }

  return rows.map((row) => ({
    ...row,
    visitDates: byVisitor.get(row.id) ?? [],
    createdAt: row.createdAt.toISOString(),
  }));
}

function fullName(visitor: ReportVisitor): string {
  return `${visitor.firstName} ${visitor.lastName}`.trim();
}

/**
 * Read a report and write what it says, for one chapter.
 *
 * The chapter is the caller's, never the file's. The file's own idea of
 * which chapter it belongs to is used only to REFUSE it: Harry downloads
 * both chapters' reports from the same screen on the same afternoon, and
 * uploading Dabbers' file into Saltline would not look like a mistake
 * afterwards -- it would look like twenty-two new visitors.
 */
export async function importVisitorReport(input: {
  chapterId: string;
  fileText: string;
  byMemberId: string | null;
}): Promise<ImportResult> {
  const parsed = parseVisitorReport(input.fileText);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const settings = await getChapterSettingsFor(input.chapterId);
  const belongs = reportMatchesChapter(
    parsed.report.chapterName,
    settings.chapterName,
  );
  if (belongs === false) {
    return {
      ok: false,
      error: `That report is for ${parsed.report.chapterName}, not ${settings.chapterName}. Nothing has been imported.`,
    };
  }

  if (parsed.report.visitors.length === 0) {
    return { ok: false, error: "There are no visitors in that report." };
  }

  const plan = planVisitorImport(
    parsed.report.visitors,
    await existingVisitors(input.chapterId),
  );

  await applyPlan(input.chapterId, plan, input.byMemberId);
  return { ok: true, plan, summary: summariseImport(plan) };
}

async function applyPlan(
  chapterId: string,
  plan: ImportPlan,
  byMemberId: string | null,
): Promise<void> {
  const idByEntry = new Map<number, string>();

  // 1. The people nobody had. One insert, so twenty-two rows is one round
  //    trip rather than twenty-two, and `returning` comes back in order.
  const added = plan.entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.outcome === "added");

  if (added.length > 0) {
    const created = await db
      .insert(crmVisitors)
      .values(
        added.map(({ entry }) => {
          const v = entry.visitor;
          return {
            chapterId,
            name: fullName(v),
            firstName: v.firstName,
            lastName: v.lastName,
            company: v.company || null,
            // The report calls it Profession; this column has always held
            // the same idea under the name the workshop gave it.
            category: v.profession || null,
            email: v.email || null,
            phone: v.phone || null,
            // They demonstrably visited, so that is where the pipeline
            // starts them, not at "to invite".
            stage: "visited" as const,
            visitedAt: new Date(`${v.visitDate}T12:00:00Z`),
            lastVisitDate: v.visitDate,
            lastVisitType: v.visitorType,
            lastInvitedBy: v.invitedBy || null,
            addedByMemberId: byMemberId,
            nameKey: normaliseText(fullName(v)),
            companyKey: normaliseText(v.company),
            phoneKey: v.phoneKey,
            emailKey: emailKey(v.email),
          };
        }),
      )
      .returning({ id: crmVisitors.id });

    added.forEach(({ index }, position) => {
      const id = created[position]?.id;
      if (id) idByEntry.set(index, id);
    });
  }

  // 2. Every entry now points at a real row.
  const resolve = (entryIndex: number): string | null => {
    const entry = plan.entries[entryIndex];
    if (!entry) return null;
    return entry.target.kind === "existing"
      ? entry.target.id
      : (idByEntry.get(entry.target.byEntry) ?? null);
  };

  // 3. The visits. onConflictDoNothing is the second line of defence behind
  //    the planner: the unique index on (visitor, date) is what makes a
  //    re-upload harmless even if the plan were somehow built from a stale
  //    read.
  const visits = plan.entries
    .map((entry, index) => ({ entry, id: resolve(index) }))
    .filter(({ entry, id }) => id !== null && entry.outcome !== "unchanged")
    .map(({ entry, id }) => ({
      visitorId: id!,
      visitDate: entry.visitor.visitDate,
      visitType: entry.visitor.visitorType,
      invitedBy: entry.visitor.invitedBy || null,
    }));

  if (visits.length > 0) {
    await db.insert(crmVisits).values(visits).onConflictDoNothing();
  }

  // 4. The people who were already there and have moved on. Only those whose
  //    newest visit changed: an older visit arriving late changes their
  //    history and not their headline.
  const notes: { visitorId: string; kind: "visit_added"; body: string }[] = [];

  for (const [index, entry] of plan.entries.entries()) {
    const id = resolve(index);
    if (!id) continue;

    if (entry.outcome === "visit_added" && entry.target.kind === "existing") {
      if (entry.becomesLatest) {
        const [current] = await db
          .select({ stage: crmVisitors.stage })
          .from(crmVisitors)
          .where(eq(crmVisitors.id, id))
          .limit(1);

        await db
          .update(crmVisitors)
          .set({
            lastVisitDate: entry.visitor.visitDate,
            lastVisitType: entry.visitor.visitorType,
            lastInvitedBy: entry.visitor.invitedBy || null,
            visitedAt: new Date(`${entry.visitor.visitDate}T12:00:00Z`),
            // Someone sitting in "invited" who has now turned up should not
            // still read "invited". A conclusion already reached is left.
            ...(current && shouldMarkVisited(current.stage)
              ? { stage: "visited" as const }
              : {}),
            // Visiting again puts them back in the queue to be re-rated,
            // unless they are already being worked on the board.
            ...(entry.backToRate
              ? { rating: null, ratedAt: null, ratedByMemberId: null }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(crmVisitors.id, id));
      }
    }

    if (entry.outcome !== "unchanged") {
      notes.push({
        visitorId: id,
        kind: "visit_added",
        body:
          `${entry.visitor.visitDate}: ${entry.visitor.visitorType.replace(/_/g, " ")}` +
          (entry.visitor.invitedBy ? `, invited by ${entry.visitor.invitedBy}` : "") +
          (entry.possibleDuplicate ? ". Possible duplicate of an existing record." : "") +
          (entry.backToRate ? ". Rating cleared, ready to be rated again." : ""),
      });
    }
  }

  // 5. The log, last, because it is the least important thing to survive a
  //    half-finished run.
  if (notes.length > 0) {
    await db.insert(crmNotes).values(
      notes.map((note) => ({
        chapterId,
        visitorId: note.visitorId,
        authorMemberId: byMemberId,
        kind: note.kind,
        body: note.body,
      })),
    );
  }
}

/** The chapter a report says it is for, without importing anything. */
export async function describeVisitorReport(fileText: string): Promise<{
  chapterName: string | null;
  rows: number;
} | null> {
  const parsed = parseVisitorReport(fileText);
  if (!parsed.ok) return null;
  return {
    chapterName: parsed.report.chapterName,
    rows: parsed.report.visitors.length,
  };
}

/** Used by the tests to prove a chapter's own records were left alone. */
export async function countVisitors(chapterId: string): Promise<number> {
  const rows = await db
    .select({ id: crmVisitors.id })
    .from(crmVisitors)
    .where(eq(crmVisitors.chapterId, chapterId));
  return rows.length;
}
