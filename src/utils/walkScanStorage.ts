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
  WALK_SPLAT_JOB_KEY,
  WALK_SPLAT_RESULTS_KEY,
  deserializeWalkSavedScan,
  deserializeWalkSplatJob,
  deserializeWalkSplatResults,
  serializeWalkSavedScan,
  serializeWalkSplatJob,
  serializeWalkSplatResults,
  walkSnapshotFromStop,
  type SplatQuality,
  type WalkSavedScan,
  type WalkScanSnapshot,
  type WalkSplatJob,
  type WalkSplatResult,
} from '@/domain/walkScan';

function frameExists(uri: string): boolean {
  if (Platform.OS === 'web') return true;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/** 저장된 마지막 스캔 — 남아 있는 프레임만 남긴다. 쓸 게 없으면 null */
export async function loadLastWalkScan(): Promise<WalkSavedScan | null> {
  try {
    const raw = await AsyncStorage.getItem(WALK_LAST_SCAN_KEY);
    const saved = deserializeWalkSavedScan(raw);
    if (!saved) return null;
    const frames = saved.scan.frames.filter(frameExists);
    if (frames.length === 0) return null;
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

/** 남아 있는 프레임만 추린다 — 앱을 다시 열었을 때 사라진 프레임은 빼고 이어 간다 */
export function walkFramesStillOnDisk(frames: string[]): string[] {
  if (!Array.isArray(frames)) return [];
  return frames.filter((uri) => typeof uri === 'string' && uri.length > 0 && frameExists(uri));
}
