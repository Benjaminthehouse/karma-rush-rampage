import './slashs.css';
import { actor, COLOR, COLOR_NAME, clamp1000, dealer, defineSprite, h, pulse, randBtn, shuffled, sprite, type Btn, type GameFactory, type Tone } from './common';

// The joke, sailing over your head: a paper plane, nose up and to the right. The grid is the
// box of the drawn plane (art/sprites/slashs-plane.png), which is shown in its place.
defineSprite('slashs-plane', `
..............kk
...........kkkwk
........kkkwwwwk
.....kkkwwwwwdk.
..kkkwwwwwwddwk.
kkwwwwwwwddwwwk.
kwwwwwwddwwwwk..
.kkkkkdwwwwwwk..
.....kdkwwwwk...
.....kdkwwwwk...
.....kkkkwwk....
........kwwk....
........kwk.....
........kk......`);

// {c} becomes the colour word. Plain orders shout it on its own colour; dry ones make you read.
const PLAIN = ['Press {c}.', 'Hit {c}!', 'Smash {c}!', 'Go {c}. Trust me.', '{c}. Obviously.', 'It’s {c}. Easy.'];
const DRY = ['oh sure, press {c}', 'wow, {c}. genius.', 'yeah, totally {c}', '{c}, great idea', 'press {c}, big brain', 'clearly it’s {c}'];
const USERS = ['trust_me_bro', 'well_actually', 'SourceIMadeItUp', 'literally_larry', 'EditThanksKind', 'lurker_since_09', 'NotABot_4000', 'reply_guy_42', 'this_but_unironic', 'tone_tag_tina'];
const SKINS: Tone[] = ['gold', 'pink', 'teal', 'purple', 'orange'];
const KINDS = ['plain', 'cat', 'bear'] as const;
const AWARDS = ['BIG BRAIN', 'READ THE ROOM', 'SARCASM PHD', 'NOT A BOT', 'TOUCHED GRASS', 'TONE POLICE', 'GALAXY BRAIN', 'CERTIFIED LURKER'];
// Each award with the pixel size that draws it as big as the others: the coin's box is a
// little smaller than the star's, and the crown's is only half as tall.
const PRIZES: [string, number][] = [['star', 0.2], ['coin', 0.22], ['trophy', 0.2], ['heart', 0.2], ['crown', 0.3]];

const GAP = 140; // ms an upvoted comment lingers before the next one
const LOCK = 400; // ms a misread costs
// The Troll's little moves (stepped, in the CSS). One at a time.
const MOVES = ['snicker', 'hop', 'sink', 'fume'];

