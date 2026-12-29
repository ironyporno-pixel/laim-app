/**
 * 소음 측정 기록 저장 — React Native 어댑터
 *
 *  · 민원 대비 측정 기록 목록은 AsyncStorage `laim:noise-records:v1` 에 저장한다 (순수 로직은 noiseMeter.ts).
 *  · 골라 둔 현장 사진 1장은 expo-file-system 으로 앱 문서 폴더 `${documentDirectory}laim-noise/` 에 복사해 둔다
 *    (사진 고르기 앱의 임시 폴더가 비워져도 기록에서 다시 볼 수 있게).
 *  · expo-file-system · AsyncStorage · expo-image-picker 는 이미 빌드에 들어 있어 OTA 로 그대로 동작한다.
 *    웹 미리보기에서는 파일 복사 없이 주소만 보관한다.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  NOISE_STORE_KEY,
  addNoiseRecord,
  parseNoiseRecords,
  removeNoiseRecord,
  serializeNoiseRecords,
  type NoiseRecord,
} from './noiseMeter';

/** 앱 문서 폴더 안 소음 기록 사진 보관 폴더 이름 — `${documentDirectory}laim-noise/` */
export const NOISE_FILES_DIR = 'laim-noise';

function noiseDirectory(): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    const dir = new Directory(Paths.document, NOISE_FILES_DIR);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return dir;
  } catch {
    return null;
  }
}

export async function loadNoiseRecords(): Promise<NoiseRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(NOISE_STORE_KEY);
    return parseNoiseRecords(raw);
  } catch {
    return [];
  }
}

export async function persistNoiseRecords(list: readonly NoiseRecord[]): Promise<boolean> {
  try {
    await AsyncStorage.setItem(NOISE_STORE_KEY, serializeNoiseRecords(list));
    return true;
  } catch {
    return false;
  }
}

/** 문서 폴더(laim-noise/)에 복사해 둔 사진 파일만 지운다 */
async function deleteNoisePhotoIfPersisted(uri: string | null | undefined): Promise<void> {
  if (!uri || Platform.OS === 'web') return;
  if (!uri.includes(`/${NOISE_FILES_DIR}/`)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // 이미 없거나 지울 수 없으면 넘어간다
  }
}

/** 고른 사진을 문서 폴더(laim-noise/)로 복사한다 — 실패하면 원본 주소를 그대로 쓴다 */
async function copyNoisePhoto(recordId: string, sourceUri: string): Promise<string> {
  if (Platform.OS === 'web') return sourceUri;
  if (sourceUri.includes(`/${NOISE_FILES_DIR}/`)) return sourceUri;
  const dir = noiseDirectory();
  if (!dir) return sourceUri;
  try {
    const safeId = recordId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'noise';
    const match = /\.(jpe?g|png|heic|heif|webp)(?:$|[?#])/i.exec(sourceUri);
    const ext = match ? match[1].toLowerCase() : 'jpg';
    const dest = new File(dir, `${safeId}.${ext}`);
    const src = new File(sourceUri);
    await src.copy(dest, { overwrite: true });
    return dest.uri;
  } catch {
    return sourceUri;
  }
}

export type SaveNoiseRecordResult = {
  list: NoiseRecord[];
  /** 사진을 문서 폴더로 복사한 뒤의 기록 (저장 실패 시 null) */
  record: NoiseRecord | null;
  stored: boolean;
};

/** 기록 한 건 저장 — 사진이 있으면 문서 폴더로 복사한 뒤 목록 맨 앞에 넣는다 */
export async function saveNoiseRecordToStore(record: NoiseRecord): Promise<SaveNoiseRecordResult> {
  const current = await loadNoiseRecords();
  let saved = record;
  if (record.photoUri) {
    const uri = await copyNoisePhoto(record.id, record.photoUri);
    saved = { ...record, photoUri: uri };
  }
  const list = addNoiseRecord(current, saved);
  const stored = await persistNoiseRecords(list);
  return { list, record: saved, stored };
}

export type DeleteNoiseRecordResult = {
  list: NoiseRecord[];
  removed: NoiseRecord | null;
  stored: boolean;
};

/** 기록 한 건 삭제 — 문서 폴더에 복사해 둔 사진도 함께 지운다 */
export async function deleteNoiseRecordFromStore(id: string): Promise<DeleteNoiseRecordResult> {
  const current = await loadNoiseRecords();
  const removed = current.find((r) => r.id === id) ?? null;
  if (!removed) return { list: current, removed: null, stored: false };
  const list = removeNoiseRecord(current, id);
  const stored = await persistNoiseRecords(list);
  await deleteNoisePhotoIfPersisted(removed.photoUri);
  return { list, removed, stored };
}
