/**
 * 일당·정산 계산기 — 날짜별 품(공수) 합산 순수 로직 (UI·저장소와 분리)
 *
 *  · 작업 기록은 'YYYY-MM-DD 날짜 + 품(공수)' 한 줄(PayEntry)의 목록이다.
 *  · 같은 날짜에 여러 줄을 넣을 수 있다. (예: 오전 1품 + 오후 0.5품)
 *  · 날마다 노무비 = 일당 × 그날 품 합계 × 인원
 *  · 총 노무비 = 날마다 노무비의 합 (= 일당 × 총 품 합계 × 인원)
 *  · 정산 방식: 세전 그대로 / 3.3% 공제 / VAT +10% (기존 PayTool 계산 그대로)
 *
 *  tests/payCalc.test.mjs 에서 node --experimental-strip-types 로 바로 읽는다.
 *  → react-native · expo 등 런타임 의존성을 import 하지 않는다.
 */

export type TaxMode = 'none' | '33' | 'vat';

export type PayEntry = {
  /** 줄 식별자 — 삭제할 때 쓴다 */
  id: string;
  /** 작업 날짜 'YYYY-MM-DD' (기기 로컬 날짜) */
  date: string;
  /** 그날의 품(공수) — 0.5, 1, 1.5 … */
  gongsu: number;
};

export type PayInputs = {
  /** 일당 (원) */
  rate: number;
  /** 인원 (명) */
  people: number;
  /** 식대 / 경비 (원) */
  meal: number;
  taxMode: TaxMode;
};

/** 날짜 한 칸에 합산한 결과 */
export type PayDaySummary = {
  date: string;
  /** 그날 품 합계 */
  gongsu: number;
  /** 그날 노무비 = 일당 × 그날 품 × 인원 */
  labor: number;
  /** 그날 줄 수 */
  count: number;
};

export type PaySummary = {
  /** 모든 날짜의 품 합계 */
  totalGongsu: number;
  /** 기록이 있는 날짜 수 */
  dayCount: number;
  /** 줄 수 */
  entryCount: number;
  /** 날짜 오름차순 합산 */
  byDate: PayDaySummary[];
  /** 총 노무비 (원) */
  labor: number;
  /** 식대 / 경비 (원) */
  meal: number;
  /** 세금 조정 금액 (원, 항상 0 이상) — '33'이면 공제, 'vat'면 추가 */
  tax: number;
  /** 최종 지급·청구 금액 (원) */
  total: number;
  /** 결과 상자 제목 */
  label: string;
  /** 세금 조정 한 줄 값: '0원' / '-12,345원' / '+12,345원' */
  taxText: string;
  /** 세금 조정 설명 */
  taxNote: string;
};

/** 품 선택 칩 — 누르면 그 날짜로 한 줄이 추가된다 */
export const PAY_GONGSU_OPTIONS = [0.5, 1, 1.5, 2, 2.5, 3] as const;

/** 저장해 둘 입력 기본값 */
export const PAY_DEFAULT_STATE: PayFormState = {
  rate: '320000',
  people: '1',
  meal: '0',
  taxMode: 'none',
  entries: [],
};

/** 기기에 남기는 값 (앱을 꺼도 유지) */
export type PayFormState = {
  rate: string;
  people: string;
  meal: string;
  taxMode: TaxMode;
  entries: PayEntry[];
};

/** AsyncStorage 키 — 기존 도구 저장 키(laim:tool-guides:v1 등)와 같은 이름 규칙 */
export const PAY_STORAGE_KEY = 'laim:tool-pay:v1';

/** 저장할 수 있는 최대 줄 수 (깨진 값·폭주 방어) */
export const PAY_MAX_ENTRIES = 200;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

/** 1원 미만이 나오지 않게 반올림 */
function wonRound(n: number): number {
  return Math.round(n);
}

