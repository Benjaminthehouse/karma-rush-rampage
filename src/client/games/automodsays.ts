import './automodsays.css';
import { actor, COLOR, COLOR_NAME, clamp1000, defineSprite, h, padDots, pick, pulse, randBtn, setSprite, sprite, type GameFactory } from './common';

// The real AutoModerator is the shared cast's robot (kit/cast.ts). The impostors are
// costumes only this game needs.
// Impostor one: a troll in a cardboard-box AutoMod costume. The horns give it away.
defineSprite('automodsays-troll', `
.kk..........kk.
.krk........krk.
..krk......krk..
..kkkkkkkkkkkk..
.knnnnnnnnnnnnk.
.knnnnnnnnnnnnk.
.knnkknnnnkknnk.
.knnkknnnnkknnk.
.knnnnnnnnnnnnk.
.knnnkkkkkknnnk.
.knnnnnnnnnnnnk.
.kNnnnnnnnnnnNk.
..kkkkkkkkkkkk..
..kgggggggggGk..
..kggGggggGggk..
..kkkkkkkkkkkk..`);
// Impostor two: a regular user in a tin-foil antenna and a stuck-on moustache.
defineSprite('automodsays-stache', `
....kk....kk....
....kd....dk....
.....kd..dk.....
...kkkkkkkkkk...
..kssssssssssk..
.kssssssssssssk.
.ksskksssskksssk
.ksskksssskksssk
.kssssssssssssk.
.kskkkkkkkkkksk.
.kskk.kkkk.kksk.
.kssssssssssssk.
..kkkkkkkkkkkk..
..kpppppppppPk..
..kpPpppppPppk..
..kkkkkkkkkkkk..`);

const FAKES = ['AutoMaud', 'OttoMod', 'AutoMob', 'Aut0Mod', 'AutoModd', 'NotAMod', 'AutoToad', 'AutoMood'];
// The cardboard box gives itself away; the moustache is the real robot's own head, so it
// only turns up once the player has met the box (from the third round).
const LOOKS_EASY = ['automodsays-troll'] as const;
const LOOKS = ['automodsays-troll', 'automodsays-stache'] as const;
const PX = 0.56; // one art pixel, in em: the speaker is about 9em wide (the CSS grows it on tall stages)

type Face = 'idle' | 'talk' | 'happy' | 'angry' | 'shock';

