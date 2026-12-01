// Rules check for src/server/core.ts on an in-memory store: `npm test`.
import assert from 'node:assert/strict';
import {
  closingComment,
  dealtDay,
  getInit,
  markDealt,
  openDay,
  openingComment,
  partyBeat,
  partyReady,
  partyScore,
  partyStart,
  postClock,
  postDay,
  postTitle,
  quickestRun,
  runDay,
  setAvatar,
  startRun,
  submitRun,
  tooQuick,
  START_SLACK_MS,
  type PostDesk,
  type Store,
} from '../src/server/core';
import { GAME_IDS, GAME_META, GO_MS, READY_WAIT, ROUNDS, TIMING, dayDraw, dayKey, goTimes, lineupFor, matchLength, mulberry32, partyClock, prevDayKey, roundsFromIds, timeline } from '../src/shared/daily';
import { FAMILY, FEATURED, NEVER_TOGETHER, PACKS, RUSH_POOL, THEMES, clash, familyOf, rushNumber, teamOf, themeFor, type FeaturedEntry } from '../src/shared/schedule';

/** The store on a map. `clock` decides when a key set with an expiration has gone. */
function memory(clock: () => number = Date.now): Store {
  const ss = new Map<string, { v: string; until: number }>();
  const hs = new Map<string, Map<string, string>>();
  const zs = new Map<string, Map<string, number>>();
  const hash = (k: string) => hs.get(k) ?? hs.set(k, new Map()).get(k)!;
  const zset = (k: string) => zs.get(k) ?? zs.set(k, new Map()).get(k)!;
  const sorted = (k: string) =>
    [...zset(k)].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score);
  const live = (k: string) => {
    const e = ss.get(k);
    return e && e.until > clock() ? e.v : undefined;
  };
  return {
    get: async (k) => live(k),
    set: async (k, v, o) => {
      if (o?.nx && live(k) !== undefined) return null;
      ss.set(k, { v, until: o?.expiration ? o.expiration.getTime() : Infinity });
      return 'OK';
    },
    del: async (...ks) => void ks.forEach((k) => ss.delete(k)),
    hGet: async (k, f) => hash(k).get(f),
    hSet: async (k, fv) => void Object.entries(fv).forEach(([f, v]) => hash(k).set(f, v)),
    hGetAll: async (k) => Object.fromEntries(hash(k)),
    hDel: async (k, fs) => void fs.forEach((f) => hash(k).delete(f)),
    hSetNX: async (k, f, v) => (hash(k).has(f) ? 0 : (hash(k).set(f, v), 1)),
    hIncrBy: async (k, f, by) => {
      const n = (Number(hash(k).get(f)) || 0) + by;
      hash(k).set(f, String(n));
      return n;
    },
    zAdd: async (k, ...ms) => void ms.forEach((m) => zset(k).set(m.member, m.score)),
    zScore: async (k, m) => zset(k).get(m),
    zRank: async (k, m) => {
      const i = sorted(k).findIndex((r) => r.member === m);
      return i < 0 ? undefined : i;
    },
    zCard: async (k) => zset(k).size,
    zRange: async (k, a, b, o) => (o.reverse ? sorted(k).reverse() : sorted(k)).slice(a, b + 1),
  };
}

const s = memory();
const d1 = '2026-11-19', d2 = '2026-11-20', d4 = '2026-11-22';

// Lineups are deterministic per day and differ between days.
assert.deepEqual(lineupFor(d1), lineupFor(d1));
assert.notDeepEqual(lineupFor(d1).map((r) => r.seed), lineupFor(d2).map((r) => r.seed));
assert.equal(new Set(lineupFor(d1).map((r) => r.id)).size, 5);

// ---- the plain draw (no options) never moves: Live Party and Practice are dealt by it on
// both sides. These line-ups were recorded before the daily draw got its own rules. The pools
// are spelled out, so a game added to the catalogue or to RUSH_POOL later does not move them.
// Three moved on purpose when Dumpster Fire became a reaction game instead of a mash game
// (a game's kind steers the draw). No played day moves: the server stores a day's deal.
{
  const ALL_V1 = 'aitaverdict anypercent automodsays bananascale banevasion cakeday chartcrime commentchain controversial cookiewall copypasta crosspost deepfry dodge doomscroll dumpsterfire firstcomment flair fridaydeploy haikubot hypeballoon jackpot maincharacter microwave modmail modqueue ninetynine notarobot npccheck oddlystack peak poll popuppanic rant regenerate repostradar rugpull selfpromo servers settleit sideeye sixfingers slashs sortbynew sortbytop stonks tinypiano tothemoon upvote voidcanvas votemath worksonmine'.split(' ');
  const POOL_V1 = 'aitaverdict anypercent automodsays bananascale cakeday chartcrime controversial copypasta crosspost deepfry dodge dumpsterfire firstcomment flair fridaydeploy haikubot hypeballoon jackpot maincharacter modmail modqueue notarobot npccheck oddlystack poll popuppanic regenerate repostradar rugpull selfpromo servers sideeye slashs sortbynew stonks tothemoon upvote voidcanvas worksonmine'.split(' ');
  const PLAIN: [string, string[], [string, number][]][] = [
    ['2026-11-19', ALL_V1, [['anypercent', 2144723448], ['jackpot', 2595066764], ['npccheck', 3618989884], ['rugpull', 2225728053], ['bananascale', 1576825108]]],
    ['2026-11-19', POOL_V1, [['haikubot', 1243207820], ['hypeballoon', 559276637], ['anypercent', 699979582], ['bananascale', 1048779521], ['dumpsterfire', 122434701]]],
    ['2026-12-08', ALL_V1, [['aitaverdict', 3192976298], ['crosspost', 2478477865], ['rugpull', 247501691], ['regenerate', 3901810501], ['cakeday', 2756866286]]],
    ['2026-12-08', POOL_V1, [['dumpsterfire', 69628466], ['rugpull', 487463706], ['deepfry', 2521022007], ['chartcrime', 3408393693], ['notarobot', 246756968]]],
    ['2026-12-25', ALL_V1, [['sideeye', 1806073377], ['voidcanvas', 1221934152], ['upvote', 3775938828], ['peak', 3607290075], ['poll', 3678461402]]],
    ['2026-12-25', POOL_V1, [['jackpot', 1100852059], ['modmail', 749322757], ['sortbynew', 2415549782], ['modqueue', 1231921859], ['regenerate', 2477234349]]],
    ['practice-k3x9', ALL_V1, [['rugpull', 3660616067], ['cookiewall', 3335489941], ['jackpot', 875187710], ['tothemoon', 160814170], ['repostradar', 1386769479]]],
    ['practice-k3x9', POOL_V1, [['stonks', 3368151930], ['repostradar', 3625388728], ['popuppanic', 4061397245], ['controversial', 1517383206], ['servers', 1389122194]]],
    ['t3_x-kf12oi', ALL_V1, [['commentchain', 3449655254], ['hypeballoon', 2189226536], ['haikubot', 682272965], ['dumpsterfire', 1826744885], ['aitaverdict', 132196074]]],
    ['t3_x-kf12oi', POOL_V1, [['sortbynew', 3131412421], ['aitaverdict', 882524073], ['dodge', 802214869], ['stonks', 962995575], ['flair', 2292775490]]],
    ['a', ALL_V1, [['popuppanic', 2344802925], ['haikubot', 4241969246], ['dumpsterfire', 3022077948], ['aitaverdict', 1489339143], ['chartcrime', 2157512110]]],
    ['a', POOL_V1, [['notarobot', 1785613508], ['controversial', 1106712822], ['voidcanvas', 1285048732], ['hypeballoon', 1886981458], ['aitaverdict', 3084026886]]],
    ['x', ['upvote', 'deepfry', 'haikubot', 'modmail', 'servers', 'dodge'], [['servers', 896767163], ['dodge', 2593616391], ['deepfry', 1391832180], ['haikubot', 1156924653], ['upvote', 2486661088]]],
    ['x', ['upvote', 'gone', 'dodge'], [['upvote', 216243612], ['dodge', 2593616391]]],
  ];
  for (const [seed, pool, want] of PLAIN) {
    assert.deepEqual(lineupFor(seed, pool), want.map(([id, s], level) => ({ id, level, seed: s })), `the plain draw for "${seed}" has moved`);
  }
  assert.deepEqual(lineupFor('2026-12-08'), lineupFor('2026-12-08', GAME_IDS), 'no pool means every game');
  console.log(`plain draw: ${PLAIN.length} recorded line-ups unchanged`);
}

