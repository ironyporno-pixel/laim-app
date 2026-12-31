// 실행: node --experimental-strip-types --test tests/profileVariant.test.mjs
// 프로필 페이지 v2 — 포지션(레이아웃) 매핑 단일 모듈 · 카드 문구 도우미
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  ACCOUNT_TYPE_VARIANT,
  PROFILE_VARIANTS,
  defaultHeadline,
  hasSelfProject,
  heroChips,
  portfolioCaption,
  profileHeadline,
  profileVariantOf,
  ratingLabel,
  reactionChips,
  selfProjectTiles,
  shortDong,
  specialtyChips,
  variantSpec,
} from '../src/domain/profileVariant.ts';

test('회원 유형 → 레이아웃 3종 매핑', () => {
  assert.equal(profileVariantOf({ accountType: '작업자', role: '기공' }), 'worker');
  assert.equal(profileVariantOf({ accountType: '인테리어 업체', role: '인테리어 업체' }), 'company');
  assert.equal(profileVariantOf({ accountType: '건축업체', role: '건축업체' }), 'company');
  assert.equal(profileVariantOf({ accountType: '건축가·설계자', role: '건축가·설계자' }), 'company');
  assert.equal(profileVariantOf({ accountType: '디자이너', role: '디자이너' }), 'company');
  assert.equal(profileVariantOf({ accountType: '발주자', role: '발주자' }), 'self');
  // accountType 이 비면 role 로, 둘 다 모르면 worker
  assert.equal(profileVariantOf({ accountType: '', role: '발주자' }), 'self');
  assert.equal(profileVariantOf({ accountType: '기타', role: '기타' }), 'worker');
  assert.equal(profileVariantOf({}), 'worker');
  assert.equal(profileVariantOf(null), 'worker');
  // 매핑 표가 모든 회원 유형을 덮는다
  for (const type of ['작업자', '인테리어 업체', '건축업체', '건축가·설계자', '디자이너', '발주자', '기타']) {
    assert.ok(ACCOUNT_TYPE_VARIANT[type], type);
  }
});

test('레이아웃별 배지 · 아바타 모양 · 카드 순서 (시안 3종)', () => {
  assert.equal(PROFILE_VARIANTS.worker.badge, '작업자');
  assert.equal(PROFILE_VARIANTS.worker.avatarShape, 'circle');
  assert.deepEqual(PROFILE_VARIANTS.worker.sections, ['portfolio', 'reputation', 'about', 'history']);
  assert.equal(PROFILE_VARIANTS.worker.portfolioTitle, '포트폴리오');

  assert.equal(PROFILE_VARIANTS.company.badge, '업체');
  assert.equal(PROFILE_VARIANTS.company.avatarShape, 'rounded');
  assert.deepEqual(PROFILE_VARIANTS.company.sections, ['portfolio', 'specialties', 'reputation', 'about', 'bizInfo', 'history']);
  assert.equal(PROFILE_VARIANTS.company.portfolioTitle, '시공 사례');
  assert.equal(PROFILE_VARIANTS.company.portfolioUnit, '건');

  assert.equal(PROFILE_VARIANTS.self.badge, '셀프 소비자');
  assert.equal(PROFILE_VARIANTS.self.avatarShape, 'circle');
  assert.deepEqual(PROFILE_VARIANTS.self.sections, ['selfProject', 'results', 'reactions', 'about', 'history']);
  assert.equal(PROFILE_VARIANTS.self.portfolioTitle, '결과 사진');

  assert.equal(variantSpec('worker').key, 'worker');
  assert.equal(variantSpec('nope').key, 'worker');
});

test('shortDong — 동네 짧은 이름', () => {
  assert.equal(shortDong('잠실동'), '잠실');
  assert.equal(shortDong('대치동'), '대치');
  assert.equal(shortDong('성남시 분당구 정자동'), '정자');
  assert.equal(shortDong('중동'), '중동');
  assert.equal(shortDong(''), '');
  assert.equal(shortDong(null), '');
});

test('heroChips — 라임 배지 옆 작은 태그', () => {
  assert.deepEqual(heroChips({ processes: ['목공', '도배', '타일'], dong: '대치동', accountType: '작업자', role: '기공' }, 'worker'), ['목공', '도배']);
  assert.deepEqual(heroChips({ processes: ['철거'], dong: '', accountType: '작업자', role: '기공' }, 'worker'), ['철거']);
  assert.deepEqual(heroChips({ processes: [], dong: '대치동', accountType: '작업자', role: '기공' }, 'worker'), ['대치']);
  assert.deepEqual(heroChips({ processes: ['철거'], dong: '잠실동', accountType: '인테리어 업체', role: '인테리어 업체' }, 'company'), ['잠실', '시공사']);
  assert.deepEqual(heroChips({ processes: [], dong: '잠실동', accountType: '디자이너', role: '디자이너' }, 'company'), ['잠실', '디자인']);
  assert.deepEqual(heroChips({ processes: ['도배'], dong: '잠실동', accountType: '발주자', role: '발주자' }, 'self'), ['잠실', '집주인']);
});

