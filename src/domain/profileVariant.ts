/**
 * 프로필 페이지 v2 — 역할 배지 · 공통 레이아웃 단일 모듈 (2026-12-31)
 *
 * 대표님 지시: 프로필은 누구나 **같은 한 가지 레이아웃**(고정 커버 배경 위로
 * 반투명 유리 카드가 스크롤에 따라 올라오는 흐름)으로 통일하고, 역할 구분은
 * 히어로의 **역할 배지 1개**로만 한다. 아바타 모양·기본 배경·카드 제목·카드 순서도 전부 공통.
 *
 *  · ACCOUNT_TYPE_ROLE     : 회원 유형 → 역할 키 (배지 라벨을 고르는 데만 쓴다)
 *  · ROLE_BADGES           : 역할 배지 라벨 — 포지션 명칭이 확정되면 이 표만 바꾼다
 *  · PROFILE_SECTION_ORDER : 모든 회원이 같은 카드 순서
 *  · profileSections       : 그 순서 안에서 데이터가 있는 선택 섹션만 남긴다
 *  · heroChips · defaultHeadline · selfProjectTiles … : 데이터에서 바로 만드는 태그·문구
 *
 * React Native 에 의존하지 않는 순수 모듈 — node 테스트(tests/profileVariant.test.mjs)로 검증한다.
 */
import type { PublicProfileData, PublicPortfolioItem, SelfProjectSummary } from './publicProfile';

/** 역할 키 — 배지 라벨을 고르는 데만 쓰고, 레이아웃은 바꾸지 않는다 */
export type ProfileRole = 'worker' | 'company' | 'self';

/** 카드 섹션 — 모두가 같은 순서(PROFILE_SECTION_ORDER)로 그린다 */
export type ProfileSectionKind =
  | 'about' // 소개 · 보유 장비 (있을 때만)
  | 'portfolio' // 포트폴리오 — 2×N 격자 (넓은 화면 3열) · 항상
  | 'reputation' // 받은 평판 — 별점 + 태그 칩 집계 + 후기 · 항상
  | 'specialties' // 시공 분야 — 칩 (등록했을 때만)
  | 'selfProject' // 공사 기록 — 2×2 타일 (기록이 있을 때만)
  | 'history' // 작업 이력 — 공고 · 구직글 · 커뮤니티 (글이 있을 때만)
  | 'bizInfo'; // 사업자 정보 (사업자 인증 회원만)

/**
 * 회원 유형 → 역할 키. 배지 라벨을 고르는 데만 쓰고, 화면 구성은 바꾸지 않는다.
 *  · 작업자            → worker
 *  · 업체 · 건축가·설계자 · 디자이너 → company
 *  · 발주자            → self
 *  · 기타 · 모르는 값   → worker
 */
export const ACCOUNT_TYPE_ROLE: Readonly<Record<string, ProfileRole>> = {
  작업자: 'worker',
  '인테리어 업체': 'company',
  건축업체: 'company',
  '건축가·설계자': 'company',
  디자이너: 'company',
  발주자: 'self',
  기타: 'worker',
};

/** 역할 배지 라벨 — 포지션 명칭이 확정되면 이 표 하나만 바꾼다 (화면에 하드코딩 없음) */
export const ROLE_BADGES: Readonly<Record<ProfileRole, string>> = {
  worker: '작업자',
  company: '업체',
  self: '셀프 소비자',
};

/** 모든 회원이 쓰는 한 가지 카드 순서 */
export const PROFILE_SECTION_ORDER: readonly ProfileSectionKind[] = [
  'about',
  'portfolio',
  'reputation',
  'specialties',
  'selfProject',
  'history',
  'bizInfo',
];

