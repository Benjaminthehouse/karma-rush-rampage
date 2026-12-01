import './npccheck.css';
import { actor, COLOR, defineSprite, h, pick, pulse, ratio, setSprite, shuffled, sprite, type Actor, type ActorMood, type Btn, type GameFactory } from './common';

// What both NPCs say, in unison, every single time.
const LINES = ['This.', 'Nice.', 'Same.', 'First!', 'Source?', 'So true.', 'Upvoted.', 'Greetings.', 'Lovely day.', 'Wholesome.', 'Checks out.', 'Underrated.', 'Big if true.'];
// What a real player blurts out when the spotlight lands on them, and the face they pull.
const CAUGHT: [string, ActorMood][] = [
  ['who, me?', 'shock'], ['LAG!!', 'angry'], ['hi mom', 'happy'], ['brb snack', 'wink'], ['gg', 'wink'],
  ['i was afk', 'shock'], ['nice spot', 'happy'], ['ok fine', 'sad'], ['one sec', 'shock'], ['wait what', 'shock'],
];
// Two-pose loops the NPCs step through on the beat. The calm ones never lift an arm.
const CALM = ['sway', 'bob', 'squat'];
const IDLES = [...CALM, 'jack', 'disco'];
// Loops big enough to read even when the player is only half a pose late.
const BOLD = ['sway', 'squat', 'jack'];
// Things only a human with a keyboard does: some throw their arms up, some never lift one.
const WAVERS = ['hop', 'spin', 'flail'];
const SQUIRMERS = ['crouch', 'zoom'];

// One art pixel of the cast's NPC head in em (41 pixels across, drawn 4em wide). The body is
// typed on the same grid, so a shirt pixel is exactly as big as a face pixel.
const U = 4 / 41;

// The body, in pieces a pose can swap: a shirt, an arm hanging, an arm thrown up (elbow out,
// hand beside the head), legs. `A` is the shirt, so each dancer wears their button's colour.
defineSprite('npccheck-torso', [
  '..kkkkkkkkkkkkkkkkkkkkkkk..',
  '.kkkkkkkkkkkkkkkkkkkkkkkkk.',
  'kkLLAAAAAAAAAAAAAAAAAAAaakk',
  'kkLAAAAAAAAAAAAAAAAAAAAaakk',
  ...Array<string>(15).fill('kkAAAAAAAAAAAAAAAAAAAAAaakk'),
  'kkaaaaaaaaaaaaaaaaaaaaaaakk',
  '.kkkkkkkkkkkkkkkkkkkkkkkkk.',
  '..kkkkkkkkkkkkkkkkkkkkkkk..',
]);
defineSprite('npccheck-arm', [
  '..kkkk..',
  '.kkkkkk.',
  ...Array<string>(12).fill('kkAAAAkk'),
  'kkkkkkkk',
  ...Array<string>(4).fill('kkddddkk'),
  '.kkkkkk.',
  '..kkkk..',
]);
defineSprite('npccheck-armup', [
  '..kkkk........',
  '.kkkkkk.......',
  ...Array<string>(4).fill('kkddddkk......'),
  'kkkkkkkk......',
  ...Array<string>(25).fill('kkAAAAkk......'),
  'kkAAAAkkkkkkkk',
  'kkAAAAkkkkkkkk',
  ...Array<string>(4).fill('kkAAAAAAAAAAAA'),
  '.kkkkkkkkkkkkk',
  '..kkkkkkkkkkkk',
]);
defineSprite('npccheck-legs', [
  '..kkkkkkkkk.....kkkkkkkkk..',
  ...Array<string>(12).fill('..kkxxxxxkk.....kkxxxxxkk..'),
  'kkkkkkkkkkk.....kkkkkkkkkkk',
  'kkwwwwwwwkk.....kkwwwwwwwkk',
  'kkwwwwwwwkk.....kkwwwwwwwkk',
  'kkkkkkkkkkk.....kkkkkkkkkkk',
]);

