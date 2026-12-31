/**
 * 「3D 라이다」 저장 목록 — 저장소 어댑터 (기기 로컬 · 2026-12-31 빌드 30)
 *
 *  · 목록 인덱스: AsyncStorage `laim:lidar3d:saved:v1` (`{ v:1, items:[…] }`)
 *  · USDZ 사본 + 썸네일 JPEG: 앱 문서 폴더 `${documentDirectory}laim-3d-saved/<id>.usdz` · `<id>.thumb.jpg`
 *      → 원본은 캐시 폴더(laim-walk/<id>/lidar3d.usdz)에 있고 iOS 가 비울 수 있어, 저장할 때 문서 폴더로 복사한다.
 *  · SAVED_3D_MAX_ITEMS(30개)를 넘으면 오래된 항목을 정리하고 그 파일도 지운다.
 *  · 웹 미리보기에서는 파일 복사 없이 주소만 보관한다.
 *  · 서버 업로드 없음(0원) — 현장 노트와의 연결(siteIds)도 이 기기의 목록에만 기억한다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { makeUsdzThumbnail } from '../../modules/laim-walk';
import {
  SAVED_3D_DIR,
  SAVED_3D_INDEX_KEY,
  SAVED_3D_MAX_ITEMS,
  SAVED_3D_NAME_MAX,
  defaultSaved3dName,
  makeSaved3dId,
  normalizeStartPose,
  parseSaved3dList,
  pruneSaved3dScans,
  removeSaved3dScan,
  saved3dFileSafeId,
  serializeSaved3dList,
  setSaved3dSites,
  sortSaved3dScans,
  upsertSaved3dScan,
  type Saved3dScan,
} from './lidar3dSaved';

function saved3dDirectory(): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    const dir = new Directory(Paths.document, SAVED_3D_DIR);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return dir;
  } catch {
    return null;
  }
}

/** 저장 목록 불러오기 — 없거나 깨졌으면 [] */
export async function loadSaved3dScans(): Promise<Saved3dScan[]> {
  try {
    return parseSaved3dList(await AsyncStorage.getItem(SAVED_3D_INDEX_KEY));
  } catch {
    return [];
  }
}

/** 저장 목록 인덱스 쓰기 */
export async function persistSaved3dIndex(list: Saved3dScan[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SAVED_3D_INDEX_KEY, serializeSaved3dList(list));
  } catch {
    /* 저장 실패는 흐름을 막지 않는다 */
  }
}

/** 이 폴더(laim-3d-saved/) 안의 파일만 지운다 — 다른 파일은 건드리지 않는다 */
async function deleteSaved3dFiles(item: Pick<Saved3dScan, 'usdzUri' | 'thumbnailUri'>): Promise<void> {
  if (Platform.OS === 'web') return;
  for (const url of [item.usdzUri, item.thumbnailUri]) {
    if (!url || !url.includes(`/${SAVED_3D_DIR}/`)) continue;
    try {
      const file = new File(url);
      if (file.exists) file.delete();
    } catch {
      /* 이미 없거나 지울 수 없으면 넘어간다 */
    }
  }
}

export interface Save3dScanInput {
  /** 방금 만든 USDZ 주소 (file://…/laim-walk/<id>/lidar3d.usdz) */
  sourceUsdzUri: string;
  name?: string;
  summary?: string;
  sizeM?: [number, number, number] | null;
  /** 빌드 31: 1인칭 로드뷰 시작 자세 [px,py,pz, fx,fy,fz] */
  startPose?: number[] | null;
  triangles?: number | null;
  vertices?: number | null;
  frames?: number | null;
  durationMs?: number | null;
  bytes?: number | null;
  /** 「내 현장」에서 체크한 현장들 (0개~여러 개) */
  sites?: { id: string; title: string }[];
  now?: number;
}

export interface Save3dScanResult {
  ok: boolean;
  item?: Saved3dScan;
  /** 30개 상한을 넘어 정리된 오래된 항목들 */
  dropped?: Saved3dScan[];
  /** 'bad_source' · 'file_missing' · 'copy_failed' */
  reason?: string;
}

/**
 * [저장] — USDZ 를 문서 폴더로 복사하고 목록 맨 앞에 넣는다.
 *  · 썸네일은 빌드 30+ 에서 QuickLookThumbnailing 으로 만든다 — 실패해도 저장은 그대로.
 *  · 30개를 넘으면 오래된 것부터 정리하고 파일도 지운다.
 */
