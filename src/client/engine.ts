// Runs one match: five rounds on a fixed timeline (intro → play → result).
// The timeline is driven by a clock supplied by the caller, so a solo run and a
// synced party match are the same code with a different start time. Everything
// timed inside a phase (announcer words, score count-up) is a cue checked against
// that clock, never a timer, so nothing can fire after the phase is over.
import type { Rival } from '../shared/api';
import { GAME_META, GO_MS, MAX_ROUND_SCORE, TIMING, hashStr, mulberry32, timeline, type Phase, type Round } from '../shared/daily';
import { FLAGS } from '../shared/flags';
import { fmt } from './api';
import { avatar, react, shortName } from './avatar';
import { createBot } from './bot';
import { createFx } from './fx';
import { actor, type Actor, type ActorMood } from './kit/cast';
import { BEAT_SYNC, COLOR, beatMs, clamp1000, h, type Btn, type GameInst } from './games/common';
import { GAMES } from './games/registry.gen';
import { FIXED_NOTES, HIT_GOOD, HIT_VOICE, ON_THE_BEAT } from './hits';
import { music, sfx } from './sfx';
import { starOf } from './stars';
import { voice } from './voice';

/** A paced round scoring under this did not click with the player: it earns one free retry. */
const RETRY_UNDER = 200;

/** Speech engines take about this long to start a word, so each one is asked for early. */
const VOICE_LEAD = 90;

/** A visibility event this long after the last frame came late: the last frame is where the player left. */
const GAP_MS = 500;
/**
 * A solo run that got no frame for this long, with no word from the page, was interrupted:
 * web views do not always say when the app goes to the background. A slow phone can stall
 * for half a second on its own (a first paint of new art), so a shorter gap is just a slow
 * frame, as it always was.
 */
const STALL_MS = 1000;
/** A gap this long was the app being left, not a stall: it waits for a tap like any other leave. */
const LEFT_MS = 5000;
/** The 3-2-1 between the tap on PAUSED and the round carrying on. */
const RESUME_MS = 1500;
/** Frames drawn by a page that still calls itself hidden before it is taken to be back (about 1.5 s). */
const AWAY_FRAMES = 90;
/** A phase reached this late was not seen from its start: the clock ran on while the player was away. */
const LATE_MS = 250;
/** A cue running this long after its moment still shows what it shows, but makes no sound. */
const STALE_MS = 400;
/** How long the result card's score counts up, and when its verdict stamps in after that. */
const COUNT_MS = 700;
const STAMP_AT = 100 + COUNT_MS + 120;
/** After a tap finishes the shout, how long before a tap can start the round: time to read the how-to. */
const READ_DEAF_MS = 500;
/** How long the free-retry card ignores taps: a thumb still mashing from the round must not KEEP by accident. */
const RETRY_DEAF_MS = 600;

/** Pad labels that only name the pad's colour or place say nothing a legend needs to repeat. */
const PLAIN_LABEL = /^(R\/)?(RED|GREEN|BLUE|LEFT|MIDDLE|MID|CENTRE|CENTER|RIGHT)$/i;
/** Whether a game's three pad labels are worth a legend row: not three of the same, not just colours or places. */
export const legendWorthShowing = (labels: readonly string[]) =>
  !labels.every((l) => l === labels[0]) && !labels.every((l) => PLAIN_LABEL.test(l.trim()));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export type Match = {
  done: Promise<number[]>;
  press(b: Btn): void;
  release(b: Btn): void;
  stop(): void;
  /** False while the game on screen has asked for taps on its scene to be ignored. */
  stageTaps(): boolean;
  /**
   * True while the card on screen takes a tap anywhere in the arena as the green pad: the
   * GET READY card, a round's instructions, and (solo) the result card once its verdict is in.
   */
  tapAnywhere(): boolean;
  /** Re-render standings when fresher rival scores arrive. */
  refresh(): void;
  /**
   * The app went to the background (another app, a call, the lock screen). A solo run's
   * clock stops where it is; a party's shared clock cannot, so there the match runs on.
   */
  away(): void;
  /** The app is on screen again. */
  back(): void;
};

const TIERS = ['ZERO KARMA', 'OOF', 'NOT BAD', 'GREAT!', 'PERFECT!'];
const tier = (score: number) => (score >= 950 ? 4 : score >= 700 ? 3 : score >= 400 ? 2 : score > 0 ? 1 : 0);
export const rating = (score: number) => TIERS[tier(score)];

/** Standings after `through` rounds; a rival with no score yet for a round shows as still playing. */
export function standings(me: string, mine: number[], rivals: Rival[], through: number, myAvatar?: string): HTMLElement {
  const sum = (a: number[]) => a.slice(0, through).reduce((x, y) => x + y, 0);
  const rows = [
    { name: me, total: sum(mine), you: true, bot: false, pending: false, avatar: myAvatar },
    ...rivals.map((r) => ({
      name: r.name,
      total: sum(r.rounds),
      you: false,
      bot: !!r.bot,
      pending: r.rounds.length < through,
      avatar: r.avatar,
    })),
  ].sort((a, b) => b.total - a.total);
  const list = h('ol', 'standings');
  const max = Math.max(1, through * MAX_ROUND_SCORE);
  rows.slice(0, 6).forEach((r, i) => {
    const li = h('li', r.you ? 'you' : '');
    li.style.setProperty('--i', String(i));
    const bar = h('i');
    bar.style.width = `${Math.max(2, (r.total / max) * 100)}%`;
    const name = h('span', 'who', r.you && r.name !== 'you' ? `${r.name} (you)` : r.name);
    const face = avatar(r.name, { url: r.avatar, bot: r.bot });
    // A house bot sulks once you are past it and grins while it is ahead.
    if (r.bot) react(face, rows.find((x) => x.you)!.total > r.total ? 'sad' : 'happy');
    name.prepend(face);
    if (r.bot) name.append(h('em', '', 'bot'));
    li.append(bar, name, h('span', 'pts', r.pending ? `${fmt(r.total)}…` : fmt(r.total)));
    list.append(li);
  });
  return list;
}

