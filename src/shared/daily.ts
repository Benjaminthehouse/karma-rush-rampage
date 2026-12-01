// Everything that must be identical for every player of a given day (or party
// match) is derived from a seed string here, on both client and server.
import { CATALOG } from './catalog.gen';
import type { GameMeta } from './meta';
import { hashStr, mulberry32 } from './rng';
import { FEATURED, PACKS, clash, themeFor } from './schedule';

export { hashStr, mulberry32 } from './rng';

export type { GameMeta } from './meta';
export type GameId = string;

export const GAME_META: Record<GameId, GameMeta> = Object.fromEntries(CATALOG.map((m) => [m.id, m]));
export const GAME_IDS: GameId[] = CATALOG.map((m) => m.id);

export const ROUNDS = 5;
export const MAX_ROUND_SCORE = 1000;
export const MAX_TOTAL = ROUNDS * MAX_ROUND_SCORE;

/** `intro` is long enough for the announcer to dictate a six-word command. */
/**
 * `countdown` is Live Party's 3-2-1 before the first round (the shared clock needs the time to
 * gather everyone). `soloCountdown` is the solo runs' shorter one: nobody else is waiting, and
 * each round's card waits for a tap anyway.
 */
export const TIMING = { countdown: 3000, soloCountdown: 1500, intro: 3600, result: 3200 } as const;

export type Round = { id: GameId; seed: number; level: number };

const MAX_PER_KIND = 2;
/** The day's draw takes this many games from the host's pack: no fewer where the rules allow, never more. */
const FROM_PACK = 2;
/** Timing games are dealt in slots 1 to 3 only: slot 5 is the hardest level, and their windows are untested by hand. */
const LAST_TIMING_SLOT = 2;
/** How many placings the thorough look at a day may try before it settles for the best it has found. */
const SEARCH_BUDGET = 200_000;

/** The pool in the order a seed deals it, with the generator that dealt it. */
function dealt(seed: string, pool: GameId[]) {
  const rng = mulberry32(hashStr(`lineup:${seed}`));
  const order = pool.filter((id) => GAME_META[id]);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { order, rng };
}

const asRounds = (seed: string, ids: GameId[]): Round[] =>
  ids.map((id, level) => ({ id, level, seed: hashStr(`${seed}:${level}:${id}`) }));

export type LineupOpts = {
  /** The UTC day being dealt: it picks the hand-picked line-up, or the pack of the day's host. */
  day: string;
  /** What the two days before dealt. The day repeats none of it. */
  exclude?: GameId[];
};

/** A day's five, and which of the rules that may give way had to. */
export type DayDraw = {
  ids: GameId[];
  /** The line-up came from the hand-picked table. */
  featured: boolean;
  /** Fewer than two games of the day's pack fitted. */
  pack: boolean;
  /** Slots that had to repeat a game from the last two days. */
  window: number;
  /** Slots that had to break "two of a kind at most, never back to back". */
  kind: number;
};

/** The UTC day `n` days after a `YYYY-MM-DD` day ('' for something that is not a day). */
const dayAfter = (day: string, n: number) => {
  const at = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(at) ? dayKey(new Date(at + n * 86400000)) : '';
};

/**
 * The daily Rush's draw. A day in `FEATURED` plays its hand-picked five: each slot takes
 * the first of its games that is in the pool, and a slot with none is drawn like any other.
 * Every other day is drawn from the seed under these rules:
 *
 *  - never given up: one game per family, no `NEVER_TOGETHER` pair, timing games in slots
 *    1 to 3 only, and at most two games from the pack of the day's host;
 *  - given up one after the other, in this order, only when the pool has no line-up that
 *    keeps them: two games from the pack; nothing shown in the last two days (or due on a
 *    hand-picked day in the next two); at most two of a kind and never back to back.
 *
 * A quick pass deals the day slot by slot. With the real pool that is the end of it. If the
 * quick pass had to give up more than the pack, or could not fill a slot, every line-up the
 * first set of rules allows is looked at, and the one that gives up least is dealt.
 *
 * Only a pool with no five games that fit the first set of rules comes back with fewer than five.
 */