// The Rush pool names only games that exist, and the daily draw never leaves it.
for (const id of RUSH_POOL) assert.ok(GAME_META[id], `RUSH_POOL names a missing game: ${id}`);
assert.equal(new Set(RUSH_POOL).size, RUSH_POOL.length);
for (let i = 0; i < 200; i++) for (const r of lineupFor(`pool-${i}`, RUSH_POOL)) assert.ok(RUSH_POOL.includes(r.id));
assert.equal(themeFor('2026-12-07').name, 'Mod Monday');
assert.equal(themeFor('2026-12-12').host, 'op');
assert.equal(rushNumber('2026-12-01'), 1);
assert.equal(rushNumber('2026-12-08'), 8);
assert.equal(rushNumber('2020-01-01'), 1);
assert.equal(teamOf('Alice'), teamOf('alice'));
{
  const seen = [0, 0, 0];
  for (let i = 0; i < 300; i++) seen[teamOf(`player${i}`)]++;
  assert.ok(seen.every((n) => n > 70), `teams are lopsided: ${seen}`);
}

// First run counts, ranks, and starts a streak.
let r = await submitRun(s, { username: 'ann', day: d1, today: d1, rounds: [1000, 500, 0, 250, 250] });
assert.deepEqual([r.saved, r.total, r.rank, r.streak, r.players], [true, 2000, 1, 1, 1]);
r = await submitRun(s, { username: 'bob', day: d1, today: d1, rounds: [1000, 1000, 0, 250, 250] });
assert.deepEqual([r.rank, r.leaderboard.map((e) => e.name)], [1, ['bob', 'ann']]);

// A second run the same day is not saved and does not change the score.
r = await submitRun(s, { username: 'ann', day: d1, today: d1, rounds: [1000, 1000, 1000, 1000, 1000] });
assert.deepEqual([r.saved, r.total, r.rank, r.streak], [false, 2000, 2, 1]);

// Logged-out players get a total but never reach the board.
r = await submitRun(s, { username: null, day: d1, today: d1, rounds: [1, 1, 1, 1, 1] });
assert.deepEqual([r.saved, r.rank, r.players], [false, null, 2]);

// Next day extends the streak; skipping a day resets it; an old post never touches it.
r = await submitRun(s, { username: 'ann', day: d2, today: d2, rounds: [100, 100, 100, 100, 100] });
assert.deepEqual([r.streak, r.best], [2, 2000]);
assert.equal((await getInit(s, { username: 'ann', day: d4, today: d4, now: 0 })).streak, 0);
r = await submitRun(s, { username: 'ann', day: d1.replace('19', '18'), today: d4, rounds: [9, 9, 9, 9, 9] });
assert.equal(r.streak, 0);
r = await submitRun(s, { username: 'ann', day: d4, today: d4, rounds: [9, 9, 9, 9, 9] });
assert.equal(r.streak, 1);

// Rivals: real runs from other players first, bots fill the rest, never yourself.
const init = await getInit(s, { username: 'ann', day: d1, today: d1, now: 0 });
assert.equal(init.rivals.length, 3);
assert.ok(init.rivals.some((x) => x.name === 'bob' && !x.bot));
assert.ok(!init.rivals.some((x) => x.name === 'ann'));
assert.deepEqual(init.myRun, { rounds: [1000, 500, 0, 250, 250], total: 2000 });

// A day's lineup is frozen on first open: five known games, same on every later open.
assert.equal(init.lineup.length, 5);
assert.deepEqual((await getInit(s, { username: 'bob', day: d1, today: d2, now: 0 })).lineup, init.lineup);
await s.hSet('lineups', { [d4]: JSON.stringify(['upvote', 'gone', 'peak', 'poll', 'flair']) });
const old = (await getInit(s, { username: null, day: d4, today: d4, now: 0 })).lineup;
assert.deepEqual(old, ['upvote', 'gone', 'peak', 'poll', 'flair'], 'stored ids are returned untouched');
assert.equal(roundsFromIds(d4, old).filter((r) => GAME_META[r.id]).length, 5, 'unknown ids get a substitute');

// Variety rule: with enough games, never two of the same kind back to back.
for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
  const kinds = lineupFor(seed).map((r) => GAME_META[r.id].kind);
  assert.equal(new Set(lineupFor(seed).map((r) => r.id)).size, 5);
  if (GAME_IDS.length >= 20) kinds.forEach((k, i) => i && assert.notEqual(k, kinds[i - 1], `seed ${seed}: ${kinds}`));
}

// Party: lobby → start → late joiner seated → scores → back to lobby when over.
let now = 1_000_000;
let p = await partyBeat(s, 't3_x', 'ann', now);
assert.deepEqual([p.status, p.players.map((x) => x.name)], ['lobby', ['ann']]);
await partyBeat(s, 't3_x', 'bob', now);
p = await partyStart(s, 't3_x', 'ann', now);
assert.equal(p.status, 'running');
const id = p.id;
assert.equal((await partyStart(s, 't3_x', 'bob', now + 10)).id, id, 'a second START must not restart');
p = await partyBeat(s, 't3_x', 'bob', now + 100, id);
assert.deepEqual(p.players.map((x) => [x.name, x.inMatch]), [['ann', true], ['bob', true]]);
p = await partyScore(s, 't3_x', 'bob', now + 9000, id, [800]);
assert.deepEqual(p.players[0], { name: 'bob', inMatch: true, rounds: [800], live: 0 });
// A mid-round progress ping shows up as `live` for the others' race track.
p = await partyScore(s, 't3_x', 'bob', now + 9500, id, [800], 430);
assert.equal(p.players.find((x) => x.name === 'bob')!.live, 430);
p = await partyScore(s, 't3_x', 'bob', now + 9600, id, [800]);
assert.equal(p.players.find((x) => x.name === 'bob')!.live, 0);
p = await partyScore(s, 't3_x', 'cat', now + 9000, id, [999]);
assert.ok(!p.players.some((x) => x.name === 'cat'), 'cannot score without a seat');
// Nobody tapped READY, so every round waited out its full time before going.
now += 5000 + matchLength(lineupFor(id, RUSH_POOL)) + ROUNDS * READY_WAIT - 2000;
assert.equal((await partyBeat(s, 't3_x', 'ann', now)).status, 'running');
now += 4000;
p = await partyBeat(s, 't3_x', 'ann', now);
assert.equal(p.status, 'lobby');
assert.notEqual((await partyStart(s, 't3_x', 'ann', now)).id, id);

