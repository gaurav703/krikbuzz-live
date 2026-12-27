// Browser checks for the running app, locally or on the public URL:
//   TEST_BASE_URL=https://example.up.railway.app npm run test:e2e
// Uses installed Chrome. Set BROWSER_PATH for another Chromium browser.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const screenshots = new URL('../../test-results/', import.meta.url);
const axeSource = await readFile(new URL(import.meta.resolve('axe-core/axe.min.js')), 'utf8');
let browser;

before(async () => {
  await mkdir(screenshots, { recursive: true });
  const executablePath = process.env.BROWSER_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
});
after(() => browser?.close());

// Every context is a clean, incognito-like profile.
async function open(t, options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return { context, page, errors };
}

// Allows for the one-minute break after a match.
const nextBalls = { timeout: 75000 };

const live = (page) => page.locator('.live-status[data-connection="live"]').waitFor();

const tab = (page, name) => page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name, exact: true }).click();

async function signUp(page) {
  await page.goto(`${base}/#signup`);
  await page.getByLabel('Name').fill('Browser check');
  await page.getByLabel('Email').fill(`e2e-${randomUUID()}@example.test`);
  await page.getByLabel('Password').fill(randomUUID());
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: 'Account', exact: true }).waitFor();
}

async function audit(page, label) {
  // evaluate() rather than a script tag, so a content security policy can't block it.
  await page.evaluate(axeSource);
  const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
  assert.deepEqual(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(', ')}`), [], label);
}

test('guest and signed-in pages pass the accessibility audit and fit small screens', { timeout: 90000 }, async (t) => {
  const { page, errors } = await open(t);
  await page.goto(base);
  await live(page);
  await page.locator('.delivery-list li').first().waitFor();
  async function check(screens, label) {
    for (const screen of screens) {
      await page.evaluate((hash) => { location.hash = hash; }, screen);
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        // Crossing the desktop breakpoint swaps some controls, so let React finish first.
        await page.waitForTimeout(150);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal scroll on ${screen} at ${width}px`);
        if (width === 390 || width === 1280) {
          await page.waitForTimeout(300);
          await audit(page, `${label} ${screen} at ${width}px`);
          await page.screenshot({ path: fileURLToPath(new URL(`${label}-${screen}-${width}.png`, screenshots)) });
        }
        const small = await page.locator('button:visible, input:visible, nav a:visible, .button:visible').evaluateAll((items) => items
          .filter((item) => item.getBoundingClientRect().height < 43.5).map((item) => item.textContent || item.tagName));
        assert.deepEqual(small, [], `Tap targets under 44px on ${screen} at ${width}px`);
      }
    }
  }
  await check(['match', 'predict', 'chat', 'ask', 'signup', 'login', 'alerts'], 'guest');
  await signUp(page);
  await check(['match', 'predict', 'chat', 'ask', 'account'], 'fan');
  assert.deepEqual(errors, []);
});

test('keyboard alone can sign up, predict and ask', { timeout: 60000 }, async (t) => {
  const { page } = await open(t);
  await page.goto(base);
  await live(page);
  const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  async function tabTo(pattern) {
    for (let press = 0; press < 40; press++) {
      await page.keyboard.press('Tab');
      if (pattern.test(await page.evaluate(() => {
        const element = document.activeElement;
        return element?.labels?.[0]?.textContent || element?.textContent || '';
      }))) return;
    }
    assert.fail(`Could not tab to ${pattern}`);
  }
  await tabTo(/^Log in$/);
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Log in' }).waitFor();
  await tabTo(/^Create account$/);
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Create your account' }).waitFor();
  await tabTo(/^Name$/);
  await page.keyboard.type('Browser check');
  await page.keyboard.press('Tab');
  await page.keyboard.type(`e2e-${randomUUID()}@example.test`);
  await page.keyboard.press('Tab');
  await page.keyboard.type(randomUUID());
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Leaderboard' }).waitFor();
  // Signing in opens predictions and moves focus there.
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Predict');

  await page.getByRole('group', { name: /Runs in over/ }).getByRole('button', { name: '6–10' }).and(page.locator(':enabled')).waitFor();
  await tabTo(/^6–10/);
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  assert.notEqual(outline, 'none', 'Focus is not visible');
  await page.keyboard.press('Enter');
  await page.getByText('You picked').waitFor();
  assert.match(await focused(), /^You picked 6–10 runs/);

  // The tabs come before the screen, so go back to them.
  for (let press = 0; press < 40 && await focused() !== 'Ask'; press++) await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(), 'Ask');
  await page.keyboard.press('Enter');
  // Tabbing starts faster than a person could, so let the screen appear first.
  await page.getByRole('button', { name: 'Who is the top scorer?' }).waitFor();
  await tabTo(/^Who is the top scorer\?$/);
  await page.keyboard.press('Enter');
  await page.locator('.answer').waitFor();
  assert.match(await page.locator('.answer').innerText(), /in this match/);
  assert.equal(await focused(), 'Who is the top scorer?');
});

