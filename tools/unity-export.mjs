// Unity판(solve-the-tower-unity)이 읽을 파일을 만듭니다.
//
//   node tools/unity-export.mjs                    → export/unity/ 에 만듭니다
//   node tools/unity-export.mjs --draws 1000       → 틀마다 1000번 뽑습니다 (기본 500)
//
// 왜 필요한가: 문제의 숫자와 풀이 속 계산({= 식 })은 JavaScript 로 만들어져 Unity(C#)가 쓸 수 없습니다.
// 그래서 숫자·정답·틀린 보기·계산 결과를 미리 뽑아 둡니다. Unity 는 글의 {이름} 자리를 바꿔 넣기만 합니다.
//
// 만든 뒤에는 모든 문제를 3개 언어로 "바꿔 넣기만" 해 보고, 게임이 실제로 쓰는 함수의 결과와 글자까지 비교합니다.
// 하나라도 다르면 오류로 끝나고, 파일을 쓰지 않습니다.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const DRAWS = Number(arg('draws', 500));
const OUT = path.resolve(ROOT, arg('out', 'export/unity'));
const LANGS = ['ja', 'ko', 'en'];
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const json = (file) => JSON.parse(read(file));

// 게임 코드는 브라우저에서 돌게 되어 있어, 파일 읽기와 문서만 흉내 냅니다.
globalThis.document = { documentElement: {}, getElementById: () => null, querySelector: () => null };
globalThis.fetch = async (url) => ({ ok: true, json: async () => json(url) });
const load = (file) => import(path.join(ROOT, 'js', file));
const { GENERATORS, CHAINS } = await load('generators.js');
const { calcFill } = await load('calc.js');
const { questionText, explainText, noteText, optionText } = await load('questions.js');
const { loadLang, fill, pick } = await load('i18n.js');
const { CONFIG } = await load('config.js');

// 씨앗이 같으면 늘 같은 파일이 나오게 합니다 (mulberry32). 틀마다 따로 씨앗을 주어, 틀을 더해도 다른 틀의 문제는 그대로입니다.
function seeded(name, n) {
  let s = n * 0x9e3779b1;
  for (const ch of name) s = Math.imul(s ^ ch.codePointAt(0), 0x01000193);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 풀이의 {= 식 } 을 {=0}, {=1} … 로 바꾸고, 식은 따로 모읍니다 ----
const CALC = /\{=([^{}]*)\}/g;
function splitCalc(texts, sources) {
  return Object.fromEntries(LANGS.map((lang) => [lang, (texts[lang] ?? texts.ja).replace(CALC, (whole, source) => {
    let at = sources.indexOf(source);
    if (at < 0) at = sources.push(source) - 1;
    return `{=${at}}`;
  })]));
}
const three = (texts) => Object.fromEntries(LANGS.map((lang) => [lang, texts[lang] ?? texts.ja]));
const namesIn = (...texts) => [...new Set(texts.filter(Boolean).flatMap((set) => Object.values(set)).flatMap((text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1])))];
const figureOf = (spec) => spec && { kind: spec.kind, labels: Object.entries(spec).filter(([key]) => key !== 'kind').map(([key, value]) => ({ key, value: String(value) })) };
const figureTexts = (spec) => spec && Object.fromEntries(Object.entries(spec).filter(([key]) => key !== 'kind'));

// Unity 가 할 일과 똑같은 바꿔 넣기. 값 속의 "@이름" 은 lang 의 opt.<이름> 으로 바꿉니다.
const plain = (text, fields, v) => text.replace(/\{(=?\w+)\}/g, (whole, key) => { const at = fields.indexOf(key); return at < 0 ? whole : optionText(v[at]); });

const problems = [];
const wrongShape = (id, answer, wrong) => {
  if (wrong.length !== 3 || new Set([answer, ...wrong]).size !== 4) problems.push(`${id}: 보기가 4개가 아니거나 겹칩니다 ${JSON.stringify([answer, ...wrong])}`);
};

