/**
 * Who has and has not used the CRM, written to a spreadsheet.
 *
 * The reasoning about what this data can and cannot honestly say now lives
 * with the query, in `src/lib/platform/member-access-report.ts` -- read that
 * header before changing anything here. This file is only the terminal way
 * in; the page at /platform/access and its download are the way Harry gets
 * the same answer without asking anybody to run a script.
 *
 *   npm run report:access -- [output.xlsx]
 */
import { writeFileSync } from "node:fs";
import { getMemberAccessReport } from "../src/lib/platform/member-access-report";
import { buildMemberAccessWorkbook } from "../src/lib/platform/member-access-workbook";

const out = process.argv[2] ?? "portal-access.xlsx";

async function main() {
  const report = await getMemberAccessReport();
  const workbook = buildMemberAccessWorkbook(report);
  const buffer = await workbook.xlsx.writeBuffer();
  writeFileSync(out, Buffer.from(buffer));

  console.log(`\nwritten to ${out}`);
  for (const chapter of report.chapters) {
    console.log(
      `  ${chapter.chapterName}: ${chapter.signedIn} of ${chapter.activeMembers} signed in, ` +
        `${chapter.haveDoneSomething} have done something, ` +
        `${chapter.neverInvited} never invited`,
    );
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
