import express, { type Request, type Response } from 'express';
import { telemetryRouter } from '@devvit/analytics/server/reddit';
import { context, createServer, getServerPort, realtime, reddit, redis, scheduler } from '@devvit/web/server';
import {
  feedChannel,
  partyChannel,
  type FeedMessage,
  type PartyBeat,
  type PartyMessage,
  type PartyScore,
  type SocialResponse,
  type StartRequest,
  type SubmitRequest,
} from '../shared/api';
import { GAME_META, dayKey } from '../shared/daily';
import { FLAGS } from '../shared/flags';
import {
  cleanRounds,
  avatarKnown,
  claimLock,
  dayPost,
  dealtDay,
  getInit,
  guestName,
  hasShared,
  isPostId,
  markDealt,
  markFlair,
  markShared,
  openDay,
  partyBeat,
  partyReady,
  partyScore,
  partyStart,
  postClock,
  postDay as dayOfPost,
  postLockKey,
  rememberPost,
  runDay,
  setAvatar,
  shareText,
  startRun,
  storedPost,
  streakFlair,
  submitRun,
  tooQuick,
  wantsFlair,
  type OpenedDay,
  type PostDesk,
  type Store,
} from './core';

const store: Store = redis;

const app = express();
app.use(express.json());
const router = express.Router();

/**
 * The clock for one request, read once: the time, today's UTC day, and the day this post
 * shows. That is the day stamped on the post at creation. The always-on post has no stamp,
 * so every time it is opened it is the current UTC day's Rush: that day's five and that
 * day's board.
 */
type Clock = ReturnType<typeof postClock>;
const clock = (): Clock => postClock(context.postData, Date.now());

/** The always-on post's id, when this is it and a run on it may keep the day it was dealt. */
function alwaysOn(): string | null {
  const stamped = dayOfPost(context.postData, '') !== '';
  return FLAGS.midnightRun && !stamped ? (context.postId ?? null) : null;
}

/**
 * The day a run handed in on this post counts for: on the always-on post a run that straddles
 * 00:00 UTC keeps its day. `played` is the day the app says the run was dealt on, when it says.
 */
async function runDayHere(name: string | null, at: Clock, played?: unknown): Promise<string> {
  const post = alwaysOn();
  if (!post) return at.day;
  try {
    return await runDay(store, post, name, at.today, at.now, played);
  } catch (err) {
    // Not knowing which five this player was dealt must never cost them the run: it counts for today.
    console.error('could not read what this player was dealt, filing the run under today', err);
    return at.today;
  }
}

/** The day a run that is starting now on this post is for: on the always-on post, the five this player was last dealt. */
async function startDayHere(name: string | null, at: Clock, played?: unknown): Promise<string> {
  const post = alwaysOn();
  if (!post) return at.day;
  try {
    return await dealtDay(store, post, name, at.today, played);
  } catch (err) {
    console.error('could not read what this player was dealt, stamping the start for today', err);
    return at.today;
  }
}

async function username(): Promise<string | null> {
  return context.username ?? (await reddit.getCurrentUsername()) ?? null;
}

/** Looks a player's Reddit avatar up the first time they are seen, and remembers it. */
async function rememberAvatar(name: string | null) {
  if (!name || (await avatarKnown(store, name))) return;
  try {
    await setAvatar(store, name, await reddit.getSnoovatarUrl(name));
  } catch (err) {
    console.error(`avatar lookup for ${name} failed`, err);
  }
}

async function push<T extends FeedMessage | PartyMessage>(channel: string, msg: T) {
  try {
    await realtime.send(channel, msg);
  } catch (err) {
    console.error(`realtime send to ${channel} failed`, err);
  }
}

const route =
  (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      console.error(`${req.method} ${req.path} failed`, err);
      res.status(500).json({ status: 'error', message: 'Something went wrong' });
    }
  };

router.get(
  '/api/init',
  route(async (_req, res) => {
    const name = await username();
    await rememberAvatar(name);
    const { now, today, day } = clock();
    const init = await getInit(store, { username: name, day, today, now });
    const post = alwaysOn();
    if (name && post) {
      // The note only settles a run handed in across midnight (without it the run counts for
      // today), so failing to write it must not fail the player's day.
      await markDealt(store, post, name, day, now).catch((err) => console.error('could not note what this player was dealt', err));
    }
    // An older day's post leads to today's: its own post, else the always-on one, which is always today's.
    const todays = await todaysPost(today);
    const todayPost = init.isToday ? null : (todays ?? (await storedPost(store, EVERGREEN).catch(() => null)));
    res.json({
      ...init,
      ...(todayPost ? { todayPost } : {}),
      subreddit: context.subredditName,
      shared: name ? await hasShared(store, day, name) : false,
      flair: name ? await wantsFlair(store, name) : false,
    });
  })
);

