// 실행: node --experimental-strip-types --test tests/geofence.test.mjs   (Node 22.11+)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_RADIUS_M,
  EMPTY_GEOFENCE_STATE,
  EVENT_COOLDOWN_MS,
  GEOFENCE_STORE_KEY,
  IOS_GEOFENCE_LIMIT,
  MAX_ACTIVE_GEOFENCES,
  MAX_STORED_RECORDS,
  RADIUS_OPTIONS,
  applyGeofenceTrigger,
  canTriggerGeofenceEvent,
  clampRadius,
  cooldownRemainingMs,
  countActiveGeofenceSites,
  formatKstTime,
  formatStayDuration,
  geofenceNotification,
  geofenceTransition,
  haversineMeters,
  isInsideGeofence,
  isOngoingCheckin,
  isValidLatLng,
  kstDateKey,
  parseGeofenceState,
  removeGeofenceSite,
  selectGeofencesToRegister,
  serializeGeofenceState,
  setGeofenceEnabled,
  sortGeofenceSites,
  stayDurationMs,
  toGeofenceRegions,
  todayCheckinRecords,
  updateGeofenceSite,
  upsertGeofenceSite,
} from '../src/domain/geofence.ts';

const AT = (iso) => Date.parse(iso); // 예: '2026-12-31T09:00:00+09:00'

const JAMSIL = { latitude: 37.5133, longitude: 127.1 };

function site(siteId, patch = {}) {
  return {
    siteId,
    title: `현장 ${siteId}`,
    latitude: JAMSIL.latitude,
    longitude: JAMSIL.longitude,
    radiusM: 100,
    enabled: true,
    locatedAt: AT('2026-12-30T09:00:00+09:00'),
    lastActiveAt: null,
    ...patch,
  };
}

function stateWith(sites, patch = {}) {
  return { ...EMPTY_GEOFENCE_STATE, enabled: true, sites, lastTriggers: {}, records: [], ...patch };
}

test('상수 — 기본 반경 100m(50~500m) · 반경 칩 4종 · 쿨다운 10분 · iOS 20개 / 라임 15곳 상한', () => {
  assert.equal(DEFAULT_RADIUS_M, 100);
  assert.deepEqual([...RADIUS_OPTIONS], [50, 100, 200, 300]);
  assert.equal(EVENT_COOLDOWN_MS, 10 * 60 * 1000);
  assert.equal(IOS_GEOFENCE_LIMIT, 20);
  assert.equal(MAX_ACTIVE_GEOFENCES, 15);
  assert.ok(MAX_ACTIVE_GEOFENCES < IOS_GEOFENCE_LIMIT, '20개 한도에 여유를 둔다');
  assert.equal(GEOFENCE_STORE_KEY, 'laim:geofence:v1');
  assert.equal(MAX_STORED_RECORDS, 80);
});

test('하버사인 거리 — 같은 점 0m, 위도 0.001° ≈ 111m, 잠실 ↔ 강남역 약 8.7km, 대칭', () => {
  assert.equal(haversineMeters(JAMSIL, JAMSIL), 0);

  const north = { latitude: JAMSIL.latitude + 0.001, longitude: JAMSIL.longitude };
  const d = haversineMeters(JAMSIL, north);
  assert.ok(Math.abs(d - 111.19) < 0.5, `0.001° 거리 ${d}`);

  // 경도 1° 는 위도에 따라 줄어든다 (위도 37.5° 에서 약 88.3km)
  const east = { latitude: JAMSIL.latitude, longitude: JAMSIL.longitude + 0.001 };
  const de = haversineMeters(JAMSIL, east);
  assert.ok(de > 80 && de < 95, `경도 0.001° 거리 ${de}`);

  const cityHall = { latitude: 37.5665, longitude: 126.978 };
  const gangnam = { latitude: 37.4979, longitude: 127.0276 };
  const sea = haversineMeters(cityHall, gangnam);
  assert.ok(sea > 8500 && sea < 9100, `시청 ↔ 강남역 ${sea}`);
  assert.equal(haversineMeters(cityHall, gangnam), haversineMeters(gangnam, cityHall));
});

