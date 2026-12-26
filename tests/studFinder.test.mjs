// 실행: node --experimental-strip-types --test tests/studFinder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  INITIAL_DETECTOR_STATE,
  STUD_BEEP_HZ,
  STUD_BEEP_MS,
  STUD_BEEP_SAMPLE_RATE,
  STUD_CALIBRATION_MIN_SAMPLES,
  STUD_CALIBRATION_SAMPLES,
  STUD_CAUTION_TIP,
  STUD_DEFAULT_SENSITIVITY,
  STUD_MAX_FINDINGS,
  STUD_SAMPLE_INTERVAL_MS,
  STUD_SENSITIVITY,
  STUD_SENSITIVITY_KEYS,
  STUD_USAGE_TIP,
  appendFinding,
  buildBeepPcm,
  buildBeepWavBytes,
  buildWavBytes,
  deviationOf,
  findingGapSec,
  findingTitle,
  formatClock,
  formatDelta,
  formatGap,
  formatMicroTesla,
  heatBand,
  heatOf,
  magneticMagnitude,
  relativePercent,
  stepDetector,
  summarizeSamples,
} from '../src/domain/studFinder.ts';

const NORMAL = STUD_SENSITIVITY.normal; // enter 7 · exit 2.5

function step(state, delta, nowMs, extra = {}) {
  return stepDetector(state, delta, nowMs, {
    enterDelta: NORMAL.enterDelta,
    exitDelta: NORMAL.exitDelta,
    baseline: 30,
    ...extra,
  });
}

test('상수: 샘플 80ms · 보정 8샘플 · 기본 민감도 표준 · 민감도마다 exit < enter', () => {
  assert.equal(STUD_SAMPLE_INTERVAL_MS, 80);
  assert.equal(STUD_CALIBRATION_SAMPLES, 8);
  assert.ok(STUD_CALIBRATION_MIN_SAMPLES < STUD_CALIBRATION_SAMPLES);
  assert.ok(STUD_CALIBRATION_SAMPLES * STUD_SAMPLE_INTERVAL_MS <= 1000);
  assert.equal(STUD_DEFAULT_SENSITIVITY, 'normal');
  assert.deepEqual(STUD_SENSITIVITY_KEYS, ['high', 'normal', 'low']);
  for (const key of STUD_SENSITIVITY_KEYS) {
    const s = STUD_SENSITIVITY[key];
    assert.equal(s.key, key);
    assert.ok(s.enterDelta > 0);
    assert.ok(s.exitDelta > 0 && s.exitDelta < s.enterDelta, `${key} 히스테리시스`);
    assert.ok(s.label.length > 0 && s.note.includes('μT'));
  }
  assert.ok(STUD_SENSITIVITY.high.enterDelta < STUD_SENSITIVITY.normal.enterDelta);
  assert.ok(STUD_SENSITIVITY.normal.enterDelta < STUD_SENSITIVITY.low.enterDelta);
});

test('자기장 크기: √(x²+y²+z²) · 유효하지 않은 값은 0', () => {
  assert.equal(magneticMagnitude(3, 4, 0), 5);
  assert.equal(magneticMagnitude(1, 2, 2), 3);
  assert.ok(Math.abs(magneticMagnitude(0, 0, -45) - 45) < 1e-9);
  assert.equal(magneticMagnitude(Number.NaN, 1, 2), 0);
  assert.equal(magneticMagnitude(1, Number.POSITIVE_INFINITY, 2), 0);
});

test('기준값: 3개 미만이면 null · 평균·표준편차 · 비유한값은 무시', () => {
  assert.equal(summarizeSamples([]), null);
  assert.equal(summarizeSamples([30, 31]), null);
  assert.equal(summarizeSamples([30, Number.NaN, 32]), null);

  const b = summarizeSamples([30, 32, 34]);
  assert.equal(b.count, 3);
  assert.ok(Math.abs(b.mean - 32) < 1e-9);
  assert.ok(Math.abs(b.std - Math.sqrt(8 / 3)) < 1e-9);

  const noisy = summarizeSamples([29, 30, 30, 31, 30, Number.NaN]);
  assert.equal(noisy.count, 5);
  assert.ok(Math.abs(noisy.mean - 30) < 1e-9);
  assert.ok(noisy.std < 1);
});

test('편차 · 상대 편차: 기준보다 강하면 +, 기준이 0이면 상대 편차 0', () => {
  assert.equal(deviationOf(42, 30), 12);
  assert.equal(deviationOf(27.5, 30), -2.5);
  assert.equal(deviationOf(Number.NaN, 30), 0);
  assert.ok(Math.abs(relativePercent(12, 30) - 40) < 1e-9);
  assert.equal(relativePercent(5, 0), 0);
});

