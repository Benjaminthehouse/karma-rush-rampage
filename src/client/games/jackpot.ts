import './jackpot.css';
import { actor, COLOR, clamp1000, defineSprite, h, pulse, setSprite, sprite, type Btn, type GameFactory, type Layer, type SpriteOpts } from './common';

// 0 is the gold award; the rest are duds: a silver award, a downvote, a removed post.

// A silver coin: worth nothing here.
defineSprite('jackpot-silver', `
...kkkk...
..kwwwwk..
.kwWWwwdk.
kwWwwwwwdk
kwWwwdwwdk
kwwwwdwwdk
kwwwwwwwdk
.kwwwwddk.
..kddddk..
...kkkk...`);
// The lever: a red knob on a steel arm.
defineSprite('jackpot-lever', `
.kkkk.
krrrrk
kRrrRk
kRRRRk
.kkkk.
..kk..
..kd..
..kd..
..kd..
..kd..
..kd..
..kd..
..kd..
..kd..
.kkkk.
kddddk
kkkkkk`);

// A post a mod took down: a grey card. The game writes "[removed]" across it.
defineSprite('jackpot-removed', `
kkkkkkkkkkkkkkkkkkkkkkkk
kLLLLLLLLLLLLLLLLLLLLLak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kLAAAAAAAAAAAAAAAAAAAAak
kaaaaaaaaaaaaaaaaaaaaaak
kkkkkkkkkkkkkkkkkkkkkkkk`);
// A downvote, drawn at the star's pixel size so the reels' symbols match.
defineSprite('jackpot-down', `
......kkkkkkk......
......kLAAAak......
......kLAAAak......
......kLAAAak......
......kLAAAak......
......kLAAAak......
......kLAAAak......
......kLAAAak......
kkkkkkkLAAAakkkkkkk
kLAAAAAAAAAAAAAAAak
.kLAAAAAAAAAAAAAak.
..kLAAAAAAAAAAAak..
...kLAAAAAAAAAak...
....kLAAAAAAAak....
.....kLAAAAAak.....
......kLAAAak......
.......kLAak.......
........kAk........
.........k.........`);

// `k` scales a symbol so one of its pixels is about the size of one of the drawn star's.
const ART: { name: Layer; opts: SpriteOpts; k?: number }[] = [
  { name: 'star', opts: {} },
  { name: 'jackpot-silver', opts: {} },
  { name: 'jackpot-down', opts: { tone: 'purple' }, k: 0.55 },
  { name: 'jackpot-removed', opts: { tone: 'grey' }, k: 0.55 },
];
const NOW = 0.34; // px of the symbol on the payline
const NEXT = 0.14; // px of the one coming next

