import './dontbreak.css';
import { actor, arrow, COLOR, COLOR_NAME, h, padDots, pulse, randInt, ratio, shuffled, sprite, type ActorMood, type Btn, type GameFactory } from './common';

// The unit a chain repeats, by level. A letter is a colour; every chain deals its own three.
const UNITS = [
  ['AB', 'AAB'],
  ['ABC', 'AABB'],
  ['ABCB', 'ABAC'],
  ['AABC', 'ABBC'],
  ['AABBC', 'AABCC', 'ABBCC'],
];
const ROWS = 6; // replies on screen above the reply box: even a unit of five shows where it starts over
const LOCK = 450; // ms the reply box stays shut after the chain is broken
const GRACE = 600; // ms after a new chain starts in which a wrong press is let off: it was aimed at the old chain
const DOZE = 3000; // ms without a press before the crowd nods off

export const create: GameFactory = ({ root, rng, level, good, bad, fx, me, sub }) => {
  // Replies kept. A person needs about a second to read a new pattern and under half a second a
  // reply once they have it; the later levels' longer units cost more of both.
  const par = 14 + Math.floor(level / 2);
  const units = UNITS[Math.max(0, Math.min(UNITS.length - 1, Math.floor(level)))];
  // Level 0 always opens on plain alternation, the one pattern nobody has to work out.
  const from = level === 0 ? 0 : randInt(rng, 0, units.length - 1);
  // More chains than anyone can finish. Each takes six to eight replies, then a new pattern starts.
  const chains = Array.from({ length: 16 }, (_, i) => {
    const hue = shuffled<Btn>(rng, [0, 1, 2]);
    return { unit: [...units[(from + i) % units.length]].map((c) => hue[c.charCodeAt(0) - 65]), len: randInt(rng, 6, 8) };
  });
  let n = 0; // which chain
  let at = ROWS; // how far along it the reply box is
  let net = 0; // replies kept: each break takes one back
  let lockUntil = 0;
  let graceUntil = 0;
  let sayUntil = 0;
  let cheerUntil = 0;
  let cheerAll = false;
  let lastAt = 0;
  let crowned = false;
  const now = () => chains[n % chains.length];
  const want = () => now().unit[at % now().unit.length];

  // The scene: a comment thread. The title bar counts the karma; under it the chain of NPCs
  // steps down and to the right, one notch deeper each reply, to the blinking reply box.
  const wrap = h('div', 'g-dontbreak scene-feed');
  const top = h('div', 'top');
  const info = h('div', 'info');
  const karma = h('b', '', '0');
  info.append(sprite('comment', { px: 0.19 }), h('span', 'sub', `r/${sub}`), arrow('up', '', 'gold', 0.1), karma);
  const say = h('div', 'say');
  const fill = h('i', 'par');
  top.append(info, say, fill);
  const chain = h('div', 'chain');
  const rows = Array.from({ length: ROWS }, (_, i) => {
    const row = h('div', 'row');
    row.style.setProperty('--i', String(i));
    const who = actor('npc', { px: 0.21 });
    const bar = h('div', 'bar');
    const word = h('span');
    const dots = h('span', 'dots');
    bar.append(word, dots);
    const cell = h('div', 'cell');
    cell.append(who.el, bar);
    row.append(cell);
    chain.append(row);
    return { who, bar, word, dots, b: -1 };
  });
  // The reply box: the player's own slot at the end of the chain.
  const last = h('div', 'row');
  last.style.setProperty('--i', String(ROWS));
  const gap = h('div', 'gap');
  const name = h('span', 'name', `u/${me}`);
  gap.append(name, h('b', '', '?'), sprite('cross', { px: 0.11 }, 'x'));
  const slot = h('div', 'cell');
  slot.append(gap);
  last.append(slot);
  chain.append(last);
  // What a broken chain earns.
  const rain = h('div', 'rain');
  for (let k = 0; k < 7; k++) {
    const drop = h('div', 'drop');
    drop.style.setProperty('--k', String(k));
    drop.style.setProperty('--d', `${((k * 3) % 5) * 0.03}s`);
    drop.append(arrow('down', '', 'purple', 0.11));
    rain.append(drop);
  }
  const fit = h('div', 'fit');
  fit.append(chain, rain);
  const thread = h('div', 'thread');
  thread.append(fit);
  wrap.append(top, thread);
  root.append(wrap);

  function show() {
    const { unit } = now();
    rows.forEach((r, i) => {
      const b = unit[(at - ROWS + i) % unit.length];
      if (b === r.b) return;
      r.b = b;
      r.bar.className = `bar c-${COLOR[b]}`;
      r.word.textContent = COLOR_NAME[b];
      r.dots.replaceChildren(padDots(b));
    });
    karma.textContent = String(net);
    fill.style.transform = `scaleX(${Math.min(1, net / par)})`;
  }
  function tell(kind: '' | 'new' | 'broke', until = 0) {
    top.className = `top ${kind}`.trim();
    say.textContent = kind === 'new' ? 'NEW CHAIN!' : kind === 'broke' ? 'YOU BROKE THE CHAIN' : '';
    sayUntil = until;
  }
  /** Plays one of the chain's moves (`scroll` up a notch, `deal` a new chain) from its start. */
  function move(cls: string) {
    chain.className = 'chain';
    pulse(chain, cls);
  }
  /** The crowd: aghast at a break, pleased with a reply, asleep if nobody posts. */
  function faces(t: number) {
    const all: ActorMood | null = t < lockUntil ? 'shock' : t < cheerUntil && cheerAll ? 'happy' : t - lastAt > DOZE ? 'sleep' : null;
    rows.forEach((r, i) => r.who.mood(all ?? (t < cheerUntil && i === ROWS - 1 ? 'happy' : 'idle')));
  }
  function settle(t: number) {
    if (lockUntil && t >= lockUntil) {
      lockUntil = 0;
      gap.className = 'gap';
      name.textContent = `u/${me}`;
    }
    if (sayUntil && t >= sayUntil) tell('');
    faces(t);
  }
  show();
  faces(0);

  return {
    press(b, t) {
      settle(t);
      if (t < lockUntil) return;
      lastAt = t;
      if (b !== want()) {
        // Nobody stops their thumb the instant the pattern changes.
        if (t < graceUntil) return pulse(gap, 'nudge');
        const lost = net > 0;
        net = Math.max(0, net - 1);
        lockUntil = t + LOCK;
        // The wrong reply sits in the box, crossed out, until the lock lifts.
        gap.className = `gap no c-${COLOR[b]}`;
        name.textContent = COLOR_NAME[b];
        rows.forEach((r) => pulse(r.who.el, 'jolt'));
        pulse(rain, 'go');
        tell('broke', t + 900);
        show();
        faces(t);
        bad(gap, lost ? '-1' : undefined);
        return;
      }
      net++;
      at++;
      graceUntil = 0;
      cheerAll = at - ROWS >= now().len;
      if (cheerAll) {
        // The chain is complete: a new one is dealt, with a new pattern.
        n++;
        at = ROWS;
        graceUntil = t + GRACE;
        cheerUntil = t + 600;
        show();
        move('deal');
        tell('new', t + 900);
        fx.burst(top, 'gold', 16);
        fx.sound('coin');
        good(karma);
      } else {
        cheerUntil = t + 350;
        show();
        move('scroll');
        if (sayUntil) tell('');
        good(rows[ROWS - 1].bar);
      }
      faces(t);
      if (net >= par && !crowned) {
        crowned = true;
        fx.flash('gold');
        fx.pop(top, 'LEGENDARY CHAIN!', 'gold');
      }
    },
    tick: settle,
    score: () => ratio(net, par),
    hint: (t) => (t < lockUntil ? null : want()),
  };
};