// ---- party ready-up: each round's instructions wait until everyone has tapped READY
{
  const s = memory();
  const post = 't3_r';
  let now = 5_000_000;
  await partyBeat(s, post, 'ann', now);
  await partyBeat(s, post, 'bob', now);
  let p = await partyStart(s, post, 'ann', now);
  const id = p.id;
  const lineup = lineupFor(id, RUSH_POOL);
  const tl = timeline(lineup);
  p = await partyBeat(s, post, 'bob', now + 100, id);
  const startAt = p.startAt;
  const deadline = startAt + TIMING.intro + READY_WAIT;
  assert.equal(p.go[0], deadline, 'an unsettled round goes at its deadline');
  assert.equal(p.gate, -1, 'nothing to be ready for during the countdown');
  assert.equal((await partyReady(s, post, 'ann', now + 200, id, 0)).fresh, false, 'no READY before the instructions');

  // Instructions up: ann taps, bob has not.
  now = startAt + 2500;
  await partyBeat(s, post, 'bob', now, id);
  let r = await partyReady(s, post, 'ann', now, id, 0);
  assert.equal(r.fresh, true);
  assert.equal(r.state.gate, 0);
  assert.equal(r.state.go[0], deadline, 'one of two ready does not start the round');
  assert.deepEqual(r.state.players.map((x) => [x.name, !!x.ready]), [['ann', true], ['bob', false]]);
  assert.equal((await partyReady(s, post, 'ann', now + 50, id, 0)).fresh, false, 'a repeat is not news');
  // The shared clock stands still, GO_MS short of the end of the intro.
  assert.equal(partyClock(now + 3000, startAt, lineup, r.state.go), tl[0].end - GO_MS);
  // A heartbeat must not undo the tap.
  await partyBeat(s, post, 'ann', now + 300, id);

  // bob taps: the round gets a start time a beat from now, the same for both.
  now += 3000;
  await partyBeat(s, post, 'ann', now, id);
  r = await partyReady(s, post, 'bob', now, id, 0);
  const go0 = r.state.go[0];
  assert.equal(go0, now + 1200);
  assert.equal(r.state.gate, -1);
  assert.equal((await partyBeat(s, post, 'ann', now + 100, id)).go[0], go0);
  assert.equal(partyClock(go0, startAt, lineup, r.state.go), tl[1].start, 'play starts at the go time');
  assert.equal(partyClock(go0 - GO_MS, startAt, lineup, r.state.go), tl[0].end - GO_MS);
  assert.equal(partyClock(go0 + 700, startAt, lineup, r.state.go), tl[1].start + 700);

  // Round 2: bob has left. ann alone being ready is enough once bob has gone quiet.
  const intro1 = go0 + GAME_META[lineup[0].id].duration + TIMING.result;
  assert.equal(partyClock(intro1, startAt, lineup, r.state.go), tl[3].start);
  now = intro1 + 2600;
  await partyBeat(s, post, 'ann', now, id);
  await partyBeat(s, post, 'bob', now - 500, id);
  r = await partyReady(s, post, 'ann', now, id, 0);
  assert.equal(r.fresh, false, 'a tap for a round that has gone is ignored');
  r = await partyReady(s, post, 'ann', now, id, 1);
  assert.equal(r.state.gate, 1, 'bob was heard from too recently to be skipped');
  now += 7000;
  p = await partyBeat(s, post, 'ann', now, id);
  assert.equal(p.go[1], now + 1200, 'the player who is still here is not held up');

  // The clock never runs backwards as go times arrive, and covers the whole timeline.
  const go = goTimes(startAt, lineup, [go0, p.go[1]]);
  let last = -Infinity;
  for (let t = startAt - 3000; t < go[ROUNDS - 1] + 60_000; t += 37) {
    const m = partyClock(t, startAt, lineup, go);
    assert.ok(m >= last, `clock ran backwards at ${t - startAt}`);
    last = m;
  }
  assert.ok(last > tl[tl.length - 1].end);
  assert.equal(partyClock(startAt - 1000, startAt, lineup, go), -1000, 'counts down before the start');

  // A new match on the same post starts with a clean slate.
  now = go[ROUNDS - 1] + 60_000;
  p = await partyStart(s, post, 'ann', now);
  assert.notEqual(p.id, id);
  assert.equal(p.go[0], p.startAt + TIMING.intro + READY_WAIT);
}

// ---- rivals come from the leaderboard: the leader, the top quarter, the middle
{
  const s = memory();
  const day = '2030-01-01';
  for (let i = 1; i <= 20; i++) {
    // player p01 is the best, p20 the worst
    await submitRun(s, { username: `p${String(i).padStart(2, '0')}`, day, today: day, rounds: [1000 - i * 40, 500, 500, 500, 500] });
  }
  await setAvatar(s, 'p01', 'https://example.test/p01.png');
  const fresh = await getInit(s, { username: 'newbie', day, today: day, now: 0 });
  assert.deepEqual(fresh.rivals.map((r) => [r.name, r.rank]), [['p01', 1], ['p05', 5], ['p10', 10]]);
  assert.equal(fresh.rivals[0].avatar, 'https://example.test/p01.png');
  assert.ok(!('avatar' in fresh.rivals[1]));
  assert.equal(fresh.leaderboard[0].avatar, 'https://example.test/p01.png');
  // the leader does not race themselves: the next one down steps in
  const leader = await getInit(s, { username: 'p01', day, today: day, now: 0 });
  assert.deepEqual(leader.rivals.map((r) => r.name), ['p02', 'p05', 'p10']);
  console.log('rivals: leader, top quarter and middle of the board');
}

// =============================================================== the daily draw

const DAY_MS = 86_400_000;
const daysFrom = (first: string, n: number) => Array.from({ length: n }, (_, i) => dayKey(new Date(Date.parse(`${first}T00:00:00Z`) + i * DAY_MS)));
const kindOf = (id: string) => GAME_META[id].kind;
const packOf = (day: string) => PACKS[themeFor(day).host];
const titles = (ids: string[]) => ids.map((id) => GAME_META[id]?.title ?? id).join(' · ');
/** The rules of a day that never give way, plus the plain facts: five different games from the pool. */
function assertDay(day: string, ids: string[], pool: string[] = RUSH_POOL) {
  assert.equal(ids.length, ROUNDS, `${day}: not five games: ${ids}`);
  assert.equal(new Set(ids).size, ROUNDS, `${day}: a game twice: ${ids}`);
  ids.forEach((id, at) => {
    assert.ok(pool.includes(id), `${day}: ${id} is not in the pool`);
    assert.ok(!(at > 2 && kindOf(id) === 'timing'), `${day}: timing game ${id} in slot ${at + 1}`);
    for (const other of ids.slice(at + 1)) {
      assert.notEqual(familyOf(id), familyOf(other), `${day}: two of the ${familyOf(id)} family: ${id}, ${other}`);
      assert.ok(!clash(id, other), `${day}: ${id} and ${other} must never share a day`);
    }
  });
}
/** At most two of a kind, never back to back. */
const kindRuleHolds = (ids: string[]) =>
  ids.every((id, at) => ids.filter((o) => kindOf(o) === kindOf(id)).length <= 2 && (at === 0 || kindOf(ids[at - 1]) !== kindOf(id)));

// ---- the tables in schedule.ts name real things
for (const id of Object.keys(FAMILY)) assert.ok(GAME_META[id], `FAMILY names a missing game: ${id}`);
for (const pair of NEVER_TOGETHER) for (const id of pair) assert.ok(GAME_META[id], `NEVER_TOGETHER names a missing game: ${id}`);
assert.deepEqual(Object.keys(PACKS).sort(), THEMES.map((t) => t.host).sort(), 'one pack per host');
for (const [host, pack] of Object.entries(PACKS)) {
  for (const id of pack) assert.ok(GAME_META[id], `the ${host} pack names a missing game: ${id}`);
  assert.equal(new Set(pack).size, pack.length, `the ${host} pack names a game twice`);
  assert.ok(pack.filter((id) => RUSH_POOL.includes(id)).length >= 4, `the ${host} pack is too thin to give two a day`);
}
assert.ok(clash('stonks', 'tothemoon') && clash('tothemoon', 'stonks'), 'a NEVER_TOGETHER pair clashes both ways');
assert.ok(clash('upvote', 'voidcanvas') && !clash('upvote', 'deepfry'));
assert.equal(familyOf('deepfry'), 'deepfry', 'a game that is not listed is its own family');

