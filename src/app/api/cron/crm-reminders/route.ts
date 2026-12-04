import { NextResponse } from "next/server";
import { buildCrmDigestEmail } from "@/lib/email/crm-digest-email";
import { sendEmail } from "@/lib/email/resend";
import {
  MAX_ATTEMPTS,
  findDueReminders,
  markActionReminderSent,
  markReminderSent,
  recordActionReminder,
  recordReminder,
  selectDueActions,
  type DueReminder,
} from "@/lib/crm/reminders";
import { chapterCrmUrl } from "@/lib/crm-host";
import { getChapterById } from "@/lib/chapters";
import { isAuthorisedCron } from "@/lib/cron-auth";
import { getChapterSettingsFor, type ChapterSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * One member claiming thirty visitors must not mean thirty emails on one
 * morning. The rest wait for tomorrow's run; the weekly gap is per visitor,
 * so nothing is lost by trickling them out.
 */
const MAX_PER_MEMBER_PER_RUN = 3;

function thin(due: DueReminder[]): { send: DueReminder[]; held: DueReminder[] } {
  const perMember = new Map<string, number>();
  const send: DueReminder[] = [];
  const held: DueReminder[] = [];

  for (const item of due) {
    const sent = perMember.get(item.memberId) ?? 0;
    if (sent >= MAX_PER_MEMBER_PER_RUN) {
      held.push(item);
      continue;
    }
    perMember.set(item.memberId, sent + 1);
    send.push(item);
  }

  return { send, held };
}

/**
 * The weekly nudge, run daily.
 *
 * `?dry=1` reports exactly who would be emailed and why without sending a
 * thing. These are real members' inboxes, so the first live run should be one
 * somebody has looked at first.
 */
export async function GET(request: Request) {
  if (!isAuthorisedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dry = new URL(request.url).searchParams.get("dry") === "1";
  const now = new Date();
  const due = await findDueReminders(now);
  const { send, held } = thin(due);

  if (dry) {
    // Both halves. The dry run reported only the visitor nudges, which made
    // it look like a quiet morning on a morning full of follow-ups.
    const actions = await selectDueActions(now);
    return NextResponse.json({
      dryRun: true,
      at: now.toISOString(),
      wouldSend: send.length,
      heldForTomorrow: held.length,
      detail: send.map((item) => ({
        to: item.memberEmail,
        visitor: item.visitorName,
        attempt: `${item.attempt} of ${MAX_ATTEMPTS}`,
        why: item.reason,
      })),
      followUps: actions.map((item) => ({
        to: item.memberEmail,
        visitor: item.visitorName,
        action: item.action,
        due: item.dueOn,
        why: item.when,
      })),
    });
  }

  // Settings are per chapter now, so they cannot be read once for the whole
  // run: every chapter's nudge would have named Dabbers' venue and meeting
  // time. Cached per chapter so a run still makes one read each rather than
  // one per reminder.
  const settingsByChapter = new Map<string, ChapterSettings>();
  const settingsFor = async (chapterId: string) => {
    const cached = settingsByChapter.get(chapterId);
    if (cached) return cached;
    const fresh = await getChapterSettingsFor(chapterId);
    settingsByChapter.set(chapterId, fresh);
    return fresh;
  };

  // The same reasoning as the settings above, which was applied there and
  // missed here: the yes/no links were built from one env value naming the
  // first chapter's CRM, so every chapter's nudge pointed at Dabbers. The
  // token is valid wherever it lands, so nothing broke loudly -- the link
  // just took somebody to another chapter's address first.
  const slugFor = async (chapterId: string): Promise<string | null> =>
    (await getChapterById(chapterId))?.slug ?? null;

  const sent: string[] = [];
  const failed: { visitor: string; error: string }[] = [];

  // Follow-up owners get nudged from here too, and crucially in the SAME
  // email. Somebody who claimed two visitors and owns an action would
  // otherwise get three emails on one morning from one system about the same
  // few people, which is how a reminder becomes something people filter.
  const dueActions = await selectDueActions(now);

  // Grouped by the person who has to read it, not by the thing being chased.
  type Pending = {
    chapterId: string;
    memberEmail: string;
    memberFirstName: string;
    visitors: { item: (typeof send)[number]; reminderId: string; token: string }[];
    actions: { item: (typeof dueActions)[number]; reminderId: string; token: string }[];
  };
  const byMember = new Map<string, Pending>();

  const pendingFor = (key: string, seed: Omit<Pending, "visitors" | "actions">) => {
    const found = byMember.get(key);
    if (found) return found;
    const made: Pending = { ...seed, visitors: [], actions: [] };
    byMember.set(key, made);
    return made;
  };

  // The rows are written first and stamped last throughout: a crash in
  // between leaves a row that looks unsent, and only stamped rows count
  // towards the cap or stop a second nudge.
  for (const item of send) {
    try {
      const { reminderId, token } = await recordReminder(item, now);
      pendingFor(`${item.chapterId}:${item.memberId}`, {
        chapterId: item.chapterId,
        memberEmail: item.memberEmail,
        memberFirstName: item.memberFirstName,
      }).visitors.push({ item, reminderId, token });
    } catch (error) {
      failed.push({
        visitor: item.visitorName,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }

  for (const item of dueActions) {
    try {
      const { reminderId, token } = await recordActionReminder(item, now);
      pendingFor(`${item.chapterId}:${item.memberId}`, {
        chapterId: item.chapterId,
        memberEmail: item.memberEmail,
        memberFirstName: item.memberFirstName,
      }).actions.push({ item, reminderId, token });
    } catch (error) {
      failed.push({
        visitor: item.visitorName,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }

  for (const pending of byMember.values()) {
    const first = pending.visitors[0]?.item.visitorName ?? pending.actions[0]?.item.visitorName ?? "";
    try {
      const slug = await slugFor(pending.chapterId);
      // A nudge whose chapter cannot be resolved has nowhere honest to
      // point, so it is counted as failed rather than sent to whichever
      // chapter happens to be first.
      if (!slug) {
        failed.push({ visitor: first, error: "chapter not found" });
        continue;
      }

      const chapterSettings = await settingsFor(pending.chapterId);
      const email = buildCrmDigestEmail({
        settings: chapterSettings,
        memberFirstName: pending.memberFirstName,
        visitors: pending.visitors.map(({ item, token }) => ({
          name: item.visitorName,
          company: item.visitorCompany,
          attempt: item.attempt,
          maxAttempts: MAX_ATTEMPTS,
          yesUrl: chapterCrmUrl(slug, `/r/${token}/yes`),
          noUrl: chapterCrmUrl(slug, `/r/${token}/no`),
        })),
        actions: pending.actions.map(({ item, token }) => ({
          visitorName: item.visitorName,
          action: item.action,
          dueOn: item.dueOn,
          dueTime: item.dueTime,
          when: item.when,
          doneUrl: chapterCrmUrl(slug, `/r/${token}/done`),
        })),
      });

      await sendEmail({
        to: pending.memberEmail,
        subject: email.subject,
        html: email.html,
        text: email.text,
        // Their own chapter on the From line. A nudge about a visitor in
        // Saltline's pipeline should not arrive signed by another chapter.
        fromName: chapterSettings.chapterName,
      });

      for (const { reminderId, item } of pending.visitors) {
        await markReminderSent(reminderId, item, now);
      }
      for (const { reminderId } of pending.actions) {
        await markActionReminderSent(reminderId, now);
      }

      sent.push(
        `${pending.memberEmail} \u2192 ${pending.visitors.length} visitor(s), ${pending.actions.length} follow-up(s)`,
      );
    } catch (error) {
      failed.push({
        visitor: first,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }

  return NextResponse.json({
    at: now.toISOString(),
    sent: sent.length,
    emails: sent,
    actionsNudged: dueActions.length,
    heldForTomorrow: held.length,
    failed,
  });
}