const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;
test('an admin runs the match while a fan watches', { skip: (!adminEmail || !adminPassword) && 'Set ADMIN_EMAIL and ADMIN_PASSWORD to run', timeout: 150000 }, async (t) => {
  const { page: fan } = await open(t);
  await fan.goto(base);
  await live(fan);
  assert.equal(await fan.getByRole('link', { name: 'Admin', exact: true }).count(), 0, 'Fans must not see the admin tab');

  const { page, errors } = await open(t);
  await page.goto(`${base}/#admin`);
  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Password').fill(adminPassword);
  await page.keyboard.press('Enter');
  const manual = page.getByRole('button', { name: 'Manual', exact: true });
  const automatic = page.getByRole('button', { name: 'Automatic', exact: true });
  await manual.waitFor();
  assert.equal(await page.getByRole('link', { name: 'Predict', exact: true }).count(), 0);
  // Leave the shared match automatic, even if a check fails and the page has closed.
  const { token } = await page.evaluate(() => JSON.parse(sessionStorage.getItem('krikbuzz-session')));
  const reset = () => fetch(`${base}/api/matches/demo/control`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ mode: 'automatic', intervalSeconds: 2 }),
  });
  t.after(async () => assert.equal((await reset()).status, 200));
  assert.equal((await reset()).status, 200);

  async function check(label) {
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal scroll on ${label} at ${width}px`);
      const small = await page.locator('button:visible, nav a:visible, .button:visible').evaluateAll((items) => items.filter((item) => item.getBoundingClientRect().height < 43.5).map((item) => item.textContent));
      assert.deepEqual(small, [], `Tap targets under 44px on ${label} at ${width}px`);
      if (width === 390 || width === 1280) {
        await page.waitForTimeout(300);
        await audit(page, `${label} at ${width}px`);
        await page.screenshot({ path: fileURLToPath(new URL(`admin-${label}-${width}.png`, screenshots)) });
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  const other = await page.context().newPage();
  await other.goto(base);
  await live(other);
  await other.getByRole('link', { name: 'Log in', exact: true }).waitFor();
  await other.close();
  const five = page.getByRole('button', { name: '5 sec', exact: true });
  await five.click();
  await page.getByText('An over takes about 30 seconds.').waitFor();
  assert.equal(await five.getAttribute('aria-pressed'), 'true');
  await check('automatic');

  await manual.click();
  await page.getByText('The match waits for you', { exact: false }).waitFor();
  await page.waitForTimeout(500);
  const newest = async () => Number(await fan.locator('.delivery-list li').first().getAttribute('data-seq'));
  const paused = await newest();
  await fan.waitForTimeout(12000);
  assert.equal(await newest(), paused, 'The match bowled by itself in manual mode');
  assert.equal(await fan.locator('.live-status').innerText(), 'Live', 'A quiet match must not look offline');
  await fan.reload();
  await live(fan);

  // A single tap on a result must not bowl it.
  await page.getByRole('button', { name: 'Six', exact: true }).click();
  await page.waitForTimeout(500);
  assert.equal(await newest(), paused);
  const spot = async () => Math.round((await page.locator('.last-ball + .button').boundingBox()).y + await page.evaluate(() => scrollY));
  const before = await spot();
  await page.getByRole('button', { name: 'Bowl a six' }).click();
  await page.locator('.bowled').getByText('Six').waitFor();
  assert.ok(Math.abs(await spot() - before) <= 1, 'The bowl button moved after a ball');
  await fan.waitForFunction((seq) => Number(document.querySelector('.delivery-list li').dataset.seq) === seq, paused + 1);
  assert.equal(await fan.locator('.delivery-list strong').first().innerText(), 'Six');
  const button = page.getByRole('button', { name: 'Bowl a random ball' });
  await button.waitFor();
  await page.setViewportSize({ width: 1470, height: 745 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: fileURLToPath(new URL('admin-manual-laptop.png', screenshots)) });
  const box = await button.boundingBox();
  assert.ok(box.y + box.height <= 745, `The bowl button ends at ${box.y + box.height}px on a laptop`);
  await check('manual');

  // A failed ball must replace the last success and be visible above the button.
  await page.setViewportSize({ width: 1470, height: 745 });
  await page.route('**/simulate', (route) => route.abort());
  await button.click();
  const failure = page.getByText('Could not confirm that ball', { exact: false });
  await failure.waitFor();
  assert.equal(await page.locator('.bowled').count(), 0, 'An old result is still shown');
  const place = await failure.boundingBox();
  assert.ok(place.y + place.height <= 745, 'The error is below the screen');
  await page.unroute('**/simulate');

  await automatic.click();
  await page.getByText('Time between balls').waitFor();
  await page.getByRole('button', { name: '2 sec', exact: true }).click();
  await page.getByText('An over takes about 12 seconds.').waitFor();
  await fan.waitForFunction((seq) => Number(document.querySelector('.delivery-list li').dataset.seq) >= seq, paused + 3, nextBalls);
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await page.locator('.role').waitFor();
  await check('account');
  assert.deepEqual(errors, []);
});

test('an admin starts the next match from the result screen', { skip: (!adminEmail || !adminPassword) && 'Set ADMIN_EMAIL and ADMIN_PASSWORD to run', timeout: 60000 }, async (t) => {
  const { page: fan } = await open(t);
  await fan.goto(base);
  await live(fan);
  const { page, errors } = await open(t);
  await page.goto(`${base}/#admin`);
  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Password').fill(adminPassword);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Manual', exact: true }).waitFor();
  const { token } = await page.evaluate(() => JSON.parse(sessionStorage.getItem('krikbuzz-session')));
  const call = async (method, path, body) => {
    const response = await fetch(`${base}/api/matches/demo/${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    return response.json();
  };
  t.after(() => call('PATCH', 'control', { mode: 'automatic', intervalSeconds: 2 }));
  await call('PATCH', 'control', { mode: 'manual' });
  let ball;
  do ({ ball } = await call('POST', 'simulate', { outcome: '1' })); while (!ball.score.completed || ball.score.inningsInMatch !== 2);

  const start = page.getByRole('button', { name: 'Start match now' });
  await start.waitFor();
  await fan.locator('.result').waitFor();
  await fan.getByText('The next match starts when the admin is ready.').waitFor();
  assert.equal(await fan.getByRole('button', { name: 'Start match now' }).count(), 0, 'Fans must not see the start button');
  assert.equal(await page.getByText('Bowl the next ball').count(), 0);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal scroll at ${width}px`);
    await audit(page, `match finished at ${width}px`);
    await page.screenshot({ path: fileURLToPath(new URL(`admin-finished-${width}.png`, screenshots)) });
  }

  await page.route('**/simulate', (route) => route.abort());
  await start.click();
  await page.getByText('Could not start the match').waitFor();
  await page.unroute('**/simulate');
  await start.click();
  await start.waitFor({ state: 'detached' });
  await fan.locator('.plates:not(.result)').waitFor();
  const newest = Number(await fan.locator('.delivery-list li').first().getAttribute('data-seq'));
  assert.equal(newest, ball.seq + 1, 'Starting the match bowls exactly one ball');
  assert.deepEqual(errors, []);
});

