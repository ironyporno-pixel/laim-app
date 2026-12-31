/**
 * 「3D 라이다」 저장 목록 — 순수 도메인 (2026-12-31 · 빌드 30)
 *
 *  · 「3D로 보기」 뷰어에서 [저장] 을 누르면 이 기기의 앱 문서 폴더(`${documentDirectory}laim-3d-saved/`)에
 *    USDZ 사본(+썸네일 JPEG)을 두고, 목록(요약·이름·크기·현장 연결)은 AsyncStorage `laim:lidar3d:saved:v1` 에 남긴다.
 *  · 「3D 라이다」 도구 화면 아래쪽 목록에 쌓여 다시 「3D로 보기」로 열 수 있다.
 *  · 저장할 때 「내 현장」(현장 노트 sites)을 하나 또는 여러 개 체크하면 이 항목의 siteIds 에 기억되고,
 *    현장 상세(/site/[id])에서도 그 3D 를 「3D로 보기」로 열 수 있다 (기기 로컬 연결 — 서버 업로드 없음).
 *      ※ 현장 노트 서버(site_splats)는 GPU splat job_id 전용이고 USDZ 원본은 서버(D1/R2)에 올리지 않는다.
 *        USDZ 는 수 MB~수십 MB 라 D1 조각 보관은 용량·요금 부담이 크고 R2 는 비활성이라, 기기 로컬에 둔다.
 *  · 여러 개가 쌓여도 용량이 무한정 늘지 않게 SAVED_3D_MAX_ITEMS(30개)를 넘으면 오래된 것부터 정리한다
 *    (정리된 항목의 파일은 저장소 어댑터가 지운다). 목록 화면에서 개별 삭제·전체 용량 표시도 한다.
 *
 *  ※ React Native 의존 없음 → node 테스트(tests/lidar3dSaved.test.mjs)
 */
import { formatOnDevice3dSize } from './walkScan.ts';

/** 앱 문서 폴더 안 저장 폴더 이름 — `${documentDirectory}laim-3d-saved/` */
export const SAVED_3D_DIR = 'laim-3d-saved';
/** 목록 인덱스 AsyncStorage 키 */
export const SAVED_3D_INDEX_KEY = 'laim:lidar3d:saved:v1';
/** 최대 보관 개수 — 넘으면 오래된 것부터 정리(파일도 삭제) */
export const SAVED_3D_MAX_ITEMS = 30;
/** 이름 길이 상한 */
export const SAVED_3D_NAME_MAX = 60;

const KST_OFFSET_MS = 9 * 3600 * 1000;

/** 빌드 31: 스캔 시작 카메라 자세 [px, py, pz, fx, fy, fz] — ARKit 월드 미터 · f = 보는 방향 */
export type StartPose6 = [number, number, number, number, number, number];

export interface Saved3dScan {
  /** 's3d-<시각>-<난수>' */
  id: string;
  /** 목록에 보이는 이름 — 기본 '3D 라이다 스캔 · 12.31 02:10' */
  name: string;
  /** 저장한 시각 (ms) */
  createdAt: number;
  /** 앱 문서 폴더의 USDZ 사본 file:// 주소 */
  usdzUri: string;
  /** 썸네일 JPEG file:// 주소 (없으면 null) */
  thumbnailUri: string | null;
  bytes: number;
  /** [가로, 높이, 깊이] m — 없으면 null */
  sizeM: [number, number, number] | null;
  /** 빌드 31: 1인칭 로드뷰 시작 자세 [px,py,pz, fx,fy,fz] — 빌드 30에서 저장한 항목은 null (모델 가운데에서 시작) */
  startPose: StartPose6 | null;
  triangles: number | null;
  vertices: number | null;
  frames: number | null;
  durationMs: number | null;
  /** 결과 카드 요약 한 줄 (onDevice3dSummary) */
  summary: string;
  /** 연결한 현장 노트 현장 id 들 (0개~여러 개) */
  siteIds: string[];
  /** 연결한 현장 이름들 (siteIds 와 같은 순서) */
  siteTitles: string[];
}

