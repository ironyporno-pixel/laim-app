/**
 * 채팅 사진·영상 첨부 규칙 — 순수 함수만 모아 둔 모듈 (단위 테스트 대상)
 *
 * 서버 `laim-web/functions/_lib/chatMedia.ts` 와 같은 한도를 쓴다.
 *  · 사진: 최대 3장 · 한 장 ≤ 60만 자(data URL) · 합계 ≤ 150만 자 — 1600px 내외 JPEG
 *  · 영상: 60초 이하 · 30MB 이하 · MP4/QuickTime — R2(CHAT_MEDIA)가 켜졌을 때만 앱이 보여 준다
 */

import type { ChatMessage, PendingChatVideo, RoomStatus } from './types';

export const CHAT_MAX_PHOTOS = 3;
export const CHAT_PHOTO_MAX_SIDE = 1600;
/** 한 장 data URL 길이 목표 (서버 한도 600,000자보다 여유 있게) */
export const CHAT_PHOTO_MAX_DATA_URL_CHARS = 450_000;
export const CHAT_PHOTO_MAX_TOTAL_CHARS = 1_500_000;
export const CHAT_VIDEO_MAX_BYTES = 30_000_000;
export const CHAT_VIDEO_MAX_MS = 60_000;

export interface ChatPhotoStep {
  /** 긴 변 기준 리사이즈 (px) */
  resizeSide: number;
  /** JPEG 압축 품질 0~1 */
  compress: number;
}

/** 사진 줄이는 순서 — 1600px 0.62 → 1600px 0.45 → 1200px 0.45 (첫 결과가 한도 안이면 거기서 멈춘다) */
export const CHAT_PHOTO_STEPS: ChatPhotoStep[] = [
  { resizeSide: 1600, compress: 0.62 },
  { resizeSide: 1600, compress: 0.45 },
  { resizeSide: 1200, compress: 0.45 },
];

/** 남은 사진 자리 (최대 3장) */
export function remainingPhotoSlots(current: number): number {
  return Math.max(0, CHAT_MAX_PHOTOS - Math.max(0, Math.floor(current || 0)));
}

/** 이 사진 data URL 이 서버 한도 안인지 */
export function fitsChatPhoto(dataUrl: string): boolean {
  return dataUrl.length > 0 && dataUrl.length <= CHAT_PHOTO_MAX_DATA_URL_CHARS;
}

/** 보내기 전 미리보기 요약 — 예: '사진 2장', '영상', '사진 1장 · 영상' */
export function chatAttachmentLabel(imageCount: number, hasVideo: boolean): string {
  const parts: string[] = [];
  if (imageCount > 0) parts.push(`사진 ${imageCount}장`);
  if (hasVideo) parts.push('영상');
  return parts.join(' · ');
}

/**
 * 입력줄 보내기 버튼 활성 여부 — 글이 있거나 사진·영상이 붙어 있으면 보낼 수 있다.
 * 취소된 방(status '취소')은 서버가 409 로 거절하므로 보내기 전에 잠근다.
 */
export function canSendChatMessage(
  text: string,
  imageCount: number,
  hasVideo: boolean,
  roomStatus?: RoomStatus,
): boolean {
  if (roomStatus === '취소') return false;
  return text.trim().length > 0 || imageCount > 0 || hasVideo;
}

/** 영상 길이 표시 — 42,000 → '0:42' · 125,400 → '2:05' */
export function formatVideoDuration(ms: number): string {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** 영상이 보내기 한도를 넘으면 안내 문구, 괜찮으면 null */
export function chatVideoProblem(input: { durationMs?: number; fileSize?: number }): string | null {
  if ((input.durationMs ?? 0) > CHAT_VIDEO_MAX_MS + 1500) {
    return '영상은 60초 이하로 잘라 보내 주세요.';
  }
  if ((input.fileSize ?? 0) > CHAT_VIDEO_MAX_BYTES) {
    return '영상이 너무 커요. 60초 이하로 짧게 잘라 보내 주세요.';
  }
  return null;
}

/** 업로드 진행률 0~1 → '영상 올리는 중 42%' */
export function uploadProgressLabel(ratio: number): string {
  const pct = Math.min(100, Math.max(0, Math.round((Number(ratio) || 0) * 100)));
  return `영상 올리는 중 ${pct}%`;
}

/** 체험 모드 자동 답장 — 사진·영상을 받았을 때 (글 메시지면 null → 기존 풀 사용) */
export function demoReplyForMedia(hasVideo: boolean, imageCount: number): string | null {
  if (hasVideo) return '영상 잘 봤어요! 현장 분위기가 한눈에 들어오네요.';
  if (imageCount > 0) return '사진 잘 받았어요! 여기 시공 상태가 깔끔하네요.';
  return null;
}

/**
 * 낙관적(tmp-) 메시지와 서버 확인본을 맞추는 지문.
 * mergeServerRoom 이 "이 tmp- 는 이제 서버에 들어갔다"를 판단할 때 쓴다.
 */
export function chatMessageFingerprint(m: Pick<ChatMessage, 'text' | 'images' | 'video'>): string {
  const text = (m.text ?? '').trim();
  if (m.video) return `v|${text}|${m.video.durationMs ?? 0}`;
  if (m.images && m.images.length > 0) {
    return `i|${text}|${m.images.length}|${m.images[0]}`;
  }
  return `t|${text}`;
}

/** 서버 DTO 의 상대 경로(/api/chat-media/…)를 API 주소 기준 절대 주소로 바꾼다 */
export function resolveMediaUrl(url: string, apiBase: string): string {
  if (!url) return url;
  if (/^(https?:|data:|file:|blob:|content:)/i.test(url)) return url;
  const root = apiBase.replace(/\/api\/?$/i, '').replace(/\/+$/, '');
  return `${root}${url.startsWith('/') ? '' : '/'}${url}`;
}

/** 실패한 메시지가 다시 보낼 수 있는 상태인지 */
export function canRetryChatMessage(m: ChatMessage): boolean {
  return m.id.startsWith('tmp-') && m.pending === 'failed' && !!(m.localVideo || (m.images && m.images.length) || m.text.trim());
}

/** 실패한 tmp 메시지가 영상 업로드부터 다시 해야 하는지 */
export function needsVideoUpload(m: ChatMessage): m is ChatMessage & { localVideo: PendingChatVideo } {
  return !!m.localVideo;
}
