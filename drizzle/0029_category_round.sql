-- The round where the room says what it wants in it.
--
-- Until now a workshop opened on a seat list somebody had typed into the
-- admin screen weeks before, and the room's job was to fill it. That is the
-- right shape for a chapter that knows its gaps. It is the wrong shape for a
-- chapter still working out what they are: the most useful ten minutes of the
-- night is thirty people saying which trades they actually want sitting in
-- the room, and that conversation was happening in the car park afterwards.
--
-- So an optional first round collects CATEGORIES rather than contacts. What
-- it collects becomes open seats for the rounds that follow, which is the
-- whole point -- a seat the room asked for five minutes ago is a seat
-- somebody in the room already has a name for.
--
-- Three things to add: the two states the night can now be in, the clock for
-- the new round, and somewhere to put what it collects.

-- 1. THE STATES.
--
-- "categories" is the round itself. "seatsReady" is the pause after it, where
-- the board shows the room the list it just made before anybody starts
-- filling it. That pause is not decoration: the existing break between the
-- two contact rounds is already taken, a state can only appear once in the
-- walk the arrow keys do, and somebody has to be able to stand up and say
-- "right -- these are your seats" before the clock starts again.
ALTER TYPE "workshop_state" ADD VALUE IF NOT EXISTS 'categories';
--> statement-breakpoint
ALTER TYPE "workshop_state" ADD VALUE IF NOT EXISTS 'seatsReady';
--> statement-breakpoint

-- 2. THE CLOCK.
--
-- Its own column pair rather than borrowing round one's. A chapter that runs
-- all three rounds needs three independent lengths, and the server clock is
-- what every phone and the board derive their countdown from -- sharing a
-- stamp would have meant starting the category round silently restarting a
-- contact round's timer.
--
-- Two minutes: long enough for a room to call out trades, short enough that
-- it does not eat the round that collects the actual names.
ALTER TABLE "workshop_sessions"
  ADD COLUMN IF NOT EXISTS "category_started_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "workshop_sessions"
  ADD COLUMN IF NOT EXISTS "category_seconds" integer DEFAULT 120 NOT NULL;
--> statement-breakpoint

-- 3. WHERE THE COLLECTED CATEGORIES GO.
--
-- Per SESSION, not per chapter. A chapter's own open seats are a settled
-- thing somebody maintains in the admin screen; one night's wishlist is not,
-- and writing it into chapter_seats would mean a brainstorm quietly rewriting
-- the chapter's seat list and every later workshop inheriting it.
--
-- team_id and seat_index are stored rather than worked out on read, and that
-- is the load-bearing decision here. A contact is filed against (team, index)
-- integers, so if these seats were ordered A-Z on read, the fifth category
-- arriving would renumber the four already there and every contact collected
-- against them would silently point at a different seat. The slot is handed
-- out once, at insert, and never moves.
CREATE TABLE IF NOT EXISTS "workshop_session_seats" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "session_id" uuid NOT NULL REFERENCES "workshop_sessions"("id") ON DELETE CASCADE,
  "team_id" text NOT NULL,
  "seat_index" integer NOT NULL,
  "name" text NOT NULL,
  "name_key" text NOT NULL,
  "added_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- One seat per slot, so two phones racing for the last free index in a team
-- cannot both get it and leave the board rendering one of them.
CREATE UNIQUE INDEX IF NOT EXISTS "workshop_session_seats_slot_idx"
  ON "workshop_session_seats" ("session_id", "team_id", "seat_index");
--> statement-breakpoint

-- And one seat per trade. Thirty people asked at once for what the chapter
-- needs will say "accountant" more than once; the second one is told it is
-- already up there rather than putting a duplicate on the wall.
CREATE UNIQUE INDEX IF NOT EXISTS "workshop_session_seats_name_idx"
  ON "workshop_session_seats" ("session_id", "name_key");
--> statement-breakpoint

-- 4. THE TOGGLE.
--
-- Defaults to OFF, which is the opposite of the other night options and
-- deliberate: those described how chapters already ran, so their default had
-- to be "as before". This adds a round to the night. Nobody gets an extra
-- round because a column appeared.
ALTER TABLE "chapter_settings"
  ADD COLUMN IF NOT EXISTS "category_round_enabled" boolean DEFAULT false NOT NULL;
