/**
 * 3D 스캔 USDZ 원격 공유 — 업로드 API 어댑터 (빌드 25 · 온디바이스 3D 스캔 M1 + 원격 보기)
 *
 *  · 로그인 상태(Authorization: Bearer <앱 세션 토큰>)여야 한다 — 서버가 본인 스캔만 받는다.
 *  · 나눠 올리기: POST /api/scans/shares { label, bytes } → 토큰 · 조각 크기
 *                → POST /api/scans/shares/:token/chunk?seq=N (원시 바이트 · 768KB)
 *                → POST /api/scans/shares/:token/complete → https://laim.co.kr/s/:token
 *  · expo/fetch 는 FormData 파일 파트를 거부(splatApi 와 같은 이유)하므로 조각을 원시 바이트로 보낸다.
 *    파일 전체를 메모리에 올리지 않고 expo-file-system FileHandle.readBytes 로 조각씩만 읽는다.
 *  · 「링크 끊기」는 DELETE /api/scans/shares/:token (본인만 · 404 는 이미 끊긴 것으로 처리).
 */
import { File, FileMode } from 'expo-file-system';

import { apiBaseUrl, getStoredToken } from '@/api/client';
import {
  SCAN_SHARE_API_PATH,
  SCAN_SHARE_CHUNK_BYTES,
  SCAN_SHARE_CHUNK_RETRIES,
  SCAN_SHARE_CHUNK_RETRY_DELAYS_MS,
  SCAN_SHARE_MAX_BYTES,
  formatScanShareBytes,
  parseScanShareComplete,
  parseScanShareSession,
  scanShareChunkCount,
  scanShareChunkRange,
  scanShareErrorText,
  type ScanShareCompleteResult,
} from '@/domain/scanShare';

export class ScanShareClientError extends Error {
  status: number;
  code: string;
  /** 실제로 받은 원문 오류 (진단용 — 화면에는 message 만 보여 준다) */
  detail?: string;

  constructor(status: number, code: string, message: string, detail?: string) {
    super(message);
    this.name = 'ScanShareClientError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const CREATE_TIMEOUT_MS = 20000;
const CHUNK_TIMEOUT_MS = 60000;
const COMPLETE_TIMEOUT_MS = 30000;
const DELETE_TIMEOUT_MS = 20000;

function sharesUrl(path = ''): string {
  return `${apiBaseUrl()}${SCAN_SHARE_API_PATH}${path}`;
}

function authHeaders(): Record<string, string> {
  try {
    const token = getStoredToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortLike(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null | undefined;
  if (!e) return false;
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true;
  return typeof e.message === 'string' && /abort/i.test(e.message);
}

async function timedFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  opts: { timeoutCode: string; networkCode: string },
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...init, signal: controller?.signal });
  } catch (err) {
    if (isAbortLike(err)) {
      throw new ScanShareClientError(408, opts.timeoutCode, scanShareErrorText(408, opts.timeoutCode));
    }
    throw new ScanShareClientError(0, opts.networkCode, scanShareErrorText(0, opts.networkCode));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function errorFromResponse(res: Response): Promise<ScanShareClientError> {
  let code = '';
  let message = '';
  let raw = '';
  try {
    const text = await res.text();
    raw = text.slice(0, 200);
    const payload = JSON.parse(text) as { code?: unknown; error?: unknown };
    if (typeof payload?.code === 'string') code = payload.code;
    if (typeof payload?.error === 'string') message = payload.error;
  } catch {
    /* JSON 이 아닌 응답 (Cloudflare 오류 페이지 등) — 상태 코드로 문구를 정한다 */
  }
  return new ScanShareClientError(res.status, code || 'unknown', scanShareErrorText(res.status, code || undefined, message), raw || message);
}

function isRetryableChunkError(err: unknown): boolean {
  if (!(err instanceof ScanShareClientError)) return false;
  if (err.status === 0 || err.status === 408 || err.status >= 500) return true;
  return err.code === 'upload_network' || err.code === 'upload_timeout';
}

async function retryChunk<T>(fn: (attempt: number) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= SCAN_SHARE_CHUNK_RETRIES; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= SCAN_SHARE_CHUNK_RETRIES || !isRetryableChunkError(err)) break;
      const delay = SCAN_SHARE_CHUNK_RETRY_DELAYS_MS[Math.min(attempt, SCAN_SHARE_CHUNK_RETRY_DELAYS_MS.length - 1)];
      await sleep(delay);
    }
  }
  throw lastErr;
}

/** 공유 세션 만들기 — POST /api/scans/shares */
async function createScanShare(label: string, bytes: number): Promise<{
  token: string;
  url: string;
  bytes: number;
  chunkBytes: number;
  totalChunks: number;
}> {
  const res = await timedFetch(
    sharesUrl(),
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ label, bytes }),
    },
    CREATE_TIMEOUT_MS,
    { timeoutCode: 'timeout', networkCode: 'network' },
  );
  if (!res.ok) throw await errorFromResponse(res);
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new ScanShareClientError(502, 'invalid_response', '서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  const session = parseScanShareSession(payload);
  if (!session) {
    throw new ScanShareClientError(502, 'invalid_response', '서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  return session;
}

/** 조각 하나 올리기 — POST /api/scans/shares/:token/chunk?seq=N (원시 바이트) */
async function uploadScanShareChunk(token: string, seq: number, bytes: Uint8Array): Promise<void> {
  const res = await timedFetch(
    sharesUrl(`/${token}/chunk?seq=${seq}`),
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/octet-stream',
        ...authHeaders(),
      },
      body: bytes as unknown as BodyInit,
    },
    CHUNK_TIMEOUT_MS,
    { timeoutCode: 'upload_timeout', networkCode: 'upload_network' },
  );
  if (!res.ok) throw await errorFromResponse(res);
  // 응답 본문(받은 조각 수)은 진행률 표시에만 쓰므로 읽지 못해도 성공으로 본다
  try {
    await res.text();
  } catch {
    /* 무시 */
  }
}