// ---- the hand-picked judging days: the table itself keeps the rules, as it resolves today
{
  const days = Object.keys(FEATURED);
  assert.deepEqual(days, daysFrom('2026-12-08', 10), 'ten UTC days, 8 to 17 December, in order');
  const options = (e: FeaturedEntry) => [e].flat();
  const today = (day: string) => FEATURED[day].map((e) => options(e).find((id) => RUSH_POOL.includes(id))!);
  // Closers whose review rates them comfortable for a person at level 4 (untested by hand):
  // modqueue "about 800 at level 4. Comfortable"; stonks "about 800 at level 4. Fair, slightly
  // generous"; sortbynew "about 750. Fair"; notarobot 750 to 850, casual 722 at level 4;
  // bananascale 833 with a par that does not rise; upvote "740 at level 4. Fair"; anypercent
  // 700 to 800 with a par that barely rises.
  const COMFORTABLE = ['modqueue', 'stonks', 'sortbynew', 'notarobot', 'bananascale', 'upvote', 'anypercent'];
  let mashClosers = 0;
  console.log('judging week, as it resolves today:');
  days.forEach((day, n) => {
    const row = FEATURED[day];
    assert.equal(row.length, ROUNDS, `${day}: five slots`);
    // (c) every slot ends on a game that is in the pool today, so it always resolves.
    for (const e of row) assert.ok(RUSH_POOL.includes(options(e).at(-1)!), `${day}: ${options(e)} has no fallback in RUSH_POOL`);
    const ids = today(day);
    assertDay(day, ids);
    assert.ok(kindRuleHolds(ids), `${day}: more than two of a kind, or two back to back: ${ids.map(kindOf)}`);
    // (d) whichever of a slot's games plays: no family twice, no pair that must not meet,
    // and a timing game (among those that exist yet) only in slots 1 to 3.
    row.forEach((e, at) => {
      for (const id of options(e)) {
        if (GAME_META[id]) assert.ok(!(at > 2 && kindOf(id) === 'timing'), `${day}: timing game ${id} in slot ${at + 1}`);
        for (const later of row.slice(at + 1)) for (const other of options(later)) assert.ok(!clash(id, other), `${day}: ${id} with ${other}`);
      }
    });
    // (d) no game within two days of its last showing, counting first choices and fallbacks alike.
    const named = row.flatMap(options);
    for (const next of days.slice(n + 1, n + 3)) {
      for (const id of FEATURED[next].flatMap(options)) assert.ok(!named.includes(id), `${id} on ${day} and again on ${next}`);
    }
    // (b) never a day made of one host's pack.
    const fromPack = ids.filter((id) => packOf(day).includes(id)).length;
    assert.ok(fromPack < ROUNDS, `${day}: all five from the ${themeFor(day).host} pack`);
    // (a) slot 5 is the hardest level: a closer a person is comfortable with.
    for (const id of options(row[ROUNDS - 1])) assert.ok(COMFORTABLE.includes(id), `${day}: ${id} closes the day and is not rated comfortable at level 4`);
    if (kindOf(ids[ROUNDS - 1]) === 'mash') mashClosers++;
    console.log(`  ${day} #${rushNumber(day)} ${themeFor(day).name}: ${titles(ids)}  (${fromPack} from the pack)`);
  });
  assert.ok(mashClosers <= 5, `${mashClosers} of the ten days end on a mash game`);
  console.log(`  ${mashClosers} of ${days.length} days end on a mash game`);

  // The server deals exactly the table, whatever the days before held.
  const s = memory();
  await s.hSet('lineups', { '2026-12-07': JSON.stringify(today('2026-12-08')) });
  for (const day of days) assert.deepEqual((await getInit(s, { username: null, day, today: day, now: 0 })).lineup, today(day), `${day}: the server did not deal the table`);
  // A day that was dealt before the table shipped stays as it was dealt.
  const dealt = ['poll', 'servers', 'dodge', 'sideeye', 'flair'];
  const f = memory();
  await f.hSet('lineups', { [days[0]]: JSON.stringify(dealt) });
  assert.deepEqual((await getInit(f, { username: null, day: days[0], today: days[0], now: 0 })).lineup, dealt, 'a frozen day is returned unchanged');
  // What is stored for a day cannot be read (not JSON, not a list, not five): the day is dealt again and stored properly.
  for (const junk of ['not json', 'null', '{"ids":[]}', '["upvote","slashs"]', '']) {
    const j = memory();
    await j.hSet('lineups', { [days[0]]: junk });
    const lineup = (await getInit(j, { username: null, day: days[0], today: days[0], now: 0 })).lineup;
    assert.deepEqual(lineup, today(days[0]), `stored ${JSON.stringify(junk)}: the day was not dealt again`);
    assert.deepEqual(JSON.parse((await j.hGet('lineups', days[0]))!), lineup, 'and what is stored now can be read');
  }
  // The same for the days before it: an unreadable yesterday is simply no yesterday.
  const y = memory();
  await y.hSet('lineups', { '2027-05-01': '{broken', '2027-05-02': JSON.stringify(['upvote', 'slashs']) });
  assertDay('2027-05-03', (await getInit(y, { username: null, day: '2027-05-03', today: '2027-05-03', now: 0 })).lineup);
}

// ---- how a hand-picked slot resolves: first choice, else its fallback, else the normal draw
{
  const day = '2031-01-01';
  assert.ok(!RUSH_POOL.includes('banevasion') && GAME_META.banevasion, 'this check needs a real game that is outside the pool');
  FEATURED[day] = ['upvote', ['nosuchgame', 'slashs'], ['banevasion', 'cakeday'], ['nosuchgame', 'alsomissing'], 'modqueue'];
  try {
    const ids = lineupFor(day, RUSH_POOL, { day }).map((r) => r.id);
    assert.deepEqual([ids[0], ids[1], ids[2], ids[4]], ['upvote', 'slashs', 'cakeday', 'modqueue'], 'a first choice outside the pool gives way to its fallback');
    assertDay(day, ids); // the slot with nothing to play was drawn, under the rules that never give way
    assert.ok(kindRuleHolds(ids), `the drawn slot broke the kind rule: ${ids}`);
    assert.equal(lineupFor(day, [...RUSH_POOL, 'banevasion'], { day })[2].id, 'banevasion', 'a first choice plays once it is in the pool');
    const draw = dayDraw(day, RUSH_POOL, { day, exclude: [ids[3]] });
    assert.ok(draw.featured && draw.ids[3] !== ids[3], 'the drawn slot keeps out of the last two days');
    assert.deepEqual((await getInit(memory(), { username: null, day, today: day, now: 0 })).lineup, ids, 'the server deals the same');
    assert.deepEqual(lineupFor(day, RUSH_POOL, { day }), lineupFor(day, RUSH_POOL, { day }), 'and the same every time');
  } finally {
    delete FEATURED[day];
  }
}

// ---- rules give way in a fixed order (pack, then the two-day window, then kind); three never do
{
  const day = '2027-03-01'; // a Mod Monday, far from the hand-picked days
  assert.equal(themeFor(day).host, 'modbear');
  const seeds = Array.from({ length: 60 }, (_, i) => `order-${i}`);
  const modPack = PACKS.modbear.filter((id) => RUSH_POOL.includes(id));

  // 1. Only one pack game is free: the pack gives way. Nothing from the last two days is dealt to make up for it.
  const usedUp = modPack.filter((id) => id !== 'flair');
  for (const seed of seeds) {
    const d = dayDraw(seed, RUSH_POOL, { day, exclude: usedUp });
    assertDay(day, d.ids);
    assert.deepEqual([d.pack, d.window, d.kind], [true, 0, 0], `${seed}: ${JSON.stringify(d)}`);
    assert.ok(!d.ids.some((id) => usedUp.includes(id)) && kindRuleHolds(d.ids));
    assert.ok(d.ids.includes('flair'), 'the one pack game that is free is dealt');
  }

  // 2. Seven games, three of them shown yesterday: the window gives way, the kind rule does not.
  const seven = ['upvote', 'slashs', 'cakeday', 'modqueue', 'stonks', 'haikubot', 'bananascale'];
  for (const seed of seeds) {
    const d = dayDraw(seed, seven, { day, exclude: ['stonks', 'haikubot', 'bananascale'] });
    assertDay(day, d.ids, seven);
    assert.ok(d.window >= 1 && d.kind === 0, `${seed}: ${JSON.stringify(d)}`);
    assert.ok(kindRuleHolds(d.ids), `${seed}: ${d.ids.map(kindOf)}`);
  }

  // 3. Four mash games in a pool of six: the kind rule gives way; family and slot rules do not.
  const mashy = ['upvote', 'deepfry', 'haikubot', 'servers', 'modqueue', 'slashs'];
  for (const seed of seeds) {
    const d = dayDraw(seed, mashy, { day });
    assertDay(day, d.ids, mashy);
    assert.ok(d.kind >= 1 && d.window === 0, `${seed}: ${JSON.stringify(d)}`);
  }
  const clocks = ['cakeday', 'dodge', 'controversial', 'jackpot', 'rugpull', 'upvote', 'slashs'];
  for (const seed of seeds) {
    const d = dayDraw(seed, clocks, { day });
    assertDay(day, d.ids, clocks); // five timing games in the pool, and still none in slot 4 or 5
    assert.deepEqual(d.ids.slice(3).sort(), ['slashs', 'upvote']);
  }

  // 4. Never: a second game of a family, a pair that must not meet, a timing game late. The day comes back short instead.
  for (const seed of seeds) {
    const twins = lineupFor(seed, ['stonks', 'popuppanic', 'notarobot', 'regenerate', 'dumpsterfire', 'upvote'], { day }).map((r) => r.id);
    assert.equal(twins.length, 2, `five of one family were dealt together: ${twins}`);
    assert.notEqual(familyOf(twins[0]), familyOf(twins[1]));
    const pair = lineupFor(seed, ['stonks', 'tothemoon', 'upvote', 'slashs', 'cakeday'], { day }).map((r) => r.id);
    assert.ok(pair.length === 4 && !(pair.includes('stonks') && pair.includes('tothemoon')), `${pair}`);
    const late = lineupFor(seed, ['cakeday', 'dodge', 'controversial', 'jackpot', 'rugpull', 'upvote'], { day }).map((r) => r.id);
    assert.ok(late.length === 4 && late.every((id, at) => at < 3 || kindOf(id) !== 'timing'), `${late}`);
  }
  console.log('daily draw: the pack gives way first, then the two-day window, then kind; family, never-together and timing slots never do');
}

