// 실행: node --experimental-strip-types --test tests/noiseMeter.test.mjs   (Node 22.11+)
// 라임 소음 측정기(데시벨) 순수 로직 — dBFS→dB 변환 · 보정 · 통계 · 단계 · 기록 요약
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALERT_DB,
  DB_OFFSET_MAX,
  DB_OFFSET_MIN,
  DEFAULT_DB_OFFSET,
  EMPTY_NOISE_STATS,
  NOISE_BANDS,
  NOISE_HISTORY_LENGTH,
  NOISE_MAX_RECORDS,
  NOISE_STORE_KEY,
  addNoiseRecord,
  addNoiseSample,
  clampDbOffset,
  createNoiseRecord,
  crossedAlertThreshold,
  dbFromDbfsSamples,
  dbToBarRatio,
  dbfsToDb,
  formatDb,
  formatElapsedClock,
  formatNoiseDateTime,
  formatNoiseDuration,
  makeNoiseRecordId,
  noiseBand,
  noiseRecordSummary,
  parseNoiseRecords,
  pushDbHistory,
  removeNoiseRecord,
  serializeNoiseRecords,
  sortNoiseRecords,
  summarizeNoise,
} from '../src/domain/noiseMeter.ts';

test('dBFS → 추정 dB — 보정 오프셋(+100 기본)과 30~130 클램프, 이상한 값은 null', () => {
  assert.equal(DEFAULT_DB_OFFSET, 100);
  assert.equal(DB_OFFSET_MIN, 80);
  assert.equal(DB_OFFSET_MAX, 120);
  assert.equal(NOISE_STORE_KEY, 'laim:noise-records:v1');

  assert.equal(dbfsToDb(-40, 100), 60);
  assert.equal(dbfsToDb(-40), 60);
  assert.equal(dbfsToDb(-43.26, 100), 56.7); // 소수 첫째 자리 반올림
  assert.equal(dbfsToDb(-160, 100), 30); // 완전 무음 → 표시 하한
  assert.equal(dbfsToDb(0, 100), 100);
  assert.equal(dbfsToDb(40, 100), 130); // 표시 상한
  assert.equal(dbfsToDb(-40, 120), 80); // 보정 +120
  assert.equal(dbfsToDb(-40, 10), 40); // 범위 밖 보정은 80으로 당겨짐
  assert.equal(dbfsToDb(-40, 999), 80); // 120으로 당겨짐 → -40+120
  assert.equal(dbfsToDb(null), null);
  assert.equal(dbfsToDb(undefined), null);
  assert.equal(dbfsToDb(Number.NaN), null);
  assert.equal(dbfsToDb(Number.POSITIVE_INFINITY), null);

  // clampDbOffset
  assert.equal(clampDbOffset(100), 100);
  assert.equal(clampDbOffset(79), 80);
  assert.equal(clampDbOffset(121), 120);
  assert.equal(clampDbOffset(100.6), 101);
  assert.equal(clampDbOffset(Number.NaN), 100);
});

test('dBFS 원본 배열 → 보정 바꿀 때 다시 계산 — 잘못된 값은 건너뛴다', () => {
  const dbfs = [-50, -40, null, -30, Number.NaN];
  assert.deepEqual(dbFromDbfsSamples(dbfs, 100), [50, 60, 70]);
  assert.deepEqual(dbFromDbfsSamples(dbfs, 110), [60, 70, 80]);
  assert.deepEqual(dbFromDbfsSamples([], 100), []);
  assert.deepEqual(dbFromDbfsSamples([-160, -100], 100), [30, 30]);
});