export function dayDraw(seed: string, pool: GameId[], opts: LineupOpts): DayDraw {
  const { order, rng } = dealt(seed, pool);
  const out: DayDraw = { ids: [], featured: false, pack: false, window: 0, kind: 0 };
  const slots: (GameId | undefined)[] = Array.from({ length: ROUNDS });
  const kindOf = (id: GameId) => GAME_META[id].kind;
  const late = (id: GameId, at: number) => at > LAST_TIMING_SLOT && kindOf(id) === 'timing';
  const hard = (id: GameId, at: number) => !late(id, at) && slots.every((other) => !other || !clash(other, id));
  const kindOk = (id: GameId, at: number) =>
    slots.filter((other) => other && kindOf(other) === kindOf(id)).length < MAX_PER_KIND &&
    [slots[at - 1], slots[at + 1]].every((other) => !other || kindOf(other) !== kindOf(id));

  const pack = new Set(PACKS[themeFor(opts.day).host] ?? []);
  const recent = new Set(opts.exclude ?? []);
  // The hand-picked days ahead are known already: the two days before one do not use up its games.
  for (const n of [1, 2]) for (const entry of FEATURED[dayAfter(opts.day, n)] ?? []) for (const id of [entry].flat()) recent.add(id);

  const table = FEATURED[opts.day];
  if (table) {
    out.featured = true;
    table.slice(0, ROUNDS).forEach((entry, at) => {
      slots[at] = [entry].flat().find((id) => order.includes(id) && !slots.includes(id));
    });
  }
  /** What is settled before any slot is drawn: the hand-picked games, or nothing. */
  const settled = [...slots];
  if (!table) {
    // The day's flavour first: two games from the host's pack that can share a day.
    const picks: GameId[] = [];
    for (const id of order) {
      if (picks.length < FROM_PACK && pack.has(id) && !recent.has(id) && !picks.some((p) => clash(p, id))) picks.push(id);
    }
    out.pack = picks.length < FROM_PACK;
    // Seat them anywhere the slot rules allow, so the pack is not always rounds one and two.
    const seatings: number[][] = [];
    const seat = (taken: number[]) => {
      const id = picks[taken.length];
      if (!id) return void seatings.push(taken);
      for (let at = 0; at < ROUNDS; at++) {
        const beside = taken.some((t, i) => Math.abs(t - at) === 1 && kindOf(picks[i]) === kindOf(id));
        if (!taken.includes(at) && !late(id, at) && !beside) seat([...taken, at]);
      }
    };
    seat([]);
    seatings[Math.floor(rng() * seatings.length)].forEach((at, i) => (slots[at] = picks[i]));
  }

  // Fill what is left, the late slots first: they take the fewest games.
  const lateFirst = [...slots.keys()].sort((a, b) => Number(b > LAST_TIMING_SLOT) - Number(a > LAST_TIMING_SLOT));
  for (const at of lateFirst) {
    if (slots[at]) continue;
    const room = slots.filter((id) => id && pack.has(id)).length < FROM_PACK;
    const open = (id: GameId) => hard(id, at) && (room || !pack.has(id));
    const fresh = (id: GameId) => !recent.has(id);
    let id = order.find((g) => open(g) && kindOk(g, at) && fresh(g));
    // The two-day window gives way before the kind rule does.
    if (!id && (id = order.find((g) => open(g) && kindOk(g, at)))) out.window++;
    if (!id && (id = order.find((g) => open(g) && fresh(g)) ?? order.find(open))) {
      out.kind++;
      if (!fresh(id)) out.window++;
    }
    slots[at] = id;
  }
  out.ids = slots.filter((id): id is GameId => !!id);
  if (out.ids.length === ROUNDS && !out.window && !out.kind) return out;

  // The quick pass gave up the two-day window or the kind rule, or left a slot empty. Filling
  // slot by slot can do that with a small pool even when a better line-up exists, so look at
  // them all, in the seed's order. What a line-up gives up is counted most precious first:
  // breaks of the kind rule, then games from the last two days, then games short of two from
  // the pack. The first line-up found with the least wins; one that gives up nothing ends the look.
  type Cost = [kind: number, window: number, pack: number];
  /** Below zero when `a` gives up less than `b`. */
  const weigh = (a: Cost, b: Cost) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const fromPack = () => slots.filter((id) => id && pack.has(id)).length;
  const short = () => (table ? 0 : Math.max(0, FROM_PACK - fromPack()));
  let best: { ids: GameId[]; cost: Cost } | undefined;
  if (out.ids.length === ROUNDS) best = { ids: out.ids, cost: [out.kind, out.window, short()] };
  const drawn = lateFirst.filter((at) => !settled[at]);
  settled.forEach((id, at) => (slots[at] = id));
  let budget = SEARCH_BUDGET;
  /** Fills the drawn slots from the n-th on. True when the look is over: nothing given up, or out of tries. */
  const look = (n: number, kind: number, stale: number): boolean => {
    // Nothing reached from here can beat the best so far.
    if (best && weigh([kind, stale, 0], best.cost) >= 0) return false;
    if (n === drawn.length) {
      const cost: Cost = [kind, stale, short()];
      if (!best || weigh(cost, best.cost) < 0) best = { ids: slots.filter((id): id is GameId => !!id), cost };
      return !weigh(best.cost, [0, 0, 0]);
    }
    const at = drawn[n];
    const room = fromPack() < FROM_PACK;
    for (const id of order) {
      if (budget-- <= 0) return true;
      if (!hard(id, at) || (!room && pack.has(id))) continue;
      const k = kind + Number(!kindOk(id, at));
      const w = stale + Number(recent.has(id));
      slots[at] = id;
      const done = look(n + 1, k, w);
      slots[at] = undefined;
      if (done) return true;
    }
    return false;
  };
  look(0, 0, 0);
  if (!best) return out; // no five games fit the rules that never give way
  return { ids: best.ids, featured: out.featured, pack: !table && best.cost[2] > 0, window: best.cost[1], kind: best.cost[0] };
}

