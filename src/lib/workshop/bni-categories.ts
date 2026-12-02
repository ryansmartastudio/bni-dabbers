import { normaliseText } from "@/lib/workshop/normalise";
import type { TeamId } from "@/lib/workshop/config";

/**
 * The trades a BNI room is likely to want, as a list to tap rather than type.
 *
 * The category round asks everybody in the room what they want sitting in it,
 * and the honest answer is that most of what any chapter wants is on a list
 * of about a hundred classifications that every chapter shares. Making
 * somebody type "Commercial insurance broker" on a phone, in a room, against
 * a two-minute clock, is how you get four spellings of it on the wall.
 *
 * So the phone offers this and a free-text box. The box matters as much as
 * the list -- the one seat a chapter really needs is often the one nobody
 * else has thought of -- but it should be the second thing somebody reaches
 * for, not the only thing.
 *
 * Grouped by power team for two reasons. It is how the phone can show
 * twenty-five things instead of a hundred, and it means a category picked
 * from the list arrives already knowing its team, rather than being guessed
 * at by a word matcher. The guess is only needed for what people type
 * themselves.
 *
 * Deliberately NOT the chapter's own seats: this is the same list for
 * everybody, which is what makes it a list of trades rather than one
 * chapter's gaps. A chapter's own seats are already on the board.
 */

export type CategoryGroup = {
  teamId: TeamId;
  /** The team's name is the heading the phone shows above the group. */
  categories: readonly string[];
};

export const BNI_CATEGORIES: readonly CategoryGroup[] = [
  {
    teamId: "pt",
    categories: [
      "Architect",
      "Bricklayer",
      "Builder",
      "CCTV & security",
      "Damp proofing",
      "Driveways & resin",
      "Electrician",
      "Fencing",
      "Flooring",
      "Groundworks",
      "Heating engineer",
      "Joiner / carpenter",
      "Kitchen & bathroom installer",
      "Landscaper",
      "Locksmith",
      "Painter & decorator",
      "Plasterer",
      "Plumber",
      "Property developer",
      "Quantity surveyor",
      "Roofer",
      "Scaffolding",
      "Solar & renewables",
      "Structural engineer",
      "Tiler",
      "Window & door installer",
    ],
  },
  {
    teamId: "hl",
    categories: [
      "Beauty & aesthetics",
      "Caterer",
      "Childcare / nursery",
      "Chiropractor / osteopath",
      "Conveyancing solicitor",
      "Dentist",
      "Driving instructor",
      "Estate agent",
      "Family solicitor",
      "Florist",
      "Funeral director",
      "Hairdresser / barber",
      "Independent financial adviser",
      "Interior designer",
      "Later-life care",
      "Lettings agent",
      "Mortgage broker",
      "Nutritionist",
      "Optician",
      "Personal trainer",
      "Physiotherapist",
      "Private client solicitor",
      "Probate solicitor",
      "Removals & storage",
      "Travel agent",
      "Will writer",
    ],
  },
  {
    teamId: "bs",
    categories: [
      "Accountant",
      "Asset finance",
      "Bookkeeper",
      "Business coach",
      "Business consultant",
      "Card payments / merchant services",
      "Commercial cleaning",
      "Commercial insurance broker",
      "Commercial property agent",
      "Commercial solicitor",
      "Courier & logistics",
      "Cyber security",
      "Employment solicitor",
      "Energy & utilities broker",
      "Facilities management",
      "Health & safety consultant",
      "HR consultant",
      "Invoice finance",
      "IT support",
      "Office supplies",
      "Personal lines insurance broker",
      "Print",
      "Recruitment",
      "Software development",
      "Telecoms",
      "Training provider",
      "Waste management",
    ],
  },
  {
    teamId: "mv",
    categories: [
      "Animation",
      "Branding",
      "Commercial photographer",
      "Content marketing",
      "Copywriter",
      "CRM consultant",
      "Drone & aerial",
      "Email marketing",
      "Event planner",
      "Exhibition stands",
      "Graphic design",
      "Illustrator",
      "Market research",
      "Paid ads / PPC",
      "Podcast production",
      "PR",
      "Promotional products",
      "SEO",
      "Signage",
      "Social media management",
      "Vehicle wrapping",
      "Videographer",
      "Web design",
    ],
  },
];

/** Every predefined category, flat and A–Z, for a chapter with no grouping. */
export function allBniCategories(): string[] {
  return BNI_CATEGORIES.flatMap((group) => group.categories).sort((a, b) =>
    a.localeCompare(b, "en-GB", { sensitivity: "base" }),
  );
}

const BY_NAME = new Map<string, { teamId: TeamId; name: string }>(
  BNI_CATEGORIES.flatMap((group) =>
    group.categories.map(
      (name) =>
        [normaliseText(name), { teamId: group.teamId, name }] as const,
    ),
  ),
);

/**
 * The list's own entry for a typed name, if it has one.
 *
 * Lets somebody who types "accountant" land on the same seat as somebody who
 * tapped Accountant, spelled and capitalised the way the list spells it. Two
 * entries for one trade, one of them lower case, is the thing the room would
 * notice on the wall.
 */
export function matchBniCategory(
  name: string,
): { teamId: TeamId; name: string } | null {
  return BY_NAME.get(normaliseText(name)) ?? null;
}
