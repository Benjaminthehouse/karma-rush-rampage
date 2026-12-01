import './selfpromo.css';
import { actor, COLOR, dealer, defineSprite, h, postCard, pulse, randBtn, randInt, ratio, setSprite, sprite, type GameFactory } from './common';

const PITCHES = [
  'I vibecoded this in a weekend!',
  'Not an ad, just sharing my app',
  'Roast my landing page?',
  'My app has 3 users (2 are me)',
  'Built with zero coding skills!',
  'It’s like chat, but for dogs',
  'Day 1 of posting until I go viral',
  'Honest feedback? (say it’s good)',
];
/** Which drawing of the mod bear each moment shows, and the mark over its head. */
const MOOD = { nap: 'sleep', warn: 'peep', watch: 'angry' } as const;
const SIGN = { nap: '', warn: '?', watch: '!' } as const;
/** The notice on the office wall. The last rule is the one being broken. */
const RULES = ['1. BE CIVIL', '2. NO REPOSTS', '3. NO LOW EFFORT', '4. NO SELF-PROMO'];
/** Ms the eye is open before the mod looks: the same at every level, so the tell never shrinks. */
const WARN = 420;
const STACKS = 4;
const PER_STACK = 12;
const PLUG_PX = 0.16;
/** How much of a plug shows under the one lying on it: its coloured footer, three art pixels. */
const SLAB = 3 * PLUG_PX;
const HORN_PX = 0.32;
const BOX_PX = 0.16;

// One plug as it lands on the mod's desk: a little post with a footer in the colour it was
// posted in. In a pile only the footer shows, so the row above it is outline, not paper.
defineSprite('selfpromo-plug', `
kkkkkkkkkk
kwwwwwwwwk
kwAAwdddwk
kwAAwddwwk
kkkkkkkkkk
kAAAAAAAAk
kaaaaaaaak
kkkkkkkkkk`);

// The soapbox the megaphone stands on, over the pad to press.
defineSprite('selfpromo-box', `
kkkkkkkkkkkkkkkkkkkkkkkk
kLLLLLLLLLLLLLLLLLLLLLLk
kAAAAAAAkAAAAAAkAAAAAAAk
kAAAAAAAkAAAAAAkAAAAAAAk
kaaaaaaakaaaaaakaaaaaaak
kkkkkkkkkkkkkkkkkkkkkkkk`);

