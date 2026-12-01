import './deepfry.css';
import { COLOR, actor, defineSprite, h, hasSprite, pulse, randBtn, randInt, ratio, setSprite, shuffled, sprite, type Actor, type Btn, type GameFactory, type Who } from './common';

// [top text, bottom text]
const CAPTIONS = [
  ['TOP TEXT', 'BOTTOM TEXT'],
  ['NEEDS MORE', 'JPEG'],
  ['NOBODY:', 'ME AT 3 AM:'],
  ['WHEN THE WIFI', 'COMES BACK'],
  ['POSTS MEME', 'GETS 2 UPVOTES'],
  ['EDIT: WOW', 'THANKS FOR GOLD'],
  ['SORT BY NEW', 'INSTANT REGRET'],
  ['SCREENSHOT OF', 'A SCREENSHOT'],
  ['MODS ASLEEP', 'FRY EVERYTHING'],
  ['ONE BRAIN CELL', 'USED IT TO POST'],
  ['FRESH MEME', 'DO NOT STEAL'],
  ['240P', 'AND PROUD'],
];
// Who gets fried: the game's own cast, one after another. The css knows where each keeps its eyes.
const CAST: Who[] = ['op', 'modbear', 'troll', 'ape', 'npc', 'dev'];
type Look = 'idle' | 'shock' | 'dead';
const DIALS = ['COLOUR', 'CRUNCH', 'GLOW'];
const FRY = ['--sat', '--crunch', '--glow'];
const STAMPS = ['CRISPY!', 'WELL DONE!', 'NUKED!', 'TOASTY!', 'CHARRED!', 'GOLDEN!'];
const BTNS: Btn[] = [0, 1, 2];
const FACE = 0.42; // a head is sixteen of these wide, in em: about 0.16em for each pixel of the drawing
const FLAME = 0.24;
const DISC = 25; // a dial is this many pixels across
const DIAL = 4.2 / DISC; // one pixel of a dial, in em
const FLARE = 0.16; // one pixel of a lens flare, in em: the same as one pixel of the head it burns
// For the phone test. 0 repaints the meme's filter on every notch. If that stutters on a phone,
// 4 moves the filter in four steps and drops the hue shift (`lite` in the css).
const FRY_STEPS: number = 0;

const disc = (n: number, f: (d: number, x: number, y: number) => string) =>
  Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => f(Math.hypot(x - (n - 1) / 2, y - (n - 1) / 2), x, y)).join(''));
/**
 * A dial with `lit` of its `n` notches filled: a ring cut into n pieces that fill with the
 * button's colour clockwise from the top, round a knob whose pointer has turned as far.
 */
function dialSprite(n: number, lit: number) {
  const name = `deepfry-dial-${n}-${lit}`;
  if (hasSprite(name)) return name;
  const c = (DISC - 1) / 2;
  const turn = (Math.min(lit, n) / n) * 2 * Math.PI;
  defineSprite(
    name,
    disc(DISC, (d, x, y) => {
      if (d > 12.4) return '.';
      const dx = x - c;
      const dy = y - c;
      if (d > 6.9) {
        if (d > 11.3 || d <= 7.9) return 'k';
        // The ring: which piece is this pixel in, and is it on a line between two pieces?
        const at = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
        const piece = Math.floor((at / (2 * Math.PI)) * n);
        const edge = (Math.round((at / (2 * Math.PI)) * n) / n) * 2 * Math.PI;
        if (Math.abs(dx * Math.cos(edge) + dy * Math.sin(edge)) < 0.6) return 'k';
        return piece < lit ? (d > 10.3 ? 'L' : 'A') : 'x';
      }
      // The knob, with its pointer.
      const along = dx * Math.sin(turn) - dy * Math.cos(turn);
      const off = Math.abs(dx * Math.cos(turn) + dy * Math.sin(turn));
      if (along > 0.5 && along < 6.2 && off < 0.9) return 'k';
      if (d < 1.4) return 'k';
      return (dx + 2.2) ** 2 + (dy + 2.6) ** 2 < 4 ? 'L' : dx + dy > 5.6 ? 'a' : 'A';
    }),
  );
  return name;
}
// GLOW: a hard-edged lens flare and a stepped streak for each eye.
defineSprite('deepfry-flare', disc(19, (d, x, y) => (d < 2 ? 'W' : d < 3.3 ? 'Y' : d < 5.4 ? 'r' : d < 9.4 && (x + y) % 2 === 0 ? 'r' : '.')));
defineSprite(
  'deepfry-streak',
  Array.from({ length: 13 }, (_, y) => Array.from({ length: 41 }, (_, x) => (Math.abs(y - 11.7 + x * 0.285) < 1 ? 'W' : '.')).join('')),
);