router.post(
  '/api/submit',
  route(async (req, res) => {
    const rounds = cleanRounds((req.body as SubmitRequest)?.rounds);
    if (!rounds) {
      res.status(400).json({ status: 'error', message: 'Bad rounds' });
      return;
    }
    const at = clock();
    const name = await username();
    const day = await runDayHere(name, at, (req.body as SubmitRequest | undefined)?.day);
    // Refused only when a start was stamped and the run came sooner than its rounds can be
    // played. A missing stamp, or a check that cannot be made, never costs a run.
    if (await tooQuick(store, { username: name, day, now: at.now }).catch(() => false)) {
      console.log(`refused a run from ${name} for ${day}: it came sooner after its start than five rounds can be played`);
      res.status(425).json({ status: 'error', message: 'That run came in faster than five rounds can be played' });
      return;
    }
    const out = await submitRun(store, { username: name, day, today: at.today, rounds });
    if (out.saved && name) {
      await push<FeedMessage>(feedChannel(day), { t: 'score', name, total: out.total });
      // A player who wears the flair gets it refreshed with their new streak and best. The run
      // is saved by now: nothing about the flair may turn the answer into a failure.
      try {
        if (await wantsFlair(store, name)) {
          await reddit.setUserFlair({ subredditName: context.subredditName, username: name, text: streakFlair(out.streak, out.best) });
        }
      } catch (err) {
        console.error('flair refresh failed', err);
      }
    }
    res.json(out);
  })
);

/** A daily run's countdown has begun: the server stamps the day's first start and counts this one. */
router.post(
  '/api/start',
  route(async (req, res) => {
    const at = clock();
    const name = await username();
    const day = await startDayHere(name, at, (req.body as StartRequest | undefined)?.day);
    res.json(await startRun(store, { username: name, day, now: at.now }));
  })
);

// ------------------------------------------------- result card: community

const social = (fn: (name: string, req: Request) => Promise<SocialResponse>) =>
  route(async (req, res) => {
    const name = await username();
    if (!name) {
      res.json({ ok: false, message: 'Log in to do that' } satisfies SocialResponse);
      return;
    }
    res.json(await fn(name, req));
  });

/** Posts the player's score under the day's post: as them where Reddit allows it, else from the app. */
router.post(
  '/api/share',
  social(async (name, req) => {
    const at = clock();
    const day = await runDayHere(name, at, (req.body as { day?: unknown } | undefined)?.day);
    const post = context.postId;
    const init = await getInit(store, { username: name, day, today: at.today, now: at.now });
    const text = shareText(init, (id) => GAME_META[id]?.title ?? id);
    if (!post || !text) return { ok: false, message: 'Play today’s run first' };
    if (await hasShared(store, day, name)) return { ok: true, message: 'Already posted' };
    try {
      await reddit.submitComment({ id: post, text, runAs: 'USER' });
    } catch (err) {
      console.error('comment as user failed, posting from the app', err);
      await reddit.submitComment({ id: post, text: `u/${name} scored ${text}` });
    }
    await markShared(store, day, name);
    return { ok: true, message: 'Posted to the comments' };
  })
);

router.post(
  '/api/join',
  social(async () => {
    try {
      await reddit.subscribeToCurrentSubreddit();
    } catch (err) {
      // Shown to the player for now, so a failed join can be diagnosed from a playtest.
      console.error('subscribe failed', err);
      return { ok: false, message: `Could not join: ${err instanceof Error ? err.message : String(err)}`.slice(0, 160) };
    }
    return { ok: true, message: `Joined r/${context.subredditName}` };
  })
);

/** Opt-in: the player asks to wear their streak as flair in this community. */
router.post(
  '/api/flair',
  social(async (name) => {
    const init = await getInit(store, { username: name, ...clock() });
    const text = streakFlair(init.streak, init.best);
    await reddit.setUserFlair({ subredditName: context.subredditName, username: name, text });
    await markFlair(store, name);
    return { ok: true, message: `Flair set: ${text}` };
  })
);

async function partyWho(body: PartyBeat): Promise<string | null> {
  const name = await username();
  await rememberAvatar(name);
  return name ?? guestName(body?.guest);
}

function partyRoute(
  fn: (post: string, who: string, body: PartyBeat & Partial<PartyScore>) => ReturnType<typeof partyBeat>,
  notify: boolean | 'onRoundEnd'
) {
  return route(async (req, res) => {
    const post = context.postId;
    const who = await partyWho(req.body);
    if (!post || !who) {
      res.status(400).json({ status: 'error', message: 'Party needs a post and a player' });
      return;
    }
    const state = await fn(post, who, req.body ?? {});
    // A finished round is news for everyone; a mid-round progress ping is not worth a broadcast.
    const midRound = notify === 'onRoundEnd' && Number((req.body as PartyScore)?.live) > 0;
    if (notify && !midRound) await push<PartyMessage>(partyChannel(post), { t: 'sync' });
    res.json(state);
  });
}