test('좌표 유효성 — 범위 밖·NaN·(0,0) 은 거른다', () => {
  assert.equal(isValidLatLng(37.5133, 127.1), true);
  assert.equal(isValidLatLng(-33.86, 151.2), true);
  assert.equal(isValidLatLng(0, 0), false);
  assert.equal(isValidLatLng(91, 127), false);
  assert.equal(isValidLatLng(37, 181), false);
  assert.equal(isValidLatLng(NaN, 127), false);
  assert.equal(isValidLatLng('37.5', 127), false);
  assert.equal(isValidLatLng(null, undefined), false);
});

test('반경 안/밖 판정 — 거리 = 반경(경계)은 안쪽, 반경을 넘으면 바깥', () => {
  const inside50m = { latitude: JAMSIL.latitude + 50 / 111195, longitude: JAMSIL.longitude };
  assert.equal(isInsideGeofence(inside50m, JAMSIL, 100), true);
  assert.equal(isInsideGeofence(inside50m, JAMSIL, 40), false);

  const edge = { latitude: JAMSIL.latitude + 100 / 111195, longitude: JAMSIL.longitude };
  const dist = haversineMeters(JAMSIL, edge);
  assert.ok(Math.abs(dist - 100) < 0.01);
  assert.equal(isInsideGeofence(edge, JAMSIL, dist), true, '경계는 안쪽');
  assert.equal(isInsideGeofence(edge, JAMSIL, dist - 0.5), false, '반경을 넘으면 바깥');
  assert.equal(isInsideGeofence(JAMSIL, JAMSIL, 50), true);
});

test('반경 보정 — 50~500m 정수, 숫자가 아니면 기본 100m', () => {
  assert.equal(clampRadius(10), 50);
  assert.equal(clampRadius(999), 500);
  assert.equal(clampRadius(137.6), 138);
  assert.equal(clampRadius('abc'), 100);
  assert.equal(clampRadius(undefined), 100);
  assert.equal(clampRadius(null), 100);
  assert.equal(clampRadius(NaN), 100);
});

test('진입/이탈 판정 — 처음 관측(null)은 이벤트 없음, 밖→안 enter, 안→밖 exit', () => {
  assert.equal(geofenceTransition(null, true), null);
  assert.equal(geofenceTransition(null, false), null);
  assert.equal(geofenceTransition(false, true), 'enter');
  assert.equal(geofenceTransition(true, false), 'exit');
  assert.equal(geofenceTransition(true, true), null);
  assert.equal(geofenceTransition(false, false), null);
});

test('쿨다운 — 같은 현장은 울린 뒤 10분 동안 다시 울리지 않는다', () => {
  const t0 = AT('2026-12-31T09:00:00+09:00');
  const last = { kind: 'enter', at: t0 };
  assert.equal(canTriggerGeofenceEvent(undefined, t0), true);
  assert.equal(canTriggerGeofenceEvent(null, t0), true);
  assert.equal(canTriggerGeofenceEvent(last, t0), false);
  assert.equal(canTriggerGeofenceEvent(last, t0 + 9 * 60 * 1000 + 59 * 1000), false);
  assert.equal(cooldownRemainingMs(last, t0 + 4 * 60 * 1000), 6 * 60 * 1000);
  assert.equal(canTriggerGeofenceEvent(last, t0 + 10 * 60 * 1000 - 1), false);
  assert.equal(canTriggerGeofenceEvent(last, t0 + 10 * 60 * 1000), true);
  assert.equal(cooldownRemainingMs(last, t0 + EVENT_COOLDOWN_MS), 0);
  assert.equal(cooldownRemainingMs(null, t0), 0);
});

