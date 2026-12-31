// 화면 자동 검사: 실제 브라우저로 게임을 열어, 화면이 깨지는 곳을 찾습니다.
//   node screens.mjs                       ← 기본: 4가지 화면 크기, 일본어
//   SIZES=320x568,360x680 LANGS=ja,ko,en node screens.mjs
//   SHOTS=1 node screens.mjs               ← tools/shots/ 에 화면도 저장
// 찾는 것
//   1) 옆으로 넘치는 화면, 화면 밖으로 나간 요소
//   2) 잘린 글자 (칸보다 긴 글)
//   3) 겹친 행동 버튼, 화면 아래로 밀린 필살기 버튼
//   4) 풀이를 읽고 "다음"을 누른 뒤에 안내 글까지 한 화면에 들어오는지 (0.5.1 에서 고친 문제)
//   5) 사건 칸의 문제에 풀이 카드가 나오는지, 소식 창이 접히고 펴지는지, "모두 해제"가 되는지
// 문제가 하나라도 있으면 끝날 때 1 을 돌려줍니다 (다른 도구와 묶어 쓸 수 있게).
// 필요한 것: puppeteer-core 와 크롬 (CHROME=/경로/chrome 으로 바꿀 수 있습니다). 게임 파일은 이 도구가 직접 서버를 띄워 엽니다.
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = new URL('../', import.meta.url).pathname;
const SIZES = (process.env.SIZES || '320x568,360x680,768x1024,1024x768').split(',').map((s) => s.split('x').map(Number));
const LANGS = (process.env.LANGS || 'ja').split(',');
const SHOTS = Boolean(process.env.SHOTS);
const KEY = 'mathrpg_save_v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 게임 파일을 내어 주는 작은 서버 ----
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/index.html`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/news.json'), 'utf8'))[0].version;
const problems = [];
if (SHOTS) fs.mkdirSync(path.join(ROOT, 'tools/shots'), { recursive: true });

// 일부러 그렇게 만든 것 (화면을 읽어 주는 프로그램용 글, 화면 끝까지 닿게 한 그림과 아래쪽 줄)
const ALLOWED = /small#sr|#evArt|#scope-foot/;

// 지금 화면에서 깨진 곳을 찾아 문장으로 돌려줍니다.
const check = (page, where) => page.evaluate((where) => {
  const out = [];
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`${where}: 옆으로 넘침 ${document.documentElement.scrollWidth - innerWidth}px`);
  for (const e of document.querySelectorAll('#app *, #dialog *, #bag *, #news *')) {
    if (!vis(e) || e.closest('[hidden]') || e.closest('svg') || e.tagName === 'CANVAS') continue;
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    const name = `<${e.tagName.toLowerCase()}#${e.id || e.className}>`;
    if (r.right > innerWidth + 1.5 || r.left < -1.5) out.push(`${where}: 화면 밖 ${name} ${Math.round(r.left)}..${Math.round(r.right)}`);
    if (e.children.length === 0 && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1 && (cs.overflow !== 'visible' || cs.whiteSpace === 'nowrap')) out.push(`${where}: 잘린 글 ${name} "${e.textContent.trim().slice(0, 30)}"`);
  }
  const btns = [...document.querySelectorAll('#actions button, #ultBtn, #chainBtn')].filter(vis).map((x) => x.getBoundingClientRect());
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) { const a = btns[i], c = btns[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) out.push(`${where}: 행동 버튼이 겹침`); }
  return [...new Set(out)].slice(0, 6);
}, where);
const note = (list) => { for (const line of list) if (!ALLOWED.test(line)) problems.push(line); };

