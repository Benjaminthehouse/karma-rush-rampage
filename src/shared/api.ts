import type { DayTheme, TeamId } from './schedule';

export type { DayTheme, TeamId } from './schedule';

/** `avatar` is the player's Reddit avatar image, when they have one. */
export type LbEntry = { name: string; score: number; rank: number; avatar?: string };

/**
 * Someone you race: a recorded run from today, a house bot, or a live party player.
 * `live` is a party player's score so far in the round being played.
 */
export type Rival = {
  name: string;
  bot?: boolean;
  rounds: number[];
  live?: number;
  avatar?: string;
  /** Where this player stands on the day's leaderboard, for a recorded run. */
  rank?: number;
};

export type InitResponse = {
  username: string | null;
  /** The player's own Reddit avatar image, when they have one. */
  avatar?: string;
  /** The day this post belongs to (its lineup + leaderboard). */
  day: string;
  /** True when `day` is the current UTC day, i.e. the run counts for the streak. */
  isToday: boolean;
  /** Game ids of this day's five rounds, fixed the first time the day is opened. */
  lineup: string[];
  myRun: { rounds: number[]; total: number } | null;
  streak: number;
  best: number;
  leaderboard: LbEntry[];
  rank: number | null;
  players: number;
  rivals: Rival[];
  now: number;
  /** The community this post lives in, without the r/ prefix. Absent in the demo. */
  subreddit?: string;
  /** True once the player has posted this day's score as a comment. */
  shared?: boolean;
  /** True once the player chose to wear their streak as flair here. */
  flair?: boolean;
  /** Which daily Rush this day is, counting from launch day: "Rush #12". */
  number?: number;
  /** This day's name and host. */
  theme?: DayTheme;
  /** Tomorrow's name and host (never tomorrow's games). */
  tomorrow?: DayTheme;
  /**
   * Post id of the current day's Rush, when this post belongs to an older day: today's own
   * post, else the always-on post (which is always today's). Absent when neither is up yet.
   */
  todayPost?: string;
  /**
   * Yesterday's number one (the real yesterday, whichever post this is): as named in the
   * pinned comments when the day closed, else as yesterday's board stands. Absent when
   * nobody played yesterday.
   */
  champion?: Champion;
  /** The player's team: 0 red, 1 green, 2 blue. Absent for a logged-out player. */
  team?: TeamId;
  /** The three teams' scores for this day, in red, green, blue order. */
  teams?: TeamScore[];
  /** Which try at this day's run this is; above 1 after the app was reopened mid-run. */
  attempt?: number;
};

/** Yesterday's winner, shown on today's post. */
export type Champion = { name: string; score: number; avatar?: string };

/** One team's day: `score` is the sum of its best five runs, `runs` how many of its players have played. */
export type TeamScore = { score: number; runs: number };

/** Result of one of the result card's community actions. */
export type SocialResponse = { ok: boolean; message: string };

export type SubmitRequest = {
  rounds: number[];
  /**
   * The day whose five were played (`InitResponse.day`). On the always-on post a run handed in
   * after 00:00 UTC is filed under it when it is today or yesterday; without it the server
   * works the day out.
   */
  day?: string;
};
export type SubmitResponse = {
  saved: boolean;
  total: number;
  streak: number;
  best: number;
  leaderboard: LbEntry[];
  rank: number | null;
  players: number;
  /** The teams after this run was counted. */
  teams?: TeamScore[];
};

/** Sent when the countdown of a daily run begins. `day` is the day whose five are about to be played, as in `SubmitRequest`. */
export type StartRequest = { day?: string };
/** Which try at the day's run this is: 1 for the first start, more after the app was reopened mid-run. */
export type StartResponse = { attempt: number };

/**
 * Posting the score as a comment: `taunt` picks one of the sign-off lines in `TAUNTS`; `day` is
 * the day of the run being posted, as in `SubmitRequest`.
 */
export type ShareRequest = { taunt?: number; day?: string };

export type PartyPlayer = {
  name: string;
  rounds: number[];
  inMatch: boolean;
  live: number;
  avatar?: string;
  /** Has tapped READY on the instructions everyone is waiting on. */
  ready?: boolean;
};
export type PartyState = {
  /** Match id; also the seed of its lineup. Empty before the first match. */
  id: string;
  status: 'lobby' | 'running';
  startAt: number;
  /** Server time at which each round's play starts (a round still waiting shows its deadline). */
  go: number[];
  /** The round whose instructions are up and waiting for everyone's READY, or -1. */
  gate: number;
  now: number;
  you: string;
  players: PartyPlayer[];
};
export type PartyBeat = { guest?: string; matchId?: string };
export type PartyScore = { guest?: string; matchId: string; rounds: number[]; live?: number };
export type PartyReady = { guest?: string; matchId: string; round: number };

/** Sent to everyone looking at a day's post when a run is saved. The optional parts let an open post update without asking again. */
export type FeedMessage = { t: 'score'; name: string; total: number; top?: LbEntry[]; players?: number; teams?: TeamScore[] };
export type PartyMessage = { t: 'sync' };

export const feedChannel = (day: string) => `feed_${day.replace(/-/g, '_')}`;
export const partyChannel = (postId: string) => `party_${postId}`;
