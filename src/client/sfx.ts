// Sound design, fully synthesised with Web Audio: no audio files to load.
// Everything routes through one compressor so stacked hits stay punchy, not harsh.
import { settings } from './settings';

let ac: AudioContext | null = null;
let out: GainNode | null = null;
let beat: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

// Mix: what the player does (presses, hits, rewards) must sit on top of the beat.
const FX_GAIN = 1.9;
const MUSIC_GAIN = 0.55;

/** Builds the audio graph. Only ever called from inside a tap, click or key press (see unlock). */
function build() {
  // Built in full before anything is kept, so a failure can never leave a half-wired
  // graph that plays into nothing.
  const ctx = new AudioContext();
  const fx = ctx.createGain();
  fx.gain.value = FX_GAIN;
  const tune = ctx.createGain();
  tune.gain.value = MUSIC_GAIN;
  try {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 6;
    comp.connect(ctx.destination);
    fx.connect(comp);
    tune.connect(comp);
  } catch {
    // No compressor on this device: straight to the speaker is better than silence.
    fx.connect(ctx.destination);
    tune.connect(ctx.destination);
  }
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  ac = ctx;
  out = fx;
  beat = tune;
  noiseBuf = buf;
}

/** The audio context, if a gesture has started one. Sounds asked for before that are skipped. */
function audio(): AudioContext | null {
  if (!settings.get('sound') || !ac) return null;
  // Phones pause audio for calls, other apps and speech. Asking again is free and often enough.
  if (ac.state !== 'running') void ac.resume().catch(() => undefined);
  return ac;
}

/** Applied to every sound started while they are set: lets one voice be played louder, softer or a moment later. */
let level = 1;
let delay = 0;

type Tone = { f: number; dur: number; type?: OscillatorType; vol?: number; to?: number; at?: number; attack?: number; music?: boolean };

function tone({ f, dur, type = 'square', vol = 0.08, to, at = 0, attack = 0.004, music = false }: Tone) {
  const a = audio();
  const bus = music ? beat : out;
  if (!a || !bus || a.state !== 'running') return; // a suspended context would only hoard nodes
  const t0 = a.currentTime + at + delay;
  vol *= level;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
  // Silent from the moment it exists: a gain node starts at full volume, and the first
  // sample of a sound can slip out before the scheduled fade-in takes hold, as a click.
  g.gain.value = 0.0001;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  // Decay to -34 dB rather than to silence, so short sounds keep some body.
  g.gain.exponentialRampToValueAtTime(vol * 0.02, t0 + dur);
  o.connect(g).connect(bus);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

type Noise = { dur: number; vol?: number; type?: BiquadFilterType; f?: number; to?: number; at?: number; attack?: number; q?: number; music?: boolean };

function noise({ dur, vol = 0.08, type = 'highpass', f = 2000, to, at = 0, attack = 0.002, q = 0.8, music = false }: Noise) {
  const a = audio();
  const bus = music ? beat : out;
  if (!a || !bus || !noiseBuf || a.state !== 'running') return;
  const t0 = a.currentTime + at + delay;
  vol *= level;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const filt = a.createBiquadFilter();
  filt.type = type;
  filt.Q.value = q;
  filt.frequency.setValueAtTime(f, t0);
  if (to) filt.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = a.createGain();
  // Silent from the moment it exists: a gain node starts at full volume, and the first
  // sample of a sound can slip out before the scheduled fade-in takes hold, as a click.
  g.gain.value = 0.0001;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(vol * 0.02, t0 + dur);
  src.connect(filt).connect(g).connect(bus);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + dur + 0.02);
}

