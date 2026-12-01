// One switch per risky feature, so anything that has not been confirmed on a real phone
// inside the Reddit app can be turned off in one line without a revert.
export const FLAGS = {
  /** Team Red, Green, Blue: the three-way bar, the team line on the result, the team flair. */
  teams: true,
  /** The app's own comments when a day closes and opens (podium, link to today, question). */
  rolloverComments: true,
  /** Stickying today's post and unstickying yesterday's. */
  rolloverSticky: true,
  /** Freezing a solo run when the app goes to the background, and resuming on return. */
  pause: true,
  /** Opening straight on GET READY when today's run is unplayed, not on the menu. */
  straightIn: false,
  /** Showing the frozen scene behind each round's instructions. */
  scenePreview: false,
  /** On the always-on post: a run dealt before 00:00 UTC and handed in after it counts for the day it was dealt. */
  midnightRun: true,
} as const;
