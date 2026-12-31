/**
 * 47번 「사진 속 자재 개수 카운터」 — 사진 위를 눌러 품목별 개수를 세는 사람 카운터의 순수 도메인
 *
 *  · AI 비전 자동 인식은 서버에 범용 카운트 엔드포인트가 없어 넣지 않았다(보고 참조).
 *    대신 사람이 직접 눌러 세는 카운터로 완성: 품목 추가 · 사진 위 탭 점 찍기 · +/- · 저장 목록 · 이름 수정.
 *  · 기록(CounterRecord) = 제목 · 사진(data URL) · 품목 목록(이름·색) · 점 목록(사진 위 좌표 또는 손으로 더한 빈 점).
 *  · 점(Mark)의 x·y 는 0~1 정규화 좌표. x·y 가 null 이면 사진에 찍지 않은 '손으로 더한 개수'다.
 *  · React Native 를 쓰지 않아 node 테스트(tests/materialCounter.test.mjs)로 검증한다.
 */

export const COUNTER_STORE_KEY = 'laim:material-counters:v1';
export const COUNTER_MAX_RECORDS = 12;
export const COUNTER_ITEMS_MAX = 20;
export const COUNTER_NAME_MAX = 24;
export const COUNTER_NOTE_MAX = 200;
export const COUNTER_MARKS_MAX = 400;

/** 품목 색 — 사진 위 점·품목 칩에 쓴다(사진 위라 테마와 무관한 고정 색) */
export const COUNTER_ITEM_COLORS: readonly string[] = [
  '#3BA7FF',
  '#FFC93C',
  '#FF7A7A',
  '#8B7CFF',
  '#3EE0A5',
  '#FF9A5B',
  '#C08CFF',
  '#5AD1FF',
];

export type CounterMark = {
  id: string;
  itemId: string;
  /** 사진 위 좌표 0~1 (null = 손으로 더한 빈 점) */
  x: number | null;
  y: number | null;
  createdAt: number;
};

export type CounterItem = {
  id: string;
  name: string;
  color: string;
};

export type CounterRecord = {
  id: string;
  title: string;
  createdAt: number;
  /** null = 사진 없이 개수만 세기 */
  photoUri: string | null;
  photoWidth: number;
  photoHeight: number;
  items: CounterItem[];
  marks: CounterMark[];
  note: string;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatCounterTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function defaultCounterTitle(ts: number): string {
  return `자재 세기 ${formatCounterTime(ts)}`.slice(0, 40);
}

export function makeCounterId(prefix: string, now: number = Date.now(), seq: number = 0): string {
  const rand = Math.floor(Math.random() * 0xffffff).toString(36);
  return `${prefix}-${Math.max(0, Math.floor(now)).toString(36)}-${seq.toString(36)}-${rand}`;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
}

export function createCounterRecord(input?: {
  now?: number;
  id?: string;
  title?: string;
  photoUri?: string | null;
  photoWidth?: number;
  photoHeight?: number;
}): CounterRecord {
  const now = input?.now ?? Date.now();
  return {
    id: input?.id ?? makeCounterId('cnt', now),
    title: (input?.title ?? defaultCounterTitle(now)).slice(0, 40),
    createdAt: now,
    photoUri: input?.photoUri ?? null,
    photoWidth: Math.max(1, Math.round(input?.photoWidth ?? 1000)),
    photoHeight: Math.max(1, Math.round(input?.photoHeight ?? 750)),
    items: [],
    marks: [],
    note: '',
  };
}

export function normalizeCounterName(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, COUNTER_NAME_MAX);
}

/** 품목 추가 — 이름이 비면 "품목 N" 으로. 20개를 넘으면 그대로 돌려준다 */
export function addCounterItem(record: CounterRecord, name?: string): CounterRecord {
  if (record.items.length >= COUNTER_ITEMS_MAX) return record;
  const n = record.items.length + 1;
  const label = normalizeCounterName(name) || `품목 ${n}`;
  const item: CounterItem = {
    id: makeCounterId('it', Date.now(), n),
    name: label,
    color: COUNTER_ITEM_COLORS[record.items.length % COUNTER_ITEM_COLORS.length],
  };
  return { ...record, items: [...record.items, item] };
}

