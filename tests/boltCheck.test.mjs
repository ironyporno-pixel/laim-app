// 실행: node --experimental-strip-types --test tests/boltCheck.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOLT_CAUTION,
  HARDWARE_KINDS,
  HINGE_SIZES,
  METRIC_DIAMETERS,
  REFERENCE_OBJECTS,
  STANDARD_LENGTHS,
  estimateMm,
  formatMm,
  hardwareKindLabel,
  linePx,
  measureHardware,
  nearestHingeSize,
  nearestMetricDiameter,
  nearestScrewDiameter,
  nearestStandardLength,
  normalizeBoltPoint,
  referenceInfo,
  suggestHardware,
} from '../src/domain/boltCheck.ts';

test('기준 물체 6가지 — 카드 긴 변 85.6 · 짧은 변 53.98 · 동전 지름 · AA 건전지 50.5', () => {
  assert.equal(REFERENCE_OBJECTS.length, 6);
  assert.equal(referenceInfo('cardLong').mm, 85.6);
  assert.equal(referenceInfo('cardShort').mm, 53.98);
  assert.equal(referenceInfo('coin500').mm, 26.5);
  assert.equal(referenceInfo('coin100').mm, 23.5);
  assert.equal(referenceInfo('coin50').mm, 22.0);
  assert.equal(referenceInfo('batteryAA').mm, 50.5);
  assert.equal(referenceInfo('???').id, 'cardLong');
  assert.deepEqual(HARDWARE_KINDS.map((k) => k.id), ['bolt', 'screw', 'hinge']);
  assert.equal(hardwareKindLabel('hinge'), '경첩');
  assert.ok(BOLT_CAUTION.includes('실측'));
});

test('점 정규화·픽셀 거리 — 화면 비율(가로·세로)을 반영한다', () => {
  assert.deepEqual(normalizeBoltPoint({ x: 1.5, y: -0.2 }), { x: 1, y: 0 });
  assert.equal(linePx({ x: 0, y: 0 }, { x: 0.5, y: 0 }, 1000, 750), 500);
  assert.equal(linePx({ x: 0, y: 0 }, { x: 0, y: 1 }, 1000, 750), 750);
  assert.equal(linePx({ x: 0, y: 0 }, { x: 0.3, y: 0.4 }, 1000, 1000), 500);
  assert.equal(linePx({ x: 0, y: 0 }, { x: 1, y: 1 }, 0, 750), 0);
});

test('mm 추정 — 기준 픽셀·실제 mm·목표 픽셀 비율, 잘못된 값은 null', () => {
  assert.equal(estimateMm(500, 85.6, 180), 30.8);
  assert.equal(estimateMm(100, 26.5, 100), 26.5);
  assert.equal(estimateMm(0, 85.6, 100), null);
  assert.equal(estimateMm(500, 85.6, 0), null);
  assert.equal(estimateMm(500, 0, 100), null);
  assert.equal(formatMm(30.0), '30');
  assert.equal(formatMm(30.816), '30.8');
  assert.equal(formatMm(4.02), '4');
  assert.equal(formatMm(null), '—');
});

test('가까운 표준 규격 — 볼트 M · 피스 굵기 · 표준 길이 · 경첩 인치', () => {
  assert.equal(nearestMetricDiameter(4.1).size, 'M4');
  assert.equal(nearestMetricDiameter(5.9).size, 'M6');
  assert.equal(nearestMetricDiameter(0), null);
  assert.equal(nearestScrewDiameter(3.6), 3.5);
  assert.equal(nearestScrewDiameter(null), null);
  assert.equal(nearestStandardLength(29.4), 30);
  assert.equal(nearestStandardLength(4), 6);
  assert.equal(nearestStandardLength(200), 150);
  assert.equal(nearestStandardLength(-1), null);
  assert.equal(nearestHingeSize(75.5).inch, '3인치');
  assert.equal(nearestHingeSize(99).mm, 100);
  assert.equal(HINGE_SIZES.length, 4);
  assert.equal(METRIC_DIAMETERS[1].size, 'M4');
  assert.ok(STANDARD_LENGTHS.includes(30));
});

test('규격 후보 — 볼트 M4×30 · 피스 3.5×30 · 경첩 3인치, 길이 없으면 null', () => {
  const bolt = suggestHardware('bolt', 30.8, 4.1);
  assert.equal(bolt.sizeLabel, 'M4×30');
  assert.equal(bolt.lengthStdMm, 30);
  assert.equal(bolt.diameterStd, 4);
  assert.ok(bolt.detail.includes('M4×30'));

  const boltNoD = suggestHardware('bolt', 30.8, null);
  assert.equal(boltNoD.sizeLabel, '길이 30mm');
  assert.ok(boltNoD.detail.includes('굵이'));

  const screw = suggestHardware('screw', 29.4, 3.6);
  assert.equal(screw.sizeLabel, '3.5×30');

  const hinge = suggestHardware('hinge', 75.5, null);
  assert.equal(hinge.sizeLabel, '3인치 경첩');
  assert.ok(hinge.detail.includes('76mm'));

  assert.equal(suggestHardware('bolt', null, 4), null);
  assert.equal(suggestHardware('bolt', 0, 4), null);
});

test('세 선 측정 → 결과 — 카드 긴 변(500px=85.6mm), 길이 180px, 굵이 23.5px → M4×30', () => {
  const res = measureHardware(
    {
      refMm: 85.6,
      width: 1000,
      height: 750,
      ref: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }],
      length: [{ x: 0, y: 0 }, { x: 0.18, y: 0 }],
      diameter: [{ x: 0, y: 0 }, { x: 0.0235, y: 0 }],
    },
    'bolt',
  );
  assert.equal(res.refPx, 500);
  assert.equal(res.lengthMm, 30.8);
  assert.equal(res.diameterMm, 4);
  assert.equal(res.suggestion.sizeLabel, 'M4×30');

  // 기준만 있고 길이가 없으면 후보 없음
  const partial = measureHardware(
    { refMm: 85.6, width: 1000, height: 750, ref: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }], length: null, diameter: null },
    'bolt',
  );
  assert.equal(partial.lengthMm, null);
  assert.equal(partial.suggestion, null);

  // 세로 방향 — 화면 높이(750) 기준으로 거리를 잰다: 기준 0.5*750=375px, 목표 0.15*750=112.5px → 26.5×0.3=7.95≈7.9mm
  const vert = measureHardware(
    {
      refMm: 26.5,
      width: 1000,
      height: 750,
      ref: [{ x: 0, y: 0 }, { x: 0, y: 0.5 }],
      length: [{ x: 0, y: 0 }, { x: 0, y: 0.15 }],
      diameter: null,
    },
    'screw',
  );
  assert.equal(vert.refPx, 375);
  assert.equal(vert.lengthMm, 8);
  assert.equal(vert.suggestion.lengthStdMm, 8);
});
