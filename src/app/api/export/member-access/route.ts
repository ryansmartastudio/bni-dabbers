import { NextResponse } from "next/server";
import { getPlatformAdmin } from "@/lib/platform-admin";
import { getMemberAccessReport } from "@/lib/platform/member-access-report";
import {
  buildMemberAccessWorkbook,
  memberAccessFilename,
} from "@/lib/platform/member-access-workbook";

/**
 * The CRM access report, as the spreadsheet it gets read from.
 *
 * Gated on `platform_admins` and nothing else. This is every chapter's
 * members -- names, emails, what each of them has done -- so a chapter admin
 * must not reach it, and a chapter admin is exactly who would, if this
 * leaned on the `role` claim the way the roster export does: that claim is a
 * single flat string with no chapter dimension in it.
 *
 * 404 rather than 403, matching `requirePlatformAdmin`: somebody who may not
 * see this should not learn it exists. The page cannot be reused here --
 * `notFound()` renders a page, which is not what a download should hand back
 * -- so the check is the same function and the refusal is spelled out.
 */
export async function GET() {
  const admin = await getPlatformAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const report = await getMemberAccessReport();
  const workbook = buildMemberAccessWorkbook(report);
  const buffer = await workbook.xlsx.writeBuffer();

  return new NextResponse(buffer, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${memberAccessFilename(report)}"`,
      // Figures about real people, assembled per request. Nothing should
      // keep a copy of this on the way back.
      "Cache-Control": "no-store",
    },
  });
}
