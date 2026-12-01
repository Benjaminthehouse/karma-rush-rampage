import './fridaydeploy.css';
import { actor, COLOR, comment, dealer, defineSprite, h, padDots, pulse, randBtn, ratio, sprite, type GameFactory } from './common';

// A shipped rocket for the desk pile and the DEPLOY button, drawn at the Dev's pixel size
// (the shared rocket shrunk that small has pixels a third the size of the Dev's).
defineSprite('fridaydeploy-rocket', `
....k....
...kLk...
..kLAak..
..kwwdk..
.kwwcwdk.
.kwwcwdk.
.kwwwwdk.
kAkwwdkAk
kAkwwdkAk
kAakkkaAk
kkk.k.kkk`);

// The twinkle on a tempting DEPLOY button.
defineSprite('fridaydeploy-glint', `
.....k.....
....kyk....
....kyk....
...kyWyk...
.kkyWWWykk.
kyyWWWWWyyk
.kkyWWWykk.
...kyWyk...
....kyk....
....kyk....
.....k.....`);

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'];
const GO = [
  'tests are green (mostly)',
  'LGTM, did not read',
  'works on my machine',
  'vibecoded, zero bugs',
  'approved by the intern',
  'rollback plan: vibes',
  'CI passed on retry 4',
  '1 file changed, +9,412',
  'reviewer is on holiday',
];
const BAIT = [
  'one-line change, 4:59 PM',
  'it is just a config tweak',
  'what could go wrong?',
  'nobody will even notice',
  'one last fix, then home',
  'guess who is on call? you',
  'everyone else went home',
  'the AI said it is fine',
];
const FEELS = ['(feels like a Friday)', '(basically Friday)', '(Friday eve!)'];
const HOTFIX = ['(it is only a hotfix)', '(hotfix, totally safe)', '(the boss says ship it)'];
const SAFE = ['READ-ONLY FRIDAY, OBSERVED', 'LOG OFF. TOUCH GRASS.', 'IT CAN WAIT.', 'MONDAY PROBLEM.', 'LAPTOP CLOSED.', 'WEEKEND SAVED.'];
// The top comment under the outage, from whoever got paged.
const OUTAGE = ['on a FRIDAY?', 'enjoy your weekend', 'the pager knows where you live', 'the rollback failed too', 'status page: also down', 'see you on Saturday'];
const DOWN = 650; // ms prod stays down (and your hands stay off) after a Friday deploy
const GRACE = 150; // ms a fresh page ignores presses: nobody reads that fast, so it was a double tap
const NAG = 1400; // ms a weekday page waits before it asks out loud
const PILE = 18; // rockets the desk holds: three rows, so the desk never grows mid-round

