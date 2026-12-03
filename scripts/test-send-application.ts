/**
 * Sending somebody the application link.
 *
 * This is what a rating of 1 is for, so the thing worth proving is that it
 * refuses before it half-works: a chapter with no application link of its
 * own must not send a warm message with a blank line in it.
 *
 * Nothing here sends an email. The email path is one `sendEmail` call away
 * from what is tested, and a test that puts real mail in the air is a test
 * nobody runs twice. What IS tested is everything that decides whether that
 * call happens and what goes in it.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { chapters, crmNotes, crmVisitors } from "../src/db/schema";
import { createChapter } from "../src/lib/platform/create-chapter";
import { addWalkIn } from "../src/lib/crm/walk-in";
import { updateChapterSettings } from "../src/lib/settings";
import {
  previewApplicationMessage,
  recordWhatsAppOpened,
} from "../src/lib/crm/send-application";

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label} ${detail}`); }
}

type Row = Record<string, unknown>;
async function realCounts(): Promise<string> {
  const r = await db.execute(sql`
    select (select count(*)::int from crm_visitors) visitors,
           (select count(*)::int from crm_notes) notes`);
  return JSON.stringify(((Array.isArray(r) ? r : (r as { rows: Row[] }).rows) as Row[])[0]);
}

const LINK = "https://bni-ce.co.uk/test-chapter/en-GB/applicationregistration?chapterId=1234";

async function main() {
  const before = await realCounts();
  console.log(`BEFORE ${before}`);

  const slug = `send-test-${Date.now().toString(36)}`;
  const made = await createChapter({
    name: "BNI Sendtest", slug,
    venueName: "Nowhere", venueAddress: "Nowhere",
    meetingDay: "Thursday", meetingStart: "06:45", meetingEnd: "08:30",
    seats: [{ teamId: "pt", seatIndex: 0, name: "Roofer" }],
  });
  if (!made.ok) { check("the throwaway chapter was created", false, made.error); return finish(); }

  try {
    const added = await addWalkIn({
      chapterId: made.chapterId, byMemberId: null, byName: "Tester",
      visitor: {
        name: "Sam Sender", company: "Sender Ltd", profession: "Roofer",
        email: "sam@example.co.uk", phone: "07700 900321",
        visitDate: "2026-12-03", visitType: "first_visit",
      },
    });
    if (!added.ok) { check("a visitor to send to", false, added.error); return finish(); }
    const visitorId = added.data.id;

    console.log("\nWhat stops it going at all");
    const noLink = await previewApplicationMessage({
      chapterId: made.chapterId, visitorId,
    });
    // A new chapter has no application link: the whole reason the column
    // exists per chapter rather than as a template.
    check("a chapter with no application link is refused", !noLink.ok,
      noLink.ok ? "it built a message anyway" : noLink.error);

    await updateChapterSettings(made.chapterId, { applicationUrl: "not a url" });
    const badLink = await previewApplicationMessage({
      chapterId: made.chapterId, visitorId,
    });
    check("and so is one that isn't a web address", !badLink.ok);

    await updateChapterSettings(made.chapterId, { applicationUrl: LINK });
    const noSignOff = await previewApplicationMessage({
      chapterId: made.chapterId, visitorId,
    });
    check("a chapter with no sign-off is refused too", !noSignOff.ok);

    console.log("\nThe message itself");
    await updateChapterSettings(made.chapterId, {
      messageSignOff: "The Sendtest Visitor Host Team",
    });
    const ready = await previewApplicationMessage({
      chapterId: made.chapterId, visitorId,
    });
    check("with both set, there is a message", ready.ok,
      ready.ok ? "" : ready.error);
    if (!ready.ok) return finish();

    check("their first name is in it", ready.body.startsWith("Hi Sam,"));
    check("the chapter's own link is in it", ready.body.includes(LINK));
    check("and the chapter's own sign-off",
      ready.body.trimEnd().endsWith("The Sendtest Visitor Host Team"));
    // "BNI Sendtest" is what head office calls it; the room calls it
    // Sendtest, and a message that says otherwise reads like a mail-merge.
    check("the chapter is named the way the room names it",
      ready.body.includes("at Sendtest") && !ready.body.includes("at BNI Sendtest"),
      ready.body.split("\n")[2] ?? "");
    check("the subject says what it is",
      ready.subject === "Your application link for Sendtest", ready.subject);
    check("it goes to their email", ready.email === "sam@example.co.uk");
    check("and there is a WhatsApp link with the message in it",
      ready.whatsApp !== null && ready.whatsApp.includes("447700900321"),
      ready.whatsApp ?? "none");

    console.log("\nWhatsApp is opened, not sent");
    const opened = await recordWhatsAppOpened({
      chapterId: made.chapterId, visitorId, byMemberId: null,
    });
    check("opening it is recorded", opened.ok);

    const notes = await db.select().from(crmNotes)
      .where(eq(crmNotes.visitorId, visitorId));
    const message = notes.find((note) => note.kind === "message_sent");
    check("the log says opened rather than sent",
      message?.body.includes("opened in WhatsApp") === true,
      message?.body ?? "no message note");

    const [moved] = await db.select().from(crmVisitors)
      .where(eq(crmVisitors.id, visitorId));
    // Somebody who went to the trouble of opening WhatsApp sent it. The
    // board would be wrong by Friday if this had to be done by hand.
    check("and the card has moved to Link sent",
      moved!.followUpStage === "link_sent", String(moved!.followUpStage));
    check("with the first-reached stamp set", moved!.linkSentAt !== null);

    console.log("\nAnd the same check again, on the action itself");
    // A server action is a public endpoint, so the screen refusing is not a
    // check. Clearing the link must stop the card moving too.
    await updateChapterSettings(made.chapterId, { applicationUrl: null });
    check("a card cannot reach Link sent with no link to send",
      !(await recordWhatsAppOpened({
        chapterId: made.chapterId, visitorId, byMemberId: null,
      })).ok);
    await updateChapterSettings(made.chapterId, { applicationUrl: LINK });

    console.log("\nAnother chapter's visitor");
    check("is simply not found",
      !(await previewApplicationMessage({
        chapterId: made.chapterId,
        visitorId: visitorId.replace(/^./, "0"),
      })).ok);
  } finally {
    await db.delete(chapters).where(eq(chapters.id, made.chapterId));
  }

  const after = await realCounts();
  console.log(`\nAFTER  ${after}`);
  check("the real chapters are untouched", before === after, `${before} -> ${after}`);
  return finish();
}

function finish() {
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((error) => { console.error(error); process.exit(1); });
