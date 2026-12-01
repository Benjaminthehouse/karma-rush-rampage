import './modmail.css';
import { COLOR, actor, comment, defineSprite, h, pick, pulse, randInt, ratio, shuffled, sprite, type ActorMood, type Btn, type GameFactory } from './common';

// The mod's shades for "lol no": one sprite pixel is one pixel of the bear's head, ear to ear over the eyes.
defineSprite('modmail-shades', `
....kkkkkkkkkkkkkkkkkkkkkkkkkkkkk....
kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk
kkkkkkkWWkkWkkkk.....kkkWWkkWkkkkkkkk
....kkWWkkWkkkkk.....kkWWkkWkkkkk....
....kWWkkWkkkkkk.....kWWkkWkkkkkk....
....kkkkkkkkkkkk.....kkkkkkkkkkkk....
....kkkkkkkkkkkk.....kkkkkkkkkkkk....
....kkkkkkkkkkkk.....kkkkkkkkkkkk....
.....kkkkkkkkkk.......kkkkkkkkkk.....
......kkkkkkkk.........kkkkkkkk......`);
const BEAR = 0.28; // the mod's size: an actor is 16 of these wide
const HEAD = 43; // and his drawn head is this many art pixels across

const APPEALS = [
  'MY BAD!',
  'PLEASE?',
  'WHOOPS!',
  'I’M NEW',
  'BUT WHY',
  'HI MODS',
  'IT’S ME',
  'NO WAIT',
  'HELP ME',
  'BAD DAY',
  'I CRIED',
  'COME ON',
  'UNBAN ME',
  'MODS PLS',
  'WHY THO?',
  'NOT FAIR',
  'I REPENT',
  'OOPS LOL',
  'SORRY :(',
  'PLS UNBAN',
  'I CHANGED',
  'WRONG GUY',
  'MERCY PLS',
  'I’M SORRY',
  'MODS RULE',
  'LAST TIME',
  'IT WAS LAG',
  'MY CAT DID',
  'MY BROTHER',
  'GOT HACKED',
  'WAS SATIRE',
  'JUST A PUN',
  'NEW ME NOW',
  'ASK MY MOM',
  'I LOVE MODS',
  'PLS PLS PLS',
  'AUTOCORRECT',
  'I WAS TIRED',
  'I’LL BEHAVE',
  'PRETTY PLS?',
];
const SHORT = 7; // letters in the shortest appeal
const LONG = 11; // and in the longest
// Each sent appeal knocks the ban down a step.
const BAN = ['PERMANENT', '1 YEAR', '1 MONTH', '1 WEEK', '1 HOUR', 'UNBANNED'];
const REASONS = ['Banned: too many puns', 'Banned: said “first”', 'Banned: reposted a repost', 'Banned: broke rule 4'];
const REPLIES = [
  ['no', 'lol no', 'nope'],
  ['still no', 'new mail who dis', 'read the rules'],
  ['...', 'hmm', 'you again?'],
  ['ugh, maybe', 'stop being nice', 'one more and I fold'],
  ['FINE. Unbanned.', 'ok ok, unbanned', 'unbanned, now shh'],
];
const AFTER = ['ok you can stop', 'we get it', 'go touch grass', 'this is not a chat'];
// The mod's face before any mail, after each of the five replies, and once you will not stop writing.
const MOODS: ActorMood[] = ['angry', 'peep', 'angry', 'idle', 'shock', 'happy', 'sleep'];
const TOGETHER = 200; // ms: SEND this soon before the last letter was meant to land after it

