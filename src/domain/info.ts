/**
 * 현장 정보(InfoItem) 표시용 순수 함수 모음 — react-native 의존 없이 node 테스트에서 그대로 읽는다.
 * (앱 안 읽기 시트 · 목록 카드 · 홈 뉴스 카드가 함께 쓴다)
 */

/** 현장 정보에서 화면에 쓰는 필드만 추린 입력 모양 (API 타입 InfoItem 과 호환) */
export type InfoEntry = {
  title?: string | null;
  summary?: string | null;
  category?: string | null;
  source?: string | null;
  url?: string | null;
  publishedAt?: string | null;
  createdAt?: string | null;
};

/** 원문으로 열 안전한 https 주소만 돌려준다 (javascript: 같은 다른 스킴 · 빈 주소 차단) */
export function infoSafeUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? '').trim();
  return /^https:\/\/[^\s]+$/i.test(trimmed) ? trimmed : null;
}

/** 정보 날짜 라벨 — 원문 게시일(없으면 수집일)을 '2026.12.26' 으로 */
export function infoDateLabel(item: Pick<InfoEntry, 'publishedAt' | 'createdAt'>): string {
  const raw = item.publishedAt || item.createdAt;
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}.${m}.${day}`;
}

/** 분류 이름 — 비어 있으면 '소식' */
export function infoCategoryLabel(category: string | null | undefined): string {
  const c = (category ?? '').trim();
  return c || '소식';
}

/** 제목 — 앞뒤 공백만 정리하고, 비어 있으면 '현장 정보' */
export function infoTitleText(title: string | null | undefined): string {
  const t = (title ?? '').trim();
  return t || '현장 정보';
}

/** '출처 · 날짜' 한 줄 — 있는 것만 남긴다 */
export function infoMetaLine(item: InfoEntry): string {
  return [(item.source ?? '').trim(), infoDateLabel(item)].filter(Boolean).join(' · ');
}

/**
 * 요약 전문 — 줄바꿈은 살리되 줄 끝 공백·빈 줄 3개 이상은 정리한다.
 * 비어 있으면 '' (호출한 화면이 요약 자리 자체를 숨긴다)
 */
export function infoSummaryText(summary: string | null | undefined): string {
  return (summary ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 목록 카드 접근성 라벨 — 카드를 누르면 앱 안에서 읽기 시트가 열린다 */
export function infoCardA11yLabel(item: InfoEntry): string {
  return `${infoCategoryLabel(item.category)} ${infoTitleText(item.title)}, 읽기`;
}

/** 읽기 시트에 넘기는 정리된 값 묶음 — url 은 https 가 아니면 null (그때는 '원문 보기' 버튼을 숨긴다) */
export function infoSheetModel(item: InfoEntry): {
  category: string;
  title: string;
  summary: string;
  meta: string;
  url: string | null;
} {
  return {
    category: infoCategoryLabel(item.category),
    title: infoTitleText(item.title),
    summary: infoSummaryText(item.summary),
    meta: infoMetaLine(item),
    url: infoSafeUrl(item.url),
  };
}