/** 공통 디자인 값 — 아바타(원형) · 카드 제목 · 기본 커버 배경 전부 한 벌 */
export const PROFILE_PORTFOLIO_TITLE = '포트폴리오';
export const PROFILE_PORTFOLIO_UNIT = '장';
export const PROFILE_COVER_GRADIENT: readonly [string, string, string] = ['#24331F', '#0C1611', '#050608'];
export const PROFILE_COVER_GLOW = 'rgba(200,255,62,0.16)';

/** 회원 유형·역할 → 역할 키 (배지 라벨용) */
export function profileRoleOf(profile: { accountType?: string | null; role?: string | null } | null | undefined): ProfileRole {
  const type = (profile?.accountType ?? '').trim();
  if (type && ACCOUNT_TYPE_ROLE[type]) return ACCOUNT_TYPE_ROLE[type];
  const role = (profile?.role ?? '').trim();
  if (role && ACCOUNT_TYPE_ROLE[role]) return ACCOUNT_TYPE_ROLE[role];
  return 'worker';
}

/** 히어로에 붙는 역할 배지 1개 */
export function roleBadge(profile: { accountType?: string | null; role?: string | null } | null | undefined): string {
  return ROLE_BADGES[profileRoleOf(profile)];
}

/** '잠실동' → '잠실' · '성남시 분당구 정자동' → '정자' (두 글자 이하는 그대로: '중동') */
export function shortDong(dong: string | null | undefined): string {
  const full = (dong ?? '').trim();
  if (!full) return '';
  const last = full.split(/\s+/).pop() ?? full;
  if (last.length > 2 && /[동가]$/.test(last)) return last.slice(0, -1);
  return last;
}

/**
 * 히어로의 작은 태그 — 동네 · 주력 공정(최대 2개). 모든 회원이 같은 규칙(데이터에서만 나온다).
 * 예: 대치 · 목공 · 도배 / 잠실 · 철거 · 목공 / 잠실 · 도배
 */
export function heroChips(profile: Pick<PublicProfileData, 'processes' | 'dong'>): string[] {
  const dong = shortDong(profile.dong);
  const processes = (profile.processes ?? [])
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
    .slice(0, 2);
  return [dong, ...processes].filter(Boolean);
}

/** 경력 표기 — 16 → '16년', 0 → '신규' */
function yearsLabel(years: number | undefined | null): string {
  const y = Math.max(0, Math.round(Number(years ?? 0)));
  return y > 0 ? `${y}년` : '신규';
}

/**
 * 한 줄 소개 기본 문구 — 직접 쓴 headline 이 없을 때. 모든 회원이 같은 규칙:
 *   [주력 공정(없으면 역할) 경력] · [동네] · [현장 N건]
 * 예: 목공 16년 · 대치 · 현장 132건 / 철거 12년 · 잠실 · 현장 286건 / 도배 신규 · 잠실 · 현장 3건
 */
export function defaultHeadline(
  profile: Pick<PublicProfileData, 'processes' | 'careerYears' | 'completedJobs' | 'dong' | 'role'>,
): string {
  const dong = shortDong(profile.dong);
  const jobs = Math.max(0, Number(profile.completedJobs ?? 0));
  const process = (profile.processes ?? []).map((p) => (typeof p === 'string' ? p.trim() : '')).find(Boolean);
  const role = (profile.role ?? '').trim();
  const head = process ? `${process} ${yearsLabel(profile.careerYears)}` : role && role !== '기타' ? role : '';
  return [head, dong, `현장 ${jobs}건`].filter(Boolean).join(' · ');
}

/** 화면에 보여 줄 한 줄 소개 — 직접 쓴 문구가 있으면 그것, 없으면 기본 문구 */
export function profileHeadline(data: {
  headline?: string | null;
  profile: Pick<PublicProfileData, 'processes' | 'careerYears' | 'completedJobs' | 'dong' | 'role'>;
}): string {
  const custom = (data.headline ?? '').trim();
  if (custom) return custom;
  return defaultHeadline(data.profile);
}

