import './upvote.css';
import { COLOR, actor, dealer, defineSprite, h, padDots, postCard, pulse, randBtn, ratio, setSprite, sprite, type GameFactory } from './common';

// The post's vote arrow, drawn fine enough to sit beside OP's face: the shared arrow is the same
// size with half as many pixels, each well over twice the size of the cat's.
const ARROW_PX = 0.15;
defineSprite('upvote-arrow', `
..........kk..........
.........kkkk.........
........kkLLkk........
.......kkLLAAkk.......
......kkLLAAAAkk......
.....kkLLAAAAAAkk.....
....kkLLAAAAAAAAkk....
...kkLLAAAAAAAAAAkk...
..kkLLAAAAAAAAAAAAkk..
.kkLLAAAAAAAAAAAAAAkk.
kkLLAAAAAAAAAAAAAAAakk
kkAAAAAAAAAAAAAAAAaakk
kkkkkkkkAAAAAakkkkkkkk
kkkkkkkkAAAAAakkkkkkkk
......kkAAAAAakk......
......kkAAAAAakk......
......kkAAAAAakk......
......kkAAAAAakk......
......kkAAAAaakk......
......kkAAAAaakk......
......kkaaaaaakk......
......kkaaaaaakk......
......kkkkkkkkkk......
......kkkkkkkkkk......`);

// Every title wraps into four lines or fewer in the narrowest column (ten letters wide).
const TITLES = [
  'My cat filed my taxes. Correctly.',
  'TIL bananas are berries',
  'I built a keyboard out of soup cans',
  'Unpopular opinion: soup is a drink',
  'My sourdough finally rose',
  'Found this rock. Is it a good rock?',
  'LPT: label your leftovers',
  'My dog thinks the vacuum is his rival',
  'I mapped every bench in my town',
  'Stairs are just angry floors',
];
const GRACE = 300; // ms after a post lands in which presses on its old colour are forgiven
const HAPPY = 700; // ms OP beams after a post reaches the front page
const SHOCK = 450; // ms OP gapes after a wrong colour

export const create: GameFactory = ({ root, rng, level, duration, good, bad, fx, me, sub }) => {
  // Presses to lift one post from the bottom of the feed to the front page.
  const full = 8 + level;
  // More posts than anyone can lift; 1000 points means hitting the par press count.
  // The par climbs gently: a person loses a beat at every colour change.
  const par = Math.round((duration / 1000) * (6.4 + level * 0.2));
  const title = dealer(rng, TITLES);
  let prev = -1;
  const posts = Array.from({ length: 14 }, () => {
    let btn = randBtn(rng);
    while (btn === prev) btn = randBtn(rng);
    prev = btn;
    return { btn, title: title(), base: 1 + Math.floor(rng() * 9) };
  });
  let idx = 0;
  let votes = 0;
  let banked = 0;
  let fronts = 0;
  let lastBtn = -1;
  let graceEnd = 0;
  let moodEnd = 0;

  // The scene: a sky two screens tall, from the city at dawn up to deep space, that scrolls
  // under the post as it climbs; a FRONT PAGE banner waits at the top and counts the arrivals.
  const wrap = h('div', 'g-upvote scene-sky');
  const goal = h('div', 'goal');
  const crowns = [sprite('crown', { px: 0.16 }), sprite('crown', { px: 0.16 })];
  const tally = h('b', 'tally');
  goal.append(crowns[0], h('span', '', 'FRONT PAGE'), crowns[1], tally);
  const shaft = h('div', 'shaft');
  const sky = h('div', 'sky');
  shaft.append(sky);
  const lift = h('div', 'lift');
  // The post is the player's own, in their community: OP rides on it with their name underneath.
  const op = actor('op', { px: 0.32 });
  const who = h('div', 'who');
  // A long name may break after an underscore rather than mid-word.
  who.append(op.el, h('span', 'plate', `u/${me.replace(/_/g, '_\u200b')}`));
  const tag = h('div', 'tag');
  const rank = h('span');
  const dots = h('span', 'which');
  tag.append(rank, dots);
  const card = postCard({ sub: `r/${sub}`, title: '', big: true, avatar: who });
  const puff = h('i', 'puff');
  lift.append(tag, card.el, puff);
  const rail = h('div', 'rail');
  rail.append(lift);
  shaft.append(rail);
  wrap.append(goal, shaft);
  root.append(wrap);

  let shown = -1;
  function show() {
    const p = posts[idx % posts.length];
    if (shown !== idx) {
      shown = idx;
      card.set({ title: p.title, comments: p.base * 3 });
      card.tone(COLOR[p.btn]);
      setSprite(card.arrow, 'upvote-arrow', { tone: COLOR[p.btn], px: ARROW_PX });
      dots.replaceChildren(padDots(p.btn));
      // The colour class also lays the card out: its vote arrow stands over the pad that works it.
      lift.className = `lift c-${COLOR[p.btn]}`;
      pulse(lift, 'pop-in');
    }
    const climb = votes / full;
    card.votes(p.base + votes * 12);
    rail.style.setProperty('--climb', String(climb));
    sky.style.setProperty('--climb', String(climb));
    // Back on the ground (a new post, or votes lost): the sky sweeps down more slowly.
    sky.classList.toggle('drop', votes === 0);
    rank.textContent = `#${Math.max(1, Math.round(99 - climb * 98))} in HOT`;
    const count = `×${fronts}`;
    if (tally.textContent !== count) tally.textContent = count;
  }
  show();

  return {
    press(b, t) {
      const p = posts[idx % posts.length];
      if (b !== p.btn) {
        // Nobody stops mashing the instant a post lands.
        if (b === lastBtn && t < graceEnd) return;
        const lost = Math.min(2, votes);
        votes -= lost;
        op.mood('shock');
        moodEnd = t + SHOCK;
        show();
        pulse(card.el, 'shake');
        bad(tag, lost ? `-${lost}` : 'WRONG COLOUR');
        return;
      }
      votes++;
      pulse(card.arrow, 'bump');
      fx.poof(puff);
      good(card.arrow);
      if (votes >= full) {
        banked += full;
        votes = 0;
        fronts++;
        idx++;
        lastBtn = b;
        graceEnd = t + GRACE;
        // Bump the crowns and the count, not the full-width banner, which would poke out of the stage.
        crowns.forEach((c) => pulse(c, 'bump'));
        pulse(tally, 'bump');
        op.mood('happy');
        moodEnd = t + HAPPY;
        pulse(op.el, 'hop');
        fx.pop(card.el, '#1!', 'white');
        fx.burst(goal, COLOR[p.btn], 24);
        fx.burst(goal, 'gold', 12);
        fx.sound('coin');
      }
      show();
    },
    tick(t) {
      if (moodEnd && t >= moodEnd) {
        moodEnd = 0;
        op.mood('idle');
      }
    },
    score: () => ratio(banked + votes, par),
    hint: () => posts[idx % posts.length].btn,
  };
};
