import './dodge.css';
import { actor, clamp1000, defineSprite, h, pulse, randBtn, shuffled, sprite, type ActorMood, type Btn, type GameFactory } from './common';

// A purple downvote bomb: a lit fuse and a white down arrow on the casing.
defineSprite('dodge-bomb', `
........kk..
.......kyok.
......kk.k..
...kkkkkk...
..kppwwppk..
.kpmpwwpppk.
kpmppwwppppk
kpwwwwwwwwpk
kppwwwwwwppk
kPppwwwwpPPk
.kPPpwwpPPk.
..kkPPPPkk..
....kkkk....`);

export const create: GameFactory = ({ root, rng, level, duration, good, bad, fx }) => {
  const FALL = 1250 - level * 90; // ms from the far end of the lane to the player
  const gap = 800 - level * 80;
  // An upvote is caught like a coin: the moment it touches OP while OP is in its lane, judged
  // from where the two really are on screen. A bomb is still judged only at the one instant
  // it is level with OP (p = 1), the forgiving way round.
  // Whatever is not caught flies on past OP and fades out quickly, so nothing seems to pass
  // through OP.
  const FADE = 0.15;
  const rows: {
    at: number;
    up: Btn;
    downs: Btn[];
    els: HTMLElement[];
    lanesOf: Btn[];
    shown: boolean;
    caught: boolean;
    judged: boolean;
    gone: boolean;
  }[] = [];

  // The scene: open sky. OP Cat skydives down three lanes of air; upvotes and downvote
  // bombs rush up from below, and OP slides between lanes to grab one and miss the other.
  const wrap = h('div', 'g-dodge scene-sky');
  const air = h('div', 'air');
  // Clouds whip upward past the diver, so the fall reads even when nothing is coming.
  for (let i = 0; i < 3; i++) air.append(sprite('cloud', { px: 0.3 }, `puff p${i}`));
  const lanes = [0, 1, 2].map(() => {
    const l = h('div', 'lane');
    wrap.append(l);
    return l;
  });
  const diver = h('div', 'diver');
  const op = actor('op', { px: 0.36 });
  diver.append(h('i', 'arm l'), op.el, h('i', 'arm r'));
  const karma = h('div', 'karma', '0');
  wrap.prepend(air);
  wrap.append(diver, karma);
  root.append(wrap);

  let prevUp = 1;
  for (let at = FALL + 300; at < duration - 150; at += gap) {
    // Never where the player already stands, so standing still catches nothing.
    let up = randBtn(rng);
    while (up === prevUp) up = randBtn(rng);
    prevUp = up;
    const others = shuffled(rng, ([0, 1, 2] as Btn[]).filter((b) => b !== up));
    // Early rounds leave one safe lane; later every lane has something in it.
    const downs = rng() < 0.45 + level * 0.14 ? others : others.slice(0, 1);
    const els: HTMLElement[] = [];
    const lanesOf: Btn[] = [];
    // Each thing rides a full-height carrier, so moving it is a transform in lane heights.
    const add = (lane: Btn, what: 'up' | 'down') => {
      const el = h('div', `carrier ${what}`);
      el.append(what === 'up' ? sprite('up', { tone: 'green', px: 0.27 }) : sprite('dodge-bomb', { px: 0.27 }));
      el.style.visibility = 'hidden';
      lanes[lane].append(el);
      els.push(el);
      lanesOf.push(lane);
    };
    add(up, 'up');
    downs.forEach((d) => add(d, 'down'));
    rows.push({ at, up, downs, els, lanesOf, shown: false, caught: false, judged: false, gone: false });
  }

  let lane: Btn = 1;
  let got = 0;
  let hits = 0;
  let mood: ActorMood = 'idle';
  let moodUntil = 0;
  const look = (m: ActorMood, t: number, hold: number) => {
    moodUntil = t + hold;
    if (m === mood) return;
    mood = m;
    op.mood(m);
  };
  const place = () => (diver.className = `diver at-${lane}`);
  place();
  // A caught arrow pops up in front of OP: its lane is raised above the diver for a moment.
  const frontUntil = [0, 0, 0];

  function grab(row: (typeof rows)[number], t: number) {
    row.caught = true;
    got++;
    karma.textContent = String(got - hits);
    const el = row.els[row.lanesOf.indexOf(row.up)];
    el.classList.add('grabbed');
    frontUntil[row.up] = t + 260;
    pulse(karma, 'bump');
    look('happy', t, 300);
    // The coin sound, sparks and +1 come from the arrow itself.
    good(el.firstElementChild, '+1');
  }

  function hit(row: (typeof rows)[number], t: number) {
    hits++;
    karma.textContent = String(got - hits);
    row.els[row.lanesOf.indexOf(lane)].classList.add('boom');
    // Only OP's face and body react: the diver itself never moves except when you press.
    pulse(op.el, 'shake');
    pulse(karma, 'shake');
    look('dead', t, 450);
    fx.burst(op.el, 'purple', 10);
    bad(op.el, 'OUCH');
  }

  return {
    press(b) {
      lane = b;
      place();
    },
    tick(t) {
      const opBox = op.el.getBoundingClientRect();
      for (const row of rows) {
        if (row.gone) continue;
        const p = (t - (row.at - FALL)) / FALL;
        if (p < 0) continue;
        if (!row.shown) {
          row.shown = true;
          row.els.forEach((el) => (el.style.visibility = ''));
        }
        if (p >= 1 + FADE) {
          row.gone = true;
          row.els.forEach((el) => (el.style.visibility = 'hidden'));
          continue;
        }
        const y = `translateY(${(-p * 82).toFixed(2)}%)`;
        const fade = p > 1 ? String(Math.max(0, 1 - (p - 1) / FADE)) : '';
        row.els.forEach((el) => {
          if (el.classList.contains('grabbed') || el.classList.contains('boom')) return;
          el.style.transform = y;
          el.style.opacity = fade;
        });
        // Touching OP in its lane catches the upvote at once.
        if (!row.caught && !row.judged && lane === row.up && p >= 0.4) {
          const art = row.els[row.lanesOf.indexOf(row.up)].firstElementChild;
          if (art && art.getBoundingClientRect().top <= opBox.bottom - opBox.height * 0.15) grab(row, t);
        }
        if (!row.judged && p >= 1) {
          row.judged = true;
          if (!row.caught && row.downs.includes(lane)) hit(row, t);
        }
      }
      lanes.forEach((l, i) => l.classList.toggle('front', t < frontUntil[i]));
      if (mood !== 'idle' && t >= moodUntil) look('idle', t, 0);
    },
    // A downvote cancels one upvote. (A flat -150 was worth two arrows at level 4, where every
    // miss is also a hit, so catching 9 of 14 scored zero.)
    score: () => clamp1000((1000 * (got - hits)) / rows.length),
    hint() {
      const next = rows.find((r) => !r.judged && !r.caught);
      return next && next.up !== lane ? next.up : null;
    },
  };
};