// The low sine is the weight; a phone's speaker cannot play it, so a brighter knock rides
// on top and carries the beat there.
const kick = (at = 0, vol = 0.2, music = false) => {
  tone({ f: 160, to: 42, dur: 0.16, type: 'sine', vol, at, music });
  tone({ f: 420, to: 110, dur: 0.07, type: 'triangle', vol: vol * 0.45, at, music });
};
/** A woodblock: the click of a metronome, for rounds played to the beat. */
const block = (at = 0, vol = 0.1) => {
  tone({ f: 1320, to: 990, dur: 0.05, type: 'triangle', vol, at, music: true, attack: 0.001 });
  tone({ f: 2640, dur: 0.02, type: 'sine', vol: vol * 0.4, at, music: true, attack: 0.001 });
};
const snare = (at = 0, vol = 0.12) => {
  noise({ dur: 0.12, vol, f: 1800, at, music: true });
  tone({ f: 190, to: 120, dur: 0.08, type: 'triangle', vol: vol * 0.8, at, music: true });
};
const hat = (at = 0, vol = 0.035) => noise({ dur: 0.035, vol, f: 7000, at, music: true });

const semis = (n: number) => 2 ** (n / 12);
// Major pentatonic ladder: each step of a combo climbs one rung.
/** Semitones a streak can climb before the pitch holds. */
const CLIMB = 30;
/** Semitones each pad sits above the streak's note: red the root, green the third, blue the fifth. */
const PAD_STEP = [0, 4, 7];

function arp(notes: number[], step: number, o: Partial<Tone> = {}) {
  notes.forEach((n, i) => {
    tone({ f: 523.25 * semis(n), dur: 0.16, type: 'square', vol: 0.07, at: i * step, ...o });
    tone({ f: 261.63 * semis(n), dur: 0.16, type: 'triangle', vol: 0.07, at: i * step });
  });
}

function cheer(at = 0, dur = 1.1) {
  noise({ dur, vol: 0.07, type: 'bandpass', f: 1400, to: 2600, at, attack: 0.25, q: 0.6 });
  noise({ dur: dur * 0.8, vol: 0.03, f: 5200, at: at + 0.1, attack: 0.3 });
}

// ------------------------------------------------------------------ music
// A tiny step sequencer. Tempo climbs each round; the bass riff is seeded per game.

const RIFFS = [
  [0, 0, 12, 0, 7, 0, 10, 12],
  [0, 7, 0, 12, 0, 10, 7, 3],
  [0, 0, 3, 0, 5, 0, 7, 10],
  [0, 12, 7, 12, 5, 12, 3, 10],
  [0, 3, 7, 10, 12, 10, 7, 3],
];
let musicTimer = 0;
let musicNext = 0;
let musicStep = 0;
let musicRush = false;
let musicBeat = false; // a round played to the beat: the beat is spelled out
let musicQuiet = false; // a round whose own notes are the tune: soft drums only

function musicTick(stepLen: number, riff: number[], root: number) {
  const a = ac;
  if (!a) return;
  // After a stall (a long frame, a throttled timer, the app in the background) the steps that
  // were missed are passed over, whole steps at a time so the beat stays where it was. They
  // are never all played at once.
  if (musicNext < a.currentTime - 0.05) {
    const missed = Math.ceil((a.currentTime - musicNext) / stepLen);
    musicNext += missed * stepLen;
    musicStep += missed;
  }
  while (musicNext < a.currentTime + 0.12) {
    const at = Math.max(0, musicNext - a.currentTime);
    const s = musicStep % 16;
    if (s % 4 === 0) kick(at, musicBeat ? 0.5 : musicQuiet ? 0.16 : 0.36, true);
    // To the beat: a woodblock on every beat, high on the first of the bar, and no
    // backbeat snare, because the snare is what the player's own taps sound like.
    if (musicBeat && s % 4 === 0) block(at, s === 0 ? 0.13 : 0.09);
    if (!musicBeat && !musicQuiet && (s === 4 || s === 12)) snare(at, 0.1);
    if (s % 2 === 1 || musicRush) hat(at, s % 4 === 2 ? 0.04 : 0.022);
    if (s % 2 === 0 && !musicQuiet) {
      const n = riff[(musicStep / 2) % riff.length | 0];
      const thin = musicBeat ? 0.55 : 1; // the riff steps back so the beat is what you hear
      tone({ f: root * semis(n), dur: stepLen * 1.7, type: 'sawtooth', vol: 0.07 * thin, at, music: true });
      tone({ f: root * 2 * semis(n), dur: stepLen * 0.9, type: 'square', vol: 0.028 * thin, at, music: true });
    }
    if (musicRush && s % 4 === 2) tone({ f: 1760, dur: 0.04, type: 'square', vol: 0.05, at, music: true });
    musicNext += stepLen;
    musicStep++;
  }
}