// ---- the order holds for the whole day, not just slot by slot: small pools, checked against every line-up they allow
{
  const week = daysFrom('2027-03-01', 7); // far from the hand-picked days
  const rng = mulberry32(20261208);
  const roll = (n: number) => Math.floor(rng() * n);
  /** Is there any line-up that keeps the rules that never give way, plus the ones asked for? */
  const possible = (pool: string[], pack: string[], recent: string[], keep: { window?: boolean; kind?: boolean; pack?: boolean }) => {
    const ids: string[] = [];
    const fill = (): boolean => {
      const at = ids.length;
      if (at === ROUNDS) return !keep.pack || ids.filter((id) => pack.includes(id)).length === 2;
      for (const id of pool) {
        if (ids.some((other) => clash(other, id)) || (at > 2 && kindOf(id) === 'timing')) continue;
        if (pack.includes(id) && ids.filter((other) => pack.includes(other)).length >= 2) continue;
        if (keep.window && recent.includes(id)) continue;
        if (keep.kind && (ids.filter((other) => kindOf(other) === kindOf(id)).length >= 2 || (at > 0 && kindOf(ids[at - 1]) === kindOf(id)))) continue;
        ids.push(id);
        if (fill()) return true;
        ids.pop();
      }
      return false;
    };
    return fill();
  };
  const tally = { pools: 0, short: 0, pack: 0, window: 0, kind: 0 };
  for (let i = 0; i < 1500; i++) {
    const from = i % 2 ? RUSH_POOL : GAME_IDS;
    const pool = [...new Set(Array.from({ length: 5 + roll(8) }, () => from[roll(from.length)]))];
    const exclude = pool.filter(() => rng() < 0.3);
    const day = week[roll(7)];
    const pack = packOf(day);
    const d = dayDraw(`exact-${i}`, pool, { day, exclude });
    const about = `${day} pool ${pool} exclude ${exclude}: ${JSON.stringify(d)}`;
    tally.pools++;
    if (d.ids.length < ROUNDS) {
      assert.ok(!possible(pool, pack, exclude, {}), `came back short though five games fit: ${about}`);
      tally.short++;
      continue;
    }
    assertDay(day, d.ids, pool);
    const fromPack = d.ids.filter((id) => pack.includes(id)).length;
    assert.ok(fromPack <= 2, `more than two from the pack: ${about}`);
    // What the draw says it gave up is what it gave up.
    assert.deepEqual([d.pack, d.window, d.kind === 0], [fromPack < 2, d.ids.filter((id) => exclude.includes(id)).length, kindRuleHolds(d.ids)], about);
    // Kind gives way only when no line-up keeps it, even with the window open.
    assert.equal(d.kind > 0, !possible(pool, pack, exclude, { kind: true }), `kind: ${about}`);
    // The window gives way only when no line-up keeps it together with kind. (Where kind has
    // to give, the fewest breaks of kind come first, whatever that costs the window.)
    if (!d.kind) assert.equal(d.window > 0, !possible(pool, pack, exclude, { window: true, kind: true }), `window: ${about}`);
    // The pack gives way first: it is short only when no line-up keeps everything else and has two from it.
    if (!d.window && !d.kind) assert.equal(d.pack, !possible(pool, pack, exclude, { window: true, kind: true, pack: true }), `pack: ${about}`);
    tally.pack += Number(d.pack);
    tally.window += Number(d.window > 0);
    tally.kind += Number(d.kind > 0);
  }
  assert.ok(tally.short && tally.window && tally.kind, `the small pools did not stretch the rules: ${JSON.stringify(tally)}`);
  console.log(`daily draw: ${tally.pools} small pools against every line-up they allow: nothing given up that could be kept (pack short ${tally.pack}, window ${tally.window}, kind ${tally.kind}, no five at all ${tally.short})`);
}

// ---- 430 days in a row through the server: every day keeps the rules
{
  const s = memory();
  const days = daysFrom('2026-12-01', 430);
  const tally = { drawn: 0, handPicked: 0, pack: 0, window: 0, kind: 0 };
  const seen = new Set<string>();
  const history: string[][] = [];
  for (const day of days) {
    const lineup = (await getInit(s, { username: null, day, today: day, now: 0 })).lineup;
    const exclude = history.slice(-2).flat();
    // The draw says which rules gave way; the server must have dealt exactly this.
    const draw = dayDraw(day, RUSH_POOL, { day, exclude });
    assert.deepEqual(lineup, draw.ids, `${day}: the server dealt something else`);
    assertDay(day, lineup);
    for (const id of lineup) assert.ok(!exclude.includes(id), `${day}: ${id} was shown in the last two days`);
    lineup.forEach((id) => seen.add(id));
    history.push(lineup);
    if (draw.featured) {
      tally.handPicked++;
      continue;
    }
    tally.drawn++;
    const fromPack = lineup.filter((id) => packOf(day).includes(id)).length;
    assert.ok(fromPack <= 2, `${day}: ${fromPack} games from the ${themeFor(day).host} pack`);
    assert.equal(fromPack === 2, !draw.pack, `${day}: two from the pack unless the pack gave way`);
    tally.pack += Number(draw.pack);
    tally.window += draw.window;
    tally.kind += draw.kind;
    if (!draw.kind) assert.ok(kindRuleHolds(lineup), `${day}: ${lineup.map(kindOf)}`);
  }
  assert.equal(tally.handPicked, Object.keys(FEATURED).length);
  assert.equal(seen.size, RUSH_POOL.length, 'every game in the pool gets dealt');
  // With the real pool the rules hardly ever have to give way, and the last two never do.
  assert.ok(tally.pack <= tally.drawn * 0.03, `the pack gave way on ${tally.pack} of ${tally.drawn} days`);
  assert.deepEqual([tally.window, tally.kind], [0, 0]);
  console.log(`daily draw: ${days.length} days in a row through the server (${tally.handPicked} hand-picked, ${tally.drawn} drawn); rules that gave way: pack on ${tally.pack} days, two-day window ${tally.window}, kind ${tally.kind}`);

  // Opening a day again, or out of order, changes nothing: it was frozen the first time.
  for (const [i, day] of days.entries()) if (i % 37 === 0) assert.deepEqual((await getInit(s, { username: 'ann', day, today: days[429], now: 0 })).lineup, history[i]);
}

// ---- a day's number, name and host; tomorrow's name, never tomorrow's games
{
  const s = memory();
  const monday = await getInit(s, { username: null, day: '2026-12-14', today: '2026-12-14', now: 0 });
  assert.deepEqual([monday.number, monday.theme, monday.tomorrow], [14, { name: 'Mod Monday', host: 'modbear' }, { name: 'Troll Tuesday', host: 'troll' }]);
  assert.equal(await s.hGet('lineups', '2026-12-15'), undefined, 'tomorrow is not dealt until it is opened');
  // On an old post, tomorrow is still the day after the real today.
  const old = await getInit(s, { username: null, day: '2026-12-14', today: '2026-12-19', now: 0 });
  assert.deepEqual([old.number, old.theme?.name, old.tomorrow?.name, old.isToday], [14, 'Mod Monday', 'Lurker Sunday', false]);
  assert.equal(postTitle('2026-12-14', ['A', 'B', 'C', 'D', 'E']), 'Karma Rush #14 · Mod Monday: A · B · C · D · E');
  assert.equal(postTitle('2026-12-01', titles(monday.lineup).split(' · ')).split(': ')[0], 'Karma Rush #1 · Troll Tuesday');
  assert.equal(postTitle('2026-12-14', []), 'Karma Rush #14 · Mod Monday', 'a title without its games is still a title');
}