test('알림 문구 — 진입 "📍 {현장명} 도착했어요 — 출근 체크할까요?" · 이탈 "🏁 {현장명}에서 나왔어요 — 오늘 일보 남길까요?"', () => {
  const enter = geofenceNotification('enter', '잠실 주택');
  assert.equal(enter.title, '📍 잠실 주택 도착했어요 — 출근 체크할까요?');
  assert.ok(enter.body.length > 0);
  const exit = geofenceNotification('exit', '잠실 주택');
  assert.equal(exit.title, '🏁 잠실 주택에서 나왔어요 — 오늘 일보 남길까요?');
  assert.ok(exit.body.length > 0);
  // 이름이 비면 '현장'으로
  assert.equal(geofenceNotification('enter', '  ').title, '📍 현장 도착했어요 — 출근 체크할까요?');
});

test('진입 적용 — 도착 기록 생성 · 현장 lastActiveAt · lastTriggers 갱신, 원본 state 는 그대로', () => {
  const t0 = AT('2026-12-31T09:05:00+09:00');
  const before = stateWith([site('a', { title: '잠실 주택' })]);
  const res = applyGeofenceTrigger(before, 'a', 'enter', t0);

  assert.equal(res.fired, true);
  assert.equal(res.reason, 'ok');
  assert.ok(res.record);
  assert.equal(res.record.siteId, 'a');
  assert.equal(res.record.siteTitle, '잠실 주택');
  assert.equal(res.record.enterAt, t0);
  assert.equal(res.record.exitAt, null);
  assert.equal(res.record.day, '2026-12-31');
  assert.equal(res.state.records.length, 1);
  assert.equal(res.state.records[0].id, res.record.id);
  assert.deepEqual(res.state.lastTriggers.a, { kind: 'enter', at: t0 });
  assert.equal(res.state.sites[0].lastActiveAt, t0);
  assert.equal(isOngoingCheckin(res.state.records[0]), true);
  // 원본 유지
  assert.equal(before.records.length, 0);
  assert.equal(before.sites[0].lastActiveAt, null);
  assert.deepEqual(before.lastTriggers, {});
});

test('이탈 적용 — 열린 기록을 닫고 체류 시간이 나온다(11분)', () => {
  const t0 = AT('2026-12-31T09:05:00+09:00');
  const t1 = t0 + 11 * 60 * 1000;
  const s1 = applyGeofenceTrigger(stateWith([site('a')]), 'a', 'enter', t0).state;
  const res = applyGeofenceTrigger(s1, 'a', 'exit', t1);

  assert.equal(res.fired, true);
  assert.equal(res.reason, 'ok');
  assert.equal(res.state.records.length, 1);
  const rec = res.state.records[0];
  assert.equal(rec.enterAt, t0);
  assert.equal(rec.exitAt, t1);
  assert.equal(isOngoingCheckin(rec), false);
  const stay = stayDurationMs(rec, t1 + 999999);
  assert.equal(stay, 11 * 60 * 1000);
  assert.equal(formatStayDuration(stay), '11분');
  assert.equal(res.state.lastTriggers.a.kind, 'exit');
});

test('같은 현장 중복 방지 — 쿨다운 안의 같은 이벤트·반대 이벤트 모두 무시, 10분 뒤 중복 enter 는 already_inside', () => {
  const t0 = AT('2026-12-31T09:00:00+09:00');
  const s1 = applyGeofenceTrigger(stateWith([site('a')]), 'a', 'enter', t0).state;

  const again = applyGeofenceTrigger(s1, 'a', 'enter', t0 + 60 * 1000);
  assert.equal(again.fired, false);
  assert.equal(again.reason, 'cooldown');
  assert.equal(again.state, s1, '상태를 바꾸지 않는다');

  const flap = applyGeofenceTrigger(s1, 'a', 'exit', t0 + 2 * 60 * 1000);
  assert.equal(flap.fired, false);
  assert.equal(flap.reason, 'cooldown');
  assert.equal(flap.state.records[0].exitAt, null, '쿨다운 중 이탈은 기록도 닫지 않는다');

  const later = applyGeofenceTrigger(s1, 'a', 'enter', t0 + 10 * 60 * 1000 + 1);
  assert.equal(later.fired, false);
  assert.equal(later.reason, 'already_inside');
  assert.equal(later.state.records.length, 1);
});

