// 실행: node --experimental-strip-types --test tests/bubbleLevel.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUBBLE_RANGE_DEG,
  DEFAULT_SLOPE_PRESET,
  EMPTY_TILT,
  LEVEL_TOLERANCE_DEG,
  SLOPE_PRESETS,
  SLOPE_TOLERANCE_PP,
  applyZero,
  bubbleOffset,
  formatDeg,
  formatPct,
  formatSignedDeg,
  gradeVerdict,
  isAccelValid,
  isLevel,
  levelHysteresis,
  makeZero,
  mmPerMeter,
  ratioLabelFromPercent,
  slopeDirection,
  slopeDirectionLabel,
  slopePercentFromTilt,
  tiltFromAccel,
} from '../src/domain/bubbleLevel.ts';

test('가속도 → 기울기 — 평평(0,0,−1)이면 0°, 오른쪽·위쪽이 기울면 +°, 이상한 값은 무효', () => {
  const flat = tiltFromAccel({ x: 0, y: 0, z: -1 });
  assert.equal(flat.valid, true);
  assert.equal(flat.xDeg, 0);
  assert.equal(flat.yDeg, 0);
  assert.equal(flat.totalDeg, 0);

  const right = tiltFromAccel({ x: 0.1, y: 0, z: -0.995 });
  assert.ok(Math.abs(right.xDeg - 5.74) < 0.05);
  assert.equal(right.yDeg, 0);
  assert.ok(Math.abs(right.totalDeg - 5.74) < 0.05);

  const up = tiltFromAccel({ x: 0, y: 0.05, z: -1 });
  assert.ok(Math.abs(up.yDeg - 2.86) < 0.05);
  assert.equal(up.xDeg, 0);

  assert.equal(isAccelValid({ x: 0, y: 0, z: 0 }), false);
  assert.equal(isAccelValid({ x: NaN, y: 0, z: -1 }), false);
  assert.equal(isAccelValid(null), false);
  const bad = tiltFromAccel({ x: 0, y: 0, z: 0 });
  assert.equal(bad, EMPTY_TILT);
});

test('0° 영점 보정 — 지금 자세를 빼면 0°, 영점 없으면 그대로, 다시 기울면 차이만큼', () => {
  const r1 = tiltFromAccel({ x: 0.035, y: -0.0175, z: -1 });
  const zero = makeZero(r1);
  assert.ok(zero);
  const corrected = applyZero(r1, zero);
  assert.equal(corrected.xDeg, 0);
  assert.equal(corrected.yDeg, 0);
  assert.equal(corrected.totalDeg, 0);
  assert.equal(applyZero(r1, null), r1);

  // 영점 뒤 0.4° 만큼 더 기울면 표시 기울기도 0.4° (폰을 180° 돌려도 영점이 유지된다)
  const r2 = tiltFromAccel({ x: 0.035 + 0.007, y: -0.0175, z: -1 });
  const c2 = applyZero(r2, zero);
  assert.ok(Math.abs(c2.xDeg - 0.4) < 0.05);
  assert.ok(isLevel(c2, LEVEL_TOLERANCE_DEG));

  assert.equal(makeZero(EMPTY_TILT), null);
});

test('물방울 위치 — 기울기의 반대(높은 쪽)로 뜨고 ±1 로 잘린다', () => {
  const r = tiltFromAccel({ x: 0.035, y: -0.0175, z: -1 }); // x≈+2°, y≈−1°
  const off = bubbleOffset(r, BUBBLE_RANGE_DEG);
  assert.ok(Math.abs(off.x - -0.4) < 0.03);
  assert.ok(Math.abs(off.y - -0.2) < 0.03);
  const huge = bubbleOffset(tiltFromAccel({ x: 0.3, y: 0.3, z: -0.9 }), 2);
  assert.equal(huge.x, -1);
  assert.equal(huge.y, 1);
  assert.deepEqual(bubbleOffset(EMPTY_TILT), { x: 0, y: 0 });
});