// ---- the always-on post: no day stamped on it, so it is today's Rush every time it is opened
{
  const today1 = '2026-12-14', today2 = '2026-12-15', today3 = '2026-12-16';
  assert.equal(postDay({ day: '2026-12-08' }, today1), '2026-12-08', 'a stamped post keeps its day');
  for (const data of [undefined, null, {}, { day: 'today' }, { day: 20261208 }, { day: '2026-13-45' }, { evergreen: true }]) {
    assert.equal(postDay(data, today1), today1, `postData ${JSON.stringify(data)} is today's Rush`);
    assert.equal(postDay(data, today2), today2);
  }
  const at = (day: string, clock: string) => Date.parse(`${day}T${clock}Z`);
  // One reading of the clock decides the whole request: the last millisecond of Monday is Monday throughout.
  assert.deepEqual(postClock(undefined, at(today1, '23:59:59.999')), { now: at(today1, '23:59:59.999'), today: today1, day: today1 });
  assert.deepEqual(postClock({}, at(today2, '00:00:00.000')), { now: at(today2, '00:00:00.000'), today: today2, day: today2 });
  assert.deepEqual(postClock({ day: today1 }, at(today2, '00:00:00.000')), { now: at(today2, '00:00:00.000'), today: today2, day: today1 }, 'a stamped post keeps its day');
  const s = memory();
  const post = 't3_always';
  const open = async (name: string, now: number) => {
    const today = dayKey(new Date(now));
    const init = await getInit(s, { username: name, day: postDay(undefined, today), today, now });
    await markDealt(s, post, name, init.day, now);
    return init;
  };
  const handIn = async (name: string, now: number, score: number) => {
    const today = dayKey(new Date(now));
    return submitRun(s, { username: name, day: await runDay(s, post, name, today, now), today, rounds: [score, 0, 0, 0, 0] });
  };
  const board = async (day: string) => (await getInit(s, { username: null, day, today: day, now: 0 })).leaderboard.map((e) => e.name);

  // Monday: Monday's five and Monday's board.
  let init = await open('ann', at(today1, '12:00:00'));
  assert.deepEqual([init.day, init.isToday, init.number, init.theme?.name, init.players], [today1, true, 14, 'Mod Monday', 0]);
  const mondaysFive = init.lineup;
  let r = await handIn('ann', at(today1, '12:02:00'), 900);
  assert.deepEqual([r.saved, r.rank, r.streak], [true, 1, 1]);
  assert.deepEqual((await open('ann', at(today1, '12:03:00'))).myRun, { rounds: [900, 0, 0, 0, 0], total: 900 });

  // Tuesday, the same post: Tuesday's five, an empty board, and ann's run still to play.
  init = await open('ann', at(today2, '12:00:00'));
  assert.deepEqual([init.day, init.isToday, init.number, init.theme?.name, init.players, init.myRun], [today2, true, 15, 'Troll Tuesday', 0, null]);
  assert.notDeepEqual(init.lineup, mondaysFive);
  r = await handIn('ann', at(today2, '12:02:00'), 700);
  assert.deepEqual([r.saved, r.total, r.streak, r.players], [true, 700, 2, 1]);

  // bob is dealt Tuesday's five a minute before midnight and hands them in a minute after: the run is Tuesday's.
  await open('bob', at(today2, '23:59:00'));
  r = await handIn('bob', at(today3, '00:01:00'), 800);
  assert.deepEqual([r.saved, r.rank, r.players], [true, 1, 2], 'the late run landed on the board it was played for');
  assert.deepEqual(await board(today3), [], 'and not on the new day');
  // He opens the post again: now it is Wednesday's, and Wednesday's run is his to play.
  init = await open('bob', at(today3, '00:05:00'));
  assert.deepEqual([init.day, init.myRun], [today3, null]);
  r = await handIn('bob', at(today3, '00:07:00'), 600);
  assert.deepEqual([r.saved, r.total, r.players], [true, 600, 1]);

  // cat is mid-run at midnight when the post's front page refreshes itself and is shown Wednesday.
  // The run comes in sooner after that than anyone can play five rounds, so it is still Tuesday's.
  await open('cat', at(today2, '23:59:40'));
  await open('cat', at(today3, '00:00:35'));
  r = await handIn('cat', at(today3, '00:00:55'), 500);
  assert.deepEqual(await board(today2), ['bob', 'ann', 'cat']);
  // dan has never been seen, and hands a run in ten seconds into the day: nobody plays five rounds in ten seconds.
  await handIn('dan', at(today3, '00:00:10'), 400);
  assert.deepEqual(await board(today2), ['bob', 'ann', 'cat', 'dan']);
  // eve looked at Tuesday's five and left. She comes back after midnight and plays Wednesday's.
  await open('eve', at(today2, '23:50:00'));
  await open('eve', at(today3, '00:00:40'));
  await handIn('eve', at(today3, '00:02:00'), 950);
  assert.deepEqual(await board(today3), ['eve', 'bob']);
  // Only yesterday carries over: an older deal, a stranger and a logged-out player all count for today.
  const noon3 = at(today3, '12:00:00');
  assert.equal(await runDay(s, post, 'ann', today3, noon3), today2, 'ann was last dealt Tuesday');
  assert.equal(await runDay(s, post, 'ann', '2026-12-18', at('2026-12-18', '12:00:00')), '2026-12-18');
  assert.equal(await runDay(s, post, 'nobody', today3, noon3), today3);
  assert.equal(await runDay(s, post, null, today3, noon3), today3);
  // The app says which day's five it played: today or yesterday is taken at its word, whatever was worked out.
  assert.equal(await runDay(s, post, 'ann', today3, noon3, today3), today3, 'ann was last dealt Tuesday, and says she played Wednesday');
  assert.equal(await runDay(s, post, 'eve', today3, noon3, today2), today2, 'eve was dealt Wednesday long ago, and says this run is Tuesday\'s');
  assert.equal(await runDay(s, post, null, today3, at(today3, '00:00:05'), today3), today3);
  // A day that is neither, or no day at all, is not taken: the run is worked out as before.
  for (const said of ['2026-12-01', '2026-12-17', 'today', '', 16, null, { day: today2 }]) {
    assert.equal(await runDay(s, post, 'eve', today3, noon3, said), today3, `said ${JSON.stringify(said)}`);
    assert.equal(await runDay(s, post, 'ann', today3, noon3, said), today2, `said ${JSON.stringify(said)}`);
  }
  // Two requests either side of midnight, answered out of order: the later day stands, so fay's run counts for it.
  await open('fay', at(today2, '12:00:00'));
  await markDealt(s, post, 'fay', today3, at(today3, '00:00:00.100'));
  await markDealt(s, post, 'fay', today2, at(today2, '23:59:59.900'));
  assert.equal(await runDay(s, post, 'fay', today3, at(today3, '00:03:00')), today3);
  // What is remembered about a player cannot be read: the run counts for today.
  await s.hSet(`dealt:${post}`, { gus: '{broken', hal: '7', ida: JSON.stringify({ d: 20261215 }), jo: JSON.stringify({ d: 'zzz', t: 1 }) });
  for (const name of ['gus', 'hal', 'ida', 'jo']) assert.equal(await runDay(s, post, name, today3, noon3), today3);
  // A note that is not a day does not hold the next one back.
  await markDealt(s, post, 'jo', today2, at(today2, '23:59:00'));
  assert.equal(await runDay(s, post, 'jo', today3, at(today3, '00:02:00')), today2);
  console.log('always-on post: today on every open; a run that straddles midnight keeps its day');
}

// =============================================================== a run's start

/** Five rounds adding up to `total` (each at most 1000). */
const roundsOf = (total: number) => Array.from({ length: ROUNDS }, (_, i) => Math.max(0, Math.min(1000, total - i * 1000)));

