import './tinypiano.css';
import { actor, COLOR, defineSprite, h, pulse, randInt, ratio, sprite, type Btn, type GameFactory } from './common';

const HEAD = 0.36; // the cat's head is 16 of these wide, in em
const FINE = (16 * HEAD) / 42; // one pixel of the cat's art, in em: the notes are drawn to match
const LABEL = ['DO', 'MI', 'SO'];
// Where each note's line is on the sheet: do at the bottom, so at the top.
const LINE = ['78%', '54%', '30%'];
const BRAVO = ['BRAVO!', 'ENCORE!', 'LOVELY!', 'MAESTRO!', 'ONE MORE!'];

// A big round note with a stem and a flag, in its key's colour, drawn at the cat's pixel size.
{
  const W = 15;
  const H = 20;
  const g = Array.from({ length: H }, (_, y) =>
    Array.from({ length: W }, (_, x) => {
      const dx = (x - 5.5) / 5.2;
      const dy = (y - 15.5) / 3.5;
      if (dx * dx + dy * dy <= 1) return x + y < 19 ? 'L' : x + y > 24 ? 'a' : 'A';
      if (x >= 10 && x <= 11 && y >= 1 && y <= 15) return 'k'; // the stem
      if (x >= 12 && x <= 13 && y >= 2 + (x - 12) && y <= 5 + (x - 12) * 2) return 'k'; // the flag
      return '.';
    }),
  );
  // A black line round the note's head.
  const ink = g.map((row, y) =>
    row.map((ch, x) => (ch === '.' && [g[y - 1]?.[x], g[y + 1]?.[x], row[x - 1], row[x + 1]].some((n) => n && 'ALa'.includes(n)) ? 'k' : ch)).join(''),
  );
  defineSprite('tinypiano-note', ink);
}

export const create: GameFactory = ({ root, rng, level, duration, good, bad, fx }) => {
  // A tune is five notes at first and up to eight later on. 1000 points is the par number of notes.
  const len = 5 + Math.min(3, Math.floor((level + 1) / 2));
  const par = Math.round((duration / 1000) * (3.4 + level * 0.2));

  // The scene: the sheet music up top, the cat at a toy piano whose three keys are the three buttons.
  const wrap = h('div', 'g-tinypiano scene-stage');
  const sheet = h('div', 'sheet');
  const row = h('div', 'notes');
  sheet.append(row);
  const player = h('div', 'player');
  const cat = actor('op', { px: HEAD });
  const piano = h('div', 'piano');
  const keys = ([0, 1, 2] as Btn[]).map((b) => {
    const key = h('div', `key c-${COLOR[b]}`);
    key.append(h('b', '', LABEL[b]));
    piano.append(key);
    return key;
  });
  player.append(cat.el, piano);
  const tally = h('div', 'tally', 'Play it for the crowd!');
  wrap.append(sheet, player, tally);
  root.append(wrap);

  /** A new tune. The very first is an easy climb and back (or down and up), to learn which key is which. */
  function compose(first: boolean): Btn[] {
    if (first) return ((rng() < 0.5 ? [0, 1, 2, 1, 0, 1, 2, 1] : [2, 1, 0, 1, 2, 1, 0, 1]) as Btn[]).slice(0, len);
    const out: Btn[] = [];
    while (out.length < len) {
      const b = randInt(rng, 0, 2) as Btn;
      const n = out.length;
      if (n >= 2 && out[n - 1] === b && out[n - 2] === b) continue; // never three of the same in a row
      out.push(b);
    }
    return out;
  }

  let tune = compose(true);
  let at = 0;
  let played = 0;
  let tunes = 0;
  let lockedUntil = 0;
  let nextAt = 0;
  let els: HTMLElement[] = [];

  const mark = () => els.forEach((el, i) => (el.className = `note${i < at ? ' done' : i === at ? ' now' : ''}`));
  function deal() {
    els = tune.map((b, i) => {
      const el = h('i', 'note');
      el.style.left = `${((i + 0.5) / len) * 100}%`;
      el.style.top = LINE[b];
      el.append(sprite('tinypiano-note', { tone: COLOR[b], px: FINE }));
      return el;
    });
    row.replaceChildren(...els);
    mark();
  }
  deal();

  return {
    press(b, t) {
      if (t < lockedUntil) return; // a jammed key, or the bow between two tunes
      pulse(keys[b], 'down');
      if (b !== tune[at]) {
        // A sour note: the keys jam for a moment. Nothing already played is lost.
        lockedUntil = t + 260;
        cat.mood('shock');
        pulse(sheet, 'shake');
        bad(keys[b], 'SOUR NOTE');
        fx.sound('boing');
        return;
      }
      played++;
      good(els[at]);
      at++;
      cat.mood('happy');
      if (at === len) {
        // The whole tune: a bow, then the next sheet.
        tunes++;
        lockedUntil = nextAt = t + 380;
        tally.textContent = `${tunes} ${tunes === 1 ? 'tune' : 'tunes'} played`;
        fx.pop(sheet, BRAVO[(tunes - 1) % BRAVO.length], 'gold');
        fx.burst(sheet, 'gold', 16);
        fx.sound('coin');
      }
      mark();
    },
    tick(t) {
      if (nextAt && t >= nextAt) {
        nextAt = 0;
        tune = compose(false);
        at = 0;
        deal();
        cat.mood('idle');
      }
    },
    score: () => ratio(played, par),
    hint: (t) => (t < lockedUntil ? null : tune[at]),
  };
};