router.post('/api/party/beat', partyRoute((post, who, b) => partyBeat(store, post, who, Date.now(), b.matchId), false));
router.post('/api/party/start', partyRoute((post, who) => partyStart(store, post, who, Date.now()), true));
router.post(
  '/api/party/score',
  partyRoute((post, who, b) => partyScore(store, post, who, Date.now(), String(b.matchId ?? ''), b.rounds, b.live), 'onRoundEnd')
);

router.post(
  '/api/party/ready',
  route(async (req, res) => {
    const post = context.postId;
    const who = await partyWho(req.body);
    if (!post || !who) {
      res.status(400).json({ status: 'error', message: 'Party needs a post and a player' });
      return;
    }
    const { state, fresh } = await partyReady(store, post, who, Date.now(), String(req.body?.matchId ?? ''), req.body?.round);
    // One more player ready (or the round now has its start time): everyone should hear.
    if (fresh) await push<PartyMessage>(partyChannel(post), { t: 'sync' });
    res.json(state);
  })
);

// ------------------------------------------------------------- daily posts
// Each UTC day has a post of its own, made by the hourly task. Making it is also the
// rollover: yesterday's post gets its final podium, today's is pinned and asks its question
// (`openDay` in core.ts). Should the task miss, the first request of the day asks for it.

/** Shown where the game itself cannot be: old-style pages and link previews. */
const HOW_TO_OPEN = 'Open this post in the app or on the new site to play.';

const postUrl = (id: string) => `https://reddit.com/r/${context.subredditName}/comments/${id.replace(/^t3_/, '')}`;

function asPost(id: string): `t3_${string}` {
  if (!isPostId(id)) throw new Error(`not a post id: ${id}`);
  return id;
}

/** The rollover's calls to Reddit. Each one is only proved by a playtest on Reddit. */
const desk: PostDesk = {
  async create(day, title) {
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title,
      entry: 'default',
      postData: { day },
      textFallback: {
        text: `${title}. Five rapid-fire three-button rounds, one shot at the daily leaderboard. ${HOW_TO_OPEN}`,
      },
    });
    console.log(`posted ${day}: ${post.id}`);
    return post.id;
  },
  async pin(post, text) {
    // From the app account (the default), so it reads as the game speaking.
    const comment = await reddit.submitComment({ id: asPost(post), text });
    try {
      await comment.distinguish(true);
    } catch (err) {
      console.error(`commented on ${post} but could not pin the comment`, err);
    }
  },
  async sticky(fresh, old) {
    // A community has two sticky slots, and pinning into a full one pushes a post out. Only
    // the app's own day posts are unpinned; a post a moderator pinned (the always-on one, say)
    // is never pushed out, so with both slots held by such posts today's stays unpinned.
    const unpinned = new Set<string>();
    for (const id of old) {
      try {
        const post = await reddit.getPostById(asPost(id));
        if (!post.stickied) continue;
        await post.unsticky();
        unpinned.add(id);
      } catch (err) {
        console.error(`could not unpin ${id}`, err);
      }
    }
    // What else is pinned: the community's pinned posts head its hot list, and the always-on
    // post (the link handed to judges) is looked up by itself as well.
    const held = new Set<string>();
    try {
      const hot = await reddit.getHotPosts({ subredditName: context.subredditName, limit: 5, pageSize: 5 }).all();
      for (const p of hot) if (p.stickied && p.id !== fresh && !unpinned.has(p.id)) held.add(p.id);
    } catch (err) {
      console.error(`could not see what is pinned, so ${fresh} is left unpinned`, err);
      return false;
    }
    const always = await storedPost(store, EVERGREEN).catch(() => null);
    if (always && always !== fresh && !held.has(always)) {
      // Not sure whether it is pinned: count it as pinned.
      if (await reddit.getPostById(always).then((p) => p.stickied, () => true)) held.add(always);
    }
    if (held.size >= 2) {
      console.log(`both sticky slots are held (${[...held].join(', ')}): ${fresh} is left unpinned`);
      return false;
    }
    await (await reddit.getPostById(asPost(fresh))).sticky();
    return true;
  },
  // A link inside the community, so a comment never has to spell out the site's address.
  link: (post) => `/r/${context.subredditName}/comments/${post.replace(/^t3_/, '')}/`,
};

/** Makes sure today has its post; when it has to be made, the rollover runs. */
const openToday = () => openDay(store, desk, dayKey(), Date.now());

/**
 * Today's post, when it is up. When it is not (the hourly task missed), the job that makes
 * it is asked for, at most once a minute. It is never made here, where a player is waiting.
 */
