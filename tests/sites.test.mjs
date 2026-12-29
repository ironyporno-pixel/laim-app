// 실행: node --experimental-strip-types --test tests/sites.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY_SITE_FORM,
  SITE_FILTERS,
  SITE_ROLES,
  canAttachSiteSplat,
  canEditSite,
  canSeeMoneyTab,
  countSitesByStatus,
  filterSites,
  formatSiteDateTime,
  formatSitePeriod,
  formatSiteWhere,
  kstTodayYmd,
  normalizeSiteDateInput,
  normalizeSiteRole,
  normalizeSiteStatus,
  parsePendingScanSite,
  parseYmdDay,
  serializePendingScanSite,
  siteCountBadges,
  siteDday,
  siteFormFromSite,
  siteOverviewTiles,
  siteRoleLabel,
  siteSplatSubtitle,
  siteSplatTitle,
  siteStatusLabel,
  validateSiteForm,
} from '../src/domain/sites.ts';

// 2026-12-29 12:00 KST = 2026-12-29 03:00 UTC
const NOW = Date.UTC(2026, 11, 29, 3, 0, 0);

test('현장 상태 · 역할 이름', () => {
  assert.equal(siteStatusLabel('active'), '진행 중');
  assert.equal(siteStatusLabel('quote'), '견적');
  assert.equal(siteStatusLabel('closed'), '마감');
  assert.equal(siteStatusLabel('???'), '진행 중');
  assert.equal(normalizeSiteStatus('closed'), 'closed');
  assert.deepEqual(SITE_ROLES, ['owner', 'worker', 'client']);
  assert.equal(siteRoleLabel('owner'), '관리자');
  assert.equal(siteRoleLabel('worker'), '작업자');
  assert.equal(siteRoleLabel('client'), '발주자');
  assert.equal(normalizeSiteRole('nope'), 'worker');
});

test('역할 권한 — 편집·붙이기·돈 탭', () => {
  assert.equal(canEditSite('owner'), true);
  assert.equal(canEditSite('worker'), false);
  assert.equal(canEditSite('client'), false);
  assert.equal(canAttachSiteSplat('owner'), true);
  assert.equal(canAttachSiteSplat('worker'), true);
  assert.equal(canAttachSiteSplat('client'), false);
  // 돈 탭은 관리자만 — API can_see_money 와 role 둘 다 확인한다
  assert.equal(canSeeMoneyTab({ role: 'owner', can_see_money: true }), true);
  assert.equal(canSeeMoneyTab({ role: 'worker', can_see_money: true }), false);
  assert.equal(canSeeMoneyTab({ role: 'owner', can_see_money: false }), false);
  assert.equal(canSeeMoneyTab({ role: 'client' }), false);
});

test('목록 필터 · 상태별 개수', () => {
  const sites = [
    { id: 'a', status: 'active' },
    { id: 'b', status: 'quote' },
    { id: 'c', status: 'active' },
    { id: 'd', status: 'closed' },
  ];
  assert.equal(filterSites(sites, 'all').length, 4);
  assert.deepEqual(filterSites(sites, 'active').map((s) => s.id), ['a', 'c']);
  assert.deepEqual(filterSites(sites, 'quote').map((s) => s.id), ['b']);
  assert.deepEqual(filterSites(sites, 'closed').map((s) => s.id), ['d']);
  assert.deepEqual(countSitesByStatus(sites), { active: 2, quote: 1, closed: 1 });
  assert.deepEqual(SITE_FILTERS.map((f) => f.label), ['전체', '진행 중', '견적', '마감']);
});

