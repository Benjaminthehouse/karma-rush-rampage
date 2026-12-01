// Local stand-in for Reddit: serves the mock client build and runs the real
// server rules (src/server/core.ts) on an in-memory store.
//   npm run mock   →  http://localhost:5199/splash.html?u=alice
// Its one post is the always-on kind: it is today's Rush whenever it is opened.
//   …/splash.html?u=alice&day=2026-12-08       pretend it is that UTC day (`&day=` goes back to the real one)
//   …/splash.html?u=alice&postday=2026-12-07   make the post that day's own post, an older day's when it is
//                                              not today: `todayPost` then leads elsewhere (`&postday=` undoes it)
import express from 'express';
import path from 'node:path';
import { feedChannel, partyChannel } from '../src/shared/api';
import { GAME_META, dayKey } from '../src/shared/daily';
import { FLAGS } from '../src/shared/flags';
import { cleanRounds, dealtDay, getInit, guestName, hasShared, markDealt, markFlair, setAvatar, markShared, runDay, shareText, startRun, streakFlair, tooQuick, wantsFlair, partyBeat, partyReady, partyScore, partyStart, submitRun, type Store } from '../src/server/core';

const strings = new Map<string, { v: string; until: number }>();
const hashes = new Map<string, Map<string, string>>();
const zsets = new Map<string, Map<string, number>>();
const hash = (k: string) => hashes.get(k) ?? hashes.set(k, new Map()).get(k)!;
const zset = (k: string) => zsets.get(k) ?? zsets.set(k, new Map()).get(k)!;
const sorted = (k: string) =>
  [...zset(k)].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score || a.member.localeCompare(b.member));
const live = (k: string) => {
  const e = strings.get(k);
  return e && e.until > Date.now() ? e.v : undefined;
};

const store: Store = {
  get: async (k) => live(k),
  set: async (k, v, o) => {
    if (o?.nx && live(k) !== undefined) return null;
    strings.set(k, { v, until: o?.expiration ? o.expiration.getTime() : Infinity });
    return 'OK';
  },
  del: async (...ks) => void ks.forEach((k) => strings.delete(k)),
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
  zRange: async (k, start, stop, o) => {
    const rows = sorted(k);
    if (o.reverse) rows.reverse();
    return rows.slice(start, stop + 1);
  },
};

const listeners = new Map<string, Set<express.Response>>();
const send = (channel: string, msg: unknown) =>
  listeners.get(channel)?.forEach((res) => res.write(`data: ${JSON.stringify(msg)}\n\n`));

