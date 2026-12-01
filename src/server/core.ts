// Game rules that live on the server, written against a tiny key-value
// interface so the exact same code runs on Devvit Redis and in the local mock.
import type { Champion, InitResponse, LbEntry, PartyPlayer, PartyState, Rival, StartResponse, SubmitResponse } from '../shared/api';
import {
  GAME_IDS,
  GAME_META,
  ROUNDS,
  botRounds,
  clampScore,
  dayKey,
  hashStr,
  goTimes,
  introAt,
  lineupFor,
  mulberry32,
  partyEnd,
  prevDayKey,
} from '../shared/daily';
import { FLAGS } from '../shared/flags';
import { RUSH_POOL, rushNumber, themeFor } from '../shared/schedule';

export interface Store {
  get(key: string): Promise<string | undefined | null>;
  /** `nx`: only if the key is not there yet. `expiration`: the key goes away at that moment. */
  set(key: string, value: string, options?: { nx?: boolean; expiration?: Date }): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  hGet(key: string, field: string): Promise<string | undefined | null>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<unknown>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hDel(key: string, fields: string[]): Promise<unknown>;
  /** Sets the field only if it is not there yet. */
  hSetNX(key: string, field: string, value: string): Promise<unknown>;
  /** Adds to a whole-number field (a missing one counts as 0) and returns the new value. */
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  zAdd(key: string, ...members: { member: string; score: number }[]): Promise<unknown>;
  zScore(key: string, member: string): Promise<number | undefined | null>;
  zRank(key: string, member: string): Promise<number | undefined | null>;
  zCard(key: string): Promise<number>;
  zRange(
    key: string,
    start: number,
    stop: number,
    options: { by: 'rank'; reverse?: boolean }
  ): Promise<{ member: string; score: number }[]>;
}

const lbKey = (day: string) => `lb:${day}`;
const runsKey = (day: string) => `runs:${day}`;
const userKey = (name: string) => `user:${name}`;

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export function cleanRounds(input: unknown): number[] | null {
  if (!Array.isArray(input) || input.length !== ROUNDS) return null;
  return input.map(clampScore);
}

// Reddit avatars, remembered per player. '' means "looked up, has none".
const AVATARS = 'avatars';
export const avatarKnown = async (store: Store, name: string) => (await store.hGet(AVATARS, name)) != null;
export const setAvatar = (store: Store, name: string, url: string | undefined) => store.hSet(AVATARS, { [name]: url ?? '' });
const avatarOf = async (store: Store, name: string | null) => (name ? (await store.hGet(AVATARS, name)) || undefined : undefined);
/** `{ avatar }` when the player has one, else nothing: no stray undefined fields go over the wire. */
const withAvatar = async (store: Store, name: string | null) => {
  const avatar = await avatarOf(store, name);
  return avatar ? { avatar } : {};
};

async function top(store: Store, day: string, n = 10): Promise<LbEntry[]> {
  const rows = await store.zRange(lbKey(day), 0, n - 1, { by: 'rank', reverse: true });
  return Promise.all(rows.map(async (r, i) => ({ name: r.member, score: r.score, rank: i + 1, ...(await withAvatar(store, r.member)) })));
}

async function rankOf(store: Store, day: string, name: string | null, players: number) {
  if (!name) return null;
  const asc = await store.zRank(lbKey(day), name);
  return asc === undefined || asc === null ? null : players - asc;
}

/** Up to three recorded runs from other players of this day, padded with house bots. */
/**
 * Who a player races. Not a random draw: the day's leader, someone from the top quarter and
 * someone from the middle of the pack. So the race means what the leaderboard means: beat
 * all three and you are top of the day, beat the middle one and you are in the top half.
 * House bots fill in while fewer than three other people have played.
 */
async function pickRivals(store: Store, day: string, me: string | null, players: number) {
  const rivals: Rival[] = [];
  const wanted = [1, Math.max(2, Math.round(players * 0.25)), Math.max(3, Math.round(players * 0.5))];
  const taken = new Set<number>();
  for (const want of wanted) {
    // Slide down the board past the player themselves and anyone already picked.
    for (let rank = want; rank <= players && rank < want + 4; rank++) {
      if (taken.has(rank)) continue;
      const [row] = await store.zRange(lbKey(day), rank - 1, rank - 1, { by: 'rank', reverse: true });
      if (!row || row.member === me) continue;
      const raw = await store.hGet(runsKey(day), row.member);
      const rounds = raw ? cleanRounds(JSON.parse(raw)) : null;
      if (!rounds) continue;
      taken.add(rank);
      rivals.push({ name: row.member, rounds, rank, ...(await withAvatar(store, row.member)) });
      break;
    }
  }
  for (const bot of botRounds(day)) if (rivals.length < 3) rivals.push({ ...bot, bot: true });
  return rivals;
}

