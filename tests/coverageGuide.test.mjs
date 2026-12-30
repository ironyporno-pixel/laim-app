// 실행: node --experimental-strip-types --test tests/coverageGuide.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COVERAGE_CAPTURED_MS,
  COVERAGE_DETAIL_MS,
  coverageZoneLabel,
  floorFromLevel,
  gradeSurface,
  initialCoveragePromptState,
  judgeCoveragePrompt,
  summarizeSurfaces,
  surfaceCovered,
} from '../src/domain/coverageGuide.ts';

function sample(over) {
  return {
    ar: true,
    hint: 'ok',
    yaw: 0,
    delta: 0,
    targetSector: 0,
    arrowDeg: 0,
    hasArrow: false,
    sectors: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    minFrames: 2,
    filled: 12,
    total: 12,
    cellComplete: true,
    cellsVisited: 1,
    cellsComplete: 1,
    level: 0,
    ...over,
  };
}

test('잠깐 멈추세요 → (자동 촬영) 찍었어요 — 또 이동하세요', () => {
  let st = initialCoveragePromptState();
  const hold = sample({ hint: 'hold_still', targetSector: 3, filled: 5, cellComplete: false, sectors: [2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  let r = judgeCoveragePrompt(hold, 10, 1000, st);
  assert.equal(r.prompt.kind, 'pause');
  assert.equal(r.prompt.title, '잠깐 멈추세요');
  assert.equal(r.prompt.remaining, 7);
  st = r.state;

  // 장수가 늘면(자동 촬영) '찍었어요'
  r = judgeCoveragePrompt(hold, 11, 1300, st);
  assert.equal(r.prompt.kind, 'captured');
  assert.equal(r.prompt.title, '찍었어요');
  assert.equal(r.prompt.sub, '또 이동하세요');
  st = r.state;

  // 시간이 지나면 걷힌다
  r = judgeCoveragePrompt(sample({ hint: 'move_next', moveDeg: 20 }), 11, 1300 + COVERAGE_CAPTURED_MS + 10, st);
  assert.notEqual(r.prompt?.kind, 'captured');
});

test('다 찍은 칸 — 천장·틈새 한 번 더 (한 칸에 한 번) 후 다음 이동', () => {
  let st = initialCoveragePromptState();
  st.lastCount = 20;
  let r = judgeCoveragePrompt(sample({ hint: 'move_next' }), 20, 5000, st);
  assert.equal(r.prompt.kind, 'detail');
  assert.equal(r.prompt.arrow, 'up');
  st = r.state;
  // 방향·이동 안내는 잠깐 유지(450ms)된 뒤에 바뀐다 (깜빡임 방지)
  const after = 5000 + COVERAGE_DETAIL_MS + 10;
  r = judgeCoveragePrompt(sample({ hint: 'move_next' }), 20, after, st);
  r = judgeCoveragePrompt(sample({ hint: 'move_next' }), 20, after + 500, r.state);
  assert.equal(r.prompt.kind, 'move');
  assert.equal(r.prompt.title, '앞으로 걸어가세요');
});

test('계단 — level 이 바뀌면 위·아래 안내', () => {
  let st = initialCoveragePromptState();
  let r = judgeCoveragePrompt(sample({ hint: 'turn_left', delta: -15, filled: 6, cellComplete: false, level: 0 }), 5, 1000, st);
  st = r.state;
  r = judgeCoveragePrompt(sample({ hint: 'turn_left', delta: -15, filled: 6, cellComplete: false, level: 2, cellsVisited: 2 }), 5, 1500, st);
  assert.equal(r.prompt.kind, 'stairs');
  assert.equal(r.prompt.zoneLabel, '2층 구역');
  assert.equal(r.state.zonesDone, 1);
});

test('방향 안내 — 왼쪽/오른쪽 각도', () => {
  const st = initialCoveragePromptState();
  const r = judgeCoveragePrompt(sample({ hint: 'turn_right', delta: 22, filled: 4, cellComplete: false }), 3, 1000, st);
  assert.equal(r.prompt.kind, 'turn');
  assert.equal(r.prompt.title, '오른쪽으로 20°');
  assert.equal(r.prompt.arrow, 'right');
});

test('리빌드 26+ 디테일 지점이 있으면 pose 판정보다 먼저', () => {
  const st = initialCoveragePromptState();
  const r = judgeCoveragePrompt(sample({ hint: 'hold_still', filled: 5, cellComplete: false, detailPending: 2, detailYaw: 40, detailPitch: 25 }), 3, 1000, st);
  assert.equal(r.prompt.kind, 'detail');
  assert.equal(r.prompt.arrow, 'right');
  assert.match(r.prompt.sub, /위로 들고/);
  const r2 = judgeCoveragePrompt(sample({ detailPending: 2, detailYaw: 5, detailPitch: 0 }), 3, 1200, r.state);
  assert.equal(r2.prompt.kind, 'pause');
});

test('층·구역 이름', () => {
  assert.equal(floorFromLevel(0), 1);
  assert.equal(floorFromLevel(-2), 0);
  assert.equal(coverageZoneLabel(0), '1층 구역');
  assert.equal(coverageZoneLabel(2), '2층 구역');
  assert.equal(coverageZoneLabel(-2), '지하 1층 구역');
  assert.equal(coverageZoneLabel(-4), '지하 2층 구역');
});

test('표면 등급 — 단차·모서리·구멍은 detail, 평평한 천장은 skip', () => {
  assert.equal(gradeSurface({ heightStepM: 0.1, normalBendDeg: 0, edge: false, hole: false, ceiling: false }), 'detail');
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 35, edge: false, hole: false, ceiling: false }), 'detail');
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 0, edge: true, hole: false, ceiling: false }), 'detail');
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 0, edge: false, hole: false, ceiling: true }), 'skip');
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 5, edge: false, hole: false, ceiling: false }), 'normal');
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 10, minDistM: 1 }), false);
  assert.equal(surfaceCovered('detail', { frames: 2, bestAngleDeg: 20, minDistM: 1.5 }), true);
  assert.equal(surfaceCovered('skip', { frames: 1, bestAngleDeg: 70, minDistM: 5 }), true);
  assert.deepEqual(
    summarizeSurfaces([{ grade: 'detail', covered: false }, { grade: 'detail', covered: true }, { grade: 'skip', covered: true }]),
    { detailPending: 1, normalPending: 0, detailTotal: 2, normalTotal: 0, skipTotal: 1 },
  );
});
