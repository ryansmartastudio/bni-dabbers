import { phoneKey } from "@/lib/workshop/normalise";

/**
 * BNI Connect's Chapter Visitor Report.
 *
 * The file is offered as ".xls" and is not an .xls. It is Excel 2003
 * SpreadsheetML -- plain XML with a Microsoft namespace -- so every ordinary
 * spreadsheet reader refuses it, which is the first thing anybody discovers
 * and the reason this module exists at all.
 *
 * Two things in that format will quietly ruin a parse, and both are real in
 * the report Harry downloaded on 2 December:
 *
 * 1. COLUMNS ARE SPARSE. A cell carries ss:Index when the columns before it
 *    are empty, and the reader is expected to skip ahead. In Saltline's
 *    report the header row occupies columns 0,1,2,3,5,6,7,9,11,12,14,15,16,
 *    18,19 -- five gaps. Read positionally and Email lands in an address
 *    field and the visit date lands in Postcode, with no error anywhere.
 * 2. THE REAL HEADER IS NINE ROWS DOWN, under a block of metadata. So the
 *    header is found by content -- the row carrying both "First Name" and
 *    "Email" -- rather than by counting.
 *
 * That metadata turns out to be worth keeping rather than skipping. It names
 * the chapter the report was run for and the date range it covers, which is
 * what lets an upload refuse a file belonging to another chapter. Harry runs
 * both chapters' reports from the same screen on the same afternoon, and
 * every other way this app has leaked between chapters started with
 * something that had no way of knowing which chapter it was.
 *
 * Addresses are parsed and thrown away. They are in the file, they are not
 * ours to keep, and the brief says not to store them.
 */

export type ReportVisitorType =
  | "first_visit"
  | "repeat_visitor"
  | "substitute"
  | "guest";

export type ReportVisitor = {
  firstName: string;
  lastName: string;
  company: string;
  profession: string;
  email: string;
  /** As written in the report, for display. */
  phone: string;
  /**
   * The matching key, from the SAME normaliser the workshop and the existing
   * pipeline already use. The brief asks for "+44" form; what actually
   * matters is that both sides of a comparison agree, and 221 visitors are
   * already keyed the other way.
   */
  phoneKey: string | null;
  /** ISO date, no time. The report gives midnight in local time. */
  visitDate: string;
  invitedBy: string;
  visitorType: ReportVisitorType;
};

export type VisitorReport = {
  /** The chapter the report was run for, if the file says. */
  chapterName: string | null;
  /** The window the report covers, if the file says. */
  from: string | null;
  to: string | null;
  visitors: ReportVisitor[];
  /** Rows with no usable name or no usable date. */
  skipped: number;
};

export type ReportResult =
  | { ok: true; report: VisitorReport }
  | { ok: false; error: string };

/* ---------------------------------------------------------------- XML --- */

const ROW_RE = /<(?:ss:)?Row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:ss:)?Row>)/g;
const CELL_RE = /<(?:ss:)?Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:ss:)?Cell>)/g;
const DATA_RE = /<(?:ss:)?Data\b[^>]*>([\s\S]*?)<\/(?:ss:)?Data>/;
const INDEX_RE = /\bss:Index="(\d+)"/;

/**
 * Entities, and any markup inside a cell.
 *
 * SpreadsheetML may put rich text inside Data as html: elements, so the tags
 * are stripped rather than trusted to be absent.
 */
