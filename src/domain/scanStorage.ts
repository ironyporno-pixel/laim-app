/**
 * 3D 스캔 저장 목록 — React Native 어댑터
 *
 *  · 목록(요약·2D 평면도·이름·층수)은 AsyncStorage `laim:scans:v1` 에 저장한다 (순수 로직은 scanStore.ts).
 *  · 3D(USDZ)·치수(JSON) 파일은 expo-file-system 으로 앱 문서 폴더 `${documentDirectory}laim-scans/` 에
 *    복사해 두어 앱을 껐다 켜도(임시 폴더가 비워져도) 파일 공유가 유지된다.
 *  · 파일 복사가 실패해도 목록 저장(요약·2D 평면도·물량/견적 연동)은 그대로 진행한다.
 *  · expo-file-system 은 `expo` 패키지에 포함(autolink: ExpoFileSystem pod)돼 있어 네이티브 재빌드 없이
 *    OTA 로 동작한다. 웹 미리보기에서는 파일 복사 없이 주소만 보관한다.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { FloorPlanModel, RoomPlanSummary } from './roomplan';
import {
  SCAN_SETTINGS_KEY,
  SCAN_STORE_KEY,
  addScan,
  addScanPhoto,
  createScanRecord,
  deserializeScanSettings,
  deserializeScans,
  findScanDuplicate,
  makePhotoId,
  removeScan,
  removeScanPhoto,
  serializeScanSettings,
  serializeScans,
  setScanShare,
  updateScan,
  type ScanExportMode,
  type ScanPhoto,
  type ScanPhotoKind,
  type ScanSettings,
  type ScanShareLink,
  type StoredScan,
} from './scanStore';

/** 앱 문서 폴더 안 스캔 파일 보관 폴더 이름 — `${documentDirectory}laim-scans/` */
export const SCAN_FILES_DIR = 'laim-scans';

function scansDirectory(): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    const dir = new Directory(Paths.document, SCAN_FILES_DIR);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return dir;
  } catch {
    return null;
  }
}

/** 공유할 파일이 실제로 기기에 남아 있는지 (웹 미리보기에서는 주소 유무로만 판단) */
export function storedFileExists(url: string | null | undefined): boolean {
  if (!url) return false;
  if (Platform.OS === 'web') return true;
  try {
    return new File(url).exists;
  } catch {
    return false;
  }
}

export type PersistFilesResult = {
  scanUrl: string | null;
  jsonUrl: string | null;
  /** USDZ·JSON 중 존재하던 파일을 모두 문서 폴더로 복사했는지 */
  persisted: boolean;
};

/**
 * USDZ·JSON 을 문서 폴더로 복사한다.
 *  · 원본이 이미 없으면 주소만 남기고(공유 버튼은 존재 확인으로 숨겨진다)
 *  · 복사에 실패한 파일은 원본(임시 폴더) 주소를 그대로 돌려준다.
 */
export async function persistScanFiles(
  id: string,
  urls: { scanUrl?: string | null; jsonUrl?: string | null },
): Promise<PersistFilesResult> {
  const out: PersistFilesResult = {
    scanUrl: urls.scanUrl ?? null,
    jsonUrl: urls.jsonUrl ?? null,
    persisted: false,
  };
  const dir = scansDirectory();
  if (!dir) return out;

  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_') || 'scan';
  let copied = 0;
  let failed = 0;

  const copyOne = async (url: string | null | undefined, ext: string): Promise<string | null> => {
    if (!url) return null;
    try {
      const src = new File(url);
      if (!src.exists) return url;
      const dest = new File(dir, `${safeId}.${ext}`);
      await src.copy(dest, { overwrite: true });
      copied += 1;
      return dest.uri;
    } catch {
      failed += 1;
      return url;
    }
  };

  out.scanUrl = await copyOne(urls.scanUrl, 'usdz');
  out.jsonUrl = await copyOne(urls.jsonUrl, 'json');
  out.persisted = copied > 0 && failed === 0;
  return out;
}

