// 실행: node --experimental-strip-types --test tests/profileVariant.test.mjs
// 프로필 페이지 v2 — 역할 배지 · 공통 레이아웃 단일 모듈 · 카드 문구 도우미 (2026-12-31 통일)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  ACCOUNT_TYPE_ROLE,
  PROFILE_COVER_GRADIENT,
  PROFILE_PORTFOLIO_TITLE,
  PROFILE_PORTFOLIO_UNIT,
  PROFILE_SECTION_ORDER,
  ROLE_BADGES,
  defaultHeadline,
  hasSelfProject,
  heroChips,
  portfolioCaption,
  profileHeadline,
  profileRoleOf,
  profileSections,
  ratingLabel,
  reactionChips,
  roleBadge,
  selfProjectTiles,
  shortDong,
} from '../src/domain/profileVariant.ts';

test('회원 유형 → 역할 배지 (라벨은 ROLE_BADGES 한 곳)', () => {
  assert.equal(profileRoleOf({ accountType: '작업자', role: '기공' }), 'worker');
  assert.equal(profileRoleOf({ accountType: '인테리어 업체', role: '인테리어 업체' }), 'company');
  assert.equal(profileRoleOf({ accountType: '건축업체', role: '건축업체' }), 'company');
  assert.equal(profileRoleOf({ accountType: '건축가·설계자', role: '건축가·설계자' }), 'company');
  assert.equal(profileRoleOf({ accountType: '디자이너', role: '디자이너' }), 'company');
  assert.equal(profileRoleOf({ accountType: '발주자', role: '발주자' }), 'self');
  // accountType 이 비면 role 로, 둘 다 모르면 worker
  assert.equal(profileRoleOf({ accountType: '', role: '발주자' }), 'self');
  assert.equal(profileRoleOf({ accountType: '기타', role: '기타' }), 'worker');
  assert.equal(profileRoleOf({}), 'worker');
  assert.equal(profileRoleOf(null), 'worker');
  // 매핑 표가 모든 회원 유형을 덮는다
  for (const type of ['작업자', '인테리어 업체', '건축업체', '건축가·설계자', '디자이너', '발주자', '기타']) {
    assert.ok(ACCOUNT_TYPE_ROLE[type], type);
  }
  // 배지 라벨 — 역할 구분은 이 배지 1개뿐
  assert.equal(roleBadge({ accountType: '작업자' }), '작업자');
  assert.equal(roleBadge({ accountType: '인테리어 업체' }), '업체');
  assert.equal(roleBadge({ accountType: '발주자' }), '셀프 소비자');
  assert.equal(roleBadge(null), ROLE_BADGES.worker);
  // 포지션 명칭 확정 전 — 라벨은 세 개의 키로만 모여 있다
  assert.deepEqual(Object.keys(ROLE_BADGES).sort(), ['company', 'self', 'worker']);
});

test('한 가지 공통 레이아웃 — 카드 순서 · 제목 · 기본 배경 · 아바타가 모두 한 벌', () => {
  assert.deepEqual(PROFILE_SECTION_ORDER, ['about', 'portfolio', 'reputation', 'specialties', 'selfProject', 'history', 'bizInfo']);
  assert.equal(PROFILE_PORTFOLIO_TITLE, '포트폴리오');
  assert.equal(PROFILE_PORTFOLIO_UNIT, '장');
  assert.equal(PROFILE_COVER_GRADIENT.length, 3);
  // 모듈에 유형별 레이아웃 표(PROFILE_VARIANTS · variantSpec · 아바타 모양 · 카드 제목/순서 3종)가 남아 있지 않다
  const src = fs.readFileSync(new URL('../src/domain/profileVariant.ts', import.meta.url), 'utf8');
  for (const banned of ['PROFILE_VARIANTS', 'variantSpec', 'avatarShape', 'coverGradient', 'coverGlow', 'portfolioTitle', 'portfolioUnit', 'ProfileVariant']) {
    assert.equal(src.includes(banned), false, banned);
  }
});

test('profileSections — 누구나 같은 순서, 데이터가 있는 선택 섹션만 같은 자리에', () => {
  const order = (list) => list.map((k) => PROFILE_SECTION_ORDER.indexOf(k));
  // 작업자 강지후 — 소개 · 포트폴리오 · 받은 평판 · 시공 분야 · 작업 이력
  const worker = profileSections({
    bio: '목공 16년차입니다.',
    equipment: '테이블쏘',
    specialties: ['목공', '도배'],
    selfProject: { plan: '', period: '', budget: '', workers: '' },
    verifiedBiz: false,
    counts: { jobs: 2, seekerPosts: 1, posts: 3 },
  });
  assert.deepEqual(worker, ['about', 'portfolio', 'reputation', 'specialties', 'history']);
  // 업체 이음건축 — 같은 순서 + 사업자 정보가 마지막에 붙는다
  const company = profileSections({
    bio: '잠실·송파 중심으로 12년간 시공해 왔습니다.',
    specialties: ['철거', '목공', '도배', '타일', '전기', '도장', '수도'],
    selfProject: { plan: '   ', period: '', budget: '', workers: '' },
    verifiedBiz: true,
    counts: { jobs: 1, seekerPosts: 0, posts: 2 },
  });
  assert.deepEqual(company, ['about', 'portfolio', 'reputation', 'specialties', 'history', 'bizInfo']);
  // 셀프 소비자 박서연 — 같은 순서 안에서 공사 기록이 시공 분야 자리에
  const self = profileSections({
    bio: '퇴근 후 주말마다 직접 고치고 있어요.',
    specialties: [],
    selfProject: { plan: '2026.04 시작', period: '6주', budget: '1,850만원', workers: '4명' },
    verifiedBiz: false,
    counts: { jobs: 0, seekerPosts: 0, posts: 4 },
  });
  assert.deepEqual(self, ['about', 'portfolio', 'reputation', 'selfProject', 'history']);
  // 데이터가 없으면 선택 섹션은 빠지고, 포트폴리오·받은 평판은 빈 안내로 남는다
  const empty = profileSections({
    bio: ' ',
    equipment: '',
    specialties: [],
    selfProject: { plan: '', period: '', budget: '', workers: '' },
    verifiedBiz: false,
    counts: { jobs: 0, seekerPosts: 0, posts: 0 },
  });
  assert.deepEqual(empty, ['portfolio', 'reputation']);
  assert.deepEqual(profileSections({ counts: null }), ['portfolio', 'reputation']);
  // 세 사람 모두 공통 순서의 부분 수열이다
  for (const list of [worker, company, self, empty]) {
    const idx = order(list);
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
  }
});

