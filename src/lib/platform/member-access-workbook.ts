import ExcelJS from "exceljs";
import { BNI_RED } from "@/lib/constants";
import {
  invitedWhen,
  ukDate,
  type MemberAccessReport,
} from "@/lib/platform/member-access-report";

/**
 * The same answer as the page, in a spreadsheet.
 *
 * It gets read in a leadership meeting and acted on by somebody with a phone
 * and a list of names, so the workbook is the deliverable rather than a dump
 * of the page: the chasing list is the first sheet, the evidence behind it is
 * the second, and the shape of each chapter is the third.
 *
 * Kept apart from `member-access-report.ts` on purpose. The page needs the
 * figures and not ExcelJS, and this way asking for them does not drag a
 * spreadsheet library into a page render.
 */

const RED = BNI_RED.replace("#", "FF");

function title(sheet: ExcelJS.Worksheet, text: string, across: string): void {
  sheet.addRow([text]);
  sheet.mergeCells(across);
  sheet.getCell(across.split(":")[0]!).font = {
    bold: true, size: 14, color: { argb: RED },
  };
}

function header(
  sheet: ExcelJS.Worksheet,
  labels: string[],
  widths: number[],
): void {
  sheet.addRow(labels);
  const row = sheet.getRow(sheet.rowCount);
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: RED } };
  sheet.columns = widths.map((width) => ({ width }));
}

export function buildMemberAccessWorkbook(
  report: MemberAccessReport,
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "BNI chapter platform";
  workbook.created = new Date(report.generatedAt);

  // ---- 1. The answer to the question ------------------------------------
  const waiting = report.chapters.flatMap((chapter) => chapter.waiting);
  const chase = workbook.addWorksheet("Yet to sign in");
  title(chase, "Members who have never signed in to the CRM", "A1:H1");
  chase.addRow([
    `${waiting.length} of ${report.activeMembers} active members across ${
      report.chapters.length
    } live chapters, as at ${ukDate(report.generatedAt)}.`,
  ]);
  chase.mergeCells("A2:H2");
  chase.getCell("A2").font = { italic: true, color: { argb: "FF5C5752" } };
  chase.addRow([]);
  header(chase,
    ["Chapter", "Name", "Company", "BNI seat", "Email",
     "Welcome email sent", "Answered a reminder", "At a workshop"],
    [18, 24, 26, 22, 30, 20, 20, 16]);
  for (const one of waiting) {
    chase.addRow([
      one.chapterName,
      one.name,
      one.company,
      one.bniSeat,
      one.email,
      invitedWhen(one),
      one.remindersAnswered > 0 ? `Yes (${one.remindersAnswered})` : "No",
      one.atWorkshop ? "Yes" : "No",
    ]);
  }

  // ---- 2. Everybody, with the evidence ----------------------------------
  const all = workbook.addWorksheet("Everyone");
  title(all, "Every member of every live chapter", "A1:P1");
  all.addRow([]);
  header(all,
    ["Chapter", "First name", "Last name", "Company", "BNI seat", "Email",
     "Member status", "Signed in", "Welcome email sent", "Last active",
     "Visitors added", "Visitors rated", "Follow-ups written",
     "Notes typed", "Other entries logged", "Reminders answered"],
    [18, 16, 16, 26, 22, 30, 14, 11, 20, 14, 14, 14, 18, 13, 19, 18]);
  for (const one of report.members) {
    all.addRow([
      one.chapterName,
      one.firstName,
      one.lastName,
      one.company,
      one.bniSeat,
      one.email,
      one.status,
      one.hasAccount ? "Yes" : "No",
      ukDate(one.crmWelcomeSentAt),
      ukDate(one.lastActive),
      one.visitorsAdded,
      one.visitorsRated,
      one.actionsWritten + one.actionsDone,
      // Both get a column because without them a member who has only
      // written notes shows a "last active" date beside four zeroes, which
      // reads as a broken report rather than as somebody doing the work.
      one.notesTyped,
      one.thingsLogged,
      one.remindersAnswered,
    ]);
  }

  // ---- 3. The shape of it, per chapter ----------------------------------
  const summary = workbook.addWorksheet("By chapter");
  title(summary, "Where each chapter stands", "A1:G1");
  summary.addRow([]);
  header(summary,
    ["Chapter", "Active members", "Signed in", "Yet to sign in",
     "Have done something", "Never invited", "% signed in"],
    [22, 16, 12, 16, 22, 16, 13]);
  for (const chapter of report.chapters) {
    summary.addRow([
      chapter.chapterName,
      chapter.activeMembers,
      chapter.signedIn,
      chapter.yetToSignIn,
      chapter.haveDoneSomething,
      chapter.neverInvited,
      chapter.percentSignedIn === null ? "—" : `${chapter.percentSignedIn}%`,
    ]);
  }

  return workbook;
}

/** The filename the download arrives as, dated so two of them do not collide. */
export function memberAccessFilename(report: MemberAccessReport): string {
  return `crm-access-${report.generatedAt.slice(0, 10)}.xlsx`;
}
