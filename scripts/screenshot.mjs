// Take the three dossier screenshots of the built dashboard with Playwright's bundled Chromium.
// Usage: node scripts/screenshot.mjs [outDir]  (defaults to out/ next to the repository root)
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { join, dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const outDir = resolve(process.argv[2] ?? join(root, 'out'));
const page = join(outDir, 'dashboard', 'index.html');
const shotsDir = join(root, 'screenshots');

const views = [
  { name: 'board.png', hash: '' },
  { name: 'detail.png', hash: '#p=steakhouse-financial' },
  { name: 'filtered.png', hash: '#category=Lending' },
];

const browser = await chromium.launch();
try {
  for (const view of views) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const pg = await ctx.newPage();
    await pg.goto(`file://${page}${view.hash}`, { waitUntil: 'load' });
    await pg.waitForTimeout(600);
    await pg.screenshot({ path: join(shotsDir, view.name), type: 'png' });
    await ctx.close();
    console.log(`shot ${view.name}`);
  }
} finally {
  await browser.close();
}
