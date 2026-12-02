import {
  roundCountFor,
  roundNumberFor,
  type WorkshopState,
} from "@/lib/workshop/config";

/**
 * What each stage of the night is called, in one place.
 *
 * There were three copies of this: the board's, the phone's and the admin
 * panel's, each a hand-written map from state to label. That was survivable
 * while a round was always called the same thing. It stopped being
 * survivable the moment the numbering started moving -- a chapter that runs
 * the category round calls the own-team round "round 2" and the free-for-all
 * "round 3", and three independent maps cannot be relied on to agree about
 * that. The failure mode is the projector saying round 2 while the host says
 * round 3, in front of the room, which is exactly the kind of thing that
 * makes a session feel like it is being made up as it goes.
 *
 * So the numbering is worked out once, from the chapter's own shape, and the
 * three audiences differ only in tone: the board is read from four metres,
 * the phone is read by somebody holding it, and the panel is read by whoever
 * is driving.
 */

export type NightShape = {
  powerTeams: boolean;
  categoryRound: boolean;
};

/** "Round 2" where the night has more than one round, else "". */
function roundName(state: WorkshopState, shape: NightShape): string {
  const number = roundNumberFor(state, shape);
  return number === null ? "" : `Round ${number}`;
}

/** What the NEXT round is called, for the pauses that announce it. */
function nextRoundName(state: WorkshopState, shape: NightShape): string {
  const next = state === "seatsReady" && shape.powerTeams ? "round1" : "round2";
  const name = roundName(next, shape);
  return name === "" ? "" : `${name} · `;
}

/** The line in the top right of the board. */
export function boardStageLabel(
  state: WorkshopState,
  shape: NightShape,
): string {
  const single = roundCountFor(shape) === 1;

  switch (state) {
    case "waiting":
      // Names what is about to happen rather than the fact of waiting: the
      // room is looking at this while it signs in.
      if (shape.categoryRound) return `${roundName("categories", shape)} · the seats you want`;
      if (shape.powerTeams) return `${roundName("round1", shape)} · own team seats`;
      return "Ready to start";
    case "categories":
      return `${roundName("categories", shape)} · the seats you want`;
    case "seatsReady":
      return shape.powerTeams
        ? `Next: ${nextRoundName(state, shape)}own team seats`
        : `Next: ${nextRoundName(state, shape)}any seat`;
    case "round1":
      return `${roundName("round1", shape)} · own team seats`;
    case "break":
      return `Next: ${nextRoundName(state, shape)}any seat`;
    case "round2":
      return single ? "Any seat" : `${roundName("round2", shape)} · any seat`;
    default:
      // Whether the night was scored decides whether "scores" is the right
      // word for what is on the screen.
      return shape.powerTeams ? "Final scores" : "The room's total";
  }
}

/** The line across the top of a member's phone. */
export function phoneStageLabel(
  state: WorkshopState,
  shape: NightShape,
): string {
  const single = roundCountFor(shape) === 1;

  switch (state) {
    case "waiting":
      return "Waiting to start";
    case "categories":
      return `${roundName("categories", shape)} · name the seats`;
    case "seatsReady":
      return "Seats are set";
    case "round1":
      return `${roundName("round1", shape)} · your team only`;
    case "break":
      return `${roundName("round1", shape)} finished`;
    case "round2":
      return single ? "Any seat" : `${roundName("round2", shape)} · any seat`;
    default:
      return "All done";
  }
}

/** What whoever is driving the session sees, in the panel and its buttons. */
export function adminStageLabel(
  state: WorkshopState,
  shape: NightShape,
): string {
  const single = roundCountFor(shape) === 1;

  switch (state) {
    case "waiting":
      return "Waiting to start";
    case "categories":
      return `${roundName("categories", shape)} — collecting seats`;
    case "seatsReady":
      return "Seats collected — ready to go";
    case "round1":
      return `${roundName("round1", shape)} — own team seats`;
    case "break":
      return "Between rounds";
    case "round2":
      return single ? "The round is running" : `${roundName("round2", shape)} — any seat`;
    case "ended":
      return "Ended — total revealed";
    case "slide1":
      return "Slide 1 — why we grow";
    case "slide2":
      return "Slide 2 — what it means";
  }
}

/** The big button: the one move that is right from here. */
export function nextStage(
  state: WorkshopState,
  shape: NightShape,
): { label: string; state: WorkshopState } | null {
  switch (state) {
    case "waiting":
      if (shape.categoryRound) {
        return {
          label: `Start ${roundName("categories", shape).toLowerCase() || "the round"} — name the seats`,
          state: "categories",
        };
      }
      return shape.powerTeams
        ? { label: "Start round 1", state: "round1" }
        : { label: "Start the round", state: "round2" };
    case "seatsReady":
      return shape.powerTeams
        ? {
            label: `Start ${roundName("round1", shape).toLowerCase()} — own team seats`,
            state: "round1",
          }
        : {
            label: `Start ${roundName("round2", shape).toLowerCase() || "the round"} — any seat`,
            state: "round2",
          };
    case "break":
      return {
        label: `Start ${roundName("round2", shape).toLowerCase() || "the round"} — any seat`,
        state: "round2",
      };
    case "ended":
      return { label: "Show slide 1 — why we grow", state: "slide1" };
    case "slide1":
      return { label: "Show slide 2 — what it means", state: "slide2" };
    default:
      return null;
  }
}
