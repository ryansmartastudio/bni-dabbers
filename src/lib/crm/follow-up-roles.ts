/**
 * Who may do what in the visitor follow-up process.
 *
 * Four kinds of person, and the shape of it is unusual enough to be worth
 * stating: every member of the chapter can SEE everything -- every visitor,
 * every phone number, the board and the stats -- and almost none of them can
 * change anything. That is what Harry asked for and Ryan confirmed out loud
 * rather than by omission, because it means thirty-six people at Dabbers can
 * read a visitor's mobile number.
 *
 * The fourth kind is the interesting one. A member with no role at all can
 * still work the record they were given: if somebody put your name against
 * an action, you can rate, note, send and move that one visitor, because
 * otherwise the person doing the work has to ask the person who assigned it
 * to click the buttons.
 *
 * Roles are stored per member rather than read off their BNI title. That was
 * Ryan's call against my suggestion, and his reason stands up: chapter_roles
 * is free text typed per member, Saltline has none of it filled in, and a
 * permission that depends on somebody spelling "Visitor Orientation" the
 * same way twice is not a permission.
 */

export const FOLLOW_UP_ROLES = ["lt", "vo", "dc"] as const;
export type FollowUpRole = (typeof FOLLOW_UP_ROLES)[number];

export function isFollowUpRole(value: string): value is FollowUpRole {
  return (FOLLOW_UP_ROLES as readonly string[]).includes(value);
}

/** The label a person sees, since "vo" means nothing on a screen. */
export const ROLE_LABELS: Record<FollowUpRole, string> = {
  lt: "Leadership Team",
  vo: "Visitor Orientation Coordinator",
  dc: "Director Consultant",
};

export type FollowUpCapability =
  /** See the records, the board and the stats. Every member. */
  | "view"
  /** Rate 1, 2 or 3, and write notes. */
  | "rate"
  /** Add a follow-up action, or mark one done. */
  | "act"
  /** Send the application link, by email or WhatsApp. */
  | "send"
  /** Move a card along the conversion board. */
  | "move"
  /** Take the weekly report in. */
  | "upload"
  /** Add a walk-in who was not on the report. */
  | "add_visitor"
  /** Change a name, company, email, phone or who invited them. */
  | "edit_contact"
  /** Take somebody out of the VO process, or put them back. */
  | "remove_from_vo"
  /** Fold one record into another. */
  | "merge"
  /** The chapter's application link, sign-off and meeting calendar. */
  | "edit_settings"
  /** Hide a record. Not a delete: nothing here is unrecoverable. */
  | "archive";

export type FollowUpActor = {
  roles: readonly FollowUpRole[];
  /**
   * A chapter admin, or one of the two platform admins.
   *
   * Treated as leadership. They are the people called when something is
   * stuck, and a permission system that locks them out of the thing they
   * were called about is a permission system nobody keeps.
   */
  isAdmin: boolean;
  /**
   * Whether this person owns an action on the record in question.
   *
   * Per record, so it has to be passed in rather than read off the member.
   */
  ownsAction?: boolean;
};

/** Everything leadership and the VO coordinator can do. */
const RUNS_THE_PROCESS: FollowUpCapability[] = [
  "view", "rate", "act", "send", "move",
  "upload", "add_visitor", "edit_contact", "remove_from_vo", "merge",
];

/** What somebody can do to a record purely because it was given to them. */
const OWNS_THE_ACTION: FollowUpCapability[] = [
  "view", "rate", "act", "send", "move",
];

export function can(
  actor: FollowUpActor,
  capability: FollowUpCapability,
): boolean {
  // Everybody in the chapter sees everything. Deliberate, and confirmed.
  if (capability === "view") return true;

  const has = (role: FollowUpRole) => actor.roles.includes(role);
  const leads = actor.isAdmin || has("lt") || has("vo") || has("dc");

  // The chapter's own settings are a narrower gate than running the
  // process: the application link and the meeting calendar change what
  // every message says and what every statistic divides by.
  if (capability === "edit_settings") {
    return actor.isAdmin || has("vo") || has("dc");
  }

  // Hiding a record is the one thing that takes something away from
  // everybody else, so it stays with the Director Consultant.
  if (capability === "archive") return actor.isAdmin || has("dc");

  if (leads && RUNS_THE_PROCESS.includes(capability)) return true;

  // And the person actually doing the work, on their own record only.
  return Boolean(actor.ownsAction) && OWNS_THE_ACTION.includes(capability);
}

/** For a screen that needs to show or hide several things at once. */
export function capabilitiesOf(actor: FollowUpActor): FollowUpCapability[] {
  const all: FollowUpCapability[] = [
    "view", "rate", "act", "send", "move", "upload", "add_visitor",
    "edit_contact", "remove_from_vo", "merge", "edit_settings", "archive",
  ];
  return all.filter((capability) => can(actor, capability));
}

/** Only the roles this app knows, so a stray string grants nothing. */
export function rolesFrom(stored: readonly string[] | null | undefined): FollowUpRole[] {
  return (stored ?? []).filter(isFollowUpRole);
}
