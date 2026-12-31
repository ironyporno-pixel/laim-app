/**
 * 8번 「배관·전선 지도」 — 가벽을 덮기 전 벽 사진 위에 배관(물)·전선(전기) 경로를 긋고 메모를 남기는 순수 도메인
 *
 *  · 사진 위 좌표는 0~1 로 정규화(NormPoint) — 화면 크기가 바뀌어도 같은 자리에 그려진다.
 *  · 선 하나(PipeLine) = 종류(급수·배수·전선·통신·가스) + 점 목록 + 한 줄 메모.
 *  · 기록(PipeMapRecord) = 사진(data URL) + 제목 + 선 목록 + 벽 메모. AsyncStorage `laim:pipe-maps:v1` 에 JSON 으로.
 *  · 같은 자리에서 카메라로 겹쳐 보기(고스트)는 화면(PipeMapTool)이 이 기록의 선·사진을 그대로 그린다.
 *  · React Native 를 쓰지 않아 node 테스트(tests/pipeMap.test.mjs)로 검증한다.
 */

export const PIPE_MAP_STORE_KEY = 'laim:pipe-maps:v1';
/** 보관하는 최대 지도 수 — 넘치면 오래된 것부터 버린다 */
export const PIPE_MAP_MAX_RECORDS = 16;
/** 선 하나의 최대 점 수 */
export const PIPE_LINE_MAX_POINTS = 80;
/** 메모 최대 글자 수 */
export const PIPE_MEMO_MAX = 200;

export const PIPE_KINDS = [
  { id: 'water', label: '급수', short: '급수', color: '#3BA7FF' },
  { id: 'drain', label: '배수', short: '배수', color: '#8B7CFF' },
  { id: 'elec', label: '전선', short: '전선', color: '#FFC93C' },
  { id: 'comm', label: '통신', short: '통신', color: '#C08CFF' },
  { id: 'gas', label: '가스', short: '가스', color: '#FF8A5B' },
] as const;

export type PipeKindId = (typeof PIPE_KINDS)[number]['id'];

export function isPipeKind(v: unknown): v is PipeKindId {
  return typeof v === 'string' && PIPE_KINDS.some((k) => k.id === v);
}

export function pipeKindInfo(id: unknown) {
  return PIPE_KINDS.find((k) => k.id === id) ?? PIPE_KINDS[0];
}

export type NormPoint = { x: number; y: number };

export type PipeLine = {
  id: string;
  kind: PipeKindId;
  points: NormPoint[];
  memo: string;
};

