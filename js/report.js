// 문제 신고: 풀이 카드의 "이 문제 이상해요" 버튼.
//   - 서버가 없으므로, 문제의 정보를 글로 만들어 복사해 줍니다. 학생이나 선생님이 메신저에 붙여 넣어 보내면 됩니다.
//   - 글에는 버전, 유형, 문제 틀의 이름, 문제 글, 보기, 정답, 고른 답, 풀이, 그리고 그 문제에 들어간 숫자가 들어갑니다.
//     숫자가 있어야 만드는 사람이 같은 문제를 다시 만들어 볼 수 있습니다.
//   - 쓰는 곳: 전투의 풀이 카드(js/battle.js)와 전투가 아닌 칸의 풀이 카드(js/events.js)
import { t } from './i18n.js';
import { questionText, explainSteps, optionText, typeLabel } from './questions.js';
import { toast } from './ui.js';
import { icon } from './art.js';

let version = '';
fetch('./sw.js').then((res) => (res.ok ? res.text() : '')).then((text) => {
  const found = text.match(/VERSION = '([^']+)'/);
  if (found) version = found[1];
}).catch(() => {});

// 신고 글. q: 문제 (js/questions.js 의 build 가 만든 것), picked: 고른 보기의 번호 (없으면 -1)
export function reportText(q, picked = -1) {
  const lang = document.documentElement.lang || '';
  const item = q.raw.item || {};
  const values = Object.entries(item).filter(([key, value]) => key !== 'wrong' && typeof value !== 'object').map(([key, value]) => `${key}=${value}`).join(', ');
  return [
    `[Solve the Tower ${version}] ${t('report.title')} (${lang})`,
    `${t('report.type')}: ${q.type} / ${typeLabel(q.type)} / ${q.raw.tpl.id || ''} / ${t('ui.level', { n: q.level, type: '' }).replace(/[\s　:]+$/, '')}`,
    `${t('report.question')}: ${questionText(q.raw)}`,
    `${t('report.options')}: ${q.options.map((text, i) => `${i === q.correct ? '○' : '-'}${i === picked ? '▶' : ''} ${optionText(text)}`).join(' / ')}`,
    `${t('report.explain')}: ${explainSteps(q.raw).join(' → ')}`,
    `${t('report.values')}: ${values}`,
  ].join('\n');
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // 예전 브라우저나, 주소가 https 가 아닐 때: 보이지 않는 글 상자에 넣고 복사합니다
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0;';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }
}

// 버튼을 하나 만들어 돌려줍니다. getQuestion() 은 지금 보고 있는 문제와 고른 답 { q, picked } 를 돌려줍니다.
export function reportButton(getQuestion) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'report-btn';
  btn.textContent = t('report.button');
  btn.addEventListener('click', async () => {
    const { q, picked } = getQuestion();
    if (!q) return;
    const ok = await copy(reportText(q, picked));
    toast(t(ok ? 'report.copied' : 'report.failed'), icon('hint'));
    if (ok) btn.textContent = t('report.done');
  });
  return btn;
}
