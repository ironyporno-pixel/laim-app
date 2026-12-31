/**
 * 다른 회원 공개 프로필 — 순수 로직 (React Native 에 의존하지 않아 node 테스트로 검증한다)
 *
 * 서버 GET /api/users/:id 응답 모양과, 글·댓글·채팅방에서 프로필로 들어가는 길(익명 차단 포함),
 * [채팅하기] 버튼이 어디로 이어지는지를 한곳에 둔다.
 */
import type { ChatRoom, CommunityComment, CommunityPost, Job, Process, SeekerPost } from './types';

/** GET /api/users/:id 의 profile */
export interface PublicProfileData {
  userId: string;
  name: string;
  initial: string;
  dong: string;
  processes: Process[];
  role: string;
  accountType: string;
  careerYears: number;
  bio: string;
  equipment: string;
  temp: number;
  completedJobs: number;
  rehires: number;
  tagsCount: number;
  tagsReceived: string[];
  noShows: number;
  verifiedBiz: boolean;
  verifiedPhone: boolean;
  responseRate: number;
  photoUri: string | null;
  isAdmin?: boolean;
  createdAt?: number;
}

export interface PublicProfileReview {
  id: string;
  roomId: string;
  peerName: string;
  peerInitial: string;
  jobTitle: string;
  tags: string[];
  note?: string;
  delta: number;
  createdAt: number;
  time: string;
}

/** 프로필 페이지 v2 — 포트폴리오 항목 1개 (작업자·업체 시공 사례 / 셀프 결과 사진) */
export interface PublicPortfolioItem {
  id: string;
  title: string;
  caption: string;
  category: string;
  imageUrl: string;
  sortOrder: number;
  createdAt: number;
}

/** 셀프 공사 기록 4칸 — 계획 · 기간 · 예산 · 참여 작업자 */
export interface SelfProjectSummary {
  plan: string;
  period: string;
  budget: string;
  workers: string;
}

export const EMPTY_SELF_PROJECT: SelfProjectSummary = { plan: '', period: '', budget: '', workers: '' };

/** 받은 평판 태그 집계 1개 */
export interface ReviewTagCount {
  tag: string;
  count: number;
}

/** 받은 반응 합계 — 공개 글의 좋아요 · 찜 */
export interface PublicReactionCounts {
  helpful: number;
  scrap: number;
}

export interface PublicProfileCounts {
  reviews: number;
  jobs: number;
  seekerPosts: number;
  posts: number;
  /** 포트폴리오 전체 장수 (v2) */
  portfolio: number;
}

export interface PublicProfileResponse {
  ok: true;
  mine: boolean;
  profile: PublicProfileData;
  counts: PublicProfileCounts;
  reviews: PublicProfileReview[];
  jobs: Job[];
  seekerPosts: SeekerPost[];
  posts: CommunityPost[];
  // ── 프로필 페이지 v2 (서버 구버전 응답에는 없을 수 있어 normalize 가 기본값을 채운다) ──
  coverUrl: string | null;
  headline: string;
  specialties: string[];
  selfProject: SelfProjectSummary;
  portfolioItems: PublicPortfolioItem[];
  portfolioOffset: number;
  portfolioHasMore: boolean;
  reviewTagCounts: ReviewTagCount[];
  rating: number | null;
  reactions: PublicReactionCounts;
}

export const EMPTY_COUNTS: PublicProfileCounts = { reviews: 0, jobs: 0, seekerPosts: 0, posts: 0, portfolio: 0 };

/** 공개 프로필 경로 — /api/users/:id 와 같은 id 를 그대로 쓴다 */
export function profileHref(userId: string): string {
  return `/user/${encodeURIComponent(userId)}`;
}

/**
 * 글 작성자 → 프로필 경로.
 * 익명 글(authorId 가 없거나 anon=true)은 절대 프로필로 연결하지 않는다 — null 을 돌려주고 링크를 만들지 않는다.
 */
export function profileRouteForAuthor(
  authorId: string | null | undefined,
  anon?: boolean | null,
): string | null {
  if (anon) return null;
  const id = (authorId ?? '').trim();
  if (!id) return null;
  return profileHref(id);
}

/** 댓글 작성자 → 프로필 경로 (댓글에는 익명이 없다 · authorId 가 없으면 null) */
export function profileRouteForComment(
  comment: Pick<CommunityComment, 'authorId'> | null | undefined,
): string | null {
  const id = (comment?.authorId ?? '').trim();
  return id ? profileHref(id) : null;
}

