/**
 * 9번 「하자 검수 한 손 모드」 — 사진 한 장 + 한마디(음성/글)로 하자 항목을 찍고
 * 공정별로 자동 정리된 하자표(번호·위치·내용·조치 여부)를 만드는 순수 도메인
 *
 *  · 검수 하나(DefectInspection) = 제목 · 현장명(선택) · 항목 목록.
 *  · 항목(DefectItem) = 번호 · 공정(라임 공정 21종+기타) · 위치 · 내용 · 사진(data URL) · 조치 여부(fixed).
 *  · 공정별 묶기(groupByProcess)는 공사 순서(라임 공정 21종)대로 정렬한다.
 *  · 요약 글(defectSummary)은 복사·공유용 하자표 텍스트.
 *  · React Native 를 쓰지 않아 node 테스트(tests/defectCheck.test.mjs)로 검증한다.
 */
import { SCHEDULE_PROCESSES } from './schedules.ts';

export const DEFECT_STORE_KEY = 'laim:defect-inspections:v1';
export const DEFECT_MAX_INSPECTIONS = 12;
export const DEFECT_DESC_MAX = 200;
export const DEFECT_LOCATION_MAX = 60;
export const DEFECT_TITLE_MAX = 40;

/** 하자 공정 목록 — 라임 공정 21종 + 기타 */
export const DEFECT_PROCESSES: readonly string[] = [...SCHEDULE_PROCESSES, '기타'];
export const DEFECT_DEFAULT_PROCESS = '기타';

export function normalizeDefectProcess(v: unknown): string {
  const s = String(v ?? '').trim();
  return DEFECT_PROCESSES.includes(s) ? s : DEFECT_DEFAULT_PROCESS;
}

export type DefectItem = {
  id: string;
  /** 하자 번호 — 1부터 차례대로 */
  no: number;
  process: string;
  location: string;
  description: string;
  /** 하자 사진 (JPEG data URL, 없으면 null) */
  photoUri: string | null;
  /** 조치 여부 */
  fixed: boolean;
  createdAt: number;
};

export type DefectInspection = {
  id: string;
  title: string;
  /** 현장명 (선택, 비어 있어도 됨) */
  siteName: string;
  createdAt: number;
  items: DefectItem[];
};

const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatDefectTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function defaultDefectTitle(ts: number): string {
  const d = new Date(ts);
  return `하자 검수 ${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`.slice(0, DEFECT_TITLE_MAX);
}

export function makeDefectInspectionId(now: number = Date.now()): string {
  const rand = Math.floor(Math.random() * 0xffffff).toString(36);
  return `df-${Math.max(0, Math.floor(now)).toString(36)}-${rand}`;
}

export function makeDefectItemId(now: number = Date.now(), seq: number = 0): string {
  const rand = Math.floor(Math.random() * 0xffff).toString(36);
  return `di-${Math.max(0, Math.floor(now)).toString(36)}-${seq.toString(36)}-${rand}`;
}

export function createDefectInspection(input?: { now?: number; title?: string; siteName?: string; id?: string }): DefectInspection {
  const now = input?.now ?? Date.now();
  return {
    id: input?.id ?? makeDefectInspectionId(now),
    title: (input?.title ?? defaultDefectTitle(now)).slice(0, DEFECT_TITLE_MAX),
    siteName: String(input?.siteName ?? '').trim().slice(0, 60),
    createdAt: now,
    items: [],
  };
}

/** 다음 하자 번호 — 기존 최대 번호 + 1 */
export function nextDefectNo(items: readonly DefectItem[]): number {
  return items.reduce((m, it) => Math.max(m, it.no), 0) + 1;
}

/** 하자 항목 추가 — 번호를 붙여 목록에 더한다 (내용이 비면 그대로 돌려준다) */
export function addDefect(
  inspection: DefectInspection,
  input: {
    process?: string;
    location?: string;
    description?: string;
    photoUri?: string | null;
    now?: number;
    id?: string;
  },
): DefectInspection {
  const description = String(input.description ?? '').trim().slice(0, DEFECT_DESC_MAX);
  if (!description) return inspection;
  const now = input.now ?? Date.now();
  const item: DefectItem = {
    id: input.id ?? makeDefectItemId(now, inspection.items.length),
    no: nextDefectNo(inspection.items),
    process: normalizeDefectProcess(input.process),
    location: String(input.location ?? '').trim().slice(0, DEFECT_LOCATION_MAX),
    description,
    photoUri: input.photoUri ? String(input.photoUri) : null,
    fixed: false,
    createdAt: now,
  };
  return { ...inspection, items: [...inspection.items, item] };
}

export function toggleDefectFixed(inspection: DefectInspection, id: string): DefectInspection {
  return {
    ...inspection,
    items: inspection.items.map((it) => (it.id === id ? { ...it, fixed: !it.fixed } : it)),
  };
}

export function updateDefect(
  inspection: DefectInspection,
  id: string,
  patch: Partial<Pick<DefectItem, 'process' | 'location' | 'description' | 'fixed' | 'photoUri'>>,
): DefectInspection {
  return {
    ...inspection,
    items: inspection.items.map((it) => {
      if (it.id !== id) return it;
      return {
        ...it,
        ...(patch.process !== undefined ? { process: normalizeDefectProcess(patch.process) } : null),
        ...(patch.location !== undefined ? { location: String(patch.location).trim().slice(0, DEFECT_LOCATION_MAX) } : null),
        ...(patch.description !== undefined ? { description: String(patch.description).trim().slice(0, DEFECT_DESC_MAX) } : null),
        ...(patch.fixed !== undefined ? { fixed: !!patch.fixed } : null),
        ...(patch.photoUri !== undefined ? { photoUri: patch.photoUri || null } : null),
      };
    }),
  };
}