test('shortDong — 동네 짧은 이름', () => {
  assert.equal(shortDong('잠실동'), '잠실');
  assert.equal(shortDong('대치동'), '대치');
  assert.equal(shortDong('성남시 분당구 정자동'), '정자');
  assert.equal(shortDong('중동'), '중동');
  assert.equal(shortDong(''), '');
  assert.equal(shortDong(null), '');
});

test('heroChips — 동네 · 주력 공정 (모든 회원이 같은 규칙)', () => {
  assert.deepEqual(heroChips({ processes: ['목공', '도배', '타일'], dong: '대치동' }), ['대치', '목공', '도배']);
  assert.deepEqual(heroChips({ processes: ['철거', '목공'], dong: '잠실동' }), ['잠실', '철거', '목공']);
  assert.deepEqual(heroChips({ processes: ['도배'], dong: '잠실동' }), ['잠실', '도배']);
  assert.deepEqual(heroChips({ processes: [], dong: '대치동' }), ['대치']);
  assert.deepEqual(heroChips({ processes: [''], dong: '' }), []);
  assert.deepEqual(heroChips({ processes: null, dong: null }), []);
});

test('defaultHeadline · profileHeadline — 직접 쓴 소개가 있으면 그것, 없으면 같은 규칙', () => {
  const worker = { processes: ['목공'], careerYears: 16, completedJobs: 132, dong: '대치동', role: '기공' };
  assert.equal(defaultHeadline(worker), '목공 16년 · 대치 · 현장 132건');
  assert.equal(defaultHeadline({ ...worker, careerYears: 0 }), '목공 신규 · 대치 · 현장 132건');
  assert.equal(
    defaultHeadline({ processes: ['철거', '목공'], careerYears: 12, completedJobs: 286, dong: '잠실동', role: '인테리어 업체' }),
    '철거 12년 · 잠실 · 현장 286건',
  );
  assert.equal(
    defaultHeadline({ processes: ['도배'], careerYears: 0, completedJobs: 3, dong: '잠실동', role: '발주자' }),
    '도배 신규 · 잠실 · 현장 3건',
  );
  assert.equal(
    defaultHeadline({ processes: [], careerYears: 0, completedJobs: 0, dong: '잠실동', role: '디자이너' }),
    '디자이너 · 잠실 · 현장 0건',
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

test('별점 · 반응 칩 · 캡션', () => {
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
});

test('화면 연결 확인 — 한 가지 레이아웃, 회원 유형 분기 없음', () => {
  const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const screen = read('src/components/PublicProfileScreen.tsx');
  assert.ok(screen.includes("from '@/domain/profileVariant'"));
  assert.ok(screen.includes('roleBadge(profile)'));
  assert.ok(screen.includes('profileSections({'));
  assert.ok(screen.includes('heroChips(profile)'));
  assert.ok(screen.includes('profileHeadline('));
  assert.ok(screen.includes('Animated.ScrollView'));
  assert.ok(screen.includes('chatPlanForProfile'));
  assert.ok(screen.includes('ProfileEditSheet'));
  assert.ok(screen.includes('PortfolioViewer'));
  // 회원 유형·역할로 화면을 나누는 분기(하드코딩)가 없다
  assert.equal(/accountType\s*===|accountType\s*!==/.test(screen), false);
  assert.equal(/variant|PROFILE_VARIANTS|'company'|'self'|'worker'/.test(screen), false);
  // 카드·꾸미기 시트·전체 보기도 유형 분기 없이 한 벌
  for (const p of ['src/components/profile/ProfileCards.tsx', 'src/components/profile/ProfileEditSheet.tsx', 'src/components/profile/ProfilePortfolioViewer.tsx']) {
    const src = read(p);
    assert.equal(/variant|captionMode|accountType\s*===/.test(src), false, p);
  }
  const cards = read('src/components/profile/ProfileCards.tsx');
  assert.equal(cards.includes('ReactionsCard'), false);
  assert.equal(cards.includes('ResultsCard'), false);
  const sheet = read('src/components/profile/ProfileEditSheet.tsx');
  assert.ok(sheet.includes('apiUpdateProfilePage'));
  assert.ok(sheet.includes('apiAddPortfolioItem'));
  assert.ok(sheet.includes('apiDeletePortfolioItem'));
  // 익명 글 차단은 domain/publicProfile 의 규칙을 그대로 쓴다
  assert.ok(screen.includes('chatPlanForProfile'));
});
