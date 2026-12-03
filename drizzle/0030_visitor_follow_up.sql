-- What happens after somebody actually visits.
--
-- The CRM has always tracked the half before: a name comes out of a workshop,
-- somebody claims it, invites them, books them in. It stops at "visited",
-- which is exactly where the chapters' real question starts -- they came, so
-- do they join?
--
-- This is that half, and it is built ON the existing visitor record rather
-- than beside it. That is the decision worth writing down, because the brief
-- reads as a separate system and building it that way would have been less
-- work: a visitor invited through the CRM who then turns up on BNI Connect's
-- report would exist twice, in two tables, with nothing joining them, and
-- the chapter would be looking at two half-pictures of one person. There are
-- 221 of those people in there already.
--
-- The matching keys this needs -- name_key, phone_key, email_key -- are
-- already on crm_visitors with an index across them, because deduping
-- visitors was already a problem the first time round.

-- 1. WHAT KIND OF VISIT IT WAS.
--
-- Straight off the report. The split matters more than it looks: in
-- Saltline's first export, 12 of 22 rows are substitutes and 2 are guests.
-- Only first visits and repeat visitors enter the follow-up process at all.
CREATE TYPE "crm_visit_type" AS ENUM ('first_visit', 'repeat_visitor', 'substitute', 'guest');
--> statement-breakpoint

-- 2. WHERE THEY ARE ON THE CONVERSION BOARD.
--
-- Deliberately NOT added to crm_stage, the pipeline's own enum. That one
-- answers "are they coming?" and this one answers "are they joining?", and a
-- record is legitimately in both -- visited on the pipeline, link sent on the
-- board. Folding them into one enum would mean one of those two facts
-- overwriting the other.
--
-- "Joined" is not here: joining takes the card off the board, and the
-- pipeline's own 'joined' stage already means that.
CREATE TYPE "crm_follow_up_stage" AS ENUM ('follow_up', 'link_sent', 'applied', 'approved');
--> statement-breakpoint

-- 3. THE THREE SMALL VOCABULARIES.
CREATE TYPE "crm_action_kind" AS ENUM ('invite_back', 'ask_referral', 'keep_in_touch', 'introduce', 'other');
--> statement-breakpoint
CREATE TYPE "crm_not_proceeding" AS ENUM ('timing', 'cost', 'meeting_time', 'category_clash', 'went_quiet', 'joined_another', 'other');
--> statement-breakpoint
CREATE TYPE "crm_vo_removal" AS ENUM ('substitute', 'guest', 'existing_member', 'duplicate', 'not_a_fit', 'other');
--> statement-breakpoint

-- 4. EVERY VISIT, NOT JUST THE LAST ONE.
--
-- A person can visit a chapter several times, and the chapter wants to see
-- that: it is the difference between somebody browsing and somebody who
-- keeps coming back.
--
-- The unique index on (visitor, date) is what makes re-uploading safe. The
-- report covers a rolling window, so consecutive weekly uploads overlap by
-- design; without this, every upload would duplicate the visits in the
-- overlap.
CREATE TABLE IF NOT EXISTS "crm_visits" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "visitor_id" uuid NOT NULL REFERENCES "crm_visitors"("id") ON DELETE CASCADE,
  "visit_date" date NOT NULL,
  "visit_type" "crm_visit_type" NOT NULL,
  -- Free text, as the report writes it. NOT a member reference: it is
  -- whatever BNI Connect holds, it is shown for reference only, and it is
  -- explicitly not the follow-up owner.
  "invited_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "crm_visits_once_idx" ON "crm_visits" ("visitor_id", "visit_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "crm_visits_date_idx" ON "crm_visits" ("visit_date");
--> statement-breakpoint

-- 5. WHAT SOMEBODY HAS TO DO ABOUT THEM.
--
-- One table for all three places the brief asks for an action -- the call
-- after a 2, the chosen action after a 3, and the formal follow-up when
-- somebody is taken out of the VO process -- because they are the same
-- thing: a job, an owner and a date.
--
-- Overdue is not stored. It is "open and past its due date", which is a
-- question about now, and a stored flag would be wrong between the moment it
-- falls due and whenever something next rewrote it.
CREATE TABLE IF NOT EXISTS "crm_follow_up_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "visitor_id" uuid NOT NULL REFERENCES "crm_visitors"("id") ON DELETE CASCADE,
  "kind" "crm_action_kind",
  "action" text NOT NULL,
  "owner_member_id" uuid REFERENCES "members"("id") ON DELETE SET NULL,
  "due_on" date NOT NULL,
  -- The 2s get a call with a time on it; the 3s only get a date.
  "due_time" text,
  "done_at" timestamp with time zone,
  "done_by_member_id" uuid REFERENCES "members"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by_member_id" uuid REFERENCES "members"("id") ON DELETE SET NULL
);
--> statement-breakpoint
-- "My follow-ups", and the overdue count, both read this way round.
CREATE INDEX IF NOT EXISTS "crm_actions_owner_idx"
  ON "crm_follow_up_actions" ("owner_member_id", "due_on")
  WHERE "done_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "crm_actions_visitor_idx" ON "crm_follow_up_actions" ("visitor_id");
--> statement-breakpoint