/** 하자 항목 삭제 — 남은 항목 번호를 1부터 다시 매긴다 */
export function removeDefect(inspection: DefectInspection, id: string): DefectInspection {
  const rest = inspection.items.filter((it) => it.id !== id).sort((a, b) => a.no - b.no);
  return { ...inspection, items: rest.map((it, i) => ({ ...it, no: i + 1 })) };
}

export type DefectCounts = { total: number; fixed: number; open: number };

export function defectCounts(items: readonly DefectItem[]): DefectCounts {
  const total = items.length;
  const fixed = items.filter((it) => it.fixed).length;
  return { total, fixed, open: total - fixed };
}

export type DefectGroup = { process: string; items: DefectItem[] };

/** 공정별 묶음 — 라임 공정 21종 순서대로, 목록에 없는 공정은 뒤에 */
export function groupByProcess(items: readonly DefectItem[]): DefectGroup[] {
  const buckets = new Map<string, DefectItem[]>();
  for (const it of items) {
    const p = DEFECT_PROCESSES.includes(it.process) ? it.process : DEFECT_DEFAULT_PROCESS;
    if (!buckets.has(p)) buckets.set(p, []);
    buckets.get(p)!.push(it);
  }
  const order = (p: string) => {
    const i = DEFECT_PROCESSES.indexOf(p);
    return i < 0 ? 999 : i;
  };
  return [...buckets.entries()]
    .sort((a, b) => order(a[0]) - order(b[0]))
    .map(([process, list]) => ({ process, items: [...list].sort((a, b) => a.no - b.no) }));
}

/** 복사 · 공유용 하자표 글 */
export function defectSummary(inspection: DefectInspection): string {
  const lines: string[] = [`[라임 하자 검수표] ${inspection.title}`];
  if (inspection.siteName.trim()) lines.push(`현장: ${inspection.siteName.trim()}`);
  lines.push(`일시: ${formatDefectTime(inspection.createdAt)}`);
  const c = defectCounts(inspection.items);
  lines.push(`총 ${c.total}건 · 조치 완료 ${c.fixed} · 남음 ${c.open}`);
  if (c.total === 0) {
    lines.push('하자 없음');
    return lines.join('\n');
  }
  for (const g of groupByProcess(inspection.items)) {
    lines.push('');
    lines.push(`■ ${g.process}`);
    for (const it of g.items) {
      const loc = it.location.trim() ? `${it.location.trim()} — ` : '';
      lines.push(`${it.no}. ${loc}${it.description} [${it.fixed ? '조치 완료' : '남음'}]`);
    }
  }
  return lines.join('\n');
}

/* ───── 저장 문자열 ───── */

function finiteNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function normalizeItem(v: unknown): DefectItem | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  const description = typeof o.description === 'string' ? o.description.trim().slice(0, DEFECT_DESC_MAX) : '';
  if (!description) return null;
  const createdAt = finiteNum(o.createdAt) ?? 0;
  return {
    id: o.id,
    no: Math.max(1, Math.round(finiteNum(o.no) ?? 1)),
    process: normalizeDefectProcess(o.process),
    location: typeof o.location === 'string' ? o.location.trim().slice(0, DEFECT_LOCATION_MAX) : '',
    description,
    photoUri: typeof o.photoUri === 'string' && o.photoUri ? o.photoUri : null,
    fixed: o.fixed === true,
    createdAt,
  };
}

function normalizeInspection(v: unknown): DefectInspection | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return null;
  const createdAt = finiteNum(o.createdAt);
  if (createdAt === null) return null;
  const items: DefectItem[] = [];
  if (Array.isArray(o.items)) {
    for (const raw of o.items) {
      const it = normalizeItem(raw);
      if (it) items.push(it);
    }
  }
  // 번호는 1부터 차례대로 정리
  items.sort((a, b) => a.no - b.no);
  return {
    id: o.id,
    title: (typeof o.title === 'string' && o.title.trim() ? o.title.trim() : defaultDefectTitle(createdAt)).slice(0, DEFECT_TITLE_MAX),
    siteName: typeof o.siteName === 'string' ? o.siteName.trim().slice(0, 60) : '',
    createdAt,
    items: items.map((it, i) => ({ ...it, no: i + 1 })),
  };
}

export function sortDefectInspections(list: readonly DefectInspection[]): DefectInspection[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt);
}

export function parseDefectInspections(raw: string | null | undefined): DefectInspection[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: DefectInspection[] = [];
    for (const raw2 of parsed) {
      const rec = normalizeInspection(raw2);
      if (rec) out.push(rec);
    }
    return sortDefectInspections(out).slice(0, DEFECT_MAX_INSPECTIONS);
  } catch {
    return [];
  }
}

export function serializeDefectInspections(list: readonly DefectInspection[]): string {
  return JSON.stringify(sortDefectInspections(list).slice(0, DEFECT_MAX_INSPECTIONS));
}

export function upsertDefectInspection(list: readonly DefectInspection[], rec: DefectInspection): DefectInspection[] {
  return sortDefectInspections([rec, ...list.filter((r) => r.id !== rec.id)]).slice(0, DEFECT_MAX_INSPECTIONS);
}

export function removeDefectInspection(list: readonly DefectInspection[], id: string): DefectInspection[] {
  return list.filter((r) => r.id !== id);
}
