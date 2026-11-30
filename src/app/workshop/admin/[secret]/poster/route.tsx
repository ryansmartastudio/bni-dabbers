import { renderToBuffer } from "@react-pdf/renderer";
import { getWorkshopJoinUrl } from "@/lib/workshop";
import { PICKER_CHECK_PATH } from "@/lib/workshop/picker-setup";
import { generateQrDataUrl } from "@/lib/qr";
import { isValidAdminSecret } from "@/lib/workshop/admin";
import { getRequestChapterId } from "@/lib/chapter-request";
import { getChapterBranding } from "@/lib/settings";
import "@/pdf/fonts";
import { WorkshopPoster } from "@/pdf/workshop-poster";

export const dynamic = "force-dynamic";

/** A4 poster for the front of the room, generated so the URL is never stale. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ secret: string }> },
) {
  const { secret } = await params;
  if (!isValidAdminSecret(secret)) {
    return new Response("Not found", { status: 404 });
  }

  const joinUrl = getWorkshopJoinUrl();
  const checkUrl = `${joinUrl}${PICKER_CHECK_PATH}`;
  // Whose poster this is comes from the host it was asked for on. The admin
  // secret cannot say: it is one global value, so it identifies nobody. That
  // is the next thing to fix, and until it is, the host is the honest answer.
  const chapterId = await getRequestChapterId();
  const [settings, qrDataUrl, checkQrDataUrl] = await Promise.all([
    getChapterBranding(chapterId),
    generateQrDataUrl(joinUrl, 900),
    generateQrDataUrl(checkUrl, 600),
  ]);

  const buffer = await renderToBuffer(
    <WorkshopPoster
      joinUrl={joinUrl}
      chapterLogoUrl={settings.chapterLogoUrl}
      qrDataUrl={qrDataUrl}
      checkUrl={checkUrl}
      checkQrDataUrl={checkQrDataUrl}
    />,
  );

  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": 'inline; filename="dabbers-workshop-qr-poster.pdf"',
      "cache-control": "no-store",
    },
  });
}
