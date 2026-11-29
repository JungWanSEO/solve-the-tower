// 업데이트 소식: 게임 안에서 "이번에 무엇이 바뀌었는지"를 보는 창입니다.
//   - 내용은 data/news.json 에 있습니다. 맨 위가 가장 새 버전입니다. 학생이 읽는 글이라 버전마다 3~5줄로 짧게 씁니다.
//   - 개발 기록인 CHANGELOG.md 와는 따로 둡니다. 배포할 때마다 두 가지를 함께 씁니다.
//   - 새 버전을 처음 열었을 때 한 번 저절로 뜹니다. 본 버전은 저장 기록의 newsSeen 에 적습니다.
import { $ } from './ui.js';
import { t } from './i18n.js';
import { play } from './sound.js';

export function createNews({ data, persist }) {
  let list = [];
  const ready = fetch('./data/news.json').then((res) => (res.ok ? res.json() : [])).then((json) => {
    list = Array.isArray(json) ? json : [];
  }).catch(() => {});

  // 버전마다 접고 펴는 줄 하나입니다. 가장 새 버전만 펼쳐 두고, 지난 버전은 접어 둡니다 (버전이 쌓여도 창이 길어지지 않게).
  // 줄을 누르면 그 버전의 내용이 펴지고, 다시 누르면 접힙니다. 펴 둔 것은 창을 닫을 때까지 그대로입니다.
  let opened = null; // 펴 둔 버전들. 창을 새로 열 때 가장 새 버전만 펴 둡니다
  function render() {
    $('newsTitle').textContent = t('news.title');
    $('newsClose').textContent = t('relic.close');
    const box = $('newsList');
    box.innerHTML = '';
    if (!opened) opened = new Set(list[0] ? [list[0].version] : []);
    list.forEach((entry, i) => {
      const lines = (entry.items && (entry.items[data.lang] || entry.items.ja)) || [];
      const isOpen = opened.has(entry.version);
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'news-fold';
      head.setAttribute('aria-expanded', String(isOpen));
      const name = document.createElement('b');
      name.textContent = t('news.version', { v: entry.version });
      head.appendChild(name);
      if (i === 0) {
        const tag = document.createElement('em');
        tag.textContent = t('news.latest');
        head.appendChild(tag);
      }
      const count = document.createElement('small');
      count.textContent = `${entry.date ? `${entry.date} · ` : ''}${t('news.count', { n: lines.length })}`; // 날짜와 줄 수는 오른쪽에 작게
      head.append(count, document.createElement('i'));
      const ul = document.createElement('ul');
      ul.hidden = !isOpen;
      for (const line of lines) {
        const li = document.createElement('li');
        li.textContent = line;
        ul.appendChild(li);
      }
      head.addEventListener('click', () => {
        play('fold');
        if (opened.has(entry.version)) opened.delete(entry.version);
        else opened.add(entry.version);
        const now = opened.has(entry.version);
        head.setAttribute('aria-expanded', String(now));
        ul.hidden = !now;
      });
      box.append(head, ul);
    });
    if (!list.length) box.textContent = t('news.none');
  }

  function open() {
    opened = null; // 열 때마다 가장 새 버전만 펴 둔 상태로 시작합니다
    render();
    if (list[0]) data.newsSeen = list[0].version;
    persist();
    $('news').hidden = false;
    $('newsClose').focus({ preventScroll: true });
    $('news').querySelector('.menu-box').scrollTop = 0;
  }
  $('newsClose').addEventListener('click', () => { $('news').hidden = true; });
  $('news').addEventListener('click', (event) => { if (event.target === $('news')) $('news').hidden = true; });

  return {
    open: () => ready.then(open),
    // 새 버전의 소식을 아직 보지 않았으면 한 번 띄웁니다. 처음 하는 사람(튜토리얼 전)에게는 띄우지 않고 본 것으로 적어 둡니다.
    showIfNew() {
      ready.then(() => {
        if (!list[0] || data.newsSeen === list[0].version) return;
        if (data.tut !== 'done') {
          data.newsSeen = list[0].version;
          persist();
          return;
        }
        // 소식을 받아 오는 사이에 이미 게임으로 들어갔으면 띄우지 않습니다 (전투나 상점 위에 창이 덮이지 않게). 다음에 열 때 뜹니다.
        if ($('screenTitle').hidden) return;
        open();
      });
    },
    refresh: () => { if (!$('news').hidden) render(); },
  };
}