test('D-day — KST 달력 기준 (D-2 · D-day · 완료 · 진행 중 · 없음)', () => {
  assert.equal(kstTodayYmd(NOW), '2026-12-29');
  // 오늘(12.29) ~ 종료 12.31 → D-2
  let d = siteDday('2026-12-22', '2026-12-31', NOW);
  assert.equal(d.label, 'D-2');
  assert.equal(d.tone, 'soon');
  assert.equal(d.days, 2);
  // 먼 날 → active 톤
  d = siteDday('2026-12-29', '2027-01-15', NOW);
  assert.equal(d.label, 'D-17');
  assert.equal(d.tone, 'active');
  // 종료일이 오늘 → D-day
  d = siteDday('2026-12-22', '2026-12-29', NOW);
  assert.equal(d.label, 'D-day');
  assert.equal(d.days, 0);
  // 종료일이 지났다 → 완료
  d = siteDday('2026-11-03', '2026-11-28', NOW);
  assert.equal(d.label, '완료');
  assert.equal(d.tone, 'done');
  assert.equal(d.days, 31);
  // 종료일 없이 시작일만 — 아직 전이면 D-n, 지났으면 진행 중
  assert.equal(siteDday('2027-01-02', '', NOW).label, 'D-4');
  assert.equal(siteDday('2026-12-01', '', NOW).label, '진행 중');
  // 날짜 없음
  d = siteDday('', '', NOW);
  assert.equal(d.label, '');
  assert.equal(d.tone, 'none');
  assert.equal(d.days, null);
  // 잘못된 날짜는 없는 것으로 친다
  assert.equal(siteDday('2026-02-30', '', NOW).label, '');
  // KST 자정 경계 — 2026-12-29 00:10 KST (= 12-28 15:10 UTC) 은 12.29 다
  const justAfterMidnightKst = Date.UTC(2026, 11, 28, 15, 10, 0);
  assert.equal(kstTodayYmd(justAfterMidnightKst), '2026-12-29');
  assert.equal(siteDday('', '2026-12-30', justAfterMidnightKst).label, 'D-1');
});

test('parseYmdDay', () => {
  assert.equal(parseYmdDay('2026-12-29') !== null, true);
  assert.equal(parseYmdDay('2026-12-30') - parseYmdDay('2026-12-29'), 1);
  assert.equal(parseYmdDay('2026-2-3'), null);
  assert.equal(parseYmdDay('2026-13-01'), null);
  assert.equal(parseYmdDay(''), null);
});

test('기간 · 주소·평수 문구', () => {
  assert.equal(formatSitePeriod('2026-12-22', '2026-12-30'), '12.22 ~ 12.30');
  assert.equal(formatSitePeriod('2026-12-29', '2027-01-15'), '12.29 ~ 01.15');
  assert.equal(formatSitePeriod('2026-12-29', '2026-12-29'), '12.29');
  assert.equal(formatSitePeriod('2026-12-22', ''), '12.22 ~');
  assert.equal(formatSitePeriod('', '2026-12-30'), '~ 12.30');
  assert.equal(formatSitePeriod('', ''), '기간 미정');
  assert.equal(formatSiteWhere({ address: '경기 수원시 팔달구 충인동', area_pyeong: 17 }), '경기 수원시 팔달구 충인동 · 17평');
  assert.equal(formatSiteWhere({ address: '', area_pyeong: 17.5 }), '17.5평');
  assert.equal(formatSiteWhere({ address: '서울 송파구', area_pyeong: null }), '서울 송파구');
  assert.equal(formatSiteWhere({}), '');
});

test('붙은 것 개수 뱃지 — 0 인 종류는 숨긴다', () => {
  assert.deepEqual(
    siteCountBadges({ splats: 2, drawings: 0, quotes: 0, orders: 0 }).map((b) => `${b.label} ${b.count}`),
    ['3D 2'],
  );
  assert.deepEqual(
    siteCountBadges({ splats: 3, drawings: 2, quotes: 1, orders: 6 }).map((b) => `${b.label} ${b.count}`),
    ['3D 3', '도면 2', '견적 1', '발주 6'],
  );
  assert.deepEqual(siteCountBadges(null), []);
  assert.deepEqual(
    siteOverviewTiles({ splats: 1, drawings: 0, quotes: 0, orders: 0 }).map((t) => `${t.label}:${t.count}:${t.unit}`),
    ['3D 스캔:1:개', '도면:0:장', '견적서:0:건', '자재:0:건'],
  );
});

test('3D 스캔 카드 문구 · 시각', () => {
  assert.equal(siteSplatTitle({ room_label: '거실', title: '3D 스캔' }), '거실');
  assert.equal(siteSplatTitle({ room_label: '', title: '' }), '3D 스캔');
  assert.equal(siteSplatSubtitle({ frames: 62, status: 'done' }), '걷기 스캔 62장 · 완료');
  assert.equal(siteSplatSubtitle({ frames: 0, status: 'running' }), '걷기 스캔 · 3D 만드는 중');
  assert.equal(siteSplatSubtitle({ frames: 40, status: 'queued' }), '걷기 스캔 40장 · 3D 대기 중');
  assert.equal(siteSplatSubtitle({ frames: 10, status: 'failed' }), '걷기 스캔 10장 · 실패');
  // 2026-12-28 12:10 UTC = 21:10 KST
  assert.equal(formatSiteDateTime(Date.UTC(2026, 11, 28, 12, 10, 0)), '12.28 21:10');
  assert.equal(formatSiteDateTime(null), '');
  assert.equal(formatSiteDateTime(0), '');
});