async function todaysPost(today: string): Promise<string | null> {
  try {
    const id = await dayPost(store, today);
    if (id) return id;
    if (await claimLock(store, `postnudge:${today}`, Date.now())) {
      await scheduler.runJob({ name: 'open-day', runAt: new Date(Date.now() + 1000) });
      console.log(`today's post (${today}) is missing: asked for it`);
    }
  } catch (err) {
    console.error(`could not check on today's post (${today})`, err);
  }
  return null;
}

router.post(
  '/internal/menu/post-create',
  route(async (_req, res) => {
    let opened: OpenedDay;
    try {
      opened = await openToday();
    } catch (err) {
      // The moderator gets a sentence, not a bare failure.
      console.error('could not create today’s post', err);
      res.json({ showToast: 'Could not create today’s post. Try again in a moment.' });
      return;
    }
    if (!opened.id) {
      res.json({ showToast: 'Today’s post is being created. Try again in a minute.' });
      return;
    }
    res.json({
      showToast: opened.created ? 'Posted today’s Karma Rush Rampage' : 'Today’s Karma Rush Rampage is already up',
      navigateTo: postUrl(opened.id),
    });
  })
);

// The hourly task, and the one-off job a request asks for when today's post is missing.
const dayTask = route(async (_req, res) => {
  await openToday();
  res.json({ status: 'ok' });
});
router.post('/internal/cron/daily-post', dayTask);
router.post('/internal/scheduler/open-day', dayTask);

router.post(
  '/internal/on-app-install',
  route(async (_req, res) => {
    // A failure here is only logged: the hourly task, or the first player, brings the post.
    await openToday().catch((err) => console.error('could not create today’s post on install', err));
    res.json({ status: 'ok' });
  })
);

// ------------------------------------------------------- the always-on post
// One post with no day stamped on it. Whenever it is opened it is today's Rush, so a
// link to it never goes stale: it is the one to pin, and the one to hand to a judge.

const EVERGREEN = 'post:evergreen';
const EVERGREEN_TITLE = "Karma Rush Rampage: today's five, every day";

/** False only when the post is plainly gone (removed or deleted). A lookup that fails keeps the post. */
async function stillUp(id: `t3_${string}`): Promise<boolean> {
  try {
    const post = await reddit.getPostById(id);
    return !(post.removed || ['deleted', 'moderator', 'author'].includes(post.removedByCategory ?? ''));
  } catch (err) {
    console.error(`could not look up post ${id}, keeping it`, err);
    return true;
  }
}

/**
 * Creates the always-on post once; after that it only finds it. A moderator who removed it
 * gets a new one. `id` is null while another request is creating it.
 */
async function evergreenPost(): Promise<{ id: string | null; created: boolean }> {
  const existing = await storedPost(store, EVERGREEN);
  if (existing && (await stillUp(existing))) return { id: existing, created: false };
  if (!(await claimLock(store, postLockKey('evergreen'), Date.now()))) {
    const made = await storedPost(store, EVERGREEN);
    return { id: made && made !== existing ? made : null, created: false };
  }
  try {
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title: EVERGREEN_TITLE,
      entry: 'default',
      // No `day` in its data, on purpose: that is what makes this post today's Rush on every open.
      textFallback: {
        text: `Karma Rush Rampage: five rapid-fire three-button rounds, a new five every day at 00:00 UTC, one shot at the daily leaderboard. ${HOW_TO_OPEN}`,
      },
    });
    // Should storing it fail, the post is returned all the same (it is up, and the moderator
    // is taken to it); the lock stays for its minute so a second tap does not make another.
    await rememberPost(store, EVERGREEN, post.id);
    return { id: post.id, created: true };
  } catch (err) {
    // Let the next tap try again at once.
    await redis.del(postLockKey('evergreen')).catch(() => undefined);
    throw err;
  }
}

router.post(
  '/internal/menu/post-evergreen',
  route(async (_req, res) => {
    let made: Awaited<ReturnType<typeof evergreenPost>>;
    try {
      made = await evergreenPost();
    } catch (err) {
      // The moderator gets a sentence, not a bare failure.
      console.error('could not create the always-on post', err);
      res.json({ showToast: 'Could not create the always-on post. Try again in a moment.' });
      return;
    }
    const { id, created } = made;
    if (!id) {
      res.json({ showToast: 'The always-on post is being created. Try again in a minute.' });
      return;
    }
    res.json({
      showToast: created ? 'Posted the always-on Karma Rush Rampage. Pin it!' : 'Opening the always-on Karma Rush Rampage',
      navigateTo: postUrl(id),
    });
  })
);

app.use(router);
// Devvit Journeys: the client's journey events arrive on /api/telemetry/*.
app.use(telemetryRouter);

const server = createServer(app);
server.on('error', (err) => console.error(`server error; ${err.stack}`));
server.listen(getServerPort());