/* ───────────────────────── 날짜 · 이름 · 표기 ───────────────────────── */

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** KST 'MM.DD HH:MM' — 저장 시각 표기 */
export function formatSaved3dWhen(ms: number): string {
  if (!Number.isFinite(Number(ms)) || Number(ms) <= 0) return '';
  const d = new Date(Number(ms) + KST_OFFSET_MS);
  return `${pad2(d.getUTCMonth() + 1)}.${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** 기본 이름 — '3D 라이다 스캔 · 12.31 02:10' */
export function defaultSaved3dName(createdAt: number = Date.now()): string {
  const when = formatSaved3dWhen(createdAt);
  return when ? `3D 라이다 스캔 · ${when}` : '3D 라이다 스캔';
}

/** 새 저장 id — 시각 + 난수 4자리 (겹치지 않게) */
export function makeSaved3dId(now: number = Date.now(), rand: number = Math.random()): string {
  const r = Math.floor(Math.max(0, Math.min(0.999999, rand)) * 36 ** 4);
  const suffix = r.toString(36).padStart(4, '0');
  return `s3d-${Math.floor(now)}-${suffix}`;
}

/** 파일 이름에 쓸 수 있게 id 정리 — 영문·숫자·- 만 */
export function saved3dFileSafeId(id: string): string {
  return String(id ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'scan';
}

/** 바이트 표기 — '1.2MB' · '840KB' */
export function formatSaved3dBytes(bytes: number | null | undefined): string {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b <= 0) return '0KB';
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)}MB`;
  if (b >= 1024) return `${Math.round(b / 1024)}KB`;
  return `${Math.floor(b)}B`;
}

/** 치수 한 줄 — '4.0 × 5.4 × 3.0m' · 마지막 값이 1m 미만이면 이미 cm 라 'm' 를 안 붙인다 (값이 없으면 '') */
export function formatSaved3dSizeLine(sizeM: [number, number, number] | null | undefined): string {
  if (!Array.isArray(sizeM) || sizeM.length !== 3) return '';
  const dims = sizeM.map(Number);
  if (!dims.every((v) => Number.isFinite(v) && v > 0) || Math.max(...dims) <= 0.01) return '';
  const last = dims[2] < 1 ? formatOnDevice3dSize(dims[2]) : `${formatOnDevice3dSize(dims[2])}m`;
  return `${formatOnDevice3dSize(dims[0])} × ${formatOnDevice3dSize(dims[1])} × ${last}`;
}

/** 삼각형 수 표기 — 32000 → '3.2만', 860 → '860' */
export function formatSaved3dTriangles(triangles: number | null | undefined): string {
  const t = Number(triangles);
  if (!Number.isFinite(t) || t <= 0) return '';
  return t >= 10000 ? `${(t / 10000).toFixed(1)}만` : `${Math.round(t)}`;
}

/** 목록 둘째 줄 — '12.31 02:10 · 4.0 × 5.4 × 3.0m · 3.2만 삼각형 · 1.2MB' */
export function saved3dMetaLine(item: Pick<Saved3dScan, 'createdAt' | 'sizeM' | 'triangles' | 'bytes'>): string {
  const parts: string[] = [];
  const when = formatSaved3dWhen(item.createdAt);
  if (when) parts.push(when);
  const size = formatSaved3dSizeLine(item.sizeM);
  if (size) parts.push(size);
  const tri = Number(item.triangles);
  if (Number.isFinite(tri) && tri > 0) parts.push(`${formatSaved3dTriangles(tri)} 삼각형`);
  const bytes = Number(item.bytes);
  if (Number.isFinite(bytes) && bytes > 0) parts.push(formatSaved3dBytes(bytes));
  return parts.join(' · ');
}

/** 연결한 현장 이름 줄 — '잠실주택 · 충인동' (없으면 '') */
export function saved3dSitesLine(item: Pick<Saved3dScan, 'siteTitles'>): string {
  const titles = Array.isArray(item.siteTitles) ? item.siteTitles.map((s) => String(s ?? '').trim()).filter(Boolean) : [];
  return titles.join(' · ');
}