test('the next person to sign in starts with a clean chat and questions', { timeout: 60000 }, async (t) => {
  const { page } = await open(t);
  await signUp(page);
  await page.goto(`${base}/#ask`);
  await page.getByRole('button', { name: 'Who is the top scorer?' }).click();
  await page.locator('.answer').waitFor();
  await tab(page, 'Chat');
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('A private draft');
  await tab(page, 'Match');
  await tab(page, 'Chat');
  assert.equal(await message.inputValue(), 'A private draft', 'Changing tabs must keep a draft');
  await page.goto(`${base}/#account`);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('heading', { name: 'Log in' }).waitFor();
  await signUp(page);
  await tab(page, 'Chat');
  assert.equal(await message.inputValue(), '');
  await tab(page, 'Ask');
  assert.equal(await page.locator('.answer').count(), 0);
});

test('the largest scores fit every phone', { timeout: 30000 }, async (t) => {
  const { page } = await open(t);
  let score = { runs: 0, wickets: 0 };
  await page.routeWebSocket(/\/ws\?/, () => {});
  await page.route('**/api/matches', async (route) => {
    const response = await route.fetch();
    const { matches } = await response.json();
    await route.fulfill({ response, json: { matches: matches.map((match) => ({ ...match, score: { ...match.score, ...score, overs: '4.4', target: null, completed: false } })) } });
  });
  await page.route('**/api/matches/demo/balls**', (route) => route.fulfill({ json: { balls: [] } }));
  for (const [runs, wickets] of [[8, 0], [48, 3], [48, 10], [188, 0], [188, 10]]) {
    score = { runs, wickets };
    await page.addInitScript(() => localStorage.clear());
    await page.goto(base);
    await page.locator('.plates').waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 340, 360, 375, 390, 412, 430, 480]) {
      await page.setViewportSize({ width, height: 800 });
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(extra <= 0, `${runs}/${wickets} is ${extra}px too wide at ${width}px`);
    }
  }
});

