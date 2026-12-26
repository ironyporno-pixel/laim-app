/**
 * 문서 스캔(OCR) 저장 목록 — React Native 어댑터
 *
 *  · 목록(제목·페이지 글·금액·주소)은 AsyncStorage `laim:doc-scans:v1` 에 저장한다 (순수 로직은 docScanStore.ts).
 *  · 스캔 카메라(expo-camera scanDocumentAsync)가 만든 페이지 JPEG·PDF 는 캐시 폴더에 있어서 OS 가 비울 수 있다 →
 *    앱 문서 폴더 `${documentDirectory}laim-doc-scans/` 로 복사해 두어 다시 열기·공유가 유지되게 한다.
 *  · 파일 복사가 실패해도 목록 저장(글·금액·제목)은 그대로 진행한다.
 *  · expo-file-system 은 `expo` 패키지에 포함(autolink)돼 있어 이 JS 는 OTA 로 동작한다.
 *    웹 미리보기에서는 파일 복사 없이 주소만 보관한다.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  DOC_SCAN_STORE_KEY,
  addDocScan,
  createDocScanRecord,
  deserializeDocScans,
  makeDocScanId,
  removeDocScan,
  serializeDocScans,
  type DocScanPageInput,
  type DocScanRecord,
} from './docScanStore';

/** 앱 문서 폴더 안 문서 스캔 파일 보관 폴더 이름 — `${documentDirectory}laim-doc-scans/` */
export const DOC_SCAN_FILES_DIR = 'laim-doc-scans';

function docScansDirectory(): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    const dir = new Directory(Paths.document, DOC_SCAN_FILES_DIR);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return dir;
  } catch {
    return null;
  }
}

/** 공유할 파일이 실제로 기기에 남아 있는지 (웹 미리보기에서는 주소 유무로만 판단) */
export function docScanFileExists(uri: string | null | undefined): boolean {
  if (!uri) return false;
  if (Platform.OS === 'web') return true;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

type PersistFilesResult = {
  /** 문서 폴더로 복사한(또는 복사하지 못해 원본 주소를 그대로 둔) 페이지 주소들 */
  pageUris: string[];
  pdfUri: string | null;
  /** 페이지·PDF 중 존재하던 파일을 모두 복사했으면 true */
  persisted: boolean;
};

async function copyOne(dir: Directory, srcUri: string | null | undefined, destName: string): Promise<{ uri: string | null; ok: boolean; tried: boolean }> {
  if (!srcUri) return { uri: null, ok: true, tried: false };
  try {
    const src = new File(srcUri);
    if (!src.exists) return { uri: srcUri, ok: true, tried: false };
    const dest = new File(dir, destName);
    await src.copy(dest, { overwrite: true });
    return { uri: dest.uri, ok: true, tried: true };
  } catch {
    return { uri: srcUri, ok: false, tried: true };
  }
}

/** 페이지 JPEG·PDF 를 문서 폴더로 복사한다 — 실패한 파일은 원본(캐시) 주소를 그대로 둔다 */
export async function persistDocScanFiles(
  id: string,
  pageUris: string[],
  pdfUri?: string | null,
): Promise<PersistFilesResult> {
  const out: PersistFilesResult = { pageUris: [...pageUris], pdfUri: pdfUri ?? null, persisted: false };
  const dir = docScansDirectory();
  if (!dir) return out;

  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_') || 'doc';
  let copied = 0;
  let failed = 0;

  const nextPages: string[] = [];
  for (let i = 0; i < pageUris.length; i += 1) {
    const res = await copyOne(dir, pageUris[i], `${safeId}-p${i + 1}.jpg`);
    if (res.ok) {
      if (res.tried) copied += 1;
    } else {
      failed += 1;
    }
    nextPages.push(res.uri ?? pageUris[i]);
  }
  const pdf = await copyOne(dir, pdfUri, `${safeId}.pdf`);
  if (!pdf.ok) failed += 1;
  else if (pdf.tried) copied += 1;

  out.pageUris = nextPages;
  out.pdfUri = pdf.uri;
  out.persisted = copied > 0 && failed === 0;
  return out;
}

/** 문서 폴더(laim-doc-scans/)에 복사해 둔 파일만 지운다 — 캐시 원본·다른 파일은 건드리지 않는다 */
export async function deleteDocScanFiles(record: Pick<DocScanRecord, 'pages' | 'pdfUri'>): Promise<void> {
  if (Platform.OS === 'web') return;
  const uris = [...(record.pages ?? []).map((p) => p.uri), record.pdfUri];
  for (const uri of uris) {
    if (!uri || !uri.includes(`/${DOC_SCAN_FILES_DIR}/`)) continue;
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // 이미 없거나 지울 수 없으면 넘어간다
    }
  }
}