/**
 * The five mini-games (and their content seeds) for a seed string. At most two
 * games of one kind per lineup, and never two of the same kind back to back.
 *
 * With `opts` it deals a day of the daily Rush instead: see `dayDraw`. Without, the
 * result for a seed and a pool never changes: Live Party and Practice rely on that.
 */
export function lineupFor(seed: string, pool: GameId[] = GAME_IDS, opts?: LineupOpts): Round[] {
  if (opts) return asRounds(seed, dayDraw(seed, pool, opts).ids);
  const { order } = dealt(seed, pool);
  const picked: GameId[] = [];
  const perKind: Record<string, number> = {};
  const take = (strict: boolean) => {
    for (const id of order) {
      if (picked.length >= ROUNDS) return;
      if (picked.includes(id)) continue;
      const kind = GAME_META[id].kind;
      const last = picked[picked.length - 1];
      if (strict && ((perKind[kind] ?? 0) >= MAX_PER_KIND || (last && GAME_META[last].kind === kind))) continue;
      picked.push(id);
      perKind[kind] = (perKind[kind] ?? 0) + 1;
    }
  };
  take(true);
  take(false); // small pools cannot always satisfy the variety rules
  return asRounds(seed, picked);
}

/** Rebuilds rounds from stored ids, swapping in a substitute for any game that no longer exists. */
export function roundsFromIds(seed: string, ids: GameId[]): Round[] {
  const fallback = lineupFor(seed).map((r) => r.id);
  return Array.from({ length: ROUNDS }, (_, level) => {
    const id = GAME_META[ids[level]] ? ids[level] : fallback[level];
    return { id, level, seed: hashStr(`${seed}:${level}:${id}`) };
  });
}

export type Phase = { type: 'intro' | 'play' | 'result'; round: number; start: number; end: number };

/** Fixed timeline in ms relative to the match start, so party players stay in sync. */
export function timeline(lineup: Round[]): Phase[] {
  const out: Phase[] = [];
  let t = 0;
  lineup.forEach((r, round) => {
    out.push({ type: 'intro', round, start: t, end: (t += TIMING.intro) });
    out.push({ type: 'play', round, start: t, end: (t += GAME_META[r.id].duration) });
    out.push({ type: 'result', round, start: t, end: (t += TIMING.result) });
  });
  return out;
}