export const create: GameFactory = ({ root, rng, level, duration, sub, good, bad, fx }) => {
  // The mod alternates between napping and watching. The warning is the tell before they
  // look: one eye opens, and a player who stops then is safe.
  const spans: { to: number; watch: boolean }[] = [];
  // Naps come in three lengths, so the mod is never predictable: a catnap that is over
  // almost at once, an ordinary doze, and a long deep sleep to really cash in on.
  const NAPS = [
    [600, 850],
    [1300, 1800],
    [2300, 3000],
  ];
  let at = 0;
  let usable = 0; // ms of nap in which a player who respects the tell can actually post
  let lastKind = -1;
  while (at < duration) {
    let kind = at === 0 ? 1 : [0, 1, 1, 2, 2][randInt(rng, 0, 4)];
    if (kind === 0 && lastKind === 0) kind = 2; // never two catnaps running
    lastKind = kind;
    const nap = Math.round(randInt(rng, NAPS[kind][0], NAPS[kind][1]) * (1 - level * 0.05));
    spans.push({ to: at + nap, watch: false });
    // A person takes a moment to get going again, and stops when the eye opens.
    usable += Math.max(0, Math.min(duration, at + nap) - at - WARN - 150);
    at += nap;
    const look = randInt(rng, 500, 800) + level * 30;
    spans.push({ to: at + look, watch: true });
    at += look;
  }
  // Par is what a steady masher who stops for the tell can post: reachable, not a bot's best.
  const par = Math.max(8, Math.round((usable / 1000) * (5 + level * 0.25)));
  // One pitch per nap, each in a new colour. The next one is dealt the moment the mod looks:
  // the player is frozen then anyway, so the look is the time to read it and find its button.
  const pitch = dealer(rng, PITCHES);
  let prev = -1;
  const pitches = Array.from({ length: spans.length / 2 + 1 }, () => {
    let btn = randBtn(rng);
    while (btn === prev) btn = randBtn(rng);
    prev = btn;
    return { text: pitch(), btn };
  });

  let posts = 0;
  let lockedUntil = 0;
  let state: keyof typeof MOOD | '' = '';
  let dealt = -1; // which pitch is on the card

  // The scene: the mod dozing behind the mod desk, your plugs piling up on it, and below,
  // your post and your megaphone on a soapbox over the button to press.
  const wrap = h('div', 'g-selfpromo scene-office');
  const wall = h('div', 'wall');
  // All three moods are stacked and only one shows, so a swap never waits on an image.
  const bear = actor('modbear', { mood: 'sleep', px: 0.47 });
  const sign = h('b', 'sign');
  const mod = h('div', 'mod');
  mod.append(bear.el, sign);
  const stacks = Array.from({ length: STACKS }, () => h('div', 'stack'));
  // The community's rules hang on the wall wherever the stage has room for them.
  const board = h('div', 'board');
  const rules = h('div', 'rules');
  rules.append(h('b', 'head', `r/${sub} RULES`), ...RULES.map((r, i) => h('span', i === RULES.length - 1 ? 'broken' : 'more', r)));
  board.append(rules);
  wall.append(board, stacks[2], stacks[0], mod, stacks[1], stacks[3]);
  const desk = h('div', 'desk');
  desk.append(h('span', 'plate', 'MOD DESK'));
  const floor = h('div', 'floor');
  const note = h('div', 'count');
  const card = postCard({ sub: `r/${sub}`, user: 'totally_not_an_ad', title: '', tone: 'blue' });
  const post = h('div', 'post');
  post.append(note, card.el);
  const row = h('div', 'row');
  const cells = COLOR.map((c) => {
    const el = h('div', `cell c-${c}`);
    const horn = sprite('megaphone', { tone: c, px: HORN_PX }, 'horn');
    const box = sprite('selfpromo-box', { tone: 'brown', px: BOX_PX }, 'box');
    el.append(horn, box);
    row.append(el);
    return { el, horn, box };
  });
  floor.append(post, row);
  wrap.append(wall, desk, floor);
  root.append(wrap);

  const spanAt = (t: number) => {
    const i = spans.findIndex((s) => t < s.to);
    return i < 0 ? spans.length - 1 : i;
  };
  const stateAt = (t: number) => {
    const s = spans[spanAt(t)];
    return s.watch ? 'watch' : s.to - t <= WARN ? 'warn' : 'nap';
  };
  /** The pitch for the nap at `t`, or for the nap that follows the look at `t`. */
  const cur = (t: number) => pitches[(spanAt(t) + 1) >> 1];

  /** One-shot motion, this game's own (stepped, see the css) or a shared one: the last asked for always plays. */
  const play = (el: HTMLElement, cls: string) => {
    el.classList.remove('toot', 'dealt');
    pulse(el, cls);
  };

  /** Puts pitch `i` on the card and stands the megaphone over its button. */
  function deal(i: number) {
    const first = dealt < 0;
    dealt = i;
    const p = pitches[i];
    card.set({ title: p.text, comments: 0 });
    card.tone(COLOR[p.btn]);
    // The rail is filled with the colour, so the arrow on it is drawn light.
    setSprite(card.arrow, 'up', { tone: 'ink', px: 0.15 });
    cells.forEach((c, b) => {
      c.el.classList.toggle('on', b === p.btn);
      setSprite(c.box, 'selfpromo-box', { tone: b === p.btn ? COLOR[b] : 'brown', px: BOX_PX });
    });
    if (first) return;
    play(card.el, 'dealt');
    play(cells[p.btn].horn, 'dealt');
    fx.poof(cells[p.btn].box);
  }

  // Every plug that is still up lies on the mod's desk. The two piles beside the bear grow
  // first, a plug each in turn, then the two outer ones.
  const CAP = STACKS * PER_STACK;
  const pileOf = (i: number) => stacks[(i < CAP / 2 ? 0 : 2) + (i % 2)];
  let piled = 0;
  function show() {
    const want = Math.min(posts, CAP);
    while (piled < want) {
      const to = pileOf(piled++);
      const plug = sprite('selfpromo-plug', { tone: COLOR[pitches[dealt].btn], px: PLUG_PX }, 'plug');
      plug.style.bottom = `${to.childElementCount * SLAB}em`;
      to.append(plug);
    }
    while (piled > want) {
      const top = pileOf(--piled).lastElementChild!;
      fx.poof(top);
      top.remove();
    }
    card.votes(Math.max(1, posts));
    note.textContent = `${posts} plug${posts === 1 ? '' : 's'} still up`;
  }

  /** Brings the scene to time `t`: the mod's mood, the wall, and the pitch on the card. */
  let clock = 0; // the scene never runs backwards, whichever of a press and a frame arrives first
  function sync(t: number) {
    clock = Math.max(clock, t);
    const i = (spanAt(clock) + 1) >> 1;
    if (i !== dealt) deal(i);
    const now = stateAt(clock);
    if (now === state) return;
    const first = state === '';
    state = now;
    bear.mood(MOOD[now]);
    sign.textContent = SIGN[now];
    wrap.classList.toggle('alarm', now === 'watch');
    wrap.classList.toggle('stir', now === 'warn');
    if (now === 'warn') fx.sound('tick');
    if (now === 'watch') fx.sound('zap');
    if (now === 'nap' && !first) fx.sound('whoosh');
  }
  sync(0);
  show();

  return {
    press(b, t) {
      if (t < lockedUntil) return;
      sync(t);
      const horn = cells[pitches[dealt].btn].horn;
      if (state === 'watch') {
        posts = Math.max(0, posts - 3);
        lockedUntil = t + 500;
        pulse(post, 'shake');
        pulse(mod, 'bump');
        pulse(rules, 'bump');
        bad(card.el, 'REMOVED: RULE 4');
        fx.flash('red');
        show();
        return;
      }
      // Posting anything at all while the mod looks is caught above; the colour only matters while they nap.
      if (b !== pitches[dealt].btn) {
        posts = Math.max(0, posts - 1);
        pulse(post, 'shake');
        // The megaphone is over the right button: a wobble points at it.
        play(horn, 'shake');
        bad(card.el, 'WRONG COLOUR');
        show();
        return;
      }
      posts++;
      play(horn, 'toot');
      show();
      if (posts <= CAP) fx.poof(pileOf(posts - 1).lastElementChild);
      good(horn);
      if (posts % 10 === 0) {
        fx.pop(card.el, `${posts} PLUGS!`, 'gold');
        fx.sound('coin');
      }
    },
    tick(t) {
      sync(t);
    },
    score: () => ratio(posts, par),
    // The test player stops when the eye opens, as a person would, not at the last instant.
    hint: (t) => (t >= lockedUntil && stateAt(t) === 'nap' ? cur(t).btn : null),
  };
};
