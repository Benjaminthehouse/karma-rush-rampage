import './modqueue.css';
import { actor, COLOR, defineSprite, h, padDots, postCard, pulse, randBtn, shuffled, clamp1000, sprite, type Btn, type GameFactory } from './common';

// 0 = spam (remove), 1 = wholesome (approve), 2 = flame war (lock)
const ITEMS: string[][] = [
  [
    'FREE KARMA!!! cl1ck here',
    'Buy 10k followers cheap',
    'I made $900/day from my couch',
    'Hot deals on totally real watches',
    'DM me for crypto secrets',
    'W1N a phone, just enter your password',
  ],
  [
    'My grandma finished her first 5k',
    'Adopted this old guy today',
    'I finally fixed my bike myself',
    'Thanks to whoever returned my wallet',
    'First loaf of bread, be gentle',
    'We planted 40 trees this weekend',
  ],
  [
    'no YOU are wrong, and here is why',
    'ACTUALLY it is pronounced gif',
    'pineapple on pizza is a crime',
    'ur opinion is bad and so are u',
    'tabs vs spaces, fight me',
    'this sub was better last year',
  ],
];
const TAG = ['SPAM', 'NICE', 'FIGHT'];
const DONE = ['REMOVED', 'APPROVED', 'LOCKED'];
const USERS = ['deal_bot_9', 'kind_stranger', 'well_actually', 'new_acct_77', 'bread_mom', 'hot_take_hq', 'tree_hugger', 'reply_guy'];

// A rubber stamp: wooden handle, inked pad in the button's colour.
defineSprite('modqueue-stamp', `
....kkkk....
...knnnnk...
...knnNnk...
....kNNk....
....knnk....
....knnk....
..kkkkkkkk..
.kLAAAAAAAk.
.kaaaaaaaak.
..kkkkkkkk..`);