// ---- the day a starting run is for, on the always-on post: the five last dealt
{
  const s = memory();
  const post = 't3_always';
  const mon = '2026-12-14', tue = '2026-12-15';
  await markDealt(s, post, 'ann', mon, Date.parse(`${mon}T23:59:00Z`));
  assert.equal(await dealtDay(s, post, 'ann', tue), mon, 'dealt Monday before midnight, starting after it: Monday');
  await markDealt(s, post, 'bob', mon, Date.parse(`${mon}T23:59:00Z`));
  await markDealt(s, post, 'bob', tue, Date.parse(`${tue}T00:00:03Z`));
  assert.equal(await dealtDay(s, post, 'bob', tue), tue, 'seconds after midnight, but dealt Tuesday already: Tuesday');
  assert.equal(await dealtDay(s, post, 'nobody', tue), tue);
  assert.equal(await dealtDay(s, post, null, tue), tue);
  assert.equal(await dealtDay(s, post, 'ann', tue, tue), tue, 'the app says which');
  assert.equal(await dealtDay(s, post, 'ann', tue, '2026-12-01'), mon, 'a day it may not say is not taken');
}

// ---- a start is stamped once and counted every time; a run is refused only when it is impossibly quick
{
  let now = Date.parse('2026-12-16T12:00:00Z');
  const s = memory(() => now);
  const day = '2026-12-16';
  const t0 = now;
  const lineup = (await getInit(s, { username: 'ann', day, today: day, now })).lineup;
  assert.equal((await getInit(s, { username: 'ann', day, today: day, now })).attempt, 1, 'before any start, the next run is the first try');
  assert.deepEqual(await startRun(s, { username: 'ann', day, now }), { attempt: 1 });
  assert.equal(await s.hGet(`started:${day}`, 'ann'), String(t0));
  // The app was closed mid-run and opened again: the next run is the second try (the app deals
  // it afresh), and the stamp stays the first start's.
  now += 20_000;
  assert.equal((await getInit(s, { username: 'ann', day, today: day, now })).attempt, 2);
  assert.deepEqual(await startRun(s, { username: 'ann', day, now }), { attempt: 2 });
  assert.equal(await s.hGet(`started:${day}`, 'ann'), String(t0), 'a later start does not move the stamp');
  // Logged out: nothing kept, always the first try.
  assert.deepEqual(await startRun(s, { username: null, day, now }), { attempt: 1 });
  assert.ok(!('attempt' in (await getInit(s, { username: null, day, today: day, now }))));

  // How quick is too quick: the five rounds' play time, less the slack.
  const play = lineup.reduce((ms, id) => ms + GAME_META[id].duration, 0);
  const quickest = quickestRun(lineup);
  assert.equal(quickest, play - START_SLACK_MS);
  const shortest = Math.min(...GAME_IDS.map((id) => GAME_META[id].duration));
  assert.ok(ROUNDS * shortest - START_SLACK_MS >= 10_000, 'even the shortest day refuses a run handed in a few seconds after its start');
  // The quickest honest run: the 1.5 s countdown, every round's play time, at least 1 s on each
  // title card (a tap finishes the shout, half a second to read, GO) and 0.92 s on each result.
  const honest = TIMING.soloCountdown + play + ROUNDS * (1000 + 920);
  assert.ok(honest - quickest >= 25_000, `an honest run must have room for a start that reached the server late (${honest - quickest} ms)`);
  assert.equal(await tooQuick(s, { username: 'ann', day, now: t0 + 2_000 }), true, 'a run two seconds after its start');
  assert.equal(await tooQuick(s, { username: 'ann', day, now: t0 + quickest - 1 }), true);
  assert.equal(await tooQuick(s, { username: 'ann', day, now: t0 + quickest }), false);
  assert.equal(await tooQuick(s, { username: 'ann', day, now: t0 + honest }), false);
  // Never refused: no stamp (the start call failed, an older app), a player who is not logged
  // in, an unreadable stamp, a day whose line-up is not stored, a run the day already has.
  assert.equal(await tooQuick(s, { username: 'bob', day, now: t0 }), false);
  assert.equal(await tooQuick(s, { username: null, day, now: t0 }), false);
  await s.hSet(`started:${day}`, { cat: 'soon' });
  assert.equal(await tooQuick(s, { username: 'cat', day, now: t0 }), false);
  await s.hSet('started:2027-01-05', { ann: String(t0) });
  assert.equal(await tooQuick(s, { username: 'ann', day: '2027-01-05', now: t0 + 1 }), false);
  await submitRun(s, { username: 'ann', day, today: day, rounds: roundsOf(2500) });
  assert.equal(await tooQuick(s, { username: 'ann', day, now: t0 + 1 }), false, 'the same run sent again is answered, not refused');
  // A game no longer in the catalogue counts as the shortest round.
  assert.equal(quickestRun(['gone', ...lineup.slice(1)]), quickest - GAME_META[lineup[0]].duration + shortest);
  console.log(`run start: stamped once, counted each time; refused only sooner than ${(quickest / 1000).toFixed(1)} s after the start on ${day} (an honest run takes ${(honest / 1000).toFixed(1)} s or more)`);
}

// =============================================================== the day's post and the rollover

/** Runs `fn` with `console.error` caught, and returns the first part of each line it logged. */
async function quietly<T>(fn: () => Promise<T>): Promise<{ out: T; logged: string[] }> {
  const logged: string[] = [];
  const was = console.error;
  console.error = (first: unknown) => void logged.push(String(first));
  try {
    return { out: await fn(), logged };
  } finally {
    console.error = was;
  }
}

/** A stand-in for Reddit's side of the rollover: it notes what it is asked to do, and fails where told. */
function fakeDesk(fail: { create?: boolean; pin?: boolean; sticky?: boolean } = {}, whileMaking?: () => Promise<void>) {
  const calls: string[][] = [];
  let made = 0;
  const desk: PostDesk = {
    async create(day, title) {
      calls.push(['create', day, title]);
      await new Promise((r) => setTimeout(r, 5)); // a request racing this one gets its chance
      await whileMaking?.();
      if (fail.create) throw new Error('could not post');
      return `t3_day${++made}`;
    },
    async pin(post, text) {
      calls.push(['pin', post, text]);
      if (fail.pin) throw new Error('could not comment');
    },
    async sticky(fresh, old) {
      calls.push(['sticky', fresh, ...old]);
      if (fail.sticky) throw new Error('could not pin');
      return true;
    },
    link: (post) => `/r/mocksub/comments/${post.slice(3)}/`,
  };
  return { desk, calls, of: (what: string) => calls.filter((c) => c[0] === what) };
}