/* ───────────────────────── 목록 조작 ───────────────────────── */

function normalizeSizeM(value: unknown): [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const dims = value.map(Number);
  if (!dims.every((v) => Number.isFinite(v) && v >= 0)) return null;
  if (Math.max(...dims) <= 0) return null;
  return [dims[0], dims[1], dims[2]];
}

/** 시작 자세 6개 숫자 정리 — 모양이 어긋나거나 방향이 0 벡터면 null */
export function normalizeStartPose(value: unknown): StartPose6 | null {
  if (!Array.isArray(value) || value.length !== 6) return null;
  const nums = value.map(Number);
  if (!nums.every((v) => Number.isFinite(v))) return null;
  if (nums[3] === 0 && nums[4] === 0 && nums[5] === 0) return null;
  return [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
}

/** 시작 자세 → 네이티브 뷰어 startPose prop 문자열 "px,py,pz,fx,fy,fz" (없으면 undefined) */
export function formatStartPoseProp(pose: unknown): string | undefined {
  const p = normalizeStartPose(pose);
  if (!p) return undefined;
  return p.map((v) => Number(v.toFixed(4))).join(',');
}

function normNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normStringList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    const s = String(v ?? '').trim();
    if (s && !out.includes(s)) out.push(s.slice(0, max));
  }
  return out;
}

/** 저장 항목 하나 정리 — 모양이 어긋나면 null (usdzUri·id 가 없으면 버린다) */
export function normalizeSaved3dScan(raw: unknown): Saved3dScan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim() : '';
  const usdzUri = typeof r.usdzUri === 'string' ? r.usdzUri.trim() : '';
  if (!id || !usdzUri) return null;
  const createdAt = Number(r.createdAt);
  const created = Number.isFinite(createdAt) && createdAt > 0 ? createdAt : 0;
  const siteIds = normStringList(r.siteIds, 64);
  const rawTitles = Array.isArray(r.siteTitles) ? r.siteTitles : [];
  const siteTitles = siteIds.map((_, i) => String((rawTitles as unknown[])[i] ?? '').trim().slice(0, SAVED_3D_NAME_MAX));
  const name = (typeof r.name === 'string' ? r.name.trim() : '').slice(0, SAVED_3D_NAME_MAX) || defaultSaved3dName(created || Date.now());
  return {
    id,
    name,
    createdAt: created,
    usdzUri,
    thumbnailUri: typeof r.thumbnailUri === 'string' && r.thumbnailUri.trim() ? r.thumbnailUri.trim() : null,
    bytes: normNumber(r.bytes) ?? 0,
    sizeM: normalizeSizeM(r.sizeM),
    startPose: normalizeStartPose(r.startPose),
    triangles: normNumber(r.triangles),
    vertices: normNumber(r.vertices),
    frames: normNumber(r.frames),
    durationMs: normNumber(r.durationMs),
    summary: typeof r.summary === 'string' ? r.summary : '',
    siteIds,
    siteTitles,
  };
}

/** 최신순 정렬 (createdAt 내림차순, 같으면 id 사전순) */
export function sortSaved3dScans(list: Saved3dScan[]): Saved3dScan[] {
  return [...list].sort((a, b) => (b.createdAt - a.createdAt) || b.id.localeCompare(a.id));
}

/** AsyncStorage 에 저장한 문자열 → 목록 (`{ v:1, items:[…] }`) */
export function parseSaved3dList(raw: string | null): Saved3dScan[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : [];
    const out: Saved3dScan[] = [];
    const seen = new Set<string>();
    for (const it of items) {
      const norm = normalizeSaved3dScan(it);
      if (!norm || seen.has(norm.id)) continue;
      seen.add(norm.id);
      out.push(norm);
    }
    return sortSaved3dScans(out);
  } catch {
    return [];
  }
}

/** 목록 → 저장 문자열 */
export function serializeSaved3dList(list: Saved3dScan[]): string {
  return JSON.stringify({ v: 1, items: sortSaved3dScans(list) });
}

