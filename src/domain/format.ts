import type { Job, PayType } from './types';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

/** 1234567 → '1,234,567' (Hermes Intl 없이도 동작) */
export function formatNumber(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatWon(amount: number): string {
  return `${formatNumber(amount)}원`;
}

/** '일당 320,000원' / '도급 3,800,000원' */
export function formatPay(payType: PayType, amount: number): string {
  return `${payType} ${formatWon(amount)}`;
}

/** 만원 단위 요약: 320000 → '32만원' */
export function formatManWon(amount: number): string {
  const man = amount / 10000;
  const text = Number.isInteger(man) ? String(man) : man.toFixed(1);
  return `${text}만원`;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}

/** 오늘로부터 days 일 뒤 → '12/23(수)' */
export function dateLabelFromToday(days: number, today: Date = new Date()): string {
  const d = addDays(today, days);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay()]})`;
}

export function weekdayLabel(d: Date): string {
  return WEEKDAYS[d.getDay()];
}

/** 홈 카드용 시작일 라벨 */
export function startInLabel(startInDays: number): string {
  if (startInDays <= 0) return '오늘 시작';
  if (startInDays === 1) return '내일 시작';
  if (startInDays < 7) return `${startInDays}일 내 시작`;
  if (startInDays < 14) return '이번 주 시작';
  return '일정 협의';
}

/** 상세용 일정: '12/23(수) ~ 12/24(목) · 08:30~17:30' */
export function scheduleLabel(job: Job, today: Date = new Date()): string {
  const start = dateLabelFromToday(job.startInDays, today);
  if (job.periodDays <= 1) return `${start} · ${job.timeRange}`;
  const end = dateLabelFromToday(job.startInDays + job.periodDays - 1, today);
  return `${start} ~ ${end} · ${job.timeRange}`;
}

/** 채팅 확정 카드·요약 바용 기간: '12/23(수) ~ 24(목)' / 하루면 '12/23(수)' */
export function shortPeriodLabel(startInDays: number, periodDays: number, today: Date = new Date()): string {
  const s = dateLabelFromToday(startInDays, today);
  if (periodDays <= 1) return s;
  const e = addDays(today, startInDays + periodDays - 1);
  return `${s} ~ ${e.getDate()}(${WEEKDAYS[e.getDay()]})`;
}

export function timeAgo(minsAgo: number): string {
  if (minsAgo < 1) return '방금 전';
  if (minsAgo < 60) return `${Math.round(minsAgo)}분 전`;
  if (minsAgo < 24 * 60) return `${Math.round(minsAgo / 60)}시간 전`;
  return '어제';
}

/** Date → '오전 10:24' */
export function clockLabel(d: Date): string {
  const h = d.getHours();
  const m = d.getMinutes();
  const period = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${period} ${h12}:${String(m).padStart(2, '0')}`;
}

/** 오늘로부터 days 일 뒤의 요일을 포함한 라벨 예: '12/23(수) 08:30' */
export function dateTimeLabel(days: number, time: string, today: Date = new Date()): string {
  return `${dateLabelFromToday(days, today)} ${time}`;
}
