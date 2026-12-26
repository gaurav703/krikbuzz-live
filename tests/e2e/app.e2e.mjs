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

const live = (page) => page.locator('.live-status[data-connection="live"]').waitFor();

async function signUp(page) {
  await page.getByLabel('Name').fill('Browser check');
  await page.getByLabel('Email').fill(`e2e-${randomUUID()}@example.test`);
  await page.getByLabel('Password').fill(randomUUID());
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Welcome, Browser check' }).waitFor();
}

async function audit(page, label) {
  // evaluate() rather than a script tag, so a content security policy can't block it.
  await page.evaluate(axeSource);
  const { violations } = await page.evaluate(() => globalThis.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
  assert.deepEqual(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(', ')}`), [], label);
}

test('guest and signed-in pages pass the accessibility audit and fit small screens', { timeout: 60000 }, async (t) => {
  const { page, errors } = await open(t);
  await page.goto(base);
  await live(page);
  await page.locator('.leaderboard, .panel p').first().waitFor();
  await audit(page, 'guest');
  await signUp(page);
  await page.getByRole('textbox', { name: 'Message' }).waitFor();
  await audit(page, 'signed in');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal scroll at ${width}px`);
    await page.screenshot({ path: fileURLToPath(new URL(`page-${width}.png`, screenshots)), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const small = await page.locator('button:visible, input:visible').evaluateAll((items) => items
    .filter((item) => item.getBoundingClientRect().height < 43.5).map((item) => item.textContent || item.tagName));
  assert.deepEqual(small, [], 'Tap targets under 44px');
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
  await tabTo(/^Name$/);
  await page.keyboard.type('Browser check');
  await page.keyboard.press('Tab');
  await page.keyboard.type(`e2e-${randomUUID()}@example.test`);
  await page.keyboard.press('Tab');
  await page.keyboard.type(randomUUID());
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Welcome, Browser check' }).waitFor();
  assert.equal(await focused(), 'Welcome, Browser check');

  await page.getByRole('group', { name: /Runs in over/ }).getByRole('button', { name: '6–10' }).and(page.locator(':enabled')).waitFor();
  await tabTo(/^6–10$/);
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  assert.notEqual(outline, 'none', 'Focus is not visible');
  await page.keyboard.press('Enter');
  await page.getByText('You picked').waitFor();
  assert.match(await focused(), /^You picked 6–10 runs/);

  await tabTo(/^Who is the top scorer\?$/);
  await page.keyboard.press('Enter');
  await page.locator('.answer').waitFor();
  assert.match(await page.locator('.answer').innerText(), /in this match/);
  assert.equal(await focused(), 'Who is the top scorer?');
});

test('failed requests offer a retry that recovers', { timeout: 60000 }, async (t) => {
  const { page } = await open(t);
  let failing = true;
  await page.route('**/api/matches**', (route) => failing ? route.fulfill({ status: 500, json: { error: 'Test failure' } }) : route.continue());
  await page.goto(base);
  await page.getByText('Couldn’t load the score').waitFor();
  await page.getByText('Couldn’t load the leaderboard').waitFor();
  await page.getByText('Couldn’t load the chat').waitFor();
  await audit(page, 'errors');
  await page.getByRole('button', { name: 'Who is the top scorer?' }).click();
  await page.getByText('Test failure').waitFor();
  failing = false;
  // The score also retries by itself, so its button may already be gone.
  await page.getByRole('button', { name: 'Retry now' }).click({ timeout: 2000 }).catch(() => {});
  await live(page);
  await page.getByText('Couldn’t load', { exact: false }).first().waitFor({ state: 'detached' });
});

test('losing the connection keeps the score and catches up in order', { timeout: 60000 }, async (t) => {
  const { context, page } = await open(t);
  await page.goto(base);
  await live(page);
  const newest = async () => Number(await page.locator('.delivery-list li').first().getAttribute('data-seq'));
  await page.locator('.delivery-list li').first().waitFor();
  await context.setOffline(true);
  await page.getByText('Showing the last received score').waitFor();
  const stopped = await newest();
  assert.ok(await page.locator('.score-value').isVisible());
  await page.waitForTimeout(5000);
  await context.setOffline(false);
  await live(page);
  await page.waitForFunction((seq) => Number(document.querySelector('.delivery-list li').dataset.seq) >= seq + 2, stopped);
  const sequences = await page.locator('.delivery-list li').evaluateAll((items) => items.map((item) => Number(item.dataset.seq)));
  assert.deepEqual(sequences, sequences.map((_, index) => sequences[0] - index));
});