/** 문서 폴더(laim-scans/)에 복사해 둔 파일만 지운다 — 원본 임시 파일·다른 파일은 건드리지 않는다 */
async function deleteFileIfPersisted(url: string | null | undefined): Promise<void> {
  if (!url || Platform.OS === 'web') return;
  if (!url.includes(`/${SCAN_FILES_DIR}/`)) return;
  try {
    const file = new File(url);
    if (file.exists) file.delete();
  } catch {
    // 이미 없거나 지울 수 없으면 넘어간다
  }
}

export async function deleteScanFiles(
  record: Pick<StoredScan, 'scanUrl' | 'jsonUrl' | 'photos'>,
): Promise<void> {
  await deleteFileIfPersisted(record.scanUrl);
  await deleteFileIfPersisted(record.jsonUrl);
  for (const photo of record.photos ?? []) await deleteFileIfPersisted(photo.uri);
}

export async function loadScanSettings(): Promise<ScanSettings> {
  try {
    const raw = await AsyncStorage.getItem(SCAN_SETTINGS_KEY);
    return deserializeScanSettings(raw);
  } catch {
    return { exportMode: 'parametric' };
  }
}

export async function saveScanSettings(settings: ScanSettings): Promise<boolean> {
  try {
    await AsyncStorage.setItem(SCAN_SETTINGS_KEY, serializeScanSettings(settings));
    return true;
  } catch {
    return false;
  }
}

export async function loadStoredScans(): Promise<StoredScan[]> {
  try {
    const raw = await AsyncStorage.getItem(SCAN_STORE_KEY);
    return deserializeScans(raw);
  } catch {
    return [];
  }
}

export async function persistStoredScans(list: StoredScan[]): Promise<boolean> {
  try {
    await AsyncStorage.setItem(SCAN_STORE_KEY, serializeScans(list));
    return true;
  } catch {
    return false;
  }
}

export type SaveScanInput = {
  summary: RoomPlanSummary;
  plan: FloorPlanModel;
  scanUrl?: string | null;
  jsonUrl?: string | null;
  /** 스캔 내보내기 방식 — 기본 parametric(도면용) */
  mode?: ScanExportMode;
  now?: Date;
};

export type SaveScanOutcome = {
  list: StoredScan[];
  /** 추가됐으면 새 항목, 중복이면 이미 있던 항목 */
  record: StoredScan;
  added: boolean;
  evicted: StoredScan[];
  stored: boolean;
};

/**
 * 스캔 결과를 목록에 자동 저장한다.
 *  · 같은 jsonUrl 이 이미 있으면 중복 저장하지 않고 기존 항목을 돌려준다.
 *  · 파일 복사(USDZ·JSON → laim-scans/)가 실패해도 목록 저장은 계속한다.
 */
export async function saveScanFromResult(list: StoredScan[], input: SaveScanInput): Promise<SaveScanOutcome> {
  const sourceJsonUrl = input.jsonUrl ?? null;
  const dup = findScanDuplicate(list, { jsonUrl: sourceJsonUrl });
  if (dup) return { list, record: dup, added: false, evicted: [], stored: true };

  const draft = createScanRecord({
    summary: input.summary,
    plan: input.plan,
    scanUrl: input.scanUrl ?? null,
    jsonUrl: sourceJsonUrl,
    sourceJsonUrl,
    createdAt: input.now,
    mode: input.mode,
  });

  const files = await persistScanFiles(draft.id, { scanUrl: draft.scanUrl, jsonUrl: draft.jsonUrl });
  const record: StoredScan = {
    ...draft,
    scanUrl: files.scanUrl,
    jsonUrl: files.jsonUrl,
    filesPersisted: files.persisted,
  };

  const res = addScan(list, record);
  if (!res.added) return { list, record: res.record, added: false, evicted: [], stored: true };

  const stored = await persistStoredScans(res.list);
  for (const old of res.evicted) await deleteScanFiles(old);
  return { list: res.list, record: res.record, added: true, evicted: res.evicted, stored };
}

export async function updateScanInStore(
  list: StoredScan[],
  id: string,
  patch: { name?: string; floorTag?: string },
): Promise<{ list: StoredScan[]; record: StoredScan | null; stored: boolean }> {
  const res = updateScan(list, id, patch);
  if (!res.record) return { list, record: null, stored: false };
  const stored = await persistStoredScans(res.list);
  return { list: res.list, record: res.record, stored };
}