test('a finished match shows the winner, both totals and a countdown', { timeout: 60000 }, async (t) => {
  const { page, errors } = await open(t, { reducedMotion: 'no-preference' });
  let score;
  let nextMatchIn;
  let socket;
  await page.routeWebSocket(/\/ws\?/, (opened) => { socket = opened; });
  const heartbeat = () => socket.send(JSON.stringify({ type: 'heartbeat', latestSeq: 0, nextMatchIn }));
  await page.route('**/api/matches', async (route) => {
    const response = await route.fetch();
    const { matches } = await response.json();
    await route.fulfill({ response, json: { matches: matches.map((match) => ({ ...match, latestSeq: 0, score: { ...match.score, ...score } })) } });
  });
  await page.route('**/scorecard', async (route) => {
    const response = await route.fetch();
    const { scorecard } = await response.json();
    scorecard.matchNumber = 1;
    scorecard.innings[0].wickets = 6;
    scorecard.playerOfTheMatch = { name: 'Vikram Iyer', team: 'CHE', figures: '28 runs from 14 balls, 2 wickets for 9 runs' };
    await route.fulfill({ response, json: { scorecard } });
  });
  await page.route('**/api/matches/demo/balls**', (route) => route.fulfill({ json: { balls: [] } }));
  const chase = { innings: 2, matchNumber: 1, inningsInMatch: 2, battingTeam: 'Chennai Strikers', battingShortName: 'CHE', bowlingTeam: 'Mumbai Meteors', bowlingShortName: 'MUM', overs: '5.0', legalBalls: 30, target: 45, completed: true };
  const endings = [
    [{ runs: 46, wickets: 3 }, 'Chennai Strikers won by 7 wickets', 'CHE', 'CHE won'],
    [{ runs: 41, wickets: 10 }, 'Mumbai Meteors won by 3 runs', 'MUM', 'MUM won'],
    [{ runs: 44, wickets: 5 }, 'Match tied', 'TIE', 'Match tied'],
  ];
  for (const [end, title, letters, short] of endings) {
    score = { ...chase, ...end };
    nextMatchIn = 45;
    await page.addInitScript(() => localStorage.clear());
    socket = undefined;
    await page.goto(`${base}/?${letters}#match`);
    await page.getByRole('heading', { name: title }).waitFor();
    while (!socket) await page.waitForTimeout(50);
    heartbeat();
    await page.getByText('Next match starts in 0:45').waitFor();
    assert.equal((await page.locator('.result b').allInnerTexts()).join(''), letters);
    await page.locator('.totals').getByText('44/6').waitFor();
    await page.locator('.best').getByText('Vikram Iyer').waitFor();
    assert.deepEqual(await page.locator('.totals dd').allInnerTexts(), ['44/6', `${end.runs}/${end.wickets}`]);
    assert.equal(await page.locator('.confetti').count(), letters === 'TIE' ? 0 : 1);
    if (letters === 'CHE') {
      await page.waitForTimeout(700);
      await page.screenshot({ path: fileURLToPath(new URL('winner-confetti-390.png', screenshots)) });
      await page.waitForTimeout(3000);
    }
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal scroll on ${title} at ${width}px`);
      if (width === 390 || width === 1280) {
        await page.waitForTimeout(width === 1280 && letters === 'CHE' ? 3200 : 1000);
        heartbeat();
        await audit(page, `${title} at ${width}px`);
        await page.screenshot({ path: fileURLToPath(new URL(`winner-${letters}-${width}.png`, screenshots)) });
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [seconds, text] of [[null, 'The next match starts when the admin is ready.'], [0, 'The next match is about to start.']]) {
      nextMatchIn = seconds;
      heartbeat();
      await page.getByText(text).waitFor();
    }
    await tab(page, 'Predict');
    assert.equal(await page.locator('.mini-score span').last().innerText(), short);
  }
  assert.deepEqual(errors, []);
});

test('the scorecard follows the match, fits every screen and opens offline', { timeout: 150000 }, async (t) => {
  const { context, page, errors } = await open(t);
  let requests = 0;
  page.on('request', (request) => { if (request.url().endsWith('/scorecard')) requests++; });
  await page.goto(base);
  await live(page);
  await page.locator('.delivery-list li').first().waitFor();
  // The winner screen needs the scorecard, so count only while a match is being played.
  await page.locator('.plates:not(.result)').waitFor({ timeout: nextBalls.timeout });
  await page.waitForTimeout(1000);
  requests = 0;
  await page.waitForTimeout(3000);
  if (!await page.locator('.result').count()) assert.equal(requests, 0, 'The scorecard loads only when someone opens it');
  await page.getByRole('button', { name: 'Scorecard', exact: true }).click();
  await page.locator('.card').first().waitFor();
  assert.equal(await page.locator('.delivery-list').count(), 0);

  // The total must keep up with the board after a new ball.
  const before = await page.locator('.teams [aria-pressed="true"] b').innerText();
  await page.waitForFunction((old) => document.querySelector('.teams [aria-pressed="true"] b')?.textContent !== old, before, nextBalls);
  await page.waitForFunction(() => {
    const board = document.querySelector('.plates:not(.result)')?.getAttribute('aria-label')?.match(/^(\d+) runs? for (\d+)/);
    return board && document.querySelector('.teams [aria-pressed="true"] b')?.textContent === `${board[1]}/${board[2]}`;
  }, null, nextBalls);

  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal scroll at ${width}px`);
    const wide = await page.locator('.card').evaluateAll((tables) => tables.filter((table) => table.getBoundingClientRect().right > table.closest('.details').getBoundingClientRect().right + 1).length);
    assert.equal(wide, 0, `A table is cut off at ${width}px`);
    if (width === 390 || width === 1280) await audit(page, `scorecard at ${width}px`);
    await page.screenshot({ path: fileURLToPath(new URL(`scorecard-${width}.png`, screenshots)), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const teams = page.getByRole('group', { name: 'Team' }).getByRole('button');
  for (const index of [1, 0]) {
    await teams.nth(index).click();
    assert.equal(await teams.nth(index).getAttribute('aria-pressed'), 'true');
  }

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => Boolean(await caches.match('/')) && navigator.serviceWorker.controller);
  await page.close();
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.goto(base);
  await offline.getByRole('button', { name: 'Scorecard', exact: true }).click();
  await offline.locator('.card').first().waitFor();
  assert.deepEqual(errors, []);
});

test('fours, sixes and wickets get a moment on the board', { timeout: 60000 }, async (t) => {
  const { page, errors } = await open(t, { reducedMotion: 'no-preference' });
  let socket;
  await page.routeWebSocket(/\/ws\?/, (opened) => { socket = opened; });
  const score = { innings: 1, matchNumber: 1, inningsInMatch: 1, battingTeam: 'Mumbai Meteors', battingShortName: 'MUM', bowlingTeam: 'Chennai Strikers', bowlingShortName: 'CHE', runs: 12, wickets: 1, legalBalls: 3, overs: '0.3', maxOvers: 5, runRate: 24, target: null, completed: false };
  await page.route('**/api/matches', (route) => route.fulfill({ json: { matches: [{ id: 'demo', latestSeq: 0, score }] } }));
  await page.route('**/api/matches/demo/balls**', (route) => route.fulfill({ json: { balls: [] } }));
  await page.goto(base);
  await page.locator('.plates').waitFor();
  while (!socket) await page.waitForTimeout(50);
  let seq = 0;
  const bowl = (change) => socket.send(JSON.stringify({ type: 'ball', seq: ++seq, innings: 1, over: 1, batter: 'Dev Shah', bowler: 'Ashwin Mani', batRuns: 0, extras: 0, extraType: null, legal: true, wicket: false, score, ...change }));
  const moment = page.locator('.moment');
  bowl({ batRuns: 6 });
  await live(page);
  await page.waitForTimeout(300);
  assert.equal(await moment.count(), 0, 'The first ball a page sees is not news');
  for (const [change, word, kind] of [[{ batRuns: 4 }, 'Four', 'four'], [{ batRuns: 6 }, 'Six', 'six'], [{ wicket: true }, 'Out', 'wicket']]) {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      bowl(change);
      await moment.getByText(word).waitFor();
      assert.equal(await moment.getAttribute('data-kind'), kind);
      await page.waitForTimeout(600);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const [band, plates] = [await moment.boundingBox(), await page.locator('.plates').boundingBox()];
      assert.ok(width === 390 ? band.y + band.height <= plates.y + 1 : band.x + band.width <= plates.x + 1, 'The moment covers the score');
      await page.screenshot({ path: fileURLToPath(new URL(`moment-${kind}-${width}.png`, screenshots)) });
      await moment.waitFor({ state: 'detached' });
    }
  }
  bowl({ batRuns: 1 });
  await page.waitForTimeout(300);
  assert.equal(await moment.count(), 0);
  assert.deepEqual(errors, []);
});