export const create: GameFactory = ({ root, rng, level, good, bad, fx }) => {
  const par = 14 + level * 2;
  // Each reel shows a long strip; gold comes round every three to five symbols.
  const strips = [0, 1, 2].map(() => {
    const s: number[] = [];
    while (s.length < 220) {
      const gap = 2 + Math.floor(rng() * 3);
      for (let i = 0; i < gap; i++) s.push(1 + Math.floor(rng() * 3));
      s.push(0);
    }
    return s;
  });
  const period = [0, 1, 2].map((i) => 340 - level * 30 + i * 35);
  const stopped: (number | null)[] = [null, null, null];
  let spinFrom = 0; // reels are frozen for a beat after each payout
  const offset = [0, 40, 80];
  let points = 0;
  let misses = 0;
  let spins = 0;

  // The scene: a casino floor. A big slot machine with three reels and a lever;
  // the Ape stands at it and goes wild when the gold comes in.
  const wrap = h('div', 'g-jackpot scene-casino');
  const cabinet = h('div', 'cabinet');
  const marquee = h('div', 'marquee', 'KARMA JACKPOT');
  const machine = h('div', 'machine');
  const reels = [0, 1, 2].map((i) => {
    const reel = h('div', `reel c-${COLOR[i]}`);
    const next = sprite('star', { px: NEXT }, 'sym next');
    // The payline slot: the symbol on the line, and the one it replaced sliding away below.
    const slot = h('div', 'slot');
    const out = sprite('star', { px: NOW }, 'sym out');
    const now = sprite('star', { px: NOW }, 'sym now');
    slot.append(out, now);
    reel.append(next, slot, h('i', 'stripe'));
    machine.append(reel);
    return { reel, next, out, now, shown: -1, sym: 0 };
  });
  // One gold frame across all three reels marks the line that counts.
  machine.append(h('i', 'payline'));
  const tray = h('div', 'tray');
  cabinet.append(marquee, machine, tray);

  // Below the machine: the gold count, and the Ape with a paw on the lever.
  const floor = h('div', 'floor');
  const ape = actor('ape', { mood: 'cool', px: 0.4 });
  ape.el.classList.add('ape');
  const lever = sprite('jackpot-lever', { px: 0.34 }, 'lever');
  const crew = h('div', 'crew');
  crew.append(ape.el, lever);
  const note = h('div', 'note', '0 gold');
  floor.append(note, crew);
  wrap.append(cabinet, floor);
  root.append(wrap);

  // One body animation at a time on the Ape: a hop for gold, a shudder for a dud, a dance for all three.
  const react = (cls: string) => {
    ape.el.classList.remove('g-jackpot-hop', 'g-jackpot-wild');
    pulse(ape.el, cls);
  };

  const pos = (i: number, t: number) => Math.max(0, Math.floor((t - spinFrom + offset[i]) / period[i]));
  const symAt = (i: number, t: number) => strips[i][(spins * 17 + pos(i, t)) % strips[i].length];
  const draw = (el: HTMLElement, sym: number, px: number) => {
    setSprite(el, ART[sym].name, { ...ART[sym].opts, px: px * (ART[sym].k ?? 1) });
    // The removed post carries its words when it is big enough to read.
    el.classList.toggle('rm', sym === 3 && px === NOW);
  };

  function paint(t: number) {
    reels.forEach((r, i) => {
      const p = stopped[i] === null ? pos(i, t) : -2 - spins;
      if (p === r.shown) return;
      const first = r.shown === -1;
      r.shown = p;
      if (stopped[i] === null) {
        const sym = symAt(i, t);
        // The strip turns: the old symbol slides down and out as the new one drops onto the
        // line from the preview slot, so the small one reads as "coming next".
        if (!first) {
          draw(r.out, r.sym, NOW);
          pulse(r.out, 'slide');
        }
        r.sym = sym;
        draw(r.now, sym, NOW);
        draw(r.next, strips[i][(spins * 17 + pos(i, t) + 1) % strips[i].length], NEXT);
        if (!first) pulse(r.now, 'drop');
      }
    });
  }
  paint(0);

  function tally() {
    note.textContent = `${points} gold`;
  }

  return {
    press(b: Btn, t) {
      if (t < spinFrom || stopped[b] !== null) return;
      const sym = symAt(b, t);
      stopped[b] = sym;
      const r = reels[b];
      r.reel.classList.add('stopped');
      r.sym = sym;
      draw(r.now, sym, NOW);
      r.next.classList.add('gone');
      r.out.classList.remove('slide');
      r.now.classList.remove('drop');
      pulse(r.now, 'bump');
      if (sym === 0) {
        points++;
        ape.mood('happy');
        react('g-jackpot-hop');
        // A coin drops into the tray for every gold.
        if (tray.childElementCount < 16) tray.append(sprite('coin', { px: 0.26 }, 'coin'));
        good(r.now);
      } else {
        misses++;
        ape.mood('sad');
        react('shake');
        bad(r.now, 'DUD');
      }
      if (stopped.includes(null)) {
        tally();
        return;
      }
      if (stopped.every((s) => s === 0)) {
        points += 2;
        ape.mood('cool');
        react('g-jackpot-wild');
        pulse(marquee, 'g-jackpot-lit');
        fx.pop(machine, 'JACKPOT!', 'gold');
        fx.pop(tray, 'FRONT PAGE!', 'white');
        fx.burst(machine, 'gold', 26);
        fx.flash('gold');
        fx.sound('coin');
      }
      tally();
      spins++;
      spinFrom = t + 380;
    },
    tick(t) {
      if (!stopped.includes(null) && t >= spinFrom) {
        stopped.forEach((_, i) => (stopped[i] = null));
        reels.forEach((r) => {
          r.reel.classList.remove('stopped');
          r.next.classList.remove('gone');
        });
        // The Ape hauls the lever and the reels spin again.
        pulse(lever, 'pull');
        react('bump');
      }
      paint(t);
    },
    score: () => clamp1000((1000 * (points - misses / 2)) / par),
    hint(t) {
      if (t < spinFrom) return null;
      for (const i of [0, 1, 2] as Btn[]) if (stopped[i] === null && symAt(i, t) === 0) return i;
      return null;
    },
  };
};
