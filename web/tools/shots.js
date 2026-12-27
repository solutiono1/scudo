#!/usr/bin/env node
'use strict';
// Runs the three samples for real and photographs their reports for the landing page. Needs Playwright.
//   node web/tools/shots.js http://localhost:8080 OUT_DIR
const { chromium } = require('playwright');
const [base, out] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const start = async (sample) => (await (await fetch(`${base}/api/checks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sample }) })).json()).id;
  await Promise.all(['open-folder', 'install-thief', 'clean'].map(async (sample) => {
    const id = await start(sample);
    for (const [end, width, height] of [['', 1280, 800], ['-phone', 390, 900]]) {
      const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
      await c.addInitScript(() => localStorage.setItem('notice', 'read'));
      const p = await c.newPage(); await p.goto(`${base}/r/${id}`); await p.locator('#report').waitFor({ timeout: 170000 }); await p.waitForTimeout(400);
      console.log(sample, await p.locator('#headline').textContent());
      await p.screenshot({ path: `${out}/${sample}${end}.png`, fullPage: true, clip: { x: 0, y: 100, width, height } }); // from just below the floating menu await c.close();
    }
  }));
  await b.close();
})();