test('게이지: 0..1 범위 · 문턱의 2배에서 1 · 색 단계는 낮음→주황→빨강', () => {
  assert.equal(heatOf(-3, 7), 0);
  assert.equal(heatOf(0, 7), 0);
  assert.equal(heatOf(7, 7), 0.5);
  assert.equal(heatOf(14, 7), 1);
  assert.equal(heatOf(99, 7), 1);
  assert.equal(heatOf(7, 4), 0.875);
  assert.equal(heatBand(0), 'calm');
  assert.equal(heatBand(0.27), 'calm');
  assert.equal(heatBand(0.3), 'warm');
  assert.equal(heatBand(0.6), 'warm');
  assert.equal(heatBand(0.65), 'hot');
  assert.equal(heatBand(1), 'hot');
});

test('발견 판정: 문턱 아래에선 반응 없음, 문턱을 넘으면 rising', () => {
  let r = step(INITIAL_DETECTOR_STATE, 3, 1000);
  assert.equal(r.event, 'none');
  assert.equal(r.state.phase, 'idle');
  assert.equal(r.finding, null);

  r = step(r.state, 5, 1080);
  assert.equal(r.event, 'none');
  assert.equal(r.state.phase, 'idle');

  r = step(r.state, 9, 1160);
  assert.equal(r.event, 'rising');
  assert.equal(r.state.phase, 'rising');
  assert.equal(r.state.peakDelta, 9);
  assert.equal(r.state.peakAt, 1160);
  assert.equal(r.finding, null);
});

test('발견 판정: 올라갔다 내려오면 peakDelta·peakAt·baseline 을 담아 1건 발견', () => {
  let st = step(INITIAL_DETECTOR_STATE, 8, 1000).state;
  st = step(st, 14, 1080).state; // 최댓값
  st = step(st, 11, 1160).state; // 내려오는 중 — 아직 해제 문턱 위
  const r = step(st, 2.5, 1240); // 해제 문턱 이하 → 확정
  assert.equal(r.event, 'found');
  assert.equal(r.state.phase, 'idle');
  assert.equal(r.state.lastFoundAt, 1240);
  assert.equal(r.state.nextId, 2);
  assert.deepEqual(r.finding, {
    id: 1,
    at: 1240,
    peakAt: 1080,
    peakDelta: 14,
    baseline: 30,
  });

  // 다음 발견은 번호가 이어지고, 쿨다운(900ms)이 지나야 울린다
  let st2 = step(r.state, 10, 2140).state; // 1240 + 900
  const r2 = step(st2, 0, 2220);
  assert.equal(r2.event, 'found');
  assert.equal(r2.finding.id, 2);
});

test('히스테리시스: 해제 문턱 위에서 흔들려도 한 번만 울린다', () => {
  let st = step(INITIAL_DETECTOR_STATE, 7, 1000).state;
  // 7 ↔ 3 사이를 여러 번 오가도 exit(2.5) 아래로 내려오지 않으면 아직 rising
  for (let i = 0; i < 6; i += 1) {
    const r = step(st, i % 2 === 0 ? 7.2 : 3.1, 1080 + i * 80);
    assert.equal(r.event, 'none');
    assert.equal(r.state.phase, 'rising');
    st = r.state;
  }
  const done = step(st, 2.4, 2000);
  assert.equal(done.event, 'found');
  assert.equal(done.state.phase, 'idle');
  // 발견 직후 다시 문턱 위로 가도 바로 울리지 않는다
  const again = step(done.state, 8, 2100);
  assert.equal(again.event, 'rising');
  const dropped = step(again.state, 0, 2200); // 쿨다운 900ms 안 (1000ms? 2000+900=2900)
  assert.equal(dropped.event, 'none');
  assert.equal(dropped.state.phase, 'idle');
  assert.equal(dropped.state.lastFoundAt, 2000);
  assert.equal(dropped.state.nextId, 2);
});

test('쿨다운: 문턱을 넘었다가 쿨다운 안에 내려오면 발견으로 세지 않는다', () => {
  let st = { ...INITIAL_DETECTOR_STATE, lastFoundAt: 10_000, nextId: 4 };
  st = step(st, 9, 10_400).state; // 쿨다운 안
  let r = step(st, 0, 10_500);
  assert.equal(r.event, 'none');
  assert.equal(r.state.phase, 'idle');
  assert.equal(r.state.nextId, 4);

  st = step(r.state, 9, 10_900).state; // 10_000 + 900 = 쿨다운 끝
  r = step(st, 0, 10_980);
  assert.equal(r.event, 'found');
  assert.equal(r.finding.id, 4);
  assert.equal(r.state.nextId, 5);
});

test('발견 판정: 잘못된 입력은 상태를 바꾸지 않는다', () => {
  const st = step(INITIAL_DETECTOR_STATE, 8, 1000).state;
  const r = step(st, Number.NaN, 1080);
  assert.equal(r.event, 'none');
  assert.equal(r.state, st);
  const r2 = step(st, 12, Number.NaN);
  assert.equal(r2.event, 'none');
  assert.equal(r2.state, st);
});

