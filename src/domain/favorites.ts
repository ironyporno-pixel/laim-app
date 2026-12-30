/**
 * 내 활동 → 찜 목록 공통 로직 — 찜한 구직글 · 찜한 커뮤니티 글
 * (React Native 에 의존하지 않아 node 테스트로 검증한다)
 */

/**
 * 찜한 항목 고르기 — 찜한 순서(최신 찜 먼저)대로 목록에서 골라낸다.
 * · 서버 sync 는 찜 id 만 주고 본문은 각 목록(구직글 · 커뮤니티 글)에 있다.
 * · 찜은 남았는데 목록에 없는 항목(내림·숨김·삭제·목록 밖)은 조용히 건너뛴다.
 */
export function pickFavorites<T extends { id: string }>(
  items: readonly T[],
  favoriteIds: readonly string[],
): T[] {
  const byId = new Map<string, T>();
  for (const it of items) byId.set(it.id, it);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const id of favoriteIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const it = byId.get(id);
    if (it) out.push(it);
  }
  return out;
}

/** 내 활동 → 찜 탭 숫자 — 실제로 목록에 보이는 찜한 공고 + 구직글 + 커뮤니티 글 */
export function savedTotal(savedJobCount: number, savedSeekerCount: number, savedCommunityCount: number): number {
  return Math.max(0, savedJobCount) + Math.max(0, savedSeekerCount) + Math.max(0, savedCommunityCount);
}