test('소음 단계 — 조용함 <45 · 보통 45~65 · 공사 소음/주의 65~80 · 민원 위험 80+', () => {
  assert.deepEqual(
    NOISE_BANDS.map((b) => b.id),
    ['quiet', 'normal', 'caution', 'danger'],
  );
  assert.equal(ALERT_DB, 80);
  assert.equal(noiseBand(30).id, 'quiet');
  assert.equal(noiseBand(44.9).id, 'quiet');
  assert.equal(noiseBand(45).id, 'normal');
  assert.equal(noiseBand(64.9).id, 'normal');
  assert.equal(noiseBand(65).id, 'caution');
  assert.equal(noiseBand(79.9).id, 'caution');
  assert.equal(noiseBand(80).id, 'danger');
  assert.equal(noiseBand(110).id, 'danger');
  for (const db of [30, 50, 70, 90]) {
    const b = noiseBand(db);
    assert.ok(b.label.length > 0 && b.hint.length > 0);
  }
  assert.equal(noiseBand(80).label, '민원 위험');
  assert.equal(noiseBand(30).label, '조용함');
});

test('막대 비율 — 30 dB 0, 120 dB 이상 1, 75 dB 는 0.5', () => {
  assert.equal(dbToBarRatio(30), 0);
  assert.equal(dbToBarRatio(20), 0);
  assert.equal(dbToBarRatio(120), 1);
  assert.equal(dbToBarRatio(140), 1);
  assert.equal(dbToBarRatio(75), 0.5);
  assert.equal(dbToBarRatio(Number.NaN), 0);
  assert.equal(dbToBarRatio(60, 30, 30), 0);
});

test('통계 — 최소/평균/최대, 원본 유지, 잘못된 값 무시', () => {
  assert.deepEqual(EMPTY_NOISE_STATS, { count: 0, minDb: null, maxDb: null, sumDb: 0, avgDb: null });

  const one = addNoiseSample(EMPTY_NOISE_STATS, 62.34);
  assert.equal(one.count, 1);
  assert.equal(one.minDb, 62.3);
  assert.equal(one.maxDb, 62.3);
  assert.equal(one.avgDb, 62.3);
  assert.equal(EMPTY_NOISE_STATS.count, 0); // 원본 유지

  const s = summarizeNoise([50, 60, 70]);
  assert.equal(s.count, 3);
  assert.equal(s.minDb, 50);
  assert.equal(s.maxDb, 70);
  assert.equal(s.sumDb, 180);
  assert.equal(s.avgDb, 60);

  const withBad = summarizeNoise([50, Number.NaN, 70]);
  assert.equal(withBad.count, 2);
  assert.equal(withBad.avgDb, 60);
  assert.equal(addNoiseSample(s, null), s); // 숫자가 아니면 그대로

  // 표시 범위 클램프
  const clamped = summarizeNoise([-5, 500]);
  assert.equal(clamped.minDb, 30);
  assert.equal(clamped.maxDb, 130);
});

test('히스토리 — 최근 30샘플만 남기고, 잘못된 값은 놔둔다', () => {
  assert.equal(NOISE_HISTORY_LENGTH, 30);
  assert.deepEqual(pushDbHistory([], 55), [55]);
  assert.deepEqual(pushDbHistory([55], Number.NaN), [55]);
  assert.deepEqual(pushDbHistory([55], 64.27), [55, 64.3]);

  let h = [];
  for (let i = 0; i < 40; i += 1) h = pushDbHistory(h, 40 + i);
  assert.equal(h.length, 30);
  assert.equal(h[0], 50); // 40..49 버려지고 50..79 남음
  assert.equal(h[29], 79);
  assert.deepEqual(pushDbHistory([10, 20], 30, 1), [30]);
});

test('80 dB 기준선 — 위로 넘어설 때만 참 (머무는 동안은 거짓)', () => {
  assert.equal(crossedAlertThreshold(79, 80), true);
  assert.equal(crossedAlertThreshold(79.9, 80.4), true);
  assert.equal(crossedAlertThreshold(null, 80), true);
  assert.equal(crossedAlertThreshold(undefined, 85), true);
  assert.equal(crossedAlertThreshold(80, 85), false);
  assert.equal(crossedAlertThreshold(85, 90), false);
  assert.equal(crossedAlertThreshold(85, 79), false);
  assert.equal(crossedAlertThreshold(79, 79.9), false);
  assert.equal(crossedAlertThreshold(70, Number.NaN), false);
  assert.equal(crossedAlertThreshold(65, 72, 70), true); // 기준값 바꾸기
});