export const music = {
  /** Tempo climbs with the round. Games that land on the beat use the same number. */
  bpm: (round: number) => 128 + round * 7,
  /**
   * `lead` is how many seconds from now the first kick should be heard; the time the
   * device takes to get sound out of the speaker is taken off it, so what is heard lines
   * up with what is seen. `beat` spells the beat out for rounds played to it; `quiet`
   * leaves only soft drums, for rounds whose own notes are the tune.
   */
  start(seed: number, round: number, o: { lead?: number; beat?: boolean; quiet?: boolean } = {}) {
    music.stop();
    const a = audio();
    if (!a) return;
    const bpm = music.bpm(round);
    const stepLen = 60 / bpm / 4;
    const riff = RIFFS[seed % RIFFS.length];
    const root = 55 * semis([0, 3, 5, 7, 10][(seed >>> 3) % 5]);
    const late = (a as AudioContext & { outputLatency?: number }).outputLatency || a.baseLatency || 0;
    musicNext = a.currentTime + Math.max(0.01, (o.lead ?? 0.03) - late);
    musicStep = 0;
    musicRush = false;
    musicBeat = !!o.beat;
    musicQuiet = !!o.quiet;
    musicTimer = window.setInterval(() => musicTick(stepLen, riff, root), 25);
    musicTick(stepLen, riff, root);
  },
  /** Last seconds of a round: busier hats and a ticking lead. */
  rush(on: boolean) {
    musicRush = on;
  },
  stop() {
    clearInterval(musicTimer);
    musicTimer = 0;
  },
};

// -------------------------------------------------------------------- sfx

// One-off sounds a game asks for by name. `k` is a pitch multiplier: they climb with the
// streak too, at half the rate of the hit sound, so a hot run sounds hot everywhere.
const NAMED: Record<string, (k: number) => void> = {
  pop: (k) => tone({ f: 420 * k, to: 980 * k, dur: 0.07, type: 'sine', vol: 0.14 }),
  coin: (k) => {
    tone({ f: 988 * k, dur: 0.07, vol: 0.07 });
    tone({ f: 1319 * k, dur: 0.22, vol: 0.07, at: 0.07 });
  },
  zap: (k) => tone({ f: 1400 * k, to: 180 * k, dur: 0.14, type: 'sawtooth', vol: 0.07 }),
  whoosh: (k) => noise({ dur: 0.26, vol: 0.09, type: 'bandpass', f: 400 * k, to: 4200 * k, attack: 0.08 }),
  thud: (k) => {
    tone({ f: 110 * k, to: 38 * k, dur: 0.22, type: 'sine', vol: 0.22 });
    noise({ dur: 0.08, vol: 0.06, type: 'lowpass', f: 500 * k });
  },
  tick: (k) => tone({ f: 1250 * k, dur: 0.025, vol: 0.04 }),
  power: (k) => tone({ f: 180 * k, to: 1500 * k, dur: 0.38, type: 'sawtooth', vol: 0.06 }),
  laser: (k) => tone({ f: 1900 * k, to: 320 * k, dur: 0.18, type: 'square', vol: 0.05 }),
  ding: (k) => {
    tone({ f: 1568 * k, dur: 0.5, type: 'sine', vol: 0.12 });
    tone({ f: 3136 * k, dur: 0.3, type: 'sine', vol: 0.04 });
  },
  boing: (k) => tone({ f: 180 * k, to: 520 * k, dur: 0.2, type: 'triangle', vol: 0.14 }),
};

/**
 * The sound of a hit, chosen per game so it matches what the player is doing (see
 * hits.ts). Every voice takes `k`, the streak's pitch multiplier (1 at the start of a
 * streak, a semitone higher per hit), so whatever the action, a streak climbs.
 * Low, thumpy voices climb by a gentler power of `k` so they stay thumps.
 */