test('0° 수평 판정 — 두 축 모두 ±0.5° 안, 히스테리시스는 ±0.8° 밖이어야 벗어남', () => {
  const near = tiltFromAccel({ x: 0.005, y: -0.007, z: -1 }); // x≈0.29°, y≈−0.4°
  assert.equal(isLevel(near), true);
  const out = tiltFromAccel({ x: 0.012, y: 0, z: -1 }); // ≈0.69°
  assert.equal(isLevel(out), false);
  assert.equal(isLevel(EMPTY_TILT), false);

  assert.equal(levelHysteresis(false, near), true);
  assert.equal(levelHysteresis(false, out), false);
  assert.equal(levelHysteresis(true, out), true); // 0.69° < 0.8° — 아직 수평 유지
  const far = tiltFromAccel({ x: 0.02, y: 0, z: -1 }); // ≈1.15°
  assert.equal(levelHysteresis(true, far), false);
});

test('배수 구배 프리셋 — 1/50(2%·20mm/m) · 1/80(1.25%) · 1/100(1%·10mm/m) · 1/200(0.5%)', () => {
  assert.equal(SLOPE_PRESETS.length, 4);
  assert.equal(DEFAULT_SLOPE_PRESET.id, '1/50');
  const p50 = SLOPE_PRESETS[0];
  assert.equal(p50.percent, 2);
  assert.equal(p50.mmPerM, 20);
  assert.ok(Math.abs(p50.angleDeg - 1.15) < 0.01);
  const p100 = SLOPE_PRESETS.find((p) => p.id === '1/100');
  assert.equal(p100.percent, 1);
  assert.equal(p100.mmPerM, 10);
  assert.ok(Math.abs(p100.angleDeg - 0.57) < 0.01);
  assert.equal(SLOPE_TOLERANCE_PP, 0.25);
});

test('구배 계산 — 큰 축의 tan(각)×100(%), 1/N 표기, 1m당 mm, 방향', () => {
  const r = tiltFromAccel({ x: 0.02, y: 0, z: -1 }); // atan(0.02) ≈ 1.1458° → tan = 2.00%
  assert.ok(Math.abs(slopePercentFromTilt(r) - 2) < 0.03);
  assert.equal(slopePercentFromTilt(EMPTY_TILT), 0);

  assert.equal(ratioLabelFromPercent(2), '1/50');
  assert.equal(ratioLabelFromPercent(2.08), '1/48');
  assert.equal(ratioLabelFromPercent(1), '1/100');
  assert.equal(ratioLabelFromPercent(0), '평평');
  assert.equal(mmPerMeter(2.08), 20.8);
  assert.equal(mmPerMeter(2), 20);

  assert.deepEqual(slopeDirection(r), { axis: 'x', sign: 1 });
  assert.equal(slopeDirectionLabel(r), '오른쪽이 낮음');
  const up = tiltFromAccel({ x: 0, y: -0.02, z: -1 });
  assert.deepEqual(slopeDirection(up), { axis: 'y', sign: -1 });
  assert.equal(slopeDirectionLabel(up), '아래쪽이 낮음');
});

test('구배 판정 — 목표 ±0.25%p 안이면 맞음, 높으면 기울어요, 낮으면 완만해요', () => {
  assert.equal(gradeVerdict(2.1, 2.0).status, 'ok');
  assert.equal(gradeVerdict(1.8, 2.0).status, 'ok');
  assert.equal(gradeVerdict(2.25, 2.0).status, 'ok');

  const steep = gradeVerdict(2.6, 2.0);
  assert.equal(steep.status, 'steep');
  assert.equal(steep.diffPp, 0.6);
  assert.ok(steep.hint.includes('빠르게'));

  const flat = gradeVerdict(1.4, 2.0);
  assert.equal(flat.status, 'flat');
  assert.equal(flat.diffPp, -0.6);
  assert.ok(flat.hint.includes('고일'));

  assert.equal(gradeVerdict(0, 2.0).status, 'flat');
  assert.equal(gradeVerdict(NaN, 2.0).status, 'invalid');
  assert.equal(gradeVerdict(2.0, 0).status, 'invalid');
});

test('표시 형식 — 0.0° · +0.8° · 2.08%', () => {
  assert.equal(formatDeg(0.04), '0.0°');
  assert.equal(formatDeg(1.25), '1.3°');
  assert.equal(formatSignedDeg(0.8), '+0.8°');
  assert.equal(formatSignedDeg(-0.6), '-0.6°');
  assert.equal(formatSignedDeg(-0.01), '0.0°');
  assert.equal(formatPct(2.08), '2.08%');
});