async function userStats(store: Store, name: string | null, today: string) {
  if (!name) return { streak: 0, best: 0 };
  const u = await store.hGetAll(userKey(name));
  const alive = u.lastDay === today || u.lastDay === prevDayKey(today);
  return { streak: alive ? Number(u.streak) || 0 : 0, best: Number(u.best) || 0 };
}

/** The five ids stored for a day, or null when the day has not been dealt (or what is stored cannot be read). */
function storedLineup(saved: string | undefined | null): string[] | null {
  if (!saved) return null;
  try {
    const ids = JSON.parse(saved);
    if (Array.isArray(ids) && ids.length === ROUNDS) return ids.map(String);
  } catch {
    /* fall through: deal the day again */
  }
  return null;
}

/**
 * A day's lineup is frozen the first time anyone opens it, so shipping new
 * mini-games later never reshuffles a day that already has scores. A day that is
 * dealt now repeats nothing the two days before it were dealt.
 */
export async function dayLineup(store: Store, day: string): Promise<string[]> {
  const saved = await store.hGet('lineups', day);
  const frozen = storedLineup(saved);
  if (frozen) return frozen;
  const yesterday = prevDayKey(day);
  const before = await Promise.all([yesterday, prevDayKey(yesterday)].map((d) => store.hGet('lineups', d)));
  const exclude = before.flatMap((dealt) => storedLineup(dealt) ?? []);
  let ids = lineupFor(day, RUSH_POOL, { day, exclude }).map((r) => r.id);
  // Only a pool too small for the rules that never give way comes back short: deal that day plainly.
  if (ids.length < ROUNDS) ids = lineupFor(day, RUSH_POOL).map((r) => r.id);
  // Two people opening a new day at the same moment both get whichever deal was stored first.
  await store.hSetNX('lineups', day, JSON.stringify(ids));
  const first = storedLineup(await store.hGet('lineups', day));
  if (first) return first;
  // Something is stored for the day and it cannot be read (even an empty value): replace it, so the day is frozen from here on.
  await store.hSet('lineups', { [day]: JSON.stringify(ids) });
  return ids;
}

/** The UTC day after a `YYYY-MM-DD` day. */
const nextDayKey = (day: string) => dayKey(new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000));

