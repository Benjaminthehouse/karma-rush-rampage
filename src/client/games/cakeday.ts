import './cakeday.css';
import { actor, BEAT_SYNC, beatMs, COLOR, clamp1000, defineSprite, h, pulse, randBtn, sprite, type ActorMood, type Btn, type GameFactory } from './common';

// A falling flame in the lane's colour (the sheet's flames are fixed orange).
defineSprite('cakeday-drop', `
....k.....
...kAk....
...kAAk...
..kAALAk..
.kAALLAk..
.kALLLAAk.
kAALWLLAk.
kALLWWLAAk
kALWWWLLAk
kALLWWLLAk
.kALLLLAk.
..kkkkkk..`);
// OP Cat's party hat: a striped cone with a pompom.
defineSprite('cakeday-hat', `
....kk....
...kwwk...
...kkkk...
...kAAk...
..kyyyyk..
..kAAAAk..
.kyyyyyyk.
.kAAAAAAk.
kyyyyyyyyk
kkkkkkkkkk`);
// Bunting flag for the banner string.
defineSprite('cakeday-flag', [
  'kkkkkkkkkkkkk', 'kAAAAAAAAAAAk', 'kALLLAAAAAAak', '.kALAAAAAAak.', '.kAAAAAAAAak.', '..kAAAAAAak..', '..kAAAAAAak..',
  '...kAAAAak...', '...kAAAAak...', '....kAAak....', '....kAAak....', '.....kak.....', '......k......',
]);
// A big candle, striped in its lane's colour, wick on top. Placeholder until it is drawn.
defineSprite('cakeday-candle', [
  '...kk...', '...kk...', '.kkkkkk.',
  ...Array.from({ length: 14 }, (_, y) => `k${'wwwAAAwwwAAA'.slice(y % 6, (y % 6) + 6)}k`),
  'kkkkkkkk',
]);
// A little lit candle, planted along the icing as the hits add up.
defineSprite('cakeday-mini', ['..k..', '.kok.', 'koyok', 'kyyyk', 'kkkkk', 'kAAwk', 'kAwAk', 'kwAAk', 'kAAwk', 'kkkkk']);

// The cake: one wide sponge under dripping icing, on a plate. Placeholder until it is drawn;
// built row by row because it is 96 pixels across.
const SPONGE = 88;
const slab = (fill: string, n = 1) => Array<string>(n).fill(`...k${fill.repeat(SPONGE).slice(0, SPONGE)}k...`);
defineSprite('cakeday-cake', [
  `....${'k'.repeat(SPONGE)}....`,
  ...slab('w'),
  ...slab('wwwwrrwwwwwwwwwwwbbwwwwwwwwwwwyywwwwwwwwwwwggwwwwwwwwwwwppwwwwwww'), // sprinkles
  ...slab('w'),
  ...slab('wwwwwwwwwwwggwwwwwwwwwwwppwwwwwwwwwwwrrwwwwwwwwwwwbbwwwwwwwwwwwyy'),
  ...['wwwwwwAAwwwwww', 'wwwwwwAAAwwww', 'wwwwww', 'Awwww'].flatMap((d) => slab(`A${d}`.padEnd(16, 'A'))), // drips, long and short
  ...slab('A', 6), ...slab('Y', 2), ...slab('A', 6), ...slab('a', 2), // sponge, a cream stripe, sponge, its shaded foot
  `.${'k'.repeat(94)}.`, `k${'w'.repeat(94)}k`, `k${'d'.repeat(94)}k`, `.${'k'.repeat(94)}.`, // the plate
]);

/** A pixel ring `d` across with a band `thick` wide: black outside and in, `fill` between. */
const ring = (d: number, thick: number, fill: string) =>
  Array.from({ length: d }, (_, y) =>
    Array.from({ length: d }, (_, x) => {
      const q = Math.hypot(x + 0.5 - d / 2, y + 0.5 - d / 2);
      return q > d / 2 || q < d / 2 - thick ? '.' : q > d / 2 - 1 || q < d / 2 - thick + 1 ? 'k' : fill;
    }).join('')
  );
// Where a flame should land: a ring round the wick, plus a paler one and a wider one that flash on the beat.
defineSprite('cakeday-ring', ring(24, 4, 'A'));
defineSprite('cakeday-ring-hot', ring(24, 4, 'L'));
defineSprite('cakeday-ring-wave', ring(30, 3, 'L'));

