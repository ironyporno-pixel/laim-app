/**
 * 차단 목록 판정 — 앱 안 필터가 서버 차단(user_blocks · 상대 계정 id)과 같은 기준으로 숨기게 한다.
 *
 *  · 실서버(live) 차단은 상대 계정 id(userId)가 있어 같은 이름의 다른 사람 글을 잘못 숨기지 않는다.
 *  · 체험 모드의 이름-only 차단(userId 없음)은 예전처럼 이름으로 거른다.
 */

export interface BlockedLike {
  id: string;
  userId?: string;
  name: string;
}

/** 글·댓글·공고 작성자가 내 차단 목록에 있는지 */
export function isBlockedAuthor(
  blocked: readonly BlockedLike[],
  target: { author?: string | null; authorId?: string | null },
): boolean {
  if (blocked.length === 0) return false;
  const authorId = (target.authorId ?? '').trim();
  if (authorId) {
    return blocked.some((b) => b.userId === authorId || b.id === authorId);
  }
  const author = (target.author ?? '').trim();
  if (!author) return false;
  // 계정 id 가 없는 글(익명 · 체험 데이터)은 이름만 있는 체험 차단 항목으로만 거른다
  return blocked.some((b) => !b.userId && b.name === author);
}