export const create: GameFactory = ({ root, rng, level, me, sub, good, bad, fx }) => {
  const replies = REPLIES.map((r) => pick(rng, r));
  // The five appeals that lift the ban add up to the same number of letters for everyone in a round:
  // 38 in the first round and one more each round after. With the five sends that is 43 presses
  // (5.4 a second) rising to 47 (5.9 a second), which two thumbs can do. Short and long appeals are
  // mixed: each takes a length that still lets the rest fit.
  const sizes: number[] = [];
  for (let left = 38 + level, n = replies.length; n > 0; n--) {
    const len = randInt(rng, Math.max(SHORT, left - LONG * (n - 1)), Math.min(LONG, left - SHORT * (n - 1)));
    sizes.push(len);
    left -= len;
  }
  const deck = shuffled(rng, APPEALS);
  const deal = (len: number) => deck.splice(Math.max(0, deck.findIndex((a) => a.length === len)), 1)[0];
  const first = shuffled(rng, sizes).map(deal);
  // With seven more, a dozen appeals is more than anyone can send in one round.
  const lines = [...first, ...deck.slice(0, 7)];
  // Par is the five appeals that lift the ban; every letter and every send is one press.
  const par = first.reduce((n, l) => n + l.length + 1, 0);
  let idx = 0;
  let typed = 0;
  let last = -1; // the key that typed the previous letter of this appeal; either may start one
  let hand: Btn = 2; // the typing key pressed most recently, so the lit key follows your rhythm into the next appeal
  let banked = 0;
  let nagged = -1000;
  let early = -1000;
  let shown = -1;

  // The scene: the mod behind the counter of the mod office, your ban on the board
  // above, and on your side of the counter the appeal you are hammering out.
  const wrap = h('div', 'g-modmail scene-office');
  const office = h('div', 'office');
  const ban = h('div', 'ban');
  const term = h('b', '', BAN[0]);
  const now = h('div', 'now');
  // The ban is in the player's name when the game knows it.
  const tag = h('div', me.length > 14 ? 'tag long' : 'tag');
  if (me !== 'you') tag.append(h('em', '', `u/${me}`));
  tag.append(h('span', '', 'YOUR BAN'));
  const notice = h('div', 'notice');
  notice.append(tag, term);
  now.append(sprite('lock', { px: 0.22 }), notice);
  const steps = h('div', 'steps');
  const pips = replies.map(() => {
    const p = h('i');
    steps.append(p);
    return p;
  });
  ban.append(now, steps);
  const counter = h('div', 'counter');
  const mod = actor('modbear', { mood: MOODS[0], px: BEAR });
  const bear = h('div', 'bear');
  bear.append(mod.el, sprite('modmail-shades', { px: (BEAR * 16) / HEAD }, 'shades'));
  const reply = comment({ user: 'the_mod', text: pick(rng, REASONS), mod: true });
  counter.append(bear, reply.el);
  office.append(ban, counter);
  const inbox = h('div', 'inbox');
  const mail = h('div', 'mail');
  const to = h('div', 'to');
  to.append(sprite('envelope', { px: 0.18 }), h('span', '', `TO: r/${sub} MODS`));
  const line = h('div', 'line');
  mail.append(to, line);
  const fly = sprite('envelope', { px: 0.2 }, 'fly');
  const row = h('div', 'keys');
  const keys = [0, 1, 2].map((i) => {
    const k = h('div', `key c-${COLOR[i]}`, i === 1 ? 'SEND' : '');
    row.append(k);
    return k;
  });
  inbox.append(mail, row, fly);
  wrap.append(office, inbox);
  root.append(wrap);

  const text = () => lines[idx % lines.length];
  const nextKey = (): Btn => ((last < 0 ? hand : last) === 0 ? 2 : 0);
  const cap = (i: number) => (text()[i] === ' ' ? '_' : text()[i] ?? '');

  function show() {
    const len = text().length;
    const done = typed >= len;
    if (shown !== idx) {
      shown = idx;
      line.replaceChildren(...[...text()].map((ch) => h('i', '', ch)));
      pulse(mail, 'pop-in');
    }
    [...line.children].forEach((c, i) => (c.className = i < typed ? 'on' : i === typed ? `next c-${COLOR[nextKey()]}` : ''));
    mail.classList.toggle('ready', done);
    // The lit key is the pad to press; a typing key shows the letter it will type. A key with
    // nothing left to type in this appeal keeps the letter it typed last, greyed out.
    keys.forEach((k, i) => k.classList.toggle('lit', i === (done ? 1 : nextKey())));
    [nextKey(), 2 - nextKey()].forEach((k, turn) => {
      const spent = typed + turn >= len;
      keys[k].textContent = cap(spent ? typed + turn - 2 : typed + turn);
      keys[k].classList.toggle('spent', spent);
    });
  }
  show();

  function nag(t: number) {
    if (t - nagged < 400) return false;
    nagged = t;
    return true;
  }

  function send() {
    banked += typed + 1;
    idx++;
    typed = 0;
    last = -1;
    pulse(fly, 'go');
    fx.poof(mail);
    good(keys[1], 'SENT');
    fx.sound('whoosh');
    term.textContent = BAN[Math.min(idx, BAN.length - 1)];
    pulse(term, 'drop');
    pips.forEach((p, i) => p.classList.toggle('on', i < idx));
    reply.text.textContent = replies[idx - 1] ?? AFTER[(idx - replies.length - 1) % AFTER.length];
    pulse(reply.el, 'pop-in');
    mod.mood(MOODS[Math.min(idx, MOODS.length - 1)]);
    // The first refusal comes with the shades on.
    bear.classList.toggle('cool', idx === 1);
    pulse(bear, 'bump');
    if (idx === replies.length) {
      ban.classList.add('free');
      fx.flash('gold');
      fx.burst(ban, 'gold', 30);
      fx.burst(bear, 'green', 16);
      fx.pop(counter, 'FREE AT LAST!', 'gold');
      fx.sound('power');
    } else fx.burst(ban, 'gold', 10);
  }

  return {
    press(b, t) {
      const len = text().length;
      const done = typed >= len;
      if (b === 1 && done) send();
      else if (b === 1 && typed === len - 1) {
        // SEND a hair before the last letter: two thumbs landing together. Wait for the letter.
        early = t;
        fx.sound('tick');
        pulse(keys[1], 'shake');
        if (nag(t)) fx.pop(keys[1], 'ONE MORE!', 'green');
      } else if (b === 1) {
        // Sending half an appeal throws the draft away.
        typed = 0;
        last = -1;
        pulse(mail, 'shake');
        bad(mail, 'NOT FINISHED!');
      } else {
        hand = b;
        if (done) {
          // Typing past the end costs nothing but time.
          fx.sound('thud');
          pulse(keys[b], 'shake');
          if (nag(t)) fx.pop(keys[1], 'SEND IT!', 'green');
        } else if (b === last) {
          fx.sound('thud');
          pulse(keys[b], 'shake');
          if (nag(t)) bad(keys[b], 'ALTERNATE!');
        } else {
          last = b;
          typed++;
          good(line.children[typed - 1]);
          fx.sound(typed === len ? 'ding' : 'tick');
          if (typed === len && t - early < TOGETHER) send();
        }
      }
      show();
    },
    tick() {},
    score: () => ratio(banked + typed, par),
    hint: () => (typed >= text().length ? 1 : nextKey()),
  };
};
