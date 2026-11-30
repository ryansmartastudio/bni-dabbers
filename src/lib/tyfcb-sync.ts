import { revalidateAiDiscovery } from "@/lib/ai/revalidate-discovery";
import { revalidatePath } from "next/cache";
import { getChapterSettingsFor, updateChapterSettings } from "@/lib/settings";
import {
  fetchTyfcbFromBni,
  isTyfcbSanityOk,
  shouldRunMonthlyTyfcbSync,
} from "@/lib/tyfcb";

function revalidateTyfcbSurfaces() {
  revalidatePath("/");
  revalidatePath("/visit");
  revalidatePath("/directory");
  revalidatePath("/networking-groups", "layout");
  revalidatePath("/trades");
  revalidatePath("/insights");
  revalidateAiDiscovery();
}

export async function syncTyfcbFromBni(
  chapterId: string,
  options?: {
    force?: boolean;
    skipRevalidation?: boolean;
  },
) {
  const settings = await getChapterSettingsFor(chapterId);
  if (!settings.tyfcbEnabled && !options?.force) {
    return { success: true, skipped: true as const, reason: "disabled" };
  }

  if (!options?.force && !shouldRunMonthlyTyfcbSync(settings)) {
    return { success: true, skipped: true as const, reason: "already-synced-this-month" };
  }

  // Skip, never guess. DEFAULT_TYFCB_SOURCE_URL carries Dabbers' own
  // encoded BNI chapter id, so falling back to it for a chapter that has not
  // given us a link would fetch Dabbers' referral total and publish it as
  // theirs -- on their board, in their toolkit and in their invites.
  const sourceUrl = settings.tyfcbSourceUrl;
  if (!sourceUrl) {
    return { success: true, skipped: true as const, reason: "no-source-url" };
  }

  try {
    const fetched = await fetchTyfcbFromBni(sourceUrl);
    const previous = settings.tyfcbAmount ? Number(settings.tyfcbAmount) : null;

    if (!isTyfcbSanityOk(previous, fetched.amount)) {
      return { success: false, error: "sanity-check-failed" };
    }

    const now = new Date();
    const changed = previous !== fetched.amount;

    await updateChapterSettings(chapterId, {
      tyfcbAmount: String(fetched.amount),
      tyfcbCurrency: fetched.currency,
      tyfcbCheckedAt: now,
      ...(changed ? { tyfcbUpdatedAt: now } : {}),
      tyfcbSourceUrl: sourceUrl,
      updatedAt: now,
    });

    if (!options?.skipRevalidation) {
      revalidateTyfcbSurfaces();
    }
    return { success: true, changed, amount: fetched.amount };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "sync-failed",
    };
  }
}
