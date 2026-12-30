/** 공유하기 — 공유 링크·문구 만들기 (순수 함수, 2026-12-30) */

export type ShareTargetType = 'job' | 'post' | 'seeker';

export const SHARE_ORIGIN = 'https://laim.co.kr';

/** 받는 사람이 여는 공개 페이지 주소 (laim.co.kr/p/:id) */
export function shareUrl(type: ShareTargetType, id: string): string {
  return `${SHARE_ORIGIN}/p/${encodeURIComponent(id)}`;
}

/** 공유 시트에 넣는 문구 — 제목 + 링크 */
export function shareMessage(type: ShareTargetType, id: string, title: string): string {
  const head =
    type === 'job'
      ? `라임 구인 공고: ${title}`
      : type === 'post'
        ? `라임 커뮤니티 글: ${title}`
        : `라임 구직글: ${title}`;
  return `${head}\n${shareUrl(type, id)}`;
}