export interface ProfileSectionInput {
  bio?: string | null;
  equipment?: string | null;
  specialties?: string[] | null;
  selfProject?: Partial<SelfProjectSummary> | null;
  verifiedBiz?: boolean | null;
  counts?: { jobs?: number; seekerPosts?: number; posts?: number } | null;
}

/**
 * 이 프로필에 보여 줄 카드 목록 — 순서는 모두 같고, 데이터가 없는 선택 섹션만 빠진다.
 *  · 항상: 포트폴리오(사진이 없으면 빈 안내) · 받은 평판(후기가 없으면 빈 안내)
 *  · 있을 때만: 소개 · 시공 분야 · 공사 기록 · 작업 이력 · 사업자 정보
 */
export function profileSections(input: ProfileSectionInput): ProfileSectionKind[] {
  const c = input.counts ?? {};
  const historyCount =
    Math.max(0, Number(c.jobs ?? 0)) + Math.max(0, Number(c.seekerPosts ?? 0)) + Math.max(0, Number(c.posts ?? 0));
  return PROFILE_SECTION_ORDER.filter((kind) => {
    switch (kind) {
      case 'about':
        return !!((input.bio ?? '').trim() || (input.equipment ?? '').trim());
      case 'portfolio':
      case 'reputation':
        return true;
      case 'specialties':
        return (input.specialties ?? []).some((s) => typeof s === 'string' && s.trim().length > 0);
      case 'selfProject':
        return hasSelfProject(input.selfProject);
      case 'history':
        return historyCount > 0;
      case 'bizInfo':
        return input.verifiedBiz === true;
      default:
        return false;
    }
  });
}

export interface SelfProjectTile {
  key: keyof SelfProjectSummary;
  label: string;
  value: string;
  empty: boolean;
}

/** 공사 기록 2×2 타일 — 계획 · 기간 · 예산 · 참여 작업자 (빈 칸은 '—') */
export function selfProjectTiles(sp: Partial<SelfProjectSummary> | null | undefined): SelfProjectTile[] {
  const pick = (k: keyof SelfProjectSummary) => {
    const v = (sp?.[k] ?? '').trim();
    return { value: v || '—', empty: !v };
  };
  return [
    { key: 'plan', label: '계획', ...pick('plan') },
    { key: 'period', label: '기간', ...pick('period') },
    { key: 'budget', label: '예산', ...pick('budget') },
    { key: 'workers', label: '참여 작업자', ...pick('workers') },
  ];
}

/** 공사 기록이 하나라도 채워져 있는가 */
export function hasSelfProject(sp: Partial<SelfProjectSummary> | null | undefined): boolean {
  if (!sp) return false;
  return (['plan', 'period', 'budget', 'workers'] as const).some((k) => (sp[k] ?? '').trim().length > 0);
}

/** 포트폴리오 항목의 한 줄 캡션 — caption, 없으면 title */
export function portfolioCaption(item: Pick<PublicPortfolioItem, 'caption' | 'title'>): string {
  return (item.caption || item.title || '').trim();
}

/** 별점 표시 — null 이면 null, 있으면 소수 한 자리 ('4.9') */
export function ratingLabel(rating: number | null | undefined): string | null {
  if (rating === null || rating === undefined || !Number.isFinite(Number(rating))) return null;
  return Number(rating).toFixed(1);
}

/** 포트폴리오 아래 반응 칩 — 도움돼요(좋아요 합계) · 스크랩(찜 합계) */
export function reactionChips(reactions: { helpful?: number; scrap?: number } | null | undefined): { icon: 'thumbs-up-outline' | 'bookmark-outline'; label: string; count: number }[] {
  return [
    { icon: 'thumbs-up-outline', label: '도움돼요', count: Math.max(0, Number(reactions?.helpful ?? 0)) },
    { icon: 'bookmark-outline', label: '스크랩', count: Math.max(0, Number(reactions?.scrap ?? 0)) },
  ];
}
