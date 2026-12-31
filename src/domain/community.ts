/**
 * 커뮤니티 글 · 댓글 — 서버 DTO 변환과 댓글 병합 순수 로직
 * (React Native 에 의존하지 않아 node 테스트로 검증한다)
 */

import type { CommunityComment, CommunityKind, CommunityPost, MarketCategory, Process } from './types';

/** 서버 GET/POST /api/community 가 돌려주는 글 DTO */
export interface CommunityApiPost {
  id: string;
  authorId?: string;
  authorName: string;
  authorInitial?: string;
  authorPhoto?: string | null;
  cat: string;
  process?: string;
  marketCategory?: string;
  price?: number | null;
  title: string;
  body: string;
  images?: string[];
  /** images 와 같은 순서의 목록용 썸네일 주소 (서버 확장 예정 · 없으면 앱이 원본으로 폴백) */
  photoThumbs?: string[] | null;
  likes?: number;
  /** 내가 좋아요 눌렀는지 (서버 저장) */
  liked?: boolean;
  /** 내가 찜(북마크)했는지 (서버 저장 · 좋아요와 별개) */
  favorited?: boolean;
  comments?: number;
  createdAt: number;
  mine?: boolean;
  anon?: boolean;
  /** 장터·나눔 글 거래완료 여부 */
  closed?: boolean;
  closedAt?: number | null;
}

/** 서버 /api/community/:id/comments DTO */
export interface CommunityApiComment {
  id: string;
  postId?: string;
  authorId?: string;
  authorName: string;
  authorInitial?: string;
  body: string;
  createdAt: number;
  mine?: boolean;
}

/** 글쓰기 카테고리 7개 — '전체·인기'는 모아보기 피드라 여기 없다 */
export const COMMUNITY_KINDS: CommunityKind[] = ['review', 'pay', 'warn', 'sos', 'tip', 'market', 'promo'];

/** 8대 메뉴 라벨 (전체·인기 피드 포함) */
export const COMMUNITY_KIND_LABEL: Record<CommunityKind, string> = {
  review: '현장톡',
  pay: '단가·일당',
  warn: '주의·미수금',
  sos: '현장 SOS',
  tip: '시공 노하우',
  market: '장터·나눔',
  promo: '팀·업체 홍보',
};

/** 익명으로 올릴 수 있는 카테고리 — 현장톡 · 단가·일당 · 주의·미수금 */
export const COMMUNITY_ANON_KINDS: CommunityKind[] = ['review', 'pay', 'warn'];

export function isCommunityAnonKind(kind: CommunityKind): boolean {
  return COMMUNITY_ANON_KINDS.includes(kind);
}

export function isCommunityKind(v: unknown): v is CommunityKind {
  return typeof v === 'string' && (COMMUNITY_KINDS as string[]).includes(v);
}

/**
 * 커뮤니티 목록 행의 한 줄 요약 — 본문의 줄바꿈·연속 공백을 한 줄로 접는다.
 * (길이 자르기·말줄임표는 목록 행의 Text numberOfLines 가 맡는다)
 */
