/**
 * 프로필 페이지 v2 — 포지션(레이아웃) 매핑 단일 모듈 (2026-12-31)
 *
 * 대표님 지시: "우선 소비자 포지션은 나중에 바꾸고 개인 페이지 작업 먼저 하자".
 * 지금은 기존 회원 유형(accountType · role)을 3가지 레이아웃(worker · company · self)으로 옮겨 쓰고,
 * 나중에 포지션 명칭·대분류 체계가 확정되면 **이 파일 하나만** 고치면 되게 모아 둔다.
 *
 *  · ACCOUNT_TYPE_VARIANT : 회원 유형 → 레이아웃
 *  · PROFILE_VARIANTS     : 레이아웃별 배지 라벨 · 아바타 모양 · 기본 배경 · 카드 순서 · 카드 제목
 *  · heroChips · defaultHeadline · selfProjectTiles : 시안의 태그·한 줄 소개·공사 기록 타일
 *
 * React Native 에 의존하지 않는 순수 모듈 — node 테스트(tests/profileVariant.test.mjs)로 검증한다.
 */
import type { PublicProfileData, PublicPortfolioItem, SelfProjectSummary } from './publicProfile';

export type ProfileVariant = 'worker' | 'company' | 'self';

/** 카드 섹션 — 화면은 이 순서(sections)대로 카드를 그린다 */
export type ProfileSectionKind =
  | 'portfolio' // 포트폴리오(작업자) · 시공 사례(업체) — 2×N 격자
  | 'specialties' // 시공 분야 — 칩
  | 'selfProject' // 공사 기록 — 2×2 타일
  | 'results' // 결과 사진 — 가로 스와이프 갤러리 + 반응 칩
  | 'reputation' // 받은 평판 — 별점 + 태그 칩 집계 + 후기
  | 'reactions' // 받은 반응 (셀프 소비자) — 별점 + 태그 집계 + 한 줄 반응
  | 'about' // 소개 · 보유 장비 (있을 때만)
  | 'bizInfo' // 사업자 정보 (업체)
  | 'history'; // 작업 이력 — 공고 · 구직글 · 커뮤니티

export interface ProfileVariantSpec {
  key: ProfileVariant;
  /** 히어로 라임 알약 배지 (포지션 이름 — 나중에 여기만 바꾼다) */
  badge: string;
  /** 아바타 모양 — 개인은 원형, 업체는 라운드 사각 */
  avatarShape: 'circle' | 'rounded';
  /** 커버 사진이 없을 때 쓰는 기본 다크 건축/현장 그라데이션 (위 → 아래 3색) */
  coverGradient: readonly [string, string, string];
  /** 기본 배경 위에 은은하게 까는 포인트 빛 (왼쪽 위) */
  coverGlow: string;
  /** 포트폴리오 카드 제목 */
  portfolioTitle: string;
  /** 개수 단위 — '장' | '건' */
  portfolioUnit: '장' | '건';
  /** 카드 순서 */
  sections: readonly ProfileSectionKind[];
}

/**
 * 회원 유형 → 레이아웃.
 *  · 작업자            → worker
 *  · 업체 · 건축가·설계자 · 디자이너 → company (사업자·시공 사례 레이아웃)
 *  · 발주자            → self (셀프 소비자)
 *  · 기타 · 모르는 값   → worker
 * ※ 소비자 포지션(맡겨서 하는 집주인 / 셀프 소비자)이 나뉘면 이 표와 PROFILE_VARIANTS 만 고치면 된다.
 */
export const ACCOUNT_TYPE_VARIANT: Readonly<Record<string, ProfileVariant>> = {
  작업자: 'worker',
  '인테리어 업체': 'company',
  건축업체: 'company',
  '건축가·설계자': 'company',
  디자이너: 'company',
  발주자: 'self',
  기타: 'worker',
};

export const PROFILE_VARIANTS: Readonly<Record<ProfileVariant, ProfileVariantSpec>> = {
  worker: {
    key: 'worker',
    badge: '작업자',
    avatarShape: 'circle',
    coverGradient: ['#24331F', '#0C1611', '#050608'],
    coverGlow: 'rgba(200,255,62,0.16)',
    portfolioTitle: '포트폴리오',
    portfolioUnit: '장',
    sections: ['portfolio', 'reputation', 'about', 'history'],
  },
  company: {
    key: 'company',
    badge: '업체',
    avatarShape: 'rounded',
    coverGradient: ['#17292B', '#0A1514', '#050608'],
    coverGlow: 'rgba(52,211,153,0.16)',
    portfolioTitle: '시공 사례',
    portfolioUnit: '건',
    sections: ['portfolio', 'specialties', 'reputation', 'about', 'bizInfo', 'history'],
  },
  self: {
    key: 'self',
    badge: '셀프 소비자',
    avatarShape: 'circle',
    coverGradient: ['#2C3627', '#0E1712', '#050608'],
    coverGlow: 'rgba(216,255,126,0.14)',
    portfolioTitle: '결과 사진',
    portfolioUnit: '장',
    sections: ['selfProject', 'results', 'reactions', 'about', 'history'],
  },
};

