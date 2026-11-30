-- Chapter settings stop being one global row.
--
-- Every chapter needs its own name, venue, meeting day, logo and TYFCB. Until
-- now there was a single row with no chapter column at all, read by an
-- unfiltered findFirst(), so a second chapter would have inherited Dabbers'
-- venue and meeting time and published them as its own.
--
-- Written as add-nullable, backfill, then constrain, so the column is
-- invisible to the running app while it lands: Drizzle names every column
-- explicitly in its SQL, and old code never names this one.
ALTER TABLE "chapter_settings" ADD COLUMN IF NOT EXISTS "chapter_id" uuid
  REFERENCES "chapters"("id") ON DELETE CASCADE;
--> statement-breakpoint

-- The existing row is Dabbers'. Written by slug rather than "the first
-- chapter", so re-running it cannot attach the row to somebody else.
UPDATE "chapter_settings"
   SET "chapter_id" = (SELECT "id" FROM "chapters" WHERE "slug" = 'dabbers')
 WHERE "chapter_id" IS NULL;
--> statement-breakpoint

ALTER TABLE "chapter_settings" ALTER COLUMN "chapter_id" SET NOT NULL;
--> statement-breakpoint

-- UNIQUE, not a plain index. A plain one would reproduce exactly the bug
-- being fixed here, only once per chapter instead of once overall.
CREATE UNIQUE INDEX IF NOT EXISTS "chapter_settings_chapter_idx"
  ON "chapter_settings" ("chapter_id");