async function lastBall() {
  const { matches: [{ latestSeq }] } = await (await fetch(`${base}/api/matches`)).json();
  return (await (await fetch(`${base}/api/matches/demo/balls?since=${latestSeq - 1}`)).json()).balls[0];
}

test('a guest keeps their pick through sign-up', { timeout: 120000 }, async (t) => {
  for (const late of [false, true]) {
    const { page, errors } = await open(t);
    await page.goto(base);
    await live(page);
    // Pick early in an over, so a quick sign-up finishes before it closes.
    await page.locator('.match-body .lock').getByText(/Locks in [456] balls/).waitFor(nextBalls);
    await page.locator('.match-body a.bucket').nth(1).click();
    await page.getByRole('heading', { name: 'Create your account' }).waitFor();
    if (late) {
      const { innings, over } = await lastBall();
      for (let ball = await lastBall(); ball.innings === innings && ball.over === over; ball = await lastBall()) await page.waitForTimeout(250);
      await page.waitForTimeout(500);
    }
    await page.getByLabel('Name').fill('Browser check');
    await page.getByLabel('Email').fill(`e2e-${randomUUID()}@example.test`);
    await page.getByLabel('Password').fill(randomUUID());
    await page.keyboard.press('Enter');
    if (late) {
      await page.locator('.tip').getByText(/started while you signed in. Tap 6–10 again/).waitFor();
      await audit(page, 'missed pick');
      await page.screenshot({ path: fileURLToPath(new URL('missed-pick-390.png', screenshots)) });
      await page.locator('[data-state="suggested"]').click();
    }
    await page.getByText('You picked 6–10 runs').waitFor();
    assert.equal(await page.locator('.tip').count(), 0);
    assert.deepEqual(errors, []);
  }
});

