/**
 * Renders the CRM emails to HTML files so they can be looked at.
 *
 * Takes a chapter, because these emails are per chapter now and the thing
 * most worth checking is the part that differs: every link in them has to go
 * to THAT chapter's CRM. It did not, for a while -- one function built them
 * all from a single env value naming the first chapter's host, so ten
 * members of the second chapter were welcomed with three links to somebody
 * else's pipeline.
 *
 * The welcome email is built from exactly the same function, with exactly
 * the same arguments, as the real send. That is the point: a preview built
 * any other way proves nothing about the email that actually goes out.
 *
 *   npm run preview:emails -- <out-dir> [chapter-slug] [address]
 */
import { writeFileSync } from "node:fs";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../src/db";
import { crmVisitors } from "../src/db/schema";
import { buildCrmReminderEmail } from "../src/lib/email/crm-reminder-email";
import { buildCrmWelcomeEmail } from "../src/lib/email/crm-welcome-email";
import { chapterCrmSignUpUrl, chapterCrmUrl } from "../src/lib/crm-host";
import { getChapterBySlug } from "../src/lib/chapters";
import { getChapterSettingsFor } from "../src/lib/settings";
import { SITE_CHAPTER_SLUG } from "../src/lib/chapter-host";

const out = process.argv[2];
if (!out) throw new Error("Pass an output directory.");
const slug = process.argv[3] ?? SITE_CHAPTER_SLUG;
const address = process.argv[4] ?? "member@example.co.uk";

async function main() {
  const chapter = await getChapterBySlug(slug);
  if (!chapter) throw new Error(`No chapter with the slug "${slug}".`);
  const settings = await getChapterSettingsFor(chapter.id);

  // The real counts, so the sentence about who is waiting is the real one.
  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      unclaimed: sql<number>`count(*) filter (where ${crmVisitors.ownerMemberId} is null)::int`,
    })
    .from(crmVisitors)
    .where(
      and(eq(crmVisitors.chapterId, chapter.id), isNull(crmVisitors.archivedAt)),
    );

  const welcome = buildCrmWelcomeEmail({
    settings,
    member: { firstName: address.split(/[.@]/)[0] ?? "there", email: address },
    crmUrl: chapterCrmUrl(chapter.slug),
    signUpUrl: chapterCrmSignUpUrl(chapter.slug),
    toolkitUrl: chapterCrmUrl(chapter.slug, "/toolkit"),
    unclaimedCount: counts?.unclaimed ?? 0,
    totalCount: counts?.total ?? 0,
  });

  const token = "EXAMPLE-TOKEN";
  const first = buildCrmReminderEmail({
    settings, memberFirstName: "Harry", visitorName: "Dave Mason",
    visitorCompany: "Mason Plumbing", attempt: 1, maxAttempts: 4,
    yesUrl: chapterCrmUrl(chapter.slug, `/r/${token}/yes`),
    noUrl: chapterCrmUrl(chapter.slug, `/r/${token}/no`),
  });
  const last = buildCrmReminderEmail({
    settings, memberFirstName: "Harry", visitorName: "Dave Mason",
    visitorCompany: "Mason Plumbing", attempt: 4, maxAttempts: 4,
    yesUrl: chapterCrmUrl(chapter.slug, `/r/${token}/yes`),
    noUrl: chapterCrmUrl(chapter.slug, `/r/${token}/no`),
  });

  writeFileSync(`${out}/welcome.html`, welcome.html);
  writeFileSync(`${out}/reminder-first.html`, first.html);
  writeFileSync(`${out}/reminder-last.html`, last.html);

  console.log(`chapter: ${chapter.name} (${chapter.slug})`);
  console.log(`welcome subject: ${welcome.subject}`);
  console.log(`addressed to: ${address}`);
  console.log(`pipeline: ${counts?.unclaimed ?? 0} unclaimed of ${counts?.total ?? 0}`);

  // Printed as well as rendered, because the links are the whole point of
  // looking at this and they are quicker to check as a list.
  console.log("\nevery link in the welcome email:");
  for (const url of new Set(welcome.html.match(/https?:\/\/[^"'\s]+/g) ?? [])) {
    console.log(`  ${url.replace(/&amp;/g, "&")}`);
  }
  console.log("\nand in a reminder:");
  for (const url of new Set(first.html.match(/https?:\/\/[^"'\s]+/g) ?? [])) {
    console.log(`  ${url.replace(/&amp;/g, "&")}`);
  }

  console.log(`\nwritten to ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
