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
  likes?: number;
  comments?: number;
  createdAt: number;
  mine?: boolean;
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

export function isCommunityKind(v: unknown): v is CommunityKind {
  return v === 'review' || v === 'tip' || v === 'market' || v === 'promo';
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
    comments: Number(dto.comments ?? 0),
    createdAt: Number(dto.createdAt ?? Date.now()),
    mine: !!dto.mine,
    photos: images.length ? images : undefined,
    price: kind === 'market' && typeof dto.price === 'number' ? dto.price : undefined,
    sponsor: kind === 'promo' ? dto.authorName : undefined,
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
