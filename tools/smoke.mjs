#!/usr/bin/env node
// End-to-end smoke test: every registered mini-game is played inside the real
// app (mock server, practice mode, auto-play bot), five per run.
//   npm run smoke            all games, then the shell checks
//   npm run smoke -- a b c   only these games
//   npm run smoke -- --shell only the shell checks
// Fails on any page error, console error, or a game the bot cannot score in.
// The shell checks are the cheap proofs that a run survives real life: leaving the app
// mid-round pauses it and a tap resumes it where it was; a server that does not answer never
// turns the game into a demo; a run that could not be saved is kept and can be sent again.
// The first-tap checks: an unplayed day opens straight on GET READY, a tap anywhere on a card
// counts, the retry card's pads and box work, and the menu keeps its build number and settings.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameIds } from './gen-registry.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 5300 + Math.floor(Math.random() * 400);
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const shellOnly = process.argv.includes('--shell');
const ids = shellOnly ? [] : wanted.length ? wanted : gameIds();
const shots = process.argv.includes('--shots');

const server = spawn(process.execPath, [path.join(root, 'dist/mock-server.cjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1200));

const { chromium } = require('playwright');
// Background pages must keep their full frame rate, or timing games fail for no real reason.
const browser = await chromium.launch({
  args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const chunks = [];
for (let i = 0; i < ids.length; i += 5) chunks.push(ids.slice(i, i + 5));
const problems = [];
const scores = {};

async function run(chunk, n) {
  // Pad short chunks so the lineup is exactly the games under test.
  const games = [...chunk, ...ids].slice(0, 5);
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).split('\n')[0]));
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
  await page.goto(`http://localhost:${port}/game.html?u=smoke${n}&menu=1&autoplay=1&games=${games.join(',')}`);
  await page.waitForTimeout(400);
  await page.keyboard.press('a'); // PRACTICE
  await page.waitForTimeout(250);
  await page.keyboard.press('s'); // RANDOM 5 (the lineup is forced by ?games=)
  if (shots) {
    // One mid-round screenshot per game, taken as each round is under way.
    for (let i = 0; i < 5; i++) {
      await page.waitForFunction((title) => document.getElementById('card')?.hidden && document.getElementById('hud-title')?.textContent === title, metaTitles[games[i]] ?? '', { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(3200);
      await page.screenshot({ path: path.join(root, 'dist', `smoke-${games[i]}.png`) });
    }
  }
  await page.waitForSelector('#final:not([hidden])', { timeout: 90000 }).catch(() => errs.push('run never reached the final screen'));
  const rows = await page.$$eval('#final-rounds li', (lis) => lis.map((li) => [li.querySelector('span')?.textContent, Number((li.querySelector('b')?.textContent ?? '0').replace(/,/g, ''))]));
  rows.forEach(([title, score], i) => {
    if (i >= chunk.length) return;
    scores[games[i]] = score;
    if (!(score > 0)) problems.push(`${games[i]} (${title}): the demo bot scored ${score} in the real engine`);
  });
  errs.forEach((e) => problems.push(`[${games.join(',')}] ${e}`));
  await page.close();
}

const metaTitles = {};
{
  const esbuild = await import('esbuild');
  const out = await esbuild.build({ entryPoints: [path.join(root, 'src/shared/catalog.gen.ts')], bundle: true, format: 'esm', write: false, logLevel: 'silent' });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
  for (const m of mod.CATALOG) metaTitles[m.id] = m.title;
}

// Three runs at a time keeps frame rates honest on a small machine.
for (let i = 0; i < chunks.length; i += 3) await Promise.all(chunks.slice(i, i + 3).map((c, k) => run(c, i + k)));

// ---------------------------------------------------------------- shell checks

const base = `http://localhost:${port}`;
const shellProblems = [];
const expect = (ok, what) => ok || shellProblems.push(what);
/** Makes the page believe it went to the background, or came back, the way a phone's web view reports it. */
const setHidden = (page, hidden) =>
  page.evaluate((v) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
const play = (page) =>
  page.evaluate(() => {
    const card = document.getElementById('card');
    const m = /scaleX\(([\d.]+)\)/.exec(document.querySelector('#timebar i')?.style.transform ?? '');
    return { card: card.hidden ? '' : `${card.className} ${card.textContent}`, left: m ? Number(m[1]) : -1, score: document.getElementById('hud-score').textContent };
  });
const rushRow = (page) =>
  page.evaluate(() => ({
    sub: document.querySelector('.choice[data-pad="1"] small').textContent,
    toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent,
    screen: ['menu', 'arcade', 'lobby', 'play', 'final'].find((id) => !document.getElementById(id).hidden),
  }));
async function fresh() {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  page.on('pageerror', (e) => shellProblems.push(`page error: ${String(e).split('\n')[0]}`));
  return page;
}

/** Leaving mid-round freezes a solo run; a tap gives a 3-2-1 and the same round carries on from the same moment. */
async function pauseCheck() {
  const page = await fresh();
  await page.goto(`${base}/game.html?u=smokepause&menu=1&games=servers`);
  await page.waitForTimeout(400);
  await page.keyboard.press('a'); // PRACTICE
  await page.waitForTimeout(250);
  await page.keyboard.press('s'); // RANDOM 5, a paced run: no bot
  await page.waitForSelector('#card.card-intro .ready.in', { timeout: 20000 });
  await page.keyboard.press('s'); // ready
  await page.waitForFunction(() => document.getElementById('card').hidden, null, { timeout: 5000 });
  for (const key of ['a', 's', 'd', 'a']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => (window.__scene = document.querySelector('#stage > *')));
  const before = await play(page);
  await setHidden(page, true);
  await page.waitForTimeout(2500);
  await setHidden(page, false);
  await page.waitForTimeout(700);
  const paused = await play(page);
  expect(/PAUSED.*TAP TO RESUME/.test(paused.card), `pause: no PAUSED sheet after returning (${paused.card})`);
  expect(Math.abs(paused.left - before.left) < 0.03 && paused.score === before.score, `pause: the clock or score moved while away (${JSON.stringify(before)} -> ${JSON.stringify(paused)})`);
  await page.keyboard.press('s'); // tap to resume
  await page.waitForTimeout(300);
  expect(/card-resume/.test((await play(page)).card), 'pause: the tap did not start the 3-2-1');
  await page.waitForFunction(() => document.getElementById('card').hidden, null, { timeout: 4000 }).catch(() => shellProblems.push('pause: the round never resumed'));
  const on = await play(page);
  const same = await page.evaluate(() => window.__scene === document.querySelector('#stage > *') && document.contains(window.__scene));
  expect(same, 'pause: the round was dealt again; it must be the same game carrying on');
  expect(Math.abs(on.left - before.left) < 0.06 && on.score === before.score, `pause: did not carry on where it stopped (${JSON.stringify(before)} -> ${JSON.stringify(on)})`);
  // No frame for a while and no word from the page. A slow phone can stall on its own, so:
  // under a second is just a slow frame; a longer stall gets a 3-2-1 that resumes by itself;
  // a gap of many seconds was the app being left, and waits for a tap.
  const stall = (ms) =>
    page.evaluate((ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end);
    }, ms);
  await stall(700);
  await page.waitForTimeout(150);
  expect((await play(page)).card === '', 'pause: a 0.7 s stall put a sheet over the round');
  const s0 = await play(page);
  await stall(1300);
  await page.waitForTimeout(150);
  const s1 = await play(page);
  expect(/card-resume/.test(s1.card) && Math.abs(s1.left - s0.left) < 0.04, `pause: a 1.3 s stall did not freeze the clock behind a 3-2-1 (${JSON.stringify(s0)} -> ${JSON.stringify(s1)})`);
  await page.waitForFunction(() => document.getElementById('card').hidden, null, { timeout: 4000 }).catch(() => shellProblems.push('pause: the 3-2-1 after a stall did not resume by itself'));
  await stall(5600);
  await page.waitForTimeout(300);
  expect(/PAUSED/.test((await play(page)).card), 'pause: a long frame gap with no visibility event did not pause the round');
  await page.close();
}

/** A server that does not answer: the Rush row says so and retries; practice works; it is never a demo. */
async function connectCheck() {
  const page = await fresh();
  let down = true;
  await page.route('**/api/init', (r) => (down ? r.abort() : r.continue()));
  await page.goto(`${base}/game.html?u=smokeconnect&menu=1`);
  await page.waitForTimeout(150);
  expect(/^CONNECTING/.test((await rushRow(page)).sub), 'connect: the Rush row does not say CONNECTING while the day is on its way');
  await page.waitForFunction(() => /CAN.T CONNECT · TAP TO RETRY/.test(document.querySelector('.choice[data-pad="1"] small').textContent), null, { timeout: 8000 }).catch(() => shellProblems.push('connect: never said CAN’T CONNECT · TAP TO RETRY'));
  expect((await rushRow(page)).toast === '', 'connect: a server that did not answer turned the game into a demo');
  await page.keyboard.press('a'); // PRACTICE still opens
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => [...document.querySelectorAll('.choice b')].some((b) => b.textContent === 'RANDOM FIVE')), 'connect: practice is not usable without the server');
  await page.keyboard.press('a'); // BACK
  await page.waitForTimeout(200);
  expect(!(await page.evaluate(() => /reddit|snoo/i.test(document.body.innerText))), 'connect: a forbidden word is on screen');
  down = false;
  await page.keyboard.press('s'); // tap to retry: the run starts as soon as the day arrives
  await page.waitForFunction(() => !document.getElementById('play').hidden, null, { timeout: 6000 }).catch(() => shellProblems.push('connect: the retry tap did not start today’s Rush once the server answered'));
  await page.close();
}

/** A finished run the server never got: kept on the device, shown as not saved, sent again on a tap. */
async function saveCheck() {
  const page = await fresh();
  const name = `smokesave${port}`;
  const day = new Date().toISOString().slice(0, 10);
  let down = true;
  await page.route('**/api/submit', (r) => (down ? r.abort() : r.continue()));
  await page.goto(`${base}/splash.html`);
  await page.evaluate((run) => localStorage.setItem('km_pending', JSON.stringify(run)), { day, rounds: [500, 400, 300, 200, 100], name });
  await page.goto(`${base}/game.html?u=${name}`);
  await page.waitForFunction(() => !document.getElementById('final').hidden, null, { timeout: 6000 }).catch(() => shellProblems.push('save: a run left on the device did not come back as the result card'));
  await page.waitForSelector('#final-badges .save-retry', { timeout: 8000 }).catch(() => shellProblems.push('save: a failed save did not offer NOT SAVED · TAP TO RETRY'));
  expect(await page.evaluate(() => !!localStorage.getItem('km_pending')), 'save: the unsaved run was thrown away');
  down = false;
  await page.click('#final-badges .save-retry').catch(() => {});
  await page.waitForFunction(() => document.getElementById('final-board-title').textContent === 'Leaderboard' && !document.querySelector('#final-badges .save-retry'), null, { timeout: 8000 }).catch(() => shellProblems.push('save: the retry tap did not save the run'));
  const saved = await page.evaluate(() => fetch('/api/init').then((r) => r.json()));
  expect(saved.myRun?.total === 1500, `save: the server does not have the run (${JSON.stringify(saved.myRun)})`);
  expect(await page.evaluate(() => localStorage.getItem('km_pending') === null), 'save: the saved run is still marked as pending');
  await page.close();
}

/** Clicks the middle of the arena: a tap on whatever card is up, not on a pad. */
const tapArena = async (page) => {
  const box = await page.locator('#arena').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};
const pads = (page) => page.$$eval('#pads .pad span', (s) => s.map((x) => x.textContent).join('|'));

/** An unplayed day opens on GET READY; taps anywhere start it, finish the shout and start the round. */
async function straightInCheck() {
  const page = await fresh();
  await page.goto(`${base}/game.html?u=smokefirst${port}`);
  await page.waitForSelector('#card.card-start', { timeout: 6000 }).catch(() => shellProblems.push('straight in: an unplayed day did not open on GET READY'));
  expect((await pads(page)) === 'GO!|GO!|GO!', `straight in: the pads do not all read GO! (${await pads(page)})`);
  expect(await page.evaluate(() => document.getElementById('menu').hidden), 'straight in: the menu is showing under GET READY');
  // The rivals are drawn cast (the regulars) or neutral NPC heads on a plate: never an old blob face.
  expect(await page.evaluate(() => [...document.querySelectorAll('#card .vs-cell .av')].every((a) => a.querySelector('.actor.drawn, .actor.automod'))), 'cast: a GET READY rival is not drawn with the cast');
  expect(await page.evaluate(() => /RACING THE REGULARS|RACING TODAY|YOU ARE RACING/.test(document.getElementById('card').textContent)), 'cast: GET READY does not say who is being raced');
  // The MENU link leaves without starting anything; RUSH from the menu starts at once.
  await page.click('#card .menu-link');
  await page.waitForTimeout(200);
  expect(!(await page.evaluate(() => document.getElementById('menu').hidden)), 'straight in: the MENU link did not lead to the menu');
  expect(await page.evaluate(() => /^build \d+/.test(document.getElementById('build').textContent) && !/build/.test(document.getElementById('menu-day').textContent)), 'menu: the build number is not in its corner (or is still in the headline)');
  expect(await page.evaluate(() => document.getElementById('settings-panel').hidden), 'menu: the settings are not behind the gear');
  expect(await page.evaluate(() => [...document.querySelectorAll('.choice')].map((c) => c.dataset.pad).join('') === '012'), 'menu: the rows are not in pad order');
  expect(await page.evaluate(() => document.querySelectorAll('#menu .cast-row .actor').length === 8), 'menu: the cast is not standing at its foot');
  await page.close();

  const run = await fresh();
  await run.goto(`${base}/game.html?u=smokefirst${port}b`);
  await run.waitForSelector('#card.card-start', { timeout: 6000 });
  await tapArena(run);
  await run.waitForSelector('#card.card-count:not(.card-start)', { timeout: 1000 }).catch(() => shellProblems.push('straight in: a tap on GET READY did not start the 3-2-1'));
  const raceUp = await run.evaluate(() => document.querySelectorAll('#race .racer').length);
  expect(raceUp > 1, 'straight in: the race strip is not up during the countdown');
  const top0 = (await run.locator('#arena').boundingBox()).y;
  await run.waitForSelector('#card.card-intro', { timeout: 2500 }).catch(() => shellProblems.push('straight in: the 3-2-1 did not end in about 1.5 s'));
  await run.waitForTimeout(500);
  await tapArena(run); // during the shout
  await run.waitForTimeout(150);
  expect(await run.evaluate(() => [...document.querySelectorAll('#card .shout span')].every((s) => s.classList.contains('in')) && document.querySelector('#card .how').classList.contains('in')), 'tap anywhere: a tap during the shout did not finish the words');
  expect(await run.evaluate(() => /TAP TO START/.test(document.getElementById('card').textContent)), 'title card: the prompt does not say TAP TO START');
  expect(await run.evaluate(() => !!document.querySelector('#card .card-foot .star .actor')), 'title card: the game\u2019s star is not standing on it');
  expect(await run.evaluate(() => !!document.querySelector('#race .racer .av .actor')), 'race strip: the faces are not drawn with the cast');
  // A second tap straight after the one that finished the shout is ignored (time to read).
  await tapArena(run);
  await run.waitForTimeout(150);
  expect(!(await run.evaluate(() => document.getElementById('card').hidden)), 'tap anywhere: a double tap skipped the how-to unread');
  await run.waitForTimeout(400);
  await tapArena(run); // go
  await run.waitForFunction(() => document.getElementById('card').hidden, null, { timeout: 1500 }).catch(() => shellProblems.push('tap anywhere: a tap on the title card did not start the round'));
  const top1 = (await run.locator('#arena').boundingBox()).y;
  expect(Math.abs(top1 - top0) < 1, `straight in: the arena jumped at the first GO (${top0} -> ${top1})`);
  await run.close();
}

/** The retry card: KEEP <score> on red, RETRY on the others and on the blinking box; the next card has the game's own pads; a tap skips a result card. */
async function retryCheck() {
  const open = async (u) => {
    const page = await fresh();
    await page.goto(`${base}/game.html?u=${u}&menu=1&games=modmail`);
    await page.waitForTimeout(400);
    await page.keyboard.press('a'); // PRACTICE
    await page.waitForTimeout(250);
    await page.keyboard.press('s'); // RANDOM 5
    await page.waitForSelector('#card.card-intro .ready.in', { timeout: 20000 });
    await page.keyboard.press('s'); // ready, then no input at all
    await page.waitForSelector('#card.card-retry', { timeout: 20000 }).catch(() => shellProblems.push('retry: a round with no input did not offer the free retry'));
    // A thumb still mashing as the card lands does not KEEP the score by accident.
    await page.keyboard.press('a');
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => !!document.querySelector('#card.card-retry')), 'retry: a tap the moment the card landed was taken as KEEP');
    await page.waitForTimeout(600);
    return page;
  };
  const a = await open(`smokeretry${port}`);
  expect(/^KEEP \d+\|RETRY\|RETRY$/.test(await pads(a)), `retry: the pads are not KEEP <score> / RETRY / RETRY (${await pads(a)})`);
  expect(/Free do-over/.test(await a.evaluate(() => document.getElementById('card').textContent)), 'retry: the card does not say Free do-over.');
  expect(await a.evaluate(() => !!document.querySelector('#card.card-retry .star .actor.modbear')), 'retry: the game\u2019s star is not on the retry card');
  await a.click('#card .ready');
  await a.waitForSelector('#card.card-intro', { timeout: 2000 }).catch(() => shellProblems.push('retry: tapping the blinking box did not retry'));
  await a.close();
  const b = await open(`smokekeep${port}`);
  await b.keyboard.press('a'); // KEEP
  await b.waitForTimeout(200);
  expect((await pads(b)) === 'TYPE|SEND|TYPE', `retry: after KEEP the pads still say ${await pads(b)}`);
  await b.waitForTimeout(1100); // the verdict is in
  expect(await b.evaluate(() => !!document.querySelector('#card.card-result .judge .actor.op')), 'result: OP is not reacting on the result card');
  const t0 = Date.now();
  await tapArena(b);
  await b.waitForSelector('#card.card-intro', { timeout: 2500 }).catch(() => shellProblems.push('result: a tap after the verdict did not skip the result card'));
  expect(Date.now() - t0 < 1500, 'result: the skip took as long as the card');
  await b.close();
}

const shell = shellOnly || !wanted.length;
if (shell) {
  for (const check of [pauseCheck, connectCheck, saveCheck, straightInCheck, retryCheck]) await check().catch((err) => shellProblems.push(`${check.name}: ${String(err).split('\n')[0]}`));
  problems.push(...shellProblems.map((p) => `[shell] ${p}`));
}

await browser.close();
server.kill();
const list = Object.entries(scores).map(([id, s]) => `${id}:${s}`).join('  ');
console.log(list);
console.log(problems.length ? `\nPROBLEMS\n${problems.map((p) => ` - ${p}`).join('\n')}` : `\nsmoke: ${ids.length} games played end to end${shell ? ', pause, connection, save, straight-in and retry checks passed' : ''}, no errors`);
process.exit(problems.length ? 1 : 0);