/** 품목 이름 바꾸기 */
export function renameCounterItem(record: CounterRecord, itemId: string, name: string): CounterRecord {
  const label = normalizeCounterName(name);
  if (!label) return record;
  return { ...record, items: record.items.map((it) => (it.id === itemId ? { ...it, name: label } : it)) };
}

/** 품목 삭제 — 그 품목으로 찍은 점도 함께 지운다 */
export function removeCounterItem(record: CounterRecord, itemId: string): CounterRecord {
  return {
    ...record,
    items: record.items.filter((it) => it.id !== itemId),
    marks: record.marks.filter((m) => m.itemId !== itemId),
  };
}

/** 사진 위에 점 하나 — 좌표를 0~1 로 자른다 */
export function addCounterMark(record: CounterRecord, itemId: string, point: { x: number; y: number }): CounterRecord {
  if (!record.items.some((it) => it.id === itemId)) return record;
  if (record.marks.length >= COUNTER_MARKS_MAX) return record;
  const mark: CounterMark = {
    id: makeCounterId('mk', Date.now(), record.marks.length),
    itemId,
    x: clamp01(point.x),
    y: clamp01(point.y),
    createdAt: Date.now(),
  };
  return { ...record, marks: [...record.marks, mark] };
}

/** 손으로 +1 — 사진에 찍지 않은 점을 하나 더한다 (나중에 -로 되돌린다) */
export function addManualMark(record: CounterRecord, itemId: string): CounterRecord {
  if (!record.items.some((it) => it.id === itemId)) return record;
  if (record.marks.length >= COUNTER_MARKS_MAX) return record;
  const mark: CounterMark = {
    id: makeCounterId('mk', Date.now(), record.marks.length),
    itemId,
    x: null,
    y: null,
    createdAt: Date.now(),
  };
  return { ...record, marks: [...record.marks, mark] };
}

/** 손으로 -1 — 그 품목의 마지막 점 하나를 지운다 (찍은 점이면 사진에서도 지워진다) */
export function removeLastMark(record: CounterRecord, itemId: string): CounterRecord {
  let idx = -1;
  for (let i = record.marks.length - 1; i >= 0; i--) {
    if (record.marks[i].itemId === itemId) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return record;
  return { ...record, marks: record.marks.filter((_, i) => i !== idx) };
}

export function clearItemMarks(record: CounterRecord, itemId: string): CounterRecord {
  return { ...record, marks: record.marks.filter((m) => m.itemId !== itemId) };
}

/** 품목별 개수 — 사진에 찍은 점 + 손으로 더한 점 */
export function counterItemCounts(record: Pick<CounterRecord, 'items' | 'marks'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of record.items) out[it.id] = 0;
  for (const m of record.marks) {
    if (out[m.itemId] !== undefined) out[m.itemId] += 1;
  }
  return out;
}

export function counterTotal(record: Pick<CounterRecord, 'marks'>): number {
  return record.marks.length;
}

/** 품목별 손으로 더한 빈 점 개수 */
export function manualCounts(record: Pick<CounterRecord, 'items' | 'marks'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of record.items) out[it.id] = 0;
  for (const m of record.marks) {
    if (m.x === null && out[m.itemId] !== undefined) out[m.itemId] += 1;
  }
  return out;
}

/** 사진에 찍힌 점의 순번 — 품목마다 찍힌 점끼리 1,2,3… (손으로 더한 점은 번호를 매기지 않는다) */
export function placedMarkNumbers(record: Pick<CounterRecord, 'marks'>): Record<string, number> {
  const out: Record<string, number> = {};
  const seq: Record<string, number> = {};
  for (const m of record.marks) {
    if (m.x === null || m.y === null) continue;
    seq[m.itemId] = (seq[m.itemId] ?? 0) + 1;
    out[m.id] = seq[m.itemId];
  }
  return out;
}