/** 공고 작성자 → 프로필 경로 */
export function profileRouteForJob(job: Pick<Job, 'ownerId'> | null | undefined): string | null {
  const id = (job?.ownerId ?? '').trim();
  return id ? profileHref(id) : null;
}

/** 구직글 작성자 → 프로필 경로 (서버 DTO 의 userId) */
export function profileRouteForSeeker(
  post: Pick<SeekerPost, 'userId'> | null | undefined,
): string | null {
  const id = (post?.userId ?? '').trim();
  return id ? profileHref(id) : null;
}

/** 채팅방 상대 → 프로필 경로 */
export function profileRouteForRoom(room: Pick<ChatRoom, 'peerId'> | null | undefined): string | null {
  const id = (room?.peerId ?? '').trim();
  return id ? profileHref(id) : null;
}

/** 이 사람과 이미 열려 있는 채팅방 id (없으면 null) */
export function chatRoomIdWithPeer(rooms: Pick<ChatRoom, 'id' | 'peerId'>[], userId: string): string | null {
  const hit = rooms.find((r) => r.peerId === userId);
  return hit ? hit.id : null;
}

/**
 * [채팅하기] 버튼이 이어지는 곳.
 *  · 이미 대화 중인 방이 있으면 그 방으로
 *  · 없으면 이 사람의 모집 중 공고(지원 → 채팅)나 구직글(제안 → 채팅)로 안내한다
 *  · 둘 다 없으면 none — 화면은 '아직 대화를 걸 글이 없어요' 안내를 보여 준다
 */
export type ChatPlan =
  | { kind: 'room'; roomId: string }
  | { kind: 'job'; jobId: string }
  | { kind: 'seeker'; seekerId: string }
  | { kind: 'none' };

export function chatPlanForProfile(
  rooms: Pick<ChatRoom, 'id' | 'peerId'>[],
  userId: string,
  data: { jobs?: Pick<Job, 'id' | 'status'>[]; seekerPosts?: Pick<SeekerPost, 'id'>[] },
): ChatPlan {
  const roomId = chatRoomIdWithPeer(rooms, userId);
  if (roomId) return { kind: 'room', roomId };
  const job = (data.jobs ?? []).find((j) => j.status === '모집중') ?? (data.jobs ?? [])[0];
  if (job) return { kind: 'job', jobId: job.id };
  const seeker = (data.seekerPosts ?? [])[0];
  if (seeker) return { kind: 'seeker', seekerId: seeker.id };
  return { kind: 'none' };
}

/** 프로필 머리줄 — 회원 유형 · 역할 (같으면 하나만) */
export function profileRoleLine(profile: Pick<PublicProfileData, 'accountType' | 'role'>): string {
  const accountType = (profile.accountType ?? '').trim() || '작업자';
  const role = (profile.role ?? '').trim();
  if (!role || role === accountType) return accountType;
  return `${accountType} · ${role}`;
}

/** 경력 표시 — 0년이면 '신규', 1년 이상이면 'N년차' */
export function careerLabel(years: number | undefined | null): string {
  const y = Math.max(0, Math.round(Number(years ?? 0)));
  return y <= 0 ? '신규' : `${y}년차`;
}

/** 인증 배지 — 있는 것만 순서대로 */
export function verifiedBadges(profile: Pick<PublicProfileData, 'verifiedBiz' | 'verifiedPhone'>): string[] {
  const out: string[] = [];
  if (profile.verifiedBiz) out.push('사업자 인증');
  if (profile.verifiedPhone) out.push('휴대폰 인증');
  return out;
}

export type ProfileTabKey = 'jobs' | 'seekers' | 'posts' | 'reviews';

export interface ProfileTab {
  key: ProfileTabKey;
  label: string;
  count: number;
  emptyText: string;
}

/** 프로필 활동 탭 4개 — 요약 카운트와 각 목록의 빈 안내 */
export function profileTabs(counts: PublicProfileCounts): ProfileTab[] {
  return [
    { key: 'jobs', label: '공고', count: counts.jobs, emptyText: '올린 공고가 아직 없어요' },
    { key: 'seekers', label: '구직글', count: counts.seekerPosts, emptyText: '올린 구직글이 아직 없어요' },
    { key: 'posts', label: '커뮤니티', count: counts.posts, emptyText: '쓴 글이 아직 없어요' },
    { key: 'reviews', label: '받은 후기', count: counts.reviews, emptyText: '받은 후기가 아직 없어요' },
  ];
}