// ---- 보통 문제 ----
function exportTemplate(unitId, tpl) {
  const id = `${unitId}/${tpl.id}`;
  const sources = [];
  const text = three(tpl.text);
  const explain = splitCalc(tpl.explain, sources);
  const note = tpl.note && three(tpl.note);
  const names = namesIn(text, explain, note, figureTexts(tpl.figure)).filter((name) => name !== 'answer');
  const fields = [...names, ...sources.map((_, i) => `=${i}`), 'answer'];
  const items = tpl.items || Array.from({ length: DRAWS }, (_, n) => { Math.random = seeded(id, n + 1); return GENERATORS[tpl.gen](tpl.params || {}); });
  const seen = new Map();
  for (const item of items) {
    const v = [...names.map((name) => (name in item ? String(item[name]) : `{${name}}`)), ...sources.map((source) => calcFill(`{=${source}}`, item)), String(item.answer)];
    const wrong = item.wrong.map(String);
    const key = JSON.stringify([v, wrong]);
    if (!seen.has(key)) { seen.set(key, { v, wrong, item }); wrongShape(id, String(item.answer), wrong); }
  }
  const rows = [...seen.values()];
  return { out: { id, type: `${unitId}/${tpl.type}`, level: tpl.level, text, ...(note && { note }), explain, ...(tpl.figure && { figure: figureOf(tpl.figure) }), fields, questions: rows.map(({ v, wrong }) => ({ v, wrong })) }, rows, tpl };
}

// ---- 연속기 ----
function exportChain(unitId, tpl) {
  const id = `${unitId}/${tpl.id}`;
  const intro = three(tpl.intro);
  const steps = tpl.steps.map((def) => {
    const sources = [];
    const text = three(def.text);
    const explain = splitCalc(def.explain, sources);
    const note = def.note || tpl.note;
    const figure = tpl.figure && { ...tpl.figure, ...(def.figure || {}) };
    const names = namesIn(text, explain, note, figureTexts(figure)).filter((name) => name !== 'answer');
    return { def, sources, names, raw: { text: def.text, explain: def.explain, note, figure }, out: { type: `${unitId}/${def.type}`, level: def.level, sum: three(def.sum), text, ...(note && { note: three(note) }), explain, ...(figure && { figure: figureOf(figure) }), fields: [...names, ...sources.map((_, i) => `=${i}`), 'answer'] } };
  });
  const introFields = namesIn(intro);
  const seen = new Map();
  for (let n = 1; n <= DRAWS; n++) {
    Math.random = seeded(id, n);
    const { steps: made, ...shared } = CHAINS[tpl.gen]();
    const answers = Object.fromEntries(made.map((s, i) => [`a${i + 1}`, s.answer]));
    const row = {
      v: introFields.map((name) => (name in shared ? String(shared[name]) : `{${name}}`)),
      steps: steps.map((step, i) => {
        const item = { ...shared, ...answers, answer: made[i].answer };
        return { item, v: [...step.names.map((name) => (name in item ? String(item[name]) : `{${name}}`)), ...step.sources.map((source) => calcFill(`{=${source}}`, item)), String(item.answer)], wrong: made[i].wrong.map(String) };
      }),
      shared,
    };
    const key = JSON.stringify([row.v, row.steps.map(({ v, wrong }) => [v, wrong])]);
    if (!seen.has(key)) { seen.set(key, row); row.steps.forEach((s, i) => wrongShape(`${id} (${i + 1})`, s.v.at(-1), s.wrong)); }
  }
  const rows = [...seen.values()];
  return { out: { id, boss: tpl.boss === true, intro, fields: introFields, steps: steps.map((s) => s.out), questions: rows.map((row) => ({ v: row.v, steps: row.steps.map(({ v, wrong }) => ({ v, wrong })) })) }, rows, tpl, steps };
}