test('defaultHeadline · profileHeadline — 직접 쓴 소개가 있으면 그것', () => {
  const worker = { processes: ['목공'], careerYears: 16, completedJobs: 132, dong: '대치동', accountType: '작업자', role: '기공' };
  assert.equal(defaultHeadline(worker, 'worker'), '목공 16년 · 대치 · 현장 132건');
  assert.equal(defaultHeadline({ ...worker, careerYears: 0 }, 'worker'), '목공 신규 · 대치 · 현장 132건');
  assert.equal(
    defaultHeadline({ processes: [], careerYears: 10, completedJobs: 286, dong: '잠실동', accountType: '인테리어 업체', role: '인테리어 업체' }, 'company'),
    '인테리어 업체 · 시공 286건 · 잠실',
  );
  assert.equal(
    defaultHeadline({ processes: ['도배'], careerYears: 0, completedJobs: 0, dong: '잠실동', accountType: '발주자', role: '발주자' }, 'self'),
    '혼자 꾸민 우리 집 · 잠실',
  );
  assert.equal(profileHeadline({ headline: '목공 16년 · 대치동 · 현장 132건', profile: worker }), '목공 16년 · 대치동 · 현장 132건');
  assert.equal(profileHeadline({ headline: '   ', profile: worker }), '목공 16년 · 대치 · 현장 132건');
  assert.equal(profileHeadline({ headline: null, profile: worker }), '목공 16년 · 대치 · 현장 132건');
});

test('공사 기록 2×2 타일 · 비어 있으면 —', () => {
  const tiles = selfProjectTiles({ plan: '2026.04 시작', period: '6주', budget: '1,850만원', workers: '4명' });
  assert.deepEqual(tiles.map((t) => t.label), ['계획', '기간', '예산', '참여 작업자']);
  assert.deepEqual(tiles.map((t) => t.value), ['2026.04 시작', '6주', '1,850만원', '4명']);
  assert.ok(tiles.every((t) => !t.empty));
  const empty = selfProjectTiles({ plan: ' ', period: '', budget: undefined, workers: null });
  assert.deepEqual(empty.map((t) => t.value), ['—', '—', '—', '—']);
  assert.ok(empty.every((t) => t.empty));
  assert.equal(hasSelfProject({ plan: '2026.04' }), true);
  assert.equal(hasSelfProject({ plan: '', workers: '  ' }), false);
  assert.equal(hasSelfProject(null), false);
});

test('별점 · 반응 칩 · 캡션 · 시공 분야 칩', () => {
  assert.equal(ratingLabel(4.9), '4.9');
  assert.equal(ratingLabel(null), null);
  assert.equal(ratingLabel(undefined), null);
  assert.equal(ratingLabel(NaN), null);
  assert.deepEqual(reactionChips({ helpful: 128, scrap: 42 }), [
    { icon: 'thumbs-up-outline', label: '도움돼요', count: 128 },
    { icon: 'bookmark-outline', label: '스크랩', count: 42 },
  ]);
  assert.deepEqual(reactionChips(null).map((c) => c.count), [0, 0]);
  assert.equal(portfolioCaption({ caption: '욕실 시공', title: 't' }), '욕실 시공');
  assert.equal(portfolioCaption({ caption: '', title: '제목' }), '제목');
  assert.equal(portfolioCaption({ caption: '  ', title: '' }), '');
  assert.deepEqual(specialtyChips(['철거', '목공'], ['도배']), ['철거', '목공']);
  assert.deepEqual(specialtyChips([], ['도배']), ['도배']);
  assert.deepEqual(specialtyChips(null, null), []);
});

test('화면 연결 확인 — 프로필 화면이 단일 매핑 모듈과 v2 컴포넌트를 쓴다', () => {
  const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const screen = read('src/components/PublicProfileScreen.tsx');
  assert.ok(screen.includes("from '@/domain/profileVariant'"));
  assert.ok(screen.includes('profileVariantOf(profile)'));
  assert.ok(screen.includes('variantSpec(variant)'));
  assert.ok(screen.includes('Animated.ScrollView'));
  assert.ok(screen.includes('chatPlanForProfile'));
  assert.ok(screen.includes('ProfileEditSheet'));
  assert.ok(screen.includes('PortfolioViewer'));
  // 프로필 화면 안에 회원 유형을 직접 비교하는 분기(하드코딩)가 없어야 나중에 매핑만 바꾸면 된다
  assert.equal(/accountType\s*===|accountType\s*!==/.test(screen), false);
  const sheet = read('src/components/profile/ProfileEditSheet.tsx');
  assert.ok(sheet.includes('apiUpdateProfilePage'));
  assert.ok(sheet.includes('apiAddPortfolioItem'));
  assert.ok(sheet.includes('apiDeletePortfolioItem'));
  // 익명 글 차단은 domain/publicProfile 의 규칙을 그대로 쓴다
  assert.ok(screen.includes('chatPlanForProfile'));
});
