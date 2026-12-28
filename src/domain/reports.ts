/**
 * 신고 정책 — 신고한 본인 화면에서만 숨김 · 하루(KST) 5건 한도 · 중복 신고 안내
 * 서버(functions/_lib/reports.ts)와 같은 규칙을 앱에서도 먼저 확인한다.
 */

export const DAILY_REPORT_LIMIT = 5;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReportLike {
  targetType?: string;
  targetId?: string;
  status?: string;
  createdAt?: number;
}

/** KST 기준 그 날 00:00 의 UTC ms */
export function kstDayStart(now = Date.now()): number {
  return Math.floor((now + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS;
}

/** 오늘(KST) 접수한 신고 수 */
export function countReportsTodayKst(reports: ReportLike[] | null | undefined, now = Date.now()): number {
  const start = kstDayStart(now);
  return (reports ?? []).filter((r) => typeof r.createdAt === 'number' && r.createdAt >= start && r.createdAt < start + DAY_MS)
    .length;
}

/**
 * 신고한 본인 화면에서 숨겨야 하는 대상인가.
 *  · 같은 targetType · targetId 를 내가 신고했고, 그 신고가 기각되지 않았으면 숨긴다.
 *  · 관리자가 기각하면 다시 보인다 (처리완료는 서버가 전체에서 숨긴다).
 */
export function isReportedHidden(
  reports: ReportLike[] | null | undefined,
  targetType: string,
  targetId: string | undefined | null,
): boolean {
  if (!targetId) return false;
  return (reports ?? []).some(
    (r) => r.targetType === targetType && r.targetId === targetId && r.status !== '기각',
  );
}

/** 목록에서 숨길 id 집합 */
export function hiddenReportedIds(reports: ReportLike[] | null | undefined, targetType: string): Set<string> {
  const out = new Set<string>();
  for (const r of reports ?? []) {
    if (r.targetType === targetType && r.targetId && r.status !== '기각') out.add(r.targetId);
  }
  return out;
}

/**
 * 체험(로컬) 모드에서 신고 전에 막아야 하는 이유 — 서버와 같은 문구를 돌려준다.
 *  · 이미 같은 대상을 신고했으면 '이미 신고한 글이에요.'
 *  · 오늘(KST) 5건을 채웠으면 '오늘은 신고를 5번까지 할 수 있어요.'
 */
export function localReportBlockReason(
  reports: ReportLike[] | null | undefined,
  targetType: string | undefined,
  targetId: string | undefined,
  now = Date.now(),
): string | null {
  if (targetId && isReportedHidden(reports, targetType ?? 'etc', targetId)) return '이미 신고한 글이에요.';
  if (countReportsTodayKst(reports, now) >= DAILY_REPORT_LIMIT) return '오늘은 신고를 5번까지 할 수 있어요.';
  return null;
}