test('표시 형식 — dB 정수 · 측정 시간 · 경과 시계 · 일시', () => {
  assert.equal(formatDb(62.4), '62');
  assert.equal(formatDb(62.5), '63');
  assert.equal(formatDb(null), '--');
  assert.equal(formatDb(undefined), '--');
  assert.equal(formatDb(Number.NaN), '--');

  assert.equal(formatNoiseDuration(0), '0초');
  assert.equal(formatNoiseDuration(45), '45초');
  assert.equal(formatNoiseDuration(60), '1분');
  assert.equal(formatNoiseDuration(83), '1분 23초');
  assert.equal(formatNoiseDuration(3600), '60분');
  assert.equal(formatNoiseDuration(-5), '0초');

  assert.equal(formatElapsedClock(0), '00:00');
  assert.equal(formatElapsedClock(83000), '01:23');
  assert.equal(formatElapsedClock(750000), '12:30');
  assert.equal(formatElapsedClock(-100), '00:00');

  const ts = new Date(2026, 11, 30, 1, 40, 59).getTime();
  assert.equal(formatNoiseDateTime(ts), '2026-12-30 01:40');
  assert.equal(formatNoiseDateTime(Number.NaN), '');
});

test('기록 만들기 — 샘플이 없으면 null, 현장명 60자 자름, 기본값', () => {
  assert.equal(
    createNoiseRecord({ stats: EMPTY_NOISE_STATS, now: 1000 }),
    null,
  );

  const stats = summarizeNoise([50, 70, 60]);
  const rec = createNoiseRecord({
    id: 'noise-test-1',
    now: 1767026400000,
    siteName: '  잠실 17평 리모델링  ',
    stats,
    durationSec: 83.4,
    offset: 105,
    photoUri: null,
  });
  assert.ok(rec);
  assert.deepEqual(rec, {
    id: 'noise-test-1',
    createdAt: 1767026400000,
    siteName: '잠실 17평 리모델링',
    avgDb: 60,
    maxDb: 70,
    minDb: 50,
    durationSec: 83,
    sampleCount: 3,
    offset: 105,
    photoUri: null,
  });

  const long = createNoiseRecord({
    stats,
    now: 5,
    siteName: '가'.repeat(100),
    offset: 500,
  });
  assert.ok(long);
  assert.equal(long.siteName.length, 60);
  assert.equal(long.offset, 120);
  assert.equal(long.durationSec, 0);
  assert.ok(long.id.startsWith('noise-'));
  assert.equal(long.photoUri, null);

  assert.ok(makeNoiseRecordId(12345).startsWith('noise-'));
  assert.notEqual(makeNoiseRecordId(1, 1), makeNoiseRecordId(1, 2));
});

test('복사·공유 요약 — 현장·일시·평균/최대/최소·시간·보정·추정치 안내', () => {
  const rec = createNoiseRecord({
    id: 'noise-sum',
    now: new Date(2026, 11, 30, 1, 40).getTime(),
    siteName: '잠실 17평',
    stats: summarizeNoise([45, 65, 85]),
    durationSec: 83,
    offset: 100,
    photoUri: 'file:///laim-noise/noise-sum.jpg',
  });
  const text = noiseRecordSummary(rec);
  assert.ok(text.includes('[라임 소음 측정 기록]'));
  assert.ok(text.includes('현장: 잠실 17평'));
  assert.ok(text.includes('일시: 2026-12-30 01:40'));
  assert.ok(text.includes('평균 65 dB · 최대 85 dB · 최소 45 dB'));
  assert.ok(text.includes('측정 시간: 1분 23초 · 샘플 3개'));
  assert.ok(text.includes('보정: +100 dB'));
  assert.ok(text.includes('추정치'));
  assert.ok(text.includes('공인 소음계·법적 측정용이 아닙니다'));

  const noSite = noiseRecordSummary(createNoiseRecord({ stats: summarizeNoise([60]), now: 1, offset: 95 }));
  assert.ok(!noSite.includes('현장:'));
  assert.ok(noSite.includes('보정: +95 dB'));
  assert.ok(noSite.includes('샘플 1개'));
});

