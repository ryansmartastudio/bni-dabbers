-- One email a morning, not two.
--
-- The weekly nudge already exists: it asks a member whether they have
-- invited the visitor they claimed, with yes and no buttons that work from
-- the email without signing in. Follow-up owners now need the same thing for
-- their actions, and Ryan's call was that somebody who is both gets ONE
-- email rather than two -- because two is how people start ignoring both.
--
-- So this is deliberately not a second reminder system. It is one nullable
-- column on the one that works, which already has the token hashing, the
-- three-week expiry, the single-use answer and the public route. A reminder
-- row with an action_id is about an action; without one it is about a
-- visitor, exactly as every existing row is.
ALTER TABLE "crm_reminders"
  ADD COLUMN IF NOT EXISTS "action_id" uuid
  REFERENCES "crm_follow_up_actions"("id") ON DELETE CASCADE;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "crm_reminders_action_idx"
  ON "crm_reminders" ("action_id")
  WHERE "action_id" IS NOT NULL;
--> statement-breakpoint

-- An action has one button, not two. Reusing "yes" would have worked and
-- would have left the log saying somebody answered yes to a question nobody
-- asked them.
ALTER TYPE "crm_answer" ADD VALUE IF NOT EXISTS 'done';