export const create: GameFactory = ({ root, rng, level, sub, good, bad }) => {
  const par = 15 + level;
  const n = 34;
  // Each kind is dealt from its own shuffled pile, so the same report never
  // comes up twice running (that reads as "my press did nothing").
  const piles = ITEMS.map((list) => shuffled(rng, list));
  const dealt = [0, 0, 0];
  const queue = Array.from({ length: n }, () => {
    const type = randBtn(rng);
    return { type, text: piles[type][dealt[type]++ % piles[type].length], plain: false };
  });
  // The ramp adds no rule, it takes cues away: from level 2 the card is not tinted, and from
  // level 3 one report in three has a blank white tag, so its word has to be read. Never the
  // first report and never two running (a coin flip after every coloured one is one in three).
  if (level >= 3) for (let i = 1; i < n; i++) queue[i].plain = !queue[i - 1].plain && rng() < 0.5;
  let idx = 0;
  let right = 0;
  let wrong = 0;
  let streak = 0;
  let calmAt = 0;

  // The scene: the mod office. Mod Bear sits at the desk with three rubber stamps; the
  // reported post waits on the conveyor belt below, gets stamped, rides off to the right
  // and lands in the out-tray as a sliver in the colour of its stamp.
  const wrap = h('div', 'g-modqueue scene-office');
  const top = h('div', 'top');
  const bear = actor('modbear', { mood: 'peep', px: 0.38 });
  bear.el.classList.add('mod');
  const desk = h('div', 'desk');
  const tools = COLOR.map((c, i) => {
    const tool = h('div', `tool c-${c}`);
    const art = sprite('modqueue-stamp', { tone: c, px: 0.3 });
    tool.append(art, padDots(i as Btn));
    desk.append(tool);
    return { tool, art };
  });
  top.append(bear.el, desk);

  const line = h('div', 'line');
  // The report tag is a tab on top of the card, clear of the stamped copy that slides off
  // over the next report: the cue for the next call is readable the instant a stamp lands.
  const tabs = h('div', 'tabs');
  const tag = h('div', 'sticker');
  // "WRONG CALL" floats up from beside the tag, never over it.
  const word = h('i', 'word');
  tabs.append(tag, word);
  const bed = h('div', 'bed');
  const slot = h('div', 'slot');
  const card = postCard({ sub: `r/${sub}`, user: USERS[0], title: '' });
  slot.append(card.el);
  // The stamped copy leaves through this window, which is as wide as the stage.
  const lane = h('div', 'lane');
  lane.dataset.scroll = ''; // the belt carries the old report out of the window on purpose
  bed.append(slot, lane);
  const belt = h('div', 'belt');
  const rollers = h('i', 'rollers');
  belt.append(rollers);
  const tray = h('div', 'tray');
  const pile = h('div', 'pile');
  tray.append(h('b', '', 'OUT'), pile);
  line.append(tabs, bed, belt, tray);
  wrap.append(top, line);
  root.append(wrap);
  let gone: HTMLElement | null = null;
  let goneAt = 0;

  function show() {
    const q = queue[idx];
    if (!q) {
      card.tone('gold');
      card.set({ user: 'modbear', title: 'Queue clean. Nice modding.' });
      card.votes(right);
      tag.className = 'sticker off';
      if (!calmAt) bear.mood('sleep');
      return;
    }
    card.tone(level < 2 ? COLOR[q.type] : 'gold');
    card.set({ user: USERS[idx % USERS.length], title: q.text });
    card.votes(q.type === 0 ? 0 : 1 + ((idx * 13) % 90));
    tag.className = q.plain ? 'sticker plain' : `sticker c-${COLOR[q.type]}`;
    tag.replaceChildren(h('span', '', TAG[q.type]));
    if (!q.plain) tag.append(padDots(q.type));
    pulse(tag, 'fresh');
  }
  show();

  // The stamped post is copied, inked where the stamp came down, and carried off along the belt.
  function carryOff(b: Btn, ok: boolean, t: number) {
    gone?.remove();
    gone = h('div', 'gone');
    const copy = card.el.cloneNode(true) as HTMLElement;
    const ink = h('b', `ink at${b} c-${COLOR[b]}${ok ? '' : ' botched'}`, DONE[b]);
    copy.append(ink);
    gone.append(copy);
    lane.append(gone);
    goneAt = t;
    return ink;
  }

  return {
    press(b, t) {
      const q = queue[idx];
      if (!q) return;
      // Read where things are before changing anything: how far this stamp falls to the card.
      const from = tools[b].tool.getBoundingClientRect();
      const to = card.el.getBoundingClientRect();
      const fall = to.top + to.height * 0.6 - from.top - tools[b].art.offsetHeight;
      tools[b].tool.style.setProperty('--dy', `${Math.round(fall)}px`);
      pulse(tools[b].tool, 'slam');
      pulse(rollers, 'spin');
      const ok = b === q.type;
      const ink = carryOff(b, ok, t);
      pile.append(h('i', `c-${COLOR[b]}${ok ? '' : ' bad'}`));
      if (ok) {
        right++;
        streak++;
        pulse(bear.el, 'hop');
        // Every fifth right call in a row the bear beams for a moment.
        if (streak % 5 === 0) {
          bear.mood('happy');
          calmAt = t + 300;
        }
        // The ink word on the card is the answer; no second word floats over the desk.
        good(ink);
      } else {
        wrong++;
        streak = 0;
        bear.mood('shock');
        calmAt = t + 400;
        pulse(bear.el, 'shake');
        bad(word, 'WRONG CALL');
      }
      idx++;
      show();
    },
    tick(t) {
      if (calmAt && t >= calmAt) {
        calmAt = 0;
        bear.mood(queue[idx] ? 'peep' : 'sleep');
      }
      if (gone && t >= goneAt + 320) {
        gone.remove();
        gone = null;
      }
    },
    score: () => clamp1000((1000 * (right - wrong)) / par),
    hint: () => queue[idx]?.type ?? null,
  };
};
