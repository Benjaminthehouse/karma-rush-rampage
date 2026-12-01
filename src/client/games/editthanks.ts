import './editthanks.css';
import { actor, arrow, COLOR, comment, dealer, defineSprite, h, pick, pulse, randBtn, ratio, setSprite, shuffled, sprite, type Btn, type GameFactory } from './common';

// The spellchecker's red squiggle: an outlined zigzag, two to four waves long.
const WAVE = ['...kk...', '..krrk..', '.krrrrk.', 'krrkkrrk', 'rrk..krr', 'rk....kr', 'k......k'];
for (const n of [2, 3, 4]) {
  const row = (r: string, y: number) => (y === 4 || y === 5 ? `k${r.repeat(n)}k` : `.${r.repeat(n)}.`);
  defineSprite(`editthanks-zig${n}`, WAVE.map(row));
}

// One hot take a round. Any word of four letters or more can pick up a typo.
const TAKES = [
  'Soup is a hot drink.',
  'Cereal is cold soup.',
  'Bananas are berries.',
  'Hot dogs are tacos.',
  'Cats are a liquid.',
  'Ducks are loud boats.',
  'Clouds are sky soup.',
  'Naps are a real sport.',
  'Toast is bread twice.',
  'Stairs are rude floors.',
];
// What each pad adds. The first of each is the classic; the rest are dealt after it.
const LINES = [
  ['typo', 'spelling', 'a word', 'fixed a typo', 'grammar', 'autocorrect', 'speling', 'words are hard'],
  ['thanks for the gold!', 'thanks, kind stranger!', 'my first award!', 'wow, thank you!', 'obligatory thanks!', 'gold?! for THIS?'],
  ['RIP my inbox', 'wow, this blew up', 'RIP inbox, again', 'my poor inbox', 'too many replies!', 'ok I get it, stop'],
];
const LOCK = 350; // ms the pads stay dead after a wrong edit
const MISS = 0.5; // edits the first wrong one on a thing costs, on top of the lock; each one after costs 1
const NUDGE = 1100; // ms a thing may sit unanswered before its picture in the key starts to hop
const BOUNCE = 180; // ms after a thing lands in which a second tap on the last pad is a bounce, not an answer
const KEEP = 11; // lines kept under the comment; the stylesheet shows as many of the newest as fit
const ZIG_PX = 0.15;
const VOTE_PX = 0.18;

/** Two neighbouring letters swapped, never the first: how a typo usually looks. */
function typo(word: string, rng: () => number): string {
  const core = word.replace(/\W+$/, '');
  const spots: number[] = [];
  for (let i = 1; i < core.length - 1; i++) if (core[i] !== core[i + 1]) spots.push(i);
  const i = pick(rng, spots);
  return core.slice(0, i) + core[i + 1] + core[i] + core.slice(i + 2) + word.slice(core.length);
}

/** A comment score the way a feed shows it: 86, 1.7k, 32k, 1.3M. */
function points(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1e4) return `${(n / 1000).toFixed(1)}k`;
  if (n < 1e6) return `${Math.round(n / 1000)}k`;
  return n < 1e7 ? `${(n / 1e6).toFixed(1)}M` : `${Math.min(99, Math.round(n / 1e6))}M`;
}

