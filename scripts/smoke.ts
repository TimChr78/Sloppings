/**
 * Browser smoke test: boots the built game in headless Chromium, checks for
 * console errors and that it opens on the level select, plays the first
 * level's solution at 4x, opens the level editor and screenshots.
 *
 *   npm run build && npm run smoke
 * Set CHROME_PATH if Chromium is not at /usr/bin/chromium.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? 'smoke-out';
mkdirSync(out, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', '4179', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const errors: string[] = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/chromium',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://127.0.0.1:4179/');
  await page.waitForSelector('.menu.show .level-card', { timeout: 30_000 });
  await page.screenshot({ path: `${out}/menu.png` });
  // ?dev shows the debug strip (for the solution button) and exposes window.critter.
  await page.goto('http://127.0.0.1:4179/?level=forest-01&dev');
  await page.waitForSelector('.skill');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${out}/start.png` });
  await page.click('text=▶ Solution');
  await page.waitForTimeout(9000);
  await page.screenshot({ path: `${out}/mid.png` });
  await page.keyboard.press('f');
  await page.keyboard.press('f');
  await page.waitForSelector('.results.show h2', { timeout: 60_000 });
  await page.screenshot({ path: `${out}/end.png` });
  const won = await page.evaluate(() => (window as unknown as { critter: { view: { world: { result: { won: boolean } } } } }).critter.view.world.result.won);
  console.log(`results: ${await page.textContent('.results h2')}, won: ${won}`);
  if (!won) errors.push('expected the solution to win');
  // The level editor: opens a bundled level, draws it, and verifies its solution.
  await page.goto('http://127.0.0.1:4179/?edit=forest-03');
  await page.waitForSelector('.ed-verdict.won', { timeout: 30_000 });
  await page.screenshot({ path: `${out}/editor.png` });
  console.log(`editor: ${await page.textContent('.ed-verdict-line')}`);
} finally {
  await browser.close();
  server.kill();
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`ok, screenshots in ${out}/`);