/** 기본으로 열어 둘 탭 — 활동이 있는 첫 탭 (아무것도 없으면 'jobs') */
export function defaultProfileTab(counts: PublicProfileCounts): ProfileTabKey {
  if (counts.jobs > 0) return 'jobs';
  if (counts.seekerPosts > 0) return 'seekers';
  if (counts.posts > 0) return 'posts';
  if (counts.reviews > 0) return 'reviews';
  return 'jobs';
}

/** 응답을 앱이 쓰는 모양으로 맞춘다 — 빠진 배열·카운트를 빈 값으로 안전하게 채운다 */
export function normalizePublicProfile(res: Partial<PublicProfileResponse> | null | undefined): PublicProfileResponse | null {
  const profile = res?.profile;
  if (!res || !profile || !profile.userId) return null;
  const reviews = Array.isArray(res.reviews) ? res.reviews : [];
  const jobs = Array.isArray(res.jobs) ? res.jobs : [];
  const seekerPosts = Array.isArray(res.seekerPosts) ? res.seekerPosts : [];
  const posts = Array.isArray(res.posts) ? res.posts : [];
  const c = res.counts;
  const portfolioItems = Array.isArray(res.portfolioItems) ? res.portfolioItems.filter((x) => x && x.id && x.imageUrl) : [];
  const counts: PublicProfileCounts = {
    reviews: Number(c?.reviews ?? reviews.length),
    jobs: Number(c?.jobs ?? jobs.length),
    seekerPosts: Number(c?.seekerPosts ?? seekerPosts.length),
    posts: Number(c?.posts ?? posts.length),
    portfolio: Number(c?.portfolio ?? portfolioItems.length),
  };
  const sp = res.selfProject;
  const selfProject: SelfProjectSummary = {
    plan: typeof sp?.plan === 'string' ? sp.plan : '',
    period: typeof sp?.period === 'string' ? sp.period : '',
    budget: typeof sp?.budget === 'string' ? sp.budget : '',
    workers: typeof sp?.workers === 'string' ? sp.workers : '',
  };
  const tagCounts = Array.isArray(res.reviewTagCounts)
    ? res.reviewTagCounts
        .filter((t) => t && typeof t.tag === 'string' && t.tag.trim())
        .map((t) => ({ tag: t.tag, count: Math.max(0, Number(t.count ?? 0)) }))
    : [];
  const ratingRaw = res.rating;
  const rating = ratingRaw === null || ratingRaw === undefined || !Number.isFinite(Number(ratingRaw)) ? null : Number(ratingRaw);
  const reactions: PublicReactionCounts = {
    helpful: Math.max(0, Number(res.reactions?.helpful ?? 0)),
    scrap: Math.max(0, Number(res.reactions?.scrap ?? 0)),
  };
  return {
    ok: true,
    mine: res.mine === true,
    profile,
    counts,
    reviews,
    jobs,
    seekerPosts,
    posts,
    coverUrl: typeof res.coverUrl === 'string' && res.coverUrl.trim() ? res.coverUrl : null,
    headline: typeof res.headline === 'string' ? res.headline : '',
    specialties: Array.isArray(res.specialties) ? res.specialties.filter((s): s is string => typeof s === 'string' && !!s.trim()) : [],
    selfProject,
    portfolioItems,
    portfolioOffset: Math.max(0, Number(res.portfolioOffset ?? 0)),
    portfolioHasMore: res.portfolioHasMore === true,
    reviewTagCounts: tagCounts,
    rating,
    reactions,
  };
}

/** 공유 링크 — 라임 웹 공개 프로필 주소 */
export function profileShareUrl(userId: string): string {
  return `https://laim.co.kr${profileHref(userId)}`;
}

/**
 * 받은 후기 목록에서 태그 집계를 만든다 — 서버(reviewTagCounts)가 없거나 비어 있을 때의 안전망.
 * 많은 순, 같으면 이름순.
 */
export function countReviewTags(reviews: Array<Pick<PublicProfileReview, 'tags'>> | null | undefined): ReviewTagCount[] {
  const map = new Map<string, number>();
  for (const r of reviews ?? []) {
    for (const raw of r?.tags ?? []) {
      const tag = String(raw ?? '').trim();
      if (!tag) continue;
      map.set(tag, (map.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(map.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ko'));
}