export async function loadStoredDocScans(): Promise<DocScanRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(DOC_SCAN_STORE_KEY);
    return deserializeDocScans(raw);
  } catch {
    return [];
  }
}

export type SaveDocScanInput = {
  /** 스캔 카메라가 준 페이지 이미지 주소들 (캐시) */
  pageUris: string[];
  /** 스캔 카메라가 준 다중 페이지 PDF 주소 (없으면 null) */
  pdfUri?: string | null;
  /** OCR 결과 — 페이지 순서대로 (없으면 []) */
  ocrPages?: DocScanPageInput[];
  /** OCR 전체 글 (없으면 페이지 글에서 만든다) */
  text?: string;
  /** OCR 을 실제로 했는지 */
  ocr?: boolean;
};

/**
 * 스캔 결과를 문서 폴더로 복사하고 최근 목록 맨 위에 저장한다.
 *  · 파일 복사가 실패해도 기록(이미지 주소·글·금액)은 목록에 남긴다.
 *  · 최대 건수를 넘어 밀려난 오래된 항목의 파일은 정리한다.
 */
export async function saveDocScanFromResult(input: SaveDocScanInput): Promise<DocScanRecord> {
  const now = new Date();
  const id = makeDocScanId(now);
  const pageUris = (Array.isArray(input.pageUris) ? input.pageUris : []).filter(
    (u) => typeof u === 'string' && u.trim().length > 0,
  );
  const files = await persistDocScanFiles(id, pageUris, input.pdfUri ?? null);

  const ocrPages = Array.isArray(input.ocrPages) ? input.ocrPages : [];
  const pages: DocScanPageInput[] = files.pageUris.map((uri, i) => {
    const o = ocrPages[i];
    return {
      uri,
      text: typeof o?.text === 'string' ? o.text : '',
      lineCount: o?.lineCount,
      width: o?.width,
      height: o?.height,
    };
  });

  const record = createDocScanRecord({
    id,
    createdAt: now,
    pages,
    pdfUri: files.pdfUri,
    text: input.text,
    ocr: typeof input.ocr === 'boolean' ? input.ocr : undefined,
    filesPersisted: files.persisted,
  });

  const list = await loadStoredDocScans();
  const res = addDocScan(list, record);
  try {
    await AsyncStorage.setItem(DOC_SCAN_STORE_KEY, serializeDocScans(res.list));
  } catch {
    // 저장소 쓰기가 실패해도 방금 만든 기록은 화면에 돌려준다
  }
  for (const ev of res.evicted) await deleteDocScanFiles(ev);
  return res.record;
}

/** 최근 목록에서 하나를 지우고(파일도 함께) 남은 목록을 돌려준다 */
export async function deleteDocScanFromStore(id: string): Promise<DocScanRecord[]> {
  const list = await loadStoredDocScans();
  const { list: next, removed } = removeDocScan(list, id);
  if (!removed) return list;
  try {
    await AsyncStorage.setItem(DOC_SCAN_STORE_KEY, serializeDocScans(next));
  } catch {
    // 저장소 쓰기가 실패해도 화면 목록은 지운 상태로 돌려준다
  }
  await deleteDocScanFiles(removed);
  return next;
}
