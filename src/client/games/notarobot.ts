import './notarobot.css';
import { COLOR, actor, clamp1000, defineSprite, h, pick, pulse, setSprite, shuffled, sprite, type Btn, type GameFactory } from './common';

// Sprites are drawn side by side: on every line, the nth block of pixels belongs to the nth name.
function draw(names: string[], art: string) {
  const lines = art.trim().split('\n').map((line) => line.trim().split(/\s+/));
  names.forEach((name, i) => defineSprite(`notarobot-${name}`, lines.map((line) => line[i])));
}
// The tile pictures are drawn on the same fine grid as AutoMod's head, so one pixel is one size all
// over the scene. Street furniture stands 24 pixels wide and 40 tall; the bus (24 wide) and the
// crossing (28 wide) lie 24 tall. A drawn PNG of the same name takes a picture's place, in the same box.
draw(['light', 'icecream', 'domino', 'menu'], `
......kkkkkkkkkkkk...... ........................ .....kkkkkkkkkkkkkk..... ........................
.....kxxxxxxxxxxxxk..... ..........kkkk.......... ....kwwwwwwwwwwwwwwk.... ........kkkkkkkk........
....kxDDDDDDDDxxxxxk.... ........kkrrrrkk........ ...kwwwwwwwwwwwwwwwwk... .......kddddddddk.......
...kxDxxxxrrrRxxxxxxk... .......krWrrrrrrk....... ..kwwwwwwwwwwwwwwwwwdk.. ......kdDDDDDDDDDk......
...kxDxxxrrrrrRxxxxxk... ......krWrrrrrrrrk...... ..kwwwwwwwwwwwwwwwwwdk.. .....kdDDDDDDDDDDDk.....
...kxDxxrWWrrrrRxxxxk... .....krrWrrrrrrrrrk..... ..kwwwwwwwwwwwwwwwwwdk.. .....kdDDDDDDDDDDDk.....
...kxDxxrWrrrrrRxxxxk... .....krrrrrrrrrrrrk..... ..kwwwwwwwwwwwwwwwwwdk.. .....kDDDDDDDDDDDDk.....
...kxDxxrrrrrrrRxxxxk... .....krrrrrrrrrrrrk..... ..kwwwwwwwwwwwwwwwwwdk.. .....kDDDDDDDDDDDDk.....
...kxDxxrrrrrrrRxxxxk... .....krrrrrrrrrrrrk..... ..kwwwwwwwwkkwwwwwwwdk.. .....kDDDDDDDDDDDxk.....
...kxDxxRrrrrrRRxxxxk... .....kRrrrrrrrrrrRk..... ..kwwwwwwwkkkkwwwwwwdk.. .....kDDDDDDDDDDDxk.....
...kxxxxxRrrrRRxxxxxk... ......kRrrrrrrrrRk...... ..kwwwwwwwkkkkwwwwwwdk.. ......kDDDDDDDDDxk......
...kxxxxxxRRRRxxxxxxk... .....kyyRRRRRRRRyyk..... ..kwwwwwwwwkkwwwwwwwdk.. .......kxxxxxxxxk.......
...kxxxxxxxxxxxxxxxxk... ....kyyyyyRRRRyyyyyk.... ..kwwwwwwwwwwwwwwwwwdk.. ........kkkkkkkk........
...kxxxxxxyyyoxxxxxxk... ...kyyyyyyyyyyyyyyyyk... ..kwwwwwwwwwwwwwwwwwdk.. ........................
...kxxxxxyyyyyoxxxxxk... ...kyyyyyyyyyyyyyyyyk... ..kwwwwwwwwwwwwwwwwwdk.. ........kkkkkkkk........
...kxxxxyWWyyyyoxxxxk... ...kyyyyyyyyyyyyyyyyk... ..kwwwwwwwwwwwwwwwwwdk.. .......kddddddddk.......
...kxxxxyWyyyyyoxxxxk... ...koyyyyyyyyyyyyyyok... ..kwwwwwwwwwwwwwwwwwdk.. ......kdDDDDDDDDDk......
...kxxxxyyyyyyyoxxxxk... ....kooyyyyyyyyyyook.... ..kwwwwwwwwwwwwwwwwwdk.. .....kdDDDDDDDDDDDk.....
...kxxxxyyyyyyyoxxxxk... ....kkooooyyyyooookk.... ..kwwwwwwwwwwwwwwwwwdk.. .....kdDDDDDDDDDDDk.....
...kxxxxoyyyyyooxxxxk... ...kgggggoooooogggggk... ...kkkkkkkkkkkkkkkkkk... .....kDDDDDDDDDDDDk.....
...kxxxxxoyyyooxxxxxk... ..kggggggggggggggggggk.. ..kwwwwwwwwwwwwwwwwwdk.. .....kDDDDDDDDDDDDk.....
...kxxxxxxooooxxxxxxk... ..kggggggggggggggggggk.. ..kwwwwwwwwwwwwwwwwwdk.. .....kDDDDDDDDDDDxk.....
...kxxxxxxxxxxxxxxxxk... ..kggggggggggggggggggk.. ..kwwwwwwwwwwwwwwwwwdk.. .....kDDDDDDDDDDDxk.....
...kxxxxxxgggGxxxxxxk... ..kGggggggggggggggggGk.. ..kwwwwkkwwwwwwwwwwwdk.. ......kDDDDDDDDDxk......
...kxxxxxgggggGxxxxxk... ...kGGggggggggggggGGk... ..kwwwkkkkwwwwwwwwwwdk.. .......kxxxxxxxxk.......
...kxxxxgWWggggGxxxxk... ...knnGGGGGGGGGGGGnnk... ..kwwwkkkkwwwwwwwwwwdk.. ........kkkkkkkk........
...kxxxxgWgggggGxxxxk... ...knnnnnnGGGGnnnnnnk... ..kwwwwkkwwwwwwwwwwwdk.. ........................
...kxxxxgggggggGxxxxk... ....kNnNnNnNnNnNnNnk.... ..kwwwwwwwwwwwwwwwwwdk.. ........kkkkkkkk........
...kxxxxgggggggGxxxxk... .....knnNnnnNnnnNnk..... ..kwwwwwwwwwwwwwwwwwdk.. .......kddddddddk.......
...kxxxxGgggggGGxxxxk... .....knNnNnNnNnNnNk..... ..kwwwwwwwwwwwwwwwwwdk.. ......kdDDDDDDDDDk......
...kxxxxxGgggGGxxxxxk... ......knnnNnnnNnnk...... ..kwwwwwwwwwwwwwwwwddk.. .....kdDDDDDDDDDDDk.....
...kxxxxxxGGGGxxxxxxk... ......kNnNnNnNnNnk...... ..kwwwwwwwwwwwwkkwwddk.. .....kdDDDDDDDDDDDk.....
....kxxxxxxxxxxxxxxk.... .......kNnnnNnnnk....... ..kwwwwwwwwwwwkkkkwddk.. .....kDDDDDDDDDDDDk.....
.....kxxxxxxxxxxxxk..... .......knNnNnNnNk....... ..kwwwwwwwwwwwkkkkwddk.. .....kDDDDDDDDDDDDk.....
......kkkkdDDDkkkk...... ........knNnnnNk........ ..kwwwwwwwwwwwwkkwwddk.. .....kDDDDDDDDDDDxk.....
.........kdDDDk......... ........kNnNnNnk........ ..kwwwwwwwwwwwwwwwwddk.. .....kDDDDDDDDDDDxk.....
.........kdDDDk......... .........knnNnk......... ...kwwwwwwwwwwwwwwwdk... ......kDDDDDDDDDxk......
.........kdDDDk......... .........knNnNk......... ....kddddddddddddddk.... .......kxxxxxxxxk.......
.........kdDDDk......... ..........knnk.......... .....kkkkkkkkkkkkkk..... ........kkkkkkkk........
..........kkkk.......... ...........kk........... ........................ ........................`);
draw(['hydrant', 'tree', 'cone', 'sign'], `
........................ ..........kkkk.......... ........................ ..........kkkk..........
..........kkkk.......... .......kkkgggGkkk....... ........................ .......kkkrrrRkkk.......
.........krrrrk......... ......kgggggggggGk...... ...........kk........... ......krrrrrrrrrRk......
........kkrrrrkk........ ....kkgggggggggggGkk.... ..........koOk.......... ....kkrrrrrrrrrrrRkk....
.......krrrrrrrrk....... ...kggggggggggggggGGk... ..........koOk.......... ...krrrWWrrrrrrrrrRRk...
......krrrrrrrrRRk...... ...kggggYggggggggggGk... ..........koOk.......... ...krrWrrrrrrrrrrrrRk...
.....krrrrrrrrrRRRk..... ..kggggYgggggggggggGGk.. .........kooOOk......... ..krrrrrrrrrrrrrrrrrRk..
.....krrrrrrrrrRRRk..... .kggggYgggggggggggggGGk. .........kooOOk......... .krrrrrrrrrrrrrrrrrrRRk.
.....krrrrrrrrrRRRk..... .kggggggggggggggggggGGk. .........kooOOk......... .krrrrrrrrrrrrrrrrrrrRk.
....kkrrrrrrrrrRRRkk.... .kggggggggggggggggggGGk. .........kooOOk......... .krrrrrrrrrrrrrrrrrrrRk.
...krrrrrrrrrrrrrrrrk... kgggggggggggggggggggGGGk .........kooOOk......... krrrrwwwwwwwwwwwwwwrrRRk
...kRRRRRRRRRRRRRRRRk... kgggggggggggggggggggGGGk ........kwwwwddk........ krrrrwwwwwwwwwwwwwwrrRRk
...kRRRRRRRRRRRRRRRRk... kgggggggggggggggggggGGGk ........kwwwwddk........ krrrrwwwwwwwwwwwwwwrrRRk
....kkkkkkkkkkkkkkkk.... kGggggggggggggggggggGGGk ........kwwwwddk........ kRrrrddddddddddddddrrRRk
.....krrrrrrrrrRRRk..... .kggggggggggggggggggGGk. ........kwwwwddk........ .krrrrrrrrrrrrrrrrrrRRk.
.....krrWWrrrrrRRRk..... .kgggggggggggggggggGGGk. ........kwwwwddk........ .krrrrrrrrrrrrrrrrrrRRk.
.....krrWWrrrrrRRRk..... .kGggggggggggggggggGGGk. .......koooooOOOk....... .kRrrrrrrrrrrrrrrrrRRRk.
..kkkkrrWWrrrrrRRRkkkk.. ..kGggggggggggggggGGGk.. .......koooooOOOk....... ..kRrrrrrrrrrrrrrrrRRk..
.kRRRkrrWWrrrrrRRRkRRRk. ...kGggggggggggggGGGk... .......koooooOOOk....... ...kRrrrrrrrrrrrrrRRk...
.kRRRkrrWWrrrrrRRRkRRRk. ...kGGGggggggggGGGGGk... .......koooooOOOk....... ...kRRrrrrrrrrrrRRRRk...
.kRRRkrrWWrrrrrRRRkRRRk. ....kkGGGGGGGGGGGGkk.... .......koooooOOOk....... ....kkRRrrrrrrRRRRkk....
.kRRRkrrWWrrrrrRRRkRRRk. ......kGGGGGGGGGGk...... ......koooooooOOOk...... ......kRRRRRRRRRRk......
.kRRRkrrWWrrrrrRRRkRRRk. .......kkkNNNNkkk....... ......kwwwwwwwdddk...... .......kkkRRRRkkk.......
.kRRRkrrWWrrrrrRRRkRRRk. .........kNNNNk......... ......kwwwwwwwdddk...... .........kDDDDk.........
.kRRRkrrWWrrrrrRRRkRRRk. .........knnNNk......... ......kwwwwwwwdddk...... .........kddDDk.........
..kkkkrrWWrrrrrRRRkkkk.. .........knnNNk......... ......kwwwwwwwdddk...... .........kddDDk.........
.....krrWWrrrrrRRRk..... .........knnNNk......... .....kwwwwwwwwddddk..... .........kddDDk.........
.....krrWWrrrrrRRRk..... .........knnNNk......... .....kwwwwwwwwddddk..... .........kddDDk.........
.....krrrrrrrrrRRRk..... .........knnNNk......... .....kooooooooOOOOk..... .........kddDDk.........
.....krrrrrrrrrRRRk..... .........knnNNk......... .....kooooooooOOOOk..... .........kddDDk.........
.....krrrrrrrrrRRRk..... .........knnNNk......... .....kooooooooOOOOk..... .........kddDDk.........
.....krrrrrrrrrRRRk..... .........knnNNk......... ....kooooooooooOOOOk.... .........kddDDk.........
.....krrrrrrrrrRRRk..... .........knnNNk......... ....kooooooooooOOOOk.... .........kddDDk.........
...kkkkkkkkkkkkkkkkkk... .........knnNNk......... ..kkkooooooooooOOOOkkk.. .........kddDDk.........
..krrrrrrrrrrrrrrrrrrk.. .........knnNNk......... .kooooooooooooooOOOOOOk. .........kddDDk.........
..kRRRRRRRRRRRRRRRRRRk.. .........knnNNk......... .kooooooooooooooOOOOOOk. .........kddDDk.........
..kRRRRRRRRRRRRRRRRRRk.. .........knnNNk......... .kooooooooooooooOOOOOOk. .........kddDDk.........
..kRRRRRRRRRRRRRRRRRRk.. ........knnnNNNk........ .kOOOOOOOOOOOOOOOOOOOOk. .......kkkddDDkkk.......
..kRRRRRRRRRRRRRRRRRRk.. .......knnnnNNNNk....... .kOOOOOOOOOOOOOOOOOOOOk. ......kDDDDDDDDDDk......
...kkkkkkkkkkkkkkkkkk... ........kkkkkkkk........ ..kkkkkkkkkkkkkkkkkkkk.. .......kkkkkkkkkk.......`);
draw(['bus', 'crossing'], `
...kkkkkkkkkkkkkkkkkk... ............................
..kooooooooooooooooook.. ............................
.koYYYYYYYYYYYYYYYYYYok. ............................
kooooooooooooooooooooook ............................
kookkkkkkkkkkkkkkkkkkook ............................
kookWWccckWWccckWWcckook ............................
kookWcccckWcccckWccckook ............................
kookccccckccccckcccckook ............................
kookccccckccccckcccckook ............................
kookccccckccccckcccckook kkkkkkkkkkkkkkkkkkkkkkkkkkkk
kookkkkkkkkkkkkkkkkkkook DDDDDDDDDDDDDDDDDDDDDDDDDDDD
kooooooooooooooooooooook DDDDDDDDDDDDDDDDDDDDDDDDDDDD
kOOOOOOOOOOOOOOOOOOOOOOk DDDwwwwDDwwwwDDwwwwDDwwwwDDD
kOOOOOOOOOOOOOOOOOOOOOOk DDDwwwwDDwwwwDDwwwwDDwwwwDDD
kooooooooooooooooooooook DDDwwwwDDwwwwDDwwwwDDwwwwDDD
kroookkkkooooookkkkoyyok DDDwwwwDDwwwwDDwwwwDDwwwwDDD
krookkxxkkooookkxxkkyyok DDDwwwwDDwwwwDDwwwwDDwwwwDDD
.kokxxxxxxkookxxxxxxkok. DDDwwwwDDwwwwDDwwwwDDwwwwDDD
..kkxxddxxkookxxddxxkk.. DDDwwwwDDwwwwDDwwwwDDwwwwDDD
...kxxddxxkkkkxxddxxk... DDDwwwwDDwwwwDDwwwwDDwwwwDDD
...kxxddxxk..kxxddxxk... DDDddddDDddddDDddddDDddddDDD
...kxxxxxxk..kxxxxxxk... DDDDDDDDDDDDDDDDDDDDDDDDDDDD
....kkxxkk....kkxxkk.... DDDDDDDDDDDDDDDDDDDDDDDDDDDD
.....kkkk......kkkk..... kkkkkkkkkkkkkkkkkkkkkkkkkkkk`);
// The big cross over a wrongly pressed tile, and the tick (in the tone it is asked for).
draw(['cross'], `
.kkk..........kkk.
krrrk........krrrk
krrrrk......krrrrk
krrrrrk....krrrrrk
.krrrrrk..krrrrrk.
..krrrrrkkrrrrrk..
...krrrrrrrrrrk...
....krrrrrrrrk....
.....krrrrrrk.....
.....kRrrrrrk.....
....kRRRrrrrrk....
...kRRRRRrrrrrk...
..kRRRRRkkRRRRRk..
.kRRRRRk..kRRRRRk.
kRRRRRk....kRRRRRk
kRRRRk......kRRRRk
kRRRk........kRRRk
.kkk..........kkk.`);
draw(['tick'], `
........kk
.......kAk
......kAak
.kk..kAak.
kAAkkAak..
kAAAaak...
.kAaak....
..kak.....
...k......`);
// The small traffic light in the window's header: a coarser grid, so it stays crisp at icon size.
draw(['sample'], `
..kkkkkkkk..
.kxxxxxxxxk.
.kxxrrrrxxk.
.kxrrWrrrxk.
.kxrrrrrrxk.
.kxxrrrrxxk.
.kxxxxxxxxk.
.kxxyyyyxxk.
.kxyyWyyyxk.
.kxyyyyyyxk.
.kxxyyyyxxk.
.kxxxxxxxxk.
.kxxggggxxk.
.kxggWgggxk.
.kxggggggxk.
.kxxggggxxk.
.kxxxxxxxxk.
..kkkkkkkk..
....kDDk....
....kDDk....`);