/** 품 합계 부동소수 오차 정리 (0.1 + 0.2 → 0.30000000000000004) */
function roundGongsu(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 1234567 → '1,234,567' (Hermes Intl 없이도 동작 — domain/format.ts 와 같은 방식) */
function comma(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function wonText(n: number): string {
  return `${comma(n)}원`;
}

/* ───────────── 날짜 ───────────── */

/** Date → 'YYYY-MM-DD' (기기 로컬 날짜 기준) */
export function payDateKey(d: Date): string {
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 오늘 날짜 키 */
export function todayPayDateKey(now: Date = new Date()): string {
  return payDateKey(now);
}

/** 'YYYY-MM-DD' → Date (없는 날짜면 null: 2026-02-31 등) */
export function payDateFromKey(key: string): Date | null {
  if (!DATE_KEY_RE.test(key)) return null;
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

/** 날짜 키를 deltaDays 만큼 이동 (예전·다음 날) */
export function shiftPayDate(key: string, deltaDays: number): string {
  const base = payDateFromKey(key) ?? new Date();
  base.setDate(base.getDate() + deltaDays);
  return payDateKey(base);
}

/** '2026-12-26' → '12/26 (토)' */
export function formatPayDate(key: string): string {
  const d = payDateFromKey(key);
  if (!d) return key;
  return `${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS[d.getDay()]})`;
}

/** 오늘이면 '오늘', 어제면 '어제', 그 밖에는 null */
export function payDateRelative(key: string, todayKey: string = todayPayDateKey()): '오늘' | '어제' | null {
  if (key === todayKey) return '오늘';
  if (key === shiftPayDate(todayKey, -1)) return '어제';
  return null;
}

/** '12/26 (토) · 오늘' / '12/25 (금) · 어제' / '12/23 (수)' */
export function formatPayDateWithRelative(key: string, todayKey: string = todayPayDateKey()): string {
  const rel = payDateRelative(key, todayKey);
  return rel ? `${formatPayDate(key)} · ${rel}` : formatPayDate(key);
}

/** 품 숫자 표시: 1 → '1', 1.5 → '1.5' */
export function formatGongsu(n: number): string {
  return String(roundGongsu(n));
}

/* ───────────── 줄 추가·삭제 ───────────── */

/** 줄 식별자 만들기 (Date.now + 순번 → 겹치지 않게) */
export function makePayEntryId(now: number = Date.now(), seq: number = 0): string {
  return `p${now.toString(36)}-${seq.toString(36)}`;
}

/** 날짜·품이 올바를 때만 한 줄을 맨 뒤에 추가한다 */
export function addPayEntry(entries: PayEntry[], date: string, gongsu: number, id: string): PayEntry[] {
  if (!payDateFromKey(date)) return entries;
  if (!Number.isFinite(gongsu) || gongsu <= 0 || gongsu > 24) return entries;
  return [...entries, { id, date, gongsu: roundGongsu(gongsu) }];
}

/** id 로 한 줄 삭제 */
export function removePayEntry(entries: PayEntry[], id: string): PayEntry[] {
  return entries.filter((e) => e.id !== id);
}

/** 화면 표시 순서 — 날짜 오름차순, 같은 날짜는 넣은 순서 그대로 */
export function sortPayEntries(entries: PayEntry[]): PayEntry[] {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      if (a.e.date < b.e.date) return -1;
      if (a.e.date > b.e.date) return 1;
      return a.i - b.i;
    })
    .map((x) => x.e);
}

/** 그날 품·인원·일당으로 한 줄 노무비: 일당 × 품 × 인원 */
export function entryLabor(rate: number, people: number, gongsu: number): number {
  return wonRound(Math.max(0, rate) * Math.max(1, people) * gongsu);
}

/* ───────────── 합산 ───────────── */

/**
 * 날짜별로 품을 모아 합산한 합계를 계산한다.
 *  · 날마다 노무비 = 일당 × 그날 품 합계 × 인원
 *  · 총 노무비 = 날마다 노무비 합
 *  · 식대/경비를 더하고 정산 방식(그대로 / 3.3% 공제 / VAT +10%)을 적용
 */
export function summarizePay(inputs: PayInputs, entries: PayEntry[]): PaySummary {
  const rate = Math.max(0, Number.isFinite(inputs.rate) ? inputs.rate : 0);
  const people = Math.max(1, Number.isFinite(inputs.people) ? inputs.people : 1);
  const meal = Math.max(0, Number.isFinite(inputs.meal) ? inputs.meal : 0);

  // 날짜별 품 합계 (날짜 오름차순)
  const totals = new Map<string, { gongsu: number; count: number }>();
  let validCount = 0;
  for (const e of entries) {
    if (!payDateFromKey(e.date)) continue;
    if (!Number.isFinite(e.gongsu) || e.gongsu <= 0) continue;
    const prev = totals.get(e.date) ?? { gongsu: 0, count: 0 };
    prev.gongsu += e.gongsu;
    prev.count += 1;
    totals.set(e.date, prev);
    validCount += 1;
  }

  const dates = [...totals.keys()].sort();
  const byDate: PayDaySummary[] = dates.map((date) => {
    const t = totals.get(date)!;
    const gongsu = roundGongsu(t.gongsu);
    return { date, gongsu, labor: entryLabor(rate, people, gongsu), count: t.count };
  });

  const totalGongsu = roundGongsu(byDate.reduce((s, d) => s + d.gongsu, 0));
  const labor = wonRound(rate * totalGongsu * people);
  const sub = labor + meal;

  if (inputs.taxMode === '33') {
    const tax = Math.round(labor * 0.033);
    return {
      totalGongsu,
      dayCount: byDate.length,
      entryCount: validCount,
      byDate,
      labor,
      meal,
      tax,
      total: wonRound(sub - tax),
      label: '실수령액 (3.3% 공제)',
      taxText: `-${wonText(tax)}`,
      taxNote: '소득세 3% + 지방세 0.3%',
    };
  }
  if (inputs.taxMode === 'vat') {
    const tax = Math.round(sub * 0.1);
    return {
      totalGongsu,
      dayCount: byDate.length,
      entryCount: validCount,
      byDate,
      labor,
      meal,
      tax,
      total: wonRound(sub + tax),
      label: '청구 금액 (VAT 포함)',
      taxText: `+${wonText(tax)}`,
      taxNote: '부가가치세 10%',
    };
  }
  return {
    totalGongsu,
    dayCount: byDate.length,
    entryCount: validCount,
    byDate,
    labor,
    meal,
    tax: 0,
    total: wonRound(sub),
    label: '최종 지급 금액',
    taxText: '0원',
    taxNote: '세금 조정 없음',
  };
}

/* ───────────── 저장 ───────────── */

export function serializePayState(state: PayFormState): string {
  return JSON.stringify({
    v: 1,
    rate: state.rate,
    people: state.people,
    meal: state.meal,
    taxMode: state.taxMode,
    entries: state.entries.map((e) => ({ id: e.id, date: e.date, gongsu: e.gongsu })),
  });
}

function cleanInputText(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const t = v.trim();
  if (t.length > 12 || !/^[0-9.]*$/.test(t)) return fallback;
  return t;
}

/**
 * 저장된 문자열을 안전하게 해석한다.
 *  · 없거나 깨진 값이면 null (기본값으로 시작)
 *  · 날짜·품이 이상한 줄은 버리고, id 가 겹치면 새 id 를 붙인다
 */
export function parsePayState(raw: string | null | undefined): PayFormState | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;

  const entries: PayEntry[] = [];
  const seen = new Set<string>();
  const list = Array.isArray(obj.entries) ? obj.entries : [];
  for (let i = 0; i < list.length && entries.length < PAY_MAX_ENTRIES; i++) {
    const it = list[i];
    if (!it || typeof it !== 'object') continue;
    const rec = it as Record<string, unknown>;
    const date = typeof rec.date === 'string' ? rec.date : '';
    if (!payDateFromKey(date)) continue;
    const gongsu = Number(rec.gongsu);
    if (!Number.isFinite(gongsu) || gongsu <= 0 || gongsu > 24) continue;
    let id = typeof rec.id === 'string' && rec.id ? rec.id : `saved-${i}`;
    if (seen.has(id)) id = `${id}-${i}`;
    seen.add(id);
    entries.push({ id, date, gongsu: roundGongsu(gongsu) });
  }

  const taxMode: TaxMode = obj.taxMode === '33' || obj.taxMode === 'vat' ? obj.taxMode : 'none';

  return {
    rate: cleanInputText(obj.rate, PAY_DEFAULT_STATE.rate),
    people: cleanInputText(obj.people, PAY_DEFAULT_STATE.people),
    meal: cleanInputText(obj.meal, PAY_DEFAULT_STATE.meal),
    taxMode,
    entries,
  };
}
