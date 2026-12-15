// Phone checks: a landscape phone (touch, coarse pointer) gets on-screen controls that really
// move the player, menus that fit the screen, and a rotate prompt when held upright.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;
const PHONE_LANDSCAPE = { width: 844, height: 390 };

test.use({ viewport: PHONE_LANDSCAPE, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(build(query));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  return errors;
}

type State = { ctrlPos?: { x: number; z: number } | null };

test('the title menu fits a landscape phone and its buttons are thumb-sized', async ({ page }) => {
  const errors = await open(page, 'manual=1');
  const play = page.getByRole('button', { name: 'Play Now' });
  await expect(play).toBeVisible();
  const box = (await play.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('on a phone the touch joystick moves the user-controlled player', async ({ page }) => {
  const errors = await open(page, 'manual=1&scene=match&seed=5');
  await expect(page.locator('.tctl')).toBeVisible();
  await expect(page.locator('.tctl .b-shoot')).toBeVisible();
  await page.evaluate(() => window.game!.step(30));
  const before = await page.evaluate(() => (window.game!.state as State).ctrlPos!);
  // Thumb down in the left zone, drag right past the rim, hold for 1.5 s of game time.
  await page.mouse.move(150, 300); await page.mouse.down(); await page.mouse.move(260, 300, { steps: 4 });
  await page.evaluate(() => window.game!.step(90));
  await page.mouse.up();
  const after = await page.evaluate(() => (window.game!.state as State).ctrlPos!);
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test('the touch pause button pauses the game', async ({ page }) => {
  await open(page, 'manual=1&scene=match&seed=5');
  await page.evaluate(() => window.game!.step(30));
  await page.locator('.tctl .tsbtn[aria-label="pause"]').dispatchEvent('pointerdown');
  expect(await page.evaluate(() => (window.game!.state as { paused: boolean }).paused)).toBe(true);
});

test('held upright during a game, the phone asks to be turned sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'manual=1&scene=match&seed=5');
  await expect(page.getByText('Turn your phone sideways')).toBeVisible();
});
