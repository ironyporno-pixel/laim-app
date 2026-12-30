// 실행: node --experimental-strip-types --test tests/sunPosition.test.mjs   (Node 22.11+)
// 라임 채광·방위·높이 도구 — 순수 계산(각도·스무딩·방위 이름·태양 위치·일출·남중·일몰·햇빛 판정·기압 높이)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMPASS_8,
  COMPASS_16,
  DIRECT_HALF_ANGLE_DEG,
  FLOOR_HEIGHT_M,
  OBLIQUE_HALF_ANGLE_DEG,
  SEASON_OPTIONS,
  SEOUL_COORDS,
  SEOUL_TZ_HOURS,
  SUN_EXPOSURE,
  angleDeltaDeg,
  angularDifferenceDeg,
  compassIndex,
  compassPoint16,
  compassPoint8,
  facingLabel,
  floorEstimateLabel,
  floorsFromMeters,
  formatDayLength,
  formatHM,
  formatHpa,
  formatMeters,
  formatSignedMeters,
  formatSunInterval,
  localParts,
  magneticHeadingFromXY,
  normalizeDeg,
  relativeAltitudeMeters,
  sameClockOnDate,
  seasonReferenceDate,
  smoothAngleDeg,
  smoothValue,
  solarPosition,
  sunExposure,
  sunIntervalsForDay,
  sunPathForDay,
  sunTimes,
} from '../src/domain/sunPosition.ts';

