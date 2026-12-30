// 실험 "오답의 그림자"의 화면 검사: 실제 브라우저로 그림자가 나오는 화면을 열어 넘침과 잘린 글을 찾고 tools/shots 에 저장합니다.
//   node shadow-shots.mjs            SIZES=360x680,1024x768 으로 크기를 바꿀 수 있습니다
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = new URL('../', import.meta.url).pathname;
const SIZES = (process.env.SIZES || '320x568,360x680,412x915,768x1024,1024x768').split(',').map((s) => s.split('x').map(Number));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(ROOT, 'tools/shots'), { recursive: true });
const problems = [];
for (const [W, H] of SIZES) {
  const context = await browser.createBrowserContext(); // 크기마다 저장이 빈 채로
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${W}x${H}: 스크립트 오류 ${e.message}`));
  await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => { if (!localStorage.getItem('mathrpg_shadow_v1')) localStorage.setItem('mathrpg_shadow_v1', JSON.stringify({ v: 1, lang: 'ko', tut: 'done', seenChain: true, sound: false, music: false, wins: 1, codex: {}, seen: {}, tips: { shop: true, rest: true, relic: true } })); });
  await page.goto(url, { waitUntil: 'networkidle0' });
  const shot = async (name) => {
    await sleep(500);
    for (const line of await page.evaluate(() => {
      const out = [];
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`옆으로 넘침 ${document.documentElement.scrollWidth - innerWidth}`);
      for (const e of document.querySelectorAll('#app *, #dialog *')) {
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height || e.closest('[hidden], svg, .sr') || e.tagName === 'CANVAS' || e.closest('#evArt')) continue;
        const id = `<${e.tagName.toLowerCase()} ${e.id || e.className}>`;
        if (r.right > innerWidth + 1.5 || r.left < -1.5) out.push(`화면 밖 ${id}`);
        if (!e.children.length && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') out.push(`잘린 글 ${id} ${e.textContent.trim().slice(0, 30)}`);
      }
      const labels = [...document.querySelectorAll('#mapRows .node small')].map((e) => [e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.width);
      for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) { const [a, p] = labels[i], [b, q] = labels[j]; if (p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom) out.push(`이름표가 겹침 ${a} / ${b}`); }
      return [...new Set(out)];
    })) problems.push(`${W}x${H} ${name}: ${line}`);
    await page.screenshot({ path: path.join(ROOT, `tools/shots/${W}x${H}-${name}.png`) });
  };
  const click = (sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
  const see = (sel) => page.waitForFunction((s) => { const e = document.querySelector(s); return e && e.getBoundingClientRect().height > 0; }, { timeout: 15000 }, sel);
  // 저장을 고쳐 원하는 자리에서 다시 엽니다
  const jump = async (edit) => {
    await page.evaluate(`(() => { const d = JSON.parse(localStorage.getItem('mathrpg_shadow_v1')); const r = d.run; (${edit})(d, r); const s = JSON.stringify(d); window.sttWiped = true; localStorage.setItem('mathrpg_shadow_v1', s); })()`);
    await page.reload({ waitUntil: 'networkidle0' });
    await shot('0-title');
    await click('#titleContinue');
  };
  const answer = async (right) => {
    await see('#answers button');
    await page.evaluate(async (ok) => { const q = (await import('./js/questions.js')).debugLast(); [...document.querySelectorAll('#answers button')][ok ? q.correct : (q.correct + 1) % q.options.length].click(); }, right);
  };
  await click('#titleNew');
  await see('#mapRows .node.open');
  // 한 층을 싸워 이깁니다. miss 이면 첫 문제를 틀립니다. 돌려주는 값: 틀린 유형과 풀이 아래의 줄
  const floorWin = async (miss, name) => {
    await click('#mapRows .node.open');
    let got = null;
    for (let i = 0; i < 80; i++) {
      await sleep(400);
      const state = await page.evaluate(() => { const v = (q) => { const e = document.querySelector(q); return Boolean(e && e.getClientRects().length); }; return { a: v('#answers button:not(:disabled)'), n: v('#nextBtn'), b: v('#screenBattle'), e: v('#screenEvent'), note: v('#shadowNote') ? document.getElementById('shadowNote').textContent : '' }; });
      if (state.e) break;
      if (state.n) {
        if (miss && got && !got.done) {
          got.note = state.note; got.done = true;
          await shot(name);
          const tap = await page.evaluate(() => { const b = document.getElementById('nextBtn'); const r0 = b.getBoundingClientRect(); const inView = r0.bottom <= innerHeight + 1; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { inView, hit: b.contains(e) }; });
          if (!tap.hit) problems.push(`${W}x${H} ${name}: "다음" 버튼이 가려짐`);
          if (!tap.inView) console.log(`${W}x${H} ${name}: "다음"을 누르려면 조금 내려야 함`);
        }
        await click('#nextBtn');
      } else if (state.a) {
        const wrong = miss && !got;
        const type = await page.evaluate(async () => (await import('./js/questions.js')).debugLast().type);
        await answer(!wrong);
        if (wrong) got = { type, note: '' };
      } else if (state.b) await page.evaluate(() => { const b = document.querySelector('[data-action="skill"]'); if (!b.disabled) b.click(); });
    }
    await click('#evOptions button');
    await sleep(500);
    return got;
  };
  const slot3 = () => page.evaluate(() => { const r = JSON.parse(localStorage.getItem('mathrpg_shadow_v1')).run; return r.nodes.find((n) => n.slot).shadow; });
  const dialogOpen = () => page.evaluate(() => { const e = document.querySelector('#dialogButtons button'); return Boolean(e && e.getClientRects().length); });
  const a = await floorWin(true, '1-note');
  if (a.note !== '이 유형이 그림자가 되어 3층에서 기다립니다.') problems.push(`${W}x${H}: 풀이 아래의 줄이 "${a.note}"`);
  await see('#dialogButtons button');
  await shot('1-born');
  await click('#dialogButtons button');
  if (await page.evaluate(() => document.querySelectorAll('.node.is-shadow').length) !== 1) problems.push(`${W}x${H}: 1층 뒤의 지도에 그림자가 없음`);
  await shot('2-map-after-1F');
  const b = await floorWin(true, '2-second-miss');
  if (b.note) problems.push(`${W}x${H}: 이미 정해졌는데 줄이 또 나옴`);
  if (await dialogOpen()) problems.push(`${W}x${H}: 갈림길 앞에서 창이 또 나옴`);
  if (await slot3() !== a.type) problems.push(`${W}x${H}: 3층이 처음 틀린 유형이 아님`);
  console.log(`${W}x${H}: 1층 ${a.type} 2층 ${b.type} → 3층 ${await slot3()}`);
  await shot('2-map');
  if (!(await page.$('.node.is-shadow.open'))) problems.push(`${W}x${H}: 그림자가 갈림길에 없음`);
  await click('.node.is-shadow');
  await see('#answers button');
  await sleep(800);
  await shot('3-fight');
  await answer(false); await sleep(1700); await shot('4-wrong');
  if (await page.evaluate(() => !document.getElementById('shadowNote').hidden || Boolean(JSON.parse(localStorage.getItem('mathrpg_shadow_v1')).run.nodes.filter((n) => n.slot)[1].shadow))) problems.push(`${W}x${H}: 그림자 전투에서 틀린 것이 7층의 그림자가 됨`); await click('#nextBtn');
  await answer(true); await sleep(900); await see('#nextBtn'); await shot('5-right'); await click('#nextBtn');
  await answer(true); await see('#nextBtn'); await click('#nextBtn');
  await see('#dialogButtons button');
  await shot('6-won');
  await click('#dialogButtons button');
  await shot('7-ally');
  await click('.stat.ally'); await shot('8-ally-info'); await click('#dialogButtons button');
  await jump(`(d, r) => { r.at = 's8_0'; r.visited = ['s0_0','s1_0','s2_0','s8_0']; r.pending = null; r.allies = ['math1-expr/surd', 'math1-expr/sets']; }`);
  await see('#mapRows .node.type-boss');
  await click('#mapRows .node.type-boss');
  await sleep(850); await page.screenshot({ path: path.join(ROOT, `tools/shots/${W}x${H}-9-strike.png`) });
  await sleep(3500); await shot('10-boss');
  const hp = await page.evaluate(() => document.getElementById('foeHpText').textContent);
  if (hp !== '34 / 50') problems.push(`${W}x${H}: 보스 체력이 ${hp}`);
  await page.close();
}
await browser.close(); server.close();
console.log(problems.length ? problems.join('\n') : '문제 없음', `\nproblems ${problems.length}`);
process.exit(problems.length ? 1 : 0);