test('저장 목록 — 최신순 · 같은 id 교체 · 최대 개수 · 삭제', () => {
  assert.equal(NOISE_MAX_RECORDS, 100);
  const mk = (id, createdAt) =>
    createNoiseRecord({ id, now: createdAt, stats: summarizeNoise([60]), offset: 100 });
  const a = mk('a', 100);
  const b = mk('b', 300);
  const c = mk('c', 200);

  assert.deepEqual(sortNoiseRecords([a, b, c]).map((r) => r.id), ['b', 'c', 'a']);
  assert.deepEqual(addNoiseRecord([a, c], b).map((r) => r.id), ['b', 'c', 'a']);
  // 같은 id 는 교체
  const b2 = mk('b', 50);
  const replaced = addNoiseRecord([a, b, c], b2);
  assert.equal(replaced.length, 3);
  assert.deepEqual(replaced.map((r) => r.id), ['c', 'a', 'b']);
  assert.equal(replaced.find((r) => r.id === 'b').createdAt, 50);
  // 최대 개수
  const many = addNoiseRecord([a, b, c], mk('d', 400), 2);
  assert.deepEqual(many.map((r) => r.id), ['d', 'b']);
  // 삭제
  assert.deepEqual(removeNoiseRecord([a, b, c], 'b').map((r) => r.id), ['a', 'c']);
  assert.deepEqual(removeNoiseRecord([a, b, c], 'zzz').map((r) => r.id), ['a', 'b', 'c']);
});

test('저장 문자열 — 왕복 · 깨진 값은 빈 목록 · 이상한 항목은 버리고 정리', () => {
  const r1 = createNoiseRecord({
    id: 'n1',
    now: 1000,
    siteName: '현장 A',
    stats: summarizeNoise([50, 70]),
    durationSec: 12,
    offset: 100,
    photoUri: 'file:///laim-noise/n1.jpg',
  });
  const r2 = createNoiseRecord({ id: 'n2', now: 2000, stats: summarizeNoise([80]), offset: 100 });

  assert.deepEqual(parseNoiseRecords(null), []);
  assert.deepEqual(parseNoiseRecords(''), []);
  assert.deepEqual(parseNoiseRecords('not json'), []);
  assert.deepEqual(parseNoiseRecords('{}'), []);
  assert.deepEqual(parseNoiseRecords('[]'), []);

  const raw = serializeNoiseRecords([r1, r2]);
  const back = parseNoiseRecords(raw);
  assert.equal(back.length, 2);
  assert.equal(back[0].id, 'n2'); // 최신순
  assert.equal(back[1].id, 'n1');
  assert.deepEqual(back[1], r1);

  // 깨진 항목·이상한 값 정리
  const messy = JSON.stringify([
    r1,
    null,
    'x',
    { id: 'bad-no-createdAt', avgDb: 60, maxDb: 70, minDb: 50 },
    { id: 'bad-str', createdAt: 1, avgDb: '60', maxDb: 70, minDb: 50 },
    { id: 'weird', createdAt: 5, avgDb: 500, maxDb: -10, minDb: 60, offset: 999, photoUri: '' },
  ]);
  const cleaned = parseNoiseRecords(messy);
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].id, 'n1'); // createdAt 1000 > 5
  assert.equal(cleaned[1].id, 'weird');
  assert.equal(cleaned[1].avgDb, 130);
  assert.equal(cleaned[1].minDb, 60);
  assert.equal(cleaned[1].maxDb, 30);
  assert.equal(cleaned[1].offset, 120);
  assert.equal(cleaned[1].photoUri, null);
  assert.equal(cleaned[1].siteName, '');

  // 최신순으로 저장되고 최대 개수로 자른다
  const many = Array.from({ length: 5 }, (_, i) =>
    createNoiseRecord({ id: `m${i}`, now: 1000 + i, stats: summarizeNoise([60]) }),
  );
  assert.equal(JSON.parse(serializeNoiseRecords(many)).length, 5);
  assert.equal(JSON.parse(serializeNoiseRecords(many))[0].id, 'm4');
});