/** 같은 id 가 있으면 바꿔 끼우고 없으면 맨 앞에 — 최신순 유지 */
export function upsertSaved3dScan(list: Saved3dScan[], item: Saved3dScan): Saved3dScan[] {
  const rest = list.filter((x) => x.id !== item.id);
  return sortSaved3dScans([item, ...rest]);
}

/** id 하나 삭제 */
export function removeSaved3dScan(list: Saved3dScan[], id: string): { list: Saved3dScan[]; removed: Saved3dScan | null } {
  const removed = list.find((x) => x.id === id) ?? null;
  return { list: list.filter((x) => x.id !== id), removed };
}

/**
 * 최대 개수 넘은 오래된 항목 정리 — 최신순 상위 max 개만 남기고 나머지는 dropped 로 돌려준다.
 *  (저장소 어댑터가 dropped 의 파일을 지운다 — 조용히 목록에서만 사라지지 않게)
 */
export function pruneSaved3dScans(
  list: Saved3dScan[],
  max: number = SAVED_3D_MAX_ITEMS,
): { list: Saved3dScan[]; dropped: Saved3dScan[] } {
  const limit = Math.max(1, Math.floor(max));
  const sorted = sortSaved3dScans(list);
  if (sorted.length <= limit) return { list: sorted, dropped: [] };
  return { list: sorted.slice(0, limit), dropped: sorted.slice(limit) };
}

/** 이 현장에 연결된 저장 3D (최신순) */
export function saved3dScansForSite(list: Saved3dScan[], siteId: string): Saved3dScan[] {
  const id = String(siteId ?? '').trim();
  if (!id) return [];
  return sortSaved3dScans(list.filter((x) => x.siteIds.includes(id)));
}

/** 현장 선택 바꾸기 — 선택한 현장만 남기고, id 와 이름 순서를 맞춘다 */
export function setSaved3dSites(item: Saved3dScan, sites: { id: string; title: string }[]): Saved3dScan {
  const ids: string[] = [];
  const titles: string[] = [];
  for (const s of sites) {
    const id = String(s?.id ?? '').trim();
    if (!id || ids.includes(id)) continue;
    ids.push(id);
    titles.push(String(s?.title ?? '').trim().slice(0, SAVED_3D_NAME_MAX));
  }
  return { ...item, siteIds: ids, siteTitles: titles };
}

/** 목록 전체 용량 (bytes) */
export function saved3dTotalBytes(list: Pick<Saved3dScan, 'bytes'>[]): number {
  return list.reduce((sum, it) => sum + (Number(it.bytes) > 0 ? Number(it.bytes) : 0), 0);
}

/** 목록 머리말 — '저장된 3D 3개 · 14.2MB' */
export function saved3dListHeading(list: Pick<Saved3dScan, 'bytes'>[]): string {
  return `저장된 3D ${list.length}개 · ${formatSaved3dBytes(saved3dTotalBytes(list))}`;
}

/** 현장 이름 하나 다듬기 (새 현장 간단 만들기 입력칸) — 공백 정리, 60자 상한 */
export function sanitizeNewSiteName(input: string): string {
  return String(input ?? '').replace(/\s+/g, ' ').trim().slice(0, SAVED_3D_NAME_MAX);
}

/** 3D 뷰어(SceneKit)가 못 연 이유 → 사용자 안내 문구 (Walk3DViewer onState.reason) */
export function viewer3dErrorText(reason: string | null | undefined): string {
  switch (reason) {
    case 'file_missing':
      return '3D 파일을 찾지 못했어요. 다시 만들거나 다시 저장해 주세요.';
    case 'not_usdz':
    case 'bad_url':
      return '3D 파일 주소가 올바르지 않아요.';
    case 'no_geometry':
      return '3D 파일에 보여 줄 면이 없어요.';
    case 'unsupported':
      return '3D로 보기는 새 빌드(30)에서 열려요.';
    default:
      return '3D를 열지 못했어요. 한 번 더 시도해 주세요.';
  }
}
