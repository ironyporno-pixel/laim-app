import type { SeekerPost } from './types';

/**
 * 찜한 구직글 — 내 활동 → 찜 목록에 보여 줄 구직글을 찜한 순서(최신 찜 먼저)대로 돌려준다.
 * · 서버 sync 의 seekerFavorites 는 id 만 오고 구직글 본문은 seekerPosts 에 있다(찜한 순서대로 정렬).
 * · 찜은 남았는데 목록에 없는 글(내림·숨김·삭제·100건 밖)은 조용히 건너뛴다.
 */
export function savedSeekerPosts(
  posts: readonly SeekerPost[],
  favoriteIds: readonly string[],
): SeekerPost[] {
  const byId = new Map<string, SeekerPost>();
  for (const p of posts) byId.set(p.id, p);
  const seen = new Set<string>();
  const out: SeekerPost[] = [];
  for (const id of favoriteIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const post = byId.get(id);
    if (post) out.push(post);
  }
  return out;
}

/** 내 활동 → 찜 탭 숫자 — 실제로 목록에 있는 찜한 구직글 + 찜한 공고 */
export function savedTotal(savedJobCount: number, savedSeekers: readonly SeekerPost[]): number {
  return Math.max(0, savedJobCount) + savedSeekers.length;
}
