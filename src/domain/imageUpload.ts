/**
 * 사진 업로드 전 리사이즈·압축 단계 (순수 모듈 · 2026-12-31 대표님 지시 "목록 압축필수지 · 프로필 썸네일도")
 *
 * 종류별로 '올리기 전에' 큰 변을 줄이고 JPEG 품질을 낮춰 data URL 길이를 한도 안에 맞춘다.
 *  · avatar — 프로필 사진: 400px · 품질 0.78 (아바타로만 보이므로 1280px 원본을 올릴 이유가 없다)
 *  · post   — 구인 · 구직 · 커뮤니티 · 포트폴리오 · 커버 사진: 1080px · 품질 0.68
 *  · doc    — 사업자등록증 · 자격증 서류 사진: 1280px · 품질 0.65 (글씨가 읽혀야 하므로 화질 유지)
 *  · review — 자재 편집샵 시공 리뷰 사진: 1080px · 품질 0.72 · 한 장 ≤ 300,000자 (서버 shopReviews photoEachMaxChars · 2027-01-02 · 0054)
 *
 * 단계(steps)는 앞에서부터 차례로 시도하고, data URL 길이가 그 단계의 maxChars 를 넘으면
 * 다음 단계(더 낮은 화질 · 더 작은 크기)로 내려간다. (문자 수 ≈ 바이트 × 1.37)
 */

export type UploadPresetName = 'avatar' | 'post' | 'doc' | 'review';

export interface UploadStep {
  /** 긴 변 최대 px */
  maxSide: number;
  /** JPEG 품질 0~1 */
  quality: number;
  /** 이 단계를 쓸 수 있는 data URL 최대 길이(문자 수) */
  maxChars: number;
}

export interface UploadPreset {
  name: UploadPresetName;
  /** 대표 값(첫 단계) — 화면 안내·테스트 기준 */
  maxSide: number;
  quality: number;
  steps: UploadStep[];
}

export const UPLOAD_PRESETS: Record<UploadPresetName, UploadPreset> = {
  avatar: {
    name: 'avatar',
    maxSide: 400,
    quality: 0.78,
    steps: [
      { maxSide: 400, quality: 0.78, maxChars: 120_000 }, // ≈ 90KB
      { maxSide: 360, quality: 0.68, maxChars: 160_000 },
      { maxSide: 320, quality: 0.58, maxChars: 220_000 },
    ],
  },
  post: {
    name: 'post',
    maxSide: 1080,
    quality: 0.68,
    steps: [
      { maxSide: 1080, quality: 0.68, maxChars: 420_000 }, // ≈ 315KB
      { maxSide: 1080, quality: 0.56, maxChars: 420_000 },
      { maxSide: 960, quality: 0.5, maxChars: 420_000 },
    ],
  },
  doc: {
    name: 'doc',
    maxSide: 1280,
    quality: 0.65,
    steps: [
      { maxSide: 1280, quality: 0.65, maxChars: 900_000 },
      { maxSide: 1280, quality: 0.45, maxChars: 2_400_000 },
    ],
  },
  review: {
    name: 'review',
    maxSide: 1080,
    quality: 0.72,
    steps: [
      { maxSide: 1080, quality: 0.72, maxChars: 300_000 }, // 서버 photoEachMaxChars
      { maxSide: 1080, quality: 0.6, maxChars: 300_000 },
      { maxSide: 960, quality: 0.5, maxChars: 300_000 },
    ],
  },
};

/** data URL 접두어(`data:image/jpeg;base64,`) 길이 — base64 문자 수와 구분할 때 쓴다 */
export const DATA_URL_PREFIX_CHARS = 'data:image/jpeg;base64,'.length;

export type ResizeAction = { resize: { width: number } } | { resize: { height: number } };

/**
 * 긴 변을 maxSide 이하로 줄이는 resize 액션 (expo-image-manipulator)
 *  · 이미 maxSide 이하이거나 크기를 모르면 null (줄이지 않는다)
 *  · 가로 사진은 width, 세로 사진은 height 를 줄인다
 */
export function resizeActionFor(width: number, height: number, maxSide: number): ResizeAction | null {
  const w = Number.isFinite(width) && width > 0 ? width : 0;
  const h = Number.isFinite(height) && height > 0 ? height : 0;
  const longest = Math.max(w, h);
  if (longest <= 0 || longest <= maxSide) return null;
  return w >= h ? { resize: { width: maxSide } } : { resize: { height: maxSide } };
}

/** 이 단계 결과(data URL)가 한도 안에 드는지 */
export function fitsUploadStep(dataUrlLength: number, step: UploadStep): boolean {
  return dataUrlLength > 0 && dataUrlLength <= step.maxChars;
}

/** 단계 목록을 차례로 시도할 때, 다음 단계로 내려가야 하는지 */
export function shouldTryNextStep(dataUrlLength: number, index: number, steps: UploadStep[]): boolean {
  return index < steps.length - 1 && !fitsUploadStep(dataUrlLength, steps[index]);
}

/** 프리셋 이름을 안전하게 정한다 — 모르는 값이면 post */
export function presetFor(name?: string | null): UploadPreset {
  if (name === 'avatar' || name === 'post' || name === 'doc' || name === 'review') return UPLOAD_PRESETS[name];
  return UPLOAD_PRESETS.post;
}