/** 복사·공유용 요약 글 */
export function counterSummary(record: CounterRecord): string {
  const lines: string[] = [`[라임 자재 개수 카운터] ${record.title}`];
  lines.push(`기록: ${formatCounterTime(record.createdAt)}`);
  const total = counterTotal(record);
  lines.push(`총 ${total}개 · 품목 ${record.items.length}가지`);
  if (record.items.length === 0) {
    lines.push('품목 없음');
  } else {
    const counts = counterItemCounts(record);
    const manual = manualCounts(record);
    record.items.forEach((it, i) => {
      const manualNote = manual[it.id] > 0 ? ` (사진에 찍은 ${counts[it.id] - manual[it.id]} + 손으로 ${manual[it.id]})` : '';
      lines.push(`${i + 1}. ${it.name} — ${counts[it.id]}개${manualNote}`);
    });
  }
  if (record.note.trim()) lines.push(`메모: ${record.note.trim()}`);
  lines.push('※ 사람이 직접 누른 개수입니다. 발주 전 한 번 더 확인하세요.');
  return lines.join('\n');
}

/* ───── 저장 문자열 ───── */

function finiteNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function normalizeItem(v: unknown, index: number): CounterItem | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  const name = normalizeCounterName(o.name) || `품목 ${index + 1}`;
  const color = typeof o.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(o.color) ? o.color : COUNTER_ITEM_COLORS[index % COUNTER_ITEM_COLORS.length];
  return { id: o.id, name, color };
}

function normalizeMark(v: unknown, validItems: Set<string>): CounterMark | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  if (typeof o.itemId !== 'string' || !validItems.has(o.itemId)) return null;
  const x = finiteNum(o.x);
  const y = finiteNum(o.y);
  const placed = x !== null && y !== null;
  return {
    id: o.id,
    itemId: o.itemId,
    x: placed ? clamp01(x) : null,
    y: placed ? clamp01(y) : null,
    createdAt: finiteNum(o.createdAt) ?? 0,
  };
}

function normalizeRecord(v: unknown): CounterRecord | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  const createdAt = finiteNum(o.createdAt);
  if (createdAt === null) return null;
  const items: CounterItem[] = [];
  if (Array.isArray(o.items)) {
    for (let i = 0; i < o.items.length && items.length < COUNTER_ITEMS_MAX; i++) {
      const it = normalizeItem(o.items[i], i);
      if (it) items.push(it);
    }
  }
  const valid = new Set(items.map((it) => it.id));
  const marks: CounterMark[] = [];
  if (Array.isArray(o.marks)) {
    for (const raw of o.marks) {
      if (marks.length >= COUNTER_MARKS_MAX) break;
      const m = normalizeMark(raw, valid);
      if (m) marks.push(m);
    }
  }
  const photoUri = typeof o.photoUri === 'string' && o.photoUri ? o.photoUri : null;
  return {
    id: o.id,
    title: (typeof o.title === 'string' && o.title.trim() ? o.title.trim() : defaultCounterTitle(createdAt)).slice(0, 40),
    createdAt,
    photoUri,
    photoWidth: Math.max(1, Math.round(finiteNum(o.photoWidth) ?? 1000)),
    photoHeight: Math.max(1, Math.round(finiteNum(o.photoHeight) ?? 750)),
    items,
    marks,
    note: typeof o.note === 'string' ? o.note.slice(0, COUNTER_NOTE_MAX) : '',
  };
}

export function sortCounterRecords(list: readonly CounterRecord[]): CounterRecord[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt);
}

export function parseCounterRecords(raw: string | null | undefined): CounterRecord[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: CounterRecord[] = [];
    for (const raw2 of parsed) {
      const rec = normalizeRecord(raw2);
      if (rec) out.push(rec);
    }
    return sortCounterRecords(out).slice(0, COUNTER_MAX_RECORDS);
  } catch {
    return [];
  }
}

export function serializeCounterRecords(list: readonly CounterRecord[]): string {
  return JSON.stringify(sortCounterRecords(list).slice(0, COUNTER_MAX_RECORDS));
}

export function upsertCounterRecord(list: readonly CounterRecord[], rec: CounterRecord): CounterRecord[] {
  return sortCounterRecords([rec, ...list.filter((r) => r.id !== rec.id)]).slice(0, COUNTER_MAX_RECORDS);
}

export function removeCounterRecord(list: readonly CounterRecord[], id: string): CounterRecord[] {
  return list.filter((r) => r.id !== id);
}
