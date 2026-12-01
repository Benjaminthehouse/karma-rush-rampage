import type {
  InitResponse,
  PartyBeat,
  PartyReady,
  PartyScore,
  PartyState,
  SocialResponse,
  StartResponse,
  SubmitRequest,
  SubmitResponse,
} from '../shared/api';

/** No request is waited on for longer than this: a stalled connection must not hang a screen. */
const TIMEOUT_MS = 8000;
/** How long to wait after the first, second and third failed try before going again. */
export const BACKOFF_MS = [400, 1200, 3600] as const;

/** A request that got an answer, but not a good one. `status` is the HTTP status. */
export class ApiError extends Error {
  constructor(
    path: string,
    readonly status: number
  ) {
    super(`${path} → ${status}`);
  }
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

async function once<T>(path: string, body?: unknown): Promise<T> {
  // Web views old enough to lack AbortController simply go without the timeout.
  const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = window.setTimeout(() => ctl?.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl?.signal,
    });
    if (!res.ok) throw new ApiError(path, res.status);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Trying again can only help when the failure was the connection or the server having a bad moment. */
const worthRetrying = (err: unknown) => !(err instanceof ApiError) || err.status >= 500 || err.status === 408 || err.status === 429;

/**
 * One call to the game server. Every try is cut off after TIMEOUT_MS. With `tries` above 1 a
 * failed try is repeated after BACKOFF_MS; only use that for calls that are safe to send twice.
 */
async function call<T>(path: string, body?: unknown, tries = 1): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await once<T>(path, body);
    } catch (err) {
      if (n >= tries - 1 || !worthRetrying(err)) throw err;
      await sleep(BACKOFF_MS[Math.min(n, BACKOFF_MS.length - 1)]);
    }
  }
}

export const api = {
  /** Reading the day is safe to repeat. */
  init: (tries = 3) => call<InitResponse>('/api/init', undefined, tries),
  /** The server keeps a player's first run of a day, so sending a run twice is safe. */
  submit: (b: SubmitRequest) => call<SubmitResponse>('/api/submit', b, 3),
  /** Tells the server a daily run's countdown has begun. Nothing waits on the answer. */
  start: () => call<StartResponse>('/api/start', {}),
  partyBeat: (b: PartyBeat) => call<PartyState>('/api/party/beat', b),
  partyStart: (b: PartyBeat) => call<PartyState>('/api/party/start', b),
  partyScore: (b: PartyScore) => call<PartyState>('/api/party/score', b),
  partyReady: (b: PartyReady) => call<PartyState>('/api/party/ready', b),
  share: () => call<SocialResponse>('/api/share', {}),
  join: () => call<SocialResponse>('/api/join', {}),
  flair: () => call<SocialResponse>('/api/flair', {}),
};

export const fmt = (n: number) => n.toLocaleString('en-US');
