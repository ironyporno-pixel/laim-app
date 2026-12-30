/**
 * 3D 스캔 저장 목록 — 순수 함수 모음 (React Native 의존 없음)
 *
 *  · scanStorage.ts (AsyncStorage + expo-file-system 어댑터) 가 이 함수들을 써서 저장·복원한다.
 *  · 여기 있는 것은 전부 순수 함수라 node 테스트(tests/scanStore.test.mjs)로 검증한다.
 *
 * 저장 항목(StoredScan) = 스캔 하나를 다시 열어 2D 평면도·치수·물량/견적 연동·공유까지
 * 그대로 되살릴 수 있는 최소한의 값 묶음. JSON 원문(rawJson)은 용량이 커서 넣지 않고
 * USDZ·JSON 파일은 expo-file-system 으로 문서 폴더(laim-scans/)에 복사해 둔다.
 */

import { HEIGHT_SPREAD_WARN_M, PYEONG, heightSpread, type FloorPlanModel, type RoomPlanSummary } from './roomplan.ts';

export const SCAN_STORE_KEY = 'laim:scans:v1';
export const SCAN_STORE_VERSION = 1;
/** 최신순으로 이만큼만 보관한다 (넘치면 오래된 것부터 정리) */
export const SCAN_MAX_ITEMS = 40;
/** 스캔 하나에 붙일 수 있는 현장 사진 최대 장수 */
export const SCAN_MAX_PHOTOS = 12;
/** 스캔 설정(내보내기 방식 기억) 저장 키 */
export const SCAN_SETTINGS_KEY = 'laim:scans:settings:v1';

/** 스캔 내보내기 방식 — parametric: 도면용(깔끔한 화이트), model: 실제 질감(사진 느낌 · iOS 17+) */
export const EXPORT_MODES = ['parametric', 'model'] as const;
export type ScanExportMode = (typeof EXPORT_MODES)[number];

/** 현장 사진 종류 — photo: 일반 사진, pano: 아이폰 파노라마 · 360° 카메라 사진 */
export const SCAN_PHOTO_KINDS = ['photo', 'pano'] as const;
export type ScanPhotoKind = (typeof SCAN_PHOTO_KINDS)[number];

export type ScanPhoto = {
  id: string;
  /** 영구 폴더(laim-scans/) 복사본 주소 (복사 실패 시 원본 주소) */
  uri: string;
  kind: ScanPhotoKind;
  /** ISO 8601 */
  addedAt: string;
  width?: number;
  height?: number;
};

/** 층수 빠른 칩 — '' 는 '선택 안 함' */
export const FLOOR_TAGS = ['지하', '1층', '2층', '3층', '옥상', '계단실'] as const;
export type FloorTag = (typeof FLOOR_TAGS)[number];
export type ScanFloorValue = FloorTag | '';

/**
 * 원격 공유 링크 — 앱이 USDZ 를 라임 서버에 올려 받은 추측 불가능한 토큰 링크 (빌드 25)
 *  https://laim.co.kr/s/<32자리 hex> · 받는 사람은 로그인 없이 아이폰 사파리에서 AR로 본다.
 */
export type ScanShareLink = {
  token: string;
  /** https://laim.co.kr/s/<token> */
  url: string;
  /** ISO 8601 — 링크를 만든 때 */
  createdAt: string;
  /** 올린 USDZ 바이트 */
  bytes: number;
};

const SCAN_SHARE_TOKEN_RE = /^[0-9a-f]{32}$/;
const SCAN_SHARE_URL_RE = /^https:\/\/laim\.co\.kr\/s\/([0-9a-f]{32})$/;

/** 저장된 공유 링크 검증 — 형식이 맞으면 정리된 값, 아니면 null */
export function sanitizeScanShareLink(v: unknown): ScanShareLink | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const token = typeof o.token === 'string' ? o.token : '';
  if (!SCAN_SHARE_TOKEN_RE.test(token)) return null;
  const url = typeof o.url === 'string' && SCAN_SHARE_URL_RE.test(o.url) ? o.url : `https://laim.co.kr/s/${token}`;
  const bytes = typeof o.bytes === 'number' && Number.isFinite(o.bytes) && o.bytes > 0 ? Math.floor(o.bytes) : 0;
  const created = typeof o.createdAt === 'string' && Number.isFinite(Date.parse(o.createdAt)) ? o.createdAt : null;
  if (!created) return null;
  return { token, url, createdAt: created, bytes };
}