test('다른 현장은 서로 쿨다운에 영향을 주지 않는다', () => {
  const t0 = AT('2026-12-31T09:00:00+09:00');
  const st = stateWith([site('a'), site('b', { title: '송파 상가' })]);
  const e1 = applyGeofenceTrigger(st, 'a', 'enter', t0);
  const e2 = applyGeofenceTrigger(e1.state, 'b', 'enter', t0 + 1000);
  assert.equal(e1.fired, true);
  assert.equal(e2.fired, true);
  assert.equal(e2.state.records.length, 2);
  assert.deepEqual(Object.keys(e2.state.lastTriggers).sort(), ['a', 'b']);
});

test('전체 OFF·현장 OFF·모르는 현장 — 실제 이벤트는 울리지 않고, force(모의 테스트)는 건너뛴다', () => {
  const t0 = AT('2026-12-31T09:00:00+09:00');
  const off = stateWith([site('a')], { enabled: false });
  assert.equal(applyGeofenceTrigger(off, 'a', 'enter', t0).reason, 'disabled');

  const siteOff = stateWith([site('a', { enabled: false })]);
  assert.equal(applyGeofenceTrigger(siteOff, 'a', 'enter', t0).reason, 'site_disabled');

  const missing = applyGeofenceTrigger(stateWith([site('a')]), 'zzz', 'enter', t0);
  assert.equal(missing.fired, false);
  assert.equal(missing.reason, 'unknown_site');

  const forced = applyGeofenceTrigger(off, 'a', 'enter', t0, { force: true });
  assert.equal(forced.fired, true);
  assert.equal(forced.state.records.length, 1);

  // force 로 도착을 두 번 연달아 눌러도 열린 줄은 하나만 남는다
  const forced2 = applyGeofenceTrigger(forced.state, 'a', 'enter', t0 + 2000, { force: true });
  assert.equal(forced2.fired, true);
  assert.equal(forced2.state.records.filter((r) => r.siteId === 'a' && r.exitAt === null).length, 1);
  assert.equal(forced2.state.records[0].enterAt, t0 + 2000);
  // force 로 알림이 울린 뒤 10분 안의 실제 이벤트는 쿨다운에 막힌다 (전체·현장이 켜져 있을 때)
  const on = applyGeofenceTrigger(stateWith([site('a')]), 'a', 'enter', t0, { force: true }).state;
  assert.equal(applyGeofenceTrigger(on, 'a', 'exit', t0 + 3000).reason, 'cooldown');
});

test('진입 기록 없이 이탈만 들어오면 이탈 시각만 있는 줄을 남긴다', () => {
  const t0 = AT('2026-12-31T18:00:00+09:00');
  const res = applyGeofenceTrigger(stateWith([site('a', { title: '송파 상가' })]), 'a', 'exit', t0);
  assert.equal(res.fired, true);
  assert.equal(res.state.records.length, 1);
  assert.equal(res.state.records[0].enterAt, null);
  assert.equal(res.state.records[0].exitAt, t0);
  assert.equal(stayDurationMs(res.state.records[0], t0), null);
});

test('오늘(KST) 출퇴근 기록 — 자정 경계는 KST 달력으로 가른다', () => {
  const lateNight = AT('2026-12-30T23:59:00+09:00');
  const justAfter = AT('2026-12-31T00:30:00+09:00');
  let st = stateWith([site('a'), site('b')]);
  st = applyGeofenceTrigger(st, 'a', 'enter', lateNight).state;
  st = applyGeofenceTrigger(st, 'b', 'enter', justAfter).state;

  assert.equal(kstDateKey(lateNight), '2026-12-30');
  assert.equal(kstDateKey(justAfter), '2026-12-31');

  const today = todayCheckinRecords(st, AT('2026-12-31T10:00:00+09:00'));
  assert.equal(today.length, 1);
  assert.equal(today[0].enterAt, justAfter);
  const yesterday = todayCheckinRecords(st, lateNight);
  assert.equal(yesterday.length, 1);
  assert.equal(yesterday[0].enterAt, lateNight);
});

