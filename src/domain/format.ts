import type { Job, PayType, RoleFilter, WorkerRole } from './types';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

/** 1234567 → '1,234,567' (Hermes Intl 없이도 동작) */
export function formatNumber(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatWon(amount: number): string {
  return `${formatNumber(amount)}원`;
}

/** '일당 320,000원' / '도급 3,800,000원' / '팀 일당 850,000원' */
export function formatPay(payType: PayType, amount: number): string {
  if (payType === '협의') return '급여 협의';
  if (payType === '팀') return `팀 일당 ${formatWon(amount)}`;
  return `${payType} ${formatWon(amount)}`;
}

/** 지급 방식별 기본 정산 안내 */
export function payNoteFor(payType: PayType): string {
  if (payType === '협의') return '지원 후 서로 만나서 협의';
  return payType === '도급' ? '작업 완료 후 지급 협의' : '작업일 당일 또는 익일 지급 협의';
}

/** 역할 5종 메타 — 짧은 라벨 · 상세 이름 · 한 줄 설명 */
export const ROLE_META: Record<WorkerRole, { label: string; full: string; hint: string }> = {
  '반장/팀': { label: '반장/팀', full: '반장 · 팀장', hint: '팀을 꾸려 현장 전체를 책임져요' },
  기공: { label: '기공', full: '기공', hint: '혼자서 처음부터 끝까지 마감해요' },
  준기공: { label: '준기공', full: '준기공', hint: '기공 지시를 받아 주요 작업을 해요' },
  조공: { label: '조공', full: '조공 · 보조', hint: '재단 · 운반 · 정리 · 보양을 보조해요' },
  인부: { label: '인부', full: '인부', hint: '자재 운반 · 폐기물 · 현장 청소를 맡아요' },
};

/** 역할 상세 이름: 반장/팀 → '반장 · 팀장', 조공 → '조공 · 보조', 인부 → '인부' */
export function roleFullLabel(role: WorkerRole): string {
  return (ROLE_META[role] ?? ROLE_META['인부']).full;
}

/** 모집 역할은 여러 개일 수 있다 — 쉼표로 이어 저장한 값을 역할 배열로 나눈다 */
export function splitRoles(role: string): WorkerRole[] {
  return role
    .split(',')
    .map((r) => {
      const t = r.trim();
      return t === '양중' ? '인부' : t;
    })
    .filter((r): r is WorkerRole => r in ROLE_META);
}

/** 역할 여러 개를 한 줄 표시용으로: '기공, 조공' */
export function rolesLabel(role: string): string {
  return splitRoles(role).join(', ') || role;
}

/** 필터 칩용 라벨: 반장/팀 → '반장·팀' */
export function roleFilterLabel(role: RoleFilter): string {
  return role === '반장/팀' ? '반장·팀' : role;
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

/** 반경 표시 — 300km는 '전국'으로 부른다 */
export function formatRadiusLabel(km: number): string {
  return km >= 300 ? '전국' : `반경 ${km}km`;
}
