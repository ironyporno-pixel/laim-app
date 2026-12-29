/**
 * 현장 노트 2단계 — 일정 달력 · 공정 21종 · 내 달력 순수 도우미 (2026-12-29)
 *
 *  · 공정 21종(SCHEDULE_PROCESS_TEMPLATE) — 라임 시공 공정 21종(설계·디자인·기타 제외)을 공사 순서대로.
 *      서버 projects/laim-web/functions/_lib/sites.ts 의 SCHEDULE_PROCESS_TEMPLATE 와 같은 순서·기본 일수.
 *  · 일정 하나: 제목 · 공정(21종 중 선택 · null 허용) · work_date(YYYY-MM-DD) · end_date(선택) · 담당자 · 메모
 *      · 상태 todo(할 일) | doing(진행 중) | done(완료) — 카드를 누르면 todo → doing → done → todo 로 돈다
 *  · 달력은 KST 달력 기준 순수 함수로 만든다 (일요일 시작 · 4~6주). 날짜 계산은 전부 여기서 — 단위 테스트 대상.
 *
 *  ※ 서버 응답 모양은 projects/laim-web/functions/_lib/site-schedules.ts 와 같다.
 */
import {
  formatSiteDay,
  kstTodayYmd,
  normalizeSiteDateInput,
  parseYmdDay,
  type SiteRole,
} from './sites.ts';

export const SCHEDULE_STATUSES = ['todo', 'doing', 'done'] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
  todo: '할 일',
  doing: '진행 중',
  done: '완료',
};

/** 공정 21종 — 공사 순서 · 기본 일수 (서버 SCHEDULE_PROCESS_TEMPLATE 과 동일) */
export const SCHEDULE_PROCESS_TEMPLATE: readonly { name: string; days: number }[] = [
  { name: '보양', days: 1 },
  { name: '철거', days: 2 },
  { name: '폐기물', days: 1 },
  { name: '설비', days: 2 },
  { name: '전기', days: 2 },
  { name: '미장', days: 1 },
  { name: '방수', days: 1 },
  { name: '창호', days: 1 },
  { name: '유리', days: 1 },
  { name: '목공', days: 3 },
  { name: '타일', days: 2 },
  { name: '가구', days: 2 },
  { name: '도배', days: 2 },
  { name: '필름', days: 1 },
  { name: '마루', days: 2 },
  { name: '장판', days: 1 },
  { name: '페인트', days: 1 },
  { name: '금속', days: 1 },
  { name: '에어컨', days: 1 },
  { name: '양중', days: 1 },
  { name: '청소', days: 1 },
];

export const SCHEDULE_PROCESSES: string[] = SCHEDULE_PROCESS_TEMPLATE.map((p) => p.name);
/** 공정 21종 기본 일정 총 일수 (30일) */
export const SCHEDULE_PRESET_TOTAL_DAYS = SCHEDULE_PROCESS_TEMPLATE.reduce((s, p) => s + p.days, 0);
export const SCHEDULE_PRESET_COUNT = SCHEDULE_PROCESS_TEMPLATE.length;

export const SCHEDULE_TITLE_MAX = 60;
export const SCHEDULE_ASSIGNEE_MAX = 30;
export const SCHEDULE_MEMO_MAX = 500;

export interface SiteSchedule {
  id: string;
  site_id: string;
  title: string;
  process_code: string | null;
  work_date: string;
  end_date: string;
  assignee_name: string;
  memo: string;
  status: ScheduleStatus;
  created_by: string;
  created_at: number;
  updated_at: number;
}

/** 내 달력(GET /api/my/calendar) 한 줄 — 일정 + 현장 이름 · 내 역할 */
export interface MyCalendarSchedule extends SiteSchedule {
  site_name: string;
  role: SiteRole;
}

export interface MyCalendarResponse {
  ok: true;
  month: string;
  total: number;
  days: Record<string, MyCalendarSchedule[]>;
  schedules: MyCalendarSchedule[];
}

