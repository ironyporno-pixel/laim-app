// 실행: node --experimental-strip-types --test tests/coverageGuide.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COVERAGE_CAPTURED_MS,
  COVERAGE_DETAIL_MS,
  COVERAGE_TIMING,
  STAIR_DETAIL_RELAX,
  STAIR_TREAD_STEP,
  SURFACE_GRADE_RULES,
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

test('표면 등급 (빌드 33) — 단차·모서리·구멍은 detail, 천장도 skip 없이 normal 로 찍을 대상', () => {
  assert.equal(gradeSurface({ heightStepM: 0.1, normalBendDeg: 0, edge: false, hole: false, ceiling: false }), 'detail');
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 35, edge: false, hole: false, ceiling: false }), 'detail');
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 0, edge: true, hole: false, ceiling: false }), 'detail');
  // 빌드 33 · 대표님 "천장이랑 바닥이랑 계단까지 다 해서" — 천장도 normal 등급으로 센다 (예전엔 skip)
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 0, edge: false, hole: false, ceiling: true }), 'normal');
  // 천장이라도 단차(간접등 단차)·꺾임이 있으면 detail
  assert.equal(gradeSurface({ heightStepM: 0.1, normalBendDeg: 0, edge: false, hole: false, ceiling: true }), 'detail');
  assert.equal(gradeSurface({ heightStepM: 0, normalBendDeg: 5, edge: false, hole: false, ceiling: false }), 'normal');
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 20, minDistM: 1.5 }), true);
  assert.equal(surfaceCovered('detail', { frames: 0, bestAngleDeg: 10, minDistM: 1 }), false);
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 52, minDistM: 2.4 }), true);
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 52.5, minDistM: 1.0 }), false);
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 20, minDistM: 2.41 }), false);
  assert.equal(surfaceCovered('normal', { frames: 1, bestAngleDeg: 70, minDistM: 4.5 }), true);
  assert.equal(surfaceCovered('normal', { frames: 1, bestAngleDeg: 70.5, minDistM: 1.0 }), false);
  assert.equal(surfaceCovered('normal', { frames: 1, bestAngleDeg: 20, minDistM: 4.51 }), false);
  // 빌드 33 · skip 등급 제거 — 천장은 normal 기준(70°·4.5m)으로 본다
  assert.equal(SURFACE_GRADE_RULES.skip, undefined);
  assert.deepEqual(Object.keys(SURFACE_GRADE_RULES).sort(), ['detail', 'normal']);
  assert.deepEqual(SURFACE_GRADE_RULES.detail, { frames: 1, maxAngleDeg: 52, maxDistM: 2.4 });
  assert.deepEqual(SURFACE_GRADE_RULES.normal, { frames: 1, maxAngleDeg: 70, maxDistM: 4.5 });
  assert.deepEqual(
    summarizeSurfaces([{ grade: 'detail', covered: false }, { grade: 'detail', covered: true }, { grade: 'normal', covered: true }]),
    { detailPending: 1, normalPending: 0, detailTotal: 2, normalTotal: 1 },
  );
});

test('빌드 32 계단 구역 완화 — 단·디딤판(detail)은 위에서 내려다보는 65° · 3.2m 까지 인정', () => {
  assert.deepEqual(STAIR_DETAIL_RELAX, { maxAngleDeg: 65, maxDistM: 3.2 });
  // 계단 밖: 입사각 60° · 2.0m 는 detail 기준(52° · 2.4m)을 못 채운다
  const steep = { frames: 1, bestAngleDeg: 60, minDistM: 2.0 };
  assert.equal(surfaceCovered('detail', steep), false);
  // 계단 구역: 같은 관측이 인정된다
  assert.equal(surfaceCovered('detail', steep, { stair: true }), true);
  // 프레임 수 기준(1장)은 계단에서도 그대로 — 0장은 안 된다
  assert.equal(surfaceCovered('detail', { frames: 0, bestAngleDeg: 20, minDistM: 1.2 }, { stair: true }), false);
  // 완화 상한: 65° · 3.2m 안쪽만
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 65, minDistM: 3.2 }, { stair: true }), true);
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 65.5, minDistM: 1.5 }, { stair: true }), false);
  assert.equal(surfaceCovered('detail', { frames: 1, bestAngleDeg: 30, minDistM: 3.21 }, { stair: true }), false);
  // 계단 완화는 detail 에만 — normal 기준은 바뀌지 않는다
  assert.equal(surfaceCovered('normal', { frames: 1, bestAngleDeg: 65, minDistM: 4.0 }), true);
  assert.equal(surfaceCovered('normal', { frames: 1, bestAngleDeg: 71, minDistM: 1.0 }, { stair: true }), false);
  // 빌드 33 · 계단 단(높이 단차 8~30cm) 상수 미러
  assert.deepEqual(STAIR_TREAD_STEP, { minM: 0.08, maxM: 0.3 });
});

