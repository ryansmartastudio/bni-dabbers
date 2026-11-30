-- Who may create and manage chapters.
--
-- A third kind of admin, and deliberately not a flag on a member row: a
-- platform admin is not a fact about one chapter's membership, and keying it
-- to a member would mean losing it if that member were ever made inactive.
--
-- Matched on the verified email address, the same way the CRM's member
-- allowlist works -- so somebody can be named here before they have ever
-- signed in, and Clerk proves the address is theirs.
CREATE TABLE IF NOT EXISTS "platform_admins" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email" text NOT NULL,
  "name" text,
  "clerk_user_id" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- Lowercased on write; the index enforces one row per person.
CREATE UNIQUE INDEX IF NOT EXISTS "platform_admins_email_idx"
  ON "platform_admins" ("email");
