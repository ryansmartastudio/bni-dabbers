import type { Metadata } from "next";
import { ReminderShell } from "@/components/crm/reminder-shell";
import { answerDone, resolveReminderToken } from "@/lib/crm/reminders";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Thanks",
  robots: { index: false, follow: false },
};

/**
 * "Done", from the morning email.
 *
 * The same trade the yes/no links already make: a GET that writes, which a
 * mail client's link prefetcher can therefore trigger. It was worth it for
 * one tap from a phone on the way in, and it is safe because the write is
 * conditional on the action still being open -- pressing it twice, or a
 * prefetch followed by a real tap, changes nothing the second time.
 *
 * There is no Undo here, unlike the visitor links. Marking a follow-up done
 * by mistake costs somebody a glance at the record; marking a visitor
 * invited by mistake stops anybody else ringing them.
 */
export default async function ReminderDonePage({
  params,
}: PageProps<"/crm/r/[token]/done">) {
  const { token } = await params;
  const reminder = await resolveReminderToken(token);

  if (!reminder) {
    return (
      <ReminderShell
        title="That link has expired"
        lead="Reminder links last three weeks. Sign in to the pipeline and you can tick it off there."
      />
    );
  }

  // A link from the digest that is about a visitor, not an action. Somebody
  // has edited the URL, or an old email has been mangled.
  if (!reminder.actionId) {
    return (
      <ReminderShell
        title="That link isn't for a follow-up"
        lead="Check the email again, or sign in to the pipeline and tick it off there."
      />
    );
  }

  if (reminder.alreadyAnswered === "done") {
    return (
      <ReminderShell
        title="Already ticked off"
        lead="Somebody marked this one done, so there is nothing left to do here."
      />
    );
  }

  await answerDone(reminder);

  return (
    <ReminderShell
      title="Ticked off — thanks"
      lead="It has come off your list and the chapter's overdue count. Anything else you are on is in the same email."
    />
  );
}
