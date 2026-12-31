// 실행: node --experimental-strip-types --test tests/metalDetector.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  METAL_CAUTION,
  METAL_HISTORY_LENGTH,
  METAL_THRESHOLDS,
  baselineFromSamples,
  chirpIntervalMs,
  deltaFromBaseline,
  formatDelta,
  formatMicroTesla,
  historyStats,
  magneticMagnitude,
  metalBand,
  pushHistory,
  shouldChirp,
  waveRatio,
} from '../src/domain/metalDetector.ts';

test('자기장 크기 — x·y·z 벡터 크기(μT), 이상한 값은 0', () => {
  assert.equal(magneticMagnitude(3, 4, 0), 5);
  assert.equal(magneticMagnitude(0, 0, 45), 45);
  assert.equal(magneticMagnitude(NaN, 0, 45), 0);
  assert.ok(Math.abs(magneticMagnitude(20, 30, 40) - 53.8516) < 0.01);
});

test('반응 단계 — 조용(<3) · 약한 반응(3~8) · 금속 반응(8~20) · 강한 반응(20+)', () => {
  assert.deepEqual(METAL_THRESHOLDS, { notice: 3, found: 8, strong: 20 });
  assert.equal(metalBand(0).id, 'quiet');
  assert.equal(metalBand(2.9).id, 'quiet');
  assert.equal(metalBand(3).id, 'notice');
  assert.equal(metalBand(7.9).id, 'notice');
  assert.equal(metalBand(8).id, 'found');
  assert.equal(metalBand(19.9).id, 'found');
  assert.equal(metalBand(20).id, 'strong');
  assert.equal(metalBand(50).id, 'strong');
  assert.equal(metalBand(NaN).id, 'quiet');
  assert.ok(metalBand(25).hint.length > 0);
});

test('기준값 — 샘플 평균·표준편차, 최소 3개 미만이면 null', () => {
  assert.equal(baselineFromSamples([40, 41]), null);
  assert.equal(baselineFromSamples([40, NaN, 42, -1]), null); // 유효 2개뿐
  const b = baselineFromSamples([38, 40, 42]);
  assert.equal(b.mean, 40);
  assert.equal(b.count, 3);
  assert.ok(Math.abs(b.std - 1.63) < 0.05);

  const flat = baselineFromSamples([45, 45, 45, 45]);
  assert.equal(flat.mean, 45);
  assert.equal(flat.std, 0);

  assert.equal(deltaFromBaseline(52.5, b), 12.5);
  assert.equal(deltaFromBaseline(52.5, null), 0);
});

test('히스토리 — 최근 80개, 이상한 값 무시, 통계·파형 비율', () => {
  let h = [];
  for (let i = 0; i < METAL_HISTORY_LENGTH + 10; i++) h = pushHistory(h, 40 + i);
  assert.equal(h.length, METAL_HISTORY_LENGTH);
  assert.equal(h[0], 50);
  assert.equal(h[h.length - 1], 129);
  assert.equal(pushHistory(h, NaN).length, METAL_HISTORY_LENGTH);
  assert.deepEqual(pushHistory([], -5), []);

  const st = historyStats([40, 50, 60]);
  assert.deepEqual(st, { min: 40, max: 60, avg: 50 });
  assert.deepEqual(historyStats([]), { min: null, max: null, avg: null });

  assert.equal(waveRatio(0), 0);
  assert.equal(waveRatio(150), 1);
  assert.equal(waveRatio(300), 1);
  assert.equal(waveRatio(75), 0.5);
  assert.equal(waveRatio(NaN), 0);
});

test('비프음 간격과 울림 판정 — 강한 반응 220ms · 금속 반응 500ms · 그 아래는 안 울림', () => {
  assert.equal(chirpIntervalMs(2), null);
  assert.equal(chirpIntervalMs(8), 500);
  assert.equal(chirpIntervalMs(19), 500);
  assert.equal(chirpIntervalMs(20), 220);
  assert.equal(chirpIntervalMs(NaN), null);

  assert.equal(shouldChirp(10, Number.NaN, 1000), true);
  assert.equal(shouldChirp(10, 1000, 1400), false);
  assert.equal(shouldChirp(10, 1000, 1500), true);
  assert.equal(shouldChirp(25, 1000, 1220), true);
  assert.equal(shouldChirp(25, 1000, 1219), false);
  assert.equal(shouldChirp(1, 0, 99999), false);
});

test('표시 형식과 주의 문구', () => {
  assert.equal(formatMicroTesla(45.23), '45.2 μT');
  assert.equal(formatMicroTesla(null), '—');
  assert.equal(formatDelta(12.4), '+12.4 μT');
  assert.equal(formatDelta(-3), '-3.0 μT');
  assert.equal(formatDelta(0), '0.0 μT');
  assert.ok(METAL_CAUTION.includes('케이스'));
  assert.ok(METAL_CAUTION.includes('배관'));
});