export const create: GameFactory = ({ root, rng, level, duration, good, fx }) => {
  // Every meme has one hungry dial; the other two share as many notches again.
  const big = 8 + level;
  // Every notch is one press and each dial wants its own thumb, so a phone player lands two
  // notches a slap at best. One thumb taps about five times a second: the par is 4.5 slaps a
  // second in round one and 5 in round five.
  const par = Math.round((duration / 1000) * 2 * (4.5 + level * 0.125));
  let hungry = randBtn(rng);
  let hue = randInt(rng, 0, 3);
  let who = randInt(rng, 0, CAST.length - 1);
  const memes = shuffled(rng, CAPTIONS).map(([top, bottom]) => {
    // Never the same hungry dial, the same colours or the same face twice running.
    hungry = ((hungry + randInt(rng, 1, 2)) % 3) as Btn;
    hue = (hue + randInt(rng, 1, 3)) % 4;
    who = (who + randInt(rng, 1, CAST.length - 1)) % CAST.length;
    const small = randInt(rng, 2, big - 2);
    const need = [small, big - small];
    need.splice(hungry, 0, big);
    return { top, bottom, need, hue, who: CAST[who] };
  });
  let idx = 0;
  let fill = [0, 0, 0];
  let banked = 0;
  let lastGood = -1000;
  let ghost: HTMLElement | null = null;
  let flick = -1;

  // The scene: a meme sizzling over the burner of a deep fryer, and the fryer's three dials.
  const wrap = h('div', 'g-deepfry scene-dusk');
  const frame = h('div', 'frame');
  const meme = h('div', 'meme');
  const top = h('span', 'cap');
  const face = h('div', 'face');
  const bottom = h('span', 'cap');
  meme.append(top, face, bottom, h('i', 'grain'));
  frame.append(meme);
  const fire = h('div', 'fire');
  const flames = [0, 1, 2, 3, 4].map(() => sprite('flame1', { px: FLAME }, 'flame'));
  fire.append(...flames);
  const fryer = h('div', 'fryer');
  const readout = h('div', 'readout', 'CRANK ALL THREE DIALS!');
  const row = h('div', 'dials');
  const dials = BTNS.map((b) => {
    const dial = h('div', `dial c-${COLOR[b]}`);
    const knob = h('div', 'knob');
    const turn = sprite(dialSprite(8, 0), { px: DIAL, tone: COLOR[b] }, 'turn');
    knob.append(turn);
    const name = h('span', 'name');
    dial.append(knob, name);
    row.append(dial);
    return { dial, knob, name, turn, shown: '' };
  });
  fryer.append(readout, row);
  wrap.append(frame, fire, fryer);
  root.append(wrap);

  const now = () => memes[idx % memes.length];
  const flare = (side: string) => {
    const el = h('i', `flare ${side}`);
    el.append(sprite('deepfry-flare', { px: FLARE }, 'glare'), sprite('deepfry-streak', { px: FLARE }, 'streak'));
    return el;
  };
  let star!: Actor;
  let look: Look = 'idle';
  // The face notices what is happening to it: calm, then alarmed, then done for. It hops as it changes.
  function feel(to: Look) {
    if (to === look) return;
    look = to;
    star.mood(to);
    face.className = `face w-${star.who} l-${to}`;
    pulse(face, 'jolt');
  }
  // The filter's share of a dial: every notch, or a few steps (see FRY_STEPS).
  const step = (v: number) => (FRY_STEPS ? Math.ceil(v * FRY_STEPS) / FRY_STEPS : v);

  function paint() {
    const p = BTNS.map((b) => fill[b] / now().need[b]);
    const heat = (p[0] + p[1] + p[2]) / 3;
    FRY.forEach((v, b) => meme.style.setProperty(v, String(step(p[b]))));
    meme.style.setProperty('--heat', String(heat));
    fire.style.setProperty('--heat', String(heat));
    if (heat >= 0.3) feel('shock');
    dials.forEach((d, b) => {
      // One drawing per count of filled notches; repainted only when the count changes.
      const pic = dialSprite(now().need[b], Math.min(fill[b], now().need[b]));
      if (pic !== d.shown) setSprite(d.turn, (d.shown = pic), { px: DIAL, tone: COLOR[b] });
      d.dial.classList.toggle('max', p[b] >= 1);
      d.name.textContent = p[b] >= 1 ? 'MAX!' : DIALS[b];
    });
  }

  function serve() {
    const m = now();
    meme.className = `meme h${m.hue}${FRY_STEPS ? ' lite' : ''}`;
    star = actor(m.who, { px: FACE });
    look = 'idle';
    face.className = `face w-${m.who} l-idle`;
    // A lens flare waits on each eye for the GLOW dial.
    face.replaceChildren(star.el, flare('l'), flare('r'));
    top.textContent = m.top;
    bottom.textContent = m.bottom;
    paint();
  }
  serve();

  // The fried meme lingers as a stamped ghost while the next one is already on the burner.
  function crisp() {
    banked += 2 * big;
    feel('dead');
    ghost?.remove();
    ghost = meme.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    // The stamp climbs a staircase, letter by letter, instead of tilting off the pixel grid.
    const stamp = h('b', 'stamp');
    [...STAMPS[idx % STAMPS.length]].forEach((ch, i, all) => {
      const el = h('i', '', ch);
      el.style.setProperty('--i', String(i - (all.length - 1) / 2));
      stamp.append(el);
    });
    ghost.append(stamp);
    frame.append(ghost);
    idx++;
    fill = [0, 0, 0];
    serve();
    readout.textContent = `MEMES FRIED: ${idx}`;
    pulse(readout, 'ding');
    fx.flash('white');
    fx.poof(fire);
    fx.burst(frame, 'gold', 26);
    fx.sound('power');
  }

  return {
    press(b, t) {
      const { need } = now();
      const { knob, name } = dials[b];
      // A maxed dial has nothing more to give: its label hops and the hungry dials flash for attention.
      if (fill[b] >= need[b]) {
        pulse(name, 'bump');
        fx.sound('tick');
        dials.forEach((d, x) => {
          if (fill[x] < need[x]) pulse(d.dial, 'want');
        });
        return;
      }
      fill[b]++;
      paint();
      pulse(knob, 'crank');
      // Thumbs land together, so the combo counts slaps rather than notches.
      if (t - lastGood >= 120) {
        lastGood = t;
        good(knob);
      }
      if (fill[b] < need[b]) return;
      fx.burst(knob, COLOR[b], 12);
      fx.sound('zap');
      if (BTNS.every((x) => fill[x] >= need[x])) crisp();
    },
    tick(t) {
      // The burner flickers between its two flame frames.
      const f = Math.floor(t / 110) % 2;
      if (f === flick) return;
      flick = f;
      flames.forEach((el, i) => setSprite(el, (i + f) % 2 ? 'flame2' : 'flame1', { px: FLAME }));
    },
    score: () => ratio(banked + fill[0] + fill[1] + fill[2], par),
    hint: () => BTNS.filter((b) => fill[b] < now().need[b]),
  };
};