// What the window calls each thing when you press it by mistake.
const NAMES: Record<string, string> = { bus: 'A BUS', sign: 'A ROAD SIGN', crossing: 'A CROSSWALK', hydrant: 'A HYDRANT', tree: 'A TREE', cone: 'A CONE', icecream: 'ICE CREAM', domino: 'A DOMINO', menu: 'A MENU BUTTON' };
const DECOYS = ['bus', 'sign', 'crossing', 'hydrant', 'tree', 'cone'];
const FAKES = ['icecream', 'domino', 'menu'];
const CHEERS = ['SO HUMAN!', 'NICE EYES!', 'ORGANIC!', 'FLESH CONFIRMED!', 'HAS A PULSE!', 'PAYS TAXES!'];
// What AutoMod says the first time a check fails, as it signs everything it does.
const AUTOMATIC = 'This action was performed automatically.';
const QUIPS = [
  'Beep boop detected.',
  'Very robot of you.',
  'A human would know.',
  'Are you a toaster?',
  'Hmm. Suspicious.',
  'Nice try, bot.',
  'Have you tried having eyes?',
  'Robots love pressing that one.',
];
// Which columns hold a light, one bit each: singles and pairs are common, all three is a treat.
const LIGHTS = [1, 2, 4, 1, 2, 4, 3, 5, 6, 3, 5, 6, 7];
const BTNS: Btn[] = [0, 1, 2];
// Nobody reacts to a picture this fast: a press this soon after a new row was aimed at the old one.
const GRACE = 120;
const PX = 0.16; // one pixel of a tile picture, in em
// How long AutoMod beams after a passed check before its face settles.
const BEAM = 300;
// How long the window's header names the thing pressed by mistake: long enough to read two words.
const OOPS = 800;