/** 업체 레이아웃의 작은 태그 — 회원 유형별 한 마디 */
const COMPANY_ROLE_TAG: Readonly<Record<string, string>> = {
  '인테리어 업체': '시공사',
  건축업체: '건축사',
  '건축가·설계자': '설계',
  디자이너: '디자인',
};

/** 회원 유형·역할 → 레이아웃 3종 */
export function profileVariantOf(profile: { accountType?: string | null; role?: string | null } | null | undefined): ProfileVariant {
  const type = (profile?.accountType ?? '').trim();
  if (type && ACCOUNT_TYPE_VARIANT[type]) return ACCOUNT_TYPE_VARIANT[type];
  const role = (profile?.role ?? '').trim();
  if (role && ACCOUNT_TYPE_VARIANT[role]) return ACCOUNT_TYPE_VARIANT[role];
  return 'worker';
}

export function variantSpec(variant: ProfileVariant): ProfileVariantSpec {
  return PROFILE_VARIANTS[variant] ?? PROFILE_VARIANTS.worker;
}

/** '잠실동' → '잠실' · '성남시 분당구 정자동' → '정자' (두 글자 이하는 그대로: '중동') */
export function shortDong(dong: string | null | undefined): string {
  const full = (dong ?? '').trim();
  if (!full) return '';
  const last = full.split(/\s+/).pop() ?? full;
  if (last.length > 2 && /[동가]$/.test(last)) return last.slice(0, -1);
  return last;
}

/** 히어로의 작은 태그 — 라임 배지 옆에 붙는다 (예: 작업자 → 목공 · 도배 / 업체 → 잠실 · 시공사 / 셀프 → 잠실 · 집주인) */
export function heroChips(
  profile: Pick<PublicProfileData, 'processes' | 'dong' | 'accountType' | 'role'>,
  variant: ProfileVariant,
): string[] {
  const dong = shortDong(profile.dong);
  if (variant === 'company') {
    const type = (profile.accountType ?? '').trim();
    const tag = COMPANY_ROLE_TAG[type] ?? (type || '업체');
    return [dong, tag].filter(Boolean);
  }
  if (variant === 'self') {
    return [dong, '집주인'].filter(Boolean);
  }
  const processes = (profile.processes ?? []).filter(Boolean).slice(0, 2);
  return processes.length ? processes : [dong].filter(Boolean);
}

/** 경력 표기 — 16 → '16년', 0 → '신규' */
function yearsLabel(years: number | undefined | null): string {
  const y = Math.max(0, Math.round(Number(years ?? 0)));
  return y > 0 ? `${y}년` : '신규';
}

/** 한 줄 소개 기본 문구 — 직접 쓴 headline 이 없을 때 */
export function defaultHeadline(
  profile: Pick<PublicProfileData, 'processes' | 'careerYears' | 'completedJobs' | 'dong' | 'accountType' | 'role'>,
  variant: ProfileVariant,
): string {
  const dong = shortDong(profile.dong);
  const jobs = Math.max(0, Number(profile.completedJobs ?? 0));
  if (variant === 'company') {
    const role = (profile.role ?? profile.accountType ?? '').trim();
    const head = role && role !== '기타' ? `${role} · ` : '';
    return `${head}시공 ${jobs}건 · ${dong}`.trim();
  }
  if (variant === 'self') {
    return `혼자 꾸민 우리 집 · ${dong}`.trim();
  }
  const process = (profile.processes ?? [])[0] ?? '현장';
  return `${process} ${yearsLabel(profile.careerYears)} · ${dong} · 현장 ${jobs}건`;
}

/** 화면에 보여 줄 한 줄 소개 — 직접 쓴 문구가 있으면 그것, 없으면 기본 문구 */
export function profileHeadline(data: {
  headline?: string | null;
  profile: Pick<PublicProfileData, 'processes' | 'careerYears' | 'completedJobs' | 'dong' | 'accountType' | 'role'>;
}): string {
  const custom = (data.headline ?? '').trim();
  if (custom) return custom;
  return defaultHeadline(data.profile, profileVariantOf(data.profile));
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

/** 결과 사진 반응 칩 — 도움돼요(좋아요 합계) · 스크랩(찜 합계) */
export function reactionChips(reactions: { helpful?: number; scrap?: number } | null | undefined): { icon: 'thumbs-up-outline' | 'bookmark-outline'; label: string; count: number }[] {
  return [
    { icon: 'thumbs-up-outline', label: '도움돼요', count: Math.max(0, Number(reactions?.helpful ?? 0)) },
    { icon: 'bookmark-outline', label: '스크랩', count: Math.max(0, Number(reactions?.scrap ?? 0)) },
  ];
}

/** 시공 분야 칩 — 직접 넣은 specialties, 없으면 주력 공정(processes) */
export function specialtyChips(
  specialties: string[] | null | undefined,
  fallbackProcesses: string[] | null | undefined,
): string[] {
  const own = (specialties ?? []).map((s) => s.trim()).filter(Boolean);
  if (own.length) return own;
  return (fallbackProcesses ?? []).filter(Boolean);
}