/** 스캔 하나의 원격 공유 링크(「링크 공유」)를 저장한다 — null 이면 링크 끊기 */
export async function updateScanShareInStore(
  list: StoredScan[],
  id: string,
  share: ScanShareLink | null,
): Promise<{ list: StoredScan[]; record: StoredScan | null; stored: boolean }> {
  const res = setScanShare(list, id, share);
  if (!res.record) return { list, record: null, stored: false };
  const stored = await persistStoredScans(res.list);
  return { list: res.list, record: res.record, stored };
}

export async function deleteScanFromStore(
  list: StoredScan[],
  id: string,
): Promise<{ list: StoredScan[]; removed: StoredScan | null; stored: boolean }> {
  const res = removeScan(list, id);
  if (!res.removed) return { list, removed: null, stored: false };
  const stored = await persistStoredScans(res.list);
  await deleteScanFiles(res.removed);
  return { list: res.list, removed: res.removed, stored };
}

/* ───────────── 현장 사진 · 파노라마/360° 사진 ───────────── */

export type ScanPhotoPick = { uri: string; width?: number; height?: number };

/** 고른 사진을 문서 폴더(laim-scans/)로 복사한다 — 실패하면 원본 주소를 그대로 쓴다 */
async function copyScanPhoto(
  scanId: string,
  sourceUri: string,
  photoId: string,
  kind: ScanPhotoKind,
): Promise<string> {
  const dir = scansDirectory();
  if (!dir) return sourceUri;
  try {
    const safeScan = scanId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'scan';
    const match = /\.(jpe?g|png|heic|heif|webp)(?:$|[?#])/i.exec(sourceUri);
    const ext = match ? match[1].toLowerCase() : 'jpg';
    const dest = new File(dir, `${safeScan}-${kind}-${photoId}.${ext}`);
    const src = new File(sourceUri);
    await src.copy(dest, { overwrite: true });
    return dest.uri;
  } catch {
    // 복사 실패(권한·형식 등) — 원본 주소라도 남겨 목록은 유지한다
    return sourceUri;
  }
}

export type AddPhotosOutcome = {
  list: StoredScan[];
  record: StoredScan | null;
  added: number;
  stored: boolean;
};

/** 고른 사진 여러 장을 스캔에 붙이고 목록을 저장한다 (최대 SCAN_MAX_PHOTOS 장까지) */
export async function addPhotosToStore(
  list: StoredScan[],
  scanId: string,
  picks: ScanPhotoPick[],
  kind: ScanPhotoKind,
): Promise<AddPhotosOutcome> {
  if (!list.some((s) => s.id === scanId)) return { list, record: null, added: 0, stored: false };
  let nextList = list;
  let record: StoredScan | null = null;
  let added = 0;
  for (const pick of picks) {
    if (!pick.uri) continue;
    const id = makePhotoId();
    const uri = await copyScanPhoto(scanId, pick.uri, id, kind);
    const photo: ScanPhoto = { id, uri, kind, addedAt: new Date().toISOString() };
    if (typeof pick.width === 'number' && Number.isFinite(pick.width)) photo.width = pick.width;
    if (typeof pick.height === 'number' && Number.isFinite(pick.height)) photo.height = pick.height;
    const res = addScanPhoto(nextList, scanId, photo);
    if (res.record) record = res.record;
    if (res.added) {
      nextList = res.list;
      added += 1;
    }
  }
  const stored = added > 0 ? await persistStoredScans(nextList) : true;
  return { list: nextList, record, added, stored };
}

/** 스캔에서 사진 한 장을 빼고, 문서 폴더 복사본이면 파일도 지운다 */
export async function removePhotoFromStore(
  list: StoredScan[],
  scanId: string,
  photoId: string,
): Promise<{ list: StoredScan[]; record: StoredScan | null; removed: ScanPhoto | null; stored: boolean }> {
  const res = removeScanPhoto(list, scanId, photoId);
  if (!res.removed) return { list, record: null, removed: null, stored: false };
  const stored = await persistStoredScans(res.list);
  await deleteFileIfPersisted(res.removed.uri);
  return { list: res.list, record: res.record, removed: res.removed, stored };
}
