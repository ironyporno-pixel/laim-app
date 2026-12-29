/**
 * 문서 스캔 카메라 어댑터 — expo-camera 의 시스템 문서 스캐너 (VisionKit VNDocumentCameraViewController)
 *
 *  · CameraView.scanDocumentAsync({ requestPdf, quality }) 가 카메라로 문서 테두리를 자동으로 잡아 펴고,
 *    페이지 JPEG(여러 장) 와 다중 페이지 PDF 를 앱 캐시 폴더(DocumentScanner/)에 써서 file:// 주소를 돌려준다.
 *    (expo-camera 58.0.15 — 빌드 22 바이너리에도 들어 있음 · 새 Swift 없음)
 *  · 새 권한 문구는 필요 없다 — 카메라 권한(NSCameraUsageDescription, 이미 있음)만 쓴다.
 *  · 캐시 폴더라 OS 가 비울 수 있으므로, 오래 남기려면 domain/docScanStorage.ts 가 문서 폴더로 복사한다.
 *  · 글자 읽기(OCR)는 modules/laim-walk 의 recognizeDocumentPages(Vision · 빌드 23+)가 맡는다.
 */

import { Camera, CameraView } from 'expo-camera';
import { Platform } from 'react-native';

export type DocumentScanOutcome =
  | { ok: true; pages: string[]; pdfUri: string | null }
  | { ok: false; reason: 'cancelled' | 'denied' | 'unsupported' | 'failed' };

/** 이 기기·이 바이너리에서 시스템 문서 스캐너(테두리 자동 감지)를 열 수 있는지 */
export function isDocumentScannerAvailable(): boolean {
  try {
    return Platform.OS !== 'web' && !!CameraView.isDocumentScannerAvailable;
  } catch {
    return false;
  }
}

/**
 * 문서 스캔 카메라를 연다 — 사용자가 페이지를 찍고 「저장」을 누르면 페이지 JPEG 주소와 PDF 주소를 돌려준다.
 *  · 취소: { ok:false, reason:'cancelled' }
 *  · 카메라 권한 거부: { ok:false, reason:'denied' }
 *  · 웹·미지원 기기: { ok:false, reason:'unsupported' }
 */
export async function scanDocumentPages(): Promise<DocumentScanOutcome> {
  if (Platform.OS === 'web') return { ok: false, reason: 'unsupported' };
  if (!isDocumentScannerAvailable()) return { ok: false, reason: 'unsupported' };

  try {
    const perm = await Camera.getCameraPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) return { ok: false, reason: 'denied' };
      const asked = await Camera.requestCameraPermissionsAsync();
      if (!asked.granted) return { ok: false, reason: 'denied' };
    }

    const result = await CameraView.scanDocumentAsync({ requestPdf: true, quality: 0.9 });
    const pages = Array.isArray(result?.pages)
      ? result.pages.filter((u) => typeof u === 'string' && u.length > 0)
      : [];
    if (!result || pages.length === 0) {
      return { ok: false, reason: 'cancelled' };
    }
    return {
      ok: true,
      pages,
      pdfUri: typeof result.pdfUri === 'string' && result.pdfUri.length > 0 ? result.pdfUri : null,
    };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
