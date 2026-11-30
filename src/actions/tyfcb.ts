"use server";

import { requireSiteAdmin } from "@/lib/member-access";
import { getSiteChapterId } from "@/lib/chapters";
import {
  getSiteChapterSettings,
  updateChapterSettings,
  type ChapterSettingsPatch,
} from "@/lib/settings";
import { DEFAULT_TYFCB_SOURCE_URL } from "@/lib/tyfcb";
import { syncTyfcbFromBni } from "@/lib/tyfcb-sync";

export async function refreshTyfcbFromBni(options?: { force?: boolean }) {
  await requireSiteAdmin();
  return syncTyfcbFromBni(await getSiteChapterId(), {
    force: options?.force ?? true,
  });
}

export async function saveTyfcbSettings(values: {
  tyfcbEnabled: boolean;
  tyfcbSourceUrl: string;
  tyfcbAmountManual?: string;
}) {
  await requireSiteAdmin();
  const settings = await getSiteChapterSettings();
  const now = new Date();

  const patch: ChapterSettingsPatch = {
    tyfcbEnabled: values.tyfcbEnabled,
    tyfcbSourceUrl: values.tyfcbSourceUrl.trim() || DEFAULT_TYFCB_SOURCE_URL,
    tyfcbCheckedAt: now,
    updatedAt: now,
  };

  if (values.tyfcbAmountManual?.trim()) {
    const manual = Number.parseInt(values.tyfcbAmountManual.replace(/,/g, ""), 10);
    if (!Number.isFinite(manual) || manual <= 0) {
      return { success: false, error: "Invalid manual amount" };
    }
    patch.tyfcbAmount = String(manual);
    patch.tyfcbUpdatedAt = now;
  }

  await updateChapterSettings(settings.chapterId, patch);

  const { revalidatePath } = await import("next/cache");
  const { revalidateAiDiscovery } = await import("@/lib/ai/revalidate-discovery");
  revalidatePath("/");
  revalidatePath("/visit");
  revalidateAiDiscovery();

  return { success: true };
}
