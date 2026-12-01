-- Two things a chapter can now decide for itself about its own night.
--
-- SEAT CATEGORIES. The board has always split the open seats under the four
-- power-team headings, because that is how the first chapter reads its own
-- board and how the CRM map files a trade. A small chapter does not think in
-- those four groups at all -- it has a list of seats it wants filled -- and
-- four headings over two or three seats each is an organising principle
-- getting in the way of a list. Turning this off shows one flat list of open
-- seats. The seats keep their team on the row, so the CRM map and the export
-- are unchanged; it is only the board and the phone that stop grouping.
--
-- THE COMPETITION. Who added the most, and their points. This used to ride
-- on power_teams_enabled, which conflated two different questions: a chapter
-- with no power teams was assumed not to want a scoreboard either. It does --
-- it just wants one per MEMBER rather than per team, because there are ten
-- people in the room and they all know each other. So it becomes its own
-- column, and the per-team scoreboard a chapter with teams already has is
-- unaffected.
--
-- Both default to how every existing chapter already runs, so this column
-- pair changes nothing for anybody until somebody turns it off.
ALTER TABLE "chapter_settings"
  ADD COLUMN IF NOT EXISTS "seat_categories_enabled" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "chapter_settings"
  ADD COLUMN IF NOT EXISTS "leaderboard_enabled" boolean DEFAULT true NOT NULL;