{
  const day = '2026-12-15', yesterday = '2026-12-14';
  const t = Date.parse(`${day}T00:00:02Z`);
  const all = { comments: true, sticky: true };
  const close = (board: string, post = 'day1') => `**FINAL** · ${board}\n\nToday's Rush is live: [Rush #15 · Troll Tuesday](/r/mocksub/comments/${post}/)`;
  /** Monday with its own post and four runs. */
  const monday = async (s: Store) => {
    await s.set(`post:${yesterday}`, 't3_mon');
    for (const [name, total] of [['ann', 4720], ['bob', 3980], ['cat', 3100], ['dan', 900]] as const) {
      await submitRun(s, { username: name, day: yesterday, today: yesterday, rounds: roundsOf(total) });
    }
  };

  // ---- two calls at once make one post; while it is made, `post:{day}` stays empty (the lock is its own key)
  {
    const s = memory(() => t);
    await monday(s);
    const f = fakeDesk({}, async () => {
      assert.equal(await s.get(`post:${day}`), undefined, 'post:{day} held something that is not a post');
      assert.ok(await s.get(`postlock:${day}`), 'the post was made without its lock');
    });
    const both = await Promise.all([openDay(s, f.desk, day, t, all), openDay(s, f.desk, day, t, all)]);
    assert.equal(f.of('create').length, 1, 'two calls at once made two posts');
    assert.deepEqual(both.filter((o) => o.created), [{ id: 't3_day1', created: true }]);
    assert.deepEqual(both.find((o) => !o.created), { id: null, created: false }, 'the other call hears the post is on its way');
    assert.equal(await s.get(`post:${day}`), 't3_day1');
    const before = f.calls.length;
    assert.deepEqual(await openDay(s, f.desk, day, t + 3_600_000, all), { id: 't3_day1', created: false }, 'the next hourly run finds it');
    assert.equal(f.calls.length, before, 'and does nothing else');

    // What the rollover did, in order: the post (titled with its five), the sticky, yesterday's close, today's open.
    const titles = (await getInit(s, { username: null, day, today: day, now: t })).lineup.map((id) => GAME_META[id].title);
    assert.deepEqual(f.calls.map((c) => c[0]), ['create', 'sticky', 'pin', 'pin']);
    assert.deepEqual(f.of('create')[0], ['create', day, postTitle(day, titles)]);
    assert.deepEqual(f.of('sticky'), [['sticky', 't3_day1', 't3_mon']]);
    assert.deepEqual(f.of('pin'), [
      ['pin', 't3_mon', close('1. u/ann 4,720 · 2. u/bob 3,980 · 3. u/cat 3,100 · 4 played')],
      ['pin', 't3_day1', "Yesterday's champion: u/ann (4,720). Which of today's five wrecked you?"],
    ]);
    console.log('rollover comments, as the app posts them:');
    for (const [, post, text] of f.of('pin')) console.log(`  on ${post}: ${JSON.stringify(text)}`);

    // Today's post names the champion the comments named, even when a run that straddled
    // midnight lands on yesterday's board afterwards.
    await setAvatar(s, 'ann', 'https://example.test/ann.png');
    assert.deepEqual((await getInit(s, { username: 'eve', day, today: day, now: t })).champion, { name: 'ann', score: 4720, avatar: 'https://example.test/ann.png' });
    await submitRun(s, { username: 'zed', day: yesterday, today: day, rounds: roundsOf(5000) });
    assert.equal((await getInit(s, { username: 'eve', day, today: day, now: t })).champion?.name, 'ann');
  }

  // ---- a comment or a sticky that throws still leaves a post, and every other step is still tried
  {
    const s = memory(() => t);
    await monday(s);
    const f = fakeDesk({ pin: true, sticky: true });
    const { out, logged } = await quietly(() => openDay(s, f.desk, day, t, all));
    assert.deepEqual(out, { id: 't3_day1', created: true });
    assert.deepEqual(logged, [`could not pin the post for ${day}`, `could not close ${yesterday} with its final comment`, `could not open ${day} with its first comment`]);
    assert.equal(await s.get(`post:${day}`), 't3_day1');
    assert.deepEqual(f.calls.map((c) => c[0]), ['create', 'sticky', 'pin', 'pin'], 'a failed step stopped the ones after it');
    assert.deepEqual(JSON.parse((await s.get(`champ:${yesterday}`))!), { name: 'ann', score: 4720 });
  }

  // ---- making the post fails: nothing is stored, the lock is let go, and the next call makes it
  {
    const s = memory(() => t);
    const bad = fakeDesk({ create: true });
    await assert.rejects(openDay(s, bad.desk, day, t, all));
    assert.equal(await s.get(`post:${day}`), undefined);
    assert.equal(await s.get(`postlock:${day}`), undefined, 'a failed post kept its lock');
    assert.deepEqual(bad.calls.map((c) => c[0]), ['create'], 'no comment or sticky without a post');
    assert.deepEqual(await openDay(s, fakeDesk().desk, day, t, all), { id: 't3_day1', created: true });
  }

  // ---- a lock someone else holds: no post from here; once it has run out, the post is made
  {
    let now = t;
    const s = memory(() => now);
    await s.set(`postlock:${day}`, 'someone-else', { nx: true, expiration: new Date(now + 60_000) });
    const f = fakeDesk();
    assert.deepEqual(await openDay(s, f.desk, day, now, all), { id: null, created: false });
    assert.equal(f.calls.length, 0);
    now += 61_000;
    assert.deepEqual(await openDay(s, f.desk, day, now, all), { id: 't3_day1', created: true });
  }

  // ---- a missing yesterday is fine: no closing comment, nothing to unpin, no champion
  {
    const s = memory(() => t);
    const f = fakeDesk();
    assert.deepEqual(await openDay(s, f.desk, day, t, all), { id: 't3_day1', created: true });
    assert.deepEqual(f.of('sticky'), [['sticky', 't3_day1']]);
    assert.deepEqual(f.of('pin'), [['pin', 't3_day1', "The board is wide open. Which of today's five wrecked you?"]]);
    assert.equal(await s.get(`champ:${yesterday}`), undefined);
    assert.ok(!('champion' in (await getInit(s, { username: null, day, today: day, now: t }))));
    // A yesterday with its post but no runs still closes, with the way to today's.
    const s2 = memory(() => t);
    await s2.set(`post:${yesterday}`, 't3_mon');
    const f2 = fakeDesk();
    await openDay(s2, f2.desk, day, t, all);
    assert.deepEqual(f2.of('pin')[0], ['pin', 't3_mon', close('The board stayed empty this time.')]);
  }

  // ---- something that is not a post id under post:{day} is not a post: it is replaced, never commented on
  {
    const s = memory(() => t);
    await s.set(`post:${day}`, 'pending');
    await s.set(`post:${yesterday}`, 'pending');
    const f = fakeDesk();
    assert.deepEqual(await openDay(s, f.desk, day, t, all), { id: 't3_day1', created: true });
    assert.equal(await s.get(`post:${day}`), 't3_day1');
    assert.deepEqual(f.of('pin').map((c) => c[1]), ['t3_day1']);
  }

  // ---- the sticky moves from the app's older day posts (a missed day included), never from the always-on post
  {
    const s = memory(() => t);
    await s.set('post:evergreen', 't3_ever');
    await s.set(`post:${prevDayKey(yesterday)}`, 't3_sun');
    await s.set(`post:${prevDayKey(prevDayKey(yesterday))}`, 't3_sat');
    const f = fakeDesk();
    await openDay(s, f.desk, day, t, all);
    assert.deepEqual(f.of('sticky'), [['sticky', 't3_day1', 't3_sun', 't3_sat']]);
  }

  // ---- the switches: with comments and sticky off, the post is made and nothing else
  {
    const s = memory(() => t);
    await monday(s);
    const f = fakeDesk();
    assert.deepEqual(await openDay(s, f.desk, day, t, { comments: false, sticky: false }), { id: 't3_day1', created: true });
    assert.deepEqual(f.calls.map((c) => c[0]), ['create']);
    assert.ok(await s.get(`champ:${yesterday}`), 'the champion is kept all the same');
  }

  // ---- the champion before the day has closed: as the board stands; none when nobody played
  {
    const s = memory();
    assert.ok(!('champion' in (await getInit(s, { username: null, day, today: day, now: t }))), 'nobody played yesterday');
    await submitRun(s, { username: 'ann', day: yesterday, today: yesterday, rounds: roundsOf(2000) });
    assert.deepEqual((await getInit(s, { username: null, day, today: day, now: t })).champion, { name: 'ann', score: 2000 });
    await s.set(`champ:${yesterday}`, '{broken');
    assert.deepEqual((await getInit(s, { username: null, day, today: day, now: t })).champion, { name: 'ann', score: 2000 }, 'an unreadable champion falls back to the board');
    // Yesterday is the real yesterday on every post, as tomorrow is the real tomorrow.
    assert.deepEqual((await getInit(s, { username: null, day: '2026-12-09', today: day, now: t })).champion, { name: 'ann', score: 2000 });
  }

  // ---- the texts: short, readable in a feed, numbers with commas, no site name
  assert.equal(closingComment([{ name: 'solo', score: 12345 }], 1, day, '/r/x/comments/abc/'), `**FINAL** · 1. u/solo 12,345 · 1 played\n\nToday's Rush is live: [Rush #15 · Troll Tuesday](/r/x/comments/abc/)`);
  assert.equal(openingComment({ name: 'solo', score: 980 }), "Yesterday's champion: u/solo (980). Which of today's five wrecked you?");
  for (const text of [closingComment([], 0, day, '/r/x/comments/abc/'), openingComment(null)]) assert.ok(!/reddit|snoo/i.test(text), text);
  console.log("day's post: one post from two calls at once; a failed comment or sticky never costs the post; a missing yesterday is fine");
}

console.log('core rules: all checks passed');
