-- Whether a chapter runs the workshop with power teams at all.
--
-- A ten-member chapter has no power teams to speak of, so round one -- which
-- exists to make members fill their OWN team's seats first -- has nothing to
-- divide. They run one extended round instead: find your name, pick a seat,
-- add a contact.
--
-- The seats stay grouped under the four team headings, because that is how
-- the board reads and how the CRM map files a trade. Nobody belongs to one,
-- and nothing is scored by them.
--
-- Default true, because that is how every existing chapter runs and this
-- column must change nothing for them.
ALTER TABLE "chapter_settings"
  ADD COLUMN IF NOT EXISTS "power_teams_enabled" boolean DEFAULT true NOT NULL;