export type StoredScan = {
  id: string;
  /** ISO 8601 */
  createdAt: string;
  name: string;
  floorTag: ScanFloorValue;
  summary: RoomPlanSummary;
  plan: FloorPlanModel;
  /** 영구 폴더로 복사한(복사 실패 시 원본) 3D USDZ 주소 */
  scanUrl: string | null;
  /** 영구 폴더로 복사한(복사 실패 시 원본) 치수 JSON 주소 */
  jsonUrl: string | null;
  /** 원본 스캔 JSON 주소 — 같은 스캔을 두 번 저장하지 않도록 대조하는 키 */
  sourceJsonUrl?: string | null;
  /** USDZ·JSON 을 앱 문서 폴더(laim-scans/)로 복사해 두었는지 */
  filesPersisted?: boolean;
  /** 어느 내보내기 방식으로 찍었는지 (없는 예전 항목은 parametric) */
  mode?: ScanExportMode;
  /** 스캔에 붙인 현장 사진·파노라마 (최대 SCAN_MAX_PHOTOS 장) */
  photos?: ScanPhoto[];
  /** 원격 공유 링크(「링크 공유」로 만든 링크) — 없으면 아직 안 올림 */
  share?: ScanShareLink;
  /** JSON 원문 — 용량이 커서 저장할 때는 비워 둔다(파일로 보관) */
  rawJson?: string;
};

export type ScanSettings = { exportMode: ScanExportMode };