export function communityListExcerpt(body: string): string {
  return String(body ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * 커뮤니티 목록 행의 분류 메타 — 장터는 공정·분류, 홍보는 업체·공정, 나머지는 공정
 * (목록 카드와 글 상세가 같은 규칙을 쓴다)
 */
export function communityListMeta(
  p: Pick<CommunityPost, 'kind' | 'process' | 'marketCategory' | 'sponsor'>,
): string {
  if (p.kind === 'market') return [p.process, p.marketCategory ?? '기타'].filter(Boolean).join(' · ');
  if (p.kind === 'promo') return [p.sponsor, p.process].filter(Boolean).join(' · ');
  return p.process ?? '';
}

/** '전체·인기' 피드 점수 — 좋아요·댓글 가중 + 최신 글 가산 (시간이 지나면 천천히 식는다) */
export function communityPopularityScore(p: Pick<CommunityPost, 'likes' | 'comments' | 'createdAt'>, now: number): number {
  const ageH = Math.max(0, now - p.createdAt) / 3_600_000;
  const heat = p.likes * 3 + p.comments * 5 + 4;
  return heat / Math.pow(ageH + 2, 0.6);
}

/** '전체·인기' 피드 정렬 — 점수 높은 순, 같으면 최신 순 (원본은 바꾸지 않는다) */
export function sortCommunityPopular(posts: CommunityPost[], now: number = Date.now()): CommunityPost[] {
  return [...posts].sort((a, b) => {
    const d = communityPopularityScore(b, now) - communityPopularityScore(a, now);
    return d !== 0 ? d : b.createdAt - a.createdAt;
  });
}

function asProcess(v: unknown): Process | undefined {
  return typeof v === 'string' && v.trim() ? (v as Process) : undefined;
}

function asMarketCategory(v: unknown): MarketCategory | undefined {
  return v === '남은 자재' || v === '중고 공구' || v === '기타' ? v : undefined;
}

/** 서버 글 DTO → 앱 CommunityPost */
export function communityPostFromApi(dto: CommunityApiPost): CommunityPost {
  const kind: CommunityKind = isCommunityKind(dto.cat) ? dto.cat : 'review';
  const images = Array.isArray(dto.images) ? dto.images.filter((s) => typeof s === 'string' && s.length > 0) : [];
  const thumbs = Array.isArray(dto.photoThumbs)
    ? dto.photoThumbs.filter((s): s is string => typeof s === 'string' && s.length > 0)
    : [];
  const p: CommunityPost = {
    id: dto.id,
    kind,
    process: kind === 'market' ? asProcess(dto.process) : asProcess(dto.process),
    marketCategory: kind === 'market' ? asMarketCategory(dto.marketCategory) ?? '기타' : undefined,
    author: dto.authorName || '(탈퇴 회원)',
    authorId: dto.authorId,
    initial: dto.authorInitial || (dto.authorName || '?').charAt(0),
    title: dto.title ?? '',
    body: dto.body ?? '',
    likes: Number(dto.likes ?? 0),
    liked: dto.liked === true,
    favorited: dto.favorited === true,
    comments: Number(dto.comments ?? 0),
    createdAt: Number(dto.createdAt ?? Date.now()),
    mine: !!dto.mine,
    anon: dto.anon === true,
    photos: images.length ? images : undefined,
    photoThumbs: thumbs.length ? thumbs : undefined,
    price: kind === 'market' && typeof dto.price === 'number' ? dto.price : undefined,
    sponsor: kind === 'promo' ? dto.authorName : undefined,
    closed: kind === 'market' && dto.closed === true ? true : undefined,
  };
  return p;
}

/** 서버 댓글 DTO → 앱 CommunityComment */
export function communityCommentFromApi(dto: CommunityApiComment, postId?: string): CommunityComment {
  const name = dto.authorName || '(탈퇴 회원)';
  return {
    id: dto.id,
    postId: dto.postId ?? postId ?? '',
    authorId: dto.authorId,
    author: name,
    initial: dto.authorInitial || name.charAt(0),
    body: dto.body ?? '',
    createdAt: Number(dto.createdAt ?? Date.now()),
    mine: !!dto.mine,
  };
}

/** 댓글 맵 병합 — 같은 id 는 새 값으로 덮고 시간순으로 정렬한다 (원본은 바꾸지 않는다) */
export function mergeCommentMap(
  base: Record<string, CommunityComment[]>,
  incoming: Record<string, CommunityComment[]>,
): Record<string, CommunityComment[]> {
  const out: Record<string, CommunityComment[]> = {};
  const keys = new Set([...Object.keys(base ?? {}), ...Object.keys(incoming ?? {})]);
  keys.forEach((key) => {
    const byId = new Map<string, CommunityComment>();
    for (const c of base?.[key] ?? []) byId.set(c.id, c);
    for (const c of incoming?.[key] ?? []) byId.set(c.id, c);
    out[key] = [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
  });
  return out;
}

/** 댓글 하나 추가 — 같은 id 가 있으면 교체하고 시간순 정렬 */
export function appendComment(list: CommunityComment[], comment: CommunityComment): CommunityComment[] {
  const byId = new Map<string, CommunityComment>();
  for (const c of list ?? []) byId.set(c.id, c);
  byId.set(comment.id, comment);
  return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
}

/** 댓글 하나 제거 */
export function removeComment(list: CommunityComment[], commentId: string): CommunityComment[] {
  return (list ?? []).filter((c) => c.id !== commentId);
}