export function matchLength(lineup: Round[]): number {
  const tl = timeline(lineup);
  return tl[tl.length - 1].end;
}

export function dayKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** How long until the next day's Rush starts (00:00 UTC), as "5h 12m", or "12m" in the last hour. */
export function untilNextDay(nowMs: number = Date.now()): string {
  const mins = Math.max(1, Math.ceil((86400000 - (nowMs % 86400000)) / 60000));
  const hours = Math.floor(mins / 60);
  return hours ? `${hours}h ${mins % 60}m` : `${mins}m`;
}

export function prevDayKey(day: string): string {
  return dayKey(new Date(Date.parse(`${day}T00:00:00Z`) - 86400000));
}

export function prettyDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function clampScore(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.max(0, Math.min(MAX_ROUND_SCORE, v)) : 0;
}

/**
 * The house rivals, client and server alike: three of the cast, each drawn as itself and
 * always tagged "bot". Their seeded scores hang off `name`, so renaming one changes them.
 */
const BOTS = [
  { name: 'The Lurker', who: 'lurker', skill: 0.42 },
  { name: 'The NPC', who: 'npc', skill: 0.6 },
  { name: 'AutoMod', who: 'automod', skill: 0.76 },
] as const;

/** Which cast member plays a house bot, by its name (undefined for anyone else). */
export const botCast = (name: string): (typeof BOTS)[number]['who'] | undefined => BOTS.find((b) => b.name === name)?.who;

/** House bots: stand-in rivals with seeded scores, always labelled as bots in the UI. */
export function botRounds(seed: string): { name: string; rounds: number[] }[] {
  return BOTS.map((bot) => {
    const rng = mulberry32(hashStr(`bot:${bot.name}:${seed}`));
    return {
      name: bot.name,
      rounds: Array.from({ length: ROUNDS }, () => clampScore((bot.skill + (rng() - 0.5) * 0.3) * 1000)),
    };
  });
}

// ---------------------------------------------------------------- live party clock
// A party shares one clock, and that clock waits: each round's instructions stay up until
// everyone has tapped READY, or until READY_WAIT runs out. The server decides when each
// round goes; from those times every player derives the same match time.

/** The beat between "ready" and a round starting. */
export const GO_MS = 500;
/** The longest a party round's instructions wait for everyone to tap READY. */
export const READY_WAIT = 12_000;

/**
 * The server time at which each round's play starts. `settled[r]` is the time the server
 * fixed for round r (everyone was ready); a round not settled yet goes at its deadline.
 */
export function goTimes(startAt: number, lineup: Round[], settled: (number | undefined)[]): number[] {
  const out: number[] = [];
  let intro = startAt;
  lineup.forEach((r, i) => {
    const go = settled[i] ?? intro + TIMING.intro + READY_WAIT;
    out.push(go);
    intro = go + GAME_META[r.id].duration + TIMING.result;
  });
  return out;
}

/** The server time at which round r's instructions come up. */
export const introAt = (startAt: number, lineup: Round[], go: number[], r: number) =>
  r === 0 ? startAt : go[r - 1] + GAME_META[lineup[r - 1].id].duration + TIMING.result;

/** The server time at which a party match is over. */
export const partyEnd = (startAt: number, lineup: Round[], go: number[]) => introAt(startAt, lineup, go, lineup.length);

/**
 * Match time (a position on `timeline()`) for a server time. Each intro stops GO_MS short
 * of its end and stays there until GO_MS before the round's go time.
 */
export function partyClock(now: number, startAt: number, lineup: Round[], go: number[]): number {
  let at = 0; // match time at which this round's intro starts
  for (let r = 0; r < lineup.length; r++) {
    const round = TIMING.intro + GAME_META[lineup[r].id].duration + TIMING.result;
    const next = introAt(startAt, lineup, go, r + 1);
    if (now < next || r === lineup.length - 1) {
      if (now >= go[r]) return at + TIMING.intro + (now - go[r]);
      const reading = Math.min(now - introAt(startAt, lineup, go, r), TIMING.intro - GO_MS);
      return at + Math.max(reading, TIMING.intro - (go[r] - now));
    }
    at += round;
  }
  return now - startAt;
}