test('체류 시간 문구 — 1분 미만 · 45분 · 1시간 25분 · 2시간 / 진행 중이면 지금까지', () => {
  assert.equal(formatStayDuration(0), '1분 미만');
  assert.equal(formatStayDuration(59 * 1000), '1분 미만');
  assert.equal(formatStayDuration(-5000), '1분 미만');
  assert.equal(formatStayDuration(45 * 60 * 1000), '45분');
  assert.equal(formatStayDuration(85 * 60 * 1000), '1시간 25분');
  assert.equal(formatStayDuration(120 * 60 * 1000), '2시간');

  const t0 = AT('2026-12-31T09:00:00+09:00');
  const open = { enterAt: t0, exitAt: null };
  assert.equal(stayDurationMs(open, t0 + 40 * 60 * 1000), 40 * 60 * 1000);
  assert.equal(stayDurationMs({ enterAt: null, exitAt: t0 }, t0), null);
  // 이탈이 진입보다 먼저여도 음수가 되지 않는다
  assert.equal(formatStayDuration(stayDurationMs({ enterAt: t0, exitAt: t0 - 1000 }, t0)), '1분 미만');
});

test('KST 시각 표기 — 24시간 HH:MM', () => {
  assert.equal(formatKstTime(AT('2026-12-31T09:05:00+09:00')), '09:05');
  assert.equal(formatKstTime(AT('2026-12-31T18:00:00+09:00')), '18:00');
  assert.equal(formatKstTime(AT('2026-12-31T00:00:00+09:00')), '00:00');
});

test('20개 한도 — 켜진 현장 중 최대 15곳, 가까운 순 / 최근 간 순으로 고르고 꺼진 현장·잘못된 좌표는 뺀다', () => {
  // 잠실 기준 북쪽으로 0m, 100m, 200m … 19곳 (총 20곳)
  const sites = [];
  for (let i = 0; i < 20; i++) {
    sites.push(site(`s${String(i).padStart(2, '0')}`, { latitude: JAMSIL.latitude + i * 0.001, longitude: JAMSIL.longitude, title: `현장 ${i}` }));
  }
  // 꺼진 현장 하나(가장 가까운 자리), 좌표 깨진 현장 하나
  sites.push(site('off', { enabled: false, latitude: JAMSIL.latitude, longitude: JAMSIL.longitude }));
  sites.push(site('bad', { latitude: 0, longitude: 0 }));

  const near = selectGeofencesToRegister(sites, { origin: JAMSIL });
  assert.equal(near.length, MAX_ACTIVE_GEOFENCES);
  assert.equal(near.length, 15);
  assert.deepEqual(near.map((s) => s.siteId).slice(0, 3), ['s00', 's01', 's02']);
  assert.equal(near.some((s) => s.siteId === 'off' || s.siteId === 'bad'), false);
  // 가까운 순 정렬 확인
  for (let i = 1; i < near.length; i++) {
    const dPrev = haversineMeters(JAMSIL, near[i - 1]);
    const dCur = haversineMeters(JAMSIL, near[i]);
    assert.ok(dPrev <= dCur, `${i}번째 거리 순서`);
  }

  // max 를 넘겨도 iOS 한도 20 을 넘지 않는다
  assert.equal(selectGeofencesToRegister(sites, { origin: JAMSIL, max: 999 }).length, IOS_GEOFENCE_LIMIT);
  assert.equal(selectGeofencesToRegister(sites, { origin: JAMSIL, max: 3 }).length, 3);
  assert.equal(selectGeofencesToRegister(sites, { origin: JAMSIL, max: 0 }).length, 0);
});