export type HitVoice =
  | 'blip' | 'vote' | 'coin' | 'water' | 'key' | 'stamp' | 'pop' | 'bell'
  | 'zap' | 'pluck' | 'swipe' | 'step' | 'sizzle' | 'snap' | 'horn' | 'drum' | 'simon' | 'piano';

const HIT: Record<HitVoice, (k: number) => void> = {
  // A game-console blip: the default, and anything robotic.
  blip(k) {
    const f = 349.23 * k;
    tone({ f, to: f * 1.04, dur: 0.13, type: 'square', vol: 0.1 });
    tone({ f: f * 2, dur: 0.09, type: 'triangle', vol: 0.085, at: 0.025 });
    noise({ dur: 0.04, vol: 0.02, f: 7500 });
  },
  // An upvote: a chirp that slides up an octave.
  vote(k) {
    const f = 294 * k;
    tone({ f, to: f * 2, dur: 0.11, type: 'triangle', vol: 0.17 });
    tone({ f: f * 2, to: f * 4, dur: 0.09, type: 'square', vol: 0.035, at: 0.02 });
  },
  // Money: two bright notes, a fifth apart.
  coin(k) {
    const f = 523.25 * k;
    tone({ f, dur: 0.06, type: 'square', vol: 0.075 });
    tone({ f: f * 1.5, dur: 0.2, type: 'square', vol: 0.075, at: 0.055 });
    tone({ f: f * 3, dur: 0.12, type: 'sine', vol: 0.03, at: 0.055 });
  },
  // Water and paint: a splash that falls, over a bloop.
  water(k) {
    const j = k ** 0.7;
    noise({ dur: 0.15, vol: 0.13, type: 'bandpass', f: 1500 * j, to: 500 * j, q: 1.4, attack: 0.004 });
    tone({ f: 520 * j, to: 240 * j, dur: 0.1, type: 'sine', vol: 0.13 });
  },
  // Typing: a key clack.
  key(k) {
    const j = k ** 0.8;
    noise({ dur: 0.022, vol: 0.16, f: 2600 * j, attack: 0.001 });
    tone({ f: 260 * j, dur: 0.035, type: 'square', vol: 0.12, attack: 0.002 });
    tone({ f: 520 * j, dur: 0.05, type: 'triangle', vol: 0.14, at: 0.012, attack: 0.002 });
  },
  // Stamps, gavels, hammers, slabs: a thud with a crack on top.
  stamp(k) {
    const j = k ** 0.6;
    tone({ f: 150 * j, to: 55 * j, dur: 0.17, type: 'sine', vol: 0.14, attack: 0.003 });
    tone({ f: 420 * j, dur: 0.04, type: 'triangle', vol: 0.1, attack: 0.001 });
    noise({ dur: 0.05, vol: 0.09, type: 'lowpass', f: 1100 * j, attack: 0.001 });
  },
  // Closing, bursting, bubble-wrap: a pop.
  pop(k) {
    tone({ f: 380 * k, to: 900 * k, dur: 0.065, type: 'sine', vol: 0.16, attack: 0.004 });
    noise({ dur: 0.02, vol: 0.06, f: 4000, attack: 0.002 });
  },
  // A toy-keyboard note, full and held: a tune to remember and play back.
  simon(k) {
    const f = 329.63 * k;
    tone({ f, dur: 0.3, type: 'triangle', vol: 0.2, attack: 0.003 });
    tone({ f, dur: 0.24, type: 'square', vol: 0.07, attack: 0.003 });
    tone({ f: f * 2, dur: 0.16, type: 'sine', vol: 0.05, attack: 0.003 });
  },
  // A toy piano key: a soft hammer, then a bright note that rings on.
  piano(k) {
    const f = 261.63 * k;
    noise({ dur: 0.015, vol: 0.05, f: 2600, attack: 0.001 });
    tone({ f, dur: 0.42, type: 'triangle', vol: 0.24, attack: 0.002 });
    tone({ f: f * 2, dur: 0.2, type: 'sine', vol: 0.09, attack: 0.002 });
    tone({ f: f * 3, dur: 0.09, type: 'sine', vol: 0.04, attack: 0.002 });
  },
  // A snare drum: playing along to the beat. The crack stays put; only the shell tunes up.
  drum(k) {
    const j = k ** 0.35;
    noise({ dur: 0.13, vol: 0.14, f: 1700, attack: 0.001 });
    noise({ dur: 0.05, vol: 0.05, f: 6000, attack: 0.001 });
    tone({ f: 210 * j, to: 140 * j, dur: 0.09, type: 'triangle', vol: 0.13, attack: 0.001 });
  },
  // Dings, chimes, doorbells, "done!".
  bell(k) {
    const f = 587.33 * k;
    tone({ f, dur: 0.38, type: 'sine', vol: 0.085, attack: 0.002 });
    tone({ f: f * 2, dur: 0.2, type: 'triangle', vol: 0.04, attack: 0.002 });
    tone({ f: f * 2.76, dur: 0.14, type: 'sine', vol: 0.03, attack: 0.002 });
  },
  // Electricity and lasers: a zap that falls.
  zap(k) {
    const j = k ** 0.8;
    tone({ f: 1100 * j, to: 240 * j, dur: 0.1, type: 'sawtooth', vol: 0.15 });
    tone({ f: 330 * j, dur: 0.06, type: 'square', vol: 0.08 });
  },
  // A plucked string: replies, chains, zen gardens.
  pluck(k) {
    const f = 392 * k;
    tone({ f, dur: 0.24, type: 'triangle', vol: 0.13, attack: 0.002 });
    tone({ f: f * 2, dur: 0.05, type: 'square', vol: 0.04, attack: 0.001 });
  },
  // Scrolling, swiping, sending: a quick rush of air upwards.
  swipe(k) {
    const j = k ** 0.7;
    noise({ dur: 0.12, vol: 0.24, type: 'bandpass', f: 700 * j, to: 3600 * j, q: 1.6, attack: 0.02 });
    tone({ f: 300 * j, to: 620 * j, dur: 0.09, type: 'sine', vol: 0.11 });
  },
  // Footsteps and dance steps.
  step(k) {
    const j = k ** 0.7;
    tone({ f: 210 * j, to: 110 * j, dur: 0.07, type: 'triangle', vol: 0.2, attack: 0.002 });
    noise({ dur: 0.03, vol: 0.07, type: 'lowpass', f: 1400 * j, attack: 0.001 });
  },
  // Frying.
  sizzle(k) {
    const j = k ** 0.7;
    noise({ dur: 0.13, vol: 0.13, f: 3200 * j, attack: 0.01 });
    tone({ f: 220 * j, to: 300 * j, dur: 0.09, type: 'sawtooth', vol: 0.08 });
  },
  // A camera shutter or a finger snap: spotting, catching, tagging.
  snap(k) {
    const j = k ** 0.8;
    noise({ dur: 0.018, vol: 0.2, f: 4200, attack: 0.002 });
    noise({ dur: 0.024, vol: 0.18, f: 3000, at: 0.05, attack: 0.002 });
    tone({ f: 880 * j, dur: 0.05, type: 'sine', vol: 0.13, at: 0.05, attack: 0.003 });
  },
  // A megaphone honk.
  horn(k) {
    const j = k ** 0.8;
    tone({ f: 233 * j, dur: 0.12, type: 'sawtooth', vol: 0.13, attack: 0.008 });
    tone({ f: 349.6 * j, dur: 0.12, type: 'square', vol: 0.06, attack: 0.008 });
  },
};

