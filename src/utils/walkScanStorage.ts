/**
 * 마지막으로 모은 걷기 스캔 프레임을 기기에 저장해 두는 곳 (AsyncStorage `laim:walk:last:v1`)
 *
 *  · 모은 프레임 JPEG 은 네이티브(LaimWalk)가 이미 앱 캐시 폴더 `laim-walk/walk-…/frames/` 에 저장한다.
 *  · 여기에는 그 프레임 주소 목록과 요약(장수·걸은 시간·거리·품질) · 만든 잡 ID 만 저장한다.
 *  · 앱이 닫혔다 열리거나 3D 서버를 켜는 4~7분 사이에 앱을 나갔다 와도, 모은 프레임으로 다시 3D를 만들거나
 *    진행 중인 잡을 이어서 볼 수 있다. (프레임 파일이 기기에서 사라졌으면 이어하기를 건너뛴다)
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  WALK_LAST_SCAN_KEY,
  WALK_MIN_FRAMES,
  WALK_SPLAT_JOB_KEY,
  WALK_SPLAT_RESULTS_KEY,
  deserializeWalkSavedScan,
  deserializeWalkSplatJob,
  deserializeWalkSplatResults,
  inspectWalkFrameList,
  serializeWalkSavedScan,
  serializeWalkSplatJob,
  serializeWalkSplatResults,
  walkSavedScanIsResumable,
  walkSnapshotFromStop,
  type SplatQuality,
  type WalkFrameFileInfo,
  type WalkSavedScan,
  type WalkScanSnapshot,
  type WalkSplatJob,
  type WalkSplatResult,
} from '@/domain/walkScan';
import { parsePendingScanSite, serializePendingScanSite, type PendingScanSite } from '@/domain/sites';

/** 로컬 파일 하나를 실제로 확인한다 — 존재 여부 + 바이트 크기 */
export function statWalkFrame(uri: string): { exists: boolean; bytes: number | null } {
  if (Platform.OS === 'web') return { exists: true, bytes: null };
  try {
    const file = new File(uri);
    const exists = file.exists;
    if (!exists) return { exists: false, bytes: null };
    const size = typeof file.size === 'number' && Number.isFinite(file.size) && file.size > 0 ? file.size : null;
    return { exists: true, bytes: size };
  } catch {
    return { exists: false, bytes: null };
  }
}

function frameExists(uri: string): boolean {
  if (Platform.OS === 'web') return true;
  return statWalkFrame(uri).exists;
}

/** 모은 프레임들의 파일 목록 · 존재 여부 · 크기 — '파일 목록' 화면과 업로드 전 점검에 같이 쓴다 */
export function inspectWalkFrames(frames: string[]): WalkFrameFileInfo[] {
  return inspectWalkFrameList(frames, statWalkFrame);
}

/** 저장된 마지막 스캔 — 남아 있는 프레임만 남긴다. 쓸 게 없거나 오래됐으면 지우고 null */
export async function loadLastWalkScan(): Promise<WalkSavedScan | null> {
  try {
    const raw = await AsyncStorage.getItem(WALK_LAST_SCAN_KEY);
    const saved = deserializeWalkSavedScan(raw);
    if (!saved) return null;
    // 지난번 스캔본은 24시간이 지나면 '이어서 3D 제작 가능'으로 꺼내지 않고 깔끔히 정리한다
    if (!walkSavedScanIsResumable(saved.savedAt, Date.now())) {
      await AsyncStorage.removeItem(WALK_LAST_SCAN_KEY);
      return null;
    }
    const frames = saved.scan.frames.filter(frameExists);
    // 남은 사진이 너무 적으면 이어서 만들 수 없다 — 지난 스캔본을 정리하고 새로 찍게 둔다
    if (frames.length < WALK_MIN_FRAMES) return null;
    return { ...saved, scan: { ...saved.scan, frames, count: frames.length } };
  } catch {
    return null;
  }
}

