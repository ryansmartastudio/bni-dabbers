import { isMeetingDay } from "@/lib/meeting-date";

/**
 * The facts about a chapter that the chapter itself keeps up to date.
 *
 * Until now these lived in two places and neither was reachable by most of
 * the people who need them. The platform admin area can edit any chapter, but
 * only Ryan and Harry can open it. The website's own settings screen can edit
 * these fields properly -- for exactly one chapter, because it is that
 * chapter's marketing site. So a new chapter that moved venue had to ask
 * somebody to go and change it for them.
 *
 * This is the narrow middle: the handful of fields that describe when and
 * where the chapter meets, editable from inside the CRM by the chapter's own
 * admins. Deliberately NOT the chapter's open seats, its PALMS figures or how
 * its workshop night is shaped -- those change what the board and the closing
 * slides say, and they stay with whoever sets a chapter up.
 *
 * The venue and the timings are not decoration. They are written into six
 * invite templates, the printed poster, the reminder emails and the workshop
 * slides, which is the whole reason this needs to be self-service: a chapter
 * that moves venue and cannot say so is sending people to the wrong hotel.
 *
 * The shape and the rules are here, with no database in them, because the
 * form checks the same rules the server does -- one copy, not two. The reads
 * and writes are in lib/platform/chapter-details.ts.
 */

export type ChapterDetails = {
  name: string;
  venueName: string;
  venueAddress: string;
  meetingDay: string;
  meetingStart: string;
  meetingEnd: string;
  websiteUrl: string;
};

export type DetailsResult = { ok: true } | { ok: false; error: string };

/** 24-hour, as the templates and the printed sheet render it. */
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * What is wrong with this, in the words the admin needs.
 *
 * Pure, so the form and the action check the same rule rather than two
 * versions of it, and so it can be tested without a chapter.
 */
export function detailsProblem(details: ChapterDetails): string | null {
  if (details.name.trim() === "") return "The chapter needs a name.";
  if (details.name.trim().length > 80) {
    return "That name is too long for the board and the poster.";
  }
  if (details.venueName.trim() === "") {
    return "Say where the chapter meets — it is in every invitation.";
  }
  // An unparseable day silently empties the date out of every invite
  // template, so this is the one field that cannot be free text.
  if (!isMeetingDay(details.meetingDay)) {
    return "Pick the day of the week the chapter meets.";
  }
  if (!TIME.test(details.meetingStart.trim())) {
    return "Start time needs to look like 06:45.";
  }
  if (!TIME.test(details.meetingEnd.trim())) {
    return "End time needs to look like 08:30.";
  }
  if (details.meetingEnd.trim() <= details.meetingStart.trim()) {
    return "The meeting cannot end before it starts.";
  }
  const site = details.websiteUrl.trim();
  if (site !== "" && !/^https?:\/\/\S+\.\S+/.test(site)) {
    return "The website address needs to start with https:// — or leave it blank.";
  }
  return null;
}
