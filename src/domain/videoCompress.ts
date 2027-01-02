/**
 * 영상 업로드 자동 압축 — 공통 규칙 (2027-01-02 · 무료 OTA · 새 네이티브 패키지 0)
 *
 *  · 아이폰은 expo-image-picker(이미 빌드에 있음)의 iOS 내장 익스포트 프리셋으로 고르는 순간 다시 압축한다.
 *    프리셋: H264_1280x720 (H.264 · 720p) — 앨범에서 고르면 자르기 화면(allowsEditing)에서 60초로 자르고
 *    그 해상도로 내보낸다. 카메라는 촬영 자체를 60초·Medium 화질로 제한한다.
 *  · 최대 길이 60초 · 최대 용량 30MB — 넘으면 친절한 한국어 안내를 돌려주고 보내지 않는다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/videoCompress.test.mjs`.
 */

export const VIDEO_COMPRESS_LIMITS = {
  /** 최대 길이 (ms) */
  maxDurationMs: 60_000,
  /** 최대 파일 크기 (bytes) — 서버 CHAT_VIDEO_MAX_BYTES 와 같은 30MB */
  maxBytes: 30_000_000,
  /** iOS 익스포트 프리셋 이름 (expo-image-picker VideoExportPreset.H264_1280x720) */
  presetName: 'H264_1280x720',
  /** 화면에 보여 줄 화질 표기 */
  presetLabel: '720p (H.264)',
} as const;

/** 사용자에게 보여 줄 한도 문구 — '최대 60초 · 30MB' */
export const VIDEO_LIMIT_TEXT = '최대 60초 · 30MB';

/** 길이 초과 안내 */
export const VIDEO_TOO_LONG_MESSAGE =
  '영상은 60초까지 보낼 수 있어요. 길이를 줄여 다시 골라 주세요. (고를 때 720p로 자동 압축돼요)';
/** 용량 초과 안내 */
export const VIDEO_TOO_LARGE_MESSAGE =
  '영상은 30MB까지 보낼 수 있어요. 더 짧게 찍거나 화질을 낮춰 다시 골라 주세요. (고를 때 720p로 자동 압축돼요)';

export interface PickedVideoInfo {
  durationMs?: number | null;
  fileSize?: number | null;
}

export interface PickedVideoCheck {
  ok: boolean;
  error: string;
  /** 길이를 넘었는지 · 용량을 넘었는지 */
  tooLong: boolean;
  tooLarge: boolean;
}

/**
 * 고른 영상이 보낼 수 있는 크기·길이인지 — 길이 60초(+1.5초 여유) · 용량 30MB.
 *  · 기기가 길이·용량을 안 알려 주면(null/0) 통과로 본다(확인할 수 없는 값을 이유로 막지 않는다).
 */
export function checkPickedVideo(info: PickedVideoInfo | null | undefined): PickedVideoCheck {
  const durationMs = Number(info?.durationMs ?? 0) || 0;
  const fileSize = Number(info?.fileSize ?? 0) || 0;
  const tooLong = durationMs > VIDEO_COMPRESS_LIMITS.maxDurationMs + 1500;
  const tooLarge = fileSize > VIDEO_COMPRESS_LIMITS.maxBytes;
  const error = tooLong ? VIDEO_TOO_LONG_MESSAGE : tooLarge ? VIDEO_TOO_LARGE_MESSAGE : '';
  return { ok: !tooLong && !tooLarge, error, tooLong, tooLarge };
}

/** 문제가 있으면 안내 문구, 없으면 '' */
export function pickedVideoProblem(info: PickedVideoInfo | null | undefined): string {
  return checkPickedVideo(info).error;
}

/** 파일 크기 표기 — '12.4MB' / '820KB' */
export function videoSizeText(bytes: number | null | undefined): string {
  const n = Math.max(0, Number(bytes) || 0);
  if (n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(n / 1000))}KB`;
}

/** 영상 길이 표기 — '0:42' */
export function videoDurationText(ms: number | null | undefined): string {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** 영상 정보 한 줄 — '0:42 · 12.4MB · 720p' (아는 값만) */
export function videoInfoLine(info: PickedVideoInfo | null | undefined): string {
  const parts: string[] = [];
  if ((Number(info?.durationMs) || 0) > 0) parts.push(videoDurationText(info?.durationMs));
  const size = videoSizeText(info?.fileSize);
  if (size) parts.push(size);
  parts.push(VIDEO_COMPRESS_LIMITS.presetLabel);
  return parts.join(' · ');
}
