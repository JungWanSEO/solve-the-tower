// 실험: 오답의 그림자 (experiment/shadow 브랜치에만 있습니다)
// 틀린 유형이 그림자가 되어 갈림길에 나타나고, 이기면 내 편이 되어 보스전을 돕습니다.
// 규칙과 숫자는 디렉터의 "오답의 그림자 설명서"를 따릅니다. 숫자는 CONFIG.shadow 에 있습니다.
import { CONFIG } from './config.js';
import { newRun } from './run.js';

// 시험용 고정 지도. 모두 같은 지도로 해야 고른 것을 서로 견줄 수 있습니다.
// 갈림길에서 그림자의 자리는 3층은 왼쪽, 7층은 오른쪽입니다. (늘 왼쪽만 누르는 사람과 그림자를 찾아가는 사람을 구별하려고)
const PLAN = [['battle'], ['battle'], ['slot', 'battle'], ['rest'], ['midboss'], ['battle'], ['battle', 'slot'], ['shop'], ['rest'], ['boss']];

export function newShadowRun() {
  const run = newRun(CONFIG.shadow.types);
  const idOf = (floor, i) => `s${floor}_${i}`;
  run.nodes = PLAN.flatMap((row, floor) => row.map((type, i) => ({
    id: idOf(floor, i),
    floor,
    col: row.length === 1 ? 2 : i === 0 ? 1 : 3,
    type: type === 'slot' ? 'battle' : type,
    ...(type === 'slot' ? { slot: true } : {}), // 틀린 유형이 있으면 그림자가 들어올 자리. 없으면 보통 전투
    next: (PLAN[floor + 1] || []).map((_, j) => idOf(floor + 1, j)),
  })));
  run.floors = PLAN.length;
  run.missed = [];  // 틀린 유형. 뒤에 있을수록 최근
  run.allies = [];  // 내 편이 된 그림자의 유형
  run.picks = [];   // 갈림길에서 고른 것 (시험 기록)
  run.began = Date.now(); // 판을 구별하는 표시
  run.played = 0;          // 실제로 화면을 보고 있던 시간 (초)
  return run;
}

// 틀렸을 때. where: 'battle' 전투(방어 문제도) | 'shadow' 그림자 전투 | 'quiz' 휴식 칸의 복습 같은 전투 밖의 문제
// 다음 갈림길까지 가는 동안 전투에서 처음 틀린 유형이 그 갈림길의 그림자가 되고, 한 번 정해지면 바뀌지 않습니다.
// 이번에 정해졌으면 기다리는 층을 돌려줍니다 (풀이 아래의 한 줄에 씁니다). 아니면 null
export function noteMiss(run, type, where) {
  if (!run.missed || where === 'shadow' || run.allies.includes(type)) return null; // 그림자 전투와 이미 내 편인 유형은 세지 않습니다
  run.missed = [...run.missed.filter((key) => key !== type), type];
  if (where !== 'battle') return null; // 전투 밖에서 틀린 것은 settle 의 "마지막으로 틀린 유형"에만 씁니다
  const here = run.nodes.find((n) => n.id === run.pending);
  // 지금 칸보다 위에 있는 첫 갈림길. 1~2층이면 3층, 3층 칸에 들어간 뒤부터 6층까지는 7층, 7층부터는 없습니다
  const slot = here && run.nodes.find((n) => n.slot && n.floor > here.floor);
  if (!slot || slot.shadow) return null;
  slot.shadow = type;
  run.news = type; // 이 전투를 이기고 지도로 돌아왔을 때 알립니다
  return slot.floor + 1;
}

// 칸을 끝냈을 때. 갈림길 바로 앞까지 정해지지 않았으면 마지막으로 틀린 유형을 넣습니다. 틀린 유형이 없으면 보통 전투로 둡니다.
// 돌려주는 값: 지금 지도에서 알릴 그림자의 유형 (없으면 null)
export function settle(run, node) {
  const slot = run.nodes.find((n) => n.slot && node.next.includes(n.id));
  if (slot && !slot.shadow) {
    const type = [...run.missed].reverse().find((key) => !run.allies.includes(key));
    if (type) {
      slot.shadow = type;
      run.news = type;
    }
  }
  const news = run.news || null;
  run.news = null;
  return news;
}

// 갈림길에서 고른 것을 적어 둡니다.
export function notePick(run, node) {
  const row = run.nodes.filter((n) => n.floor === node.floor);
  if (row.length < 2 || run.picks.some((p) => p.floor === node.floor)) return;
  const shadow = row.find((n) => n.shadow);
  run.picks.push({ floor: node.floor, offered: shadow ? shadow.shadow : null, took: Boolean(node.shadow), hp: run.hp, max: run.maxHp });
}

// 지금까지의 한 줄. how: 'clear' 깸 | 'fell' 쓰러짐 | 'quit' 그만둠 | 'going' 하는 중
export function summary(run, how, node = null) {
  const at = node || run.nodes.find((n) => n.id === (run.pending || run.at)) || null;
  const next = run.nodes.filter((n) => at && at.next.includes(n.id));
  const fork = how !== 'clear' && how !== 'fell' && !run.pending && next.length > 1 && next.find((n) => n.shadow); // 그림자를 보고 고르기 전에 멈춘 자리
  return {
    picks: run.picks, how, floor: at ? at.floor + 1 : 0, type: at ? (at.shadow ? 'shadow' : at.type) : '', inside: Boolean(run.pending),
    facing: fork ? { floor: fork.floor, offered: fork.shadow } : null,
    hp: run.hp, max: run.maxHp, allies: run.allies.length, minutes: Math.max(1, Math.round((run.played || 0) / 60)),
  };
}

// 판이 끝났거나 그만두었을 때 시험 기록에 한 줄 더합니다.
export function closeRun(data, run, how, node = null) {
  data.trials = [...(data.trials || []), summary(run, how, node)];
}
