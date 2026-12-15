// Playwright: the single-file build opened from disk, driven through the game-state hook
// (src/hook.ts). npm run smoke runs only the @boot test.
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const build = (query: string): string => `${pathToFileURL(resolve('dist-single/index.html')).href}?${query}`;

/** Opens the build and collects every page error and console error. */
async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(build(query));
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  return errors;
}

type State = { scene: string; phase?: string; home?: number; away?: number; clock?: number; ctrlPos?: { x: number; z: number } | null; ball?: { x: number } };

test('boots to the title screen with the attract game running and no errors @boot', async ({ page }) => {
  const errors = await open(page, 'manual=1');
  expect(await page.evaluate(() => window.game!.scene)).toBe('title');
  await page.evaluate(() => window.game!.step(120));
  const st = await page.evaluate(() => window.game!.state as State & { attract: boolean });
  expect(st.attract).toBe(true);
  await expect(page.getByRole('button', { name: 'Play Now' })).toBeVisible();
  // Unfinished features are marked, not dead buttons.
  await expect(page.getByText('Not in this build: the manager career mode')).toBeVisible();
  expect(errors).toEqual([]);
});

test('holding a direction moves the user-controlled Glenbard West player', async ({ page }) => {
  const errors = await open(page, 'manual=1&scene=match&seed=5');
  await page.evaluate(() => window.game!.step(30));
  const before = await page.evaluate(() => (window.game!.state as State).ctrlPos!);
  await page.evaluate(() => { const g = window.game!; g.hold('KeyD', true); g.step(90); g.hold('KeyD', false); });
  const after = await page.evaluate(() => (window.game!.state as State).ctrlPos!);
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test('a CPU game with the same seed replays identically', async ({ page }) => {
  async function run(): Promise<State> {
    await open(page, 'manual=1&scene=spectate&seed=9&minutes=2');
    return page.evaluate(() => { const g = window.game!; for (let i = 0; i < 40; i++) g.step(60, false); return g.state as State; });
  }
  const a = await run();
  expect(a.phase).toBeDefined();
  expect(await run()).toEqual(a);
});

test('a short spectator game reaches a final with no tie and no errors', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await open(page, 'manual=1&scene=spectate&seed=4&minutes=2');
  const st = await page.evaluate(() => { const g = window.game!; for (let i = 0; i < 2000 && (g.state as { phase: string }).phase !== 'final'; i++) g.step(60, false); return g.state as State; });
  expect(st.phase).toBe('final');
  expect(st.home).not.toBe(st.away);
  expect(errors).toEqual([]);
});

test('a dynasty can be started and a week advanced from the menus', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await open(page, 'manual=1');
  await page.getByRole('button', { name: 'Dynasty' }).click();
  await page.getByRole('button', { name: /Glenbard West Hilltoppers/ }).first().click();
  await expect(page.getByText(/Glenbard West Hilltoppers · 2026-27/)).toBeVisible();
  await page.getByRole('button', { name: 'Start season ▸' }).click();
  await page.getByRole('button', { name: 'Sim this game' }).click();
  await expect(page.getByText(/Record (?!0-0)\d+-\d+/)).toBeVisible(); // a week can hold two games
  for (const tab of ['Schedule', 'Roster', 'Program', 'Rankings', 'Standings', 'State Series', 'News']) await page.getByRole('button', { name: tab, exact: true }).click();
  expect(errors).toEqual([]);
});