/* ───────────── 빌드 27: 0.5× 초광각·줌 — 자이로 방향(360° 한 바퀴) 커버리지 가이드 ───────────── */

function motionSample(over) {
  return {
    ar: false,
    motion: true,
    hint: 'ok',
    yaw: 0,
    delta: 0,
    targetSector: -1,
    arrowDeg: 0,
    hasArrow: false,
    sectors: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    minFrames: 2,
    filled: 0,
    total: 12,
    cellComplete: false,
    cellsVisited: 1,
    cellsComplete: 0,
    level: 0,
    ...over,
  };
}

test('빌드 27 초광각 방향 모드 — 오른쪽/왼쪽 회전 안내, 구역 이름은 360° 한 바퀴', () => {
  const st = initialCoveragePromptState();
  const r = judgeCoveragePrompt(
    motionSample({ hint: 'turn_right', delta: 26, targetSector: 1, filled: 1, sectors: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }),
    2,
    1000,
    st,
  );
  assert.equal(r.prompt.kind, 'turn');
  assert.equal(r.prompt.title, '오른쪽으로 25°');
  assert.equal(r.prompt.arrow, 'right');
  assert.equal(r.prompt.zoneLabel, '360° 한 바퀴');
  assert.equal(r.prompt.remaining, 11);
  const l = judgeCoveragePrompt(motionSample({ hint: 'turn_left', delta: -41, targetSector: 11, filled: 1 }), 2, 1000, st);
  assert.equal(l.prompt.title, '왼쪽으로 40°');
  assert.equal(l.prompt.arrow, 'left');
});

test('빌드 27 초광각 방향 모드 — 잠깐 멈추세요 → 찍었어요 → 한 바퀴 다 찍었어요', () => {
  let st = initialCoveragePromptState();
  const hold = motionSample({ hint: 'hold_still', targetSector: 0, filled: 0 });
  let r = judgeCoveragePrompt(hold, 0, 1000, st);
  assert.equal(r.prompt.kind, 'pause');
  assert.equal(r.prompt.title, '잠깐 멈추세요');
  st = r.state;
  // 자동 촬영으로 장수가 늘면 '찍었어요' — 초광각 문구
  r = judgeCoveragePrompt(hold, 1, 1300, st);
  assert.equal(r.prompt.kind, 'captured');
  assert.equal(r.prompt.title, '찍었어요');
  assert.match(r.prompt.sub, /돌아보세요/);
  st = r.state;
  // 시간이 지나고 한 바퀴 다 채우면 '한 바퀴 다 찍었어요'
  const done = motionSample({ cellComplete: true, filled: 12, sectors: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2], cellsComplete: 1 });
  r = judgeCoveragePrompt(done, 24, 1300 + COVERAGE_CAPTURED_MS + 10, st);
  assert.equal(r.prompt.kind, 'done');
  assert.equal(r.prompt.title, '한 바퀴 다 찍었어요');
  assert.equal(r.prompt.arrow, null);
});

test('빌드 27 초광각 방향 모드 — 위치·계단·디테일 안내는 나오지 않고, 센서가 끊기면 경고', () => {
  let st = initialCoveragePromptState();
  // AR 이 아니고 motion 도 아니면 예전처럼 안내 없음 (구 빌드·센서 없음)
  let r = judgeCoveragePrompt(sample({ ar: false }), 3, 1000, st);
  assert.equal(r.prompt, null);
  // 방향 모드에서는 level 이 바뀌어도 계단 안내 금지
  st = r.state;
  r = judgeCoveragePrompt(motionSample({ hint: 'turn_left', delta: -20, targetSector: 11, filled: 1, level: 0 }), 3, 1000, st);
  st = r.state;
  r = judgeCoveragePrompt(motionSample({ hint: 'turn_left', delta: -20, targetSector: 11, filled: 1, level: 2 }), 3, 1300, st);
  assert.notEqual(r.prompt?.kind, 'stairs');
  // LiDAR 디테일 값이 있어도 방향 모드에서는 무시
  r = judgeCoveragePrompt(
    motionSample({ hint: 'turn_right', delta: 30, targetSector: 1, filled: 1, detailPending: 3, detailYaw: 5, detailPitch: 30 }),
    3,
    2000,
    initialCoveragePromptState(),
  );
  assert.equal(r.prompt.kind, 'turn');
  // 센서가 끊기면(motion_limited) 경고
  r = judgeCoveragePrompt(motionSample({ hint: 'motion_limited' }), 3, 3000, initialCoveragePromptState());
  assert.equal(r.prompt.kind, 'warning');
  assert.match(r.prompt.sub, /방향 센서/);
});

