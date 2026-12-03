import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  numeric,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const memberStatusEnum = pgEnum("member_status", [
  "active",
  "on_leave",
  "former",
]);

export const roleGroupEnum = pgEnum("role_group", [
  "leadership",
  "support",
  "committee",
  "none",
]);

export const memberInviteStatusEnum = pgEnum("member_invite_status", [
  "pending",
  "accepted",
  "revoked",
]);

export const pageKindEnum = pgEnum("page_kind", [
  "home",
  "location",
  "standard",
  "article",
]);

/**
 * A chapter is the tenant boundary.
 *
 * Dabbers is chapter one and, for now, the only one. The column exists on
 * every table that holds a chapter's own data so that opening this up to
 * another chapter later is configuration rather than a migration of live
 * records — which is the part that would otherwise have to happen under
 * pressure, with real visitors in the table.
 */
export const chapters = pgTable("chapters", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  /**
   * sha256 of this chapter's workshop admin secret, never the secret itself.
   *
   * It travels in a URL path and gets pasted into messages, so the database
   * should not be a second place it can leak from -- the same reasoning as
   * the reminder tokens. Null means the chapter has none set yet.
   */
  workshopAdminSecretHash: text("workshop_admin_secret_hash"),
});

export const members = pgTable("members", {
  id: uuid("id").defaultRandom().primaryKey(),
  chapterId: uuid("chapter_id")
    .notNull()
    .references(() => chapters.id, { onDelete: "cascade" }),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  company: text("company").notNull(),
  bniSeat: text("bni_seat").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  linkedinUrl: text("linkedin_url"),
  websiteUrl: text("website_url"),
  headshotUrl: text("headshot_url"),
  chapterRoles: text("chapter_roles").array().notNull().default([]),
  /**
   * Who may do what in the visitor follow-up process: "lt", "vo", "dc".
   *
   * Its own column rather than read off chapterRoles above, which already
   * holds real BNI titles like "Visitor Orientation". Deriving from those
   * was the obvious move and was turned down deliberately: they are free
   * text typed per member, one chapter has none of them filled in at all,
   * and a permission that depends on somebody spelling their job title the
   * same way twice is not a permission.
   */
  followUpRoles: text("follow_up_roles").array().notNull().default([]),
  roleGroup: roleGroupEnum("role_group").default("none").notNull(),
  notes: text("notes"),
  status: memberStatusEnum("status").default("active").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  bookletAtBottom: boolean("booklet_at_bottom").default(false).notNull(),
  slug: text("slug").unique(),
  profileHeadline: text("profile_headline"),
  profileSummary: text("profile_summary"),
  profileServices: text("profile_services").array().notNull().default([]),
  profileIdealReferral: text("profile_ideal_referral"),
  profileSourceUrl: text("profile_source_url"),
  profileGeneratedAt: timestamp("profile_generated_at", { withTimezone: true }),
  profilePublished: boolean("profile_published").default(false).notNull(),
  profileVisibility: jsonb("profile_visibility")
    .$type<ProfileVisibility>()
    .default({})
    .notNull(),
  /**
   * Should see the chapter's reports and member access. Held here rather
   * than only in Clerk because a member can be named an admin before they
   * have ever signed in, which is exactly when it is usually decided.
   */
  isChapterAdmin: boolean("is_chapter_admin").default(false).notNull(),
  /**
   * Which power team they are on, or null.
   *
   * Null is a real state, not missing data: somebody who joined after the
   * teams were drawn up picks one when they sign in to the workshop.
   */
  powerTeam: text("power_team"),
  /** When this member was emailed to say the CRM is open. */
  crmWelcomeSentAt: timestamp("crm_welcome_sent_at", { withTimezone: true }),
  clerkUserId: text("clerk_user_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const chapterSettings = pgTable("chapter_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  // One row per chapter, enforced by the unique index below. Before 0021
  // there was no chapter here at all: a single global row, read by an
  // unfiltered findFirst(), holding one chapter's venue and meeting times.
  chapterId: uuid("chapter_id")
    .notNull()
    .references(() => chapters.id, { onDelete: "cascade" }),
  chapterName: text("chapter_name").default("BNI Dabbers").notNull(),
  websiteUrl: text("website_url")
    .default("www.bni-ce.co.uk/cheshire-east-dabbers")
    .notNull(),
  venueName: text("venue_name")
    .default("Wychwood Park Hotel & Golf Club")
    .notNull(),
  venueAddress: text("venue_address")
    .default("Weston, Crewe. CW2 5GP")
    .notNull(),
  venueLogoUrl: text("venue_logo_url"),
  venuePhotoUrl: text("venue_photo_url"),
  meetingDay: text("meeting_day").default("Thursday").notNull(),
  meetingStart: text("meeting_start").default("06:45").notNull(),
  meetingEnd: text("meeting_end").default("08:30").notNull(),
  presentationSlot: text("presentation_slot"),
  educationSlot: text("education_slot"),
  trainingEvents: text("training_events"),
  charityName: text("charity_name").default("Genie's Wish").notNull(),
  charityParagraph: text("charity_paragraph"),
  charityFootnote: text("charity_footnote"),
  charityLogoUrl: text("charity_logo_url"),
  bniDabbersBankDetails: text("bni_dabbers_bank_details"),
  bniGlobalBankDetails: text("bni_global_bank_details"),
  guestPageCount: integer("guest_page_count").default(2).notNull(),
  chapterLogoUrl: text("chapter_logo_url"),
  feedbackQrUrl: text("feedback_qr_url"),
  feedbackQrLabel: text("feedback_qr_label").default("Feedback"),
  coreValues: jsonb("core_values")
    .$type<CoreValue[]>()
    .default([])
    .notNull(),
  extras: jsonb("extras").$type<Record<string, unknown>>().default({}),
  tyfcbAmount: numeric("tyfcb_amount"),
  tyfcbCurrency: text("tyfcb_currency").default("GBP"),
  tyfcbCheckedAt: timestamp("tyfcb_checked_at", { withTimezone: true }),
  tyfcbUpdatedAt: timestamp("tyfcb_updated_at", { withTimezone: true }),
  tyfcbSourceUrl: text("tyfcb_source_url"),
  tyfcbEnabled: boolean("tyfcb_enabled").default(true).notNull(),
  /**
   * The chapter's own PALMS figures, which the workshop's closing argument
   * is built on. Nullable: a chapter that has not been given its own falls
   * back to the shipped defaults, because a made-up zero would make the
   * projection say the chapter is worth nothing.
   */
  /**
   * Whether this chapter runs the workshop with power teams.
   *
   * Off means one extended round instead of two: a chapter of ten has no
   * teams to divide, so round one -- which exists to make members fill their
   * OWN team's seats first -- has nothing to divide. The seats stay grouped
   * under the four headings either way; it is only people who stop
   * belonging to one.
   */
  powerTeamsEnabled: boolean("power_teams_enabled").default(true).notNull(),
  /**
   * Whether the open seats are split under the four team headings.
   *
   * Off means one flat list. A small chapter does not think in those four
   * groups -- it has a list of seats it wants filled -- and four headings
   * over two seats each is an organising principle getting in the way of a
   * list. The seats keep their team on the row either way, so the CRM map
   * and the export are unchanged; only the board and the phone stop
   * grouping.
   */
  seatCategoriesEnabled: boolean("seat_categories_enabled")
    .default(true)
    .notNull(),
  /**
   * Whether the night is scored at all -- who added the most, and their
   * points.
   *
   * Its own column rather than riding on power teams, which conflated two
   * questions. A chapter with no teams still wants a scoreboard; it wants
   * one per MEMBER, because there are ten people in the room and they all
   * know each other.
   */
  leaderboardEnabled: boolean("leaderboard_enabled").default(true).notNull(),
  /**
   * Whether the night opens with a round that collects CATEGORIES.
   *
   * On, the room's first job is to say what it wants sitting in it, and what
   * it says becomes open seats for the rounds that follow. A chapter that
   * already knows its gaps does not need this and starts on the seat list it
   * maintains; a chapter still working them out gets the most useful ten
   * minutes of its night back, because a seat the room asked for five
   * minutes ago is a seat somebody in the room already has a name for.
   *
   * Defaults to OFF, unlike the three above. Those described how chapters
   * already ran, so their default had to be "as before". This adds a round,
   * and nobody gets an extra round because a column appeared.
   */
  categoryRoundEnabled: boolean("category_round_enabled")
    .default(false)
    .notNull(),
  /**
   * The chapter's own BNI application form, sent to a visitor rated 1.
   *
   * Not a template with an id slotted in: the two chapters' links are on
   * different hosts entirely, so this is the whole URL.
   */
  applicationUrl: text("application_url"),
  /** How a message to a visitor signs off. "Saltline Visitor Host Team". */
  messageSignOff: text("message_sign_off"),
  /**
   * The meetings that did NOT happen.
   *
   * Every meeting date is generated from the chapter's meeting day, so this
   * holds only the exceptions. That is the short list, the one a human can
   * keep right, and the one that makes "visitors per meeting" divide by a
   * true number rather than by every Thursday in the year.
   */
  meetingsNotHeld: date("meetings_not_held").array().notNull().default([]),
  visitorRate: numeric("visitor_rate"),
  conversionRate: numeric("conversion_rate"),
  referralsGivenPerMember: numeric("referrals_given_per_member"),
  referralsReceivedPerMember: numeric("referrals_received_per_member"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  uniqueIndex("chapter_settings_chapter_idx").on(table.chapterId),
]);

/**
 * The open seats a chapter is trying to fill.
 *
 * Four power teams of five, which is the shape the scoring, the seat-index
 * bounds and the radial map all assume. Only the names differ per chapter --
 * and they matter: the CRM map files a trade by its seat name, so a chapter
 * seeing somebody else's categories gets its visitors filed under "Other".
 */
export const chapterSeats = pgTable("chapter_seats", {
  id: uuid("id").defaultRandom().primaryKey(),
  chapterId: uuid("chapter_id")
    .notNull()
    .references(() => chapters.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull(),
  seatIndex: integer("seat_index").notNull(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  uniqueIndex("chapter_seats_slot_idx").on(
    table.chapterId,
    table.teamId,
    table.seatIndex,
  ),
]);

/**
 * Who may create and manage chapters.
 *
 * A third kind of admin, and not a flag on a member row: being able to create
 * chapters is not a fact about one chapter's membership, and keying it to a
 * member would mean losing it the day that member were made inactive.
 *
 * Matched on the verified email, the same way the CRM's member allowlist
 * works, so somebody can be named before they have ever signed in.
 */
export const platformAdmins = pgTable("platform_admins", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull(),
  name: text("name"),
  clerkUserId: text("clerk_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  uniqueIndex("platform_admins_email_idx").on(table.email),
]);

export const memberInvites = pgTable("member_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  memberId: uuid("member_id")
    .notNull()
    .references(() => members.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  clerkInvitationId: text("clerk_invitation_id"),
  status: memberInviteStatusEnum("status").default("pending").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  sentByUserId: text("sent_by_user_id"),
  lastEmailedAt: timestamp("last_emailed_at", { withTimezone: true }),
});

export const charityLinks = pgTable("charity_links", {
  id: uuid("id").defaultRandom().primaryKey(),
  label: text("label").notNull(),
  url: text("url").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  placement: text("placement").$type<"charity" | "cover">().default("charity").notNull(),
});

export const pages = pgTable("pages", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  kind: pageKindEnum("kind").default("standard").notNull(),
  locationName: text("location_name"),
  title: text("title").notNull(),
  metaTitle: text("meta_title").notNull(),
  metaDescription: text("meta_description").notNull(),
  heroEyebrow: text("hero_eyebrow"),
  heroImageUrl: text("hero_image_url"),
  intro: text("intro").default("").notNull(),
  sections: jsonb("sections").$type<PageSection[]>().default([]).notNull(),
  faqs: jsonb("faqs").$type<PageFaq[]>().default([]).notNull(),
  ctaHeading: text("cta_heading"),
  ctaBody: text("cta_body"),
  published: boolean("published").default(false).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  excerpt: text("excerpt"),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const enquiries = pgTable("enquiries", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  company: text("company"),
  message: text("message").notNull(),
  sourcePath: text("source_path").notNull(),
  pageSlug: text("page_slug"),
  emailedAt: timestamp("emailed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const workshopStateEnum = pgEnum("workshop_state", [
  "waiting",
  // The optional opening round, where the room says which trades it wants
  // sitting in it, and the pause after it where the board shows them the
  // list they just made. Both only ever appear for a chapter that asked for
  // them; "seatsReady" earns its place because a state can appear only once
  // in the walk the arrow keys do, the break between the contact rounds is
  // already taken, and somebody has to be able to say "right -- these are
  // your seats" before the clock starts again.
  "categories",
  "seatsReady",
  "round1",
  "break",
  "round2",
  "ended",
  "slide1",
  "slide2",
]);

/**
 * One row per run of the Contact Collector. A fresh row is created on reset so
 * test data from the rehearsal never mixes with the live session.
 */
export const workshopSessions = pgTable("workshop_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  chapterId: uuid("chapter_id")
    .notNull()
    .references(() => chapters.id, { onDelete: "cascade" }),
  state: workshopStateEnum("state").default("waiting").notNull(),
  /** Server clock is authoritative; every client derives its countdown from these. */
  round1StartedAt: timestamp("round1_started_at", { withTimezone: true }),
  round2StartedAt: timestamp("round2_started_at", { withTimezone: true }),
  round1Seconds: integer("round1_seconds").default(240).notNull(),
  round2Seconds: integer("round2_seconds").default(120).notNull(),
  /**
   * The category round's own clock.
   *
   * Its own pair rather than borrowing round one's: a chapter running all
   * three rounds needs three independent lengths, and starting the category
   * round would otherwise silently restart a contact round's timer.
   */
  categoryStartedAt: timestamp("category_started_at", { withTimezone: true }),
  categorySeconds: integer("category_seconds").default(120).notNull(),
  /** Overrides for the closing-slide constants, editable by Harry on the day. */
  constants: jsonb("constants")
    .$type<Partial<WorkshopConstantsShape>>()
    .default({})
    .notNull(),
  /** Bumped on every write so clients can skip unchanged poll responses. */
  version: integer("version").default(0).notNull(),
  /** Shared password members use to reach the portal. Set from admin. */
  portalPassword: text("portal_password"),
  isLive: boolean("is_live").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  // Only one session may be live, so a cold start under load cannot split
  // contacts across several. Scoped to the chapter rather than global: two
  // chapters running a workshop on the same Thursday is the point of tenancy.
  uniqueIndex("workshop_sessions_one_live_idx")
    .on(table.chapterId)
    .where(sql`${table.isLive}`),
]);

export const workshopContacts = pgTable(
  "workshop_contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => workshopSessions.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    /** Team of the member who submitted — scores the points. */
    submitterTeam: text("submitter_team").notNull(),
    /** Team that owns the seat — fills the seat progress. */
    seatTeam: text("seat_team").notNull(),
    /** Seat index 0-4, or -1 for the team's free-text "Other". */
    seatIndex: integer("seat_index").notNull(),
    /** Seat name, or the typed category when seatIndex is -1. */
    category: text("category").notNull(),
    contactName: text("contact_name").notNull(),
    company: text("company").notNull(),
    phone: text("phone"),
    email: text("email"),
    points: integer("points").notNull(),
    /** Which member suggested this contact, so the right person invites them. */
    submitterName: text("submitter_name"),
    /** The member who has taken on inviting them. One at a time. */
    claimedBy: text("claimed_by"),
    claimedByKey: text("claimed_by_key"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    /** Details the claimant can correct from the portal. */
    website: text("website"),
    notes: text("notes"),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    /** Lower-cased, whitespace-collapsed keys backing the dedupe indexes. */
    nameKey: text("name_key").notNull(),
    companyKey: text("company_key").notNull(),
    phoneKey: text("phone_key"),
    emailKey: text("email_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("workshop_contacts_person_idx").on(
      table.sessionId,
      table.nameKey,
      table.companyKey,
    ),
    uniqueIndex("workshop_contacts_phone_idx")
      .on(table.sessionId, table.phoneKey)
      .where(sql`${table.phoneKey} is not null`),
    uniqueIndex("workshop_contacts_email_idx")
      .on(table.sessionId, table.emailKey)
      .where(sql`${table.emailKey} is not null`),
    index("workshop_contacts_session_idx").on(table.sessionId, table.createdAt),
    index("workshop_contacts_claimed_idx").on(table.sessionId, table.claimedByKey),
  ],
);

/** Who is in the room, so the board can show a lobby before kick-off. */
export const workshopParticipants = pgTable(
  "workshop_participants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => workshopSessions.id, { onDelete: "cascade" }),
    memberName: text("member_name").notNull(),
    /** Normalised name, so a reload cannot create a second entry. */
    memberKey: text("member_key").notNull(),
    team: text("team").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("workshop_participants_member_idx").on(table.sessionId, table.memberKey),
    index("workshop_participants_session_idx").on(table.sessionId, table.joinedAt),
  ],
);

/**
 * The seats a room asked for on the night, as opposed to the ones it was given.
 *
 * Per SESSION, not per chapter. A chapter's own open seats are a settled
 * thing somebody maintains in the admin screen; one night's wishlist is not,
 * and writing it into chapter_seats would mean a brainstorm quietly rewriting
 * the chapter's seat list and every later workshop inheriting it.
 *
 * The team and index are stored rather than worked out on read, which is the
 * load-bearing decision here. A contact is filed against those two integers,
 * so ordering these A-Z on read would mean the fifth category arriving
 * renumbers the four already there -- and every contact collected against
 * them would quietly point at a different seat. The slot is handed out once,
 * at insert, and never moves.
 */
export const workshopSessionSeats = pgTable(
  "workshop_session_seats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => workshopSessions.id, { onDelete: "cascade" }),
    teamId: text("team_id").notNull(),
    seatIndex: integer("seat_index").notNull(),
    name: text("name").notNull(),
    /** Lower-cased, whitespace-collapsed, backing the one-per-trade index. */
    nameKey: text("name_key").notNull(),
    /** Who asked for it, so the board can say whose idea each seat was. */
    addedBy: text("added_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // One seat per slot, so two phones racing for the last free index in a
    // team cannot both take it and leave the board rendering one of them.
    uniqueIndex("workshop_session_seats_slot_idx").on(
      table.sessionId,
      table.teamId,
      table.seatIndex,
    ),
    // And one seat per trade. Thirty people asked at once what the chapter
    // needs will say "accountant" more than once.
    uniqueIndex("workshop_session_seats_name_idx").on(
      table.sessionId,
      table.nameKey,
    ),
  ],
);

/* ---------------------------------------------------------------------------
   The CRM.

   Deliberately NOT built on workshop_contacts. That table is the record of
   what happened in the room — round, seat, submitting team, points, and
   session-scoped unique indexes that make the scoring work. Months of
   follow-up churn would destroy it, a manually added visitor has no round or
   seat to put in its NOT NULL columns, and the next workshop has to keep
   working while this is being built. So the room's record stays as it is and
   a promotion step copies contacts across into the pipeline.
   --------------------------------------------------------------------------- */

export const crmStageEnum = pgEnum("crm_stage", [
  "to_invite",
  "invited",
  "visit_booked",
  "visited",
  "joined",
  "not_now",
]);

export const crmNoteKindEnum = pgEnum("crm_note_kind", [
  "note",
  "stage_change",
  "claim",
  "release",
  "reminder_sent",
  "reminder_answered",
  "system",
  // Everything the follow-up process can do to a record. The log already
  // carried who and when; these are the new kinds of thing that happen.
  "visit_added",
  "rated",
  "action_added",
  "action_done",
  "message_sent",
  "vo_removed",
  "vo_restored",
  "merged",
  "field_edit",
  "follow_up_stage_change",
]);

export const crmAnswerEnum = pgEnum("crm_answer", [
  "yes",
  "no",
  /** A follow-up action, marked done from the morning email. */
  "done",
]);

/* ---------------------------------------------------------------------------
   What happens after somebody actually visits.

   The pipeline above answers "are they coming?". These answer "are they
   joining?", and a record is legitimately in both at once -- visited on the
   pipeline, link sent on the board -- which is why the board has its own
   enum rather than more values on crm_stage. One would have overwritten the
   other.
   --------------------------------------------------------------------------- */

/** Straight off BNI Connect's report. Only the first two enter the process. */
export const crmVisitTypeEnum = pgEnum("crm_visit_type", [
  "first_visit",
  "repeat_visitor",
  "substitute",
  "guest",
]);

/** Joining takes the card off the board, so it is not a stage here. */
export const crmFollowUpStageEnum = pgEnum("crm_follow_up_stage", [
  "follow_up",
  "link_sent",
  "applied",
  "approved",
]);

/** The actions offered for somebody rated 3, not right now. */
export const crmActionKindEnum = pgEnum("crm_action_kind", [
  "invite_back",
  "ask_referral",
  "keep_in_touch",
  "introduce",
  "other",
]);

export const crmNotProceedingEnum = pgEnum("crm_not_proceeding", [
  "timing",
  "cost",
  "meeting_time",
  "category_clash",
  "went_quiet",
  "joined_another",
  "other",
]);

/** Why somebody was taken out of the VO process. Never automatic. */
export const crmVoRemovalEnum = pgEnum("crm_vo_removal", [
  "substitute",
  "guest",
  "existing_member",
  "duplicate",
  "not_a_fit",
  "other",
]);

export const crmVisitors = pgTable(
  "crm_visitors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chapterId: uuid("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    /** Which workshop produced this visitor. Null means someone typed them in. */
    sourceWorkshopSessionId: uuid("source_workshop_session_id").references(
      () => workshopSessions.id,
      { onDelete: "set null" },
    ),
    /** Provenance, and what makes the promotion step idempotent. */
    sourceWorkshopContactId: uuid("source_workshop_contact_id").references(
      () => workshopContacts.id,
      { onDelete: "set null" },
    ),
    stage: crmStageEnum("stage").default("to_invite").notNull(),
    name: text("name").notNull(),
    company: text("company"),
    phone: text("phone"),
    email: text("email"),
    website: text("website"),
    /** The seat or trade they would fill. */
    category: text("category"),
    /** The member who has taken on inviting them. One at a time. */
    ownerMemberId: uuid("owner_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    ownerClaimedAt: timestamp("owner_claimed_at", { withTimezone: true }),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    visitBookedFor: date("visit_booked_for"),
    visitedAt: timestamp("visited_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    addedByMemberId: uuid("added_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    /**
     * Out of the pipeline without being destroyed. Archiving is the reversible
     * option and the one the UI pushes; a permanent delete is admin-only and
     * takes the timeline with it, which is the whole reason it is not the
     * default.
     */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedByMemberId: uuid("archived_by_member_id").references(
      () => members.id,
      { onDelete: "set null" },
    ),
    /**
     * Advisory only — NOT unique. The same person met at two workshops is two
     * records that share no history, which is the rule we agreed. These keys
     * exist so adding someone can warn "there is already a Jane Smith at Acme
     * from November", not so the database can refuse them.
     */
    /* ---- After the visit ------------------------------------------------
       Built onto this record rather than beside it. A visitor invited
       through the pipeline who then turns up on BNI Connect's report is one
       person, and 221 of them were already here. */

    /**
     * The report gives these separately, and every message opens "Hi [first
     * name]". Splitting a stored full name guesses wrong on "Linda De Sa".
     */
    firstName: text("first_name"),
    lastName: text("last_name"),

    /** 1 ready to apply, 2 interested with questions, 3 not right now. */
    rating: smallint("rating"),
    ratedAt: timestamp("rated_at", { withTimezone: true }),
    ratedByMemberId: uuid("rated_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),

    followUpStage: crmFollowUpStageEnum("follow_up_stage"),
    /** "Days in this stage", and the chase thresholds, measure from here. */
    followUpStageAt: timestamp("follow_up_stage_at", { withTimezone: true }),

    /**
     * A SECOND owner, beside ownerMemberId.
     *
     * That one is the member who claimed them to invite; this is whoever
     * agreed to follow up. The brief is explicit they are different people,
     * and 221 records already carry a claim that must not be overwritten.
     */
    followUpOwnerMemberId: uuid("follow_up_owner_member_id").references(
      () => members.id,
      { onDelete: "set null" },
    ),

    /** Denormalised from crmVisits so a list of 200 needs no join per row. */
    lastVisitDate: date("last_visit_date"),
    lastVisitType: crmVisitTypeEnum("last_visit_type"),
    lastInvitedBy: text("last_invited_by"),

    voRemovedAt: timestamp("vo_removed_at", { withTimezone: true }),
    voRemovedReason: crmVoRemovalEnum("vo_removed_reason"),
    voRemovedByMemberId: uuid("vo_removed_by_member_id").references(
      () => members.id,
      { onDelete: "set null" },
    ),

    notProceedingReason: crmNotProceedingEnum("not_proceeding_reason"),
    notProceedingAt: timestamp("not_proceeding_at", { withTimezone: true }),

    /**
     * Merging keeps the record being looked at and folds the other in. The
     * other is kept and pointed here rather than deleted, so a merge made in
     * haste can be read back and the activity log still leads somewhere.
     */
    mergedIntoVisitorId: uuid("merged_into_visitor_id"),

    /**
     * First reached, never cleared.
     *
     * The conversion line counts how many EVER got this far, which the
     * current stage cannot answer: somebody who applied and then went quiet
     * still reached "applied".
     */
    linkSentAt: timestamp("link_sent_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    joinedAt: timestamp("joined_at", { withTimezone: true }),

    nameKey: text("name_key").notNull(),
    companyKey: text("company_key").notNull(),
    phoneKey: text("phone_key"),
    emailKey: text("email_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("crm_visitors_board_idx").on(table.chapterId, table.stage),
    // The board reads live rows only, so its index should too.
    index("crm_visitors_live_board_idx")
      .on(table.chapterId, table.stage)
      .where(sql`${table.archivedAt} is null`),
    index("crm_visitors_owner_idx").on(table.chapterId, table.ownerMemberId),
    index("crm_visitors_dupe_idx").on(
      table.chapterId,
      table.nameKey,
      table.companyKey,
    ),
    // Running the promotion twice must not create a second copy.
    uniqueIndex("crm_visitors_source_contact_idx")
      .on(table.sourceWorkshopContactId)
      .where(sql`${table.sourceWorkshopContactId} is not null`),
  ],
);

/**
 * One chronological story per visitor: what people wrote and what the system
 * did, in the same timeline. This is the notes feature and the audit trail at
 * once — the portal today has neither, and a release silently destroys the
 * fact that anyone ever claimed or invited them.
 */
/**
 * Every visit, not just the last one.
 *
 * A person can visit several times, and the difference between somebody
 * browsing and somebody who keeps coming back is the whole point of showing
 * it. The unique index on (visitor, date) is what makes re-uploading safe:
 * the report covers a rolling window, so consecutive weekly uploads overlap
 * by design and without it every upload would duplicate the overlap.
 */
export const crmVisits = pgTable(
  "crm_visits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => crmVisitors.id, { onDelete: "cascade" }),
    visitDate: date("visit_date").notNull(),
    visitType: crmVisitTypeEnum("visit_type").notNull(),
    /**
     * Free text, as the report writes it. NOT a member reference: it is
     * whatever BNI Connect holds, it is shown for reference only, and the
     * brief is explicit that it is not the follow-up owner.
     */
    invitedBy: text("invited_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("crm_visits_once_idx").on(table.visitorId, table.visitDate),
    index("crm_visits_date_idx").on(table.visitDate),
  ],
);

/**
 * What somebody has to do about a visitor.
 *
 * One table for all three places the brief asks for an action -- the call
 * after a 2, the chosen action after a 3, and the formal follow-up when
 * somebody is taken out of the VO process -- because they are the same
 * thing: a job, an owner and a date.
 *
 * Overdue is deliberately not a column. It means "open and past its due
 * date", which is a question about now, and a stored flag would be wrong
 * from the moment it fell due until something next rewrote it.
 */
export const crmFollowUpActions = pgTable(
  "crm_follow_up_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => crmVisitors.id, { onDelete: "cascade" }),
    /** Only the 3s choose from a list; the rest write their own. */
    kind: crmActionKindEnum("kind"),
    action: text("action").notNull(),
    ownerMemberId: uuid("owner_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    dueOn: date("due_on").notNull(),
    /** The 2s get a call with a time on it; the 3s only get a date. */
    dueTime: text("due_time"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneByMemberId: uuid("done_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdByMemberId: uuid("created_by_member_id").references(
      () => members.id,
      { onDelete: "set null" },
    ),
  },
  (table) => [
    // "My follow-ups" and the overdue count both read it this way round.
    index("crm_actions_owner_idx")
      .on(table.ownerMemberId, table.dueOn)
      .where(sql`${table.doneAt} is null`),
    index("crm_actions_visitor_idx").on(table.visitorId),
  ],
);

export const crmNotes = pgTable(
  "crm_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chapterId: uuid("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => crmVisitors.id, { onDelete: "cascade" }),
    /** Null for anything the system wrote, or a member since removed. */
    authorMemberId: uuid("author_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    kind: crmNoteKindEnum("kind").default("note").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("crm_notes_visitor_idx").on(table.visitorId, table.createdAt),
    index("crm_notes_chapter_idx").on(table.chapterId, table.createdAt),
  ],
);

/**
 * A scheduled nudge, and the single-use link that answers it.
 *
 * Only the SHA-256 of the token is stored. The token itself exists in the
 * email and nowhere else, so a copy of this table opens nothing.
 */
export const crmReminders = pgTable(
  "crm_reminders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chapterId: uuid("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => crmVisitors.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    /** 1-4. The cap is what stops this becoming spam. */
    /**
     * Set when this reminder is about a follow-up ACTION rather than about
     * whether a visitor has been invited.
     *
     * Deliberately one nullable column on the system that works rather than
     * a second reminder system: the token hashing, the three-week expiry,
     * the single-use answer and the public route are all already here, and
     * somebody who is both an action owner and a claimer should get one
     * email rather than two.
     */
    actionId: uuid("action_id").references(() => crmFollowUpActions.id, {
      onDelete: "cascade",
    }),
    attempt: integer("attempt").default(1).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    /** Stamped only once Resend has accepted it, so a crash cannot double-send. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    answer: crmAnswerEnum("answer"),
    tokenHash: text("token_hash").notNull().unique(),
    tokenExpiresAt: timestamp("token_expires_at", {
      withTimezone: true,
    }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("crm_reminders_due_idx").on(table.dueAt),
    index("crm_reminders_visitor_idx").on(table.visitorId, table.createdAt),
  ],
);

export type Chapter = typeof chapters.$inferSelect;
export type CrmVisitor = typeof crmVisitors.$inferSelect;
export type CrmVisit = typeof crmVisits.$inferSelect;
export type NewCrmVisit = typeof crmVisits.$inferInsert;
export type CrmFollowUpAction = typeof crmFollowUpActions.$inferSelect;
export type NewCrmFollowUpAction = typeof crmFollowUpActions.$inferInsert;
export type NewCrmVisitor = typeof crmVisitors.$inferInsert;
export type CrmNote = typeof crmNotes.$inferSelect;
export type CrmReminder = typeof crmReminders.$inferSelect;

export type WorkshopParticipant = typeof workshopParticipants.$inferSelect;
export type WorkshopSession = typeof workshopSessions.$inferSelect;
export type WorkshopContact = typeof workshopContacts.$inferSelect;
export type WorkshopSessionSeat = typeof workshopSessionSeats.$inferSelect;
export type NewWorkshopContact = typeof workshopContacts.$inferInsert;

type WorkshopConstantsShape = {
  membersToday: number;
  visitorRate: number;
  conversionRate: number;
  referralsGivenPerMemberMonth: number;
  referralsReceivedPerMemberMonth: number;
  tyfcbLast12Months: number;
};

export type Member = typeof members.$inferSelect;
export type NewMember = typeof members.$inferInsert;
export type MemberInvite = typeof memberInvites.$inferSelect;
export type NewMemberInvite = typeof memberInvites.$inferInsert;
export type ChapterSettings = typeof chapterSettings.$inferSelect;
export type CharityLink = typeof charityLinks.$inferSelect;
export type Page = typeof pages.$inferSelect;
export type NewPage = typeof pages.$inferInsert;
export type Enquiry = typeof enquiries.$inferSelect;
export type NewEnquiry = typeof enquiries.$inferInsert;

export type PageSection = {
  id: string;
  heading: string;
  body: string;
  imageUrl?: string | null;
};

export type PageFaq = {
  question: string;
  answer: string;
};

export type CoreValue = {
  id: string;
  title: string;
  description: string;
  iconKey: string;
  iconUrl?: string | null;
};

export type ProfileVisibility = Partial<{
  email: boolean;
  phone: boolean;
  website: boolean;
  linkedin: boolean;
  headline: boolean;
  summary: boolean;
  services: boolean;
  idealReferral: boolean;
}>;