// A bar light on the rig under the banner, as wide as the column of light it throws. `A` is the lens.
defineSprite('npccheck-lamp', [
  ...Array<string>(2).fill(`${'.'.repeat(8)}kkk${'.'.repeat(34)}kkk${'.'.repeat(8)}`),
  `.${'k'.repeat(54)}.`,
  ...Array<string>(2).fill(`kk${'x'.repeat(52)}kk`),
  'k'.repeat(56),
  ...Array<string>(2).fill(`kk${'A'.repeat(52)}kk`),
  `.${'k'.repeat(54)}.`,
]);

// The setting sun that fills a tall phone's sky: a stepped disc 55 pixels across, slit like an old arcade sunset.
const SLITS = [34, 39, 40, 44, 45, 46, 49, 50, 51, 52];
const sunRow = (y: number, half = Math.floor(Math.sqrt(27.5 ** 2 - (y - 27) ** 2))) => '.'.repeat(27 - half) + (SLITS.includes(y) ? '.' : 'y').repeat(half * 2 + 1);
defineSprite('npccheck-sun', Array.from({ length: 55 }, (_, y) => sunRow(y)));

// One dancer on the pavement: an NPC head from the shared cast on a body in the button's
// colour. Both arm drawings are always there; the pose classes in the CSS pick which shows.
function dancer(c: (typeof COLOR)[number]): { el: HTMLElement; face: Actor } {
  const body = h('div', 'body');
  const upper = h('div', 'upper');
  const face = actor('npc', { px: 0.25 });
  const trunk = h('div', 'trunk');
  trunk.append(sprite('npccheck-torso', { tone: c, px: U }, 'torso'));
  for (const side of ['l', 'r']) {
    const o = { tone: c, px: U, flip: side === 'r' };
    trunk.append(sprite('npccheck-arm', o, `arm dn ${side}`), sprite('npccheck-armup', o, `arm up ${side}`));
  }
  upper.append(face.el, trunk);
  body.append(upper, sprite('npccheck-legs', { px: U }, 'legs'));
  return { el: body, face };
}