export async function saveLastWalkScan(
  scan: WalkScanSnapshot,
  quality: SplatQuality,
  jobId: string | null = null,
): Promise<void> {
  try {
    const snapshot = walkSnapshotFromStop(scan);
    const saved: WalkSavedScan = {
      v: 1,
      savedAt: Date.now(),
      quality,
      jobId,
      scan: snapshot,
    };
    await AsyncStorage.setItem(WALK_LAST_SCAN_KEY, serializeWalkSavedScan(saved));
  } catch {
    /* 저장 실패는 흐름을 막지 않는다 */
  }
}

/** 진행 중인 잡 ID 를 저장 스캔에 붙인다 (앱을 다시 열면 그 잡을 이어 본다) */
export async function attachJobToLastWalkScan(jobId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(WALK_LAST_SCAN_KEY);
    const saved = deserializeWalkSavedScan(raw);
    if (!saved) return;
    await AsyncStorage.setItem(
      WALK_LAST_SCAN_KEY,
      serializeWalkSavedScan({ ...saved, savedAt: Date.now(), jobId }),
    );
  } catch {
    /* 무시 */
  }
}

export async function clearLastWalkScan(): Promise<void> {
  try {
    await AsyncStorage.removeItem(WALK_LAST_SCAN_KEY);
  } catch {
    /* 무시 */
  }
}

/* ───────────── 백그라운드 3D 생성 잡 · 완성 저장 목록 (빌드 23 OTA · 2026-12-27) ───────────── */

/** 진행 중인 3D 생성 잡 불러오기 — 없거나 너무 오래됐으면 null */
export async function loadWalkSplatJob(): Promise<WalkSplatJob | null> {
  try {
    const raw = await AsyncStorage.getItem(WALK_SPLAT_JOB_KEY);
    return deserializeWalkSplatJob(raw);
  } catch {
    return null;
  }
}

/** 진행 중인 잡 저장 — null 이면 지운다 */
export async function saveWalkSplatJob(job: WalkSplatJob | null): Promise<void> {
  try {
    if (!job) {
      await AsyncStorage.removeItem(WALK_SPLAT_JOB_KEY);
      return;
    }
    await AsyncStorage.setItem(WALK_SPLAT_JOB_KEY, serializeWalkSplatJob(job));
  } catch {
    /* 저장 실패는 흐름을 막지 않는다 */
  }
}

/** 완성돼 저장 목록에 남는 3D 스캔 불러오기 */
export async function loadWalkSplatResults(): Promise<WalkSplatResult[]> {
  try {
    const raw = await AsyncStorage.getItem(WALK_SPLAT_RESULTS_KEY);
    return deserializeWalkSplatResults(raw);
  } catch {
    return [];
  }
}

export async function saveWalkSplatResults(list: WalkSplatResult[]): Promise<void> {
  try {
    await AsyncStorage.setItem(WALK_SPLAT_RESULTS_KEY, serializeWalkSplatResults(list));
  } catch {
    /* 무시 */
  }
}

/* ───────────── 현장 노트 (1단계) — 이 현장에 3D 스캔 붙이기 (2026-12-29) ───────────── */

/** 현장 상세 '3D 스캔 추가'로 스캔 도구를 열었을 때, 완성된 스캔을 붙일 현장 (AsyncStorage `laim:walk:splatSite:v1`) */
export const WALK_SPLAT_SITE_KEY = 'laim:walk:splatSite:v1';

export type { PendingScanSite } from '@/domain/sites';

export async function loadPendingScanSite(): Promise<PendingScanSite | null> {
  try {
    return parsePendingScanSite(await AsyncStorage.getItem(WALK_SPLAT_SITE_KEY));
  } catch {
    return null;
  }
}

export async function savePendingScanSite(site: PendingScanSite | null): Promise<void> {
  try {
    if (!site) {
      await AsyncStorage.removeItem(WALK_SPLAT_SITE_KEY);
      return;
    }
    await AsyncStorage.setItem(WALK_SPLAT_SITE_KEY, serializePendingScanSite(site));
  } catch {
    /* 저장 실패는 흐름을 막지 않는다 */
  }
}

/** 남아 있는 프레임만 추린다 — 앱을 다시 열었을 때 사라진 프레임은 빼고 이어 간다 */
export function walkFramesStillOnDisk(frames: string[]): string[] {
  if (!Array.isArray(frames)) return [];
  return frames.filter((uri) => typeof uri === 'string' && uri.length > 0 && frameExists(uri));
}