function decode(value: string): string {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/**
 * Every row as a dense array, gaps filled in.
 *
 * Densifying here rather than carrying sparse maps around is the whole
 * defence against ss:Index: after this, column 5 is column 5 for everybody
 * downstream, and no later code has to remember.
 */
function readSpreadsheetMl(xml: string): string[][] {
  const rows: string[][] = [];

  for (const rowMatch of xml.matchAll(ROW_RE)) {
    const body = rowMatch[2] ?? "";
    const cells: string[] = [];
    let column = 0;

    for (const cellMatch of body.matchAll(CELL_RE)) {
      const attrs = cellMatch[1] ?? "";
      const index = INDEX_RE.exec(attrs);
      // ss:Index is 1-based and means "this cell is actually column N".
      if (index) column = Number(index[1]) - 1;

      while (cells.length < column) cells.push("");

      const data = DATA_RE.exec(cellMatch[2] ?? "");
      cells[column] = data ? decode(data[1] ?? "") : "";
      column += 1;
    }

    rows.push(cells);
  }

  return rows;
}

/* ---------------------------------------------------------------- CSV --- */

/** Quoted fields, doubled quotes, commas and newlines inside them. */
function readDelimited(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ",") { row.push(field); field = ""; continue; }
    if (ch === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows.map((cells) => cells.map((cell) => cell.trim()));
}

/* ------------------------------------------------------------- fields --- */

/** Headers are matched on letters and digits only, so spacing never matters. */
function headerKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const FIELDS = {
  firstName: ["firstname", "first", "forename"],
  lastName: ["lastname", "last", "surname"],
  company: ["company", "companyname", "business", "businessname"],
  profession: ["profession", "classification", "category", "trade"],
  email: ["email", "emailaddress", "e-mail"],
  phone: ["phone", "phonenumber", "mobile", "mobilenumber", "telephone", "tel"],
  visitDate: ["visitdate", "dateofvisit", "date", "visited"],
  invitedBy: ["invitedby", "invitedbyname", "host", "invitedbymember"],
  visitorType: ["visitortype", "type", "typeofvisitor"],
} as const;

type FieldName = keyof typeof FIELDS;

function mapHeaders(header: string[]): Partial<Record<FieldName, number>> {
  const found: Partial<Record<FieldName, number>> = {};
  header.forEach((cell, index) => {
    const key = headerKey(cell);
    if (!key) return;
    for (const [field, aliases] of Object.entries(FIELDS) as [FieldName, readonly string[]][]) {
      // First match wins, so a later "Date" column cannot steal "Visit Date".
      if (found[field] === undefined && (aliases as readonly string[]).includes(key)) {
        found[field] = index;
      }
    }
  });
  return found;
}

const TYPES: Record<string, ReportVisitorType> = {
  firstvisit: "first_visit",
  first: "first_visit",
  newvisitor: "first_visit",
  repeatvisitor: "repeat_visitor",
  repeat: "repeat_visitor",
  substitute: "substitute",
  sub: "substitute",
  guest: "guest",
  visitor: "first_visit",
};

/** Anything unrecognised is treated as a guest: out of the process, not in. */
export function visitorTypeFrom(label: string): ReportVisitorType {
  return TYPES[headerKey(label)] ?? "guest";
}

/**
 * The date, with the time thrown away.
 *
 * The report writes midnight local time as an ISO string. A CSV saved by
 * hand may well be dd/mm/yyyy instead, which is worth accepting rather than
 * refusing -- but never parsed with `new Date()`, which reads 03/12/2026 as
 * the third of December in Britain and the twelfth of March in America.
 */
export function visitDateFrom(value: string): string | null {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const uk = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (uk) {
    const [, d, m, y] = uk;
    return `${y}-${m!.padStart(2, "0")}-${d!.padStart(2, "0")}`;
  }
  return null;
}

/** 07909530045 -> 447909530045, which is what a wa.me link wants. */
export function whatsAppNumber(phone: string): string | null {
  const key = phoneKey(phone);
  if (!key) return null;
  return key.startsWith("0") ? `44${key.slice(1)}` : key;
}

/* ------------------------------------------------------------ metadata --- */

/**
 * A labelled value out of the block above the header.
 *
 * The report writes these two ways in the same file: "Chapter:" with the
 * value further along the same row, and "Chapter" with the value directly
 * underneath. Both are handled, because both are there.
 */
function labelled(rows: string[][], headerRow: number, label: string): string | null {
  const wanted = headerKey(label);
  for (let r = 0; r < headerRow; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (headerKey(row[c] ?? "") !== wanted) continue;

      const right = row.slice(c + 1).find((cell) => cell.trim() !== "");
      if (right) return right.trim();

      const below = (rows[r + 1] ?? [])[c];
      if (below && below.trim() !== "") return below.trim();
    }
  }
  return null;
}

