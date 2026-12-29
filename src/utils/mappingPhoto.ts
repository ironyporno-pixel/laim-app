/**
 * 매핑 AI 진단용 사진 압축 유틸 (expo-image-manipulator)
 *
 *  · 촬영·앨범 사진 → 긴 변 최대 1280px · JPEG quality 0.75 · base64 (보통 100~300KB)
 *  · 실시간 카메라 코칭 프레임 → GeminiLiveCoachModal 이 maxSide(1280) · quality(0.55) · maxBase64Chars(700k자)를 넘겨 쓴다
 *  · manipulateAsync 가 이미지의 EXIF 회전을 픽셀에 반영(ImageFixOrientationTransformer)하므로
 *    카메라 skipProcessing 프레임도 올바른 방향으로 변환된다.
 *  · base64 가 상한(기본 서버 상한 6MB · 옵션 maxBase64Chars)을 넘으면 품질을 낮춰 다시 압축한다.
 */

import { manipulateAsync, SaveFormat, type Action } from 'expo-image-manipulator';

import {
  DIAGNOSE_MAX_BASE64_CHARS,
  DIAGNOSE_PHOTO_MAX_SIDE,
  DIAGNOSE_PHOTO_QUALITY,
  photoResizeAction,
} from '@/domain/projectionMapping';

export type DiagnosePhoto = {
  /** 기기에 저장된 변환본 주소 (미리보기용) */
  uri: string;
  /** data:image/jpeg;base64,… — API 의 imageBase64 로 그대로 보낸다 */
  dataUrl: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  /** base64 문자 수 (대략 용량 = ×0.75 byte) */
  base64Chars: number;
  /** 마지막으로 쓴 JPEG 품질 */
  quality: number;
};

export type CompressOptions = {
  maxSide?: number;
  quality?: number;
  /** base64 문자 수 상한 (기본 DIAGNOSE_MAX_BASE64_CHARS - 128K). 넘으면 품질을 낮춰 다시 압축한다 */
  maxBase64Chars?: number;
};

/** 서버 상한(6MB base64)보다 조금 여유를 둔 목표 */
const TARGET_BASE64_CHARS = DIAGNOSE_MAX_BASE64_CHARS - 128 * 1024;

/**
 * 사진을 줄여서 data URL 로 돌려준다.
 *  · width·height 를 모르면 크기 조절 없이 압축만 한다
 *  · base64 가 maxBase64Chars(기본 서버 상한) 를 넘으면 quality 를 0.55 → 0.4 로 낮춰 다시 압축
 */
export async function compressPhotoForDiagnose(
  uri: string,
  width?: number | null,
  height?: number | null,
  options?: CompressOptions,
): Promise<DiagnosePhoto> {
  const maxSide = options?.maxSide ?? DIAGNOSE_PHOTO_MAX_SIDE;
  const firstQuality = options?.quality ?? DIAGNOSE_PHOTO_QUALITY;
  const maxChars =
    options?.maxBase64Chars !== undefined && Number.isFinite(options.maxBase64Chars) && options.maxBase64Chars > 0
      ? options.maxBase64Chars
      : TARGET_BASE64_CHARS;
  const resize = width && height ? photoResizeAction(width, height, maxSide) : null;
  const actions: Action[] = resize ? [resize] : [];
  const qualities = [firstQuality, 0.55, 0.4].filter((q, i, arr) => arr.indexOf(q) === i && q > 0);

  let last: { uri: string; width: number; height: number; base64?: string } | null = null;
  let usedQuality = firstQuality;
  for (const q of qualities) {
    const m = await manipulateAsync(uri, actions, { compress: q, format: SaveFormat.JPEG, base64: true });
    last = m;
    usedQuality = q;
    if (m.base64 && m.base64.length <= maxChars) break;
  }
  if (!last?.base64) {
    throw new Error('사진을 변환하지 못했어요. 다른 사진으로 다시 시도해 주세요.');
  }
  const dataUrl = `data:image/jpeg;base64,${last.base64}`;
  return {
    uri: last.uri,
    dataUrl,
    mimeType: 'image/jpeg',
    width: last.width,
    height: last.height,
    base64Chars: last.base64.length,
    quality: usedQuality,
  };
}
