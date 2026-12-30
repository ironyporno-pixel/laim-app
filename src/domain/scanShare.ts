/**
 * 3D 스캔 USDZ 원격 공유 링크 — 순수 함수 (React Native 의존 없음 → node 테스트)
 *
 *  흐름: 방 스캔(RoomPlan) 저장 → 「링크 공유」 → 앱이 laim-scans/<id>.usdz 를 768KB 조각으로 나눠 올림
 *        → 추측 불가능한 토큰 링크 https://laim.co.kr/s/<token> 을 받아 복사·공유
 *        → 받는 사람은 로그인 없이 아이폰 사파리에서 AR Quick Look 으로 실제 공간에 띄워 본다.
 *
 *  서버(laim-web): POST /api/scans/shares · /:token/chunk?seq=N · /:token/complete · DELETE /:token
 *                  공개 페이지 GET /s/:token · USDZ GET /s/:token/model.usdz
 *  · 설계서 docs/3d-scan-ondevice-design.md §5-M1 의 "원격 보기" 로 편입(2026-12-30).
 */

export const SCAN_SHARE_ORIGIN = 'https://laim.co.kr';
/** API 경로 — app 은 apiBaseUrl() + 이 경로 (기본 https://laim.co.kr/api) */
export const SCAN_SHARE_API_PATH = '/scans/shares';
/** 서버 조각 크기(768KB)와 같은 기본값 — 서버가 응답의 chunk_bytes 로 알려 준다 */
export const SCAN_SHARE_CHUNK_BYTES = 786_432;
export const SCAN_SHARE_MAX_BYTES = 60 * 1024 * 1024;
export const SCAN_SHARE_LABEL_MAX = 60;
/** 32자리 hex(128비트) 토큰 */
export const SCAN_SHARE_TOKEN_RE = /^[0-9a-f]{32}$/;
/** 조각 업로드 재시도 횟수(네트워크·타임아웃·5xx 만) · 대기 간격 */
export const SCAN_SHARE_CHUNK_RETRIES = 2;
export const SCAN_SHARE_CHUNK_RETRY_DELAYS_MS = [800, 2000];

/** 공유 링크 주소 — https://laim.co.kr/s/<token> */
export function scanShareViewerUrl(token: string): string {
  return `${SCAN_SHARE_ORIGIN}/s/${token}`;
}

export function isValidScanShareToken(v: unknown): v is string {
  return typeof v === 'string' && SCAN_SHARE_TOKEN_RE.test(v);
}

/** https://laim.co.kr/s/<32자리 hex> 인지 */
export function isValidScanShareUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = /^https:\/\/laim\.co\.kr\/s\/([0-9a-f]{32})$/.exec(v.trim());
  return !!m;
}

/** 전체 바이트 → 조각 수 (1 이상이면 1개부터) */
export function scanShareChunkCount(totalBytes: number, chunkBytes: number = SCAN_SHARE_CHUNK_BYTES): number {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return 0;
  const c = Number.isFinite(chunkBytes) && chunkBytes > 0 ? Math.floor(chunkBytes) : SCAN_SHARE_CHUNK_BYTES;
  return Math.ceil(totalBytes / c);
}

/** seq 번째 조각의 파일 안 위치(offset)와 길이 — 마지막 조각만 짧다 */
export function scanShareChunkRange(
  seq: number,
  totalBytes: number,
  chunkBytes: number = SCAN_SHARE_CHUNK_BYTES,
): { offset: number; length: number } {
  const c = Number.isFinite(chunkBytes) && chunkBytes > 0 ? Math.floor(chunkBytes) : SCAN_SHARE_CHUNK_BYTES;
  const offset = Math.max(0, Math.floor(seq)) * c;
  const length = Math.max(0, Math.min(c, totalBytes - offset));
  return { offset, length };
}

/** 스캔 이름을 공유 라벨로 — 공백 정리 · 제어문자 제거 · 60자 제한 (빈 값이면 '') */
export function scanShareLabelFor(name: string | null | undefined): string {
  if (typeof name !== 'string') return '';
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > SCAN_SHARE_LABEL_MAX ? clean.slice(0, SCAN_SHARE_LABEL_MAX).trim() : clean;
}