export type PipeMapRecord = {
  id: string;
  title: string;
  createdAt: number;
  /** 벽 사진 (JPEG data URL) */
  photoUri: string;
  photoWidth: number;
  photoHeight: number;
  lines: PipeLine[];
  /** 벽 전체 메모 */
  note: string;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "12/31 09:30" — 기기 시간대 */
export function formatPipeMapTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 기본 제목 — "벽 지도 12/31 09:30" */
export function defaultPipeMapTitle(ts: number): string {
  return `벽 지도 ${formatPipeMapTime(ts)}`.slice(0, 40);
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
}

/** 사진 위 좌표를 0~1 로 자른다 (소수 넷째 자리) */
export function normalizePoint(p: NormPoint): NormPoint {
  return { x: clamp01(p.x), y: clamp01(p.y) };
}

export function makePipeMapId(now: number = Date.now()): string {
  const rand = Math.floor(Math.random() * 0xffffff).toString(36);
  return `pm-${Math.max(0, Math.floor(now)).toString(36)}-${rand}`;
}

export function makeLineId(seq: number = 0): string {
  const rand = Math.floor(Math.random() * 0xffff).toString(36);
  return `ln-${Math.max(0, Math.floor(seq)).toString(36)}-${rand}`;
}

/** 빈 지도 하나 — 사진을 고른 직후 */
export function createPipeMap(input: {
  now?: number;
  title?: string;
  photoUri: string;
  photoWidth?: number;
  photoHeight?: number;
  id?: string;
}): PipeMapRecord {
  const now = input.now ?? Date.now();
  return {
    id: input.id ?? makePipeMapId(now),
    title: (input.title ?? defaultPipeMapTitle(now)).slice(0, 40),
    createdAt: now,
    photoUri: input.photoUri,
    photoWidth: Math.max(1, Math.round(input.photoWidth ?? 1000)),
    photoHeight: Math.max(1, Math.round(input.photoHeight ?? 750)),
    lines: [],
    note: '',
  };
}

/** 새 선 — 아직 점이 없다 */
export function makeLine(kind: PipeKindId = 'water', id?: string): PipeLine {
  return { id: id ?? makeLineId(Date.now()), kind, points: [], memo: '' };
}

/** 선에 점 하나를 더한다 (같은 자리 연속 탭은 무시, 최대 PIPE_LINE_MAX_POINTS) */
export function appendPoint(line: PipeLine, p: NormPoint): PipeLine {
  const pt = normalizePoint(p);
  const last = line.points[line.points.length - 1];
  if (last && Math.abs(last.x - pt.x) < 0.004 && Math.abs(last.y - pt.y) < 0.004) return line;
  if (line.points.length >= PIPE_LINE_MAX_POINTS) return line;
  return { ...line, points: [...line.points.map((q) => ({ ...q })), pt] };
}

/** 마지막 점 하나를 되돌린다 */
export function undoPoint(line: PipeLine): PipeLine {
  if (line.points.length === 0) return line;
  return { ...line, points: line.points.slice(0, -1) };
}

export function setLineKind(line: PipeLine, kind: PipeKindId): PipeLine {
  return { ...line, kind };
}

export function setLineMemo(line: PipeLine, memo: string): PipeLine {
  return { ...line, memo: String(memo ?? '').slice(0, PIPE_MEMO_MAX) };
}

/** 지도 안에서 선 하나를 바꾼 새 지도 (없으면 그대로) */
export function replaceLine(map: PipeMapRecord, line: PipeLine): PipeMapRecord {
  const exists = map.lines.some((l) => l.id === line.id);
  return {
    ...map,
    lines: exists ? map.lines.map((l) => (l.id === line.id ? line : l)) : [...map.lines, line],
  };
}

export function removeLine(map: PipeMapRecord, lineId: string): PipeMapRecord {
  return { ...map, lines: map.lines.filter((l) => l.id !== lineId) };
}

/** 점이 0개인 선은 저장에서 뺀다 (그리다 만 선 정리) */
export function cleanLines(lines: readonly PipeLine[]): PipeLine[] {
  return lines
    .filter((l) => l.points.length > 0)
    .map((l) => ({ ...l, points: l.points.map((p) => normalizePoint(p)), memo: String(l.memo ?? '').slice(0, PIPE_MEMO_MAX) }));
}

/** 종류별 선 개수 — 요약·배지용 */
export function pipeKindCounts(lines: readonly PipeLine[]): Record<PipeKindId, number> {
  const out: Record<PipeKindId, number> = { water: 0, drain: 0, elec: 0, comm: 0, gas: 0 };
  for (const l of lines) {
    if (l.points.length === 0) continue;
    out[l.kind] = (out[l.kind] ?? 0) + 1;
  }
  return out;
}

/** 복사 · 공유용 글 요약 */
export function pipeMapSummary(map: PipeMapRecord): string {
  const lines: string[] = [`[라임 배관·전선 지도] ${map.title}`];
  lines.push(`기록: ${formatPipeMapTime(map.createdAt)}`);
  if (map.note.trim()) lines.push(`벽 메모: ${map.note.trim()}`);
  const usable = cleanLines(map.lines);
  if (usable.length === 0) {
    lines.push('그은 경로 없음');
    return lines.join('\n');
  }
  const counts = pipeKindCounts(usable);
  const countText = PIPE_KINDS.filter((k) => counts[k.id] > 0)
    .map((k) => `${k.label} ${counts[k.id]}`)
    .join(' · ');
  lines.push(`경로 ${usable.length}개 (${countText})`);
  usable.forEach((l, i) => {
    const k = pipeKindInfo(l.kind);
    const memo = l.memo.trim() ? ` — ${l.memo.trim()}` : '';
    lines.push(`${i + 1}. [${k.label}] 점 ${l.points.length}개${memo}`);
  });
  lines.push('※ 휴대폰 사진 위에 직접 그린 참고 지도입니다. 타공·철거 전 배관·전선 탐지기로 확인하세요.');
  return lines.join('\n');
}

/* ───── 저장 문자열 ───── */

function finiteNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function normalizeLine(v: unknown): PipeLine | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  if (!Array.isArray(o.points)) return null;
  const points: NormPoint[] = [];
  for (const raw of o.points) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    const x = finiteNum(p.x);
    const y = finiteNum(p.y);
    if (x === null || y === null) continue;
    points.push(normalizePoint({ x, y }));
  }
  if (points.length === 0) return null;
  return {
    id: o.id,
    kind: isPipeKind(o.kind) ? o.kind : 'water',
    points: points.slice(0, PIPE_LINE_MAX_POINTS),
    memo: typeof o.memo === 'string' ? o.memo.slice(0, PIPE_MEMO_MAX) : '',
  };
}

function normalizeRecord(v: unknown): PipeMapRecord | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  if (typeof o.photoUri !== 'string' || !o.photoUri) return null;
  const createdAt = finiteNum(o.createdAt);
  if (createdAt === null) return null;
  const lines: PipeLine[] = [];
  if (Array.isArray(o.lines)) {
    for (const raw of o.lines) {
      const l = normalizeLine(raw);
      if (l) lines.push(l);
    }
  }
  return {
    id: o.id,
    title: (typeof o.title === 'string' && o.title.trim() ? o.title.trim() : defaultPipeMapTitle(createdAt)).slice(0, 40),
    createdAt,
    photoUri: o.photoUri,
    photoWidth: Math.max(1, Math.round(finiteNum(o.photoWidth) ?? 1000)),
    photoHeight: Math.max(1, Math.round(finiteNum(o.photoHeight) ?? 750)),
    lines,
    note: typeof o.note === 'string' ? o.note.slice(0, PIPE_MEMO_MAX) : '',
  };
}

/** 최신순 */
export function sortPipeMaps(list: readonly PipeMapRecord[]): PipeMapRecord[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt);
}

export function parsePipeMaps(raw: string | null | undefined): PipeMapRecord[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: PipeMapRecord[] = [];
    for (const item of parsed) {
      const rec = normalizeRecord(item);
      if (rec) out.push(rec);
    }
    return sortPipeMaps(out).slice(0, PIPE_MAP_MAX_RECORDS);
  } catch {
    return [];
  }
}

export function serializePipeMaps(list: readonly PipeMapRecord[]): string {
  return JSON.stringify(sortPipeMaps(list).slice(0, PIPE_MAP_MAX_RECORDS));
}

/** 같은 id 는 바꾸고 새 id 는 맨 앞에 — 최신순 최대 개수 */
export function upsertPipeMap(list: readonly PipeMapRecord[], record: PipeMapRecord): PipeMapRecord[] {
  const rest = list.filter((r) => r.id !== record.id);
  return sortPipeMaps([record, ...rest]).slice(0, PIPE_MAP_MAX_RECORDS);
}

export function removePipeMapRecord(list: readonly PipeMapRecord[], id: string): PipeMapRecord[] {
  return list.filter((r) => r.id !== id);
}
