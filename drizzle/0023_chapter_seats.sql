-- The open seats a chapter is trying to fill.
--
-- These were a hardcoded constant: four power teams of five seats, named for
-- the categories THIS chapter had open in November 2026. Every other chapter
-- has different ones, and seeing the wrong categories on the board and in the
-- CRM map is not a cosmetic problem -- the map files a trade by its seat name,
-- so wrong seats mean visitors landing under "Other trades".
--
-- The 4 x 5 shape stays. It is baked into the scoring, the seat-index bounds
-- and the radial map, and only the names need to differ per chapter.
CREATE TABLE IF NOT EXISTS "chapter_seats" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "chapter_id" uuid NOT NULL REFERENCES "chapters"("id") ON DELETE CASCADE,
  "team_id" text NOT NULL,
  "seat_index" integer NOT NULL,
  "name" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- One seat per slot per chapter. Without this a bad import could give a
-- chapter two "seat 3"s and the board would silently render one of them.
CREATE UNIQUE INDEX IF NOT EXISTS "chapter_seats_slot_idx"
  ON "chapter_seats" ("chapter_id", "team_id", "seat_index");