// ---- 모으기 ----
const catalog = json('data/catalog.json');
const off = new Set(catalog.off || []);
const units = [];
const realRandom = Math.random;
for (const subject of catalog.subjects) {
  for (const unitId of subject.units) {
    if (off.has(unitId)) continue;
    const unit = json(`data/units/${unitId}.json`);
    const gone = (type) => off.has(`${unitId}/${type}`);
    units.push({
      id: unitId, subject: subject.id, name: three(unit.name),
      types: Object.entries(unit.types).filter(([type]) => !gone(type)).map(([type, names]) => ({ id: `${unitId}/${type}`, name: three(names) })),
      groups: (unit.groups || [{ name: unit.name, types: Object.keys(unit.types) }]).map((g) => ({ name: three(g.name), types: g.types.filter((type) => !gone(type)).map((type) => `${unitId}/${type}`) })).filter((g) => g.types.length),
      templates: unit.templates.filter((tpl) => !gone(tpl.type)).map((tpl) => exportTemplate(unitId, tpl)),
      chains: (unit.chains || []).filter((tpl) => tpl.draft !== true && !tpl.steps.some((s) => gone(s.type))).map((tpl) => exportChain(unitId, tpl)), // 검수 중(draft)인 묶음은 빼고 냅니다
    });
  }
}
Math.random = realRandom;

// ---- 검사: 바꿔 넣기만 한 글이 게임의 글과 같은지 (모든 문제 × 3개 언어) ----
const golden = [];
let compared = 0;
const same = (id, what, mine, game) => { compared += 1; if (mine !== game && problems.length < 30) problems.push(`${id} ${what}\n   Unity: ${mine}\n   게임 : ${game}`); };
for (const lang of LANGS) {
  await loadLang(lang);
  const compare = (id, out, row, raw, index) => {
    const result = {
      text: plain(out.text[lang], out.fields, row.v), note: out.note ? plain(out.note[lang], out.fields, row.v) : '', explain: plain(out.explain[lang], out.fields, row.v),
      answer: optionText(row.v.at(-1)), wrong: row.wrong.map(optionText),
    };
    same(id, `${lang} 문제`, result.text, questionText(raw));
    same(id, `${lang} 조건`, result.note, noteText(raw));
    same(id, `${lang} 풀이`, result.explain, explainText(raw));
    if (result.explain.includes('{=') || /(^|\s)(undefined|NaN|\?$)/.test(result.explain)) problems.push(`${id} ${lang} 풀이에 채우지 못한 값: ${result.explain}`);
    if (out.figure && lang === 'ja') for (const { key, value } of out.figure.labels) same(id, `그림 ${key}`, value.replace(/\{(=?\w+)\}/g, (w, k) => (out.fields.includes(k) ? row.v[out.fields.indexOf(k)] : w)), fill(String(raw.tpl.figure[key]), raw.item));
    return { lang, index, ...result };
  };
  for (const unit of units) {
    for (const { out, rows, tpl } of unit.templates) rows.forEach((row, n) => { const g = compare(out.id, out, row, { tpl, item: row.item }, n); if (n < 2) golden.push({ id: out.id, step: 0, ...g }); });
    for (const { out, rows, tpl, steps } of unit.chains) {
      rows.forEach((row, n) => {
        const shown = Object.fromEntries(Object.entries(row.shared).map(([k, v]) => [k, typeof v === 'string' ? optionText(v) : v]));
        const intro = plain(out.intro[lang], out.fields, row.v);
        same(out.id, `${lang} 머리글`, intro, fill(pick(tpl.intro), shown));
        row.steps.forEach((s, i) => { const g = compare(`${out.id} (${i + 1})`, out.steps[i], s, { tpl: steps[i].raw, item: s.item }, n); if (n < 2) golden.push({ id: out.id, step: i + 1, intro, ...g }); });
      });
    }
  }
}

// ---- 전투 숫자: Unity판의 battle.json 과 같은 모양 ----
const C = CONFIG;
const battle = {
  damage: { basic: C.damage.basic, skill: C.damage.skill, chain: C.damage.chain, counter: C.damage.counter, weakBonus: C.damage.weakBonus },
  weakRate: C.weakRate, ultNeed: C.ultNeed, guardLevel: C.guardLevel, defendReduce: C.defendReduce,
  foeAttack: { normal: C.foeAttack.normal, big: C.foeAttack.big, bigEvery: C.foeAttack.bigEvery },
  early: { floors: C.early.floors, hpMul: C.early.hpMul }, elite: { hpMul: C.elite.hpMul, attackAdd: C.elite.attackAdd }, act: { hpAdd: C.act.hpAdd },
  hero: { starter: { hp: C.hero.starter.hp, ult: { dmg: C.hero.starter.ult.dmg, heal: C.hero.starter.ult.heal } } }, relic: { pencil: C.relic.pencil },
};
(function missing(node, at) { for (const [k, v] of Object.entries(node)) { if (v === undefined) problems.push(`battle.json 에 ${at}${k} 값이 없습니다`); else if (typeof v === 'object' && !Array.isArray(v)) missing(v, `${at}${k}.`); } }(battle, ''));

