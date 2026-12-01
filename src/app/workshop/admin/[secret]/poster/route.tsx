import { renderToBuffer } from "@react-pdf/renderer";
import { getWorkshopJoinUrl } from "@/lib/workshop";
import { PICKER_CHECK_PATH } from "@/lib/workshop/picker-setup";
import { generateQrDataUrl } from "@/lib/qr";
import { isValidAdminSecretFor } from "@/lib/workshop/admin";
import { requireRequestChapter } from "@/lib/chapter-request";
import { getChapterBranding } from "@/lib/settings";
import { getChapterTeams } from "@/lib/workshop/seats";
import { chapterUsesPowerTeams } from "@/lib/workshop/power-teams";
import "@/pdf/fonts";
import { WorkshopPoster } from "@/pdf/workshop-poster";

export const dynamic = "force-dynamic";

/** A4 poster for the front of the room, generated so the URL is never stale. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ secret: string }> },
) {
  const { secret } = await params;
  const chapter = await requireRequestChapter();
  const chapterId = chapter.id;
  if (!(await isValidAdminSecretFor(chapterId, secret))) {
    return new Response("Not found", { status: 404 });
  }

  const joinUrl = getWorkshopJoinUrl(chapter.slug);
  const checkUrl = `${joinUrl}${PICKER_CHECK_PATH}`;
  const [settings, teams, powerTeams, qrDataUrl, checkQrDataUrl] = await Promise.all([
    getChapterBranding(chapterId),
    getChapterTeams(chapterId),
    chapterUsesPowerTeams(chapterId),
    generateQrDataUrl(joinUrl, 900),
    generateQrDataUrl(checkUrl, 600),
  ]);

  const buffer = await renderToBuffer(
    <WorkshopPoster
      joinUrl={joinUrl}
      chapterName={settings.chapterName || chapter.name}
      teams={teams}
      powerTeams={powerTeams}
      chapterLogoUrl={settings.chapterLogoUrl}
      qrDataUrl={qrDataUrl}
      checkUrl={checkUrl}
      checkQrDataUrl={checkQrDataUrl}
    />,
  );

  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${chapter.slug}-workshop-qr-poster.pdf"`,
      "cache-control": "no-store",
    },
  });
}
