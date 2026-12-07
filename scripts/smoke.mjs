/**
 * Smoke-drive the running dev server with headless Chrome and screenshot
 * every page. Usage: node scripts/smoke.mjs [outDir]
 */
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.SMOKE_BASE ?? 'http://localhost:5173';
const OUT = process.argv[2] ?? 'scripts/.smoke';

const errors = [];

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`[console] ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => errors.push(`[pageerror] ${String(e).slice(0, 300)}`));

  // scroll through the page first so whileInView sections reveal, then shoot
  const shot = async (name) => {
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  };

  // 1. home
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Look inside a mutual fund');
  await shot('01-home');

  // 1b. the search regression: typing "para" must surface Parag Parikh
  // (the instant index may still be warming on first load - allow for it)
  const searchBox = page.locator('input[aria-label="Search mutual funds"]').last();
  await searchBox.click();
  await searchBox.pressSequentially('para', { delay: 60 });
  // must appear as a dropdown suggestion (row shows the scheme code),
  // not just the sample chip that happens to share the name
  await page.waitForSelector('li button:has-text("Parag Parikh")', { timeout: 90000 });
  await page.screenshot({ path: `${OUT}/01b-search-para.png` });
  await page.keyboard.press('Escape');

  // 2. fund detail (Parag Parikh Flexi Cap) - wait for real data
  await page.goto(`${BASE}/fund/122639`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Rolling returns', { timeout: 45000 });
  await page.waitForTimeout(2500); // let charts animate in
  await shot('02-fund-detail');

  // 2b. star the fund, then confirm the desk shows the watchlist pulse
  await page.click('button:has-text("Watch")');
  await page.waitForSelector('text=On watchlist');
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Your watchlist today', { timeout: 30000 });
  await page.waitForSelector('text=NAV ', { timeout: 30000 }); // live status chip
  await shot('01c-desk-watchlist');

  // 3. leaders - switch category to Multi Asset
  await page.goto(`${BASE}/leaders`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Top 5 of');
  await page.click('text=Multi Asset');
  await page.waitForTimeout(700);
  await shot('03-leaders-multi-asset');

  // 4. calculators - SIP between dates on PPFCF
  await page.goto(`${BASE}/calculators?fund=122639`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Monthly SIP, on this fund', { timeout: 45000 });
  await page.waitForSelector('text=XIRR');
  await shot('04-sip-backtest');

  // SWP tab
  await page.click('text=SWP between dates');
  await page.waitForSelector('text=Systematic withdrawal');
  await page.waitForTimeout(1200);
  await shot('05-swp-backtest');

  // 5. overlap - two small caps with bundled holdings
  const leaders = (await import('../src/data/leaders.json', { with: { type: 'json' } })).default;
  const smallCaps = leaders.categories.find((c) => c.display === 'Small Cap').funds.filter((f) => f.schemeCode);
  const [a, b] = [smallCaps[0].schemeCode, smallCaps[1].schemeCode];
  await page.goto(`${BASE}/overlap?a=${a}&b=${b}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=of money in common', { timeout: 45000 });
  await page.waitForTimeout(1000);
  await shot('06-overlap');

  // 6. compare - top 3 small caps
  await page.goto(`${BASE}/compare?funds=${smallCaps.slice(0, 3).map((f) => f.schemeCode).join(',')}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=same day, every fund', { timeout: 45000 });
  await page.waitForTimeout(2000);
  await shot('07-compare');

  // 7. tax + guide + dark mode
  await page.goto(`${BASE}/tax`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=What the taxman takes');
  await shot('08-tax');
  // 7b. my portfolio, empty state (the statement drop)
  await page.goto(`${BASE}/portfolio`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Drop your CAS statement PDF');
  await shot('08b-portfolio');
  await page.goto(`${BASE}/guide`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=in one line each');
  await shot('09-guide');

  // dark mode on fund page
  await page.goto(`${BASE}/fund/122639`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Rolling returns', { timeout: 45000 });
  await page.click('[aria-label="Switch theme"]');
  await page.waitForTimeout(1500);
  await shot('10-fund-dark');

  // mobile viewport
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await shot('11-home-mobile');

  await browser.close();

  console.log('screenshots in', OUT);
  if (errors.length) {
    console.log('\nBROWSER ERRORS:');
    for (const e of [...new Set(errors)].slice(0, 20)) console.log(' ', e);
    process.exit(1);
  }
  console.log('no browser errors');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