// ---- 몬스터와 화면 글 ----
const typeIds = new Set(units.flatMap((u) => u.types.map((type) => type.id)));
const monsters = json('data/monsters.json').filter((m) => typeIds.has(m.weak));
const flat = (node, at = '') => Object.entries(node).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, `${at}${k}.`) : [[at + k, v]]));
const dicts = Object.fromEntries(LANGS.map((lang) => [lang, new Map(flat(json(`lang/${lang}.json`)))]));
const lang = { entries: [...dicts.ja.keys()].map((key) => ({ key, ...Object.fromEntries(LANGS.map((l) => [l, dicts[l].get(key) ?? dicts.ja.get(key)])) })) };

if (problems.length) {
  console.log(problems.slice(0, 30).join('\n'));
  console.log(`\n문제 ${problems.length}건. 파일을 쓰지 않았습니다.`);
  process.exit(1);
}

// ---- 쓰기 ---- (문제는 한 줄에 하나씩: 바뀐 곳을 Git 에서 알아보기 쉽게)
const files = {};
const lines = (list) => (list.length ? `[\n${list.map((q) => JSON.stringify(q)).join(',\n')}\n]` : '[]');
const withRows = ({ questions, ...head }) => `${JSON.stringify(head).slice(0, -1)},"questions":${lines(questions)}}`;
for (const u of units) {
  const { templates, chains, ...head } = u;
  files[`data/units/${u.id}.json`] = `${JSON.stringify(head).slice(0, -1)},\n"templates":[\n${templates.map((x) => withRows(x.out)).join(',\n')}\n],\n"chains":[\n${chains.map((x) => withRows(x.out)).join(',\n')}\n]}\n`;
}
files['data/battle.json'] = `${JSON.stringify(battle, null, 2)}\n`;
files['data/monsters.json'] = `{"monsters":${lines(monsters)}}\n`;
files['data/lang.json'] = `{"entries":${lines(lang.entries)}}\n`;
const glyphs = [...new Set(Object.entries(files).filter(([f]) => !f.includes('battle')).flatMap(([, body]) => [...body.replace(/\\n/g, '')]))].filter((ch) => ch.codePointAt(0) >= 32).sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('');
files['data/glyphs.txt'] = glyphs;
const sum = (f) => units.reduce((total, u) => total + f(u), 0);
let commit = '';
try { commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); } catch { /* Git 이 없어도 됩니다 */ }
const counts = { units: units.length, types: typeIds.size, templates: sum((u) => u.templates.length), questions: sum((u) => u.templates.reduce((n, x) => n + x.rows.length, 0)), chains: sum((u) => u.chains.length), chainQuestions: sum((u) => u.chains.reduce((n, x) => n + x.rows.length, 0)), monsters: monsters.length };
files['data/catalog.json'] = `${JSON.stringify({ web: read('sw.js').match(/VERSION = '([^']+)'/)[1], commit, draws: DRAWS, counts, subjects: catalog.subjects.map((s) => ({ id: s.id, name: three(s.name), units: s.units.filter((id) => !off.has(id)) })) }, null, 1)}\n`;
files['golden/questions.json'] = `{"rows":${lines(golden)}}\n`;
for (const [file, body] of Object.entries(files)) {
  const to = path.join(OUT, file);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, body);
}
const size = Object.entries(files).filter(([f]) => f.startsWith('data/')).reduce((n, [, body]) => n + Buffer.byteLength(body), 0);
console.log(`단원 ${counts.units} · 유형 ${counts.types} · 틀 ${counts.templates} · 문제 ${counts.questions} · 연속기 ${counts.chains}종 ${counts.chainQuestions}개 · 몬스터 ${counts.monsters}`);
console.log(`글 비교 ${compared}번, 다른 곳 0 · 글자 ${[...glyphs].length}자 · data ${(size / 1e6).toFixed(1)}MB`);
console.log(`→ ${path.relative(ROOT, OUT)}`);