/** On the round's mood for a tier, best to worst: OP's reaction on the result card. */
const TIER_MOOD: ActorMood[] = ['sad', 'shock', 'idle', 'happy', 'wink'];

/** A cast member standing on a card, bobbing in two steps. `px` is em per art pixel's worth (see actor()). */
function standee(who: Actor['who'], mood: ActorMood, px: number, cls: string): { el: HTMLElement; face: Actor } {
  const face = actor(who, { mood, px });
  const el = h('div', cls);
  const bob = h('div', 'bob');
  bob.append(face.el);
  el.append(bob);
  return { el, face };
}

/** Swaps a standee's face and makes it hop once, so the change shows even where the face falls back. */
function reactStandee(s: { el: HTMLElement; face: Actor }, mood: ActorMood) {
  s.face.mood(mood);
  s.face.el.classList.remove('hop');
  void s.face.el.offsetWidth;
  s.face.el.classList.add('hop');
}

/**
 * Something due `at` ms into a phase. `show` is what it leaves on screen; `sound` is the
 * noise and flash that go with it, dropped when the cue runs long after its moment (the
 * clock jumped), so a late card fills in quietly, never in a burst.
 */
type Cue = { at: number; show?: () => void; sound?: () => void };

export function runMatch(o: {
  lineup: Round[];
  /** ms since the match started; negative while counting down. */
  clock: () => number;
  me: string;
  /** The community this is played in, without the r/ prefix. */
  sub?: string;
  /** The player's own Reddit avatar image, if they have one. */
  avatar?: string;
  rivals: () => Rival[];
  setPads: (labels: [string, string, string]) => void;
  /** Light a pad for a beat (the announcer's words chase across the pads). */
  pulsePad?: (b: Btn) => void;
  /** Called about once a second mid-round with the score so far (party players share it). */
  onLive?: (rounds: number[], live: number) => void;
  /** Which pads are physically down right now, so a pad held through the intro still counts. */
  held?: () => readonly boolean[];
  /** Demo mode: a bot plays by following each game's hint(). Practice only. */
  autoplay?: { press: (b: Btn) => void; release: (b: Btn) => void };
  /**
   * Solo runs set this: nobody else shares the clock, so it can wait for the player.
   * Each round's instructions stay up until a button is tapped, and a round that scores
   * next to nothing (the game plainly did not click) offers one free retry.
   */
  paced?: boolean;
  /**
   * Live Party sets this: the shared clock itself waits at the end of each round's
   * instructions until everyone has tapped READY (or time is up). `ready` reports this
   * player's tap; `status` says how the wait for that round is going.
   */
  gate?: {
    ready: (round: number) => void;
    status: (round: number) => { ready: number; of: number; left: number };
  };
  onRound?: (rounds: number[]) => void;
  /** How long the 3-2-1 before the first round lasts (ms); the digits step in thirds of it. */
  countdown?: number;
  /**
   * Straight in: the run opens on one GET READY card and the clock waits there until a tap
   * (taken on its release, so the same tap unlocks sound). `go` is called as the 3-2-1 begins;
   * `menu` is the card's small MENU link.
   */
  start?: { eyebrow: string; go: () => void; menu: () => void };
}): Match {
  const phases = timeline(o.lineup);
  const arena = $('arena');
  const stage = $('stage');
  const card = $('card');
  const bar = $('timebar').firstElementChild as HTMLElement;
  const pips = $('pips');
  const comboEl = $('combo');
  const fx = createFx(arena, $('fx'));
  const scores: number[] = [];
  const down = [false, false, false];
  let p = -1;
  /** False when phase `p` was already over by the time it was reached, so it was never put on screen. */
  let built = false;
  // ---- the match clock.
  // Match time is the caller's clock minus every stretch the clock has stood still. A solo
  // run stands still while a card waits for a tap and while the app is away or paused; a
  // shared clock (Live Party) is never stopped from here.
  let heldMs = 0; // total time stood still so far
  let waitSince = -1; // the caller's clock when the current standstill began, or -1 while running
  let waitFor: '' | 'ready' | 'retry' | 'start' = '';
  let readyFrom = Infinity; // ms into the intro from which a tap counts as "ready"
  let readyEl: HTMLElement | null = null;
  let wordsDone = Infinity; // ms into the intro at which the last word is in and the instructions show
  let gateText = ''; // what the party READY prompt says now
  const ready: boolean[] = []; // rounds whose instructions have been tapped away
  const retried: boolean[] = []; // rounds that have used their free retry
  const now = () => (waitSince >= 0 ? waitSince : o.clock()) - heldMs;
  /** Stops the clock at `at` (match time). */
  const freeze = (at: number) => {
    waitSince = o.clock();
    heldMs = waitSince - at;
  };
  /** Starts the clock again, at `at` (match time) if given, else where it stopped. */
  const thaw = (at?: number) => {
    heldMs = at === undefined ? heldMs + (o.clock() - waitSince) : o.clock() - at;
    waitSince = -1;
  };
  /** Stops the clock at `at` until a tap answers the card on screen. */
  const hold = (why: 'ready' | 'retry' | 'start', at: number) => {
    waitFor = why;
    freeze(at);
  };
  const resume = (at?: number) => {
    thaw(at);
    waitFor = '';
  };
  // ---- leaving the app mid-run (solo only).
  // 'away': the clock is stopped while the page is hidden. 'paused': a round was interrupted
  // and waits, exactly as it was, for a tap. 'resuming': the 3-2-1 after that tap.
  const canPause = FLAGS.pause && !!o.paced;
  let pause: '' | 'away' | 'paused' | 'resuming' = '';
  let seenRaw = NaN; // the caller's clock when the last frame finished
  let seenAt = NaN; // match time at that moment
  let resumeFrom = 0; // the caller's clock when the 3-2-1 began
  let resumeShown = 0; // the digit on screen
  let awayFrames = 0; // frames drawn since the page said it was hidden
  let stilled: Animation[] = []; // the scene's own animations, stopped while paused
  let playFrom = 0; // match time at which the game on stage started counting
  let inst: GameInst | null = null;
  let cues: Cue[] = [];
  let combo = 0;
  let raf = 0;
  let stopped = false;
  let lastCount = 0;
  let rushing = false;
  let lastPing = 0;
  let shownScore = -1;
  const raceEl = $('race');
  let racers: { name: string; you: boolean; bot: boolean; el: HTMLElement; face: HTMLElement; mood: ActorMood; bar: HTMLElement; curve: number; at: number }[] = [];
  let raceShown = '';
  let raceLead = -1;
  const countMs = o.countdown ?? TIMING.countdown;
  let startShown = false;
  let startArmed = false; // a press landed on the GET READY card; its release starts the run
  // Until this moment (performance.now()) a tap on the instructions or the retry card does
  // nothing: a thumb still mashing from the round, or the second half of a double tap that
  // finished the shout, must not throw away the free retry or skip the how-to unread.
  let deafUntil = 0;

  /**
   * The race strip: one cell per player, side by side, so nobody ever covers anybody.
   * Each cell is a face, a name and a bar that fills towards 1,000 as the round goes;
   * whoever is ahead right now wears the crown. Recorded runs carry their place on the
   * day's leaderboard, so it is plain who is being chased.
   */
  function lineUp() {
    const them = o.rivals().slice(0, 4);
    const who = [
      { name: o.me, you: true, avatar: o.avatar, bot: false, rank: undefined as number | undefined },
      ...them.map((r) => ({ name: r.name, you: false, avatar: r.avatar, bot: !!r.bot, rank: r.rank })),
    ];
    // Rebuilt only when the line-up changes (a party player joining), never every round.
    const key = who.map((n) => n.name).join('|');
    if (key !== raceShown) {
      raceShown = key;
      racers = who.map((n) => {
        const el = h('div', `racer${n.you ? ' you' : ''}`);
        const bar = h('i');
        const track = h('span', 'bar');
        track.append(bar);
        const label = h('em', '', n.you ? 'YOU' : shortName(n.name, who.length > 4 ? 7 : 9));
        const text = h('span', 'txt');
        text.append(label, track);
        const face = avatar(n.name, { url: n.avatar, bot: n.bot });
        el.append(face, text);
        if (n.rank) el.append(h('b', 'rank', `#${n.rank}`));
        // Ghost runs replay as a curve to their recorded score: some start fast, some finish strong.
        return { name: n.name, you: n.you, bot: n.bot, el, face, mood: 'idle' as ActorMood, bar, curve: 0.75 + (hashStr(n.name) % 60) / 100, at: -1 };
      });
      raceEl.replaceChildren(...racers.map((r) => r.el));
      raceLead = -1;
    }
    racers.forEach((r) => {
      r.at = -1;
      r.bar.style.transform = 'scaleX(0)';
      if (r.bot && r.mood !== 'idle') react(r.face, (r.mood = 'idle'));
    });
  }

  /** "You are racing": the same faces, introduced by name before the first round. */
  function versus(): HTMLElement {
    const row = h('div', 'versus');
    const them = o.rivals().slice(0, 3);
    if (!them.length) return row;
    // Racing the day's leader is the headline: their name, big.
    const top = them.find((r) => !r.bot && r.rank === 1);
    if (top) {
      const big = h('div', 'vs-top');
      big.append(h('span', '', 'YOU ARE RACING'), h('b', '', `u/${shortName(top.name, 16)},`), h('span', '', 'TODAY’S #1'));
      row.append(big);
    } else row.append(h('span', 'vs-title', them.some((r) => !r.bot) ? 'RACING TODAY’S PLAYERS' : 'RACING THE REGULARS'));
    const line = h('div', 'vs-line');
    for (const r of them) {
      const cell = h('div', 'vs-cell');
      const face = avatar(r.name, { url: r.avatar, bot: r.bot });
      if (r.bot) react(face, 'happy'); // nothing scored yet: the regulars fancy their chances
      cell.append(face, h('b', '', shortName(r.name, 12)), h('small', '', r.rank ? (r.rank === 1 ? '#1 today' : `#${r.rank} today`) : r.bot ? 'bot' : 'live'));
      line.append(cell);
    }
    row.append(line);
    return row;
  }

  function race(ph: Phase, local: number, mine: number) {
    const frac = Math.max(0, Math.min(1, local / (ph.end - ph.start)));
    const rivals = o.rivals();
    let best = 0;
    let lead = -1;
    const you = Math.round(Math.max(0, Math.min(1000, mine)) / 5);
    for (const r of racers) {
      let v = mine;
      if (!r.you) {
        const rv = rivals.find((x) => x.name === r.name);
        const known = rv?.rounds[ph.round];
        // A recorded run has this round's score already; a live player only has their latest ping.
        v = known !== undefined ? known * frac ** r.curve : (rv?.live ?? 0);
      }
      // Bars move in steps of half a percent, and only when they change.
      const at = Math.round(Math.max(0, Math.min(1000, v)) / 5);
      if (at > best) {
        best = at;
        lead = racers.indexOf(r);
      }
      if (r.bot) {
        // A house bot is shocked the moment you pass it, and pleased while it leads you.
        const mood: ActorMood = you > at ? 'shock' : at > you ? 'happy' : r.mood;
        if (mood !== r.mood) react(r.face, (r.mood = mood), mood === 'shock');
      }
      if (at === r.at) continue;
      r.at = at;
      r.bar.style.transform = `scaleX(${at / 200})`;
    }
    if (best <= 0) lead = -1;
    if (lead !== raceLead) {
      racers[raceLead]?.el.classList.remove('first');
      racers[lead]?.el.classList.add('first');
      raceLead = lead;
    }
  }
  const scoreEl = $('hud-score');
  let bot: ReturnType<typeof createBot> | null = null;
  let finish!: (s: number[]) => void;
  const done = new Promise<number[]>((r) => (finish = r));

  const total = () => scores.reduce((a, b) => a + b, 0);
  // Scaled, not resized: a transform never forces the page to lay out again.
  const setBar = (frac: number) => (bar.style.transform = `scaleX(${Math.max(0, Math.min(1, frac))})`);
  let lastHud = -1000;

  function hud() {
    pips.replaceChildren(
      ...o.lineup.map((_, i) => h('i', i < scores.length ? 'done' : i === scores.length ? 'now' : ''))
    );
    shownScore = total();
    scoreEl.textContent = fmt(shownScore);
    scoreEl.classList.remove('live');
  }

  function setCombo(n: number) {
    combo = n;
    comboEl.textContent = n >= 3 ? `×${n}` : '';
    comboEl.dataset.heat = String(Math.min(3, Math.floor(n / 5)));
    if (n >= 3) {
      comboEl.classList.remove('bump');
      void comboEl.offsetWidth;
      comboEl.classList.add('bump');
    }
  }

  function showCard(kind: string, ...kids: (HTMLElement | string)[]) {
    // Each round's announcer card gets its own loud colour pair.
    card.className = `ui card-${kind} hue${Math.max(0, p < 0 ? 0 : phases[Math.min(p, phases.length - 1)].round) % 5}`;
    card.replaceChildren(...kids);
    delete card.dataset.pad;
    card.hidden = false;
  }

  let dressed = -1;
  /** Sets the HUD and the pads up for a round. */
  function dress(round: number) {
    const meta = GAME_META[o.lineup[round].id];
    dressed = round;
    setBar(1);
    bar.parentElement!.classList.remove('rush');
    setCombo(0);
    $('hud-title').textContent = meta.title;
    o.setPads(meta.labels);
    hud();
  }

  // ---- phase: intro. The announcer dictates the command one word at a time.
  function intro(ph: Phase, round: Round) {
    const meta = GAME_META[round.id];
    stage.replaceChildren();
    stage.className = '';
    fx.clear();
    dress(ph.round);

    const words = meta.shout.split(/\s+/).filter(Boolean);
    const shout = h('div', `shout n${Math.min(6, words.length)}`);
    const spans = words.map((w, i) => {
      const s = h('span', `c${i % 3}`, w);
      shout.append(s);
      return s;
    });
    const how = h('p', 'how', meta.how);
    const legend = h('div', 'legend');
    meta.labels.forEach((l, i) => {
      const chip = h('span', `c-${COLOR[i]}`, l);
      chip.prepend(h('kbd', '', 'ASD'[i]));
      legend.append(chip);
    });
    readyEl = o.gate
      ? h('div', 'ready', 'TAP WHEN READY')
      : o.paced && !ready[ph.round]
        ? h('div', 'ready', 'TAP TO START')
        : null;
    gateText = '';
    readyFrom = Infinity;
    // One layout for every title card: the words at the top, the star and the prompt at the
    // bottom, the middle left free.
    const top = h('div', 'card-top');
    top.append(
      h('div', 'eyebrow', o.lineup.length > 1 ? `ROUND ${ph.round + 1} OF ${o.lineup.length}` : meta.title),
      shout,
      how,
      ...(legendWorthShowing(meta.labels) ? [legend] : [])
    );
    const foot = h('div', 'card-foot');
    const prompt = h('div', 'card-prompt');
    if (readyEl) prompt.append(readyEl);
    const cast = starOf(round.id);
    const star = standee(cast.who, 'idle', 0.42, 'star');
    foot.append(star.el, prompt);
    showCard('intro', top, foot);

    const lead = 450;
    // Slow enough for a spoken word to fit in each beat.
    const cadence = Math.max(300, Math.min(460, (TIMING.intro - lead - 900) / words.length));
    cues.push({ at: 150, sound: () => sfx.whoosh() });
    // The voice says each word as it lands: one short utterance per word, started a touch
    // early because speech takes a moment to begin. A `say` spelling is used word for word
    // when it has the same number of words as the shout.
    const said = (meta.say ?? '').split(/\s+/).filter(Boolean);
    const spoken = said.length === words.length ? said : words;
    spoken.forEach((w, i) =>
      cues.push({
        at: Math.max(0, lead + i * cadence - VOICE_LEAD),
        sound: () => voice.say(w.replace(/[^\p{L}\p{N}'’%-]/gu, ''), { rate: 1.35, pitch: 1.15 }),
      })
    );
    spans.forEach((s, i) =>
      cues.push({
        at: lead + i * cadence,
        show: () => {
          s.classList.add('in');
          // The star pulls its face as the last word lands.
          if (i === spans.length - 1) reactStandee(star, cast.mood === 'idle' ? 'happy' : cast.mood);
        },
        sound: () => {
          sfx.slam(i);
          // All three pads light together on each word: a red, green, blue ripple would read
          // as a sequence to copy.
          fx.lights('gold');
          ([0, 1, 2] as Btn[]).forEach((b) => o.pulsePad?.(b));
        },
      })
    );
    wordsDone = lead + words.length * cadence + 120;
    cues.push({
      at: wordsDone,
      show: () => {
        how.classList.add('in');
        legend.classList.add('in');
        // From here the whole instruction is on screen: a tap means "got it, go".
        readyEl?.classList.add('in');
        readyFrom = wordsDone;
      },
    });
  }

  /**
   * Starts the round's music, or picks it back up, so its kicks land on the round's beat:
   * the first is heard BEAT_SYNC into the round and one every beat after. Started late
   * (a slow frame, a pause, a return from another app) it comes in on the next of those.
   */
  function startMusic(round: Round) {
    const into = Math.max(0, now() - playFrom);
    const beat = beatMs(round.level);
    const next = BEAT_SYNC + Math.max(0, Math.ceil((into - BEAT_SYNC) / beat)) * beat;
    music.start(round.seed, round.level, { lead: (next - into) / 1000, beat: ON_THE_BEAT.has(round.id), quiet: FIXED_NOTES.has(round.id) });
    if (rushing) music.rush(true);
  }

  // ---- phase: play.
  function play(ph: Phase, round: Round) {
    const meta = GAME_META[round.id];
    card.hidden = true;
    stage.replaceChildren();
    stage.className = '';
    if (dressed !== ph.round) {
      // Reached without its instructions: the shared clock ran on while this player was away.
      fx.clear();
      dress(ph.round);
    }
    down.fill(false);
    rushing = false;
    lastPing = 0;
    lastHud = -1000;
    lineUp();
    sfx.go();
    fx.flash('white');
    // A game counts from the moment it goes on stage. Joined late, it is handed what is left
    // of the round from its own zero, never a jump into the middle of its script.
    playFrom = now() - ph.start > LATE_MS ? now() : ph.start;
    startMusic(round);
    // The arena lights throb in time with the round's music.
    arena.style.setProperty('--beat', `${60 / music.bpm(round.level)}s`);
    arena.classList.add('playing');
    const factory = GAMES[round.id];
    bot = o.autoplay ? createBot(meta.think ?? 380, meta.kind !== 'mash') : null;
    try {
      inst = factory({
        root: stage,
        rng: mulberry32(round.seed),
        level: round.level,
        duration: meta.duration,
        down,
        me: o.me,
        sub: o.sub || 'karmarush',
        good(at, text) {
          setCombo(combo + 1);
          if (!FIXED_NOTES.has(round.id)) sfx.good(combo, HIT_GOOD[round.id] ?? HIT_VOICE[round.id]);
          fx.burst(at ?? null, 'gold', 3);
          fx.lights('green');
          if (text) fx.pop(at ?? null, text, 'gold');
          if (combo % 10 === 0 || combo === 5) {
            sfx.milestone();
            fx.banner(`COMBO ×${combo}!`);
            fx.flash('gold');
          }
        },
        bad(at, text) {
          setCombo(0);
          sfx.bad();
          fx.shake();
          fx.buzz(35);
          fx.lights('red');
          if (text) fx.pop(at ?? null, text, 'red');
        },
        fx: {
          burst: fx.burst,
          pop: fx.pop,
          poof: fx.poof,
          flash: fx.flash,
          shake: fx.shake,
          sound: (name) => sfx.named(name, combo),
          note: (b) => sfx.note(b, HIT_VOICE[round.id]),
        },
      });
    } catch (err) {
      // One broken mini-game must never take the whole run down.
      console.error(`mini-game ${round.id} failed to start`, err);
      inst = null;
    }
    // A player who heard "HOLD!" may already be holding: tell the game.
    if (!o.paced && !o.gate) o.held?.().forEach((isDown, b) => isDown && input('press', b as Btn));
  }

  function endPlay(ph: Phase) {
    let score = 0;
    try {
      score = inst ? clamp1000(inst.score()) : 0;
    } catch (err) {
      console.error('score() failed', err);
    }
    scores[ph.round] = score;
    inst = null;
    down.fill(false);
    music.stop();
    arena.classList.remove('playing');
    sfx.roundEnd();
    stage.className = 'frozen';
    setBar(0);
    bar.parentElement!.classList.remove('rush');
    o.onRound?.([...scores]);
  }

  // ---- phase: result. Score counts up, the verdict stamps in, then standings.
  function result(ph: Phase, round: Round) {
    const meta = GAME_META[round.id];
    const score = scores[ph.round] ?? 0;
    if (o.paced && score < RETRY_UNDER && !retried[ph.round]) {
      // Next to nothing scored: the game did not click. Stop the clock and offer one free go.
      const legend = h('div', 'legend in');
      meta.labels.forEach((l, i) => legend.append(h('span', `c-${COLOR[i]}`, l)));
      // The blinking box looks like a button, so it is one: the retry.
      const again = h('div', 'ready in', 'TAP TO RETRY');
      again.dataset.pad = '1';
      const top = h('div', 'card-top');
      top.append(
        h('div', 'eyebrow', meta.title),
        h('div', 'oops', 'NO WORRIES!'),
        h('p', 'why', 'Free do-over.'),
        h('p', 'how in', meta.how),
        ...(legendWorthShowing(meta.labels) ? [legend] : [])
      );
      // The same star as on the title card, cheering the do-over on.
      const foot = h('div', 'card-foot');
      const prompt = h('div', 'card-prompt');
      prompt.append(again);
      foot.append(standee(starOf(round.id).who, 'happy', 0.42, 'star').el, prompt);
      showCard('retry', top, foot);
      o.setPads([`KEEP ${fmt(score)}`, 'RETRY', 'RETRY']);
      hud();
      hold('retry', ph.start + 1);
      deafUntil = performance.now() + RETRY_DEAF_MS;
      return;
    }
    // The pads go back to the game's own words (after a KEEP on the retry card they still say KEEP / RETRY).
    o.setPads(meta.labels);
    const tr = tier(score);
    const num = h('div', 'round-score', '+0');
    const verdict = h('div', `rating t${tr}`, TIERS[tr]);
    const box = h('div', 'standings-box');
    // OP watches the count, then reacts to the verdict as it stamps in.
    const op = standee('op', 'peep', 0.24, 'judge');
    const head = h('div', 'result-head');
    head.append(op.el, num);
    showCard('result', h('div', 'eyebrow', meta.title), head, verdict, box);
    hud();
    for (let i = 1; i <= 14; i++) {
      cues.push({
        at: 100 + (COUNT_MS * i) / 14,
        show: () => (num.textContent = `+${fmt(Math.round((score * i) / 14))}`),
        sound: () => score > 0 && sfx.tick(),
      });
    }
    cues.push({
      at: STAMP_AT,
      show: () => {
        verdict.classList.add('in');
        num.classList.add('landed');
        reactStandee(op, TIER_MOOD[tr]);
      },
      sound: () => {
        sfx.result(tr - 1);
        voice.say(TIERS[tr], { rate: 1.1, pitch: tr >= 3 ? 1.4 : 0.9 });
        if (tr >= 3) {
          fx.confetti(tr === 4 ? 90 : 45);
          fx.flash('gold');
        }
        fx.lights(tr >= 2 ? 'gold' : 'red');
      },
    });
    cues.push({
      at: STAMP_AT + 400,
      show: () => {
        box.replaceChildren(standings(o.me, scores, o.rivals(), ph.round + 1, o.avatar));
        box.classList.add('in');
      },
    });
  }

  function enter(ph: Phase) {
    cues = [];
    const round = o.lineup[ph.round];
    if (ph.type === 'intro') intro(ph, round);
    else if (ph.type === 'play') play(ph, round);
    else result(ph, round);
  }

  /**
   * Moves on to phase `p`. A solo run owns its clock, so a phase reached late is wound back
   * to its start and nothing is ever missed. A shared clock cannot wait: there a phase that
   * is already over is passed without being built.
   */
  function arrive() {
    const ph = phases[p];
    const late = now() - ph.start;
    if (o.paced && late > LATE_MS) heldMs += late;
    built = !!o.paced || now() < ph.end;
    if (built) enter(ph);
  }

  /** Notes where the clock stands, so an interruption can be told from an ordinary frame. */
  function mark() {
    seenRaw = o.clock();
    seenAt = now();
  }

  /** Lets go of every pad the game believes is down: no finger is on the glass after an interruption. */
  function letGo() {
    down.forEach((isDown, b) => {
      if (!isDown) return;
      down[b] = false;
      try {
        if (phases[p]?.type === 'play') inst?.release?.(b as Btn, now() - playFrom);
      } catch (err) {
        console.error('release() failed', err);
      }
    });
  }

  /** Stops the scene's own animations where they are, so a paused round looks paused. */
  function stillScene() {
    try {
      for (const a of stage.getAnimations({ subtree: true })) {
        if (a.playState !== 'running') continue;
        const at = a.currentTime;
        a.pause();
        // Setting the time completes the pause now. Left alone it waits for the next frame,
        // and a page in the background does not get one.
        if (at !== null) a.currentTime = at;
        stilled.push(a);
      }
    } catch {
      /* an older web view: the scene's idle loops carry on behind the sheet */
    }
  }

  function unstillScene() {
    for (const a of stilled) {
      try {
        if (a.playState === 'paused') a.play();
      } catch {
        /* its element has gone */
      }
    }
    stilled = [];
  }

  /** Stops a round where it is: no sound, the scene's own loops still. */
  function hush() {
    music.stop();
    voice.hush();
    if (!stilled.length) stillScene();
  }

  /** A round interrupted mid-play: game, clock and score wait exactly as they were for a tap. */
  function showPaused() {
    pause = 'paused';
    hush();
    letGo();
    showCard('pause', h('div', 'paused', 'PAUSED'), h('div', 'ready in', 'TAP TO RESUME'));
    card.dataset.pad = '1'; // a tap on the sheet counts, not only one on a pad
    o.setPads(['RESUME', 'RESUME', 'RESUME']);
  }

  /**
   * The run was left (the page says so, or no frame came for STALL_MS). The clock stops where
   * the last frame the player saw left it, so time spent away is never time played.
   * `stall` is a gap in the frames that the page never explained: a phone that stalled for a
   * moment while the player was still looking, or a web view that went away without saying.
   * A short one gets a 3-2-1 that starts by itself; only a real leave waits for a tap.
   */
  function interrupt(stall = false) {
    if (!canPause || stopped || pause === 'paused' || pause === 'away') return;
    if (pause === 'resuming') {
      // Left again during the 3-2-1. A stall in it just starts the count again.
      if (!stall) return showPaused();
      resumeFrom = o.clock();
      resumeShown = 0;
      return;
    }
    if (waitSince >= 0) return; // a card is already holding the clock for a tap
    // Web views can deliver the news late, after the time away: then the last frame is the truth.
    const gap = o.clock() - seenRaw;
    freeze(gap > GAP_MS ? seenAt : now());
    if (phases[p]?.type === 'play') {
      if (stall && gap < LEFT_MS && !document.hidden) {
        hush();
        resumeSoon();
      } else showPaused();
    }
    else {
      // Nothing to be ready for outside a round: the countdown or card simply carries on at the return.
      pause = 'away';
      awayFrames = 0;
      voice.hush();
    }
  }

  let quiet = false; // a shared clock's music, stopped while the app is away

  function back() {
    if (stopped) return;
    if (pause === 'away') {
      thaw();
      pause = '';
      mark();
    }
    if (quiet) {
      // The round ran on without this player: pick its music up where the round is now.
      quiet = false;
      const ph = phases[p];
      if (inst && ph?.type === 'play' && now() < ph.end) startMusic(o.lineup[ph.round]);
    }
  }

  /** The tap on PAUSED: three beats to get the thumbs back, then on with the round. */
  function resumeSoon() {
    const ph = phases[p];
    pause = 'resuming';
    resumeFrom = o.clock();
    resumeShown = 0;
    if (ph) o.setPads(GAME_META[o.lineup[ph.round].id].labels);
  }

  /** The 3-2-1 is over: the round goes on from the very moment it stopped. */
  function carryOn() {
    const ph = phases[p];
    pause = '';
    thaw();
    card.hidden = true;
    delete card.dataset.pad;
    unstillScene();
    sfx.go();
    if (ph?.type === 'play') startMusic(o.lineup[ph.round]);
    // The pads are as the thumbs are now: one resting on a pad counts from here, and one
    // lifted during the 3-2-1 (whose release the paused game never heard) lets go.
    const held = o.held?.();
    if (held) down.forEach((isDown, b) => isDown !== !!held[b] && input(held[b] ? 'press' : 'release', b as Btn));
  }

  function frame() {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    step();
    mark();
  }

  function step() {
    if (canPause) {
      // No frame for a while and no word from the page: it was in the background all the same.
      if (o.clock() - seenRaw > STALL_MS) interrupt(true);
      if (pause === 'away') {
        // Frames are running again: the page is back, whether or not it said so. A page that
        // still calls itself hidden is believed for a moment, not for ever: a web view that
        // gets that wrong must not be able to strand the run.
        if (document.hidden && ++awayFrames < AWAY_FRAMES) return;
        back();
      }
      if (pause === 'paused') return;
      if (pause === 'resuming') {
        const left = RESUME_MS - (o.clock() - resumeFrom);
        if (left > 0) {
          const n = Math.ceil(left / (RESUME_MS / 3));
          if (n !== resumeShown) {
            resumeShown = n;
            sfx.count(n);
            showCard('resume', h('div', 'count', String(n)));
          }
          return;
        }
        carryOn();
      }
    }
    if (waitFor === 'start') {
      if (!startShown) showStart();
      return;
    }
    if (now() < 0) {
      const n = Math.min(3, Math.ceil(-now() / (countMs / 3)));
      if (n !== lastCount) {
        if (!lastCount) {
          // The race strip goes up now, not at the first GO, so the arena does not jump then.
          lineUp();
          $('hud-title').textContent = '';
        }
        lastCount = n;
        sfx.count(n);
        showCard('count', h('div', 'eyebrow', 'GET READY'), h('div', 'count', String(n)), versus());
        o.setPads(['', '', '']);
        hud();
      }
      return;
    }
    if (p < 0) {
      p = 0;
      arrive();
    }
    // One pass per phase boundary crossed. The clock is read afresh on every pass, because
    // entering a phase can stop it (a card that waits for a tap), and nothing moves on once
    // a card is waiting.
    let missed = false;
    while (p < phases.length) {
      const cur = phases[p];
      // A phase passed over while the clock was ahead, and the clock has come back to it.
      if (!built && now() < cur.end) arrive();
      if (o.gate && built && cur.type === 'intro') waitAtGate(cur, now());
      // A paced intro does not run out: it waits, GO_MS short of its end, for a tap.
      if (o.paced && !waitFor && cur.type === 'intro' && !ready[cur.round] && now() >= cur.end - GO_MS) {
        hold('ready', cur.end - GO_MS);
      }
      if (waitFor || now() < cur.end) break;
      if (cur.type === 'play') {
        if (built) endPlay(cur);
        else {
          // A round this player was away for, on a clock that could not wait: it scores nothing.
          scores[cur.round] = 0;
          missed = true;
        }
      }
      p++;
      if (p < phases.length) arrive();
    }
    if (missed) o.onRound?.([...scores]);
    if (p >= phases.length) {
      stop();
      finish(scores);
      return;
    }
    if (!built) return;
    const ph = phases[p];
    const t = now();
    const local = t - ph.start;
    if (cues.length) {
      const due = cues.filter((c) => c.at <= local);
      cues = cues.filter((c) => c.at > local);
      for (const c of due) {
        c.show?.();
        if (local - c.at <= STALE_MS) c.sound?.();
      }
    }
    if (ph.type === 'play') {
      const left = ph.end - t;
      setBar(left / (ph.end - ph.start));
      if (!rushing && left < 2000) {
        rushing = true;
        music.rush(true);
        bar.parentElement!.classList.add('rush');
      }
      // The game's own time: the same as the round's, unless the round was joined late.
      const gt = t - playFrom;
      try {
        inst?.tick(gt);
        if (inst && bot && o.autoplay) bot(inst, gt, o.autoplay.press, o.autoplay.release);
        // The score in the corner climbs live, so the round total is never a surprise.
        // Ten times a second is plenty for the corner score and the race track.
        if (inst && gt - lastHud >= 100) {
          lastHud = gt;
          const mine = clamp1000(inst.score());
          race(ph, local, mine);
          if (o.onLive && gt - lastPing >= 1000 && mine > 0) {
            lastPing = gt;
            o.onLive([...scores], mine);
          }
          const live = total() + mine;
          if (live !== shownScore) {
            shownScore = live;
            scoreEl.textContent = fmt(live);
            if (live > 0) scoreEl.classList.add('live');
          }
        }
      } catch (err) {
        console.error('tick() failed', err);
        inst = null;
      }
    }
  }

  /** Straight in: the one card before the run. Any tap (on release) starts the 3-2-1. */
  function showStart() {
    startShown = true;
    lineUp();
    $('hud-title').textContent = '';
    const menuLink = h('button', 'menu-link no-pad', 'MENU');
    menuLink.addEventListener('click', () => o.start?.menu());
    showCard(
      'count',
      menuLink,
      h('div', 'eyebrow', o.start?.eyebrow ?? 'TODAY’S RUSH'),
      h('div', 'getready', 'GET READY'),
      versus(),
      h('div', 'ready in', 'TAP TO START')
    );
    card.classList.add('card-start');
    o.setPads(['GO!', 'GO!', 'GO!']);
    hud();
  }

  /** A tap while the shout is still landing: every word goes up at once and the instructions show. */
  function finishWords(ph: Phase) {
    const local = now() - ph.start;
    for (const c of cues) if (c.at <= wordsDone) c.show?.();
    cues = cues.filter((c) => c.at > wordsDone);
    voice.hush();
    sfx.slam(2);
    deafUntil = performance.now() + READ_DEAF_MS;
    // A solo clock jumps to where the words would have finished; a shared one cannot move,
    // so there the READY prompt simply shows from now.
    if (o.paced) heldMs -= Math.max(0, wordsDone - local);
    else readyFrom = Math.min(readyFrom, local);
  }

  function stop() {
    stopped = true;
    cancelAnimationFrame(raf);
    music.stop();
    arena.classList.remove('playing');
    voice.hush();
    fx.clear();
    pause = '';
    delete card.dataset.pad;
    card.hidden = true;
  }

  /** Live Party: keeps the READY prompt saying how the wait is going, and calls GO. */
  function waitAtGate(ph: Phase, t: number) {
    if (!readyEl || !o.gate) return;
    let text = 'GO!';
    if (t <= ph.end - GO_MS) {
      if (!readyEl.classList.contains('in')) return; // still dictating the command
      const s = o.gate.status(ph.round);
      const secs = Math.max(0, Math.ceil(s.left / 1000));
      const more = Math.max(0, s.of - s.ready);
      text = !ready[ph.round]
        ? `TAP WHEN READY · ${secs}`
        : more > 0
          ? `READY! WAITING FOR ${more} MORE · ${secs}`
          : 'READY!';
    }
    if (text === gateText) return;
    gateText = text;
    readyEl.textContent = text;
    readyEl.classList.toggle('set', !!ready[ph.round] || text === 'GO!');
    if (text === 'GO!') {
      readyEl.classList.add('in');
      sfx.go();
    }
  }

  /** A tap on a card that is waiting (or about to wait) for one. True if it was used. */
  function answer(ph: Phase, b: Btn): boolean {
    if (performance.now() < deafUntil && (ph.type === 'intro' || waitFor === 'retry')) return true;
    if (o.gate) {
      // Live Party: the tap says "I am ready"; the round goes when everyone has.
      const t = now();
      if (ph.type === 'intro' && !ready[ph.round] && t - ph.start < readyFrom && t < ph.end - GO_MS) {
        finishWords(ph);
        return true;
      }
      const shown = t - ph.start >= readyFrom || t >= ph.end - GO_MS;
      if (ph.type !== 'intro' || ready[ph.round] || !shown || t > ph.end - GO_MS) return false;
      ready[ph.round] = true;
      sfx.good(2);
      o.pulsePad?.(b);
      o.gate.ready(ph.round);
      waitAtGate(ph, t);
      return true;
    }
    if (ph.type === 'intro' && !ready[ph.round] && waitFor !== 'ready' && now() - ph.start < readyFrom) {
      finishWords(ph);
      return true;
    }
    if (ph.type === 'intro' && !ready[ph.round] && (waitFor === 'ready' || now() - ph.start >= readyFrom)) {
      // Ready: skip whatever is left of the intro and go.
      ready[ph.round] = true;
      if (readyEl) readyEl.textContent = 'GO!';
      sfx.go();
      if (waitFor) resume();
      else heldMs -= Math.max(0, ph.end - GO_MS - now());
      return true;
    }
    if (waitFor === 'retry' && ph.type === 'result') {
      retried[ph.round] = true;
      sfx.press(b);
      if (b === 0) {
        // Keep the score: carry on to the ordinary result card.
        resume();
        cues = [];
        o.setPads(GAME_META[o.lineup[ph.round].id].labels);
        result(ph, o.lineup[ph.round]);
        return true;
      }
      // Retry: wind the clock back to this round's instructions, with a fresh deal so the
      // first attempt cannot be used as a peek.
      const first = p - 2;
      scores.length = ph.round;
      ready[ph.round] = false;
      o.lineup[ph.round] = { ...o.lineup[ph.round], seed: (o.lineup[ph.round].seed + 7919) >>> 0 };
      resume(phases[first].start);
      p = first;
      built = true;
      enter(phases[p]);
      return true;
    }
    if (o.paced && !waitFor && ph.type === 'result' && now() - ph.start >= STAMP_AT) {
      // The verdict is in: a tap skips the rest of the result card.
      sfx.press(b);
      heldMs -= Math.max(0, ph.end - now());
      return true;
    }
    return false;
  }

  function input(kind: 'press' | 'release', b: Btn) {
    if (pause) {
      // Nothing reaches a paused game. A tap on PAUSED starts the 3-2-1 (a tap is proof enough
      // that the player is back, whatever the page says about being hidden).
      if (kind === 'press' && pause === 'paused') {
        sfx.press(b);
        resumeSoon();
      }
      return;
    }
    if (waitFor === 'start') {
      // The GET READY card: the press is felt, the release starts the run. Sound can only be
      // switched on by a finger lifting, so the 3-2-1 that follows is heard.
      if (kind === 'press') {
        startArmed = true;
        o.pulsePad?.(b);
      } else if (startArmed) {
        startArmed = false;
        resume();
        mark();
        o.start?.go();
      }
      return;
    }
    down[b] = kind === 'press';
    const ph = phases[p];
    if (kind === 'press' && (o.paced || o.gate) && ph && built && answer(ph, b)) {
      mark(); // a tap can move the clock (ready, retry): what the last frame saw no longer holds
      return;
    }
    if (ph?.type !== 'play' || !inst) {
      if (kind === 'press') sfx.press(b);
      return;
    }
    // The tap itself sounds like the game: its voice, at this pad's note, as high as the streak.
    if (kind === 'press') {
      const id = o.lineup[ph.round].id;
      if (FIXED_NOTES.has(id)) sfx.note(b, HIT_VOICE[id]);
      else sfx.tap(b, combo, HIT_VOICE[id]);
    }
    try {
      if (kind === 'press') inst.press(b, now() - playFrom);
      else inst.release?.(b, now() - playFrom);
    } catch (err) {
      console.error(`${kind}() failed`, err);
    }
  }

  // Straight in: the clock waits at the top of the 3-2-1 until the first tap.
  if (o.start) hold('start', -countMs);
  raf = requestAnimationFrame(frame);
  return {
    done,
    stop,
    press: (b) => input('press', b),
    release: (b) => input('release', b),
    stageTaps: () => !(inst && phases[p]?.type === 'play' && GAME_META[o.lineup[phases[p].round].id].stageTaps === false),
    tapAnywhere() {
      if (stopped || pause) return false;
      if (waitFor === 'start') return true;
      const ph = phases[p];
      if (!ph || !built || now() < 0) return false;
      if (ph.type === 'intro') return (!!o.paced || !!o.gate) && !ready[ph.round];
      return ph.type === 'result' && !!o.paced && !waitFor && now() - ph.start >= STAMP_AT;
    },
    refresh() {
      const ph = phases[p];
      const box = card.querySelector('.standings-box.in');
      if (ph?.type === 'result' && box) box.replaceChildren(standings(o.me, scores, o.rivals(), ph.round + 1, o.avatar));
    },
    away() {
      if (stopped) return;
      if (canPause) return interrupt();
      // A shared clock cannot stop. The match runs on; only the music waits for the return.
      quiet = true;
      music.stop();
    },
    back,
  };
}