export const create: GameFactory = ({ root, rng, level, good, bad, fx }) => {
  const par = 10 + level * 0.75;
  const beat = Math.max(325, 400 - level * 25); // ms an NPC holds each pose
  // Dealt in shuffled sixes, two per colour, so no single button is ever a lucky guess.
  const order = Array.from({ length: 7 }, () => shuffled<Btn>(rng, [0, 0, 1, 1, 2, 2])).flat();
  const trios = order.map((real, i) => {
    const roll = rng();
    // The first trio always has the loud tell; later levels lean on timing alone.
    const wild = i === 0 || roll >= 0.2 + level * 0.18;
    // How many poses the player trails the NPCs by: a whole one, or (rarely, last round only) half of one.
    const lag = roll < (level - 3) * 0.1 ? 0.5 : 1;
    // A loud tell has to read in one frame: arms up beside calm NPCs, or arms down beside dancing ones.
    const waver = rng() < 0.7;
    return {
      real,
      idle: !wild ? pick(rng, lag < 1 ? BOLD : IDLES) : waver ? pick(rng, CALM) : 'disco',
      wild: !wild ? '' : pick(rng, waver ? WAVERS : SQUIRMERS),
      lag,
      flip: rng() < 0.5 ? 1 : 0,
      line: pick(rng, LINES),
      caught: pick(rng, CAUGHT),
    };
  });
  let idx = 0;
  let right = 0;
  let wrong = 0;
  let shownAt = 0;
  let nextAt = -1; // while a reveal is on screen: when the next trio walks in
  let cleared = false;

  // The scene: feed street. Three people dance on coloured mats on the pavement. Two are NPCs
  // stepping in perfect sync; the real player is doing their own thing.
  const wrap = h('div', 'g-npccheck scene-street');
  const rule = h('div', 'rule');
  const words = h('span', 'words');
  words.innerHTML = 'Hit the one <b>out of sync</b>!';
  // A lighting rig hangs under the banner: one bar light over each mat, dark until a player is found.
  const rig = h('div', 'rig');
  rule.append(words, rig);
  const row = h('div', 'row');
  const pods = COLOR.map((c) => {
    const pod = h('div', `pod c-${c}`);
    const top = h('div', 'top');
    const say = h('span', 'say');
    const fig = h('div', 'fig');
    const d = dancer(c);
    const lamp = sprite('npccheck-lamp', { tone: 'night', px: U }, 'lamp');
    const bay = h('div', 'bay');
    bay.append(lamp);
    rig.append(bay);
    fig.append(d.el);
    top.append(say);
    pod.append(top, fig, h('i', 'floor'));
    row.append(pod);
    return { pod, top, say, fig, lamp, face: d.face };
  });
  const light = (p: (typeof pods)[number], on: boolean) => setSprite(p.lamp, 'npccheck-lamp', { tone: on ? 'gold' : 'night', px: U });
  const meter = h('div', 'gauge');
  const fill = h('i');
  meter.append(fill);
  const note = h('div', 'tally');
  wrap.append(sprite('npccheck-sun', { px: U * 1.5 }, 'sun'), rule, row, meter, note);
  root.append(wrap);

  const score = () => ratio(right - wrong / 2, par);

  function progress() {
    fill.style.transform = `scaleX(${score() / 1000})`;
    note.textContent = right ? `${right} real player${right === 1 ? '' : 's'} found` : 'Two are NPCs. One is real.';
  }

  function show(t: number) {
    const trio = trios[idx % trios.length];
    shownAt = t;
    pods.forEach((p, i) => {
      p.pod.className = `pod c-${COLOR[i]}`;
      p.fig.className = i === trio.real && trio.wild ? `fig w-${trio.wild}` : `fig m-${trio.idle}`;
      p.say.textContent = '';
      p.face.mood('idle');
      light(p, false);
    });
    // The new three land together, one drawn frame at a time.
    pulse(row, 'land');
    progress();
  }
  show(0);

  function advance(t: number) {
    if (nextAt < 0 || t < nextAt) return;
    nextAt = -1;
    idx++;
    show(t);
  }

  return {
    press(b, t) {
      advance(t);
      if (nextAt >= 0) return;
      const trio = trios[idx % trios.length];
      const real = pods[trio.real];
      if (b === trio.real) {
        right++;
        // Long enough to read what the three of them say.
        nextAt = t + 420;
        real.pod.classList.add('found');
        light(real, true);
        real.fig.className = 'fig cheer';
        real.say.textContent = trio.caught[0];
        real.face.mood(trio.caught[1]);
        pods.forEach((p) => {
          if (p === real) return;
          // Exposed, an NPC stops mid-step, nods off and recites its line.
          p.pod.classList.add('npc');
          p.fig.className = 'fig';
          p.face.mood('sleep');
          p.say.textContent = trio.line;
        });
        good(real.fig);
        fx.burst(real.fig, COLOR[b], 10);
        fx.sound('boing');
        if (right % 5 === 0) {
          fx.burst(row, 'gold', 18);
          fx.sound('coin');
        }
      } else {
        wrong++;
        nextAt = t + 450;
        // The NPC just says its one line again. Twice. The real one waves from its mat.
        pods[b].pod.classList.add('npc');
        pods[b].fig.className = 'fig';
        pods[b].face.mood('sleep');
        pods[b].say.textContent = `${trio.line}\n${trio.line}`;
        real.pod.classList.add('missed');
        real.fig.className = 'fig cheer';
        real.face.mood('wink');
        real.say.textContent = 'over here!';
        pulse(pods[b].pod, 'shake');
        // Rises from above the wrong one's bubble, into the open sky, clear of the banner.
        bad(pods[b].top, 'JUST AN NPC');
      }
      progress();
      if (!cleared && score() === 1000) {
        cleared = true;
        fx.flash('gold');
        fx.pop(row, 'ALL PLAYERS FOUND', 'gold');
        fx.sound('power');
      }
    },
    tick(t) {
      advance(t);
      const trio = trios[idx % trios.length];
      const beats = (t - shownAt) / beat;
      pods.forEach((p, i) => {
        const pose = Math.floor(beats - (i === trio.real ? trio.lag : 0)) + trio.flip;
        p.fig.classList.toggle('p1', (pose & 1) === 1);
      });
    },
    score,
    hint: () => (nextAt < 0 ? trios[idx % trios.length].real : null),
  };
};
