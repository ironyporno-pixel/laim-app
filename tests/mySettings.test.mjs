// 실행: node --experimental-strip-types --test tests/mySettings.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MY_ACTIVITY_TILES,
  MY_SETTINGS_SECTIONS,
  myActivityTileSub,
  settingsRowSub,
  settingsSectionsForMode,
} from '../src/domain/mySettings.ts';

test('마이 탭 카드 타일 5칸은 그대로 두는 자주 쓰는 줄이다 (프로필 편집 · 약관 · 로그아웃 · 탈퇴 없음)', () => {
  assert.deepEqual(
    MY_ACTIVITY_TILES.map((t) => t.label),
    ['받은 후기', '내 활동', '단골 작업자 · 팀', '수입 · 미수금', '안전 · 신고 센터'],
  );
  assert.deepEqual(
    MY_ACTIVITY_TILES.map((t) => t.route),
    ['/reviews', '/work', '/regulars', '/ledger', '/safety'],
  );
  const keys = new Set(MY_ACTIVITY_TILES.map((t) => t.key));
  for (const moved of ['profile', 'withdraw', 'logout', 'terms', 'privacy', 'inquiry']) {
    assert.equal(keys.has(moved), false, `${moved} must not stay in the My tab tiles`);
  }
});

test('타일 부제 — 숫자 줄은 지금 값으로 만든다', () => {
  const ctx = { reviewsCount: 3, tagsCount: 7, regularsCount: 2 };
  assert.equal(myActivityTileSub('reviews', ctx), '받은 후기 3건 · 평판 7개');
  assert.equal(myActivityTileSub('regulars', ctx), '저장한 단골 2명 · 채팅으로 다시 부르기');
  assert.match(myActivityTileSub('activity', ctx), /찜/);
});

test('설정 카드 첫 줄은 「프로필 편집」 → /profile (마이 탭 프로필 카드를 누르면 한 번에 닿는다)', () => {
  const first = MY_SETTINGS_SECTIONS[0];
  assert.equal(first.id, 'profile');
  assert.equal(first.rows[0].key, 'profile');
  assert.equal(first.rows[0].label, '프로필 편집');
  assert.equal(first.rows[0].route, '/profile');
});

test('마이 탭에서 옮긴 줄이 설정 카드에 모두 있다 (약관 · 문의 · 초기화 · 탈퇴 · 로그아웃 · 인증 센터)', () => {
  const keys = MY_SETTINGS_SECTIONS.flatMap((s) => s.rows.map((r) => r.key));
  for (const moved of [
    'profile',
    'inquiry',
    'terms',
    'location-terms',
    'privacy',
    'verify',
    'reset-demo',
    'withdraw',
    'logout',
  ]) {
    assert.equal(keys.includes(moved), true, `${moved} must be in the settings card`);
  }
  const routes = Object.fromEntries(
    MY_SETTINGS_SECTIONS.flatMap((s) => s.rows).filter((r) => r.route).map((r) => [r.key, r.route]),
  );
  assert.equal(routes.inquiry, '/inquiry');
  assert.equal(routes.terms, '/terms/terms');
  assert.equal(routes['location-terms'], '/terms/location');
  assert.equal(routes.privacy, '/terms/privacy');
  assert.equal(routes.verify, '/verify');
});

test('모드별로 보이는 줄 — 인증 센터는 live·demo 모두 보이고, 체험 데이터 초기화만 live 에서 숨는다', () => {
  const live = settingsSectionsForMode('live').flatMap((s) => s.rows.map((r) => r.key));
  const demo = settingsSectionsForMode('demo').flatMap((s) => s.rows.map((r) => r.key));
  // 실서버(live) 계정도 사업자·자격 인증을 신청할 수 있게 인증 센터 입구를 연다 (F-01)
  assert.equal(live.includes('verify'), true);
  assert.equal(live.includes('reset-demo'), false);
  assert.equal(live.includes('withdraw'), true);
  assert.equal(live.includes('logout'), true);
  assert.equal(demo.includes('verify'), true);
  assert.equal(demo.includes('reset-demo'), true);
  assert.equal(demo.includes('withdraw'), true);
  assert.equal(demo.includes('logout'), true);
  // 섹션마다 최소 한 줄은 남는다
  for (const s of settingsSectionsForMode('live')) assert.ok(s.rows.length > 0);
});

test('설정 줄 부제 — 탈퇴 · 인증 센터 문구가 상태에 맞게 바뀐다', () => {
  assert.equal(settingsRowSub('profile', { mode: 'live', verifiedPhone: true, verifiedBiz: true }), '사진 · 주력 공정 · 역할 · 경력 · 자기소개');
  assert.equal(settingsRowSub('withdraw', { mode: 'live', verifiedPhone: true, verifiedBiz: true }), '30일 안에 같은 번호로 다시 로그인하면 복구할 수 있어요');
  assert.equal(settingsRowSub('withdraw', { mode: 'demo', verifiedPhone: false, verifiedBiz: false }), '체험 데이터를 처음 상태로');
  assert.equal(settingsRowSub('verify', { mode: 'demo', verifiedPhone: true, verifiedBiz: true }), '휴대폰 · 사업자 인증 완료');
  assert.equal(settingsRowSub('verify', { mode: 'demo', verifiedPhone: false, verifiedBiz: false }), '휴대폰 · 사업자 인증하고 배지 받기');
  assert.equal(settingsRowSub('logout', { mode: 'live', verifiedPhone: true, verifiedBiz: true }), undefined);
});
