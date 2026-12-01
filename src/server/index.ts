import express, { type Request, type Response } from 'express';
import { telemetryRouter } from '@devvit/analytics/server/reddit';
import { context, createServer, getServerPort, realtime, reddit, redis } from '@devvit/web/server';
import {
  feedChannel,
  partyChannel,
  type FeedMessage,
  type PartyBeat,
  type PartyMessage,
  type PartyScore,
  type SocialResponse,
  type SubmitRequest,
} from '../shared/api';
import { GAME_META, dayKey } from '../shared/daily';
import { FLAGS } from '../shared/flags';
import {
  cleanRounds,
  avatarKnown,
  getInit,
  guestName,
  hasShared,
  markDealt,
  markFlair,
  markShared,
  partyBeat,
  partyReady,
  partyScore,
  partyStart,
  postClock,
  postDay as dayOfPost,
  postTitle,
  runDay,
  setAvatar,
  shareText,
  streakFlair,
  submitRun,
  wantsFlair,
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
    res.json({
      ...init,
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
    const day = await runDayHere(name, at, (req.body as { day?: unknown })?.day);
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

async function dayLineupTitles(day: string): Promise<string[]> {
  const init = await getInit(store, { username: null, day, today: day, now: Date.now() });
  return init.lineup.map((id) => GAME_META[id]?.title ?? id);
}

/** Shown where the game itself cannot be: old-style pages and link previews. */
const HOW_TO_OPEN = 'Open this post in the app or on the new site to play.';

async function createDailyPost(): Promise<{ id: string; created: boolean }> {
  const day = dayKey();
  const existing = await redis.get(`post:${day}`);
  if (existing) return { id: existing, created: false };
  // A line-up that cannot be read must not cost the day its post: the title then goes without the games.
  const games = await dayLineupTitles(day).catch((err) => {
    console.error(`could not read the line-up of ${day} for the post title`, err);
    return [] as string[];
  });
  const title = postTitle(day, games);
  const post = await reddit.submitCustomPost({
    subredditName: context.subredditName,
    title,
    entry: 'default',
    postData: { day },
    textFallback: {
      text: `${title}. Five rapid-fire three-button rounds, one shot at the daily leaderboard. ${HOW_TO_OPEN}`,
    },
  });
  await redis.set(`post:${day}`, post.id);
  return { id: post.id, created: true };
}

const postUrl = (id: string) => `https://reddit.com/r/${context.subredditName}/comments/${id.replace(/^t3_/, '')}`;

router.post(
  '/internal/menu/post-create',
  route(async (_req, res) => {
    const { id, created } = await createDailyPost();
    res.json({
      showToast: created ? 'Posted today’s Karma Rush Rampage' : 'Today’s Karma Rush Rampage is already up',
      navigateTo: postUrl(id),
    });
  })
);

// ------------------------------------------------------- the always-on post
// One post with no day stamped on it. Whenever it is opened it is today's Rush, so a
// link to it never goes stale: it is the one to pin, and the one to hand to a judge.

const EVERGREEN = 'post:evergreen';
const EVERGREEN_TITLE = "Karma Rush Rampage: today's five, every day";

const lockKey = (what: string) => `postlock:${what}`;

/**
 * Takes the right to create a post for a minute, so two taps on the menu cannot make two
 * posts. The lock is its own key; `post:…` keys only ever hold a real post id. Should the
 * lock itself fail, creating goes ahead without it.
 */
async function claimPost(what: string): Promise<boolean> {
  const mine = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  // A set that loses the race may come back empty or may throw: either way, whose mark is
  // on the lock afterwards is what decides.
  await redis.set(lockKey(what), mine, { nx: true, expiration: new Date(Date.now() + 60_000) }).catch((err) => {
    console.error(`could not write the post lock for ${what}`, err);
  });
  try {
    const held = await redis.get(lockKey(what));
    return !held || held === mine;
  } catch (err) {
    console.error(`post lock for ${what} failed, going ahead without it`, err);
    return true;
  }
}

/** False only when the post is plainly gone (removed or deleted), or what is stored is not a post id. A lookup that fails keeps the post. */
async function stillUp(id: string): Promise<boolean> {
  if (!/^t3_[a-z0-9]+$/i.test(id)) return false;
  try {
    const post = await reddit.getPostById(id as `t3_${string}`);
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
  const existing = await redis.get(EVERGREEN);
  if (existing && (await stillUp(existing))) return { id: existing, created: false };
  if (!(await claimPost('evergreen'))) {
    const made = await redis.get(EVERGREEN);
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
    await remember(EVERGREEN, post.id);
    return { id: post.id, created: true };
  } catch (err) {
    // Let the next tap try again at once.
    await redis.del(lockKey('evergreen')).catch(() => undefined);
    throw err;
  }
}

/**
 * Writes down a post that now exists, trying three times. Should it still fail, the post is
 * returned all the same (it is up, and the moderator is taken to it); the lock stays for its
 * minute so a second tap does not make another straight away.
 */
async function remember(key: string, id: string) {
  for (let tries = 1; ; tries++) {
    try {
      await redis.set(key, id);
      return;
    } catch (err) {
      console.error(`could not store ${key} = ${id} (try ${tries})`, err);
      if (tries >= 3) return;
    }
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

router.post(
  '/internal/on-app-install',
  route(async (_req, res) => {
    await createDailyPost();
    res.json({ status: 'ok' });
  })
);

router.post(
  '/internal/cron/daily-post',
  route(async (_req, res) => {
    await createDailyPost();
    res.json({ status: 'ok' });
  })
);

app.use(router);
// Devvit Journeys: the client's journey events arrive on /api/telemetry/*.
app.use(telemetryRouter);

const server = createServer(app);
server.on('error', (err) => console.error(`server error; ${err.stack}`));
server.listen(getServerPort());
