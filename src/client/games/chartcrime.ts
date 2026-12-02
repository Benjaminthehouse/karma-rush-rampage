import './chartcrime.css';
import { actor, COLOR, clamp1000, defineSprite, h, pick, pulse, shuffled, sprite, type Btn, type GameFactory } from './common';

const TITLES = ['Users (trust us)', 'Growth, probably', 'Speed vs competitors', 'Vibes per second', 'Benchmarks we chose', 'Totally fair comparison'];
// No time units: "67ms" invites the thought that smaller is better, which the rule never means.
const UNITS = ['k', 'x', '%', ''];

// The presenter's pointer stick and the sweat that gives them away.
defineSprite('chartcrime-pointer', `
..........kk
.........kwk
........knk.
.......knk..
......knk...
.....knk....
....knk.....
...knk......
..knk.......
.kNk........
kNk.........
kk..........`);
defineSprite('chartcrime-sweat', `
..k..
.kck.
kccck
kcwck
.kkk.`);

export const create: GameFactory = ({ root, rng, level, good, bad, fx }) => {
  const par = 12 + Math.floor(level * 0.75);
  const charts = Array.from({ length: 24 }, () => {
    // Three distinct numbers; closer together on later levels.
    const spread = Math.max(2, 14 - level * 2);
    const base = 12 + Math.floor(rng() * 70);
    const nums = shuffled(rng, [base, base + 1 + Math.floor(rng() * spread), base + spread + 2 + Math.floor(rng() * spread)]);
    const win = nums.indexOf(Math.max(...nums)) as Btn;
    // The lie: bar heights are shuffled so the tallest bar is usually not the biggest number.
    let heights = shuffled(rng, [0.34, 0.62, 0.95]);
    if (heights[win] === 0.95 && rng() < 0.8) heights = [heights[1], heights[2], heights[0]];
    return { nums, win, heights, title: pick(rng, TITLES), unit: pick(rng, UNITS) };
  });
  let idx = 0;
  let right = 0;
  let wrong = 0;
  let lockedUntil = 0;
  // The presenter's face settles back this long after each reaction.
  let calmAt = 0;
  // The chart is a post on a sub that collects chart crimes: every bust earns it upvotes.
  let karma = 100 + Math.floor(rng() * 400);

  // The scene: a boardroom. A sweaty presenter points a stick at a flip chart whose bars
  // were drawn by marketing; you slam the column with the truly biggest number.
  const wrap = h('div', 'g-chartcrime scene-office');
  const board = h('div', 'board');
  const sheet = h('div', 'sheet');
  const post = h('div', 'post');
  const votes = h('span', 'votes');
  const count = h('b');
  votes.append(sprite('up', { tone: 'green', px: 0.1 }, 'up'), count);
  post.append(h('span', 'by', 'r/chartcrimes · u/marketing'), votes);
  const title = h('div', 'title');
  const chart = h('div', 'chart');
  const bars = [0, 1, 2].map((i) => {
    const col = h('div', 'col');
    const num = h('b');
    const bar = h('i', `bar c-${COLOR[i]}`);
    col.append(num, bar);
    chart.append(col);
    return { col, num, bar };
  });
  sheet.append(post, title, chart);
  board.append(sheet, h('i', 'legs'));

  const floor = h('div', 'floor');
  const presenter = h('div', 'presenter');
  const dev = actor('dev', { mood: 'happy', px: 0.38 });
  const sweat = sprite('chartcrime-sweat', { px: 0.28 }, 'sweat');
  const pointer = sprite('chartcrime-pointer', { px: 0.36 }, 'pointer');
  presenter.append(dev.el, sweat, pointer);
  const note = h('div', 'note');
  floor.append(presenter, note);
  wrap.append(board, floor);
  root.append(wrap);

  function show() {
    const c = charts[idx % charts.length];
    title.textContent = c.title;
    bars.forEach((b, i) => {
      b.num.textContent = `${c.nums[i]}${c.unit}`;
      b.bar.style.height = `${c.heights[i] * 100}%`;
    });
    pulse(chart, 'pop-in');
    count.textContent = String(karma);
    note.textContent = `${right} crime${right === 1 ? '' : 's'} solved`;
  }
  show();

  return {
    press(b, t) {
      if (t < lockedUntil) return;
      const c = charts[idx % charts.length];
      // Your fist comes down on that column.
      pulse(bars[b].col, 'slam');
      if (b === c.win) {
        right++;
        // Caught out: a jolt, then back to a nervous smile; after five busts the smile is gone.
        dev.mood('shock');
        calmAt = t + 300;
        karma += 20 + Math.floor(rng() * 60);
        pulse(votes, 'bump');
        pulse(sweat, 'drip');
        pulse(presenter, 'shake');
        // The word floats from the title, never over the numbers of the next chart.
        good(bars[b].col);
        fx.pop(title, 'BUSTED', 'gold');
        fx.burst(bars[b].col, 'gold', 10);
      } else {
        wrong++;
        lockedUntil = t + 450;
        // You fell for it: the presenter puts on the shades.
        dev.mood('cool');
        calmAt = t + 450;
        pulse(pointer, 'bump');
        bad(bars[b].col);
        fx.pop(title, 'FOOLED', 'red');
        fx.burst(bars[b].col, 'red', 8);
      }
      idx++;
      show();
    },
    tick(t) {
      if (calmAt && t >= calmAt) {
        calmAt = 0;
        dev.mood(right >= 5 ? 'sad' : 'happy');
      }
    },
    score: () => clamp1000((1000 * (right - wrong)) / par),
    hint: (t) => (t >= lockedUntil ? charts[idx % charts.length].win : null),
  };
};