export const create: GameFactory = ({ root, rng, level, duration, good, bad, fx }) => {
  // A Friday page tempts for longer than a reflex takes, then leaves on its own.
  const linger = 650 - level * 15;
  const weekday = dealer(rng, DAYS);
  const go = dealer(rng, GO);
  const bait = dealer(rng, BAIT);
  const feels = dealer(rng, FEELS);
  const hotfix = dealer(rng, HOTFIX);
  let lastFriday = true;
  let lastDay = '';
  let lastBtn = -1;
  const pages = Array.from({ length: 80 }, (_, i) => {
    // Never two Fridays in a row, so the round keeps moving. In a run's first round the second
    // page is always a Friday, so both halves of the rule have shown inside two seconds.
    const friday = level === 0 && i < 2 ? i === 1 : !lastFriday && rng() < (level >= 3 ? 0.4 : 0.3);
    lastFriday = friday;
    // From level 2 the sparkle stops being a tell: a calm Friday hotfix, a tempting Thursday.
    const decoy = level >= 2 && rng() < 0.3 && (friday || lastDay !== 'THURSDAY');
    // No day and no colour twice running, so a new page always looks new.
    let day = friday ? 'FRIDAY' : decoy ? 'THURSDAY' : weekday();
    if (day === lastDay) day = weekday();
    lastDay = day;
    let btn = randBtn(rng);
    while (btn === lastBtn) btn = randBtn(rng);
    lastBtn = btn;
    const cap = (decoy ? (friday ? hotfix : feels) : friday ? bait : go)();
    return { friday, btn, day, cap, shiny: friday !== decoy };
  });
  // Par is a quick, clean run through these very pages, so a week full of Fridays is not a worse week.
  const pace = 380 - level * 15;
  let par = 0;
  for (let i = 0, at = 0; at < duration; i++) {
    at += pages[i % pages.length].friday ? linger : pace;
    if (!pages[i % pages.length].friday && at <= duration) par++;
  }
  let idx = -1; // flip() turns to the next page
  let shownAt = 0;
  let nagged = false;
  let downAt = 0;
  let downUntil = 0;
  let deploys = 0;
  let dodged = 0;
  let outages = 0;

  // The scene: a tear-off calendar on the office wall. On the desk under it sit you (the Dev),
  // the rockets you have shipped, and the prod server. A deploy launches from the pile and
  // climbs behind the calendar, so nothing ever covers the page you are reading.
  const wrap = h('div', 'g-fridaydeploy scene-office');
  const cal = h('div', 'cal');
  const sheet = h('div', 'sheet');
  const day = h('div', 'day');
  const word = h('b');
  day.append(word);
  const cap = h('div', 'cap');
  const btn = h('div', 'btn');
  const which = h('span', 'which');
  btn.append(sprite('fridaydeploy-rocket', { px: 0.08 }), h('span', '', 'DEPLOY'), which, sprite('fridaydeploy-glint', { px: 0.093 }, 'glint'), sprite('fridaydeploy-glint', { px: 0.093 }, 'glint'));
  sheet.append(h('div', 'head', 'TODAY IS'), day, cap, btn);
  // PROD IS DOWN: covers the page while the stage burns, with the top comment from on-call.
  const outage = h('div', 'outage');
  const alarm = h('b', '', 'PROD IS DOWN');
  const lost = h('em');
  const reply = comment({ user: 'on_call', text: '', avatar: sprite('phone', { px: 0.2 }, 'pager') });
  reply.who.append(' · top comment');
  outage.append(alarm, lost, reply.el);
  cal.append(sheet, outage);
  const desk = h('div', 'desk');
  const dev = actor('dev', { px: 0.36 });
  const shipped = h('div', 'shipped');
  const pile = h('div', 'pile');
  const note = h('div', 'note');
  const rocket = sprite('rocket', { px: 0.3 }, 'rocket');
  const puff = h('i', 'puff');
  shipped.append(pile, note, rocket, puff);
  const server = h('div', 'server');
  server.append(sprite('flame1', { px: 0.26 }, 'fire'), sprite('server', { px: 0.25 }));
  const say = h('i', 'say');
  desk.append(dev.el, shipped, server, say);
  wrap.append(cal, desk);
  root.append(wrap);

  const page = () => pages[idx % pages.length];

  function tally() {
    // One little rocket on the desk for every deploy that is still live.
    while (pile.childElementCount < Math.min(deploys, PILE)) pile.append(sprite('fridaydeploy-rocket', { px: 0.11 }));
    while (pile.childElementCount > deploys) pile.lastElementChild?.remove();
    note.textContent = `${deploys} shipped`;
  }

  function flip(t: number) {
    idx++;
    shownAt = t;
    nagged = false;
    const p = page();
    wrap.className = 'g-fridaydeploy scene-office';
    word.textContent = p.day;
    word.style.setProperty('--n', String(p.day.length));
    cap.textContent = p.cap;
    btn.className = `btn c-${COLOR[p.btn]}${p.shiny ? ' shiny' : ''}`;
    which.replaceChildren(padDots(p.btn));
    pulse(sheet, 'pop-in');
    tally();
  }
  flip(-GRACE); // the first page is live from the first frame

  /** The Friday page leaves on its own: that is the win. */
  function dodge(t: number) {
    dev.mood('cool');
    pulse(dev.el, 'bump');
    fx.pop(say, SAFE[dodged++ % SAFE.length], 'green');
    fx.sound('ding');
    flip(t);
  }

  return {
    press(b, t) {
      if (downUntil) {
        // Prod is still down: mashing only rattles the notice.
        pulse(alarm, 'bump');
        fx.sound('tick');
        return;
      }
      const p = page();
      if (p.friday && t - shownAt >= linger) return dodge(t); // it was already leaving
      if (t - shownAt < GRACE) return;
      if (p.friday) {
        lost.textContent = `-${Math.min(2, deploys)} ROLLED BACK`;
        deploys = Math.max(0, deploys - 2);
        downAt = t;
        downUntil = t + DOWN;
        reply.text.textContent = OUTAGE[outages++ % OUTAGE.length];
        wrap.className = 'g-fridaydeploy scene-danger';
        dev.mood('shock');
        pulse(dev.el, 'bump');
        fx.poof(pile);
        tally();
        bad(pile);
        fx.flash('red');
        fx.sound('power');
        return;
      }
      if (b !== p.btn) {
        deploys = Math.max(0, deploys - 1);
        dev.mood('shock');
        pulse(dev.el, 'bump');
        tally();
        pulse(cal, 'shake');
        bad(btn, 'WRONG BUTTON');
        return;
      }
      deploys++;
      dev.mood('happy');
      pulse(dev.el, 'bump');
      pulse(rocket, 'fly');
      fx.poof(puff);
      good(pile);
      fx.sound('whoosh');
      if (deploys % 5 === 0) {
        fx.pop(note, `${deploys} SHIPPED!`, 'gold');
        fx.burst(pile, 'gold', 16);
        fx.sound('coin');
      }
      flip(t);
    },
    tick(t) {
      if (downUntil) {
        // The Dev sees it go down, then starts sweating.
        if (t - downAt >= 300) dev.mood('sad');
        if (t < downUntil) return;
        downUntil = 0;
        flip(t);
      } else if (page().friday) {
        if (t - shownAt >= linger) dodge(t);
      } else if (!nagged && t - shownAt >= NAG) {
        // Nothing ships itself: a weekday page waits, and after a while it says so.
        nagged = true;
        pulse(day, 'bump');
        fx.pop(btn, 'SHIP IT!', 'white');
        fx.sound('tick');
      }
    },
    score: () => ratio(deploys, par),
    hint: () => (downUntil || page().friday ? null : page().btn),
  };
};