const POST = 't3_mockpost';
const app = express();
app.use(express.json());
// `?u=name` on any page logs that browser in as `name`; no cookie = logged out.
const user = (req: express.Request) => /(?:^|;\s*)u=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? null;
// `?day=2026-12-08` makes that browser's mock think it is that UTC day, to look at a day before it comes.
const today = (req: express.Request) => /(?:^|;\s*)day=(\d{4}-\d{2}-\d{2})/.exec(req.headers.cookie ?? '')?.[1] ?? dayKey();
// `?postday=2026-12-07` stamps the post with that day, as a day's own post is on Reddit.
const stamped = (req: express.Request) => /(?:^|;\s*)postday=(\d{4}-\d{2}-\d{2})/.exec(req.headers.cookie ?? '')?.[1] ?? null;
/** The day the post shows: its stamp, else today (the always-on post). */
const shownDay = (req: express.Request) => stamped(req) ?? today(req);
/** As on Reddit: only the always-on post lets a run dealt before midnight keep its day. */
const alwaysOn = (req: express.Request) => FLAGS.midnightRun && !stamped(req);
/** The day a run handed in now counts for: as on the real always-on post, one dealt before midnight keeps its day. */
const runDayOf = (req: express.Request) => (alwaysOn(req) ? runDay(store, POST, user(req), today(req), Date.now(), req.body?.day) : shownDay(req));
/** The day a run starting now is for: on the always-on post, the five last dealt. */
const startDayOf = (req: express.Request) => (alwaysOn(req) ? dealtDay(store, POST, user(req), today(req), req.body?.day) : shownDay(req));
app.use((req, res, next) => {
  const cookies: string[] = [];
  if (typeof req.query.u === 'string') cookies.push(`u=${req.query.u.replace(/[^\w-]/g, '')}; Path=/`);
  for (const key of ['day', 'postday']) {
    const v = req.query[key];
    if (typeof v === 'string') cookies.push(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${key}=${v}; Path=/` : `${key}=; Path=/; Max-Age=0`);
  }
  if (cookies.length) res.setHeader('Set-Cookie', cookies);
  next();
});

app.get('/mock/realtime', (req, res) => {
  const channel = String(req.query.channel);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  res.write(':ok\n\n');
  const set = listeners.get(channel) ?? listeners.set(channel, new Set()).get(channel)!;
  set.add(res);
  req.on('close', () => set.delete(res));
});

// Journey events are accepted and logged, so the flow can be checked without Reddit.
const journey: string[] = [];
app.get('/mock/journey', (_req, res) => void res.json(journey));
app.post(/^\/api\/telemetry\/journey\/(.+)$/, (req, res) => {
  journey.push(`${req.params[0]} ${JSON.stringify(req.body ?? {})}`);
  res.json({ journeyId: 'journey_mock', receipt: { status: 'JOURNEY_RECEIPT_VALID', message: 'mock' } });
});
/** The id the mock gives today's own post when the post on screen is an older day's. */
const TODAY_POST = 't3_mocktoday';
app.get('/api/init', async (req, res) => {
  const name = user(req);
  const day = shownDay(req);
  const now = Date.now();
  const init = await getInit(store, { username: name, day, today: today(req), now });
  if (name && alwaysOn(req)) await markDealt(store, POST, name, day, now);
  res.json({
    ...init,
    ...(init.isToday ? {} : { todayPost: TODAY_POST }),
    subreddit: 'mocksub',
    shared: name ? await hasShared(store, day, name) : false,
    flair: name ? await wantsFlair(store, name) : false,
  });
});
// Test aid: give a player an avatar image, as Reddit would.
app.get('/mock/avatar', async (req, res) => {
  await setAvatar(store, String(req.query.u), String(req.query.url));
  res.json({ ok: true });
});
/** Comments "posted" in this session, so a test can read them back. */
const comments: string[] = [];
app.get('/mock/comments', (_req, res) => void res.json(comments));
app.post('/api/share', async (req, res) => {
  const name = user(req);
  if (!name) return void res.json({ ok: false, message: 'Log in to do that' });
  const day = await runDayOf(req);
  const init = await getInit(store, { username: name, day, today: today(req), now: Date.now() });
  const text = shareText(init, (id) => GAME_META[id]?.title ?? id);
  if (!text) return void res.json({ ok: false, message: 'Play today’s run first' });
  if (await hasShared(store, day, name)) return void res.json({ ok: true, message: 'Already posted' });
  comments.push(`${name}: ${text}`);
  await markShared(store, day, name);
  res.json({ ok: true, message: 'Posted to the comments' });
});
app.post('/api/join', (_req, res) => void res.json({ ok: true, message: 'Joined r/mocksub' }));
app.post('/api/flair', async (req, res) => {
  const init = await getInit(store, { username: user(req), day: shownDay(req), today: today(req), now: Date.now() });
  const name = user(req);
  if (name) await markFlair(store, name);
  res.json({ ok: true, message: `Flair set: ${streakFlair(init.streak, init.best)}` });
});
app.post('/api/start', async (req, res) => {
  res.json(await startRun(store, { username: user(req), day: await startDayOf(req), now: Date.now() }));
});
app.post('/api/submit', async (req, res) => {
  const rounds = cleanRounds(req.body?.rounds);
  if (!rounds) return void res.status(400).json({ status: 'error' });
  const day = await runDayOf(req);
  if (await tooQuick(store, { username: user(req), day, now: Date.now() })) {
    return void res.status(425).json({ status: 'error', message: 'That run came in faster than five rounds can be played' });
  }
  const out = await submitRun(store, { username: user(req), day, today: today(req), rounds });
  if (out.saved) send(feedChannel(day), { t: 'score', name: user(req), total: out.total });
  res.json(out);
});
const who = (req: express.Request) => user(req) ?? guestName(req.body?.guest) ?? 'guest-anon';
app.post('/api/party/beat', async (req, res) => {
  res.json(await partyBeat(store, POST, who(req), Date.now(), req.body?.matchId));
});
app.post('/api/party/start', async (req, res) => {
  res.json(await partyStart(store, POST, who(req), Date.now()));
  send(partyChannel(POST), { t: 'sync' });
});
app.post('/api/party/ready', async (req, res) => {
  const { state, fresh } = await partyReady(store, POST, who(req), Date.now(), String(req.body?.matchId ?? ''), req.body?.round);
  res.json(state);
  if (fresh) send(partyChannel(POST), { t: 'sync' });
});
app.post('/api/party/score', async (req, res) => {
  res.json(await partyScore(store, POST, who(req), Date.now(), String(req.body?.matchId ?? ''), req.body?.rounds, req.body?.live));
  if (!(Number(req.body?.live) > 0)) send(partyChannel(POST), { t: 'sync' });
});

// Opening the bare address lands in the game, logged in as a default player.
app.get('/', (req, res) => res.redirect(user(req) ? '/game.html' : '/game.html?u=player'));
app.use(express.static(path.resolve(process.cwd(), 'dist/mock-client')));
const port = Number(process.env.PORT) || 5199;
app.listen(port, () => console.log(`mock Karma Rush Rampage on http://localhost:${port}/splash.html?u=alice`));