export const create: GameFactory = ({ root, rng, level, sub, good, bad, fx }) => {
  const par = 10 + level;
  const ignoreMs = 600 - level * 50; // how long an impostor lingers before leaving
  const looks = level < 2 ? LOOKS_EASY : LOOKS;
  let lastFake = true;
  const prompts = Array.from({ length: 60 }, () => {
    // Never two impostors in a row, so the round keeps moving.
    const fake = !lastFake && rng() < 0.38;
    lastFake = fake;
    return { fake, btn: randBtn(rng), name: fake ? pick(rng, FAKES) : 'AutoModerator', look: pick(rng, looks) };
  });
  let idx = 0;
  let shownAt = 0;
  let obeyed = 0;
  let wrong = 0;
  let met = false;
  // An impostor that has just left still counts for a moment: nobody reads a new order
  // that fast, so a wrong press in this window was aimed at the impostor.
  let armedUntil = 0;
  let frame = '';
  // AutoMod's reaction to the last thing the player did, held for a moment over the talking.
  let react: Face = 'idle';
  let reactUntil = 0;

  // The scene: the mod office. Whoever is giving the order stands at the podium and
  // says it in a speech bubble; the nameplate on the podium says who they claim to be.
  // The community's rules hang on the wall, with a box ticked for every order obeyed.
  const wrap = h('div', 'g-automodsays scene-office');
  const rules = h('div', 'rules');
  const head = h('div', 'head', `r/${sub} RULES`);
  const rule = h('div', 'rule', '1. OBEY AUTOMOD');
  const boxes = h('div', 'boxes');
  const ticks = Array.from({ length: par }, () => boxes.appendChild(h('i', 'box')));
  rules.append(head, rule, boxes);
  const bubble = h('div', 'bubble');
  const order = h('div', 'order');
  const dots = h('span', 'which');
  bubble.append(order, dots);
  const stage = h('div', 'stage');
  // The speaker spot holds the real robot and a costume; one of them is shown.
  const speaker = h('div', 'speaker');
  const bot = actor('automod', { px: PX });
  const costume = sprite('automodsays-troll', { px: PX }, 'costume');
  speaker.append(bot.el, costume);
  const podium = h('div', 'podium');
  const plate = h('div', 'plate');
  const shield = sprite('shield', { tone: 'green', px: 0.27 }, 'badge');
  const name = h('span', 'name');
  plate.append(shield, name);
  podium.append(plate);
  // The bubble sits right on top of whoever is talking, its tail touching their head, so
  // the order and the face that gives it are read in one look. Verdicts float up from
  // above the bubble, clear of the next order.
  const stamp = h('i', 'stamp');
  const talk = h('div', 'talk');
  talk.append(stamp, bubble);
  stage.append(talk, speaker, podium);
  wrap.append(rules, stage);
  root.append(wrap);

  // The robot's mouth moves for the first moments of each order, unless it is reacting.
  const look = (p: (typeof prompts)[number], t: number): string => {
    if (p.fake) return p.look;
    if (t < reactUntil) return react;
    return Math.floor(t / 140) % 2 && t - shownAt < 700 ? 'talk' : 'idle';
  };

  function draw(t: number) {
    const p = prompts[idx % prompts.length];
    const f = look(p, t);
    if (f === frame) return;
    frame = f;
    if (p.fake) setSprite(costume, f, { px: PX });
    else bot.mood(f as Face);
  }

  function feel(f: Face, t: number, ms: number) {
    react = f;
    reactUntil = t + ms;
  }

  function tally(t: number) {
    const net = Math.max(0, obeyed - wrong);
    ticks.forEach((b, i) => b.classList.toggle('on', i < net));
    if (!met && net >= par) {
      // Every box ticked: the rules are enforced.
      met = true;
      rules.classList.add('met');
      pulse(rules, 'bump');
      fx.burst(rules, 'gold', 18);
      fx.sound('coin');
      feel('happy', t, 500);
    }
  }

  function show(t: number) {
    const p = prompts[idx % prompts.length];
    shownAt = t;
    wrap.classList.toggle('fake', p.fake);
    speaker.classList.toggle('fake', p.fake);
    name.textContent = p.name;
    order.innerHTML = `Press <b class="t-${COLOR[p.btn]}">${COLOR_NAME[p.btn]}</b>`;
    dots.replaceChildren(padDots(p.btn));
    pulse(bubble, 'pop-in');
    pulse(speaker, 'bump');
    frame = '';
    draw(t);
  }
  show(0);
  tally(0);

  return {
    press(b, t) {
      const p = prompts[idx % prompts.length];
      const late = t < armedUntil;
      if (late) armedUntil = 0;
      if (late && b !== p.btn) {
        // Fell for the impostor a beat too late: say so, and keep the real order on screen.
        wrong++;
        bad(stamp, 'IMPOSTOR!');
        feel('shock', t, 300);
        frame = '';
        draw(t);
        tally(t);
        return;
      }
      if (p.fake) {
        // The real robot is next on stage, and it saw that.
        wrong++;
        bad(stamp, 'IMPOSTOR!');
        feel('shock', t, 300);
      } else if (b === p.btn) {
        obeyed++;
        good(stamp);
        if (obeyed % 5 === 0) feel('happy', t, 400);
      } else {
        wrong++;
        bad(stamp, 'WRONG COLOUR');
        feel('angry', t, 400);
      }
      idx++;
      show(t);
      // show() bumps the speaker for every new order; a fall for an impostor shakes it instead.
      if (p.fake) pulse(speaker, 'shake');
      tally(t);
    },
    tick(t) {
      if (armedUntil && t >= armedUntil) {
        armedUntil = 0;
        fx.pop(stamp, 'IGNORED', 'green');
      }
      if (prompts[idx % prompts.length].fake && t - shownAt >= ignoreMs) {
        // The impostor gives up and shuffles off.
        fx.poof(speaker);
        fx.sound('whoosh');
        armedUntil = t + 200;
        idx++;
        show(t);
      }
      draw(t);
    },
    score: () => clamp1000((1000 * (obeyed - wrong)) / par),
    hint() {
      const p = prompts[idx % prompts.length];
      return p.fake ? null : p.btn;
    },
  };
};