export const create: GameFactory = ({ root, rng, level, good, bad, fx }) => {
  // Comments to read right for a full score: a decision about every 560 ms, tightening to 440 ms.
  const par = 10 + level / 2;
  const plain = dealer(rng, PLAIN);
  const dry = dealer(rng, DRY);
  const user = dealer(rng, USERS);
  const skin = dealer(rng, SKINS);
  let prev = -1;
  const cards = Array.from({ length: 80 }, (_, n) => {
    let btn = randBtn(rng);
    while (btn === prev) btn = randBtn(rng);
    prev = btn;
    // The opening comment is always a plain, sincere order: obey first, then the twist.
    const isDry = rng() < level * 0.2 && n > 0;
    const sarcasm = rng() < 0.4 && n > 0;
    // tone and kind are no longer drawn (the Troll holds every sign) but are still dealt,
    // so every seed keeps the exact round it always had.
    return { btn, sarcasm, dry: isDry, line: (isDry ? dry : plain)(), user: user(), tone: skin(), kind: Math.floor(rng() * KINDS.length) };
  });
  const awards = shuffled(rng, AWARDS);
  let idx = 0;
  let right = 0;
  let wrong = 0;
  let streak = 0;
  let pinned = 0;
  let nextAt = -1; // when the answered card makes way for the next; -1 while a card is live

  // The scene: feed street. The Troll stands on the pavement holding up a picket sign with
  // the order on it. When it is sarcasm, a gold /s sticker is slapped on the sign's top corner,
  // where reading starts.
  const wrap = h('div', 'g-slashs scene-street');
  const rule = h('div', 'rule');
  rule.innerHTML = '<em>/s</em> = any <b>OTHER</b> colour';
  const picket = h('div', 'picket');
  const card = h('div', 'card');
  const who = h('div', 'who');
  const name = h('span');
  who.append(name);
  const say = h('div', 'say');
  const text = h('span');
  say.append(text);
  const foot = h('div', 'foot');
  const up = sprite('up', { tone: 'orange', px: 0.16 }, 'up');
  const votes = h('b', 'votes', '0');
  // The streak, flaired on the sign beside the votes. Empty until there is one to shout about.
  const note = h('div', 'note');
  foot.append(up, votes, note);
  const sticker = h('div', 'sticker', '/s');
  // Only shown when a /s is taken literally: the joke flies over OP's head.
  const over = h('div', 'over');
  const op = actor('op', { mood: 'shock', px: 0.3 });
  over.append(sprite('slashs-plane', { px: 0.24 }, 'plane'), op.el, h('b', '', 'WHOOSH'));
  card.append(who, say, foot, sticker, over);
  const troll = actor('troll', { px: 0.42 });
  // The awards for reading the room, pinned along the kerb under the sign as they are won. No
  // empty slots and no second rule to read: the first award explains itself when it lands.
  const shelf = h('div', 'shelf');
  const slots = Array.from({ length: 5 }, () => h('i', 'slot'));
  shelf.append(...slots);
  picket.append(card, h('i', 'stick'), troll.el, shelf);
  wrap.append(rule, picket);
  root.append(wrap);

  const now = () => cards[idx % cards.length];
  const move = (cls: string) => {
    troll.el.classList.remove(...MOVES);
    pulse(troll.el, cls);
  };

  function show() {
    const c = now();
    card.className = c.sarcasm ? 'card sarcasm' : 'card';
    // The Troll cannot keep a straight face when it is being sarcastic: a wink and a snicker.
    troll.mood(c.sarcasm ? 'wink' : 'idle');
    if (c.sarcasm) move('snicker');
    name.textContent = `u/${c.user}`;
    const word = c.dry ? `<b>${COLOR_NAME[c.btn].toLowerCase()}</b>` : `<b class="chip c-${COLOR[c.btn]}">${COLOR_NAME[c.btn]}</b>`;
    text.innerHTML = c.line.replace('{c}', word);
    if (c.sarcasm) pulse(sticker, 'slap');
    pulse(card, 'pop-in');
  }
  show();

  function sync(t: number) {
    if (nextAt < 0 || t < nextAt) return;
    nextAt = -1;
    idx++;
    show();
  }

  return {
    press(b, t) {
      sync(t);
      if (nextAt >= 0) return;
      const c = now();
      // Wrong is obeying a /s, or disobeying a sincere order.
      if ((b === c.btn) === c.sarcasm) {
        wrong++;
        streak = 0;
        nextAt = t + LOCK;
        if (c.sarcasm) {
          card.classList.add('whoosh');
          troll.mood('happy'); // got you
          move('snicker');
          fx.sound('whoosh');
          bad(card);
        } else {
          card.classList.add('miss');
          troll.mood('angry');
          move('fume');
          pulse(card, 'shake');
          bad(card, 'THEY MEANT IT');
        }
      } else {
        right++;
        streak++;
        nextAt = t + GAP;
        card.classList.add('ok');
        troll.mood(c.sarcasm ? 'sad' : 'happy');
        move(c.sarcasm ? 'sink' : 'hop');
        pulse(up, 'bump');
        good(up);
        if (c.sarcasm) fx.pop(card, 'GOT THE JOKE', 'gold');
        if (streak % 3 === 0) {
          const slot = slots[Math.min(pinned, slots.length - 1)];
          const [prize, px] = PRIZES[pinned % PRIZES.length];
          slot.replaceChildren(sprite(prize, { px }));
          slot.classList.add('on');
          pulse(slot, 'pop-in');
          fx.poof(slot);
          fx.pop(shelf, awards[pinned % awards.length], 'gold');
          fx.burst(slot, 'gold', 14);
          fx.sound('coin');
          pinned++;
        }
      }
      votes.textContent = String(right - wrong);
      note.textContent = streak >= 2 ? `${streak} IN A ROW!` : '';
    },
    tick: sync,
    score: () => clamp1000((1000 * (right - wrong)) / par),
    hint() {
      if (nextAt >= 0) return null;
      const c = now();
      return c.sarcasm ? (((c.btn + 1) % 3) as Btn) : c.btn;
    },
  };
};
