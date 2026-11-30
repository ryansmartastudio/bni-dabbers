import { NextResponse } from "next/server";
import { ENQUIRY_TO_EMAIL } from "@/lib/constants";
import { getSiteChapterId } from "@/lib/chapters";
import { isAuthorisedCron } from "@/lib/cron-auth";
import { sendEmail } from "@/lib/email/resend";
import { getSiteChapterSettings } from "@/lib/settings";
import { isTyfcbStale } from "@/lib/tyfcb";
import { syncTyfcbFromBni } from "@/lib/tyfcb-sync";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isAuthorisedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Only this deployment's own chapter syncs from BNI Connect. Other
  // chapters type their figure in, so there is nothing here to loop over.
  const result = await syncTyfcbFromBni(await getSiteChapterId());

  if (!result.success && ENQUIRY_TO_EMAIL) {
    await sendEmail({
      to: ENQUIRY_TO_EMAIL,
      subject: "BNI Dabbers TYFCB sync failed",
      text: `TYFCB cron failed: ${result.error ?? "unknown"}`,
      html: `<p>TYFCB cron failed: ${result.error ?? "unknown"}</p>`,
    }).catch(() => undefined);
    return NextResponse.json(result, { status: 500 });
  }

  const settings = await getSiteChapterSettings();
  if (isTyfcbStale(settings.tyfcbCheckedAt) && ENQUIRY_TO_EMAIL) {
    await sendEmail({
      to: ENQUIRY_TO_EMAIL,
      subject: "BNI Dabbers TYFCB figure is stale",
      text: "TYFCB has not been checked in 45+ days. Refresh in Settings or verify the BNI API.",
      html: "<p>TYFCB has not been checked in 45+ days. Refresh in Settings or verify the BNI API.</p>",
    }).catch(() => undefined);
  }

  return NextResponse.json(result);
}