const FALL = 1100; // ms a flame takes to reach the cake
// How far off the beat a tap may be. Wider after the beat than before it: a thumb lands
// a little after the ear hears the kick, and the phone reports it a little later still.
const EARLY = 150;
const LATE = 200;
const BLOW = 300; // the last ms of the round, when the cat blows the candles out
const FLAGS = ['pink', 'gold', 'purple', 'teal', 'orange', 'pink', 'gold', 'purple', 'teal'] as const;
const SIGNS = ['HAPPY CAKE DAY', 'UPVOTE PLS'];
// Where the little candles stand, in em from the middle of the cake, clear of the big three.
const MINIS = [-7.55, -4.8, -3.7, -2.6, -1.5, 1.5, 2.6, 3.7, 4.8, 7.55];

export const create: GameFactory = ({ root, rng, level, duration, good, bad, fx }) => {
  // Same tempo as the round's music, so the flames land on the beat.
  const beat = beatMs(level);
  const end = duration - BLOW;
  const notes: { at: number; lane: Btn; el: HTMLElement; state: 'fall' | 'hit' | 'miss'; y: string }[] = [];

  // The party stage: bunting across the top, a giant cake with three candles, and in front
  // of it OP Cat in a party hat between two guests, one under each candle. Flames drop down
  // each candle's lane on the beat, into the ring round its wick.
  const wrap = h('div', 'g-cakeday scene-stage');
  const bunting = h('div', 'bunting');
  for (const tone of FLAGS) bunting.append(sprite('cakeday-flag', { tone, px: 0.14 }, 'flag'));
  const banner = h('div', 'banner', SIGNS[0]);
  bunting.append(banner);
  const field = h('div', 'field');
  const cake = h('div', 'cake');
  cake.append(sprite('cakeday-cake', { tone: 'pink', px: 0.18 }));
  const minis = MINIS.map((x, i) => {
    const el = sprite('cakeday-mini', { tone: (['gold', 'pink', 'purple', 'teal'] as const)[i % 4], px: 0.16 }, 'mini');
    el.style.left = `calc(50% + ${x}em)`;
    cake.append(el);
    return el;
  });
  field.append(cake);
  const lanes = [0, 1, 2].map((i) => {
    const lane = h('div', `lane c-${COLOR[i]}`);
    const target = h('div', 'ring');
    for (const [name, cls] of [['ring', ''], ['ring-hot', 'hot'], ['ring-wave', 'wave']]) target.append(sprite(`cakeday-${name}`, { tone: COLOR[i], px: 0.16 }, cls));
    const candle = sprite('cakeday-candle', { tone: COLOR[i], px: 0.16 }, 'candle');
    const flame = sprite('flame1', { px: 0.22 }, 'flame');
    const chute = h('div', 'chute');
    // Words float up from here, on the front of the cake, so they never cover the wick.
    const mark = h('i', 'mark');
    lane.append(target, candle, flame, chute, mark);
    field.append(lane);
    return { chute, candle, flame, mark };
  });
  const party = h('div', 'party');
  const left = actor('npc', { px: 0.32 });
  const right = actor('npc', { px: 0.32 });
  const cat = actor('op', { px: 0.38 });
  const star = h('div', 'star');
  star.append(cat.el, sprite('cakeday-hat', { tone: 'pink', px: 0.24 }, 'hat'));
  party.append(left.el, star, right.el);
  field.append(party);
  wrap.append(field, bunting);
  root.append(wrap);
  // Every flame on the cake from left to right, for the cat to blow out at the end.
  const wicks = [minis[0], lanes[0].flame, ...minis.slice(1, 5), lanes[1].flame, ...minis.slice(5, 9), lanes[2].flame, minis[9]];

  let prev = -1;
  // The music kicks on every multiple of `beat`, starting SYNC ms into the round. Flames land
  // on those kicks; the first leaves room for a full fall, the last is over before the cat blows.
  const first = Math.ceil((FALL + 200) / beat) * beat + BEAT_SYNC;
  for (let k = 0, at = first; at + LATE < end; k++, at += beat / 2) {
    // Early rounds play quarter notes; later rounds fill in some of the off-beats.
    const off = k % 2 === 1;
    if (off && rng() > level * 0.15) continue;
    let lane = randBtn(rng);
    if (off) while (lane === prev) lane = randBtn(rng);
    prev = lane;
    const el = h('div', 'drop');
    el.append(sprite('cakeday-drop', { tone: COLOR[lane], px: 0.22 }));
    el.style.display = 'none';
    lanes[lane].chute.append(el);
    notes.push({ at, lane, el, state: 'fall', y: '' });
  }
  let hits = 0;
  let stray = 0;
  let planted = 0; // little candles on the cake so far
  let kick = -1; // the last beat the cake bounced on
  let blown = -1; // how far along the cake the cat has blown
  let sway = false;
  const score = () => clamp1000((1000 * (hits - stray / 3)) / notes.length);

  // The crowd's faces: a mood holds for longer than a beat, so a streak keeps them smiling.
  let moodUntil = 0;
  function react(m: ActorMood, t: number, guests: ActorMood = m) {
    moodUntil = m === 'idle' ? 0 : t + 600;
    cat.mood(m);
    left.mood(guests);
    right.mood(guests);
  }
  /** The party moves as one: `hit-l` and `hit-r` shimmy the cat sideways, `puff` is the big breath. */
  function move(cls: string) {
    party.classList.remove('hit-l', 'hit-r', 'puff');
    pulse(party, cls);
  }
  /** The last 300 ms, in six steps 30 ms apart: five puffs of smoke along the cake, then the party. */
  function blow(step: number) {
    if (step === 0) {
      for (const n of notes) if (n.state === 'fall') n.el.style.display = 'none';
      react('shock', end, 'happy'); // the round mouth: blowing
      move('puff');
      fx.sound('whoosh');
    }
    if (step < 5) {
      const out = wicks.slice(step * 3, step * 3 + 3).filter((w) => w.classList.contains('lit'));
      for (const w of out) w.classList.replace('lit', 'out');
      if (out.length) fx.poof(out[0]);
      return;
    }
    const s = score();
    react(s >= 500 ? 'happy' : 'sad', end);
    // Confetti in the pad colours, as much as the round earned.
    lanes.forEach((l, b) => fx.burst(l.candle, COLOR[b], Math.round(s / 100)));
    if (hits === notes.length) {
      fx.flash('gold');
      fx.pop(lanes[1].mark, 'WISH!', 'gold');
    }
  }

  return {
    press(b, t) {
      if (t >= end) return; // the candles are going out: nothing left to hit, nothing to lose
      const n = notes.find((x) => x.state === 'fall' && x.lane === b && t >= x.at - EARLY && t <= x.at + LATE);
      if (!n) {
        stray++;
        react('shock', t, 'angry');
        bad(lanes[b].mark, 'OFF BEAT');
        return;
      }
      n.state = 'hit';
      n.el.style.display = 'none';
      hits++;
      lanes[b].flame.classList.add('lit');
      // The cake fills with little candles as the hits add up: a full cake is a flawless round.
      for (const want = Math.ceil((hits * minis.length) / notes.length); planted < want; planted++) pulse(minis[planted], 'lit');
      react('happy', t);
      move((sway = !sway) ? 'hit-l' : 'hit-r');
      good(lanes[b].candle);
      if (Math.abs(t - n.at) < 60) fx.pop(lanes[b].mark, 'PERFECT', 'gold');
    },
    tick(t) {
      if (t >= end) {
        for (const step = Math.min(5, Math.floor((t - end) / 30)); blown < step; ) blow(++blown);
        return;
      }
      // The cake bounces and the rings flash on every kick, so the beat can be seen as well as heard.
      const k = Math.floor((t - BEAT_SYNC) / beat);
      if (k !== kick && t >= BEAT_SYNC) {
        kick = k;
        pulse(field, 'kick');
        // The banner says what a cake day is really for, four beats at a time.
        const alt = (k >> 2) % 2 === 1;
        if (alt !== banner.classList.contains('alt')) banner.textContent = SIGNS[+banner.classList.toggle('alt', alt)];
      }
      for (const n of notes) {
        if (n.state !== 'fall') continue;
        const p = (t - (n.at - FALL)) / FALL;
        if (p < 0) continue;
        if (t > n.at + LATE) {
          n.state = 'miss';
          n.el.style.display = 'none';
          lanes[n.lane].flame.classList.remove('lit');
          react('sad', t, 'shock');
          continue;
        }
        if (n.y === '') n.el.style.display = '';
        // The drop fills the chute with the flame at its bottom; sliding it up by the
        // chute height minus the flame lands the flame exactly on the wick at p = 1.
        const y = `translateY(calc((100% - 2.64em) * ${(Math.min(1, p) - 1).toFixed(3)}))`;
        if (y !== n.y) {
          n.y = y;
          n.el.style.transform = y;
        }
      }
      if (moodUntil && t >= moodUntil) react('idle', t);
    },
    score,
    hint(t) {
      const n = notes.find((x) => x.state === 'fall' && t >= x.at - 20 && t <= x.at + LATE);
      return n ? n.lane : null;
    },
  };
};