export const create: GameFactory = ({ root, rng, level, me, sub, good, bad, fx }) => {
  // More things than anyone can answer; 1000 points means `par` edits.
  const par = 11 + Math.floor(level * 0.75);
  // After a right edit the comment sits clean for this long before the next thing lands.
  const gap = 200 - 20 * level;

  const take = pick(rng, TAKES).split(' ');
  const long = take.map((_, i) => i).filter((i) => take[i].replace(/\W/g, '').length >= 4);
  const deal = LINES.map((list) => dealer(rng, list.slice(1)));
  const seen = [0, 0, 0];
  let lastWord = -1;
  // One of each to open, then anything: the last answer says nothing about the next.
  const opening = shuffled(rng, [0, 1, 2] as Btn[]);
  const events = Array.from({ length: 90 }, (_, n) => {
    const type = n < 3 ? opening[n] : randBtn(rng);
    let word = -1;
    if (type === 0) word = lastWord = pick(rng, long.length > 1 ? long.filter((i) => i !== lastWord) : long);
    return { type, word, wrong: word < 0 ? '' : typo(take[word], rng), line: seen[type]++ ? deal[type]() : LINES[type][0] };
  });
  let idx = 0;
  let right = 0;
  let lost = 0; // edits taken back by wrong ones
  let misses = 0; // wrong ones on the thing showing now
  let streak = 0;
  let shown = false;
  let nextAt = 0;
  let lockUntil = 0;
  let nudgeAt = 0;
  let lastBtn = -1;
  let bounceEnd = 0;
  let maxed = false;
  const now = () => events[idx % events.length];
  const net = () => right - lost;

  // The scene: the office wall. OP watches from behind their comment, beside its score;
  // everything lands on the comment; the key above the pads shows which pad answers what.
  const wrap = h('div', 'g-editthanks scene-office');
  const top = h('div', 'top');
  const op = actor('op', { px: 0.42 });
  const side = h('div', 'side');
  const karma = h('div', 'karma');
  const vote = arrow('up', '', 'green', VOTE_PX);
  const score = h('b', '', '1');
  karma.append(vote, score);
  side.append(h('div', 'tag', `r/${sub}`), karma);
  top.append(op.el, side);

  const card = comment({ user: me, text: '', op: true });
  card.who.replaceChildren(h('span', '', `u/${me}`), card.who.lastElementChild!);
  const words = take.map((w) => h('span', 'w', w));
  card.text.replaceChildren(...words.flatMap((w, i) => (i ? [' ', w] : [w])));
  const zig = sprite('editthanks-zig2', { px: ZIG_PX }, 'zig');
  // What lands: the squiggle goes under a word; the star and the envelopes sit on this layer.
  const hit = h('div', 'hit');
  hit.append(sprite('star', { px: 0.36 }, 'star'), ...[0, 1, 2, 3, 4].map((i) => sprite('envelope', { px: 0.3 }, `mail m${i}`)));
  card.text.parentElement!.append(hit);
  // The edits, oldest first. The last line is the one being typed: its number and a caret.
  const list = h('div', 'edits');
  card.el.append(list);
  let next: HTMLElement;
  function open() {
    next = h('div', 'ed next');
    next.append(h('b', '', right ? `Edit ${right + 1}:` : 'Edit:'), h('i', 'caret'));
    list.append(next);
    while (list.childElementCount > KEEP) list.firstElementChild!.remove();
  }
  open();

  const key = h('div', 'key');
  const plates = COLOR.map((c, i) => {
    const plate = h('div', `plate c-${c}`);
    // A tap on a picture is a tap on the pad under it.
    plate.dataset.pad = String(i);
    const chip = h('span', 'chip');
    if (i === 0) chip.append(h('b', '', 'teh'), sprite('editthanks-zig2', { px: ZIG_PX }));
    else chip.append(i === 1 ? sprite('star', { px: 0.25 }) : sprite('envelope', { px: 0.27 }));
    plate.append(chip);
    key.append(plate);
    return plate;
  });
  const scene = h('div', 'scene');
  scene.append(top, card.el, key);
  wrap.append(scene);
  root.append(wrap);

  // OP gets smugger as the streak grows.
  const face = () => (streak >= 4 ? 'wink' : streak >= 2 ? 'happy' : 'idle');
  // This game's own hop stays on an element until taken off, and would outrank the shared shake.
  const shake = (el: HTMLElement) => {
    el.classList.remove('yay');
    pulse(el, 'shake');
  };

  function show(t: number) {
    const e = now();
    shown = true;
    misses = 0;
    nudgeAt = t + NUDGE;
    hit.className = `hit ev${e.type}`;
    card.el.classList.remove('ok', 'c-red', 'c-green', 'c-blue');
    if (e.type !== 0) return;
    const letters = take[e.word].replace(/\W/g, '').length;
    const waves = letters > 7 ? 4 : letters > 5 ? 3 : 2;
    setSprite(zig, `editthanks-zig${waves}`, { px: ZIG_PX });
    zig.style.marginLeft = `${-(waves * 4 + 1) * ZIG_PX}em`;
    words[e.word].textContent = e.wrong;
    words[e.word].classList.add('typo');
    words[e.word].append(zig);
  }

  function tally() {
    score.textContent = points(Math.round(2.1 ** Math.max(0, net())));
    pulse(karma, 'bump');
  }

  show(0);

  return {
    press(b, t) {
      if (!shown || t < lockUntil) return;
      // A thumb still bouncing off the last edit is not an answer to the new thing.
      if (b === lastBtn && t < bounceEnd) return;
      const e = now();
      if (b !== e.type) {
        // The wrong edit: taken back at once, and the comment takes a downvote for it.
        // Once the pads wake up, the key shows which one it wanted.
        lost += misses++ ? 1 : MISS;
        streak = 0;
        lockUntil = nudgeAt = t + LOCK;
        key.classList.add('locked');
        const last = next.previousElementSibling as HTMLElement | null;
        if (last?.classList.contains('nvm')) pulse(last, 'shake');
        else {
          const nvm = h('div', 'ed nvm');
          nvm.append(h('b', '', 'Edit:'), h('span', '', 'nvm'), arrow('down', '', 'purple', 0.13));
          list.insertBefore(nvm, next);
        }
        setSprite(vote, 'up', { tone: 'purple', flipY: true, px: VOTE_PX });
        tally();
        op.mood('shock');
        [op.el, card.el, plates[b]].forEach(shake);
        bad(plates[b], 'WRONG EDIT');
        return;
      }
      right++;
      streak++;
      // The thing is dealt with. The comment wears the pad's colour until the next one lands.
      shown = false;
      nextAt = t + gap;
      lastBtn = b;
      bounceEnd = nextAt + BOUNCE;
      hit.className = 'hit';
      plates[b].classList.remove('nudge');
      card.el.classList.add('ok', `c-${COLOR[b]}`);
      if (e.type === 0) {
        words[e.word].textContent = take[e.word];
        words[e.word].classList.remove('typo');
        pulse(words[e.word], 'bump');
      }
      // The waiting line gets its edit, and a new one opens under it.
      const line = next;
      line.className = `ed c-${COLOR[b]}`;
      line.lastElementChild!.replaceWith(h('span', '', e.line));
      open();
      tally();
      op.mood(face());
      pulse(op.el, 'yay');
      pulse(plates[b], 'yay');
      good(line);
      if (right % 5 === 0) {
        fx.pop(karma, `EDIT ${right}!`, 'gold');
        fx.burst(karma, 'gold', 20);
        fx.sound('coin');
      }
      if (!maxed && net() >= par) {
        maxed = true;
        fx.pop(card.el, 'INBOX: 99+', 'gold');
        fx.flash('gold');
      }
      idx++;
    },
    tick(t) {
      if (!shown && t >= nextAt) show(t);
      if (lockUntil && t >= lockUntil) {
        lockUntil = 0;
        key.classList.remove('locked');
        setSprite(vote, 'up', { tone: 'green', px: VOTE_PX });
        op.mood(face());
      }
      if (shown && nudgeAt && t >= nudgeAt) {
        nudgeAt = 0;
        plates[now().type].classList.add('nudge');
      }
    },
    score: () => ratio(net(), par),
    hint: (t) => (shown && t >= lockUntil ? now().type : null),
  };
};