-- 6. THE VISITOR RECORD ITSELF.
ALTER TABLE "crm_visitors"
  -- The report gives these separately, and every message starts "Hi [first
  -- name]". Splitting a stored full name guesses wrong on "Linda De Sa".
  ADD COLUMN IF NOT EXISTS "first_name" text,
  ADD COLUMN IF NOT EXISTS "last_name" text,

  -- 1 ready to apply, 2 interested with questions, 3 not right now.
  ADD COLUMN IF NOT EXISTS "rating" smallint,
  ADD COLUMN IF NOT EXISTS "rated_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "rated_by_member_id" uuid REFERENCES "members"("id") ON DELETE SET NULL,

  ADD COLUMN IF NOT EXISTS "follow_up_stage" "crm_follow_up_stage",
  -- "Days in this stage", and the chase thresholds, are measured from here.
  ADD COLUMN IF NOT EXISTS "follow_up_stage_at" timestamp with time zone,

  -- A SECOND owner, beside owner_member_id, which is the member who claimed
  -- them to invite. The brief is explicit that the person who invited
  -- somebody is not the person who follows up, and 221 records already carry
  -- a claim that must not be overwritten.
  ADD COLUMN IF NOT EXISTS "follow_up_owner_member_id" uuid REFERENCES "members"("id") ON DELETE SET NULL,

  -- Denormalised from crm_visits so a list of 200 does not need a join per
  -- row. Rewritten when a newer visit arrives, never when an older one is
  -- backfilled by an overlapping upload.
  ADD COLUMN IF NOT EXISTS "last_visit_date" date,
  ADD COLUMN IF NOT EXISTS "last_visit_type" "crm_visit_type",
  ADD COLUMN IF NOT EXISTS "last_invited_by" text,

  -- Taken out of the VO process: subs, guests, existing members, duplicates,
  -- anyone not a fit. Never automatic, always a person and a reason.
  ADD COLUMN IF NOT EXISTS "vo_removed_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "vo_removed_reason" "crm_vo_removal",
  ADD COLUMN IF NOT EXISTS "vo_removed_by_member_id" uuid REFERENCES "members"("id") ON DELETE SET NULL,

  ADD COLUMN IF NOT EXISTS "not_proceeding_reason" "crm_not_proceeding",
  ADD COLUMN IF NOT EXISTS "not_proceeding_at" timestamp with time zone,

  -- Merging keeps the record being viewed and folds the other into it. The
  -- other is kept and pointed here rather than deleted, so a merge done in
  -- haste can be read back and the activity log still leads somewhere.
  ADD COLUMN IF NOT EXISTS "merged_into_visitor_id" uuid REFERENCES "crm_visitors"("id") ON DELETE SET NULL,

  -- The conversion line counts how many EVER reached each stage, so the
  -- current stage cannot answer it: somebody who applied and then went quiet
  -- still reached "applied". First-reached, never cleared.
  ADD COLUMN IF NOT EXISTS "link_sent_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "applied_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "joined_at" timestamp with time zone;
--> statement-breakpoint

-- The board, and the work queues beside it, both read by chapter and stage.
CREATE INDEX IF NOT EXISTS "crm_visitors_follow_up_idx"
  ON "crm_visitors" ("chapter_id", "follow_up_stage")
  WHERE "archived_at" IS NULL;
--> statement-breakpoint
-- "To rate": visited, in the process, not yet rated.
CREATE INDEX IF NOT EXISTS "crm_visitors_rating_idx"
  ON "crm_visitors" ("chapter_id", "rating")
  WHERE "archived_at" IS NULL AND "vo_removed_at" IS NULL;
--> statement-breakpoint

-- 7. WHAT THE CHAPTER SAYS, AND WHEN IT MEETS.
ALTER TABLE "chapter_settings"
  -- Each chapter's own BNI application form. Not a template with an id in
  -- it: the two chapters' links are on different hosts entirely.
  ADD COLUMN IF NOT EXISTS "application_url" text,
  -- How a message signs off. "Saltline Visitor Host Team".
  ADD COLUMN IF NOT EXISTS "message_sign_off" text,
  -- The meetings that did NOT happen. Every meeting date is generated from
  -- the chapter's meeting day, so this holds only the exceptions -- which is
  -- the short list, the one a human can actually keep right, and the one
  -- that makes "visitors per meeting" divide by a true number.
  ADD COLUMN IF NOT EXISTS "meetings_not_held" date[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint

-- 8. WHO MAY DO WHAT.
--
-- Its own column rather than read off chapter_roles, which already holds
-- real BNI titles like "Visitor Orientation" and "Director Consultant".
-- Deriving from those was the obvious move and was turned down deliberately:
-- they are free text typed per member, one chapter has none of them filled
-- in at all, and a permission that depends on somebody spelling their job
-- title the same way twice is not a permission.
ALTER TABLE "members"
  ADD COLUMN IF NOT EXISTS "follow_up_roles" text[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint

-- 9. THE ACTIVITY LOG.
--
-- Every change lands in crm_notes, which already exists and already carries
-- who and when. These are the new kinds of thing that can happen.
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'visit_added';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'rated';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'action_added';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'action_done';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'message_sent';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'vo_removed';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'vo_restored';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'merged';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'field_edit';
--> statement-breakpoint
ALTER TYPE "crm_note_kind" ADD VALUE IF NOT EXISTS 'follow_up_stage_change';