/** 마감 — POST /api/scans/shares/:token/complete */
async function completeScanShare(token: string): Promise<ScanShareCompleteResult> {
  const res = await timedFetch(
    sharesUrl(`/${token}/complete`),
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
      body: '{}',
    },
    COMPLETE_TIMEOUT_MS,
    { timeoutCode: 'upload_timeout', networkCode: 'upload_network' },
  );
  if (!res.ok) throw await errorFromResponse(res);
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new ScanShareClientError(502, 'invalid_response', '서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  const out = parseScanShareComplete(payload);
  if (!out) {
    throw new ScanShareClientError(502, 'invalid_response', '서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  return out;
}

/** 공유 링크 끊기 — DELETE /api/scans/shares/:token (이미 없으면 404 → 성공으로 본다) */
export async function deleteScanShare(token: string): Promise<boolean> {
  if (!/^[0-9a-f]{32}$/.test(token)) return false;
  let res: Response;
  try {
    res = await timedFetch(
      sharesUrl(`/${token}`),
      { method: 'DELETE', headers: { Accept: 'application/json', ...authHeaders() } },
      DELETE_TIMEOUT_MS,
      { timeoutCode: 'timeout', networkCode: 'network' },
    );
  } catch (err) {
    throw err;
  }
  if (res.status === 404) return true;
  if (!res.ok) throw await errorFromResponse(res);
  return true;
}

export interface ScanShareUploadResult {
  token: string;
  url: string;
  bytes: number;
  chunks: number;
}

export interface ScanShareUploadOptions {
  /** 조각을 다 올린 수 / 전체 — 화면 진행 문구용 */
  onProgress?: (doneChunks: number, totalChunks: number) => void;
}

/**
 * 로컬 USDZ(file://…/laim-scans/<id>.usdz)를 라임 서버에 나눠 올리고 공유 링크를 돌려준다.
 *  · 로그인 필요 · 최대 60MB.
 *  · 실패하면 만들던 공유 세션을 조용히 지우고 오류를 던진다 (ScanShareClientError.message 가 사용자 문구).
 */
export async function uploadScanShare(
  uri: string,
  label: string,
  opts?: ScanShareUploadOptions,
): Promise<ScanShareUploadResult> {
  if (!uri) {
    throw new ScanShareClientError(400, 'file_missing', '3D 파일이 기기에 없어요. 다시 스캔해 주세요.');
  }
  let file: File;
  try {
    file = new File(uri);
  } catch {
    throw new ScanShareClientError(400, 'file_missing', '3D 파일이 기기에 없어요. 다시 스캔해 주세요.');
  }
  if (!file.exists) {
    throw new ScanShareClientError(400, 'file_missing', '3D 파일이 기기에 없어요. 다시 스캔해 주세요.');
  }
  const totalBytes = Number(file.size);
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    throw new ScanShareClientError(400, 'file_missing', '3D 파일이 비어 있어요. 다시 스캔해 주세요.');
  }
  if (totalBytes > SCAN_SHARE_MAX_BYTES) {
    throw new ScanShareClientError(
      413,
      'payload_too_large',
      `3D 파일이 너무 커요(${formatScanShareBytes(totalBytes)} · 최대 60MB). 더 가벼운 스캔을 공유해 주세요.`,
    );
  }
  if (!getStoredToken()) {
    throw new ScanShareClientError(401, 'unauthorized', scanShareErrorText(401));
  }

  const report = (done: number, total: number) => {
    try {
      opts?.onProgress?.(done, total);
    } catch {
      /* 진행 콜백 오류가 업로드를 막지 않게 */
    }
  };

  const session = await createScanShare(label, totalBytes);
  const chunkBytes = session.chunkBytes > 0 ? session.chunkBytes : SCAN_SHARE_CHUNK_BYTES;
  const totalChunks = scanShareChunkCount(totalBytes, chunkBytes);
  report(0, totalChunks);

  try {
    const handle = file.open(FileMode.ReadOnly);
    try {
      for (let seq = 0; seq < totalChunks; seq += 1) {
        const { offset, length } = scanShareChunkRange(seq, totalBytes, chunkBytes);
        if (length <= 0) {
          throw new ScanShareClientError(400, 'file_read_failed', '3D 파일을 읽지 못했어요. 다시 스캔해 주세요.');
        }
        handle.offset = offset;
        const bytes = await handle.readBytes(length);
        if (!bytes || bytes.byteLength !== length) {
          throw new ScanShareClientError(400, 'file_read_failed', '3D 파일을 읽지 못했어요. 다시 스캔해 주세요.');
        }
        await retryChunk(() => uploadScanShareChunk(session.token, seq, bytes));
        report(seq + 1, totalChunks);
      }
    } finally {
      try {
        handle.close();
      } catch {
        /* 이미 닫힘 */
      }
    }

    const done = await completeScanShare(session.token);
    return { token: done.token, url: done.url, bytes: done.bytes, chunks: done.chunks };
  } catch (err) {
    // 중간에 실패하면 만들던 공유 세션을 지워 둔다 (조각이 D1 에 남지 않게)
    try {
      await deleteScanShare(session.token);
    } catch {
      /* 정리 실패는 원래 오류를 가리지 않는다 */
    }
    throw err;
  }
}
