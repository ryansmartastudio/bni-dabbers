import { MAX_IMPORT_ROWS, headerKey, parseCsv } from "@/lib/crm/csv";
import { isTeamId } from "@/lib/workshop/config";
import type { NewMember } from "@/lib/platform/create-chapter";

/**
 * A chapter's members, pasted or uploaded.
 *
 * Reuses the CSV parser already written for the visitor import -- the one
 * that handles quoted fields, embedded commas and newlines, CRLF and a BOM,
 * because a list exported from Excel has all of them. Only the columns and
 * the insert differ; the parsing was the hard part and it is already done.
 */

const COLUMNS = [
  { key: "firstName", labels: ["first name", "first", "forename", "firstname"] },
  { key: "lastName", labels: ["last name", "last", "surname", "lastname"] },
  { key: "email", labels: ["email", "email address", "e-mail"] },
  { key: "company", labels: ["company", "business", "company name"] },
  { key: "bniSeat", labels: ["seat", "category", "bni seat", "trade"] },
  { key: "phone", labels: ["phone", "mobile", "telephone", "phone number"] },
  { key: "powerTeam", labels: ["power team", "team", "powerteam"] },
] as const;

type ColumnKey = (typeof COLUMNS)[number]["key"];

export type MemberCsvResult =
  | { ok: true; rows: NewMember[] }
  | { ok: false; error: string };

/** A full name in one column, which is how most chapter lists arrive. */
function splitName(value: string): { firstName: string; lastName: string } {
  const parts = value.trim().split(/\s+/);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return {
    firstName: parts.slice(0, -1).join(" "),
    lastName: parts[parts.length - 1]!,
  };
}

export function readMemberCsv(input: string): MemberCsvResult {
  const text = input.trim();
  if (text === "") return { ok: true, rows: [] };

  const table = parseCsv(text);
  if (table.length === 0) return { ok: true, rows: [] };

  const header = table[0]!.map(headerKey);
  const index = new Map<ColumnKey, number>();
  let nameColumn = -1;

  header.forEach((cell, position) => {
    if (cell === "name" || cell === "full name" || cell === "member") {
      nameColumn = position;
      return;
    }
    for (const column of COLUMNS) {
      if ((column.labels as readonly string[]).includes(cell)) {
        if (!index.has(column.key)) index.set(column.key, position);
        return;
      }
    }
  });

  const hasName = index.has("firstName") || nameColumn >= 0;
  if (!hasName || !index.has("email")) {
    return {
      ok: false,
      error:
        "The list needs at least a name column and an email column. A header row of “Name, Email, Company, Seat” works.",
    };
  }

  const body = table.slice(1).filter((row) => row.some((cell) => cell.trim() !== ""));
  if (body.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      error: `That is ${body.length} rows. ${MAX_IMPORT_ROWS} at a time is the limit.`,
    };
  }

  const rows: NewMember[] = [];
  const problems: string[] = [];

  body.forEach((row, position) => {
    const cell = (key: ColumnKey): string => {
      const at = index.get(key);
      return at === undefined ? "" : (row[at] ?? "").trim();
    };

    let firstName = cell("firstName");
    let lastName = cell("lastName");
    if (!firstName && nameColumn >= 0) {
      const split = splitName(row[nameColumn] ?? "");
      firstName = split.firstName;
      lastName = split.lastName;
    }

    const email = cell("email").toLowerCase();
    if (!firstName || !email) {
      // Named by line number, because "row 14" is findable in a spreadsheet
      // and "one of your rows" is not.
      problems.push(`Row ${position + 2} is missing a name or an email.`);
      return;
    }
    if (!email.includes("@")) {
      problems.push(`Row ${position + 2}: "${email}" is not an email address.`);
      return;
    }

    const powerTeam = cell("powerTeam").toLowerCase();
    rows.push({
      firstName,
      lastName,
      email,
      company: cell("company"),
      bniSeat: cell("bniSeat"),
      phone: cell("phone"),
      powerTeam: isTeamId(powerTeam) ? powerTeam : undefined,
    });
  });

  if (problems.length > 0) {
    return { ok: false, error: problems.slice(0, 5).join(" ") };
  }

  return { ok: true, rows };
}

/** The header a chapter can be handed to fill in. */
export function memberCsvTemplate(): string {
  return "Name,Email,Company,Seat,Phone,Power team\n";
}