/** 파일 크기 표기 — '820KB' · '24.3MB' */
export function formatScanShareBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${Math.floor(bytes)}B`;
}

/** 업로드 진행 문구 — '올리는 중 3 / 12 (25%)' · 다 올리면 '마무리 중…' */
export function formatScanShareProgress(doneChunks: number, totalChunks: number): string {
  const total = Math.max(1, Math.floor(totalChunks));
  const done = Math.max(0, Math.min(total, Math.floor(doneChunks)));
  if (done >= total) return '공유 링크 마무리 중…';
  const pct = Math.round((done / total) * 100);
  return `올리는 중 ${done} / ${total} (${pct}%)`;
}

export interface ScanShareSession {
  token: string;
  url: string;
  bytes: number;
  chunkBytes: number;
  totalChunks: number;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** POST /api/scans/shares 응답 해석 — 이상하면 null */
export function parseScanShareSession(payload: unknown): ScanShareSession | null {
  if (!isObj(payload)) return null;
  const token = typeof payload.token === 'string' ? payload.token : '';
  if (!isValidScanShareToken(token)) return null;
  const bytes = Number(payload.bytes);
  const chunkBytes = Number(payload.chunk_bytes);
  const totalChunks = Number(payload.total_chunks);
  if (!Number.isInteger(bytes) || bytes < 1) return null;
  if (!Number.isInteger(chunkBytes) || chunkBytes < 1 || chunkBytes > SCAN_SHARE_CHUNK_BYTES) return null;
  if (!Number.isInteger(totalChunks) || totalChunks < 1) return null;
  if (totalChunks !== scanShareChunkCount(bytes, chunkBytes)) return null;
  const url =
    typeof payload.url === 'string' && isValidScanShareUrl(payload.url) ? payload.url : scanShareViewerUrl(token);
  return { token, url, bytes, chunkBytes, totalChunks };
}

export interface ScanShareCompleteResult {
  token: string;
  url: string;
  bytes: number;
  chunks: number;
}

/** POST /api/scans/shares/:token/complete 응답 해석 — 이상하면 null */
export function parseScanShareComplete(payload: unknown): ScanShareCompleteResult | null {
  if (!isObj(payload)) return null;
  const token = typeof payload.token === 'string' ? payload.token : '';
  if (!isValidScanShareToken(token)) return null;
  const bytes = Number(payload.bytes);
  const chunks = Number(payload.chunks);
  if (!Number.isInteger(bytes) || bytes < 1) return null;
  const url =
    typeof payload.url === 'string' && isValidScanShareUrl(payload.url) ? payload.url : scanShareViewerUrl(token);
  return { token, url, bytes, chunks: Number.isInteger(chunks) && chunks > 0 ? chunks : 0 };
}

/**
 * 서버 오류 → 사용자 문구. 서버가 보낸 한국어 오류(error)가 있으면 우선 쓴다.
 *  · 401 → 로그인 안내 · 404 → 링크 없음 · 409 share_closed/share_incomplete · 413 → 용량
 */
export function scanShareErrorText(status: number, code?: string, serverMessage?: string): string {
  const custom = typeof serverMessage === 'string' ? serverMessage.trim() : '';
  if (status === 401) return '공유 링크는 로그인 후 만들 수 있어요. 마이 탭에서 먼저 로그인해 주세요.';
  if (code === 'not_found' || status === 404) return '공유 링크를 찾지 못했어요. 이미 끊긴 링크일 수 있어요.';
  if (code === 'share_closed') return '이미 공유 링크가 완성됐어요.';
  if (code === 'share_incomplete') return '3D 파일이 다 올라가지 않았어요. 다시 시도해 주세요.';
  if (status === 413 || code === 'payload_too_large') return custom || '3D 파일이 너무 커요(최대 60MB). 더 가벼운 스캔을 공유해 주세요.';
  if (status === 408 || code === 'timeout' || code === 'upload_timeout') return '시간이 오래 걸려 멈췄어요. 네트워크를 확인하고 다시 시도해 주세요.';
  if (status === 0 || code === 'network' || code === 'upload_network') return '네트워크에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.';
  if (custom) return custom;
  if (status >= 500) return '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
  return '공유 링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
}
