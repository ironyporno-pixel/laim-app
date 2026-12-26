// 실행: node --test tests/laserLevel.test.mjs   (Node 23+ 는 TypeScript 를 바로 읽는다)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_LEVEL_READING,
  LEVEL_EXIT_TOLERANCE_DEG,
  LEVEL_FLAT_PITCH_DEG,
  LEVEL_TOLERANCE_DEG,
  formatDegrees,
  levelFromAccel,
  levelHint,
  levelModeLabel,
  lowPassAccel,
  nextLevelTick,
  toggleLevelMode,
} from '../src/domain/laserLevel.ts';

const D = Math.PI / 180;
const near = (a, b, eps = 0.05) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b} (허용 ${eps})`);

/** 세로로 든 폰을 좌우로 roll°(오른쪽이 아래로 +) 기울인 중력 벡터 */
function rolled(deg) {
  return { x: Math.sin(deg * D), y: -Math.cos(deg * D), z: 0 };
}
/** 세로로 든 폰을 앞뒤로 pitch°(위쪽이 뒤로 +) 젖힌 중력 벡터 */
function pitched(deg) {
  return { x: 0, y: -Math.cos(deg * D), z: -Math.sin(deg * D) };
}

test('세로로 바로 세우면(0,−1,0) 수평·수직 모두 0.0°로 맞음', () => {
  const h = levelFromAccel({ x: 0, y: -1, z: 0 }, 'horizontal');
  assert.equal(h.valid, true);
  near(h.roll, 0);
  near(h.pitch, 0);
  near(h.error, 0);
  assert.equal(h.inTolerance, true);
  assert.equal(h.flat, false);

  const v = levelFromAccel({ x: 0, y: -1, z: 0 }, 'vertical');
  near(v.error, 0);
  assert.equal(v.inTolerance, true);
});

test('오른쪽이 아래로 10° 기울면 roll = +10°, 수평 모드 오차도 +10°', () => {
  const r = levelFromAccel(rolled(10), 'horizontal');
  near(r.roll, 10, 0.01);
  near(r.pitch, 0, 0.01);
  assert.equal(r.error, r.roll);
  assert.equal(r.inTolerance, false);
});

test('왼쪽이 아래로 기울면 roll 은 음수', () => {
  const r = levelFromAccel(rolled(-7), 'horizontal');
  near(r.roll, -7, 0.01);
  assert.ok(r.error < 0);
});

test('앞뒤로 30° 젖히면 pitch = +30° — 가로선은 여전히 수평(오차 0), 세로선은 수직에서 30° 벗어남', () => {
  const h = levelFromAccel(pitched(30), 'horizontal');
  near(h.pitch, 30, 0.01);
  near(h.roll, 0, 0.01);
  near(h.error, 0, 0.01);
  assert.equal(h.inTolerance, true); // 수평 모드에서는 가로선이 수평이면 맞음

  const v = levelFromAccel(pitched(30), 'vertical');
  near(v.error, 30, 0.01);
  assert.equal(v.inTolerance, false);

  const forward = levelFromAccel(pitched(-12), 'vertical');
  near(forward.pitch, -12, 0.01);
  near(forward.error, -12, 0.01);
});

test('수직 모드는 좌우 기울기에도 반응한다 (세로선이 수직에서 벗어남)', () => {
  const v = levelFromAccel(rolled(8), 'vertical');
  near(v.error, 8, 0.01);
  assert.equal(v.inTolerance, false);
  // 수평 모드와 같은 각도지만, 수직 모드 오차는 부호만 붙은 크기다
  near(Math.abs(v.error), Math.abs(levelFromAccel(rolled(8), 'horizontal').error), 0.01);
});

test('화면을 위로 눕히면(0,0,−1) pitch 90°, flat = true — 수평 모드는 영점으로 보지 않고 진동도 없다', () => {
  const r = levelFromAccel({ x: 0, y: 0, z: -1 }, 'horizontal');
  near(r.pitch, 90, 0.01);
  assert.equal(r.flat, true);
  assert.equal(r.inTolerance, false);
  assert.equal(levelHint(r, 'horizontal'), '폰을 세워서 수평을 맞춰 주세요');

  const v = levelFromAccel({ x: 0, y: 0, z: -1 }, 'vertical');
  near(Math.abs(v.error), 90, 0.01);
  assert.equal(v.inTolerance, false);
});

test('허용 오차 경계 — ±0.5° 안쪽만 inTolerance (허용값은 인자로 바꿀 수 있음)', () => {
  assert.equal(levelFromAccel(rolled(0.4), 'horizontal').inTolerance, true);
  assert.equal(levelFromAccel(rolled(-0.5), 'horizontal').inTolerance, true);
  assert.equal(levelFromAccel(rolled(0.6), 'horizontal').inTolerance, false);
  assert.equal(levelFromAccel(rolled(0.6), 'horizontal', 1).inTolerance, true);
});

test('가속도 크기(단위 g·m/s²·2g)와 무관하게 같은 각도가 나온다', () => {
  const g = rolled(5);
  const scaled = { x: g.x * 9.81, y: g.y * 9.81, z: 0 };
  near(levelFromAccel(scaled, 'horizontal').roll, 5, 0.01);
  const doubled = { x: g.x * 2, y: g.y * 2, z: 0 };
  near(levelFromAccel(doubled, 'horizontal').roll, 5, 0.01);
});

test('0 벡터·NaN 값은 읽지 않고 valid = false, 오차 판정 없음', () => {
  const zero = levelFromAccel({ x: 0, y: 0, z: 0 }, 'horizontal');
  assert.equal(zero.valid, false);
  assert.equal(zero.inTolerance, false);
  assert.deepEqual({ ...zero }, { ...EMPTY_LEVEL_READING });

  const nan = levelFromAccel({ x: NaN, y: -1, z: 0 }, 'vertical');
  assert.equal(nan.valid, false);
  assert.equal(nan.inTolerance, false);
});

test('진동 히스테리시스 — 들어올 때 한 번만, 벗어났다 다시 들어오면 또 울린다', () => {
  let inside = false;
  let res = nextLevelTick(inside, 0.3);
  assert.deepEqual(res, { inside: true, tick: true }); // 처음 들어옴 → 틱
  inside = res.inside;

  res = nextLevelTick(inside, 0.45);
  assert.deepEqual(res, { inside: true, tick: false }); // 안에 있으면 안 울림
  inside = res.inside;

  res = nextLevelTick(inside, 0.9); // 허용(0.5) 밖이지만 exit(1.2) 안 → 떨림으로 보지 않음
  assert.deepEqual(res, { inside: true, tick: false });
  inside = res.inside;

  res = nextLevelTick(inside, LEVEL_EXIT_TOLERANCE_DEG + 0.01);
  assert.deepEqual(res, { inside: false, tick: false }); // 벗어남
  inside = res.inside;

  res = nextLevelTick(inside, 0.2);
  assert.deepEqual(res, { inside: true, tick: true }); // 다시 들어옴 → 틱
});

test('진동 히스테리시스 — 잘못된 값(Infinity·NaN)은 밖으로 보고 울리지 않는다', () => {
  assert.deepEqual(nextLevelTick(false, Number.POSITIVE_INFINITY), { inside: false, tick: false });
  assert.deepEqual(nextLevelTick(true, Number.POSITIVE_INFINITY), { inside: false, tick: false });
  assert.deepEqual(nextLevelTick(false, NaN), { inside: false, tick: false });
  assert.equal(LEVEL_TOLERANCE_DEG, 0.5);
  assert.ok(LEVEL_EXIT_TOLERANCE_DEG > LEVEL_TOLERANCE_DEG);
});

test('모드 전환과 라벨', () => {
  assert.equal(toggleLevelMode('horizontal'), 'vertical');
  assert.equal(toggleLevelMode('vertical'), 'horizontal');
  assert.equal(levelModeLabel('horizontal'), '수평');
  assert.equal(levelModeLabel('vertical'), '수직');
});

test('각도 표기 — 소수점 한 자리, 0.0° 에는 부호 없음, −0.0° 방지', () => {
  assert.equal(formatDegrees(0), '0.0°');
  assert.equal(formatDegrees(-0.02), '0.0°');
  assert.equal(formatDegrees(0.04), '0.0°');
  assert.equal(formatDegrees(-0.04), '0.0°');
  assert.equal(formatDegrees(1.24), '+1.2°');
  assert.equal(formatDegrees(-0.46), '-0.5°');
  assert.equal(formatDegrees(9.96), '+10.0°');
  assert.equal(formatDegrees(NaN), '– –');
});

test('안내 문구 — 맞음/좌우/앞뒤 방향과 눕힘 안내', () => {
  assert.equal(levelHint(levelFromAccel(rolled(0.2), 'horizontal'), 'horizontal'), '수평 맞음');
  assert.equal(levelHint(levelFromAccel(rolled(0.2), 'vertical'), 'vertical'), '수직 맞음');
  assert.match(levelHint(levelFromAccel(rolled(3), 'horizontal'), 'horizontal'), /오른쪽/);
  assert.match(levelHint(levelFromAccel(rolled(-3), 'horizontal'), 'horizontal'), /왼쪽/);
  assert.match(levelHint(levelFromAccel(pitched(5), 'vertical'), 'vertical'), /뒤로/);
  assert.match(levelHint(levelFromAccel(pitched(-5), 'vertical'), 'vertical'), /앞으로/);
  assert.equal(levelHint(EMPTY_LEVEL_READING, 'horizontal'), '기울기를 읽는 중…');
  assert.ok(LEVEL_FLAT_PITCH_DEG >= 70 && LEVEL_FLAT_PITCH_DEG <= 89);
});

test('저역 통과 필터 — 첫 값은 그대로, 다음 값은 alpha 만큼 섞는다', () => {
  const first = lowPassAccel(null, { x: 1, y: 2, z: 3 });
  assert.deepEqual(first, { x: 1, y: 2, z: 3 });
  const next = lowPassAccel(first, { x: 2, y: 2, z: 3 }, 0.25);
  assert.deepEqual(next, { x: 1.25, y: 2, z: 3 });
});