test('fans stay signed in across tabs until they sign out', { timeout: 30000 }, async (t) => {
  const { context, page } = await open(t);
  await signUp(page);
  const second = await context.newPage();
  await second.goto(`${base}/#account`);
  await second.getByRole('heading', { name: 'Browser check' }).waitFor();
  await page.close();
  const third = await context.newPage();
  await third.goto(base);
  await third.getByRole('link', { name: 'Account', exact: true }).waitFor();
  await third.goto(`${base}/#account`);
  await third.getByRole('button', { name: 'Sign out' }).click();
  await second.getByRole('heading', { name: 'Log in' }).waitFor();
  assert.equal(await second.evaluate(() => localStorage.getItem('krikbuzz-session')), null);
});

test('the sign-up form shows the password and explains one problem at a time', { timeout: 30000 }, async (t) => {
  const { page } = await open(t);
  await page.goto(`${base}/#signup`);
  await page.getByLabel('Name').fill('   ');
  await page.getByLabel('Email').fill('fan@example.test');
  const password = page.getByLabel('Password');
  await password.fill('a long password');
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  assert.equal(await password.getAttribute('type'), 'text');
  assert.equal(await password.inputValue(), 'a long password');
  await page.getByRole('button', { name: 'Hide', exact: true }).click();
  assert.equal(await password.getAttribute('type'), 'password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByText('Enter your name.', { exact: true }).waitFor();
  await page.getByLabel('Email').focus();
  assert.equal(await page.getByLabel('Email').evaluate((input) => getComputedStyle(input).outlineColor), 'rgb(18, 55, 42)');
});

test('a phone on its side keeps every input clear of the tabs', { timeout: 60000 }, async (t) => {
  for (const viewport of [{ width: 667, height: 375 }, { width: 844, height: 390 }, { width: 932, height: 430 }]) {
    const { page } = await open(t, { viewport });
    await signUp(page);
    for (const [screen, name] of [['chat', 'Message'], ['ask', 'Your question']]) {
      await page.goto(`${base}/#${screen}`);
      await page.waitForTimeout(300);
      const input = await page.getByRole('textbox', { name }).boundingBox();
      const tabs = await page.locator('.tabs').boundingBox();
      assert.ok(input.y + input.height <= tabs.y, `The ${screen} input ends at ${input.y + input.height}px, under tabs at ${tabs.y}px`);
      await page.screenshot({ path: fileURLToPath(new URL(`side-${screen}-${viewport.width}.png`, screenshots)) });
    }
    await tab(page, 'Match');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: fileURLToPath(new URL(`side-match-${viewport.width}.png`, screenshots)) });
  }
});

