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
  'worksonmine',
];

/**
 * Games taken out of play for now: never dealt, and not offered in Practice or the Arcade.
 * They stay loadable, so a day the server already dealt with one in it still plays.
 * Bring one back by deleting it here (and adding it to RUSH_POOL if it should be dealt).
 */
export const SHELVED: string[] = ['voidcanvas'];

/**
 * What the thumbs actually do. `kind` is the feel of a game; the family is the verb a
 * player recognises as "this one again", so a day never holds two games of one family.
 * A game that is not listed is the only one of its family.
 */
export const FAMILY: Record<string, string> = {
  // Each button owns a lane: press the lanes showing the bad thing.
  popuppanic: 'laneguard',
  notarobot: 'laneguard',
  banevasion: 'laneguard',
  dumpsterfire: 'laneguard',
  regenerate: 'laneguard',
  stonks: 'laneguard',
  // Go while nobody is looking, stop when they look.
  selfpromo: 'sneak',
  sideeye: 'sneak',
  // A colour, or a row of them, is shown: press it.
  upvote: 'colour',
  rant: 'colour',
  voidcanvas: 'colour',
  copypasta: 'colour',
  tinypiano: 'colour',
  commentchain: 'colour',
  // Something moves: stop it on the mark.
  jackpot: 'stop',
  ninetynine: 'stop',
  oddlystack: 'stop',
  peak: 'stop',
  microwave: 'stop',
  // Let it grow, get out before it breaks.
  rugpull: 'luck',
  hypeballoon: 'luck',
  // Read three numbers, pick the biggest (or the smallest).
  chartcrime: 'biggest',
  sortbynew: 'biggest',
  sortbytop: 'biggest',
  votemath: 'biggest',
  // Judge three amounts by eye.
  bananascale: 'eyeball',
  poll: 'eyeball',
  // Press the colour it says, unless.
  automodsays: 'obey',
  slashs: 'obey',
  flair: 'obey',
  fridaydeploy: 'obey',
  // Red and blue in turn, green acts.
  modmail: 'alternate',
  anypercent: 'alternate',
  tothemoon: 'alternate',
  servers: 'alternate',
  // Pick the one of three that is different.
  sixfingers: 'spot',
  npccheck: 'spot',
  repostradar: 'spot',
  cookiewall: 'spot',
  worksonmine: 'spot',
  // One thing, three bins.
  modqueue: 'file',
  aitaverdict: 'file',
  settleit: 'file',
};

/** The family of a game: its entry in `FAMILY`, or a family of its own. */
export const familyOf = (id: string): string => FAMILY[id] ?? id;

/** Pairs from different families that still tell the same joke, so they never share a day. */
export const NEVER_TOGETHER: [string, string][] = [['stonks', 'tothemoon']];

/** True when two games may not share a day: one family, or a pair in `NEVER_TOGETHER`. */
export const clash = (a: string, b: string): boolean =>
  familyOf(a) === familyOf(b) || NEVER_TOGETHER.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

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

/**
 * Each host's pack: the games that give their day its flavour. The daily draw takes two
 * of them where it can and never more, so a day is never five of one joke. A pack may
 * name a game that is not in `RUSH_POOL` yet; it counts from the day it joins the pool.
 */
export const PACKS: Record<string, string[]> = {
  lurker: ['sortbynew', 'sortbytop', 'crosspost', 'repostradar', 'firstcomment'],
  modbear: ['modqueue', 'modmail', 'banevasion', 'flair', 'selfpromo', 'aitaverdict', 'dumpsterfire', 'poll'],
  troll: ['slashs', 'rant', 'controversial', 'rugpull', 'deepfry', 'dodge', 'cookiewall'],
  ape: ['stonks', 'rugpull', 'tothemoon', 'jackpot', 'hypeballoon', 'chartcrime'],
  automod: ['notarobot', 'npccheck', 'sixfingers', 'regenerate', 'haikubot', 'automodsays', 'repostradar'],
  dev: ['fridaydeploy', 'worksonmine', 'servers', 'anypercent', 'popuppanic', 'microwave'],
  op: ['cakeday', 'oddlystack', 'maincharacter', 'bananascale', 'upvote', 'firstcomment', 'copypasta'],
};

/** One slot of a hand-picked day: a game, or `[first choice, fallback]`. */
export type FeaturedEntry = string | [string, string];

/**
 * Hand-picked line-ups, by UTC day: the hackathon's judging days. A slot plays the first
 * of its games that is in the pool the day it is dealt, so a game that is still being
 * built or reworked is named first with a game from `RUSH_POOL` behind it.
 *
 * What the table keeps to, and `npm test` checks: no family twice in a day; no game within
 * two days of its last showing, counting the fallbacks; timing games in slots 1 to 3 only;
 * at most two of a kind, never back to back; no day made of one host's pack; at most five
 * of the ten days end on a mash game, and every closer is one whose review rates it
 * comfortable for a person at level 4 (slot 5 is always the hardest level).
 */
export const FEATURED: Record<string, FeaturedEntry[]> = {
  '2026-12-08': ['upvote', 'slashs', 'cakeday', 'deepfry', 'bananascale'], // Troll Tuesday
  '2026-12-09': ['stonks', 'automodsays', 'rugpull', 'modmail', 'modqueue'], // Stonks Wednesday
  '2026-12-10': ['npccheck', 'selfpromo', ['ratelimit', 'jackpot'], 'haikubot', 'notarobot'], // Bot Or Not Thursday
  '2026-12-11': ['fridaydeploy', 'worksonmine', 'hypeballoon', 'aitaverdict', 'anypercent'], // Read-Only Friday
  '2026-12-12': ['firstcomment', ['editthanks', 'repostradar'], 'oddlystack', 'maincharacter', 'upvote'], // Caturday
  '2026-12-13': ['sideeye', ['dontbreak', 'flair'], 'dodge', 'crosspost', 'sortbynew'], // Lurker Sunday
  '2026-12-14': ['dumpsterfire', 'cakeday', 'npccheck', 'automodsays', 'modqueue'], // Mod Monday
  '2026-12-15': ['deepfry', 'slashs', ['ninjaedit', 'worksonmine'], ['banevasion', 'copypasta'], 'anypercent'], // Troll Tuesday
  '2026-12-16': ['haikubot', 'bananascale', 'jackpot', ['editthanks', 'aitaverdict'], 'stonks'], // Stonks Wednesday
  '2026-12-17': ['notarobot', 'repostradar', 'hypeballoon', 'modmail', 'sortbynew'], // Bot Or Not Thursday
};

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
