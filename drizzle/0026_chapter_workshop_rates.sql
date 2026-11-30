-- A chapter's own PALMS figures.
--
-- The workshop's closing argument is built entirely on these: how many
-- visitors a member brings, how many of those join, and how many referrals a
-- member gives and receives. Until now they came from a constant holding one
-- chapter's numbers, so every other chapter's "what this means for us" slide
-- would have been quietly arguing from somebody else's performance.
--
-- Nullable on purpose. A chapter that has not been given its own figures
-- falls back to the shipped defaults, which is honest -- a made-up zero
-- would make the projection say the chapter is worth nothing.
ALTER TABLE "chapter_settings"
  ADD COLUMN IF NOT EXISTS "visitor_rate" numeric,
  ADD COLUMN IF NOT EXISTS "conversion_rate" numeric,
  ADD COLUMN IF NOT EXISTS "referrals_given_per_member" numeric,
  ADD COLUMN IF NOT EXISTS "referrals_received_per_member" numeric;
