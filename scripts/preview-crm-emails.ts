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
import { buildActionAssignedEmail } from "../src/lib/email/crm-action-assigned-email";
import { buildCrmDigestEmail } from "../src/lib/email/crm-digest-email";
import { buildCrmWelcomeEmail } from "../src/lib/email/crm-welcome-email";
import {
  buildMemberLinkedEmail,
  buildMemberLinkedAdminNotice,
} from "../src/lib/email/member-linked-email";
import { buildMemberInviteEmail } from "../src/lib/email/member-invite-email";
import {
  renderEnquiryEmail,
  renderVisitorConfirmationEmail,
} from "../src/lib/email/enquiry-email";
import { chapterFromEmail } from "../src/lib/email/resend";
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

  // The morning email as it is actually sent: one message covering the
  // visitors somebody claimed AND the follow-ups they own, because somebody
  // who is both should not get two.
  const token = "EXAMPLE-TOKEN";
  const visitor = {
    name: "Dave Mason", company: "Mason Plumbing", attempt: 1, maxAttempts: 4,
    yesUrl: chapterCrmUrl(chapter.slug, `/r/${token}/yes`),
    noUrl: chapterCrmUrl(chapter.slug, `/r/${token}/no`),
  };
  const first = buildCrmDigestEmail({
    settings, memberFirstName: "Harry",
    visitors: [visitor],
    actions: [{
      visitorName: "Pat Example", action: "Ring about the cost",
      dueOn: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
      dueTime: "10:00", when: "tomorrow",
      doneUrl: chapterCrmUrl(chapter.slug, `/r/${token}/done`),
    }],
  });
  const last = buildCrmDigestEmail({
    settings, memberFirstName: "Harry",
    visitors: [{ ...visitor, attempt: 4 }],
    actions: [{
      visitorName: "Pat Example", action: "Ring about the cost",
      dueOn: new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10),
      dueTime: null, when: "late",
      doneUrl: chapterCrmUrl(chapter.slug, `/r/${token}/done`),
    }],
  });

  // The day of, which is the nudge that was missing: an action written after
  // the 08:00 run missed the day-before one entirely, so the first email
  // about it used to say "was due".
  const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const dueToday = buildCrmDigestEmail({
    settings, memberFirstName: "Harry",
    visitors: [],
    actions: [{
      visitorName: "Pat Example", action: "Ring about the application",
      dueOn: todayIso, dueTime: "10:00", when: "today",
      doneUrl: chapterCrmUrl(chapter.slug, `/r/${token}/done`),
    }],
  });

  // And the one that does not wait for the morning at all.
  const assigned = buildActionAssignedEmail({
    settings,
    ownerFirstName: "Harry",
    assignedBy: "Bex Mottershead",
    visitorName: "Pat Example",
    visitorCompany: "Example Joinery",
    action: "Ring about the application",
    dueOn: todayIso,
    dueTime: "10:00",
    today: todayIso,
    visitorUrl: chapterCrmUrl(chapter.slug, "/follow-up?visitor=example"),
  });

  // Every other email a member or a visitor of this chapter can receive.
  // All of them, because "properly branded" is a claim about the set, and
  // the ones nobody thinks to look at are where a hardcoded chapter name
  // survives -- the member invite's inbox preview said "your BNI Dabbers
  // member profile" on every chapter's invitation until this rendered it.
  const member = { firstName: "Sean", lastName: "Nolan", company: "SJP", email: address };
  const linked = buildMemberLinkedEmail({
    settings, member, signedInWith: address,
    pipelineUrl: chapterCrmUrl(chapter.slug), when: new Date(),
  });
  const linkedNotice = buildMemberLinkedAdminNotice({
    settings, member, signedInWith: address, when: new Date(),
  });
  const invite = buildMemberInviteEmail({
    settings, member,
    inviteUrl: chapterCrmUrl(chapter.slug, "/sign-up"),
  });
  const enquiry = {
    name: "Dave Mason", email: "dave@example.co.uk", phone: "07700 900000",
    company: "Mason Plumbing", message: "Could I come along as a guest?",
    sourcePath: "/visit", pageSlug: null,
  };
  const enquiryAdmin = renderEnquiryEmail({ settings, enquiry });
  const visitorReply = renderVisitorConfirmationEmail({ settings, enquiry });

  writeFileSync(`${out}/welcome.html`, welcome.html);
  writeFileSync(`${out}/reminder-first.html`, first.html);
  writeFileSync(`${out}/reminder-last.html`, last.html);
  writeFileSync(`${out}/reminder-due-today.html`, dueToday.html);
  writeFileSync(`${out}/follow-up-assigned.html`, assigned.html);
  writeFileSync(`${out}/member-linked.html`, linked.html);
  writeFileSync(`${out}/member-linked-notice.html`, linkedNotice.html);
  writeFileSync(`${out}/member-invite.html`, invite.html);
  writeFileSync(`${out}/enquiry-admin.html`, enquiryAdmin.html);
  writeFileSync(`${out}/visitor-confirmation.html`, visitorReply.html);

  console.log(`chapter: ${chapter.name} (${chapter.slug})`);
  console.log(`from:    ${chapterFromEmail(settings.chapterName)}`);
  console.log(`welcome subject: ${welcome.subject}`);
  console.log(`due-today subject: ${dueToday.subject}`);
  console.log(`assigned subject:  ${assigned.subject}`);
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

  // The check that matters for a new chapter: does any of its mail name
  // somebody else? Every one of these is rendered from its real settings, so
  // a name that is not this chapter's got there by being written in.
  const others = ["Dabbers", "Crewe Hall", "Weston Road", "Haslington"];
  const bodies: Array<[string, string]> = [
    ["welcome", welcome.html + welcome.text],
    ["reminder", first.html + first.text],
    ["reminder-due-today", dueToday.html + dueToday.text],
    ["follow-up-assigned", assigned.html + assigned.text],
    ["member-linked", linked.html + linked.text],
    ["member-linked-notice", linkedNotice.html + linkedNotice.text],
    ["member-invite", invite.html + invite.text],
    ["enquiry-admin", enquiryAdmin.html + enquiryAdmin.text],
    ["visitor-confirmation", visitorReply.html + visitorReply.text],
  ];
  console.log("\nany other chapter named in these?");
  let clean = true;
  for (const [name, body] of bodies) {
    const hits = others.filter((word) => body.includes(word));
    if (hits.length > 0) {
      clean = false;
      console.log(`  ${name}: ${hits.join(", ")}`);
    }
  }
  if (clean) console.log("  no \u2014 every one of them names only this chapter");

  console.log(`\nwritten to ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