export function normalizeScheduleStatus(value: unknown): ScheduleStatus {
  const v = String(value ?? '').trim().toLowerCase();
  return (SCHEDULE_STATUSES as readonly string[]).includes(v) ? (v as ScheduleStatus) : 'todo';
}

export function scheduleStatusLabel(value: unknown): string {
  return SCHEDULE_STATUS_LABELS[normalizeScheduleStatus(value)];
}

/** 카드 탭 한 번 — 할 일 → 진행 중 → 완료 → 할 일 */
export function nextScheduleStatus(current: unknown): ScheduleStatus {
  const s = normalizeScheduleStatus(current);
  if (s === 'todo') return 'doing';
  if (s === 'doing') return 'done';
  return 'todo';
}

export function normalizeProcessCode(value: unknown): string | null {
  const s = String(value ?? '').trim();
  if (!s) return null;
  return SCHEDULE_PROCESSES.includes(s) ? s : null;
}

export function scheduleStatusCounts(list: { status?: unknown }[]): Record<ScheduleStatus, number> {
  const out: Record<ScheduleStatus, number> = { todo: 0, doing: 0, done: 0 };
  for (const s of list) out[normalizeScheduleStatus(s.status)] += 1;
  return out;
}

/* ───────────────────────── 달력 (KST · 일요일 시작) ───────────────────────── */

export const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export interface CalendarCell {
  /** 'YYYY-MM-DD' (앞뒤 달 칸도 실제 날짜) */
  ymd: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  /** 0 = 일요일 … 6 = 토요일 */
  weekday: number;
}

