// QA for capsule machine view — run: node qa/capsule-test.cjs
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
const SH = n => path.join(__dirname, 'screens', n);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (n, c, d='') => { console.log((c?'PASS':'FAIL')+' | '+n+(d?' | '+d:'')); if(!c) fails++; };
const st = p => p.evaluate(() => window.__lottery.state);
const waitShown = p => p.waitForFunction(() => window.__lottery.resultOpen && !window.__lottery.animating, null, { timeout: 15000 });
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForSelector('#setup:not(.hidden)'); await sleep(400);
  await page.click('#btn-start'); await page.waitForSelector('#board .card');
  // draw 2 on board
  for (let i = 0; i < 2; i++){ await page.locator('#board .card.closed').first().click(); await sleep(3500); await page.keyboard.press('Space'); await sleep(300); }
  ok('board drew 2', (await st(page)).history.length === 2);
  await page.keyboard.press('c'); await sleep(500);
  ok('capsule view shown', await page.isVisible('#capsule-wrap') && !(await page.isVisible('#board-wrap')));
  ok('28 balls', await page.locator('#cap-balls .ball').count() === 28, String(await page.locator('#cap-balls .ball').count()));
  ok('plate says 28', await page.textContent('#cap-left') === '28');
  await page.screenshot({ path: SH('capsule-idle.png') });
  ok('3D renderer active', await page.evaluate(() => document.querySelector('#capsule-wrap').classList.contains('cap3d-on')));
  await page.click('#cap-go'); await sleep(700);
  await page.screenshot({ path: SH('capsule-shake.png') });
  await sleep(1300);
  await page.screenshot({ path: SH('capsule-drop.png') });
  await waitShown(page); await sleep(300);
  await page.screenshot({ path: SH('capsule-reveal.png') });
  const s3 = await st(page);
  ok('capsule drew 1 (3 total)', s3.history.length === 3);
  ok('reveal says ball', (await page.textContent('#reveal-l1')).includes('공의 번호'));
  await page.keyboard.press('Space'); await sleep(400);
  ok('27 balls after', await page.locator('#cap-balls .ball').count() === 27);
  // space draws in capsule view
  await page.keyboard.press('Space'); await sleep(300); await waitShown(page); await page.keyboard.press('Space'); await sleep(400);
  ok('space draws (4 total)', (await st(page)).history.length === 4);
  // undo returns ball
  await page.click('[data-act="undo"]'); await sleep(300);
  const confirm = page.locator('#modals .btn.primary'); if (await confirm.count()) { await confirm.first().click(); await sleep(300); }
  ok('undo returns ball', await page.locator('#cap-balls .ball').count() === 27, String(await page.locator('#cap-balls .ball').count()) + ' hist ' + (await st(page)).history.length);
  // back to board keeps progress
  await page.keyboard.press('c'); await sleep(400);
  const revealedOnBoard = await page.locator('#board .card.revealed').count();
  ok('board shows same progress', revealedOnBoard === (await st(page)).history.length, String(revealedOnBoard));
  // view remembered per board
  await page.keyboard.press('c'); await sleep(300);
  await page.keyboard.press('s'); await sleep(300);
  ok('kids board in board view', await page.isVisible('#setup'));
  await page.keyboard.press('s'); await sleep(300);
  ok('adult remembers capsule view', await page.isVisible('#capsule-wrap'));
  await page.reload(); await sleep(800);
  ok('reload keeps capsule view', await page.isVisible('#capsule-wrap'));
  await page.setViewportSize({ width: 820, height: 1180 }); await sleep(400);
  await page.screenshot({ path: SH('capsule-portrait.png') });
  ok('no page errors', errs.length === 0, errs.join('; '));
  await b.close(); process.exit(fails ? 1 : 0);
})();