// iPhones mute Web Audio while the ring switch is on silent, though speech still plays.
// Asking the audio session for the "playback" category (iOS 16.4 and later) lifts that.
// It is asked once. The older trick, a looping silent <audio> clip, is deliberately not
// used: both times it shipped, the page froze on the first tap on the owner's iPhone.
let sessionAsked = false;
/** The last thing that went wrong setting sound up, for the menu's status line. */
let lastError = '';
function unmuteIos() {
  if (sessionAsked) return;
  sessionAsked = true;
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
  } catch (err) {
    lastError = `session: ${String(err)}`;
  }
}

let primed = false;
// Watchdog state: a phone can leave the context "running" with its clock frozen (after
// speech, a call, another app), or refuse to resume it. Either way the fix is a new context,
// and only a gesture may make one.
let lastClock = -1;
let stalls = 0;
let refusals = 0;
let lastRefusal = 0;
let rebuilds = 0;

export const sfx = {
  /**
   * Call from a real user gesture (finger up, click, key down), never from a timer or a
   * finger landing: phones only let sound start from one. Starts audio the first time,
   * and replaces an audio context that has died.
   */
  unlock: () => {
    if (!settings.get('sound')) return;
    unmuteIos();
    try {
      // One tap fires several gesture events, so a refusal is counted once per tap.
      const now = performance.now();
      if (ac && ac.state === 'running') refusals = 0;
      else if (ac && now - lastRefusal > 400) {
        refusals++;
        lastRefusal = now;
      }
      if (ac && (stalls >= 2 || refusals >= 3)) {
        // Dead or stuck: throw it away and start a fresh one, here inside the gesture.
        const old = ac;
        ac = out = beat = noiseBuf = null;
        primed = false;
        stalls = refusals = 0;
        lastClock = -1;
        musicNext = 0;
        rebuilds++;
        void old.close().catch(() => undefined);
      }
      if (!ac) build();
    } catch (err) {
      lastError = `audio: ${String(err)}`;
      return;
    }
    const a = audio();
    if (!a || primed) return;
    // Phones only start the audio clock once a sound is played from inside a gesture, so a
    // one-sample silent buffer is played on each gesture until the clock is running.
    try {
      const src = a.createBufferSource();
      src.buffer = a.createBuffer(1, 1, a.sampleRate);
      src.connect(a.destination);
      src.start(0);
    } catch {
      /* the next gesture tries again */
    }
    if (a.state === 'running') primed = true;
  },
  /** Resolves once the audio clock is running (at once if it already is); null with no audio. */
  ready: (): Promise<void> | null => (ac ? (ac.state === 'running' ? Promise.resolve() : ac.resume()) : null),
  /** Call a couple of times a second: notices an audio clock that has stopped advancing. */
  watch() {
    if (!ac) return;
    if (ac.state === 'running' && ac.currentTime === lastClock) {
      if (++stalls === 2) void ac.resume().catch(() => undefined);
    } else stalls = 0;
    lastClock = ac.currentTime;
  },
  /** For the menu's status line: off, none (no audio support), or the audio clock's state. */
  state: (): string => (!settings.get('sound') ? 'off' : (ac?.state ?? 'not started')),
  /** Everything needed to tell why a phone is silent, in one line. */
  debug(): string {
    if (!settings.get('sound')) return 'sound off';
    const bits = [ac ? `${ac.state} ${ac.currentTime.toFixed(1)}s` : 'not started'];
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (sessionAsked) bits.push(`session ${session ? session.type : 'none'}`);
    if (stalls >= 2) bits.push('stalled');
    if (rebuilds) bits.push(`restarted ${rebuilds}x`);
    if (lastError) bits.push(lastError.slice(0, 60));
    return bits.join(' · ');
  },
  /** A pad pressed on a menu or between rounds: a plain blip, low, middle, high for red, green, blue. */
  press(b: number) {
    // Bright and percussive so it cuts through the beat on a phone speaker: a square blip
    // that drops into its note, with a click on the front.
    const f = [659.25, 830.61, 987.77][b];
    tone({ f: f * 1.5, to: f, dur: 0.11, type: 'square', vol: 0.2, attack: 0.001 });
    tone({ f: f / 2, dur: 0.08, type: 'triangle', vol: 0.16, attack: 0.001 });
    noise({ dur: 0.035, vol: 0.1, f: 2400, attack: 0.001 });
  },
  /**
   * A hit. `combo` is the streak length including this one: the note climbs a semitone
   * with every hit in a row, for two and a half octaves, so a streak winds up like a
   * siren and a miss drops it back to the bottom.
   */
  /**
   * A pad pressed during a game: the game's own voice, so tapping sounds like the thing
   * being done. Red, green and blue play the root, third and fifth of a chord, and the
   * whole chord climbs a semitone with every hit of the streak (`combo` so far).
   */
  /**
   * A pad's own fixed note, for games where the pads play a tune to copy: red low, green
   * a fourth above it, blue the octave. Far enough apart to tell by ear alone.
   */
  note(b: number, voice: HitVoice = 'simon') {
    level = 1.5;
    // The piano's keys are do, mi and so: any order of them sounds like a tune.
    HIT[voice](semis((voice === 'piano' ? [0, 4, 7] : [0, 5, 12])[b] ?? 0));
    level = 1;
  },
  tap(b: number, combo: number, voice: HitVoice = 'blip') {
    level = 1.6;
    HIT[voice](semis(Math.min(Math.max(0, combo), CLIMB) + PAD_STEP[b]));
    level = 1;
  },
  /**
   * A hit: the same voice again an octave up, softer and a beat behind the tap, so a
   * press that scores goes "ta-ding" and one that does not is just the tap.
   */
  good(combo: number, voice: HitVoice = 'blip') {
    const step = Math.min(combo - 1, CLIMB);
    level = 0.6;
    delay = 0.035;
    HIT[voice](semis(step + 12));
    level = 1;
    delay = 0;
    // At the top of the climb a shimmer keeps each hit feeling like more.
    if (combo - 1 > CLIMB) tone({ f: 1046.5 * semis(step), dur: 0.07, type: 'triangle', vol: 0.04, at: 0.05 });
  },
  /** A miss: a two-step falling buzz that cannot be mistaken for anything good. */
  bad() {
    tone({ f: 196, to: 120, dur: 0.12, type: 'sawtooth', vol: 0.15 });
    tone({ f: 110, to: 55, dur: 0.26, type: 'sawtooth', vol: 0.15, at: 0.1 });
    tone({ f: 116, to: 58, dur: 0.26, type: 'square', vol: 0.07, at: 0.1 });
    noise({ dur: 0.16, vol: 0.07, type: 'lowpass', f: 500 });
  },
  milestone() {
    arp([12, 16, 19, 24], 0.045, { vol: 0.06, dur: 0.1 });
    noise({ dur: 0.3, vol: 0.04, f: 6000, attack: 0.02 });
  },
  /** One announcer word landing. `i` is the word index, so the stabs climb. */
  slam(i: number) {
    kick(0, 0.2);
    noise({ dur: 0.07, vol: 0.06, f: 1500 });
    tone({ f: 261.63 * semis([0, 4, 7, 12, 14, 16][i % 6]), dur: 0.16, type: 'sawtooth', vol: 0.11 });
  },
  whoosh: () => NAMED.whoosh(1),
  count(n: number) {
    tone({ f: n > 0 ? 660 : 1320, dur: 0.14, vol: 0.11 });
    kick(0, 0.14);
  },
  go() {
    [392, 494, 587, 784].forEach((f) => tone({ f, to: f * 1.03, dur: 0.42, type: 'sawtooth', vol: 0.055 }));
    noise({ dur: 0.35, vol: 0.05, f: 3000, attack: 0.01 });
    kick(0, 0.2);
  },
  tick: () => NAMED.tick(1),
  roundEnd() {
    noise({ dur: 0.7, vol: 0.06, f: 5000, attack: 0.005 });
    kick(0, 0.18);
  },
  /** 0 = flop ... 3 = perfect. */
  result(tier: number) {
    if (tier >= 3) {
      arp([0, 4, 7, 12, 16, 19, 24], 0.07);
      cheer(0.2);
    } else if (tier === 2) arp([0, 4, 7, 12], 0.09);
    else if (tier === 1) arp([0, 7], 0.12);
    else {
      [196, 185, 174.6, 130.8].forEach((f, i) =>
        tone({ f, to: f * 0.94, dur: 0.3, type: 'sawtooth', vol: 0.07, at: i * 0.22 })
      );
    }
  },
  fanfare() {
    arp([0, 0, 0, 4, 7, 12, 7, 12, 16, 19, 24], 0.1, { dur: 0.2 });
    cheer(0.5, 1.8);
  },
  /** A named one-off. Pass the current streak and it is pitched up to match, to an octave at most. */
  named(name: string, combo = 0) {
    NAMED[name]?.(semis(Math.min(Math.max(0, combo), 24) / 2));
  },
};
