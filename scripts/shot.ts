/**
 * Screenshots a page of the built game (dev aid).
 *   npm run build && npx tsx scripts/shot.ts '?rig&t=10' out.png [width height wait-ms]
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const [query = '', out = 'shot.png', w = '1920', h = '1080', wait = '2500'] = process.argv.slice(2);
const server = spawn('npx', ['vite', 'preview', '--port', '4180', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/chromium',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const errors: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => (m.type() === 'error' ? errors.push(m.text()) : console.log(`[page] ${m.text()}`)));
  await page.goto(`http://127.0.0.1:4180/${query}`);
  await page.waitForTimeout(Number(wait));
  await page.screenshot({ path: out });
} finally {
  await browser.close();
  server.kill();
}
if (errors.length) console.error(errors.join('\n'));
console.log(out);