export interface MonthCalendar {
  month: string;
  /** 주 단위(각 주 = 칸 7개, 일요일 시작) — 그 달을 덮는 만큼만 (4~6주) */
  weeks: CalendarCell[][];
  daysInMonth: number;
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

export function monthKeyOf(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

/** 'YYYY-MM' → { year, month } | null */
export function parseMonthKey(month: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month ?? '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return { year, month: mo };
}

/** 'YYYY-MM' 의 이번 달 / 앞뒤 달 이동 */
export function shiftMonthKey(month: string, delta: number): string {
  const p = parseMonthKey(month);
  if (!p) return month;
  const idx = p.year * 12 + (p.month - 1) + delta;
  const y = Math.floor(idx / 12);
  const m = ((idx % 12) + 12) % 12 + 1;
  return monthKeyOf(y, m);
}

/** '2026년 12월' */
export function monthTitle(month: string): string {
  const p = parseMonthKey(month);
  if (!p) return month;
  return `${p.year}년 ${p.month}월`;
}

/** 오늘의 달 'YYYY-MM' (KST) */
export function kstTodayMonth(now: number = Date.now()): string {
  return kstTodayYmd(now).slice(0, 7);
}

/** 'YYYY-MM' 달력 — 일요일 시작 · 그 달을 덮는 주 수(4~6주) */
export function buildMonthCalendar(month: string, todayYmd: string = kstTodayYmd()): MonthCalendar {
  const p = parseMonthKey(month);
  if (!p) return { month, weeks: [], daysInMonth: 0 };
  const { year, month: mo } = p;
  const firstWeekday = new Date(Date.UTC(year, mo - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, mo, 0)).getUTCDate();
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const weeks: CalendarCell[][] = [];
  let week: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayNum = i - firstWeekday + 1;
    const d = new Date(Date.UTC(year, mo - 1, dayNum));
    const ymd = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    const cell: CalendarCell = {
      ymd,
      day: d.getUTCDate(),
      inMonth: d.getUTCMonth() === mo - 1 && d.getUTCFullYear() === year,
      isToday: ymd === todayYmd,
      weekday: d.getUTCDay(),
    };
    week.push(cell);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  return { month, weeks, daysInMonth };
}

/* ───────────────────────── 일정 ↔ 날짜 ───────────────────────── */

/** 이 일정이 그 날(ymd)에 걸치는지 — 시작일 ≤ ymd ≤ (종료일 || 시작일) */
export function scheduleOccursOn(schedule: Pick<SiteSchedule, 'work_date' | 'end_date'>, ymd: string): boolean {
  const w = schedule.work_date;
  if (!w) return false;
  const e = schedule.end_date || w;
  return w <= ymd && ymd <= e;
}

/** 그 날 걸친 일정 목록 (여러 날 일정은 기간 내 모든 날에 나온다) */
export function schedulesOnDate<T extends Pick<SiteSchedule, 'work_date' | 'end_date'>>(list: T[], ymd: string): T[] {
  return list.filter((s) => scheduleOccursOn(s, ymd));
}

/** 'YYYY-MM' 에 걸친 일정인지 — 시작일이 그 달이거나, 기간이 그 달을 지나거나, 종료일이 그 달 */
export function scheduleTouchesMonth(schedule: Pick<SiteSchedule, 'work_date' | 'end_date'>, month: string): boolean {
  const w = schedule.work_date;
  if (!w) return false;
  const e = schedule.end_date || w;
  return w.slice(0, 7) <= month && e.slice(0, 7) >= month;
}

export function filterSchedulesByMonth<T extends Pick<SiteSchedule, 'work_date' | 'end_date'>>(list: T[], month: string): T[] {
  return list.filter((s) => scheduleTouchesMonth(s, month));
}

/** 달력 칸에 표시할 점/개수 — 날짜(ymd) → 그 날 걸친 일정 수 */
export function scheduleDayCounts<T extends Pick<SiteSchedule, 'work_date' | 'end_date'>>(list: T[], month: string): Record<string, number> {
  const cal = buildMonthCalendar(month, '');
  const out: Record<string, number> = {};
  const monthList = filterSchedulesByMonth(list, month);
  for (const week of cal.weeks) {
    for (const cell of week) {
      if (!cell.inMonth) continue;
      const n = monthList.filter((s) => scheduleOccursOn(s, cell.ymd)).length;
      if (n > 0) out[cell.ymd] = n;
    }
  }
  return out;
}

/** '12.29' · '12.29 ~ 12.31' — 하루면 시작일만 */
export function formatScheduleRange(schedule: Pick<SiteSchedule, 'work_date' | 'end_date'>): string {
  const s = formatSiteDay(schedule.work_date);
  const e = formatSiteDay(schedule.end_date);
  if (!s) return '날짜 미정';
  if (e && e !== s) return `${s} ~ ${e}`;
  return s;
}

/** 날짜 한 줄 — '2026-12-29 (화)' */
export function formatYmdWithWeekday(ymd: string): string {
  const d = parseYmdDay(ymd);
  if (d === null) return ymd;
  const wd = new Date(d * 86400000).getUTCDay();
  return `${ymd} (${WEEKDAY_LABELS[wd]})`;
}

/** 'YYYY-MM-DD' 에 days 더하기 (순수 함수) */
export function addDaysYmd(ymd: string, days: number): string {
  const d = parseYmdDay(ymd);
  if (d === null) return ymd;
  const dt = new Date((d + days) * 86400000);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * 공정 21종 기본 일정 미리보기 — 시작일부터 공사 순서대로 기본 일수만큼 이어 배치.
 * 서버 preset: 'auto21' 과 같은 계산 (앱에서는 미리보기 · 시트 안내에 쓴다).
 */
export function buildPresetPreview(startYmd: string): { process_code: string; title: string; work_date: string; end_date: string }[] {
  const out: { process_code: string; title: string; work_date: string; end_date: string }[] = [];
  let cursor = startYmd;
  for (const item of SCHEDULE_PROCESS_TEMPLATE) {
    const end = addDaysYmd(cursor, Math.max(0, item.days - 1));
    out.push({
      process_code: item.name,
      title: item.name,
      work_date: cursor,
      end_date: item.days > 1 ? end : '',
    });
    cursor = addDaysYmd(cursor, Math.max(1, item.days));
  }
  return out;
}

/** 미리보기의 마지막 날 — '2027-02-02' */
export function presetEndYmd(startYmd: string): string {
  const list = buildPresetPreview(startYmd);
  const last = list[list.length - 1];
  if (!last) return startYmd;
  return last.end_date || last.work_date;
}

/* ───────────────────────── 일정 폼 ───────────────────────── */

export interface ScheduleFormValues {
  title: string;
  processCode: string | null;
  workDate: string;
  endDate: string;
  assigneeName: string;
  memo: string;
  status: ScheduleStatus;
}

export const EMPTY_SCHEDULE_FORM: ScheduleFormValues = {
  title: '',
  processCode: null,
  workDate: '',
  endDate: '',
  assigneeName: '',
  memo: '',
  status: 'todo',
};

export function scheduleFormFromSchedule(s: SiteSchedule): ScheduleFormValues {
  return {
    title: s.title ?? '',
    processCode: normalizeProcessCode(s.process_code),
    workDate: s.work_date ?? '',
    endDate: s.end_date ?? '',
    assigneeName: s.assignee_name ?? '',
    memo: s.memo ?? '',
    status: normalizeScheduleStatus(s.status),
  };
}

export interface ScheduleFormPayload {
  title: string;
  process_code: string | null;
  work_date: string;
  end_date: string;
  assignee_name: string;
  memo: string;
  status: ScheduleStatus;
}

export interface ScheduleFormResult {
  ok: boolean;
  error: string | null;
  payload: ScheduleFormPayload | null;
}

/** 일정 폼 검증 — 서버 규칙과 같은 범위 (제목 1~60 · 날짜 필수 · 종료일 ≥ 시작일 · 담당자 30 · 메모 500) */
export function validateScheduleForm(form: ScheduleFormValues, todayYmd: string = kstTodayYmd()): ScheduleFormResult {
  const processCode = normalizeProcessCode(form.processCode);
  const title = String(form.title ?? '').trim() || processCode || '';
  if (!title) return { ok: false, error: '제목을 입력하거나 공정을 골라 주세요.', payload: null };
  if (title.length > SCHEDULE_TITLE_MAX) {
    return { ok: false, error: `제목은 ${SCHEDULE_TITLE_MAX}자 이하로 입력해 주세요.`, payload: null };
  }
  const start = normalizeSiteDateInput(form.workDate, todayYmd);
  if (!start.ok || !start.value) {
    return { ok: false, error: start.error ?? '날짜를 입력해 주세요.', payload: null };
  }
  const end = normalizeSiteDateInput(form.endDate, todayYmd);
  if (!end.ok) return { ok: false, error: end.error, payload: null };
  if (end.value && end.value < start.value) {
    return { ok: false, error: '종료일이 시작일보다 빠를 수 없어요.', payload: null };
  }
  const assignee = String(form.assigneeName ?? '').trim();
  if (assignee.length > SCHEDULE_ASSIGNEE_MAX) {
    return { ok: false, error: `담당자는 ${SCHEDULE_ASSIGNEE_MAX}자 이하로 입력해 주세요.`, payload: null };
  }
  const memo = String(form.memo ?? '').trim();
  if (memo.length > SCHEDULE_MEMO_MAX) {
    return { ok: false, error: `메모는 ${SCHEDULE_MEMO_MAX}자 이하로 입력해 주세요.`, payload: null };
  }
  return {
    ok: true,
    error: null,
    payload: {
      title,
      process_code: processCode,
      work_date: start.value,
      end_date: end.value,
      assignee_name: assignee,
      memo,
      status: normalizeScheduleStatus(form.status),
    },
  };
}

/** 내 달력 화면용 — 월 응답에서 날짜별로 묶인 목록 (이미 days 가 오지만 없으면 schedules 로 다시 묶는다) */
export function normalizeMyCalendarDays(res: { days?: Record<string, MyCalendarSchedule[]>; schedules?: MyCalendarSchedule[] } | null | undefined): Record<string, MyCalendarSchedule[]> {
  if (res && res.days && typeof res.days === 'object') return res.days;
  const out: Record<string, MyCalendarSchedule[]> = {};
  for (const s of res?.schedules ?? []) {
    const key = s.work_date || '';
    if (!out[key]) out[key] = [];
    out[key].push(s);
  }
  return out;
}