test('최근 활성순 정렬 — origin 이 없으면 최근 간 현장(lastActiveAt) 순, 그다음 최근 지정 순', () => {
  const t = (min) => AT('2026-12-30T09:00:00+09:00') + min * 60000;
  const sites = [
    site('old', { lastActiveAt: t(10), locatedAt: t(1) }),
    site('none', { lastActiveAt: null, locatedAt: t(99) }),
    site('new', { lastActiveAt: t(50), locatedAt: t(2) }),
    site('sameA', { lastActiveAt: t(30), locatedAt: t(5), title: '가' }),
    site('sameB', { lastActiveAt: t(30), locatedAt: t(7), title: '나' }),
  ];
  const recent = sortGeofenceSites(sites);
  assert.deepEqual(recent.map((s) => s.siteId), ['new', 'sameB', 'sameA', 'old', 'none']);

  // origin 이 있으면 거리순 (같은 자리면 최근 간 순)
  const near = sortGeofenceSites(sites, { origin: JAMSIL });
  assert.equal(near[0].siteId, 'new');
  // mode 를 직접 지정해도 된다
  assert.deepEqual(sortGeofenceSites(sites, { mode: 'recent' }).map((s) => s.siteId), ['new', 'sameB', 'sameA', 'old', 'none']);
  assert.equal(sortGeofenceSites(sites, { mode: 'distance' }).length, 5, 'origin 이 없으면 recent 로 떨어진다');
});

test('지오펜스 지역 변환 — 켜진 현장만 identifier·좌표·반경·진입/이탈 알림 true', () => {
  const regions = toGeofenceRegions([
    site('a', { radiusM: 999 }),
    site('b', { enabled: false }),
    site('c', { latitude: 0, longitude: 0 }),
    site('d', { title: '송파', latitude: 37.5, longitude: 127.1, radiusM: 50 }),
  ]);
  assert.equal(regions.length, 2);
  assert.deepEqual(regions[0], {
    identifier: 'a',
    latitude: JAMSIL.latitude,
    longitude: JAMSIL.longitude,
    radius: 500,
    notifyOnEnter: true,
    notifyOnExit: true,
  });
  assert.equal(regions[1].identifier, 'd');
  assert.equal(regions[1].radius, 50);
});

test('상태 편집 헬퍼 — 전체 토글 · 현장 upsert/부분 수정/삭제 · 활성 수', () => {
  let st = EMPTY_GEOFENCE_STATE;
  assert.equal(countActiveGeofenceSites(st), 0);
  st = setGeofenceEnabled(st, true);
  assert.equal(st.enabled, true);

  st = upsertGeofenceSite(st, site('a', { title: '  잠실 주택  ', radiusM: 10 }));
  assert.equal(st.sites.length, 1);
  assert.equal(st.sites[0].title, '잠실 주택');
  assert.equal(st.sites[0].radiusM, 50, '반경 보정');
  assert.equal(countActiveGeofenceSites(st), 1);

  st = updateGeofenceSite(st, 'a', { radiusM: 2000, enabled: false });
  assert.equal(st.sites[0].radiusM, 500);
  assert.equal(st.sites[0].enabled, false);
  st = updateGeofenceSite(st, 'a', { enabled: true, title: '잠실 17평' });
  assert.equal(st.sites[0].enabled, true);
  assert.equal(st.sites[0].title, '잠실 17평');

  // 위치가 잘못되면 켜짐은 자동으로 꺼진다
  st = updateGeofenceSite(st, 'a', { latitude: 0, longitude: 0 });
  assert.equal(st.sites[0].enabled, false);
  assert.equal(countActiveGeofenceSites(st), 0);
  assert.equal(updateGeofenceSite(st, 'nope', { radiusM: 50 }).sites.length, 1);

  // 같은 siteId 를 다시 upsert 하면 늘어나지 않는다
  st = upsertGeofenceSite(st, site('a', { title: '다시' }));
  assert.equal(st.sites.length, 1);
  assert.equal(st.sites[0].title, '다시');

  st = { ...st, lastTriggers: { a: { kind: 'enter', at: 123 } } };
  st = removeGeofenceSite(st, 'a');
  assert.equal(st.sites.length, 0);
  assert.deepEqual(st.lastTriggers, {});
});

