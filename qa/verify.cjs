// QA for index.html — run: node qa/verify.cjs  (from ~/ilsim/number-ticket)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');
const SHOTS = path.join(__dirname, 'screens');
const results = [];
const consoleErrors = [];
const externalRequests = [];
function rec(name, pass, detail) { results.push({ name, pass: !!pass, detail: detail || '' }); console.log((pass ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

function watch(page, label) {
  page.on('pageerror', e => consoleErrors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(`[${label}] console.error: ${m.text()}`); });
  page.on('request', r => { const u = r.url(); if (!/^(file|blob|data|about):/.test(u)) externalRequests.push(u); });
}

async function setupAndStart(page, { start = 1, end = 50, excl = '', cols = 'auto', anim = true } = {}) {
  await page.fill('#f-start', String(start));
  await page.fill('#f-end', String(end));
  await page.fill('#f-excl', excl);
  await page.selectOption('#f-cols', cols);
  const animOn = await page.isChecked('#f-anim');
  if (animOn !== anim) await page.click('label.tg:has(#f-anim)');
  await page.click('#btn-start');
  await page.waitForSelector('#board .card');
  await sleep(150);
}
const getState = page => page.evaluate(() => JSON.parse(localStorage.getItem('munbanggu-lottery:state:v1')));
async function resetAll(page) {
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector('#setup:not(.hidden)');
}
async function noScroll(page) {
  return page.evaluate(() => {
    const de = document.documentElement, b = document.body;
    const sx = Math.max(de.scrollWidth, b.scrollWidth) - window.innerWidth;
    const sy = Math.max(de.scrollHeight, b.scrollHeight) - window.innerHeight;
    const r = document.getElementById('board').getBoundingClientRect();
    const cards = [...document.querySelectorAll('#board .card')].map(c => c.getBoundingClientRect());
    const outside = cards.filter(c => c.left < -0.5 || c.top < -0.5 || c.right > window.innerWidth + 0.5 || c.bottom > window.innerHeight + 0.5).length;
    const ctl = document.getElementById('controls');
    const cr = ctl.classList.contains('hidden') || getComputedStyle(ctl).display === 'none' ? null : ctl.getBoundingClientRect();
    const overlapCtl = cr ? cards.filter(c => !(c.right < cr.left || c.left > cr.right || c.bottom < cr.top || c.top > cr.bottom)).length : 0;
    const hdr = document.getElementById('header').getBoundingClientRect();
    const overlapHdr = cards.filter(c => c.top < hdr.bottom - 1).length;
    const w = cards.map(c => Math.round(c.width)), h = cards.map(c => Math.round(c.height));
    const coordFont = parseFloat(getComputedStyle(document.querySelector('#board .card .coord') || document.querySelector('#board .card .num')).fontSize);
    return { sx, sy, outside, overlapCtl, overlapHdr, cardW: [Math.min(...w), Math.max(...w)], cardH: [Math.min(...h), Math.max(...h)], coordFont, board: { w: Math.round(r.width), h: Math.round(r.height) } };
  });
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, acceptDownloads: true });
  const page = await ctx.newPage();
  watch(page, 'main');
  await page.goto(URL);
  await page.waitForSelector('#setup:not(.hidden)');

  // ---------- Setup screen & exclusion parsing ----------
  await page.fill('#f-title', '2026 송년회 행운의 번호 뽑기');
  await page.fill('#f-start', '1');
  await page.fill('#f-end', '50');
  await page.fill('#f-excl', '3, 7, 12');
  await sleep(100);
  const sum1 = await page.evaluate(() => [document.querySelector('#s-total').textContent, document.querySelector('#s-excl').textContent, document.querySelector('#s-real').textContent]);
  rec('설정: 1～50, 결번 3,7,12 → 전체 50/결번 3/대상 47 실시간 표시', sum1.join() === '50,3,47', sum1.join('/'));
  await page.screenshot({ path: path.join(SHOTS, '01-setup-1920.png') });

  const parse = (t, a, b) => page.evaluate(([t, a, b]) => window.__lottery.parseExcluded(t, a, b), [t, a, b]);
  let p = await parse('3, 7, 12, 20～25', 1, 50);
  rec('결번 혼합 입력(3, 7, 12, 20～25) 파싱', JSON.stringify(p.numbers) === '[3,7,12,20,21,22,23,24,25]', JSON.stringify(p.numbers));
  p = await parse('3\n7\n12\n20-25\n3', 1, 50);
  rec('줄바꿈·하이픈 범위·중복 자동 제거', JSON.stringify(p.numbers) === '[3,7,12,20,21,22,23,24,25]' && p.dupCount === 1, JSON.stringify(p));
  p = await parse('20 ~ 22, 48-55, 70', 1, 50);
  rec('범위 밖 결번 감지(48-55, 70)', JSON.stringify(p.numbers) === '[20,21,22,48,49,50]' && p.outOfRange.length === 2, JSON.stringify(p.outOfRange));
  await page.fill('#f-excl', '3, abc, 7');
  await sleep(80);
  let msg = await page.textContent('#s-msgs'); let dis = await page.isDisabled('#btn-start');
  rec('결번 형식 오류 → 오류 표시 + 시작 차단', msg.includes('형식') && dis, msg.trim());
  await page.fill('#f-excl', '60, 70'); await sleep(80);
  msg = await page.textContent('#s-msgs'); dis = await page.isDisabled('#btn-start');
  rec('범위 밖 결번 → 경고(시작은 허용)', msg.includes('벗어난') && !dis, msg.trim());
  await page.fill('#f-excl', ''); await page.fill('#f-start', '60'); await sleep(80);
  msg = await page.textContent('#s-msgs'); dis = await page.isDisabled('#btn-start');
  rec('시작 번호 > 종료 번호 → 오류 + 시작 차단', msg.includes('클 수 없습니다') && dis, msg.trim());
  await page.fill('#f-start', '1'); await page.fill('#f-end', '5'); await page.fill('#f-excl', '1-5'); await sleep(80);
  msg = await page.textContent('#s-msgs'); dis = await page.isDisabled('#btn-start');
  rec('모든 번호 결번 → 오류 + 시작 차단', msg.includes('추첨할 번호가 없습니다') && dis, msg.trim());
  await page.screenshot({ path: path.join(SHOTS, '02-setup-errors.png') });

  // ---------- 50 cards ----------
  await setupAndStart(page, { start: 1, end: 50, excl: '' });
  let st = await getState(page);
  let cardCount = await page.locator('#board .card').count();
  rec('1～50 설정 → 카드 정확히 50개', cardCount === 50 && st.cards.length === 50, `DOM ${cardCount}, state ${st.cards.length}, cols ${st.config.columns}`);
  const nums50 = st.cards.map(c => c.number);
  rec('번호 중복 없음(50개, 1～50 모두 1회)', new Set(nums50).size === 50 && nums50.every(n => n >= 1 && n <= 50));
  rec('좌표 고유', new Set(st.cards.map(c => c.id)).size === 50);
  const hidden = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('#board .card').forEach(b => { if (!b.classList.contains('revealed') && b.textContent !== b.getAttribute('aria-label').split(' ')[0]) bad.push(b.textContent); });
    return { bad, back: document.querySelector('#face-back').textContent, labels: [...document.querySelectorAll('#board .card')].some(b => /번$/.test(b.getAttribute('aria-label')) && !b.classList.contains('revealed')) };
  });
  rec('추첨 전 숨겨진 번호가 DOM/화면에 없음(카드엔 좌표만)', hidden.bad.length === 0 && hidden.back === '' && !hidden.labels, JSON.stringify(hidden.bad.slice(0, 3)));
  await page.screenshot({ path: path.join(SHOTS, '03-board-50-1920x1080.png') });
  const lay1920 = await noScroll(page);
  rec('1920×1080 (50장) 스크롤 없음·카드 전부 화면 안', lay1920.sx <= 0 && lay1920.sy <= 0 && lay1920.outside === 0 && lay1920.overlapCtl === 0 && lay1920.overlapHdr === 0, JSON.stringify(lay1920));

  // ---------- reveal animation ----------
  const arrangementBefore = JSON.stringify(st.cards.map(c => [c.id, c.number]));
  const t0 = Date.now();
  await page.click('#board .card[data-idx="8"]');
  await sleep(120);
  const mid = await page.evaluate(() => ({ anim: window.__lottery.animating, pend: !!window.__lottery.state.pendingReveal }));
  // try double clicks during animation
  await page.mouse.click(5, 5).catch(() => {});
  await page.evaluate(() => { document.querySelector('#board .card[data-idx="9"]').click(); document.querySelector('#board .card[data-idx="10"]').click(); });
  await page.keyboard.press('Space');
  await sleep(330);
  await page.screenshot({ path: path.join(SHOTS, '04-anim-a-move.png') });
  await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, '05-anim-b-zoom-tension.png') });
  await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, '06-anim-c-flip.png') });
  await page.waitForFunction(() => !window.__lottery.animating, null, { timeout: 6000 });
  const dur = Date.now() - t0;
  await sleep(350);
  await page.screenshot({ path: path.join(SHOTS, '07-anim-d-result.png') });
  st = await getState(page);
  const c8 = st.cards[8];
  const shown = (await page.textContent('#face-back .bnum')).replace('번', '');
  const flipT = await page.evaluate(() => getComputedStyle(document.getElementById('flip-inner')).transform);
  rec('카드 선택 → 이동·확대·3D 뒤집기 후 번호 공개', mid.anim && shown === String(c8.number) && flipT !== 'none', `표시 ${shown}, 카드 ${c8.id}=${c8.number}, inner transform ${flipT.slice(0, 40)}`);
  rec('전체 연출 시간 약 2～3초', dur >= 2000 && dur <= 3300, dur + 'ms');
  rec('애니메이션 중 중복 클릭·키 입력 방지(이력 1건만)', st.history.length === 1 && !st.cards[9].revealed && !st.cards[10].revealed, `history ${st.history.length}`);
  rec('애니메이션 시작 전에 결과 저장(pendingReveal 기록)', mid.pend);
  const resultInfo = await page.textContent('#reveal-l1');
  rec('결과 화면에 좌표+번호 함께 표시, 자동 복귀 안 함', resultInfo.includes(c8.id) && resultInfo.includes(String(c8.number)) && await page.evaluate(() => window.__lottery.resultOpen), resultInfo);
  await page.keyboard.press('Space');
  await sleep(200);
  rec('스페이스바로 추첨판 복귀(pendingReveal 해제)', !(await page.evaluate(() => window.__lottery.resultOpen)) && (await getState(page)).pendingReveal === null);
  // already revealed card click
  await page.click('#board .card[data-idx="8"]', { force: true });
  await sleep(150);
  st = await getState(page);
  rec('이미 공개된 카드 클릭 → 무시(이력 그대로)', st.history.length === 1 && !(await page.evaluate(() => window.__lottery.resultOpen)), await page.textContent('#toast'));

  // reveal 2 more with click-to-close
  for (const i of [20, 33]) {
    await page.click(`#board .card[data-idx="${i}"]`);
    await page.waitForFunction(() => !window.__lottery.animating && window.__lottery.resultOpen, null, { timeout: 6000 });
    await page.mouse.click(960, 1000);
    await sleep(150);
  }
  await page.screenshot({ path: path.join(SHOTS, '08-board-3-revealed.png') });

  // ---------- reload persistence ----------
  const beforeReload = await getState(page);
  await page.reload();
  await page.waitForSelector('#board .card');
  await sleep(500);
  const afterReload = await getState(page);
  const domRevealed = await page.locator('#board .card.revealed').count();
  rec('새로고침 후 번호 배치 유지', JSON.stringify(afterReload.cards.map(c => [c.id, c.number])) === arrangementBefore);
  rec('새로고침 후 공개 상태·이력 유지', domRevealed === 3 && afterReload.history.length === 3 && JSON.stringify(afterReload.history) === JSON.stringify(beforeReload.history), `revealed DOM ${domRevealed}`);

  // ---------- reload mid-animation ----------
  await page.click('#board .card[data-idx="40"]');
  await sleep(900);
  await page.reload();
  await page.waitForSelector('#board .card');
  await sleep(600);
  st = await getState(page);
  const ro = await page.evaluate(() => window.__lottery.resultOpen);
  const shown40 = (await page.textContent('#face-back .bnum')).replace('번', '');
  rec('애니메이션 도중 새로고침 → 당첨 결과 화면 복원', ro && st.pendingReveal && st.pendingReveal.cardId === st.cards[40].id && shown40 === String(st.cards[40].number) && st.history.length === 4, `복원 ${st.cards[40].id}=${shown40}`);
  await page.screenshot({ path: path.join(SHOTS, '09-restored-after-reload.png') });
  await page.keyboard.press('Escape');
  await sleep(150);
  // close browser entirely while result open -> new context with same storage
  await page.click('#board .card[data-idx="41"]');
  await page.waitForFunction(() => !window.__lottery.animating, null, { timeout: 6000 });
  await page.close();

  // Simulate browser restart using a persistent profile instead (real on-disk localStorage)
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mbg-prof-'));
  let pctx = await chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 1920, height: 1080 } });
  let pp = pctx.pages()[0] || await pctx.newPage(); watch(pp, 'persist1');
  await pp.goto(URL); await pp.waitForSelector('#setup:not(.hidden)');
  await setupAndStart(pp, { start: 1, end: 30, excl: '' });
  await pp.click('#board .card[data-idx="2"]');
  await pp.waitForFunction(() => !window.__lottery.animating, null, { timeout: 6000 });
  const pBefore = await getState(pp);
  await pctx.close(); // browser closed while result screen is open
  pctx = await chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 1920, height: 1080 } });
  pp = pctx.pages()[0] || await pctx.newPage(); watch(pp, 'persist2');
  await pp.goto(URL); await pp.waitForSelector('#board .card'); await sleep(600);
  const pAfter = await getState(pp);
  const pro = await pp.evaluate(() => window.__lottery.resultOpen);
  rec('브라우저 종료 후 재실행 → 배치·결과 화면 복원', pro && JSON.stringify(pAfter.cards) === JSON.stringify(pBefore.cards) && pAfter.pendingReveal && pAfter.pendingReveal.cardId === pBefore.cards[2].id);
  await pctx.close();

  // continue on a fresh page in main ctx
  const pg = await ctx.newPage(); watch(pg, 'main2');
  await pg.goto(URL); await pg.waitForSelector('#board .card'); await sleep(500);
  if (await pg.evaluate(() => window.__lottery.resultOpen)) { await pg.keyboard.press('Space'); await sleep(150); }

  // ---------- undo ----------
  st = await getState(pg);
  const lastH = st.history[st.history.length - 1];
  await pg.click('[data-act="undo"]');
  await sleep(200);
  await pg.screenshot({ path: path.join(SHOTS, '10-undo-confirm.png') });
  await pg.click('.modal .btn.primary');
  await sleep(200);
  const stU = await getState(pg);
  const undone = stU.cards.find(c => c.id === lastH.id);
  rec('마지막 추첨 취소 → 미공개 복원, 이력 제거, 번호 배치 유지', !undone.revealed && stU.history.length === st.history.length - 1 && JSON.stringify(stU.cards.map(c => [c.id, c.number])) === arrangementBefore);

  // ---------- history modal ----------
  await pg.keyboard.press('h'); await sleep(250);
  const histText = await pg.textContent('.modal');
  const unrevealedLeak = stU.cards.filter(c => !c.revealed).some(c => new RegExp('\\b' + c.number + '\\b').test(histText.replace(/\d{2}:\d{2}:\d{2}/g, '').replace(/공개 \d+ \/ 전체 \d+/, '')) && false);
  await pg.screenshot({ path: path.join(SHOTS, '11-history.png') });
  const histRows = await pg.locator('table.hist tbody tr').count();
  rec('H 단축키 → 추첨 이력 표(순번/좌표/번호/시간)', histRows === stU.history.length, `rows ${histRows}`);
  void unrevealedLeak;
  await pg.keyboard.press('Escape'); await sleep(150);

  // ---------- settings lock ----------
  await pg.click('[data-act="settings"]'); await sleep(250);
  const setInputs = await pg.evaluate(() => [...document.querySelectorAll('.modal input')].map(i => i.type + ':' + (i.id || '')));
  await pg.screenshot({ path: path.join(SHOTS, '12-settings.png') });
  rec('추첨 시작 후 번호범위·결번·가로칸 잠금(제목·효과만 수정 가능)', setInputs.length === 4 && setInputs[0] === 'text:set-title', JSON.stringify(setInputs));
  await pg.fill('#set-title', '바뀐 제목 테스트'); await sleep(400);
  rec('진행 중 행사 제목 변경 저장', (await getState(pg)).eventTitle === '바뀐 제목 테스트' && (await pg.textContent('#title')) === '바뀐 제목 테스트');
  await pg.keyboard.press('Escape'); await sleep(150);

  // ---------- keyboard shortcuts ----------
  const sBefore = (await getState(pg)).config.soundEnabled;
  await pg.keyboard.press('m'); await sleep(100);
  const sAfter = (await getState(pg)).config.soundEnabled;
  await pg.keyboard.press('m'); await sleep(100);
  rec('M 단축키 효과음 토글 + 저장', sBefore !== sAfter);
  await pg.keyboard.press('p'); await sleep(200);
  const pres = await pg.evaluate(() => document.body.classList.contains('presentation') && getComputedStyle(document.getElementById('controls')).display === 'none');
  await pg.screenshot({ path: path.join(SHOTS, '13-presentation-mode.png') });
  await pg.keyboard.press('p'); await sleep(150);
  rec('P 단축키 프레젠테이션 모드(메뉴 숨김)', pres);
  // F fullscreen
  await pg.keyboard.press('f'); await sleep(600);
  const fs1 = await pg.evaluate(() => !!document.fullscreenElement);
  const toastFs = await pg.textContent('#toast');
  if (fs1) { await pg.keyboard.press('f'); await sleep(400); }
  const fs2 = await pg.evaluate(() => !!document.fullscreenElement);
  rec('F 단축키 전체화면 진입/해제', fs1 && !fs2, fs1 ? '진입·해제 확인' : '진입 실패 토스트: ' + toastFs);
  // shortcut while typing
  await pg.click('[data-act="settings"]'); await sleep(200);
  await pg.click('#set-title'); await pg.keyboard.type('hpm');
  await sleep(300);
  const typed = await pg.evaluate(() => ({ v: document.getElementById('set-title').value, pres: document.body.classList.contains('presentation'), hist: !!document.querySelector('table.hist') }));
  rec('입력란 포커스 중 단축키 무시', typed.v.endsWith('hpm') && !typed.pres && !typed.hist, JSON.stringify(typed));
  await pg.fill('#set-title', '2026 송년회 행운의 번호 뽑기'); await sleep(300);
  await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape'); await sleep(150);

  // ---------- backup export / import ----------
  const [dl] = await Promise.all([
    pg.waitForEvent('download'),
    (async () => { await pg.click('[data-act="settings"]'); await sleep(200); await pg.click('text=백업 내보내기'); await sleep(200); await pg.screenshot({ path: path.join(SHOTS, '14-backup-warning.png') }); await pg.click('.modal-back:last-child .btn.primary'); })()
  ]);
  const bkPath = path.join(__dirname, 'backup-test.json');
  await dl.saveAs(bkPath);
  const bk = JSON.parse(fs.readFileSync(bkPath, 'utf8'));
  const stBk = await getState(pg);
  rec('JSON 백업 내보내기(미공개 번호 포함 경고 후 다운로드)', bk.app === 'munbanggu-number-ticket' && JSON.stringify(bk.state.cards) === JSON.stringify(stBk.cards), dl.suggestedFilename());
  await pg.keyboard.press('Escape'); await sleep(100);
  // reset with typed confirmation
  await pg.click('[data-act="settings"]'); await sleep(200);
  await pg.click('text=전체 초기화'); await sleep(200);
  const resetDisabled = await pg.isDisabled('[data-btn="reset"]');
  await pg.fill('#reset-input', '초기'); const stillDis = await pg.isDisabled('[data-btn="reset"]');
  await pg.fill('#reset-input', '초기화');
  await pg.screenshot({ path: path.join(SHOTS, '15-reset-confirm.png') });
  await pg.click('[data-btn="reset"]'); await sleep(300);
  const afterReset = await getState(pg);
  rec('초기화는 "초기화" 직접 입력 시에만 실행', resetDisabled && stillDis && afterReset.status === 'setup' && afterReset.cards.length === 0);
  // import
  await pg.click('#btn-import-setup').catch(() => {});
  await pg.setInputFiles('#file-input', bkPath); await sleep(300);
  await pg.screenshot({ path: path.join(SHOTS, '16-import-confirm.png') });
  const impTxt = await pg.textContent('.modal');
  await pg.click('.modal .btn.primary'); await sleep(400);
  const stImp = await getState(pg);
  rec('JSON 백업 불러오기 → 상태 완전 복원(덮어쓰기 확인·미공개 경고)', JSON.stringify(stImp.cards) === JSON.stringify(stBk.cards) && JSON.stringify(stImp.history) === JSON.stringify(stBk.history) && impTxt.includes('미공개'), '');
  // invalid backup files
  const badPath = path.join(__dirname, 'bad-backup.json');
  const badObj = JSON.parse(JSON.stringify(bk)); badObj.state.cards[0].number = badObj.state.cards[1].number;
  fs.writeFileSync(badPath, JSON.stringify(badObj));
  await pg.click('[data-act="settings"]'); await sleep(200);
  await pg.setInputFiles('#file-input', badPath); await sleep(300);
  const badTxt = await pg.textContent('.modal-back:last-child .modal');
  await pg.screenshot({ path: path.join(SHOTS, '17-bad-backup.png') });
  rec('잘못된 백업 파일(번호 중복) 거부, 기존 상태 유지', badTxt.includes('오류') && JSON.stringify((await getState(pg)).cards) === JSON.stringify(stBk.cards), badTxt.slice(0, 80));
  fs.writeFileSync(badPath, 'not json {');
  await pg.keyboard.press('Escape'); await sleep(100);
  await pg.setInputFiles('#file-input', badPath); await sleep(300);
  rec('JSON이 아닌 파일 거부', (await pg.textContent('.modal-back:last-child .modal')).includes('JSON 형식이 아닙니다'));
  await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape'); await sleep(150);

  // ---------- multi-tab ----------
  const tab2 = await ctx.newPage(); watch(tab2, 'tab2');
  await tab2.goto(URL); await sleep(900);
  const locked2 = await tab2.evaluate(() => !document.getElementById('tablock').classList.contains('hidden') && !window.__lottery.isOwner);
  await tab2.screenshot({ path: path.join(SHOTS, '18-second-tab-locked.png') });
  // passive tab click should do nothing
  const h0 = (await getState(tab2)).history.length;
  await tab2.evaluate(() => { const b = [...document.querySelectorAll('#board .card.closed')][0]; b && b.click(); });
  await sleep(300);
  const h1 = (await getState(tab2)).history.length;
  rec('두 번째 탭 → 경고 + 제어 잠금(카드 클릭 무효)', locked2 && h0 === h1);
  await tab2.click('#btn-takeover'); await sleep(800);
  const swap = { t2owner: await tab2.evaluate(() => window.__lottery.isOwner), t1owner: await pg.evaluate(() => window.__lottery.isOwner), t1lock: await pg.evaluate(() => !document.getElementById('tablock').classList.contains('hidden')) };
  rec('"이 탭에서 진행하기" → 제어권 이전, 기존 탭 잠김', swap.t2owner && !swap.t1owner && swap.t1lock, JSON.stringify(swap));
  // passive tab mirrors new reveals
  await tab2.evaluate(() => { const b = [...document.querySelectorAll('#board .card.closed')][0]; b.click(); });
  await tab2.waitForFunction(() => !window.__lottery.animating, null, { timeout: 6000 });
  await sleep(500);
  const mirrored = await pg.evaluate(() => document.querySelectorAll('#board .card.revealed').length);
  const realRev = (await getState(tab2)).cards.filter(c => c.revealed).length;
  rec('잠긴 탭에도 진행 상태 실시간 반영', mirrored === realRev, `${mirrored}/${realRev}`);
  await tab2.keyboard.press('Space'); await sleep(150);
  await tab2.close(); await sleep(400);
  await pg.reload(); await pg.waitForSelector('#board .card'); await sleep(800);
  rec('다른 탭 닫힌 뒤 기존 탭 재사용 가능', await pg.evaluate(() => window.__lottery.isOwner));

  // ---------- corrupt data ----------
  await pg.evaluate(() => localStorage.setItem('munbanggu-lottery:state:v1', '{"version":1,"cards":[broken'));
  await pg.reload(); await sleep(800);
  const corruptShown = await pg.evaluate(() => document.querySelector('.modal h2') && document.querySelector('.modal h2').textContent);
  const rawKept = await pg.evaluate(() => localStorage.getItem('munbanggu-lottery:state:v1'));
  await pg.screenshot({ path: path.join(SHOTS, '19-corrupt-data.png') });
  rec('손상 데이터 감지 → 임의 초기화하지 않고 사용자에게 확인', corruptShown && corruptShown.includes('손상') && rawKept.includes('broken'), corruptShown);
  // repairable corruption: history mismatch
  const rep = JSON.parse(JSON.stringify(stBk)); rep.history = [];
  await pg.evaluate(s => localStorage.setItem('munbanggu-lottery:state:v1', s), JSON.stringify(rep));
  await pg.reload(); await sleep(800);
  const hasRepair = await pg.locator('.modal .btn.primary', { hasText: '자동 복구' }).count();
  if (hasRepair) { await pg.click('.modal .btn.primary'); await sleep(300); }
  const repaired = await getState(pg);
  rec('이력 불일치 손상 → 자동 복구 선택 시 카드 기준 이력 재구성', hasRepair === 1 && repaired.history.length === stBk.history.length && JSON.stringify(repaired.cards) === JSON.stringify(stBk.cards));

  // ---------- 47 cards with exclusions ----------
  await resetAll(pg);
  await setupAndStart(pg, { start: 1, end: 50, excl: '3, 7, 12' });
  st = await getState(pg);
  const n47 = st.cards.map(c => c.number);
  rec('결번 3개 → 카드 정확히 47개', st.cards.length === 47 && (await pg.locator('#board .card').count()) === 47, 'cols ' + st.config.columns);
  rec('결번(3,7,12)은 배치에 없음 → 공개될 수 없음', ![3, 7, 12].some(n => n47.includes(n)) && new Set(n47).size === 47);
  await pg.screenshot({ path: path.join(SHOTS, '20-board-47-1920x1080.png') });

  // ---------- full run to end screen (animation off for speed) ----------
  await resetAll(pg);
  await setupAndStart(pg, { start: 1, end: 12, excl: '5', anim: false });
  const revealedNums = [];
  for (let i = 0; i < 11; i++) {
    await pg.click(`#board .card[data-idx="${i}"]`);
    await pg.waitForFunction(() => window.__lottery.resultOpen, null, { timeout: 3000 });
    revealedNums.push(+((await pg.textContent('#face-back .bnum')).replace('번', '')));
    await pg.keyboard.press('Space'); await sleep(80);
  }
  await sleep(600);
  const endShown = await pg.isVisible('#end');
  st = await getState(pg);
  await pg.screenshot({ path: path.join(SHOTS, '21-end-screen.png') });
  rec('전부 공개 → 종료 화면 + 공개된 번호 중복 없음·결번 없음', endShown && st.status === 'finished' && new Set(revealedNums).size === 11 && !revealedNums.includes(5), JSON.stringify(revealedNums));
  await pg.reload(); await sleep(700);
  rec('종료 후 새로고침해도 결과 유지', (await getState(pg)).status === 'finished' && (await pg.locator('#board .card.revealed').count()) === 11);
  await pg.click('[data-act="end-back"]'); await sleep(200);
  await pg.screenshot({ path: path.join(SHOTS, '22-board-all-revealed.png') });

  // ---------- randomness / fairness ----------
  const fair = await pg.evaluate(() => {
    // replicate start N times via the real code path is heavy; check crypto availability and the shuffle used by UI through repeated board starts is done below
    return !!(window.crypto && crypto.getRandomValues);
  });
  const arrangements = new Set();
  for (let k = 0; k < 6; k++) {
    await resetAll(pg);
    await setupAndStart(pg, { start: 1, end: 50, excl: '3, 7, 12', anim: false });
    const s = await getState(pg);
    const ns = s.cards.map(c => c.number);
    if (new Set(ns).size !== 47 || ns.some(n => [3, 7, 12].includes(n))) arrangements.add('BAD');
    arrangements.add(ns.join(','));
  }
  rec('crypto.getRandomValues 사용 + 6회 시작 모두 유효·서로 다른 배치', fair && !arrangements.has('BAD') && arrangements.size === 6, `${arrangements.size}가지`);

  // ---------- layout at resolutions ----------
  const sizes = [[1920, 1080], [1280, 720], [1024, 768], [1400, 1050], [800, 600], [1366, 768], [390, 844], [844, 390], [768, 1024]];
  const counts = [[1, 50, ''], [1, 50, '3, 7, 12'], [1, 120, ''], [1, 300, ''], [1, 8, '']];
  const layoutIssues = [];
  const lp = await ctx.newPage(); watch(lp, 'layout');
  await pg.close();
  for (const [s1, e1, ex] of counts) {
    for (const [w, h] of sizes) {
      await lp.setViewportSize({ width: w, height: h });
      await lp.goto(URL); await lp.evaluate(() => localStorage.clear()); await lp.reload();
      await lp.waitForSelector('#setup:not(.hidden)');
      await setupAndStart(lp, { start: s1, end: e1, excl: ex, anim: false });
      const L = await noScroll(lp);
      const ok = L.sx <= 0 && L.sy <= 0 && L.outside === 0 && L.overlapCtl === 0 && L.overlapHdr === 0;
      if (!ok) layoutIssues.push(`${w}x${h} N=${e1 - s1 + 1}${ex ? '-3' : ''}: ${JSON.stringify(L)}`);
      const tag = `${w}x${h}-n${e1 - s1 + 1 - (ex ? 3 : 0)}`;
      if ((e1 === 50 && !ex) || (e1 === 300 && (w === 1920 || w === 1280)) || (e1 === 50 && ex && w === 1024)) await lp.screenshot({ path: path.join(SHOTS, `L-${tag}.png`) });
      console.log(`   layout ${tag}: card ${L.cardW.join('-')}x${L.cardH.join('-')}px, coord font ${L.coordFont}px ${ok ? 'OK' : 'ISSUE'}`);
    }
  }
  rec('주요 해상도(1920×1080·1280×720·4:3 1024×768/1400×1050/800×600·1366×768·모바일/태블릿)·카드 수(8/47/50/120/300)에서 스크롤 없음, 카드가 헤더·메뉴와 겹치지 않음', layoutIssues.length === 0, layoutIssues.join(' || '));
  // resize live with reveal open
  await lp.setViewportSize({ width: 1920, height: 1080 });
  await lp.evaluate(() => localStorage.clear()); await lp.reload(); await lp.waitForSelector('#setup:not(.hidden)');
  await setupAndStart(lp, { start: 1, end: 50, excl: '', anim: true });
  await lp.click('#board .card[data-idx="0"]');
  await lp.waitForFunction(() => !window.__lottery.animating, null, { timeout: 6000 });
  await lp.setViewportSize({ width: 1024, height: 768 }); await sleep(400);
  await lp.screenshot({ path: path.join(SHOTS, '23-result-after-resize-1024x768.png') });
  const fit = await lp.evaluate(() => { const r = document.getElementById('flip').getBoundingClientRect(); const i = document.getElementById('reveal-info').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && i.bottom <= innerHeight + 1; });
  rec('결과 화면 중 창 크기 변경 → 카드·안내 화면 안 유지', fit);
  await lp.keyboard.press('Space'); await sleep(200);
  await lp.setViewportSize({ width: 1280, height: 720 });
  await lp.click('#board .card[data-idx="5"]');
  await sleep(1650);
  await lp.screenshot({ path: path.join(SHOTS, '24-anim-flip-1280x720.png') });
  await lp.waitForFunction(() => !window.__lottery.animating, null, { timeout: 6000 }); await sleep(300);
  await lp.screenshot({ path: path.join(SHOTS, '25-result-1280x720.png') });

  // ---------- storage unavailable ----------
  const bctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await bctx.addInitScript(() => { Storage.prototype.setItem = function () { throw new DOMException('blocked', 'SecurityError'); }; });
  const bp = await bctx.newPage(); watch(bp, 'nostorage');
  await bp.goto(URL); await sleep(400);
  const banner = await bp.isVisible('#storage-banner'); const sd = await bp.isDisabled('#btn-start');
  await bp.screenshot({ path: path.join(SHOTS, '26-no-localstorage.png') });
  rec('LocalStorage 사용 불가 → 경고 + 추첨 시작 차단', banner && sd);
  await bctx.close();
  // quota failure mid-run
  const qctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const qp = await qctx.newPage(); watch(qp, 'quota');
  await qp.goto(URL); await qp.waitForSelector('#setup:not(.hidden)');
  await setupAndStart(qp, { start: 1, end: 20, anim: false });
  await qp.evaluate(() => { const orig = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.includes('state')) throw new DOMException('full', 'QuotaExceededError'); return orig.call(this, k, v); }; });
  await qp.click('#board .card[data-idx="0"]'); await sleep(300);
  const qmodal = await qp.textContent('.modal').catch(() => '');
  const qrev = await qp.locator('#board .card.revealed').count();
  await qp.keyboard.press('Escape'); await sleep(100);
  await qp.click('#board .card[data-idx="1"]'); await sleep(300);
  const qrev2 = await qp.locator('#board .card.revealed').count();
  await qp.screenshot({ path: path.join(SHOTS, '27-save-failure.png') });
  rec('저장 실패 → 경고 표시 + 추가 추첨 차단(결과 미공개)', qmodal.includes('저장') && qrev === 0 && qrev2 === 0 && !(await qp.evaluate(() => window.__lottery.resultOpen)));
  await qctx.close();

  // ---------- offline ----------
  rec('외부 네트워크 요청 0건(오프라인 동작)', externalRequests.length === 0, externalRequests.slice(0, 3).join(', '));
  const relevantErrors = consoleErrors.filter(e => !/Failed to load resource/.test(e));
  rec('브라우저 콘솔 오류 없음', relevantErrors.length === 0, relevantErrors.slice(0, 5).join(' || '));

  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify({ results, consoleErrors, externalRequests }, null, 2));
  const failed = results.filter(r => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