export const create: GameFactory = ({ root, rng, level, me, sub, good, bad, fx }) => {
  // Rows to clear for full marks: one every 500 ms in round one, every 445 ms in round five,
  // where the look-alikes already slow everybody down.
  const par = 16 + level * 0.5;
  // More rows than anyone can clear, never the same columns twice running.
  let lights = 0;
  const rows = Array.from({ length: 40 }, () => {
    const prev = lights;
    while (lights === prev) lights = pick(rng, LIGHTS);
    const decoys = shuffled(rng, DECOYS);
    // Later rounds swap honest decoys for things that only look like a traffic light,
    // and the camera gets sloppier: pictures sit off-centre and float off the road.
    return BTNS.map((b) => ({
      kind: (lights >> b) & 1 ? 'light' : rng() < level * 0.14 ? pick(rng, FAKES) : decoys[b],
      dx: (rng() - 0.5) * (0.2 + level * 0.1),
      dy: rng() * (0.2 + level * 0.25),
      flip: rng() < 0.5,
    }));
  });
  const quips = shuffled(rng, QUIPS);
  let idx = 0;
  let ticked = [false, false, false];
  let verified = 0;
  let failed = 0;
  // Rows of credit: +1 for a passed check, -0.5 for a failed one. Never below zero, so early
  // fumbles leave no hidden debt and the first passed check always moves the meter.
  let tally = 0;
  // After a wrong press: when the crossed-out row makes way for the next one. 0 while playable.
  let lockedUntil = 0;
  // After a passed check: when AutoMod stops beaming. 0 when it is not.
  let beamUntil = 0;
  // After a wrong press: when the header stops naming the mistake and asks its question again.
  let oopsUntil = 0;
  let dealtAt = 0;
  let proven = false;

  // The scene: AutoMod on guard, sitting on the verification window it runs. Where a tall phone
  // leaves room above it, the checkpoint's gantry sign hangs there with the community's name on it.
  const wrap = h('div', 'g-notarobot scene-mint');
  const sign = h('div', 'sign');
  const board = h('div', 'board');
  board.append(h('b', '', `r/${sub}`), h('span', '', 'HUMANS ONLY'));
  sign.append(board);
  const guard = h('div', 'guard');
  const bot = actor('automod', { px: 0.25 });
  const bubble = h('div', 'bubble', me === 'you' ? 'Prove you are human.' : `u/${me}, prove you are human.`);
  guard.append(bot.el, bubble);
  const panel = h('div', 'panel');
  // The camera is a little grainier each round. It never gets worse because the player slipped.
  panel.style.setProperty('--grain', String(0.05 + level * 0.03));
  const head = h('div', 'head');
  const ask = h('div', 'ask');
  const lead = h('span');
  const what = h('b');
  ask.append(lead, what);
  head.append(ask, sprite('notarobot-sample', { px: 0.13 }, 'sample'));
  const strip = h('div', 'strip');
  const tiles = BTNS.map((b) => {
    const el = h('div', `tile c-${COLOR[b]}`);
    const pic = sprite('notarobot-light', { px: PX }, 'pic');
    el.append(pic, sprite('notarobot-tick', { tone: 'gold', px: 0.16 }, 'tick'), sprite('notarobot-cross', { px: 0.15 }, 'cross'));
    strip.append(el);
    return { el, pic };
  });
  const foot = h('div', 'foot');
  const box = h('i', 'box');
  box.append(sprite('notarobot-tick', { tone: 'gold', px: 0.16 }, 'tick'));
  const who = h('div', 'who');
  const pct = h('span', 'pct');
  const bar = h('div', 'bar');
  const fill = h('i');
  bar.append(fill);
  who.append(pct, bar);
  foot.append(box, who);
  panel.append(head, strip, foot);
  wrap.append(sign, guard, panel);
  root.append(wrap);

  const row = () => rows[idx % rows.length];
  const todo = () => BTNS.filter((b) => row()[b].kind === 'light' && !ticked[b]);
  const score = () => clamp1000((1000 * tally) / par);

  function deal(t: number) {
    dealtAt = t;
    ticked = [false, false, false];
    tiles.forEach((tile, b) => {
      const { kind, dx, dy, flip } = row()[b];
      tile.el.className = `tile c-${COLOR[b]}`;
      setSprite(tile.pic, `notarobot-${kind}`, { px: PX, flip });
      tile.pic.style.setProperty('--dx', `${dx}em`);
      tile.pic.style.setProperty('--dy', `${-dy}em`);
    });
    pulse(strip, 'deal');
  }

  // The header asks its question, or (in red, after a wrong press) says what that picture was.
  function says(mistake?: string) {
    head.classList.toggle('oops', !!mistake);
    lead.textContent = mistake ? 'That is' : 'Select every tile with';
    what.textContent = mistake ?? 'TRAFFIC LIGHTS';
  }

  function gauge() {
    const s = score();
    fill.style.width = `${s / 10}%`;
    box.classList.toggle('on', s >= 1000);
    pct.textContent = s >= 1000 ? 'VERIFIED HUMAN (PROBABLY)' : `HUMAN ${Math.floor(s / 10)}%`;
    if (s < 1000 || proven) return;
    proven = true;
    fx.flash('gold');
    fx.burst(foot, 'gold', 30);
    fx.sound('power');
  }
  says();
  deal(0);
  gauge();

  return {
    press(b, t) {
      if (lockedUntil || t - dealtAt < GRACE) return;
      const tile = tiles[b].el;
      const { kind } = row()[b];
      if (kind !== 'light') {
        failed++;
        tally = Math.max(0, tally - 0.5);
        lockedUntil = t + 450;
        oopsUntil = t + OOPS;
        beamUntil = 0;
        tile.classList.add('no');
        // The alarm goes off: red backdrop and a robot joke at your expense. AutoMod is cross,
        // or, when it was one of its own look-alikes that caught you, plainly startled.
        wrap.classList.replace('scene-mint', 'scene-danger');
        bot.el.classList.remove('bump');
        bot.mood(FAKES.includes(kind) ? 'shock' : 'angry');
        bubble.textContent = failed === 1 ? AUTOMATIC : quips[(failed - 2) % quips.length];
        pulse(panel, 'shake');
        says(NAMES[kind]);
        bad(tile);
        gauge();
        return;
      }
      if (ticked[b]) return fx.sound('tick');
      ticked[b] = true;
      tile.classList.add('ok');
      if (todo().length) {
        fx.burst(tile, 'gold', 5);
        fx.sound('tick');
        return;
      }
      verified++;
      tally++;
      idx++;
      if (oopsUntil) {
        oopsUntil = 0;
        says();
      }
      // AutoMod beams and hops at every passed check.
      bot.mood('talk');
      beamUntil = t + BEAM;
      pulse(bot.el, 'bump');
      good(box);
      pulse(box, 'blip');
      // A cheer every third check, up by the robot where it hides nothing.
      if (score() >= 1000) bubble.textContent = 'Welcome, fellow human.';
      else if (verified % 3 === 0) {
        const cheer = CHEERS[(verified / 3 - 1) % CHEERS.length];
        bubble.textContent = cheer;
        fx.pop(bubble, cheer, 'gold');
      }
      gauge();
      deal(t);
    },
    tick(t) {
      // The beam settles into AutoMod's smile (its resting face, until the smile is drawn).
      if (beamUntil && t >= beamUntil) {
        beamUntil = 0;
        bot.mood('happy');
      }
      if (oopsUntil && t >= oopsUntil) {
        oopsUntil = 0;
        says();
      }
      if (!lockedUntil || t < lockedUntil) return;
      lockedUntil = 0;
      idx++;
      wrap.classList.replace('scene-danger', 'scene-mint');
      bot.mood('idle');
      deal(t);
    },
    score,
    hint: () => (lockedUntil ? null : todo()),
  };
};