const SEOUL = SEOUL_COORDS;
const TZ = SEOUL_TZ_HOURS;
/** 한국 시간 기준 Date 만들기 — 로컬 시각 h:mi 의 순간 */
const kst = (y, m, d, h = 12, mi = 0, s = 0) => new Date(Date.UTC(y, m - 1, d, h - TZ, mi, s));
const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ''} ${actual} ±${tol} 안에 ${expected} 가 없음`);

/* ───────────── 각도 · 방위 ───────────── */

test('각도 정리(0~360) — 음수·360 초과·NaN 처리', () => {
  assert.equal(normalizeDeg(0), 0);
  assert.equal(normalizeDeg(360), 0);
  assert.equal(normalizeDeg(361), 1);
  assert.equal(normalizeDeg(-1), 359);
  assert.equal(normalizeDeg(-370), 350);
  assert.equal(normalizeDeg(720.5), 0.5);
  assert.equal(normalizeDeg(NaN), 0);
});

test('각도 차이 — 0°/360° 경계에서 짧은 쪽으로 잰다', () => {
  assert.equal(angleDeltaDeg(350, 10), 20);
  assert.equal(angleDeltaDeg(10, 350), -20);
  assert.equal(angleDeltaDeg(0, 180), 180);
  assert.equal(angleDeltaDeg(180, 0), 180);
  assert.equal(angleDeltaDeg(359, 1), 2);
  assert.equal(angleDeltaDeg(90, 95), 5);
  assert.equal(angularDifferenceDeg(350, 10), 20);
  assert.equal(angularDifferenceDeg(100, 260), 160);
  assert.equal(angularDifferenceDeg(280, 100), 180);
});

test('방위 스무딩 — 0°/360° 경계를 넘어도 짧은 쪽으로 이어 가고, 처음 값은 그대로', () => {
  // 처음 값(prev 없음)은 그대로
  assert.equal(smoothAngleDeg(null, 182), 182);
  assert.equal(smoothAngleDeg(undefined, -90), 270);
  assert.equal(smoothAngleDeg(null, 725), 5);

  // 350 → 10 (경계를 넘어 +20 쪽) : 350 + 20×0.2 = 354 (290 쪽으로 튀지 않는다)
  near(smoothAngleDeg(350, 10, 0.2), 354, 1e-9, '350→10');
  // 10 → 350 (경계를 넘어 −20 쪽) : 10 − 4 = 6
  near(smoothAngleDeg(10, 350, 0.2), 6, 1e-9, '10→350');
  // 359.5 → 0.5 : +1×0.2
  near(smoothAngleDeg(359.5, 0.5, 0.2), 359.7, 1e-9, '359.5→0.5');
  // alpha 1 이면 목표값 그대로
  assert.equal(smoothAngleDeg(350, 10, 1), 10);
  // 늘 0 이상 360 미만
  for (const [p, n] of [
    [0, 359],
    [359, 0],
    [180, 181],
    [-10, 10],
    [720, 5],
  ]) {
    const v = smoothAngleDeg(p, n, 0.3);
    assert.ok(v >= 0 && v < 360, `${p}→${n} = ${v}`);
  }
  // 흔들리는 값(90±8)을 계속 넣으면 흔들림 폭이 줄어 90 근처에 머문다
  let v = 90;
  let lo = 90;
  let hi = 90;
  for (let i = 0; i < 120; i += 1) {
    v = smoothAngleDeg(v, 90 + (i % 2 === 0 ? 8 : -8), 0.15);
    if (i > 40) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  assert.ok(hi - lo < 5, `흔들림 폭 ${hi - lo}`);
  near(v, 90, 2, '수렴');
});

test('8방위 · 16방위 · 창 방향 이름(향)', () => {
  assert.deepEqual([...COMPASS_8], ['북', '북동', '동', '남동', '남', '남서', '서', '북서']);
  assert.equal(COMPASS_16.length, 16);
  assert.equal(compassPoint8(0), '북');
  assert.equal(compassPoint8(359), '북');
  assert.equal(compassPoint8(45), '북동');
  assert.equal(compassPoint8(90), '동');
  assert.equal(compassPoint8(135), '남동');
  assert.equal(compassPoint8(180), '남');
  assert.equal(compassPoint8(225), '남서');
  assert.equal(compassPoint8(270), '서');
  assert.equal(compassPoint8(315), '북서');
  assert.equal(compassPoint8(182), '남');
  assert.equal(compassPoint8(-1), '북');

  assert.equal(compassPoint16(0), '북');
  assert.equal(compassPoint16(22.5), '북북동');
  assert.equal(compassPoint16(22), '북북동');
  assert.equal(compassPoint16(45), '북동');
  assert.equal(compassPoint16(67.5), '동북동');
  assert.equal(compassPoint16(67), '동북동');
  assert.equal(compassPoint16(180), '남');
  assert.equal(compassPoint16(202), '남남서');
  assert.equal(compassPoint16(337.5), '북북서');
  assert.equal(compassPoint16(337), '북북서');

  assert.equal(compassIndex(0, 8), 0);
  assert.equal(compassIndex(44, 8), 1);
  assert.equal(compassIndex(44.9, 8), 1);
  assert.equal(compassIndex(337.6, 8), 0);
  assert.equal(compassIndex(180, 16), 8);

  assert.equal(facingLabel(0), '북향');
  assert.equal(facingLabel(182), '남향');
  assert.equal(facingLabel(135), '남동향');
  assert.equal(facingLabel(90), '동향');
  assert.equal(facingLabel(270), '서향');
  assert.equal(facingLabel(320), '북서향');
});

test('자기센서 x·y → 방위 (폰을 평평하게 들었을 때)', () => {
  // 폰 윗면이 북쪽: y 양수 → 0°
  near(magneticHeadingFromXY(0, 30), 0, 1e-9);
  // 윗면이 동쪽(+90°): x = −Bh·sin90 = 음수 → 90°
  near(magneticHeadingFromXY(-30, 0), 90, 1e-9);
  // 남쪽 → 180°, 서쪽 → 270°
  near(magneticHeadingFromXY(0, -30), 180, 1e-9);
  near(magneticHeadingFromXY(30, 0), 270, 1e-9);
  // 45° (북동): x = −Bh·sin45, y = Bh·cos45
  near(magneticHeadingFromXY(-30 * Math.SQRT1_2, 30 * Math.SQRT1_2), 45, 1e-6);
  // 0,0 이나 NaN 이면 0
  assert.equal(magneticHeadingFromXY(0, 0), 0);
  assert.equal(magneticHeadingFromXY(NaN, 3), 0);
});

/* ───────────── 태양 위치 (서울) ───────────── */

test('서울 하지(6/21) — 남중 고도 75.9°, 남중 때 방위 180°, 오전 동쪽·오후 서쪽', () => {
  const pos = solarPosition(kst(2026, 6, 21, 12, 33), SEOUL.lat, SEOUL.lon, TZ);
  near(pos.elevationDeg, 75.89, 0.5, '하지 남중 고도');
  near(pos.azimuthDeg, 180, 1.0, '하지 남중 방위');
  near(pos.declinationDeg, 23.44, 0.15, '하지 적위');
  assert.equal(pos.isDay, true);

  const morning = solarPosition(kst(2026, 6, 21, 8, 0), SEOUL.lat, SEOUL.lon, TZ);
  const evening = solarPosition(kst(2026, 6, 21, 17, 0), SEOUL.lat, SEOUL.lon, TZ);
  assert.ok(morning.azimuthDeg > 60 && morning.azimuthDeg < 110, `오전 8시 방위 ${morning.azimuthDeg}`);
  assert.ok(evening.azimuthDeg > 250 && evening.azimuthDeg < 300, `오후 5시 방위 ${evening.azimuthDeg}`);
  assert.ok(evening.azimuthDeg > morning.azimuthDeg);

  // 새벽 2시는 지평선 아래
  const night = solarPosition(kst(2026, 6, 21, 2, 0), SEOUL.lat, SEOUL.lon, TZ);
  assert.ok(night.elevationDeg < 0);
  assert.equal(night.isDay, false);
});

test('서울 동지·춘분 남중 고도 — 29.0° · 약 52°', () => {
  const winter = solarPosition(kst(2026, 12, 21, 12, 30), SEOUL.lat, SEOUL.lon, TZ);
  near(winter.elevationDeg, 29.01, 0.5, '동지 남중 고도');
  near(winter.azimuthDeg, 180, 1.0, '동지 남중 방위');
  near(winter.declinationDeg, -23.44, 0.2, '동지 적위');

  const equinox = solarPosition(kst(2026, 3, 20, 12, 40), SEOUL.lat, SEOUL.lon, TZ);
  near(equinox.elevationDeg, 52.0, 1.2, '춘분 남중 고도');
  near(equinox.azimuthDeg, 180, 1.0, '춘분 남중 방위');
  near(equinox.declinationDeg, 0, 0.8, '춘분 적위');
});

test('서울 일출·남중·일몰 — 하지 05:11/12:33/19:56 · 춘분 06:37/12:40/18:43 · 동지 07:43/12:30/17:17', () => {
  const summer = sunTimes(kst(2026, 6, 21), SEOUL.lat, SEOUL.lon, TZ);
  near(summer.sunriseMin, 5 * 60 + 11, 3, '하지 일출');
  near(summer.solarNoonMin, 12 * 60 + 33, 2, '하지 남중');
  near(summer.sunsetMin, 19 * 60 + 56, 3, '하지 일몰');
  near(summer.dayLengthMin, 14 * 60 + 45, 6, '하지 낮 길이');
  near(summer.noonElevationDeg, 75.89, 0.5, '하지 남중 고도');
  assert.equal(summer.polarDay, false);
  assert.equal(summer.polarNight, false);

  const equinox = sunTimes(kst(2026, 3, 20), SEOUL.lat, SEOUL.lon, TZ);
  near(equinox.sunriseMin, 6 * 60 + 37, 3, '춘분 일출');
  near(equinox.solarNoonMin, 12 * 60 + 40, 2, '춘분 남중');
  near(equinox.sunsetMin, 18 * 60 + 43, 3, '춘분 일몰');
  near(equinox.dayLengthMin, 12 * 60 + 6, 6, '춘분 낮 길이');
  near(equinox.noonElevationDeg, 52.0, 1.2, '춘분 남중 고도');

  const winter = sunTimes(kst(2026, 12, 21), SEOUL.lat, SEOUL.lon, TZ);
  near(winter.sunriseMin, 7 * 60 + 43, 3, '동지 일출');
  near(winter.solarNoonMin, 12 * 60 + 30, 2, '동지 남중');
  near(winter.sunsetMin, 17 * 60 + 17, 3, '동지 일몰');
  near(winter.dayLengthMin, 9 * 60 + 34, 6, '동지 낮 길이');
  near(winter.noonElevationDeg, 29.01, 0.5, '동지 남중 고도');

  // 일출 < 남중 < 일몰 순서
  for (const t of [summer, equinox, winter]) {
    assert.ok(t.sunriseMin < t.solarNoonMin && t.solarNoonMin < t.sunsetMin);
    near(t.sunsetMin - t.sunriseMin, t.dayLengthMin, 1e-6, '낮 길이 = 일몰 − 일출');
  }
});

test('극지방 — 트롬쇠 여름은 백야(일출·일몰 없음), 겨울은 극야', () => {
  const lat = 69.65;
  const lon = 18.96;
  const summer = sunTimes(kst(2026, 6, 21), lat, lon, 1);
  assert.equal(summer.sunriseMin, null);
  assert.equal(summer.sunsetMin, null);
  assert.equal(summer.polarDay, true);
  assert.equal(summer.polarNight, false);
  assert.equal(summer.dayLengthMin, 1440);

  const winter = sunTimes(kst(2026, 12, 21), lat, lon, 1);
  assert.equal(winter.sunriseMin, null);
  assert.equal(winter.sunsetMin, null);
  assert.equal(winter.polarNight, true);
  assert.equal(winter.polarDay, false);
  assert.equal(winter.dayLengthMin, 0);
});

test('계절 기준 날짜 — 지금=오늘 정오, 하지 6/21, 춘분 3/20, 동지 12/21 (로컬 정오)', () => {
  const now = kst(2026, 12, 31, 2, 4);
  const p0 = localParts(seasonReferenceDate(now, 'now', TZ), TZ);
  assert.deepEqual([p0.year, p0.month, p0.day, p0.hour], [2026, 12, 31, 12]);

  const ps = localParts(seasonReferenceDate(now, 'summer', TZ), TZ);
  assert.deepEqual([ps.year, ps.month, ps.day, ps.hour], [2026, 6, 21, 12]);
  const pe = localParts(seasonReferenceDate(now, 'equinox', TZ), TZ);
  assert.deepEqual([pe.year, pe.month, pe.day, pe.hour], [2026, 3, 20, 12]);
  const pw = localParts(seasonReferenceDate(now, 'winter', TZ), TZ);
  assert.deepEqual([pw.year, pw.month, pw.day, pw.hour], [2026, 12, 21, 12]);

  // 1월 초에도 그 해의 하지·동지를 쓴다
  const jan = kst(2026, 1, 5, 9, 0);
  const psJan = localParts(seasonReferenceDate(jan, 'summer', TZ), TZ);
  assert.deepEqual([psJan.year, psJan.month, psJan.day], [2026, 6, 21]);

  // 지금 시각(02:04)을 계절 날짜에 얹으면 그 날 02:04
  const same = localParts(sameClockOnDate(now, seasonReferenceDate(now, 'summer', TZ), TZ), TZ);
  assert.deepEqual([same.year, same.month, same.day, same.hour, same.minute], [2026, 6, 21, 2, 4]);

  // 계절 칩 4개
  assert.deepEqual(
    SEASON_OPTIONS.map((s) => s.label),
    ['지금', '하지', '춘·추분', '동지'],
  );
});

/* ───────────── 햇빛 판정 ───────────── */

test('햇빛 판정 — 직접(±50°) · 비스듬(±85°) · 그늘 · 해 없음(고도 < 3°)', () => {
  assert.equal(DIRECT_HALF_ANGLE_DEG, 50);
  assert.equal(OBLIQUE_HALF_ANGLE_DEG, 85);

  // 남향 창(180°)에 태양이 남쪽(180°), 고도 30° → 직접
  assert.equal(sunExposure(180, 30, 180), 'direct');
  assert.equal(sunExposure(180 + 50, 30, 180), 'direct'); // 경계 포함
  assert.equal(sunExposure(180 - 50, 30, 180), 'direct');
  assert.equal(sunExposure(181, 30, 180), 'direct');
  // ±51 ~ ±85 → 비스듬
  assert.equal(sunExposure(180 + 51, 30, 180), 'oblique');
  assert.equal(sunExposure(180 - 85, 30, 180), 'oblique');
  assert.equal(sunExposure(180 + 85, 30, 180), 'oblique');
  // ±86 이상 → 그늘
  assert.equal(sunExposure(180 + 86, 30, 180), 'shade');
  assert.equal(sunExposure(0, 30, 180), 'shade');
  assert.equal(sunExposure(90, 30, 180), 'shade');
  // 0°/360° 경계 — 북향 창(0°)에 태양 방위 350°(차이 10°) → 직접
  assert.equal(sunExposure(350, 20, 0), 'direct');
  assert.equal(sunExposure(10, 20, 359), 'direct');
  assert.equal(sunExposure(300, 20, 359), 'oblique'); // 차이 59
  // 해가 낮으면(고도 3° 미만) 해 없음
  assert.equal(sunExposure(180, 2.9, 180), 'night');
  assert.equal(sunExposure(180, -5, 180), 'night');
  assert.equal(sunExposure(180, 3, 180), 'direct');

  // 네 상태 모두 문구가 있다
  for (const id of ['night', 'direct', 'oblique', 'shade']) {
    assert.ok(SUN_EXPOSURE[id].label.length > 0);
    assert.ok(SUN_EXPOSURE[id].hint.length > 0);
  }
  assert.equal(SUN_EXPOSURE.direct.label, '직접 드는 햇빛');
  assert.equal(SUN_EXPOSURE.oblique.label, '비스듬히 드는 햇빛');
  assert.equal(SUN_EXPOSURE.shade.label, '그늘');
});

test('햇빛 드는 시간대 — 남향 창 봄·가을엔 아침~저녁, 북향 겨울엔 없다', () => {
  // 춘분 남향(180°) — 남중(12:40) 무렵을 사이에 두고 한 구간, 직접 드는 때가 포함된다
  const eqSouth = sunIntervalsForDay(kst(2026, 3, 20), SEOUL.lat, SEOUL.lon, TZ, 180, 5);
  assert.equal(eqSouth.length, 1);
  const iv = eqSouth[0];
  assert.ok(iv.startMin <= 7 * 60 + 30, `시작 ${iv.startMin}`);
  assert.ok(iv.endMin >= 18 * 60, `끝 ${iv.endMin}`);
  assert.ok(iv.startMin < 12 * 60 + 40 && iv.endMin > 12 * 60 + 40);
  assert.equal(iv.hasDirect, true);
  assert.ok(iv.directStartMin !== null && iv.directStartMin < 12 * 60 + 40);
  assert.ok(iv.directEndMin !== null && iv.directEndMin > 12 * 60 + 40);
  assert.ok(iv.directStartMin > iv.startMin && iv.directEndMin < iv.endMin);
  near(iv.peakElevationDeg, 52.0, 1.2, '구간 최고 고도');
  assert.ok(iv.peakMin >= 12 * 60 && iv.peakMin <= 13 * 60 + 20, `최고 고도 시각 ${iv.peakMin}`);

  // 하지 북향(0°) — 해가 북동 해돋이·북서 해넘김 때만 두 구간(아침·저녁), 한낮엔 그늘
  const suNorth = sunIntervalsForDay(kst(2026, 6, 21), SEOUL.lat, SEOUL.lon, TZ, 0, 5);
  assert.equal(suNorth.length, 2);
  assert.ok(suNorth[0].startMin < 7 * 60 && suNorth[0].endMin < 12 * 60);
  assert.ok(suNorth[1].startMin > 12 * 60 && suNorth[1].endMin > 18 * 60);
  for (const s of suNorth) {
    assert.ok(s.startMin >= 5 * 60 && s.endMin <= 20 * 60 + 30);
  }

  // 동지 북향 — 해가 남쪽으로만 떠서 북향 창엔 전혀 안 든다
  assert.deepEqual(sunIntervalsForDay(kst(2026, 12, 21), SEOUL.lat, SEOUL.lon, TZ, 0, 5), []);

  // 동지 남향 — 해가 낮게 떠서 시간대가 짧다 (08시대~17시 무렵 안에, 남중 12:30 포함)
  const wiSouth = sunIntervalsForDay(kst(2026, 12, 21), SEOUL.lat, SEOUL.lon, TZ, 180, 5);
  assert.equal(wiSouth.length, 1);
  assert.ok(wiSouth[0].startMin > 7 * 60 + 30 && wiSouth[0].startMin < 9 * 60, `${wiSouth[0].startMin}`);
  assert.ok(wiSouth[0].endMin > 16 * 60 && wiSouth[0].endMin < 17 * 60 + 30, `${wiSouth[0].endMin}`);
  assert.ok(wiSouth[0].startMin < 12 * 60 + 30 && wiSouth[0].endMin > 12 * 60 + 30);
});

test('태양 궤적 — 일출~일몰 점 49개, 정오 근처가 가장 높고 양 끝은 지평선 근처', () => {
  const path = sunPathForDay(kst(2026, 6, 21), SEOUL.lat, SEOUL.lon, TZ, 180, 49);
  assert.equal(path.length, 49);
  const t = sunTimes(kst(2026, 6, 21), SEOUL.lat, SEOUL.lon, TZ);
  near(path[0].minuteOfDay, t.sunriseMin, 1e-6);
  near(path[48].minuteOfDay, t.sunsetMin, 1e-6);
  for (let i = 1; i < path.length; i += 1) {
    assert.ok(path[i].minuteOfDay > path[i - 1].minuteOfDay);
  }
  // 양 끝은 지평선 근처(고도 0° 안팎), 가운데가 가장 높다
  assert.ok(path[0].elevationDeg < 1 && path[0].elevationDeg > -2);
  assert.ok(path[48].elevationDeg < 1 && path[48].elevationDeg > -2);
  const maxEl = Math.max(...path.map((p) => p.elevationDeg));
  near(maxEl, 75.89, 0.6, '궤적 최고 고도');
  // 남향 창 기준 한낮 점은 직접 드는 햇빛
  assert.equal(path[24].exposure, 'direct');
  // 유효한 상태값만 나온다
  for (const p of path) {
    assert.ok(['night', 'direct', 'oblique', 'shade'].includes(p.exposure));
    assert.ok(p.azimuthDeg >= 0 && p.azimuthDeg < 360);
  }
  // 극야(트롬쇠 겨울)면 궤적이 비어 있다
  assert.deepEqual(sunPathForDay(kst(2026, 12, 21), 69.65, 18.96, 1, 180, 49), []);
});

/* ───────────── 표시 서식 ───────────── */

test('시각·낮 길이 서식', () => {
  assert.equal(formatHM(0), '00:00');
  assert.equal(formatHM(331), '05:31');
  assert.equal(formatHM(331.4), '05:31');
  assert.equal(formatHM(331.6), '05:32');
  assert.equal(formatHM(12 * 60 + 33), '12:33');
  assert.equal(formatHM(1439), '23:59');
  assert.equal(formatHM(1440), '23:59');
  assert.equal(formatHM(5000), '23:59');
  assert.equal(formatHM(-30), '00:00');
  assert.equal(formatHM(null), '—');
  assert.equal(formatHM(undefined), '—');
  assert.equal(formatHM(NaN), '—');

  assert.equal(formatDayLength(14 * 60 + 45.6), '14시간 46분');
  assert.equal(formatDayLength(46), '46분');
  assert.equal(formatDayLength(0), '0분');
  assert.equal(formatDayLength(NaN), '0분');

  assert.equal(formatSunInterval({ startMin: 8 * 60 + 40, endMin: 11 * 60 + 5 }), '08:40~11:05');
  assert.equal(formatSunInterval({ startMin: 16 * 60 + 55, endMin: 19 * 60 + 35 }), '16:55~19:35');
});

test('미터·기압 서식과 층 참고치', () => {
  assert.equal(formatSignedMeters(3.14), '+3.1m');
  assert.equal(formatSignedMeters(-1.24), '-1.2m');
  assert.equal(formatSignedMeters(0), '0.0m');
  assert.equal(formatSignedMeters(0.04), '0.0m');
  assert.equal(formatSignedMeters(-0.04), '0.0m');
  assert.equal(formatSignedMeters(NaN), '0.0m');
  assert.equal(formatMeters(42.35), '42.4m');
  assert.equal(formatMeters(NaN), '—');
  assert.equal(formatHpa(1012.84), '1012.8 hPa');
  assert.equal(formatHpa(NaN), '—');

  assert.equal(FLOOR_HEIGHT_M, 3.0);
  assert.equal(floorEstimateLabel(3.1), '약 +1.0층');
  assert.equal(floorEstimateLabel(-2.9), '약 -1.0층');
  assert.equal(floorEstimateLabel(0.3), '같은 층 높이');
  assert.equal(floorEstimateLabel(6.2), '약 +2.1층');
  assert.equal(floorsFromMeters(6), 2);
});

/* ───────────── 높이 (기압계) ───────────── */

test('기압 → 상대 높이 Δh — 1 hPa 낮아지면 약 +8.3m, 같은 기압이면 0, 잘못된 값은 0', () => {
  assert.equal(relativeAltitudeMeters(1000, 1000), 0);
  near(relativeAltitudeMeters(1012.25, 1013.25), 8.329, 0.01, '1 hPa 상승');
  near(relativeAltitudeMeters(1013.25, 1012.25), -8.33, 0.02, '1 hPa 하강');
  // 3m(약 1층) 오르면 기압이 약 0.35 hPa 내려간다
  const p0 = 1013.25;
  const p3 = p0 * Math.pow(1 - 3 / 44330, 5.255);
  assert.ok(p0 - p3 > 0.3 && p0 - p3 < 0.4, `3m 기압차 ${p0 - p3}`);
  near(relativeAltitudeMeters(p3, p0), 3, 0.05, '3m 왕복');
  // 0 이하·NaN 은 0
  assert.equal(relativeAltitudeMeters(0, 1013), 0);
  assert.equal(relativeAltitudeMeters(-1, 1013), 0);
  assert.equal(relativeAltitudeMeters(1013, 0), 0);
  assert.equal(relativeAltitudeMeters(NaN, 1013), 0);
  assert.equal(relativeAltitudeMeters(1013, NaN), 0);
});

test('기압 스무딩 — 처음 값은 그대로, 잡음은 둔하게 따라간다', () => {
  assert.equal(smoothValue(null, 1013.2, 0.35), 1013.2);
  assert.equal(smoothValue(undefined, 1000, 0.5), 1000);
  near(smoothValue(1000, 1002, 0.35), 1000.7, 1e-9);
  near(smoothValue(1000, 998, 0.5), 999, 1e-9);
  assert.equal(smoothValue(NaN, 1000, 0.5), 1000);
  // alpha 1 이면 목표값 그대로
  assert.equal(smoothValue(1000, 1002, 1), 1002);
});
