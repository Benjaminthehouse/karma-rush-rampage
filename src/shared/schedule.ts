// What the daily Rush and Live Party may deal, the named days, and the three teams.
// Client and server both read this file, so the two sides always agree.
import { hashStr } from './rng';

/**
 * The games Today's Rush and Live Party draw from. It is a list of names, not
 * "everything except…": a new mini-game is playable in Practice and the Arcade
 * the moment its files exist, and joins the Rush only when it is added here.
 */
export const RUSH_POOL: string[] = [
  'aitaverdict',
  'anypercent',
  'automodsays',
  'bananascale',
  'cakeday',
  'chartcrime',
  'controversial',
  'copypasta',
  'crosspost',
  'deepfry',
  'dodge',
  'dumpsterfire',
  'firstcomment',
  'flair',
  'fridaydeploy',
  'haikubot',
  'hypeballoon',
  'jackpot',
  'maincharacter',
  'modmail',
  'modqueue',
  'notarobot',
  'npccheck',
  'oddlystack',
  'poll',
  'popuppanic',
  'regenerate',
  'repostradar',
  'rugpull',
  'selfpromo',
  'servers',
  'sideeye',
  'slashs',
  'sortbynew',
  'stonks',
  'tothemoon',
  'upvote',
  'voidcanvas',
  'worksonmine',
];

/** A named day: each UTC weekday has a name and a host from the cast. */
export type DayTheme = { name: string; host: string };

/** Indexed by UTC weekday, Sunday first. `host` is a cast id (`actor(host)`). */
export const THEMES: DayTheme[] = [
  { name: 'Lurker Sunday', host: 'lurker' },
  { name: 'Mod Monday', host: 'modbear' },
  { name: 'Troll Tuesday', host: 'troll' },
  { name: 'Stonks Wednesday', host: 'ape' },
  { name: 'Bot Or Not Thursday', host: 'automod' },
  { name: 'Read-Only Friday', host: 'dev' },
  { name: 'Caturday', host: 'op' },
];

const DAY_MS = 86_400_000;
const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The theme of a `YYYY-MM-DD` UTC day. */
export function themeFor(day: string): DayTheme {
  const at = dayStart(day);
  return THEMES[Number.isFinite(at) ? new Date(at).getUTCDay() : 0];
}

/** Rush #1 was played on this UTC day. */
export const LAUNCH_DAY = '2026-12-01';

/** "Rush #12": which daily Rush a day is, counting from launch day. Never below 1. */
export function rushNumber(day: string): number {
  const n = Math.round((dayStart(day) - dayStart(LAUNCH_DAY)) / DAY_MS) + 1;
  return Number.isFinite(n) ? Math.max(1, n) : 1;
}

/** The three teams are the game's three buttons. */
export type TeamId = 0 | 1 | 2;
export const TEAM_NAMES = ['RED', 'GREEN', 'BLUE'] as const;

/** A player's team is fixed by their name: nothing to choose, nothing to store. */
export const teamOf = (name: string): TeamId => (hashStr(`team:${name.toLowerCase()}`) % 3) as TeamId;

/** A team's score for a day is the sum of its best this-many runs, so no run ever hurts its team. */
export const TEAM_BEST = 5;
