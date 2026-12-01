import './stonks.css';
import { COLOR, actor, dealer, defineSprite, h, pulse, randInt, ratio, setSprite, shuffled, sprite, type ActorMood, type Btn, type GameFactory } from './common';

// The ticker's arrow, drawn at the ape's pixel size (the shared vote arrow is twice as coarse).
defineSprite('stonks-up', `
..........kk..........
.........kLLk.........
........kLLAAk........
.......kLLAAAAk.......
......kLLAAAAAAk......
.....kLLAAAAAAAAk.....
....kLLAAAAAAAAAAk....
...kLLAAAAAAAAAAAAk...
..kLLAAAAAAAAAAAAAAk..
.kLLAAAAAAAAAAAAAAAAk.
kLLAAAAAAAAAAAAAAAAAAk
kAAAAAAAAAAAAAAAAAAaak
kkkkkkkkAAAAAakkkkkkkk
.......kAAAAAak.......
.......kAAAAAak.......
.......kAAAAAak.......
.......kAAAAAak.......
.......kAAAAAak.......
.......kAAAAAak.......
.......kAAAAAak.......
.......kAAAAAak.......
.......kaaaaaak.......
.......kaaaaaak.......
.......kkkkkkkk.......`);

// The warning a ticker shows the moment it tops out.
defineSprite('stonks-top', `
.kkkkkkk.
kLLAAAAak
kLAAAAAak
kLAAAAAak
kLAAAAAak
kLAAAAAak
kLAAAAAak
kLAAAAAak
kLAAAAAak
kkLAAAakk
.kLAAAak.
.kLAAAak.
.kLAAAak.
.kLAAAak.
.kLAAAak.
.kAAAaak.
..kkkkk..
.........
..kkkkk..
.kLLAAak.
.kLAAAak.
.kLAAAak.
.kAAaaak.
..kkkkk..`);

// A blank flag on a pole; the game writes MOON on it.
defineSprite('stonks-flag', `
kkkkkkkkkkkkkkkkkkkkk
kdkwwwwwwwwwwwwwwwwwk
kdkwwwwwwwwwwwwwwwwwk
kdkwwwwwwwwwwwwwwwwwk
kdkwwwwwwwwwwwwwwwwwk
kdkwwwwwwwwwwwwwwwwwk
kdkdddddddddddddddddk
kdkkkkkkkkkkkkkkkkkkk
kdk..................
kdk..................
kdk..................
kdk..................
kkk..................`);

const TICKERS = ['$CATS', '$SOUP', '$MEME', '$YOLO', '$NAPS', '$BEANS', '$NOPE', '$COPE', '$APES', '$VIBE', '$SOCKS', '$OOPS'];
const NEWS = [
  'CEO posted a rocket',
  'up on pure vibes',
  'announced nothing, soars',
  'my cousin says buy',
  'added AI to its name',
  'chart looks like a dog',
  'apes found the ticker',
  'trust me bro, says post',
  'has a very cute mascot',
  'due diligence: 3 rockets',
];
const HYPE = ['STONKS!', 'HODL!', 'TENDIES!', 'BULLISH!', 'PUMP IT!', 'APE IN!', 'GAINS!', 'YOLO!'];
const BAGS = ['GUH!', 'REKT', 'OOF', 'PANIC!', 'SELL LOW', 'BAGGED!', 'DIPPED!', 'BIG OOF'];
const RANKS = ['PAPER HANDS', 'STONKS', 'DIAMOND HANDS', 'TO THE MOON'];
const RANK_AT = [0, 300, 650, 1000]; // the score that earns each rank
/**
 * What a ticker says under its sign: [button up, button held, held through a dump]. Each is the
 * one thing to do, short enough to be the biggest word on the card; a dumping ticker you are not
 * holding says nothing, because its grey arrow already does.
 */
const TAGS = {
  up: ['HOLD!', 'STONKS', 'LET GO!'],
  top: ['TOPPED', 'LET GO!', 'LET GO!'],
  down: ['', '', 'LET GO!'],
};
const SIGN = 0.14; // one art pixel of a ticker's sign, in em
const BTNS: Btn[] = [0, 1, 2];
const STEP = 25; // ms between portfolio updates
const BEAT = 5; // steps between candles, sparks and sounds
const CANDLES = 6;
const CATCH = 230; // ms a sharp player needs to jump on a new pump; the par does not charge for it