test('a quiet match says it is waiting, and an empty scoreboard shows before the app loads', { timeout: 120000 }, async (t) => {
  const { page } = await open(t);
  let socket;
  await page.routeWebSocket(/\/ws\?/, (opened) => { opened.connectToServer().onMessage(() => {}); socket = opened; });
  // A finished match shows its result instead.
  for (let ball = await lastBall(); ball.score.completed; ball = await lastBall()) await page.waitForTimeout(500);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/assets/*.js', async (route) => { await held; await route.continue(); });
  await page.goto(base, { waitUntil: 'commit' });
  await page.locator('#boot .blank-plates').waitFor();
  await page.screenshot({ path: fileURLToPath(new URL('boot-390.png', screenshots)) });
  release();
  await page.locator('.plates').waitFor();
  assert.equal(await page.locator('#boot').count(), 0);
  while (!socket) await page.waitForTimeout(50);
  const latestSeq = Number(await page.locator('.delivery-list li').first().getAttribute('data-seq'));
  const beat = () => socket.send(JSON.stringify({ type: 'heartbeat', latestSeq }));
  beat();
  await live(page);
  assert.equal(await page.getByText('Waiting for the next ball').count(), 0);
  await page.waitForTimeout(5200);
  beat();
  await page.getByText('Waiting for the next ball').waitFor();
  await audit(page, 'waiting');
  await page.screenshot({ path: fileURLToPath(new URL('waiting-390.png', screenshots)) });
});

test('a mistyped address opens the match', { timeout: 15000 }, async (t) => {
  const { page } = await open(t);
  await page.goto(`${base}/match`);
  await live(page);
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
  assert.equal((await fetch(`${base}/api/missing`, { headers: { Accept: 'text/html' } })).status, 404);
});

test('a fan hears how a waiting prediction scored', { timeout: 60000 }, async (t) => {
  const { page, errors } = await open(t);
  let socket;
  let points = null;
  await page.routeWebSocket(/\/ws\?/, (opened) => { opened.connectToServer(); socket = opened; });
  const older = { innings: 1, over: 1, bucket: '0-5', points: 3, voided: false };
  await page.route('**/api/matches/demo/predictions', (route) => route.fulfill({ json: { predictions: [{ innings: 1, over: 2, bucket: '6-10', points, voided: false }, older] } }));
  await signUp(page);
  await page.getByRole('heading', { name: 'Your picks' }).waitFor();
  await page.waitForTimeout(500);
  const toast = page.locator('.toast p');
  assert.equal(await toast.count(), 0, 'Old results are not announced');
  points = 10;
  socket.send(JSON.stringify({ type: 'leaderboard', innings: 1, over: 2, leaderboard: [] }));
  await toast.getByText('Spot on! +10 points').waitFor();
  await page.waitForTimeout(500);
  await audit(page, 'prediction result');
  await page.screenshot({ path: fileURLToPath(new URL('toast-390.png', screenshots)) });
  await toast.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('the run chart fits every screen and matches the scorecard', { timeout: 90000 }, async (t) => {
  const { page, errors } = await open(t);
  let runs;
  page.on('response', async (response) => { if (response.url().endsWith('/scorecard')) runs = (await response.json()).scorecard.innings.flatMap(({ runsByOver }) => runsByOver.map((over) => over.runs)); });
  await page.goto(base);
  await live(page);
  await page.getByRole('button', { name: 'Run chart', exact: true }).click();
  await page.locator('.chart').waitFor();
  await page.waitForTimeout(500);
  const shown = (await page.locator('.column b').allInnerTexts()).map(Number);
  assert.deepEqual([...shown].sort(), [...runs].sort());
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal scroll at ${width}px`);
    if (width === 390 || width === 1280) await audit(page, `run chart at ${width}px`);
    await page.screenshot({ path: fileURLToPath(new URL(`chart-${width}.png`, screenshots)), fullPage: true });
  }
  assert.deepEqual(errors, []);
});

test('shared links have a title and a picture', { timeout: 15000 }, async () => {
  const html = await (await fetch(base)).text();
  const image = html.match(/property="og:image" content="([^"]+)"/)[1];
  assert.match(html, /property="og:title" content="Krikbuzz Live/);
  const picture = await fetch(new URL(new URL(image).pathname, base));
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get('content-type'), 'image/png');
});

test('a scorecard that fails to load can be retried', { timeout: 60000 }, async (t) => {
  const { page } = await open(t);
  let failing = true;
  await page.route('**/scorecard', (route) => failing ? route.fulfill({ status: 500, json: {} }) : route.continue());
  await page.goto(base);
  await live(page);
  await page.getByRole('button', { name: 'Scorecard', exact: true }).click();
  await page.getByText('Couldn’t load the scorecard').waitFor();
  await audit(page, 'scorecard error');
  failing = false;
  // It also reloads on the next ball, so the button may already be gone.
  await page.locator('.scorecard').getByRole('button', { name: 'Retry' }).click({ timeout: 2000 }).catch(() => {});
  await page.locator('.card').first().waitFor();
});

test('failed requests offer a retry that recovers', { timeout: 60000 }, async (t) => {
  const { page } = await open(t);
  let failing = true;
  await page.route('**/api/matches**', (route) => failing ? route.fulfill({ status: 500, json: { error: 'Test failure' } }) : route.continue());
  await page.goto(base);
  await page.getByText('Couldn’t load the score').waitFor();
  await audit(page, 'match error');
  await tab(page, 'Predict');
  await page.getByText('Couldn’t load the leaderboard').waitFor();
  await audit(page, 'predict error');
  await tab(page, 'Chat');
  await page.getByText('Couldn’t load the chat').waitFor();
  await audit(page, 'chat error');
  await tab(page, 'Ask');
  await page.getByRole('button', { name: 'Who is the top scorer?' }).click();
  await page.getByText('Test failure').waitFor();
  failing = false;
  // The score also retries by itself, so its button may already be gone.
  await page.getByRole('button', { name: 'Retry now' }).click({ timeout: 2000 }).catch(() => {});
  await live(page);
  for (const name of ['Match', 'Predict', 'Chat']) {
    await tab(page, name);
    await page.waitForFunction(() => !document.body.innerText.includes('Couldn’t load'));
  }
});

test('losing the connection keeps the score and catches up in order', { timeout: 120000 }, async (t) => {
  const { context, page } = await open(t);
  await page.goto(base);
  await live(page);
  const newest = async () => Number(await page.locator('.delivery-list li').first().getAttribute('data-seq'));
  await page.locator('.delivery-list li').first().waitFor();
  await context.setOffline(true);
  await page.getByText('Showing the last received score', { exact: false }).waitFor();
  const stopped = await newest();
  assert.ok(await page.locator('.plates').isVisible());
  await page.waitForTimeout(5000);
  await context.setOffline(false);
  await live(page);
  await page.waitForFunction((seq) => Number(document.querySelector('.delivery-list li').dataset.seq) >= seq + 2, stopped, nextBalls);
  const sequences = await page.locator('.delivery-list li').evaluateAll((items) => items.map((item) => Number(item.dataset.seq)));
  assert.deepEqual(sequences, sequences.map((_, index) => sequences[0] - index));
});

test('the last scorecard opens offline and catches up when back online', { timeout: 120000 }, async (t) => {
  const { context, page } = await open(t);
  await page.goto(base);
  await live(page);
  await page.locator('.delivery-list li').first().waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => Boolean(await caches.match('/')) && navigator.serviceWorker.controller);
  await page.close();

  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.goto(base);
  await offline.getByText(/You’re offline\. Showing the last received score, saved \d/).waitFor();
  assert.equal(await offline.locator('.live-status').innerText(), 'Offline');
  assert.match(await offline.locator('.plates').getAttribute('aria-label'), /^\d+ runs? for \d+ wickets? after \d\.\d overs$| won by |^Match tied$/);
  const saved = Number(await offline.locator('.delivery-list li').first().getAttribute('data-seq'));
  await audit(offline, 'offline');
  await offline.screenshot({ path: fileURLToPath(new URL('offline.png', screenshots)) });
  await offline.waitForTimeout(2500);

  await context.setOffline(false);
  await live(offline);
  await offline.waitForFunction((seq) => Number(document.querySelector('.delivery-list li').dataset.seq) > seq + 1, saved, nextBalls);
  const sequences = await offline.locator('.delivery-list li').evaluateAll((items) => items.map((item) => Number(item.dataset.seq)));
  assert.deepEqual(sequences, sequences.map((_, index) => sequences[0] - index));
});

test('a snapshot from an earlier day reloads the recent score', { timeout: 30000 }, async (t) => {
  const { page } = await open(t);
  await page.goto(base);
  await live(page);
  await page.locator('.delivery-list li').first().waitFor();
  const cursors = [];
  page.on('websocket', (socket) => { if (socket.url().includes('/ws?')) cursors.push(Number(new URL(socket.url()).searchParams.get('since'))); });
  const latest = Number(await page.locator('.delivery-list li').first().getAttribute('data-seq'));
  await page.addInitScript(() => {
    const key = 'krikbuzz:demo:feed';
    const feed = JSON.parse(localStorage.getItem(key));
    feed.savedAt -= 86_400_000;
    feed.balls = feed.balls.map((ball, index) => ({ ...ball, seq: index + 1 }));
    localStorage.setItem(key, JSON.stringify(feed));
  });
  await page.reload();
  await live(page);
  assert.ok(cursors[0] >= latest, `Asked for every ball since ${cursors[0]}`);
});

test('spoken questions are reviewed before sending', { timeout: 30000 }, async (t) => {
  const { page } = await open(t);
  await page.addInitScript(() => {
    window.speech = [];
    class FakeRecognition {
      start() { window.speech.push(this); }
      stop() { this.onend(); }
      abort() {}
    }
    window.SpeechRecognition = FakeRecognition;
    window.webkitSpeechRecognition = FakeRecognition;
  });
  await page.goto(`${base}/#ask`);
  const question = page.getByRole('textbox', { name: 'Your question' });
  await page.getByRole('button', { name: 'Speak' }).click();
  await page.getByText('Listening…').waitFor();
  await page.evaluate(() => {
    window.speech[0].onresult({ results: [[{ transcript: 'who is the ' }], [{ transcript: 'top scorer' }]] });
    window.speech[0].stop();
  });
  await page.getByText('Check your question').waitFor();
  assert.equal(await question.inputValue(), 'who is the top scorer');
  assert.equal(await page.locator('.answer').count(), 0, 'Sent without review');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const spoken = page.locator('.answer');
  await spoken.waitFor();
  assert.match(await spoken.innerText(), /top scorer/);

  await page.getByRole('button', { name: 'Speak' }).click();
  await page.evaluate(() => { window.speech[1].onerror({ error: 'not-allowed' }); window.speech[1].onend(); });
  await page.getByText('Microphone access is blocked').waitFor();
  await question.fill('What’s the current run rate?');
  await question.press('Enter');
  await page.getByText(/run rate is/).waitFor();
});

test('browsers without voice input can still type', { timeout: 30000 }, async (t) => {
  const { page } = await open(t);
  await page.addInitScript(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; });
  await page.goto(`${base}/#ask`);
  await page.getByText('Voice input isn’t supported in this browser').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Speak' }).count(), 0);
  assert.ok(await page.getByRole('textbox', { name: 'Your question' }).isEditable());
});

test('push messages show the latest wicket as one notification', { timeout: 30000 }, async (t) => {
  const { context, page } = await open(t);
  await context.grantPermissions(['notifications'], { origin: base });
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const [worker] = context.serviceWorkers();
  const cdp = await context.newCDPSession(page);
  const registered = new Promise((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => { if (registrations[0]) resolve(registrations[0].registrationId); });
  });
  await cdp.send('ServiceWorker.enable');
  const registrationId = await registered;
  const push = (title, seq) => cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId, data: JSON.stringify({ title, body: 'Mumbai Meteors 40/4', seq }) });
  const notifications = () => worker.evaluate(async () => (await globalThis.registration.getNotifications()).map(({ title, body }) => ({ title, body })));
  async function shownAfter(title, seq) {
    await push(title, seq);
    let shown = [];
    for (let attempt = 0; attempt < 30 && shown[0]?.title !== title; attempt++) {
      shown = await notifications();
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    }
    return shown;
  }
  assert.equal((await shownAfter('Wicket! A is out', 1)).length, 1);
  const shown = await shownAfter('Wicket! B is out', 2);
  assert.deepEqual(shown, [{ title: 'Wicket! B is out', body: 'Mumbai Meteors 40/4' }]);
});