/* ───────────── 빌드 33: 표면 기준 커버리지 — 벽·천장·바닥·계단 조각이 기준 ───────────── */

function surfaceSample(over) {
  return sample({
    surfaceMode: true,
    surfaceTotal: 800,
    surfaceCovered: 500,
    surfacePending: 300,
    surfaceYaw: 35,
    surfacePitch: 0,
    surfaceDist: 1.8,
    // 12방향/위치 칸 값은 엉뚱하게 둬도 표면 모드가 이긴다 (단순 카운트를 쓰지 않는다)
    cellComplete: true,
    filled: 12,
    hint: 'move_next',
    ...over,
  });
}

test('빌드 33 표면 모드 — 안 본 조각이 남아 있으면 방향 안내, 칸 완료(cellComplete)는 무시', () => {
  const st = initialCoveragePromptState();
  const r = judgeCoveragePrompt(surfaceSample({ surfaceYaw: 35 }), 3, 1000, st);
  assert.equal(r.prompt.kind, 'detail');
  assert.equal(r.prompt.title, '오른쪽으로 35°');
  assert.equal(r.prompt.arrow, 'right');
  assert.equal(r.prompt.remaining, 300);
  assert.equal(r.prompt.total, 800);
  assert.match(r.prompt.sub, /아직 안 본 곳 300칸/);
  // 15° 안이면 잠깐 멈추세요 · 위로 들어야 하면 '위로 들고' + 위 화살표
  const p = judgeCoveragePrompt(surfaceSample({ surfaceYaw: -8, surfacePitch: 24 }), 3, 1000, initialCoveragePromptState());
  assert.equal(p.prompt.kind, 'pause');
  assert.equal(p.prompt.title, '잠깐 멈추세요');
  assert.equal(p.prompt.arrow, 'up');
  assert.match(p.prompt.sub, /위로 들고/);
});

test('빌드 33 표면 모드 — 닿는 안 본 조각이 없으면 이동, 남은 조각 0이면 다 찍었어요', () => {
  const st = initialCoveragePromptState();
  const move = judgeCoveragePrompt(surfaceSample({ surfaceYaw: undefined, surfacePending: 120 }), 3, 1000, st);
  assert.equal(move.prompt.kind, 'move');
  assert.equal(move.prompt.title, '앞으로 걸어가세요');
  const done = judgeCoveragePrompt(surfaceSample({ surfacePending: 0, surfaceCovered: 800, surfaceYaw: undefined }), 3, 1000, st);
  assert.equal(done.prompt.kind, 'done');
  assert.match(done.prompt.title, /다 찍었어요/);
  assert.equal(done.prompt.remaining, 0);
});

test('빌드 33 표면 모드 — 잠깐 멈추세요 상태에서 장수가 늘면 찍었어요, 계단은 계단 안내', () => {
  let st = initialCoveragePromptState();
  const pause = surfaceSample({ surfaceYaw: 5, cellComplete: false });
  let r = judgeCoveragePrompt(pause, 10, 1000, st);
  assert.equal(r.prompt.kind, 'pause');
  st = r.state;
  r = judgeCoveragePrompt(pause, 11, 1300, st);
  assert.equal(r.prompt.kind, 'captured');
  assert.equal(r.prompt.title, '찍었어요');
  // 계단(level 변화)이면 표면 안내보다 계단 안내가 먼저
  let s2 = initialCoveragePromptState();
  s2.lastCount = 5;
  r = judgeCoveragePrompt(surfaceSample({ level: 2, cellsVisited: 2, surfaceYaw: 40 }), 5, 2000, s2);
  assert.equal(r.prompt.kind, 'stairs');
});

test('빌드 33 표면 모드 — 규칙 값 미러(COVERAGE_TIMING)와 계단 완화 상한', () => {
  assert.deepEqual(COVERAGE_TIMING, {
    visibilityIntervalS: 0.06,
    ingestIntervalS: 0.1,
    ingestFaceBudget: 12000,
    featureIntervalS: 0.05,
    featureBudget: 3000,
    targetIntervalS: 0.2,
    overlayRebuildIntervalS: 0.12,
    maxFillQuads: 10000,
  });
  // 반응 지연 예산: 보임 검사 0.06 + 표시 재생성 0.12 = 0.18초 (전: 0.12×ceil(8000/640) + 0.3 = 1.8초)
  const before = 0.12 * Math.ceil(8000 / 640) + 0.3;
  const after = COVERAGE_TIMING.visibilityIntervalS + COVERAGE_TIMING.overlayRebuildIntervalS;
  assert.ok(after <= 0.2, `after ${after} ≤ 0.2초`);
  assert.ok(before / after >= 8, `${before.toFixed(2)}초 → ${after}초 (${(before / after).toFixed(1)}배)`);
});
