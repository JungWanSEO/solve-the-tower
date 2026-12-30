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
  await jump(`(d, r) => { r.at = 's0_0'; r.visited = ['s0_0']; r.pending = null; }`);
  await see('#mapRows .node.open');
  await click('#mapRows .node.open'); // 2층의 보통 전투: 한 번 틀리고 끝까지 이깁니다
  let missed = false;
  for (let i = 0; i < 40; i++) {
    await sleep(900);
    const state = await page.evaluate(() => ({ a: Boolean(document.querySelector('#answers button:not(:disabled)')) && !document.getElementById('answers').hidden, n: !document.getElementById('nextBtn').hidden, b: !document.getElementById('screenBattle').hidden, e: !document.getElementById('screenEvent').hidden }));
    if (state.e) break;
    if (state.n) await click('#nextBtn');
    else if (state.a) { await answer(missed); missed = true; } else if (state.b) await page.evaluate(() => { const b = document.querySelector('[data-action="skill"]'); if (!b.disabled) b.click(); });
  }
  await click('#evOptions button');
  await see('#dialog');
  await shot('1-born');
  await click('#dialogButtons button');
  await shot('2-map');
  if (!(await page.$('.node.is-shadow.open'))) problems.push(`${W}x${H}: 그림자가 갈림길에 없음`);
  await click('.node.is-shadow');
  await see('#answers button');
  await sleep(800);
  await shot('3-fight');
  await answer(false); await sleep(1700); await shot('4-wrong'); await click('#nextBtn');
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