export async function saveSaved3dScan(input: Save3dScanInput): Promise<Save3dScanResult> {
  const now = Number.isFinite(Number(input.now)) && Number(input.now) > 0 ? Number(input.now) : Date.now();
  const srcUri = String(input.sourceUsdzUri ?? '').trim();
  if (!srcUri) return { ok: false, reason: 'bad_source' };

  const id = makeSaved3dId(now);
  const safeId = saved3dFileSafeId(id);
  const dir = saved3dDirectory();

  let usdzUri = srcUri;
  let bytes = Number(input.bytes) > 0 ? Number(input.bytes) : 0;
  if (dir) {
    try {
      const src = new File(srcUri);
      if (!src.exists) return { ok: false, reason: 'file_missing' };
      const dest = new File(dir, `${safeId}.usdz`);
      await src.copy(dest, { overwrite: true });
      usdzUri = dest.uri;
      const size = Number(dest.size);
      if (Number.isFinite(size) && size > 0) bytes = size;
    } catch {
      return { ok: false, reason: 'copy_failed' };
    }
  }

  let thumbnailUri: string | null = null;
  if (dir) {
    try {
      const thumbDest = new File(dir, `${safeId}.thumb.jpg`);
      const res = await makeUsdzThumbnail(usdzUri, thumbDest.uri, 320);
      if (res.ok && res.path) thumbnailUri = res.path;
    } catch {
      /* 썸네일 없이 저장 */
    }
  }

  const sites: { id: string; title: string }[] = [];
  for (const s of input.sites ?? []) {
    const sid = String(s?.id ?? '').trim();
    if (!sid || sites.some((x) => x.id === sid)) continue;
    sites.push({ id: sid, title: String(s?.title ?? '').trim().slice(0, SAVED_3D_NAME_MAX) });
  }

  const name =
    typeof input.name === 'string' && input.name.trim()
      ? input.name.trim().slice(0, SAVED_3D_NAME_MAX)
      : defaultSaved3dName(now);

  const item: Saved3dScan = {
    id,
    name,
    createdAt: now,
    usdzUri,
    thumbnailUri,
    bytes,
    sizeM: Array.isArray(input.sizeM) && input.sizeM.length === 3 ? input.sizeM : null,
    startPose: normalizeStartPose(input.startPose),
    triangles: input.triangles ?? null,
    vertices: input.vertices ?? null,
    frames: input.frames ?? null,
    durationMs: input.durationMs ?? null,
    summary: String(input.summary ?? ''),
    siteIds: sites.map((s) => s.id),
    siteTitles: sites.map((s) => s.title),
  };

  const prev = await loadSaved3dScans();
  const merged = upsertSaved3dScan(prev, item);
  const { list, dropped } = pruneSaved3dScans(merged, SAVED_3D_MAX_ITEMS);
  await persistSaved3dIndex(list);
  for (const d of dropped) await deleteSaved3dFiles(d);
  return { ok: true, item, dropped };
}

/** 목록에서 삭제 — 문서 폴더의 USDZ·썸네일 파일도 같이 지운다 */
export async function deleteSaved3dScan(id: string): Promise<Saved3dScan | null> {
  const prev = await loadSaved3dScans();
  const { list, removed } = removeSaved3dScan(prev, id);
  await persistSaved3dIndex(list);
  if (removed) await deleteSaved3dFiles(removed);
  return removed;
}

/** 저장된 항목의 현장 연결 바꾸기 (현장 고르기 시트에서 다시 체크) */
export async function updateSaved3dScanSites(
  id: string,
  sites: { id: string; title: string }[],
): Promise<Saved3dScan | null> {
  const prev = await loadSaved3dScans();
  const cur = prev.find((x) => x.id === id);
  if (!cur) return null;
  const next = setSaved3dSites(cur, sites);
  const list = sortSaved3dScans(upsertSaved3dScan(prev, next));
  await persistSaved3dIndex(list);
  return next;
}

/** 저장된 항목 이름 바꾸기 */
export async function renameSaved3dScan(id: string, name: string): Promise<Saved3dScan | null> {
  const trimmed = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, SAVED_3D_NAME_MAX);
  if (!trimmed) return null;
  const prev = await loadSaved3dScans();
  const cur = prev.find((x) => x.id === id);
  if (!cur) return null;
  const next: Saved3dScan = { ...cur, name: trimmed };
  const list = sortSaved3dScans(upsertSaved3dScan(prev, next));
  await persistSaved3dIndex(list);
  return next;
}

/** 저장된 파일이 아직 기기에 있는지 (웹 미리보기에서는 주소 유무로만 판단) */
export function saved3dFileExists(uri: string | null | undefined): boolean {
  if (!uri) return false;
  if (Platform.OS === 'web') return true;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}