/** The day a post shows: the one stamped on it when it was created. A post with no stamp is always today's Rush. */
export function postDay(postData: unknown, today: string): string {
  const d = (postData as { day?: unknown } | null | undefined)?.day;
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00Z`)) ? d : today;
}

/**
 * One reading of the clock for a whole request: the time, the UTC day it falls on and the
 * day the post shows. Read once, so a request that arrives at 23:59:59.99 cannot be one day
 * for its line-up and the next for its streak.
 */
export function postClock(postData: unknown, now: number): { now: number; today: string; day: string } {
  const today = dayKey(new Date(now));
  return { now, today, day: postDay(postData, today) };
}

// The always-on post changes day at 00:00 UTC under whoever has it open. What each player
// was last dealt there is remembered, so a run dealt before midnight and handed in after it
// is filed under the five it was played on, not on the new day's board.
type Dealt = { d: string; t: number; p?: string };
const dealtKey = (post: string) => `dealt:${post}`;
/** No run is shorter than this: five rounds of at least six seconds each. */
const MIN_RUN_MS = ROUNDS * 6000;

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function parseDealt(raw: string | undefined | null): Dealt | null {
  try {
    const v = raw ? JSON.parse(raw) : null;
    // Only a real day counts: anything else would stop the note from ever moving forward.
    if (v && isDay(v.d)) return { d: v.d, t: Number(v.t) || 0, ...(isDay(v.p) ? { p: v.p } : {}) };
  } catch {
    /* fall through: nothing remembered */
  }
  return null;
}

/**
 * Notes that this player has just been shown `day`'s five on this post: when it first happened,
 * and what they had before. The note only ever moves forward: two requests either side of
 * midnight that are answered out of order leave the later day standing.
 */
export async function markDealt(store: Store, post: string, name: string, day: string, now: number) {
  const last = parseDealt(await store.hGet(dealtKey(post), name));
  if (last && last.d >= day) return;
  const next: Dealt = { d: day, t: now, ...(last ? { p: last.d } : {}) };
  await store.hSet(dealtKey(post), { [name]: JSON.stringify(next) });
}

/**
 * The day a run handed in on an unstamped post counts for. When the app says which day's
 * five it played (`played`), today or yesterday is taken at its word: no more than an old
 * dated post allows. Without that it is worked out. It is yesterday when the run cannot be
 * today's: it arrives too soon after midnight to have been played since, or yesterday's
 * five are the last this player was dealt, or today's reached them (the post's front page
 * refreshes itself) less than a run ago. Otherwise it is today.
 */
export async function runDay(store: Store, post: string, name: string | null, today: string, now: number, played?: unknown): Promise<string> {
  const yesterday = prevDayKey(today);
  if (played === today || played === yesterday) return played;
  if (now % 86_400_000 < MIN_RUN_MS) return yesterday;
  const last = name ? parseDealt(await store.hGet(dealtKey(post), name)) : null;
  if (last?.d === yesterday) return yesterday;
  if (last?.d === today && last.p === yesterday && now - last.t < MIN_RUN_MS) return yesterday;
  return today;
}

/**
 * The day a run that is starting now on an unstamped post is for: the five this player was
 * last dealt there, when that is today or yesterday, else today. Unlike `runDay` there is no
 * "too soon after midnight": a run begins straight after its five are dealt.
 */
export async function dealtDay(store: Store, post: string, name: string | null, today: string, played?: unknown): Promise<string> {
  const yesterday = prevDayKey(today);
  if (played === today || played === yesterday) return played;
  const last = name ? parseDealt(await store.hGet(dealtKey(post), name)) : null;
  return last?.d === yesterday ? yesterday : today;
}

/** The title of a day's post: its number, its name and its five games (just number and name when the games are not known). */
export const postTitle = (day: string, games: string[]) =>
  `Karma Rush #${rushNumber(day)} · ${themeFor(day).name}${games.length ? `: ${games.join(' · ')}` : ''}`;

export async function getInit(
  store: Store,
  p: { username: string | null; day: string; today: string; now: number }
): Promise<InitResponse> {
  const players = await store.zCard(lbKey(p.day));
  const raw = p.username ? await store.hGet(runsKey(p.day), p.username) : null;
  const rounds = raw ? cleanRounds(JSON.parse(raw)) : null;
  const stats = await userStats(store, p.username, p.today);
  // Yesterday's number one, as `tomorrow` is the next day: counted from the real today.
  const champion = await championOf(store, prevDayKey(p.today));
  // Which try at the day's run the next one is: a run begun and abandoned is dealt afresh.
  const starts = p.username ? Number(await store.hGet(attemptsKey(p.day), p.username)) || 0 : 0;
  return {
    username: p.username,
    ...(await withAvatar(store, p.username)),
    day: p.day,
    isToday: p.day === p.today,
    lineup: await dayLineup(store, p.day),
    myRun: rounds ? { rounds, total: sum(rounds) } : null,
    ...stats,
    leaderboard: await top(store, p.day),
    rank: await rankOf(store, p.day, p.username, players),
    players,
    rivals: await pickRivals(store, p.day, p.username, players),
    now: p.now,
    number: rushNumber(p.day),
    theme: themeFor(p.day),
    // The name of the next Rush to open, never its games: tomorrow is dealt when it is opened.
    tomorrow: themeFor(nextDayKey(p.today)),
    ...(champion ? { champion } : {}),
    ...(p.username ? { attempt: starts + 1 } : {}),
  };
}

// ---------------------------------------------------------------- a run's start
// When a daily run's countdown begins, the app says so. The day's first start is stamped and
// every start counted, so a run begun again after the app was closed is dealt afresh (the
// app salts its seeds with the count) and a run that arrives impossibly soon can be refused.

const startedKey = (day: string) => `started:${day}`;
const attemptsKey = (day: string) => `attempts:${day}`;

/** A daily run's countdown has begun. Returns which try at the day's run this is. */
export async function startRun(store: Store, p: { username: string | null; day: string; now: number }): Promise<StartResponse> {
  if (!p.username) return { attempt: 1 }; // nothing to keep for a player who is not logged in
  await store.hSetNX(startedKey(p.day), p.username, String(p.now));
  const attempt = Number(await store.hIncrBy(attemptsKey(p.day), p.username, 1));
  return { attempt: Number.isFinite(attempt) && attempt > 0 ? attempt : 1 };
}

/** The shortest round in the catalogue: what a game no longer in it is taken to last. */
const SHORTEST_ROUND = Math.min(...GAME_IDS.map((id) => GAME_META[id].duration));
/**
 * Taken off a line-up's play time before a run is called too quick: room for a start request
 * that reached the server late and for clocks a little apart. An honest run also spends at
 * least 1.5 s on the countdown and about 2 s on each round's title card and result (11 s in
 * all), which comes on top of this.
 */
export const START_SLACK_MS = 15_000;

/** How soon after its start a run on this line-up can arrive: the five rounds' play time, less the slack. */
export const quickestRun = (lineup: string[]) =>
  lineup.reduce((ms, id) => ms + (GAME_META[id]?.duration ?? SHORTEST_ROUND), 0) - START_SLACK_MS;

/**
 * True when a run arrives sooner after the day's first start than its five rounds can be
 * played. That is the only run ever refused. A run with no start stamp (the start call
 * failed, an older app, a player who is not logged in) is taken, and so is one when the day
 * already has this player's run, or when the day's line-up cannot be read.
 */
export async function tooQuick(store: Store, p: { username: string | null; day: string; now: number }): Promise<boolean> {
  if (!p.username) return false;
  const [stamp, saved, lineup] = await Promise.all([
    store.hGet(startedKey(p.day), p.username),
    store.hGet(runsKey(p.day), p.username),
    store.hGet('lineups', p.day),
  ]);
  const startedAt = Number(stamp);
  const ids = storedLineup(lineup);
  if (!stamp || !Number.isFinite(startedAt) || saved || !ids) return false;
  return p.now - startedAt < quickestRun(ids);
}

// ---------------------------------------------------------------- the day's post
// Every UTC day has a post of its own. The hourly task makes it, or the first request of the
// day asks for it when the task has missed. Making it is also when one day closes and the
// next opens: see `openDay`.

const postKey = (day: string) => `post:${day}`;
/** The lock on making a post: its own key, so `post:{day}` only ever holds a real post id. */
export const postLockKey = (what: string) => `postlock:${what}`;
const champKey = (day: string) => `champ:${day}`;
export const POST_LOCK_MS = 60_000;

export const isPostId = (v: unknown): v is `t3_${string}` => typeof v === 'string' && /^t3_[a-z0-9]+$/i.test(v);

/** The post id stored under `key`, when what is stored there is one. */
export async function storedPost(store: Store, key: string): Promise<`t3_${string}` | null> {
  const id = await store.get(key);
  return isPostId(id) ? id : null;
}

/** A day's own post, when it has one. */
export const dayPost = (store: Store, day: string) => storedPost(store, postKey(day));

/**
 * Takes the right to do something for `ms`, so two requests cannot both do it. Whose mark is on
 * the lock afterwards decides, so a write that loses the race may come back empty or throw.
 * Should the lock itself fail, the work goes ahead without it.
 */
export async function claimLock(store: Store, key: string, now: number, ms = POST_LOCK_MS): Promise<boolean> {
  const mine = `${now}-${Math.random().toString(36).slice(2)}`;
  try {
    await store.set(key, mine, { nx: true, expiration: new Date(now + ms) });
  } catch (err) {
    console.error(`could not write the lock ${key}`, err);
  }
  try {
    const held = await store.get(key);
    return !held || held === mine;
  } catch (err) {
    console.error(`could not read the lock ${key}, going ahead without it`, err);
    return true;
  }
}

/** Writes down a post that now exists, trying three times. It is up whatever happens here. */
export async function rememberPost(store: Store, key: string, id: string): Promise<boolean> {
  for (let tries = 1; tries <= 3; tries++) {
    try {
      await store.set(key, id);
      return true;
    } catch (err) {
      console.error(`could not store ${key} = ${id} (try ${tries})`, err);
    }
  }
  return false;
}

/** Yesterday's number one, as named when the day closed; before that, as the board stands. */
async function championOf(store: Store, day: string): Promise<Champion | null> {
  let champ: { name: string; score: number } | null = null;
  try {
    const v = JSON.parse((await store.get(champKey(day))) || 'null');
    if (v && typeof v.name === 'string' && v.name && Number.isFinite(Number(v.score))) champ = { name: v.name, score: Number(v.score) };
  } catch {
    /* unreadable: the board says who it is */
  }
  if (!champ) {
    const [row] = await store.zRange(lbKey(day), 0, 0, { by: 'rank', reverse: true });
    if (row) champ = { name: row.member, score: row.score };
  }
  return champ && { ...champ, ...(await withAvatar(store, champ.name)) };
}

const num = (n: number) => n.toLocaleString('en-US');

/** The app's pinned comment on a day's post once the day is over: the final top three, and the way to today's. */
export function closingComment(podium: { name: string; score: number }[], players: number, today: string, link: string): string {
  const board = podium.length
    ? [...podium.slice(0, 3).map((e, i) => `${i + 1}. u/${e.name} ${num(e.score)}`), `${num(players)} played`].join(' · ')
    : 'The board stayed empty this time.';
  return `**FINAL** · ${board}\n\nToday's Rush is live: [Rush #${rushNumber(today)} · ${themeFor(today).name}](${link})`;
}

/** The app's pinned comment on a new day's post: yesterday's champion, and something to answer. */
export function openingComment(champ: { name: string; score: number } | null | undefined): string {
  const head = champ ? `Yesterday's champion: u/${champ.name} (${num(champ.score)}).` : 'The board is wide open.';
  return `${head} Which of today's five wrecked you?`;
}

/**
 * What making a day's post needs from Reddit. The server hands in the real calls; the checks
 * hand in stand-ins, so what happens when a call fails is proved without Reddit.
 */
export interface PostDesk {
  /** Makes the day's post and returns its id. */
  create(day: string, title: string): Promise<string>;
  /** Comments on a post as the app and pins the comment to the top of the thread. */
  pin(post: string, text: string): Promise<void>;
  /**
   * Pins `fresh` among the community's sticky posts, after unpinning any of `old` (the app's
   * earlier day posts) that are pinned. A post a moderator pinned is never pushed out: with
   * both slots held by such posts, `fresh` stays unpinned. True when `fresh` was pinned.
   */
  sticky(fresh: string, old: string[]): Promise<boolean>;
  /** A link to a post, for a comment. */
  link(post: string): string;
}

export type OpenedDay = { id: string | null; created: boolean };
export type RolloverOptions = { comments: boolean; sticky: boolean };

/** How many days back the app looks for its own day posts to unpin. */
const UNPIN_DAYS = 7;

/**
 * Makes sure `day` has its post, and when it has to make it, rolls the community over from
 * the day before. Every step after the post is made stands alone: a comment or a sticky that
 * fails is logged and never costs the day its post.
 *
 *  1. Yesterday's top three and head count are read.
 *  2. Today's post is made, under a lock of its own, and its id stored as `post:{day}`.
 *  3. Yesterday's number one is kept as `champ:{yesterday}`: the champion both comments name.
 *  4. Today's post takes the app's sticky slot from the older day posts (`opts.sticky`).
 *  5. Yesterday's post gets the final podium and a link to today's, pinned (`opts.comments`).
 *  6. Today's post gets yesterday's champion and a question, pinned (`opts.comments`).
 *
 * `id` is null only while another request is making the post.
 */
export async function openDay(
  store: Store,
  desk: PostDesk,
  day: string,
  now: number,
  opts: RolloverOptions = { comments: FLAGS.rolloverComments, sticky: FLAGS.rolloverSticky }
): Promise<OpenedDay> {
  const existing = await dayPost(store, day);
  if (existing) return { id: existing, created: false };
  if (!(await claimLock(store, postLockKey(day), now))) return { id: await dayPost(store, day), created: false };
  // Whoever held the lock before may have finished just now.
  const made = await dayPost(store, day);
  if (made) return { id: made, created: false };
  const yesterday = prevDayKey(day);

  // 1. How yesterday ended.
  let podium: LbEntry[] = [];
  let players = 0;
  try {
    players = await store.zCard(lbKey(yesterday));
    if (players) podium = await top(store, yesterday, 3);
  } catch (err) {
    console.error(`could not read how ${yesterday} ended`, err);
  }

  // 2. Today's post. A line-up that cannot be read only costs the title its games.
  let games: string[] = [];
  try {
    games = (await dayLineup(store, day)).map((id) => GAME_META[id]?.title ?? id);
  } catch (err) {
    console.error(`could not read the line-up of ${day} for the post title`, err);
  }
  let id: string;
  try {
    id = await desk.create(day, postTitle(day, games));
  } catch (err) {
    // Nothing was made: the next request may try again at once.
    await store.del(postLockKey(day)).catch(() => undefined);
    throw err;
  }
  if (isPostId(id)) await rememberPost(store, postKey(day), id);
  else console.error(`the post for ${day} came back with an id that is not a post id: ${id}`);

  // 3. The champion, as the comments will name them.
  const champ = podium[0];
  if (champ) {
    try {
      await store.set(champKey(yesterday), JSON.stringify({ name: champ.name, score: champ.score }));
    } catch (err) {
      console.error(`could not keep ${yesterday}'s champion`, err);
    }
  }

  // 4. The sticky moves to today.
  if (opts.sticky) {
    try {
      const back: string[] = [];
      for (let d = yesterday; back.length < UNPIN_DAYS; d = prevDayKey(d)) back.push(d);
      const old = (await Promise.all(back.map((d) => dayPost(store, d)))).filter((p): p is `t3_${string}` => !!p);
      await desk.sticky(id, old);
    } catch (err) {
      console.error(`could not pin the post for ${day}`, err);
    }
  }

  // 5. Yesterday closes.
  if (opts.comments) {
    try {
      const before = await dayPost(store, yesterday);
      if (before) await desk.pin(before, closingComment(podium, players, day, desk.link(id)));
    } catch (err) {
      console.error(`could not close ${yesterday} with its final comment`, err);
    }
  }

  // 6. Today opens.
  if (opts.comments) {
    try {
      await desk.pin(id, openingComment(champ));
    } catch (err) {
      console.error(`could not open ${day} with its first comment`, err);
    }
  }
  return { id, created: true };
}

const sharedKey = (day: string) => `shared:${day}`;

/** Whether the player already posted this day's score as a comment. */
export const hasShared = async (store: Store, day: string, username: string) => !!(await store.hGet(sharedKey(day), username));
export const markShared = (store: Store, day: string, username: string) => store.hSet(sharedKey(day), { [username]: '1' });

/** The comment a player posts under the day's post: their total, rank, streak and round scores. */
export function shareText(init: InitResponse, titles: (id: string) => string): string | null {
  if (!init.myRun) return null;
  const head = [`**${init.myRun.total.toLocaleString('en-US')}** points`];
  if (init.rank) head.push(`#${init.rank} of ${init.players.toLocaleString('en-US')}`);
  if (init.streak > 1) head.push(`${init.streak}-day streak`);
  const rounds = init.lineup.map((id, i) => `${titles(id)} ${init.myRun!.rounds[i] ?? 0}`).join(' · ');
  return `${head.join(' · ')}\n\n${rounds}\n\nBeat that.`;
}

/** The flair a player can choose to wear for their streak. Commas are not allowed in flair text. */
/**
 * The flair a player can choose to wear in this community. It stays until it is changed,
 * so it reads as a record, not as news about today, and it is refreshed after every run.
 * Commas are not allowed in flair text, so the best score has no thousands separator.
 */
export const streakFlair = (streak: number, best: number) => `Rush streak ${Math.max(1, streak)} · best ${best}`;
/** Whether the player opted in to wearing the flair; once they have, every saved run refreshes it. */
export const wantsFlair = async (store: Store, name: string) => (await store.hGet(userKey(name), 'flair')) === '1';
export const markFlair = (store: Store, name: string) => store.hSet(userKey(name), { flair: '1' });

/** Records the player's run for the day. Only the first run of a day counts. */
export async function submitRun(
  store: Store,
  p: { username: string | null; day: string; today: string; rounds: number[] }
): Promise<SubmitResponse> {
  let total = sum(p.rounds);
  let saved = false;
  if (p.username) {
    const existing = await store.hGet(runsKey(p.day), p.username);
    if (existing) {
      total = sum(cleanRounds(JSON.parse(existing)) ?? p.rounds);
    } else {
      await store.hSet(runsKey(p.day), { [p.username]: JSON.stringify(p.rounds) });
      await store.zAdd(lbKey(p.day), { member: p.username, score: total });
      saved = true;
      const u = await store.hGetAll(userKey(p.username));
      const next: Record<string, string> = {
        best: String(Math.max(Number(u.best) || 0, total)),
      };
      if (p.day === p.today && u.lastDay !== p.today) {
        const kept = u.lastDay === prevDayKey(p.today) ? Number(u.streak) || 0 : 0;
        next.streak = String(kept + 1);
        next.lastDay = p.today;
      }
      await store.hSet(userKey(p.username), next);
    }
  }
  const players = await store.zCard(lbKey(p.day));
  return {
    saved,
    total,
    ...(await userStats(store, p.username, p.today)),
    leaderboard: await top(store, p.day),
    rank: await rankOf(store, p.day, p.username, players),
    players,
  };
}

// ---------------------------------------------------------------- live party
// One lobby per post. `meta` holds the current match; every player owns exactly
// one field of the players hash, so concurrent writes never clobber each other.

type Seat = { hb: number; m: string; r: number[]; p: number };

const LOBBY_TTL = 12_000;
const SEAT_TTL = 5 * 60_000;
export const PARTY_COUNTDOWN = 5000;

const metaKey = (post: string) => `party:${post}:meta`;
const seatsKey = (post: string) => `party:${post}:seats`;

function parseSeat(raw: string | undefined | null): Seat {
  try {
    const s = raw ? JSON.parse(raw) : null;
    if (s && typeof s === 'object') {
      return { hb: Number(s.hb) || 0, m: String(s.m ?? ''), r: Array.isArray(s.r) ? s.r.map(clampScore) : [], p: clampScore(s.p) };
    }
  } catch {
    /* fall through to an empty seat */
  }
  return { hb: 0, m: '', r: [], p: 0 };
}

/** From "everyone is ready" to the round starting: time for the news to reach every phone. */
const GO_LEAD = 1200;
/** A seat that has not been heard from for this long does not hold the others up. */
const AWAY_TTL = 7000;
/** Nobody can be ready before the instructions have had this long on screen. */
const MIN_READ = 1500;

const readyKey = (post: string) => `party:${post}:ready`;

async function readMeta(store: Store, post: string, now: number) {
  const meta = await store.hGetAll(metaKey(post));
  const id = meta.id ?? '';
  const startAt = Number(meta.startAt) || 0;
  const lineup = id ? lineupFor(id, RUSH_POOL) : [];
  const settled = lineup.map((_, r) => Number(meta[`go${r}`]) || undefined);
  const go = goTimes(startAt, lineup, settled);
  const running = !!id && now < partyEnd(startAt, lineup, go) + 1500;
  // The gate: the round whose instructions are up, with no start time fixed yet.
  let gate = -1;
  if (running) {
    gate = lineup.findIndex((_, r) => settled[r] === undefined && now >= introAt(startAt, lineup, go, r) && now < go[r]);
  }
  return { id, startAt, running, lineup, go, gate };
}

async function partyState(store: Store, post: string, who: string, now: number): Promise<PartyState> {
  let meta = await readMeta(store, post, now);
  const all = await store.hGetAll(seatsKey(post));
  const tapped = meta.gate >= 0 ? await store.hGetAll(readyKey(post)) : {};
  const want = `${meta.id}:${meta.gate}`;
  const players: PartyPlayer[] = [];
  const dead: string[] = [];
  let here = 0; // players in the match who are still around
  let waiting = 0; // and how many of those have not tapped READY
  for (const [name, raw] of Object.entries(all)) {
    const seat = parseSeat(raw);
    const inMatch = !!meta.id && seat.m === meta.id;
    const age = now - seat.hb;
    if (age > SEAT_TTL && !(inMatch && meta.running)) dead.push(name);
    else if (age < LOBBY_TTL || inMatch) {
      const ready = inMatch && meta.gate >= 0 && tapped[name] === want;
      if (inMatch && age < AWAY_TTL) {
        here++;
        if (!ready) waiting++;
      }
      players.push({
        name,
        inMatch,
        rounds: inMatch ? seat.r : [],
        live: inMatch ? seat.p : 0,
        ...(ready ? { ready } : {}),
        ...(await withAvatar(store, name)),
      });
    }
  }
  if (dead.length) {
    await store.hDel(seatsKey(post), dead);
    await store.hDel(readyKey(post), dead);
  }
  if (meta.gate >= 0 && here > 0 && waiting === 0) {
    // Everyone still here is ready: fix this round's start. The first write wins, so
    // players asking at the same moment all get the same answer.
    const earliest = introAt(meta.startAt, meta.lineup, meta.go, meta.gate) + MIN_READ;
    const at = Math.min(Math.max(now + GO_LEAD, earliest), meta.go[meta.gate]);
    await store.hSetNX(metaKey(post), `go${meta.gate}`, String(at));
    meta = await readMeta(store, post, now);
    for (const pl of players) delete pl.ready;
  }
  players.sort((a, b) => sum(b.rounds) - sum(a.rounds) || a.name.localeCompare(b.name));
  return {
    id: meta.id,
    status: meta.running ? 'running' : 'lobby',
    startAt: meta.startAt,
    go: meta.go,
    gate: meta.gate,
    now,
    you: who,
    players,
  };
}

/** Heartbeat. Passing the current match id (before its first round ends) takes a seat in it. */
export async function partyBeat(store: Store, post: string, who: string, now: number, matchId?: string) {
  const meta = await readMeta(store, post, now);
  const seat = parseSeat(await store.hGet(seatsKey(post), who));
  seat.hb = now;
  if (matchId && matchId === meta.id && meta.running && seat.m !== matchId) {
    seat.m = matchId;
    seat.r = [];
    seat.p = 0;
  }
  await store.hSet(seatsKey(post), { [who]: JSON.stringify(seat) });
  return partyState(store, post, who, now);
}

export async function partyStart(store: Store, post: string, who: string, now: number) {
  const meta = await readMeta(store, post, now);
  if (!meta.running) {
    const id = `${post}-${now.toString(36)}`;
    await store.hDel(metaKey(post), Array.from({ length: ROUNDS }, (_, r) => `go${r}`));
    await store.hSet(metaKey(post), { id, startAt: String(now + PARTY_COUNTDOWN) });
    await store.hSet(seatsKey(post), { [who]: JSON.stringify({ hb: now, m: id, r: [], p: 0 } satisfies Seat) });
  }
  return partyState(store, post, who, now);
}

export async function partyScore(
  store: Store,
  post: string,
  who: string,
  now: number,
  matchId: string,
  rounds: unknown,
  live?: unknown
) {
  const seat = parseSeat(await store.hGet(seatsKey(post), who));
  if (seat.m === matchId && Array.isArray(rounds) && rounds.length <= ROUNDS) {
    seat.hb = now;
    seat.r = rounds.map(clampScore);
    // Score so far in the round being played, for everyone else's race track.
    seat.p = clampScore(live);
    await store.hSet(seatsKey(post), { [who]: JSON.stringify(seat) });
  }
  return partyState(store, post, who, now);
}

/**
 * A player has read the instructions for `round` and tapped READY. When the last player
 * does, the round's start is fixed (in `partyState`). Returns whether this was news.
 */
export async function partyReady(
  store: Store,
  post: string,
  who: string,
  now: number,
  matchId: string,
  round: unknown
): Promise<{ state: PartyState; fresh: boolean }> {
  const meta = await readMeta(store, post, now);
  const seat = parseSeat(await store.hGet(seatsKey(post), who));
  let fresh = false;
  if (meta.gate >= 0 && round === meta.gate && matchId === meta.id && seat.m === matchId) {
    const mark = `${matchId}:${round}`;
    fresh = (await store.hGet(readyKey(post), who)) !== mark;
    // Its own hash, one field per player, so a heartbeat landing at the same time cannot undo it.
    if (fresh) await store.hSet(readyKey(post), { [who]: mark });
  }
  return { state: await partyState(store, post, who, now), fresh };
}

export function guestName(input: unknown): string | null {
  const s = String(input ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
  return s.length >= 4 ? `guest-${s}` : null;
}