export const create: GameFactory = ({ root, rng, level, duration, down, good, bad, fx }) => {
  const wobble = 520 - level * 35; // ms a topped-out ticker hangs in the air before holding it costs money
  const doubles = Math.max(0, level - 1) * 0.1; // later rounds sometimes pump two tickers at once
  const names = shuffled(rng, TICKERS).slice(0, 3);
  const noise = Array.from({ length: 16 }, () => 0.5 + rng());
  const news = dealer(rng, NEWS);
  const hype = dealer(rng, HYPE);
  const bag = dealer(rng, BAGS);

  // Back-to-back pumps. Each one lights a ticker that was not climbing in the pump before.
  const pumps: { from: number; to: number; up: Btn[]; news: string; hype: string; bag: string }[] = [];
  let best = 0;
  let from = 0;
  let prev: Btn[] = [];
  while (from < duration + 1000) {
    const order = shuffled(rng, BTNS);
    const lead = order.filter((b) => !prev.includes(b))[0];
    const up = rng() < doubles ? [lead, order.filter((b) => b !== lead)[0]] : [lead];
    // The opening pump is a long one: a newcomer is still finding the buttons.
    const to = from + (from ? randInt(rng, 900, 1500) - level * 65 : 1500);
    pumps.push({ from, to, up, news: news(), hype: hype(), bag: bag() });
    // The par forgives the catch, twice over on the opener; a ticker that just keeps climbing needs none.
    for (const b of up) best += Math.max(0, Math.min(to, duration) - from - (prev.includes(b) ? 0 : from ? CATCH : CATCH * 2)) / STEP;
    prev = up;
    from = to;
  }
  const par = Math.round(best);

  let clock = 0; // the portfolio is settled up to this time
  let steps = 0;
  let money = 0;
  let swing = 0; // net change since the last beat
  let hot: Btn = 1; // last held ticker that paid
  let riding = 0; // the pump it paid in
  let cold: Btn = 1; // last held ticker that cost
  const bagged = [false, false, false]; // held through a dump: pays nothing more until let go
  let losing = 0; // beats in a row spent losing money
  let buzzed = -1000; // when the buzzer last went off
  let cheered = -1; // last pump the player was cheered for catching
  let shown = -1;
  let rank = 0;
  let worried = 0; // how bad the ape last had it: 1 a topped ticker still in hand, 2 losing money

  // The scene: a night sky where your rocket flies to the moon as the portfolio grows,
  // an ape who lives and dies by the chart, and three tickers on the trading floor.
  const wrap = h('div', 'g-stonks scene-night');
  const sky = h('div', 'sky');
  const ape = actor('ape', { px: 0.32 });
  const label = h('span', 'rank', RANKS[0]);
  const cash = h('b', 'cash');
  const wallet = h('div', 'wallet');
  wallet.append(label, cash);
  const trader = h('div', 'trader');
  trader.append(ape.el, wallet);
  const flight = h('div', 'flight');
  const rocket = sprite('rocket', { tone: 'orange', px: 0.28 }, 'rocket');
  const track = h('div', 'track');
  track.append(rocket);
  // The moon flies a flag, so the gold disc beside the cash reads as the place to reach, not a coin.
  const moon = sprite('moon', { px: 0.26 }, 'moon');
  const flag = h('div', 'flag');
  flag.append(sprite('stonks-flag', { px: 0.13 }), h('span', '', 'MOON'));
  const luna = h('div', 'luna');
  luna.append(moon, flag);
  flight.append(track, luna);
  sky.append(trader, flight);
  const row = h('div', 'row');
  const cols = BTNS.map((b) => {
    const el = h('div', `col c-${COLOR[b]}`);
    const chart = h('div', 'chart');
    const candles = Array.from({ length: CANDLES }, (_, k) => {
      const candle = h('i');
      candle.style.left = `${(k * 100) / CANDLES + 3}%`;
      chart.append(candle);
      return candle;
    });
    const sign = sprite('stonks-up', { px: SIGN }, 'sign');
    const slot = h('div', 'slot');
    slot.append(sign);
    const tag = h('span', 'tag');
    el.append(h('span', 'name', names[b]), chart, slot, tag);
    row.append(el);
    // Every chart opens on a jagged slide, so the first pump stands out.
    return { el, candles, sign, tag, key: '', prices: Array.from({ length: CANDLES + 1 }, (_, k) => -k * noise[b + k]) };
  });
  const tape = h('div', 'tape');
  const floor = h('div', 'floor');
  floor.append(row, tape);
  wrap.append(sky, floor);
  root.append(wrap);

  const pumpIndex = (t: number) => {
    const i = pumps.findIndex((p) => t < p.to);
    return i < 0 ? pumps.length - 1 : i;
  };
  function stateOf(b: Btn, t: number): 'up' | 'top' | 'down' {
    const i = pumpIndex(t);
    if (pumps[i].up.includes(b)) return 'up';
    return i > 0 && pumps[i - 1].up.includes(b) && t - pumps[i].from < wobble ? 'top' : 'down';
  }
  const score = () => ratio(money, par);
  /** The mistake buzzer, at most every 375 ms however hard the buttons are mashed. */
  function buzz(b: Btn, t: number) {
    if (t - buzzed < 375) return;
    buzzed = t;
    bad(cols[b].sign, pumps[pumpIndex(t)].bag);
  }

  function draw(c: (typeof cols)[number]) {
    const lo = Math.min(...c.prices);
    const span = Math.max(...c.prices) - lo || 1;
    c.candles.forEach((el, k) => {
      const open = (c.prices[k] - lo) / span;
      const close = (c.prices[k + 1] - lo) / span;
      el.className = close > open ? 'gain' : '';
      el.style.bottom = `${8 + Math.min(open, close) * 80}%`;
      el.style.height = `${Math.max(4, Math.abs(close - open) * 80)}%`;
    });
  }

  /** Candles, sparks, the ape's face and rank stamps, eight times a second. */
  function beat(t: number) {
    cols.forEach((c, b) => {
      const s = stateOf(b as Btn, t);
      const move = (s === 'up' ? 1 : s === 'down' ? -1 : 0.1) * noise[(steps + b) % noise.length];
      c.prices.push(c.prices[CANDLES] + move);
      c.prices.shift();
      draw(c);
    });
    // Still gripping a ticker that has topped out, with nothing else paying.
    const late = swing <= 0 && BTNS.some((b) => down[b] && stateOf(b, t) === 'top');
    let mood: ActorMood = 'idle';
    if (swing > 0) {
      good(cols[hot].sign);
      if (riding !== cheered) {
        // The hype word rises from the wallet, clear of the card the eye is still finding.
        fx.pop(cash, pumps[riding].hype, 'gold');
        pulse(ape.el, 'bump');
      }
      cheered = riding;
      losing = 0;
      mood = 'happy';
    } else if (swing < 0) {
      // A hair late letting go costs its money quietly; the buzzer is for a bag you keep holding.
      if (losing++) buzz(cold, t);
      mood = 'sad';
    } else {
      losing = 0;
      if (late) mood = 'shock';
    }

    const now = RANK_AT.filter((at) => score() >= at).length - 1;
    // The ape cries only for money really lost; a ticker topping out in its hand makes it gasp
    // and flinch. At the top rank it wears the shades unless something is going wrong.
    const worry = mood === 'sad' ? 2 : late ? 1 : 0;
    if (worry > worried) pulse(ape.el, 'shake');
    worried = worry;
    ape.mood(now === 3 && !worry ? 'cool' : mood);
    label.textContent = swing < 0 ? (losing > 1 ? 'BAG HOLDER' : 'NOT STONKS') : RANKS[now];
    wrap.classList.toggle('loss', swing < 0);
    swing = 0;
    if (now <= rank) return;
    rank = now;
    fx.pop(ape.el, `${RANKS[now]}!`, 'gold');
    fx.poof(rocket);
    fx.burst(now === 3 ? moon : rocket, 'gold', 12 + now * 6);
    fx.sound(now === 3 ? 'power' : 'coin');
    if (now === 3) fx.flash('gold');
  }

  /** Pays or charges every held ticker for one slice of time. */
  function step(t: number) {
    let delta = 0;
    for (const b of BTNS) {
      if (!down[b]) {
        bagged[b] = false;
        continue;
      }
      const s = stateOf(b, t);
      if (s === 'down') {
        delta--;
        cold = b;
        bagged[b] = true;
      } else if (s === 'up' && !bagged[b]) {
        delta++;
        hot = b;
        riding = pumpIndex(t);
      }
    }
    money = Math.max(0, money + delta);
    swing += delta;
    if (++steps % BEAT === 0) beat(t);
  }

  let shownMoney = -1;
  function render(t: number) {
    const i = pumpIndex(t);
    if (i !== shown) {
      if (shown >= 0) fx.sound('zap');
      shown = i;
      const p = pumps[i];
      tape.textContent = p.up.length > 1 ? `DOUBLE PUMP! ${p.up.map((b) => names[b]).join(' + ')}` : `${names[p.up[0]]}: ${p.news}`;
    }
    cols.forEach((c, b) => {
      const s = stateOf(b as Btn, t);
      const grip = bagged[b] ? 2 : down[b] ? 1 : 0;
      const key = `${s} ${['', 'held', 'bag'][grip]}`;
      if (key === c.key) return;
      c.key = key;
      c.el.className = `col c-${COLOR[b]} ${key}`;
      c.tag.textContent = TAGS[s][grip];
      // The sign: a skull for a bag holder, a warning at the top, else an arrow up or down.
      if (grip === 2) setSprite(c.sign, 'skull', { px: 0.3 });
      else if (s === 'top') setSprite(c.sign, 'stonks-top', { px: SIGN });
      else setSprite(c.sign, 'stonks-up', s === 'up' ? { tone: COLOR[b], px: SIGN } : { tone: 'grey', flipY: true, px: SIGN });
    });
    if (money !== shownMoney) {
      shownMoney = money;
      cash.textContent = `$${(money * 40).toLocaleString('en-US')}`;
      flight.style.setProperty('--p', (score() / 1000).toFixed(2));
      wrap.classList.toggle('landed', score() === 1000);
    }
  }
  cols.forEach(draw);
  render(0);

  return {
    press(b, t) {
      const s = stateOf(b, t);
      fx.poof(cols[b].sign);
      fx.sound(s === 'up' ? 'power' : 'thud');
      // Grabbing a ticker that is already dumping is a mistake from the first instant.
      if (s === 'down') buzz(b, t);
    },
    release(b) {
      bagged[b] = false;
    },
    tick(t) {
      while (clock + STEP <= Math.min(t, duration)) {
        clock += STEP;
        step(clock);
      }
      render(t);
    },
    score,
    hint: (t) => ({ hold: pumps[pumpIndex(t)].up }),
  };
};
