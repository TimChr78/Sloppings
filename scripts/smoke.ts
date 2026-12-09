/**
 * Browser smoke test: boots the built game in headless Chromium, checks for
 * console errors, plays the first level's solution at 4x and screenshots.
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
  await page.goto('http://127.0.0.1:4179/?level=forest-01');
  await page.waitForSelector('.skill');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${out}/start.png` });
  await page.click('text=▶ Solution');
  await page.waitForTimeout(9000);
  await page.screenshot({ path: `${out}/mid.png` });
  await page.keyboard.press('f');
  await page.keyboard.press('f');
  await page.waitForSelector('.banner.show h2', { timeout: 60_000 });
  await page.screenshot({ path: `${out}/end.png` });
  const banner = await page.textContent('.banner h2');
  console.log(`banner: ${banner}`);
  if (banner !== 'Level complete') errors.push(`expected "Level complete", got "${banner}"`);
} finally {
  await browser.close();
  server.kill();
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`ok, screenshots in ${out}/`);