for (const [W, H] of SIZES) for (const lang of LANGS) {
  const tag = `${W}x${H} ${lang}`;
  // 페이지를 엽니다. 브라우저가 가끔 여는 도중에 페이지를 놓칠 때가 있어, 세 번까지 다시 해 봅니다.
  const open = async (save) => {
    for (let attempt = 1; ; attempt++) {
      const page = await browser.newPage();
      try {
        page.on('pageerror', (e) => problems.push(`${tag}: 스크립트 오류 ${e.message}`));
        await page.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        await page.evaluateOnNewDocument((key, s) => { localStorage.setItem(key, s); }, KEY, JSON.stringify(save));
        await page.goto(URL_, { waitUntil: 'networkidle0', timeout: 60000 });
        return page;
      } catch (e) {
        await page.close().catch(() => {});
        if (attempt >= 3) throw e;
        await sleep(1000);
      }
    }
  };
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(ROOT, 'tools/shots', `${W}x${H}-${lang}-${name}.png`) }); };
  const base = (extra = {}) => ({ v: 1, lang, tut: 'done', seenChain: true, sound: false, wins: 20, clears: 3, trueClears: 1, codex: {}, seen: {}, newsSeen: version, heroSeen: { grit: true, flash: true, sleuth: true }, tips: { shop: true, rest: true, treasure: true, relic: true, event: true }, ...extra });
  const clickNode = (page) => page.evaluate(() => { const n = [...document.querySelectorAll('#mapRows .node')].find((x) => !x.disabled && !x.classList.contains('locked')); if (n) n.click(); });
  const answer = (page, box, right = true) => page.evaluate(async (box, right) => { const Q = await import('/js/questions.js'); const c = Q.debugLast().correct; const bs = document.querySelectorAll(`${box} button`); bs[right ? c : (c + 1) % bs.length].click(); }, box, right);

  // 1) 처음 화면과 소식 창 → 범위 고르기 → 모습 고르기 → 지도. 이때의 저장 기록을 뒤의 검사에서 출발점으로 씁니다.
  let seed = null;
  {
    const page = await open(base({ newsSeen: '0.0.0' })); await sleep(500);
    note(await check(page, `${tag} 소식 창`));
    const folds = await page.evaluate(() => [...document.querySelectorAll('.news-fold')].map((h) => h.getAttribute('aria-expanded')));
    if (folds.length < 2 || folds[0] !== 'true' || folds.slice(1).some((x) => x !== 'false')) problems.push(`${tag} 소식 창: 가장 새 버전만 펴져 있어야 함 (${folds.join(',')})`);
    await page.evaluate(() => document.querySelectorAll('.news-fold')[1].click()); await sleep(150);
    if (!(await page.evaluate(() => !document.querySelectorAll('.news-list ul')[1].hidden))) problems.push(`${tag} 소식 창: 눌러도 펴지지 않음`);
    await shot(page, '1-news');
    await page.evaluate(() => document.getElementById('newsClose').click()); await sleep(200);
    note(await check(page, `${tag} 처음 화면`));
    await page.evaluate(() => document.getElementById('titleNew').click()); await sleep(500);
    note(await check(page, `${tag} 범위 고르기`));
    await page.evaluate(() => document.getElementById('scopeNone').click()); await sleep(150);
    if (!(await page.evaluate(() => document.getElementById('scopeStart').disabled))) problems.push(`${tag} 범위 고르기: 모두 해제한 뒤에도 출발 버튼이 눌림`);
    await page.evaluate(() => document.querySelector('.scope-unit').click()); await sleep(150);
    if (await page.evaluate(() => document.getElementById('scopeStart').disabled)) problems.push(`${tag} 범위 고르기: 단원을 골라도 출발 버튼이 안 눌림`);
    await shot(page, '2-scope');
    await page.evaluate(() => document.getElementById('scopeStart').click()); await sleep(500);
    note(await check(page, `${tag} 모습 고르기`));
    await shot(page, '3-hero');
    await page.evaluate(() => document.querySelector('.hero-card').click()); await sleep(600);
    for (let k = 0; k < 4; k++) { await page.evaluate(() => { const o = [...document.querySelectorAll('#evOptions button')].find((x) => !x.disabled); if (o && !document.getElementById('screenEvent').hidden) o.click(); }); await sleep(300); }
    note(await check(page, `${tag} 지도`));
    await shot(page, '4-map');
    seed = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
    await page.close();
  }
  if (!seed || !seed.run || !Array.isArray(seed.run.nodes)) { problems.push(`${tag}: 새 판을 시작하지 못함`); continue; }
  const first = seed.run.nodes.find((n) => n.floor === 0);
  const withRun = (change) => { const s = JSON.parse(JSON.stringify(seed)); const r = s.run; r.nodes = r.nodes.filter((n) => n.floor !== 0 || n.id === first.id); change(r, r.nodes.find((n) => n.id === first.id)); return s; };
  const enter = async (page) => { await page.evaluate(() => document.getElementById('titleContinue').click()); await sleep(450); await clickNode(page); await sleep(500); };

  // 2) 모습마다 전투: 행동 고르기 → 풀이를 읽고 "다음" → 필살기가 찬 화면 → 가방
  const KITS = { starter: ['pencil', 'notebook', 'dogear', 'bookmark'], grit: ['setsquare', 'kneepad', 'sneakers', 'workbook'], flash: ['bookmark', 'stopwatch', 'flashmemo', 'ruler'], sleuth: ['redpen', 'magnifier', 'checklist', 'chainbelt'] };
  // "연출 줄이기"를 켠 상태로도 한 번 봅니다. 연출이 바로 끝나서 화면을 맞추는 순서가 달라지고, 0.5.1 에서 고친 문제는 이때 나왔습니다.
  for (const [hero, calm] of [...Object.keys(KITS).map((id) => [id, false]), ['starter', true], ['grit', true]]) {
    const start = withRun((r) => { r.hero = hero; r.weakNote = 3; r.relics = KITS[hero]; r.hp = r.maxHp; });
    start.opt = { ...(start.opt || {}), calm };
    const page = await open(start);
    await enter(page); await sleep(300);
    note(await check(page, `${tag} 전투(${hero}${calm ? ', 연출 줄이기' : ''})`));
    for (let turn = 0; turn < 4; turn++) {
      if (await page.evaluate(() => !document.getElementById('ultBtn').disabled)) break;
      await page.evaluate(() => (document.querySelector('[data-action="defend"]:not(:disabled)') || document.querySelector('[data-action="basic"]')).click()); await sleep(250);
      if (turn === 0) { note(await check(page, `${tag} 문제 풀기(${hero}${calm ? ', 연출 줄이기' : ''})`)); await shot(page, `5-answer-${hero}${calm ? '-calm' : ''}`); }
      await answer(page, '#answers');
      for (let k = 0; k < 60 && (await page.evaluate(() => document.getElementById('nextBtn').hidden && document.getElementById('screenBattle').hidden === false)); k++) await sleep(150);
      if (await page.evaluate(() => document.getElementById('screenBattle').hidden)) break; // 적이 쓰러져 보상 화면으로 넘어감
      await sleep(600); // 풀이를 읽는 동안 화면이 내려가 있습니다
      if (turn === 0 && !(await page.evaluate(() => Boolean(document.querySelector('#reportSlot .report-btn'))))) problems.push(`${tag} 전투(${hero}): 풀이 카드에 신고 버튼이 없음`);
      await page.evaluate(() => document.getElementById('nextBtn').click());
      // 행동을 다시 고를 수 있을 때까지 기다립니다 (적이 공격하는 연출 동안에는 그림이 커져 있어 버튼이 밀려나 있는 것이 정상입니다)
      for (let k = 0; k < 60; k++) {
        await sleep(150);
        const state = await page.evaluate(() => (document.getElementById('screenBattle').hidden ? 'left' : !document.getElementById('nextBtn').hidden ? 'review' : [...document.querySelectorAll('#actions button')].some((x) => !x.disabled) && !document.getElementById('screenBattle').classList.contains('finale') ? 'choose' : 'busy'));
        if (state === 'left' || state === 'choose') break;
        if (state === 'review') await page.evaluate(() => document.getElementById('nextBtn').click());
      }
      await sleep(500);
      if (await page.evaluate(() => document.getElementById('screenBattle').hidden)) break;
      const low = await page.evaluate(() => Math.round(document.getElementById('notice').getBoundingClientRect().bottom - innerHeight));
      if (low > 0 && W < 820) problems.push(`${tag} 전투(${hero}${calm ? ', 연출 줄이기' : ''}): 풀이를 읽고 "다음"을 누른 뒤 안내 글이 화면 아래로 ${low}px 나감`);
    }
    if (await page.evaluate(() => !document.getElementById('screenBattle').hidden)) {
      note(await check(page, `${tag} 필살기(${hero}${calm ? ', 연출 줄이기' : ''})`));
      const fold = await page.evaluate(() => Math.round(document.getElementById('ultBtn').getBoundingClientRect().bottom - innerHeight));
      if (fold > 0) problems.push(`${tag} 필살기(${hero}${calm ? ', 연출 줄이기' : ''}): 필살기 버튼이 화면 아래로 ${fold}px 나감`);
      await shot(page, `6-battle-${hero}${calm ? '-calm' : ''}`);
      await page.evaluate(() => document.querySelector('.relic-strip')?.click()); await sleep(300);
      note(await check(page, `${tag} 가방(${hero})`));
    }
    await page.close();
  }

  // 3) ? 칸의 사건들: 처음 화면과, 첫 선택지를 고른 뒤
  for (const kind of ['weaknote', 'board', 'bet', 'dojo', 'peddler', 'locker', 'bench', 'statue']) {
    const page = await open(withRun((r, n) => { n.type = 'event'; n.mystery = kind; r.gold = 60; r.hp = Math.min(r.maxHp, 20); r.relics = ['pencil', 'ribbon', 'bag', 'eraser', 'alarm']; }));
    await enter(page);
    note(await check(page, `${tag} 사건(${kind})`));
    await page.evaluate(() => { const o = [...document.querySelectorAll('#evOptions button')].find((x) => !x.disabled); if (o) o.click(); }); await sleep(350);
    if (await page.evaluate(() => !document.getElementById('evQuiz').hidden)) {
      await answer(page, '#evAnswers'); await sleep(300);
      if (await page.evaluate(() => document.getElementById('evReview').hidden || !document.getElementById('evReviewText').textContent.trim())) problems.push(`${tag} 사건(${kind}): 맞힌 뒤에 풀이 카드가 안 나옴`);
    }
    note(await check(page, `${tag} 사건(${kind}) 고른 뒤`));
    if (kind === 'board') await shot(page, '7-event');
    await page.close();
  }
  // 4) 상점, 휴식의 복습, 보물 상자
  for (const type of ['shop', 'rest', 'treasure']) {
    const page = await open(withRun((r, n) => { n.type = type; r.gold = 90; r.hp = Math.min(r.maxHp, 20); r.relics = ['pencil', 'ribbon']; }));
    await enter(page);
    note(await check(page, `${tag} ${type}`));
    if (type === 'rest') { await page.evaluate(() => document.querySelectorAll('#evOptions button')[1].click()); await sleep(350); }
    if (type !== 'shop') {
      await answer(page, '#evAnswers', type === 'rest'); await sleep(300);
      if (await page.evaluate(() => document.getElementById('evReview').hidden)) problems.push(`${tag} ${type}: 답을 고른 뒤에 풀이 카드가 안 나옴`);
      note(await check(page, `${tag} ${type} 풀이`));
    }
    await shot(page, `8-${type}`);
    await page.close();
  }
  console.log(`끝: ${tag} · 지금까지 찾은 문제 ${problems.length}`);
}
await browser.close();
server.close();
const found = [...new Set(problems)];
console.log(found.length ? `\n문제 ${found.length}건\n${found.join('\n')}` : '\n문제 없음');
process.exit(found.length ? 1 : 0);