test('저장 문자열 — 왕복, 깨진 값은 빈 상태, 잘못된 현장·기록·트리거는 버리고 반경 보정·80건 상한', () => {
  assert.equal(parseGeofenceState(null).enabled, false);
  assert.deepEqual(parseGeofenceState(null).sites, []);
  assert.deepEqual(parseGeofenceState('{').records, []);
  assert.deepEqual(parseGeofenceState('[]').sites, []);
  assert.deepEqual(parseGeofenceState('"x"').sites, []);

  const t0 = AT('2026-12-31T09:00:00+09:00');
  let st = stateWith([site('a', { title: '잠실 주택', radiusM: 200 })]);
  st = applyGeofenceTrigger(st, 'a', 'enter', t0).state;
  st = applyGeofenceTrigger(st, 'a', 'exit', t0 + 30 * 60 * 1000).state;
  const round = parseGeofenceState(serializeGeofenceState(st));
  assert.deepEqual(round, st);

  const dirty = JSON.stringify({
    enabled: 'yes',
    sites: [
      { siteId: 'a', title: ' 괜찮은 현장 ', latitude: 37.5, longitude: 127.1, radiusM: 9999, enabled: true, locatedAt: 100, lastActiveAt: 'x' },
      { siteId: 'a', title: '중복', latitude: 37.5, longitude: 127.1, radiusM: 100, enabled: true, locatedAt: 1 },
      { siteId: 'bad', title: '좌표 없음', latitude: 0, longitude: 0, radiusM: 100, enabled: true },
      'nonsense',
      null,
    ],
    lastTriggers: { a: { kind: 'enter', at: 100 }, b: { kind: 'jump', at: 5 }, c: { kind: 'exit', at: -1 } },
    records: [
      { id: 'r1', siteId: 'a', siteTitle: '잠실 주택', day: '2026-12-31', enterAt: 1000, exitAt: 500, extra: true },
      { id: 'r2', siteId: 'a', siteTitle: '잠실 주택', day: '2026-12-31', enterAt: null, exitAt: null },
      { id: 'r3', siteId: 'a', siteTitle: '', day: '어제', enterAt: 10, exitAt: null },
      { id: 'r4', siteId: 'a', siteTitle: '이탈만', day: '2026-12-30', enterAt: null, exitAt: 2000 },
    ],
  });
  const clean = parseGeofenceState(dirty);
  assert.equal(clean.enabled, false, 'enabled 는 boolean true 만 인정');
  assert.equal(clean.sites.length, 1);
  assert.equal(clean.sites[0].title, '괜찮은 현장');
  assert.equal(clean.sites[0].radiusM, 500);
  assert.equal(clean.sites[0].lastActiveAt, null);
  assert.deepEqual(clean.lastTriggers, { a: { kind: 'enter', at: 100 } });
  assert.equal(clean.records.length, 2);
  assert.equal(clean.records[0].id, 'r4', '최신 이벤트가 앞');
  assert.equal(clean.records[1].exitAt, 1000, '이탈이 진입보다 빠르면 진입 시각으로 맞춘다');
  assert.equal(clean.records[1].siteTitle, '잠실 주택');
  assert.equal(clean.records.every((r) => r.siteId === 'a' && typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day)), true);

  // 기록이 많으면 80건만 남긴다
  const many = [];
  for (let i = 0; i < 120; i++) {
    many.push({ id: `r${i}`, siteId: 'a', siteTitle: '현장', day: '2026-12-31', enterAt: 1000 + i * 1000, exitAt: 1500 + i * 1000 });
  }
  const capped = parseGeofenceState(JSON.stringify({ enabled: true, sites: [], lastTriggers: {}, records: many }));
  assert.equal(capped.records.length, MAX_STORED_RECORDS);
  assert.equal(capped.records[0].id, 'r119');
});