test('날짜 입력 정리 — 여러 형식', () => {
  const today = '2026-12-29';
  assert.deepEqual(normalizeSiteDateInput('', today), { ok: true, value: '', error: null });
  assert.equal(normalizeSiteDateInput('2026-12-30', today).value, '2026-12-30');
  assert.equal(normalizeSiteDateInput('2026.12.30', today).value, '2026-12-30');
  assert.equal(normalizeSiteDateInput('2026/1/5', today).value, '2026-01-05');
  assert.equal(normalizeSiteDateInput('20261230', today).value, '2026-12-30');
  assert.equal(normalizeSiteDateInput('12.30', today).value, '2026-12-30');
  assert.equal(normalizeSiteDateInput('12-30', today).value, '2026-12-30');
  assert.equal(normalizeSiteDateInput('1230', today).value, '2026-12-30');
  assert.equal(normalizeSiteDateInput('2026-02-30', today).ok, false);
  assert.equal(normalizeSiteDateInput('언제', today).ok, false);
});

test('현장 폼 검증 — 만들기 · 수정 공용', () => {
  const today = '2026-12-29';
  // 빈 폼 → 이름 필수
  let r = validateSiteForm(EMPTY_SITE_FORM, today);
  assert.equal(r.ok, false);
  assert.equal(r.field, 'title');
  // 정상
  r = validateSiteForm(
    { title: ' 충인동 주택 ', address: '경기 수원시 팔달구', areaPyeong: '17', status: 'active', startDate: '12.22', endDate: '2026-12-30' },
    today,
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.payload, {
    title: '충인동 주택',
    address: '경기 수원시 팔달구',
    area_pyeong: 17,
    status: 'active',
    start_date: '2026-12-22',
    end_date: '2026-12-30',
  });
  // 시작일 > 종료일
  r = validateSiteForm({ ...EMPTY_SITE_FORM, title: '역전', startDate: '2026-12-30', endDate: '2026-12-01' }, today);
  assert.equal(r.ok, false);
  assert.equal(r.field, 'end');
  // 평수 0 · 이상한 값
  r = validateSiteForm({ ...EMPTY_SITE_FORM, title: '평수', areaPyeong: '0' }, today);
  assert.equal(r.ok, false);
  assert.equal(r.field, 'area');
  // 평수 소수 한 자리 반올림
  r = validateSiteForm({ ...EMPTY_SITE_FORM, title: '평수', areaPyeong: '17.46' }, today);
  assert.equal(r.payload.area_pyeong, 17.5);
  // 날짜 형식 오류
  r = validateSiteForm({ ...EMPTY_SITE_FORM, title: '날짜', startDate: '언제' }, today);
  assert.equal(r.ok, false);
  assert.equal(r.field, 'start');
  // 이름 60자 초과
  r = validateSiteForm({ ...EMPTY_SITE_FORM, title: 'x'.repeat(61) }, today);
  assert.equal(r.ok, false);
  assert.equal(r.field, 'title');
});

test('siteFormFromSite — 상세 값 → 폼', () => {
  const f = siteFormFromSite({
    title: '충인동 주택',
    address: '수원',
    area_pyeong: 17.5,
    status: 'quote',
    start_date: '2026-12-22',
    end_date: '2026-12-30',
  });
  assert.deepEqual(f, {
    title: '충인동 주택',
    address: '수원',
    areaPyeong: '17.5',
    status: 'quote',
    startDate: '2026-12-22',
    endDate: '2026-12-30',
  });
  assert.equal(siteFormFromSite({ area_pyeong: null }).areaPyeong, '');
});

test('현장에 붙일 3D 스캔 기억 — 직렬화 · 이상한 값 무시', () => {
  const siteId = 'a'.repeat(24);
  const raw = serializePendingScanSite({ siteId, siteTitle: '충인동 주택', setAt: 123 });
  assert.deepEqual(parsePendingScanSite(raw), { siteId, siteTitle: '충인동 주택', setAt: 123 });
  assert.equal(parsePendingScanSite(null), null);
  assert.equal(parsePendingScanSite('{broken'), null);
  assert.equal(parsePendingScanSite(JSON.stringify({ siteId: 'nope' })), null);
  assert.equal(parsePendingScanSite(JSON.stringify({ siteId })).siteTitle, '');
  assert.equal(parsePendingScanSite(JSON.stringify({ siteId })).setAt, 0);
});