/* --------------------------------------------------------------- parse --- */

export function parseVisitorReport(text: string): ReportResult {
  const looksLikeXml = text.trimStart().startsWith("<");
  const rows = looksLikeXml ? readSpreadsheetMl(text) : readDelimited(text);

  if (rows.length === 0) {
    return { ok: false, error: "That file has nothing in it." };
  }

  // By content, never by counting: the metadata block is nine rows today and
  // nobody has promised it will stay nine.
  const headerRow = rows.findIndex((row) => {
    const keys = row.map(headerKey);
    return keys.includes("firstname") && keys.includes("email");
  });

  if (headerRow === -1) {
    return {
      ok: false,
      error:
        "That doesn't look like a Chapter Visitor Report — no row in it has both a First Name and an Email column.",
    };
  }

  const columns = mapHeaders(rows[headerRow] ?? []);
  const missing = (["firstName", "lastName", "visitDate"] as FieldName[]).filter(
    (field) => columns[field] === undefined,
  );
  if (missing.length > 0) {
    return {
      ok: false,
      error: `That report is missing a column this needs: ${missing.join(", ")}.`,
    };
  }

  const at = (row: string[], field: FieldName): string => {
    const index = columns[field];
    return index === undefined ? "" : (row[index] ?? "").trim();
  };

  const visitors: ReportVisitor[] = [];
  let skipped = 0;

  for (const row of rows.slice(headerRow + 1)) {
    const firstName = at(row, "firstName");
    const lastName = at(row, "lastName");
    const visitDate = visitDateFrom(at(row, "visitDate"));

    // A name and a date are what make a visit. Without both there is nothing
    // to file, and BNI Connect pads the sheet with blank rows.
    if (!firstName || !visitDate) {
      if (row.some((cell) => cell.trim() !== "")) skipped++;
      continue;
    }

    const phone = at(row, "phone");
    visitors.push({
      firstName,
      lastName,
      company: at(row, "company"),
      profession: at(row, "profession"),
      email: at(row, "email").toLowerCase(),
      phone,
      phoneKey: phoneKey(phone),
      visitDate,
      invitedBy: at(row, "invitedBy"),
      visitorType: visitorTypeFrom(at(row, "visitorType")),
    });
  }

  return {
    ok: true,
    report: {
      chapterName: labelled(rows, headerRow, "chapter"),
      from: visitDateFrom(labelled(rows, headerRow, "from") ?? ""),
      to: visitDateFrom(labelled(rows, headerRow, "to") ?? ""),
      visitors,
      skipped,
    },
  };
}

/**
 * Is this report the one this chapter should be uploading?
 *
 * Compared loosely, because the report writes "Saltline BNI (Congleton Mid
 * Morning)" where the chapter calls itself "BNI Saltline". The test is
 * whether the chapter's own distinguishing word appears in the report's
 * name -- "saltline" in this case -- which is enough to catch the mistake
 * worth catching: the other chapter's file.
 *
 * Returns null when the report does not say, which is not a reason to refuse
 * it. An older export, or a hand-made CSV, has no metadata block.
 */
export function reportMatchesChapter(
  reportChapterName: string | null,
  chapterName: string,
): boolean | null {
  if (!reportChapterName) return null;

  const words = chapterName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && word !== "bni");
  if (words.length === 0) return null;

  const haystack = reportChapterName.toLowerCase();
  return words.some((word) => haystack.includes(word));
}
