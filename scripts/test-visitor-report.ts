/**
 * Reading BNI Connect's Chapter Visitor Report.
 *
 * The whole risk in this file is silent. SpreadsheetML columns are sparse --
 * a cell carries ss:Index and the reader is meant to skip ahead -- so a
 * parser that reads positionally does not crash, it just puts the email
 * address into an address field and the visit date into Postcode, and
 * everything downstream looks plausible and is wrong.
 *
 * So most of what is checked here is not "did it parse" but "did each value
 * land in the field it belongs to", asserted against a fixture whose gaps
 * are copied from the real export.
 *
 * The fixture has invented people in it. Pass a path to a genuine export as
 * the first argument and it will be summarised as well, without printing
 * anybody's details:
 *
 *   npm run test:visitor-report -- ~/Downloads/chapter-visitor-report.xls
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseVisitorReport,
  reportMatchesChapter,
  visitDateFrom,
  visitorTypeFrom,
  whatsAppNumber,
} from "../src/lib/crm/visitor-report";
import { phoneKey } from "../src/lib/workshop/normalise";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

const fixture = readFileSync(
  join(process.cwd(), "scripts/fixtures/visitor-report-sample.xml"),
  "utf8",
);

function main() {
  console.log("Reading the report");
  const result = parseVisitorReport(fixture);
  if (!result.ok) {
    check("the fixture parses", false, result.error);
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(1);
  }
  const { report } = result;
  check("the fixture parses", true);
  check("it finds the five real rows and skips the orphan",
    report.visitors.length === 5 && report.skipped === 1,
    `${report.visitors.length} visitors, ${report.skipped} skipped`);

  // The header is nine rows down, under a metadata block nobody has promised
  // will stay nine rows.
  const first = report.visitors[0]!;
  console.log("\nEvery value in the field it belongs to");
  check("the name is the name", first.firstName === "Ann" && first.lastName === "O'Brien",
    `${first.firstName} / ${first.lastName}`);
  // These two are the ones a positional reader gets wrong: email sits after a
  // skipped column, and the visit date sits between Country and Invited By.
  check("the email is an email, not an address line",
    first.email === "ann@example.co.uk", first.email);
  check("the visit date is a date, not a postcode",
    first.visitDate === "2026-09-09", first.visitDate);
  check("the company is the company", first.company === "Brien & Co", first.company);
  check("the profession is the profession", first.profession === "Roofer", first.profession);
  check("invited by is a person", first.invitedBy === "Charlotte Thomasson", first.invitedBy);
  check("no address field survives anywhere",
    !JSON.stringify(report.visitors).includes("Test Street"));

  console.log("\nThings the file does to be awkward");
  check("XML entities come back as characters",
    first.lastName === "O'Brien" && first.company.includes("&"));
  check("an email is lower-cased on the way in", first.email === first.email.toLowerCase());
  check("a row with a name but no email or phone still counts",
    report.visitors.some((v) => v.firstName === "Eve" && v.email === "" && v.phone === ""));
  check("a row with no name at all does not",
    !report.visitors.some((v) => v.firstName === ""));

  console.log("\nPhone numbers, matched the way the other 221 already are");
  const ann = report.visitors.find((v) => v.firstName === "Ann")!;
  const ben = report.visitors.find((v) => v.firstName === "Ben")!;
  // The brief asks for "+44" form. What matters more is agreeing with the
  // key every existing visitor was deduped on, which is the 0 form.
  check("0 and +44 land on the same key",
    ann.phoneKey === "07700900111" && ben.phoneKey === "07700900222",
    `${ann.phoneKey} / ${ben.phoneKey}`);
  check("and that key is the one the rest of the app uses",
    ann.phoneKey === phoneKey("07700 900111"));
  check("the display number is left as it was typed", ann.phone === "07700 900111");
  // wa.me wants the international form with no plus.
  check("WhatsApp gets 44, not 0", whatsAppNumber("07700 900111") === "447700900111",
    String(whatsAppNumber("07700 900111")));
  check("and nothing at all from nothing", whatsAppNumber("") === null);

  console.log("\nVisitor types");
  check("the four real ones map",
    visitorTypeFrom("First Visit") === "first_visit" &&
      visitorTypeFrom("Repeat Visitor") === "repeat_visitor" &&
      visitorTypeFrom("Substitute") === "substitute" &&
      visitorTypeFrom("Guest") === "guest");
  check("spacing and case do not matter", visitorTypeFrom("  first visit ") === "first_visit");
  // Erring towards "guest" keeps an unknown label OUT of the follow-up
  // process, where a human will see it, rather than into it unnoticed.
  check("anything unrecognised is a guest, not a visitor",
    visitorTypeFrom("Life Member") === "guest");

  console.log("\nWhich chapter this report is for");
  check("the chapter name is read off the metadata",
    report.chapterName === "Saltline BNI (Congleton Mid Morning)", String(report.chapterName));
  check("so is the window it covers",
    report.from === "2026-09-01" && report.to === "2026-12-09",
    `${report.from} -> ${report.to}`);
  // The thing worth catching: Harry runs both chapters' reports from the same
  // screen on the same afternoon.
  check("it matches the chapter it belongs to",
    reportMatchesChapter(report.chapterName, "BNI Saltline") === true);
  check("and refuses the other chapter's",
    reportMatchesChapter(report.chapterName, "BNI Dabbers") === false);
  check("a report that does not say is not refused",
    reportMatchesChapter(null, "BNI Dabbers") === null);
  check("and neither is one whose chapter is unnamed",
    reportMatchesChapter("Saltline BNI", "BNI") === null);

  console.log("\nDates, never through new Date()");
  // 03/12/2026 is 3 December here and 12 March in America, and new Date()
  // picks for you.
  check("a UK date is read as a UK date", visitDateFrom("03/12/2026") === "2026-12-03");
  check("an ISO date keeps its day", visitDateFrom("2026-12-03T00:00:00.000") === "2026-12-03");
  check("a single-digit day is padded", visitDateFrom("3/2/2026") === "2026-02-03");
  check("nonsense is refused rather than guessed", visitDateFrom("last Thursday") === null);

  console.log("\nA hand-made CSV instead");
  const csv = [
    "First Name,Last Name,Company,Profession,Email,Phone,Visit Date,Invited By,Visitor Type",
    'Fay,Noble,"Noble, Son & Co",Plumber,FAY@example.co.uk,07700 900555,04/12/2026,Neil Morgan,First Visit',
  ].join("\n");
  const fromCsv = parseVisitorReport(csv);
  check("it parses too", fromCsv.ok);
  if (fromCsv.ok) {
    const fay = fromCsv.report.visitors[0];
    check("a comma inside quotes stays inside the company",
      fay?.company === "Noble, Son & Co", String(fay?.company));
    check("and the date is still a UK date", fay?.visitDate === "2026-12-04", String(fay?.visitDate));
    check("a CSV has no metadata, and that is not an error",
      fromCsv.report.chapterName === null);
  }

  console.log("\nFiles that are not a visitor report");
  const wrong = parseVisitorReport("<Workbook><Worksheet><Table><Row><Cell><Data>Hello</Data></Cell></Row></Table></Worksheet></Workbook>");
  check("a spreadsheet with no header row is refused", !wrong.ok);
  check("and says what it was looking for",
    !wrong.ok && wrong.error.includes("First Name"), !wrong.ok ? wrong.error : "");
  check("an empty file is refused", !parseVisitorReport("").ok);
  const noDate = parseVisitorReport("First Name,Last Name,Email\nA,B,a@b.co");
  check("so is one missing a column this needs", !noDate.ok);
  check("and it names the column", !noDate.ok && noDate.error.includes("visitDate"),
    !noDate.ok ? noDate.error : "");

  // ---- A real export, if one was passed --------------------------------
  const real = process.argv[2];
  if (real) {
    console.log(`\nA real export: ${real.split("/").pop()}`);
    const live = parseVisitorReport(readFileSync(real, "utf8"));
    if (!live.ok) {
      check("it parses", false, live.error);
    } else {
      const r = live.report;
      check("it parses", true);
      check("it names its chapter", Boolean(r.chapterName), String(r.chapterName));
      check("every visitor has a name and a date",
        r.visitors.every((v) => v.firstName !== "" && /^\d{4}-\d{2}-\d{2}$/.test(v.visitDate)));
      check("every email looks like an email",
        r.visitors.every((v) => v.email === "" || v.email.includes("@")));
      // The positional-reading failure, caught on the real thing: an address
      // or a postcode showing up in a field that is not an address.
      check("no postcode leaked into a name, company or profession",
        !r.visitors.some((v) => /^[A-Z]{1,2}\d{1,2}[A-Z]? ?\d[A-Z]{2}$/i.test(
          `${v.firstName}${v.lastName}${v.company}${v.profession}`.trim())));
      check("no phone leaked into the email column",
        !r.visitors.some((v) => /^\+?\d[\d ]{6,}$/.test(v.email)));
      const types = r.visitors.reduce<Record<string, number>>((acc, v) => {
        acc[v.visitorType] = (acc[v.visitorType] ?? 0) + 1;
        return acc;
      }, {});
      console.log(`     ${r.visitors.length} visitors, ${r.skipped} skipped`);
      console.log(`     window ${r.from} -> ${r.to}`);
      console.log(`     types ${JSON.stringify(types)}`);
      console.log(`     into the follow-up process: ${(types.first_visit ?? 0) + (types.repeat_visitor ?? 0)}`);
      console.log(`     set aside as subs and guests: ${(types.substitute ?? 0) + (types.guest ?? 0)}`);
    }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main();
