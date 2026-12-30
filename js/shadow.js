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
  run.began = Date.now();
  return run;
}

export function noteMiss(run, type) {
  if (!run.missed) return;
  run.missed = [...run.missed.filter((key) => key !== type), type];
}

// 칸을 끝냈을 때: 바로 위가 그림자의 자리이면, 마지막으로 틀린 유형이 들어갑니다. 돌려주는 값: 새로 생긴 그림자의 유형 (없으면 null)
export function settle(run, node) {
  const slot = run.nodes.find((n) => n.slot && node.next.includes(n.id));
  if (!slot) return null;
  const type = [...run.missed].reverse().find((key) => !run.allies.includes(key));
  if (type) slot.shadow = type;
  return type || null;
}

// 갈림길에서 고른 것을 적어 둡니다.
export function notePick(run, node) {
  const row = run.nodes.filter((n) => n.floor === node.floor);
  if (row.length < 2 || run.picks.some((p) => p.floor === node.floor)) return;
  const shadow = row.find((n) => n.shadow);
  run.picks.push({ floor: node.floor, offered: shadow ? shadow.shadow : null, took: Boolean(node.shadow), hp: run.hp, max: run.maxHp });
}

// 판이 끝났을 때 시험 기록에 한 줄 더합니다.
export function closeRun(data, run, node, clear) {
  data.trials = [...(data.trials || []), {
    picks: run.picks, clear, floor: node.floor + 1, allies: run.allies.length, minutes: Math.max(1, Math.round((Date.now() - run.began) / 60000)),
  }];
}