const pad2 = (n: number) => String(n).padStart(2, '0');
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 기본 이름 예: "스캔 12/26 11:40" (기기 현지 시각) */
export function formatScanName(date: Date): string {
  return `스캔 ${date.getMonth() + 1}/${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 목록 카드용 날짜·시각 예: "12/26 (토) 11:40" — 해가 다르면 "2025.12/26 (금) 09:05" */
export function formatScanDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const md = `${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS[d.getDay()]})`;
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (d.getFullYear() !== now.getFullYear()) return `${d.getFullYear()}.${md} ${hm}`;
  return `${md} ${hm}`;
}

export function makeScanId(
  date: Date = new Date(),
  rand: string = Math.random().toString(36).slice(2, 7),
): string {
  return `scan-${date.getTime().toString(36)}-${rand}`;
}

export function isFloorTag(v: unknown): v is FloorTag {
  return typeof v === 'string' && (FLOOR_TAGS as readonly string[]).includes(v);
}

/** 모르는 값·빈 값은 '' (선택 안 함) 으로 정리 */
export function sanitizeFloorTag(v: unknown): ScanFloorValue {
  return isFloorTag(v) ? v : '';
}

export function sanitizeExportMode(v: unknown): ScanExportMode {
  return v === 'model' ? 'model' : 'parametric';
}

export function sanitizePhotoKind(v: unknown): ScanPhotoKind {
  return v === 'pano' ? 'pano' : 'photo';
}

export function makePhotoId(
  date: Date = new Date(),
  rand: string = Math.random().toString(36).slice(2, 7),
): string {
  return `photo-${date.getTime().toString(36)}-${rand}`;
}

/** 목록 카드에 붙일 모드 태그: '도면' / '실제 질감' */
export function exportModeLabel(mode: unknown): string {
  return sanitizeExportMode(mode) === 'model' ? '실제 질감' : '도면';
}

export function serializeScanSettings(settings: ScanSettings): string {
  return JSON.stringify({ version: SCAN_STORE_VERSION, exportMode: sanitizeExportMode(settings.exportMode) });
}

export function deserializeScanSettings(raw: string | null | undefined): ScanSettings {
  if (!raw) return { exportMode: 'parametric' };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { exportMode: sanitizeExportMode((parsed as { exportMode?: unknown }).exportMode) };
    }
  } catch {
    // 깨진 설정은 기본값
  }
  return { exportMode: 'parametric' };
}

export type ScanRecordInput = {
  summary: RoomPlanSummary;
  plan: FloorPlanModel;
  scanUrl?: string | null;
  jsonUrl?: string | null;
  sourceJsonUrl?: string | null;
  filesPersisted?: boolean;
  rawJson?: string;
  createdAt?: Date | string;
  name?: string;
  floorTag?: string;
  id?: string;
  mode?: string;
  photos?: ScanPhoto[];
  share?: ScanShareLink;
};

/** 새 저장 항목을 만든다 — 이름을 비우면 "스캔 12/26 11:40" 기본 이름 */
export function createScanRecord(input: ScanRecordInput): StoredScan {
  const rawDate =
    input.createdAt instanceof Date
      ? input.createdAt
      : input.createdAt
        ? new Date(input.createdAt)
        : new Date();
  const date = Number.isNaN(rawDate.getTime()) ? new Date() : rawDate;
  const name = (input.name ?? '').trim() || formatScanName(date);
  const record: StoredScan = {
    id: input.id?.trim() || makeScanId(date),
    createdAt: date.toISOString(),
    name,
    floorTag: sanitizeFloorTag(input.floorTag),
    summary: input.summary,
    plan: input.plan,
    scanUrl: input.scanUrl ?? null,
    jsonUrl: input.jsonUrl ?? null,
    sourceJsonUrl: input.sourceJsonUrl ?? input.jsonUrl ?? null,
    filesPersisted: !!input.filesPersisted,
    mode: sanitizeExportMode(input.mode),
  };
  if (Array.isArray(input.photos) && input.photos.length > 0) {
    record.photos = input.photos.slice(0, SCAN_MAX_PHOTOS);
  }
  const share = sanitizeScanShareLink(input.share);
  if (share) record.share = share;
  if (typeof input.rawJson === 'string') record.rawJson = input.rawJson;
  return record;
}

/** 스캔 하나의 원격 공유 링크를 바꾼다 — null 이면 링크 끊기(share 제거) */
export function setScanShare(
  list: StoredScan[],
  id: string,
  share: ScanShareLink | null,
): { list: StoredScan[]; record: StoredScan | null } {
  let record: StoredScan | null = null;
  const next = list.map((s) => {
    if (s.id !== id) return s;
    const { share: _old, ...rest } = s;
    const clean = sanitizeScanShareLink(share);
    record = clean ? { ...rest, share: clean } : rest;
    return record;
  });
  return record ? { list: next, record } : { list, record: null };
}

/** 같은 스캔(같은 id 또는 같은 원본·복사 jsonUrl)이 목록에 이미 있는지 찾는다 */
export function findScanDuplicate(
  list: StoredScan[],
  probe: { id?: string; jsonUrl?: string | null; sourceJsonUrl?: string | null },
): StoredScan | null {
  const keys = new Set<string>();
  if (probe.id) keys.add(probe.id);
  if (probe.jsonUrl) keys.add(probe.jsonUrl);
  if (probe.sourceJsonUrl) keys.add(probe.sourceJsonUrl);
  if (keys.size === 0) return null;
  for (const s of list) {
    if (keys.has(s.id)) return s;
    if (s.jsonUrl && keys.has(s.jsonUrl)) return s;
    if (s.sourceJsonUrl && keys.has(s.sourceJsonUrl)) return s;
  }
  return null;
}

/** 최신순(createdAt 내림차순, 같으면 id 내림차순) */
export function sortScans(list: StoredScan[]): StoredScan[] {
  return [...list].sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    const na = Number.isFinite(ta) ? ta : 0;
    const nb = Number.isFinite(tb) ? tb : 0;
    if (nb !== na) return nb - na;
    return b.id.localeCompare(a.id);
  });
}

export type AddScanResult = {
  list: StoredScan[];
  added: boolean;
  /** 추가됐으면 새 항목, 중복이면 이미 있던 항목 */
  record: StoredScan;
  /** 최대 건수를 넘어 밀려난 오래된 항목 (파일 정리용) */
  evicted: StoredScan[];
};

/** 맨 위(최신)에 추가 + 중복 방지 + 최대 건수 제한 */
export function addScan(list: StoredScan[], record: StoredScan, max: number = SCAN_MAX_ITEMS): AddScanResult {
  const dup = findScanDuplicate(list, record);
  if (dup) return { list, added: false, record: dup, evicted: [] };
  const next = sortScans([record, ...list]);
  const limit = Math.max(1, Math.floor(max));
  return {
    list: next.slice(0, limit),
    added: true,
    record,
    evicted: next.slice(limit),
  };
}

/** 이름·층수 수정 — 이름을 비워 저장하면 기존 이름을 유지한다 */
export function updateScan(
  list: StoredScan[],
  id: string,
  patch: { name?: string; floorTag?: string },
): { list: StoredScan[]; record: StoredScan | null } {
  let updated: StoredScan | null = null;
  const next = list.map((s) => {
    if (s.id !== id) return s;
    const name = patch.name === undefined ? s.name : patch.name.trim() || s.name;
    const floorTag = patch.floorTag === undefined ? s.floorTag : sanitizeFloorTag(patch.floorTag);
    updated = { ...s, name, floorTag };
    return updated;
  });
  return updated ? { list: next, record: updated } : { list, record: null };
}

export function removeScan(
  list: StoredScan[],
  id: string,
): { list: StoredScan[]; removed: StoredScan | null } {
  const removed = list.find((s) => s.id === id) ?? null;
  if (!removed) return { list, removed: null };
  return { list: list.filter((s) => s.id !== id), removed };
}

/** 목록 카드 둘째 줄: "4.6평 · 15.1㎡ · 벽 4면 · 천장 2.40m" (높이 편차가 크면 중앙값을 천장고로) */
export function scanSpecPieces(summary: RoomPlanSummary): string[] {
  const parts: string[] = [];
  if (summary.floorSqm !== null) {
    parts.push(`${(summary.floorSqm / PYEONG).toFixed(1)}평`);
    parts.push(`${summary.floorEstimated ? '≈' : ''}${summary.floorSqm.toFixed(1)}㎡`);
  }
  parts.push(`벽 ${summary.walls.length}면`);
  if (summary.avgHeightM > 0) {
    const spread = heightSpread(summary);
    // 벽마다 높이가 크게 다르면 평균 대신 중앙값을 쓴다 (예전 저장 스캔도 walls 로 계산 가능)
    const heightM = spread && spread.spreadM >= HEIGHT_SPREAD_WARN_M ? spread.medianM : summary.avgHeightM;
    parts.push(`천장 ${heightM.toFixed(2)}m`);
  }
  return parts;
}

export function scanSpecLine(summary: RoomPlanSummary): string {
  return scanSpecPieces(summary).join(' · ');
}

/**
 * 목록 카드의 사진 수 문구 — '사진'과 숫자(와 360° 표시)를 줄바꿈하지 않는 공백(NBSP)으로 묶어
 * "사진"과 "1"이 서로 다른 줄로 쪼개지지 않게 한다. 예: "사진\u00a02\u00a0(360°)"
 */
export function scanPhotoSpec(photos: Pick<ScanPhoto, 'kind'>[] | undefined | null): string | null {
  const list = photos ?? [];
  if (list.length === 0) return null;
  const pano = list.some((p) => p.kind === 'pano');
  return `사진\u00a0${list.length}${pano ? '\u00a0(360°)' : ''}`;
}

/** 스캔에 현장 사진 추가 (같은 id·uri 는 중복 저장하지 않고, 최대 SCAN_MAX_PHOTOS 장) */
export function addScanPhoto(
  list: StoredScan[],
  scanId: string,
  photo: ScanPhoto,
  max: number = SCAN_MAX_PHOTOS,
): { list: StoredScan[]; record: StoredScan | null; added: boolean } {
  let record: StoredScan | null = null;
  let added = false;
  const next = list.map((s) => {
    if (s.id !== scanId) return s;
    const photos = s.photos ?? [];
    if (photos.some((p) => p.id === photo.id || p.uri === photo.uri) || photos.length >= Math.max(1, max)) {
      record = s;
      return s;
    }
    const updated: StoredScan = { ...s, photos: [...photos, photo] };
    record = updated;
    added = true;
    return updated;
  });
  return { list: added ? next : list, record, added };
}

/** 스캔에서 현장 사진 한 장을 뺀다 — 빠진 사진을 돌려주어 파일 정리에 쓴다 */
export function removeScanPhoto(
  list: StoredScan[],
  scanId: string,
  photoId: string,
): { list: StoredScan[]; record: StoredScan | null; removed: ScanPhoto | null } {
  let record: StoredScan | null = null;
  let removed: ScanPhoto | null = null;
  const next = list.map((s) => {
    if (s.id !== scanId) return s;
    const photos = s.photos ?? [];
    const hit = photos.find((p) => p.id === photoId) ?? null;
    if (!hit) {
      record = s;
      return s;
    }
    removed = hit;
    const updated: StoredScan = { ...s, photos: photos.filter((p) => p.id !== photoId) };
    record = updated;
    return updated;
  });
  return removed ? { list: next, record, removed } : { list, record, removed: null };
}

export type ScanStoreEnvelope = { version: number; scans: StoredScan[] };

export function serializeScans(list: StoredScan[], max: number = SCAN_MAX_ITEMS): string {
  const envelope: ScanStoreEnvelope = {
    version: SCAN_STORE_VERSION,
    scans: sortScans(list).slice(0, Math.max(1, Math.floor(max))),
  };
  return JSON.stringify(envelope);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isSummaryShape(v: unknown): v is RoomPlanSummary {
  if (!isObj(v)) return false;
  if (!(v.floorSqm === null || isFiniteNum(v.floorSqm))) return false;
  return (
    typeof v.floorEstimated === 'boolean' &&
    isFiniteNum(v.wallTotalSqm) &&
    isFiniteNum(v.openingAreaSqm) &&
    isFiniteNum(v.perimeterM) &&
    isFiniteNum(v.avgHeightM) &&
    Array.isArray(v.walls) &&
    Array.isArray(v.doors) &&
    Array.isArray(v.windows) &&
    Array.isArray(v.openings) &&
    isFiniteNum(v.objectCount) &&
    isFiniteNum(v.roomCount)
  );
}

function isPlanShape(v: unknown): v is FloorPlanModel {
  if (!isObj(v)) return false;
  return (
    Array.isArray(v.walls) &&
    Array.isArray(v.openings) &&
    Array.isArray(v.floorPolygons) &&
    isFiniteNum(v.minX) &&
    isFiniteNum(v.maxX) &&
    isFiniteNum(v.minZ) &&
    isFiniteNum(v.maxZ) &&
    isFiniteNum(v.roomCount)
  );
}

/** AsyncStorage 문자열 → 저장 목록. 깨진 항목은 버리고, 정렬·중복 제거·최대 건수 적용 */
export function deserializeScans(raw: string | null | undefined, max: number = SCAN_MAX_ITEMS): StoredScan[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const arr: unknown[] = Array.isArray(parsed)
    ? parsed
    : isObj(parsed) && Array.isArray(parsed.scans)
      ? parsed.scans
      : [];
  const out: StoredScan[] = [];
  for (const item of arr) {
    if (!isObj(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const createdAt = typeof item.createdAt === 'string' ? item.createdAt : '';
    const time = Date.parse(createdAt);
    if (!id || !Number.isFinite(time)) continue;
    if (!isSummaryShape(item.summary) || !isPlanShape(item.plan)) continue;

    const record: StoredScan = {
      id,
      createdAt: new Date(time).toISOString(),
      name: (typeof item.name === 'string' && item.name.trim()) || formatScanName(new Date(time)),
      floorTag: sanitizeFloorTag(item.floorTag),
      summary: item.summary,
      plan: item.plan,
      scanUrl: typeof item.scanUrl === 'string' && item.scanUrl ? item.scanUrl : null,
      jsonUrl: typeof item.jsonUrl === 'string' && item.jsonUrl ? item.jsonUrl : null,
      sourceJsonUrl:
        typeof item.sourceJsonUrl === 'string' && item.sourceJsonUrl ? item.sourceJsonUrl : null,
      filesPersisted: item.filesPersisted === true,
      mode: sanitizeExportMode(item.mode),
    };
    if (Array.isArray(item.photos)) {
      const photos: ScanPhoto[] = [];
      for (const p of item.photos) {
        if (!isObj(p)) continue;
        const pid = typeof p.id === 'string' ? p.id.trim() : '';
        const uri = typeof p.uri === 'string' ? p.uri : '';
        if (!pid || !uri) continue;
        if (photos.some((x) => x.id === pid || x.uri === uri)) continue;
        const photo: ScanPhoto = {
          id: pid,
          uri,
          kind: sanitizePhotoKind(p.kind),
          addedAt: typeof p.addedAt === 'string' && Number.isFinite(Date.parse(p.addedAt)) ? p.addedAt : createdAt,
        };
        if (isFiniteNum(p.width)) photo.width = p.width;
        if (isFiniteNum(p.height)) photo.height = p.height;
        photos.push(photo);
      }
      if (photos.length > 0) record.photos = photos.slice(0, SCAN_MAX_PHOTOS);
    }
    const share = sanitizeScanShareLink(item.share);
    if (share) record.share = share;
    if (typeof item.rawJson === 'string') record.rawJson = item.rawJson;

    const dup = findScanDuplicate(out, record);
    if (dup) {
      // 같은 스캔이 두 번 들어 있으면 더 최신 것만 남긴다
      if (time > Date.parse(dup.createdAt)) out[out.indexOf(dup)] = record;
      continue;
    }
    out.push(record);
  }
  return sortScans(out).slice(0, Math.max(1, Math.floor(max)));
}