test('발견 목록: 최신순으로 앞에 쌓고 최대 개수까지만 보관 · 시간 간격', () => {
  const make = (id, at) => ({ id, at, peakAt: at - 80, peakDelta: 10 + id, baseline: 30 });
  let list = [];
  list = appendFinding(list, make(1, 1000));
  list = appendFinding(list, make(2, 3400));
  assert.deepEqual(list.map((f) => f.id), [2, 1]);
  assert.equal(findingGapSec(list[0], list[1]), 2.4);
  assert.equal(findingGapSec(list[1], undefined), null);
  assert.equal(findingGapSec(list[0], { ...list[1], at: 3400 + 500 }), null); // 음수 간격은 null

  for (let i = 3; i <= STUD_MAX_FINDINGS + 5; i += 1) list = appendFinding(list, make(i, i * 1000));
  assert.equal(list.length, STUD_MAX_FINDINGS);
  assert.equal(list[0].id, STUD_MAX_FINDINGS + 5);
  assert.equal(list[list.length - 1].id, 6);
});

test('표기: μT · 편차 부호 · 시각 · 간격 · 발견 제목', () => {
  assert.equal(formatMicroTesla(48.24), '48.2 μT');
  assert.equal(formatMicroTesla(Number.NaN), '— μT');
  assert.equal(formatDelta(12.36), '+12.4 μT');
  assert.equal(formatDelta(-3.21), '−3.2 μT');
  assert.equal(formatDelta(0), '0.0 μT');
  const at = new Date(2026, 11, 26, 21, 5, 7).getTime();
  assert.equal(formatClock(at), '21:05:07');
  assert.equal(formatGap(2.4), '이전 대비 2.4초');
  assert.equal(formatGap(null), '첫 발견');
  assert.equal(findingTitle(3), '발견 3');
});

test('안내 문구: 사용법·한계와 오작동 주의가 들어 있다', () => {
  assert.match(STUD_USAGE_TIP, /편평하게/);
  assert.match(STUD_USAGE_TIP, /천천히/);
  assert.match(STUD_USAGE_TIP, /콘크리트 벽/);
  assert.match(STUD_USAGE_TIP, /참고/);
  assert.match(STUD_USAGE_TIP, /나사못/);
  assert.match(STUD_CAUTION_TIP, /나침반/);
  assert.match(STUD_CAUTION_TIP, /폰 케이스 자석/);
  assert.match(STUD_CAUTION_TIP, /차키/);
});

test('삑 소리: PCM 길이 · 16bit 사인파 · WAV 44바이트 헤더', () => {
  const pcm = buildBeepPcm(880, 90, 22050);
  const expectedCount = Math.floor((22050 * 90) / 1000);
  assert.equal(pcm.length, expectedCount * 2);
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  assert.equal(view.getInt16(0, true), 0); // 페이드 인 시작
  let maxAbs = 0;
  for (let i = 0; i < expectedCount; i += 1) {
    const s = view.getInt16(i * 2, true);
    if (Math.abs(s) > maxAbs) maxAbs = Math.abs(s);
  }
  assert.ok(maxAbs > 8000 && maxAbs <= 12000, `peak ${maxAbs}`);

  const wav = buildBeepWavBytes();
  assert.equal(wav.length, 44 + expectedCount * 2);
  const s = (o, n) => String.fromCharCode(...wav.subarray(o, o + n));
  const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(s(0, 4), 'RIFF');
  assert.equal(s(8, 4), 'WAVE');
  assert.equal(s(12, 4), 'fmt ');
  assert.equal(s(36, 4), 'data');
  assert.equal(dv.getUint32(4, true), 36 + expectedCount * 2);
  assert.equal(dv.getUint16(20, true), 1); // PCM
  assert.equal(dv.getUint16(22, true), 1); // mono
  assert.equal(dv.getUint32(24, true), STUD_BEEP_SAMPLE_RATE);
  assert.equal(dv.getUint32(28, true), STUD_BEEP_SAMPLE_RATE * 2);
  assert.equal(dv.getUint16(32, true), 2);
  assert.equal(dv.getUint16(34, true), 16);
  assert.equal(dv.getUint32(40, true), expectedCount * 2);
  assert.equal(STUD_BEEP_HZ, 880);
  assert.equal(STUD_BEEP_MS, 90);
  // 홀수 바이트 PCM 은 잘라서 data 길이를 짝수로 맞춘다
  const odd = buildWavBytes(new Uint8Array([1, 2, 3]), 16000, 1);
  assert.equal(odd.length, 44 + 2);
  assert.equal(new DataView(odd.buffer).getUint32(40, true), 2);
});
