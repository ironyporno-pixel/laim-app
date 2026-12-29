/**
 * 걷기 스캔 3D 복원 API 호출 — laim.co.kr 프록시(/api/splat/jobs)를 거쳐 Modal GPU 서버로 간다.
 *
 *  · 토큰(SPLAT_API_TOKEN)은 서버에만 있고 앱에는 내려오지 않는다.
 *  · 업로드는 multipart/form-data: images(프레임 JPEG들) + quality.
 *    ※ 2026-12-28(IMG_5182 · 나눠 올리기 0장 실패): 전역 fetch 는 Expo SDK 58 의 expo/fetch 이고,
 *      expo/fetch 는 React Native FormData 의 `{ uri, name, type }` 파일 파트를
 *      `Unsupported FormDataPart implementation` 예외로 거부한다 → FormData 대신
 *      파일 바이트(expo-file-system File.bytes())로 multipart 본문을 직접 조립해 보낸다.
 *  · 로그인해 두었으면 Authorization: Bearer <앱 세션 토큰> 을 함께 보낸다 — 서버가 잡 주인을 기억해
 *    3D 가 완성됐을 때 앱을 닫아 두어도 완성 푸시를 보내 준다 (토큰이 없으면 지금처럼 익명 잡).
 */
import { File } from 'expo-file-system';

import { getStoredToken } from '@/api/client';
import {
  SPLAT_JOBS_URL,
  SPLAT_MULTIPART_FRAME_FIELD,
  SPLAT_MULTIPART_FRAME_TYPE,
  SPLAT_SERVER_URL,
  SPLAT_SERVER_WAKE_URL,
  SPLAT_UPLOADS_URL,
  SPLAT_UPLOAD_CHUNK_MAX_FRAMES,
  WALK_SPLAT_CHUNK_RETRIES,
  buildSplatMultipartBody,
  createSplatMultipartBoundary,
  isValidSplatJobId,
  parseSplatJobsInfo,
  parseSplatJobStatus,
  parseSplatServerStatus,
  planSplatUploadChunks,
  splatChunkRetryDelayMs,
  splatErrorText,
  splatFramePartName,
  splatJobStatusUrl,
  splatMultipartContentType,
  splatUploadChunkUrl,
  splatUploadCommitUrl,
  walkSplatErrorRetryable,
  type SplatJobStatus,
  type SplatJobsInfo,
  type SplatMultipartPart,
  type SplatQuality,
  type SplatServerStatus,
} from '@/domain/walkScan';

export class SplatClientError extends Error {
  code: string;
  status: number;
  /** 실제로 받은 원문 오류 (진단용 · 화면에는 안 보여 준다) */
  detail?: string;
  /** commit 이 503 splat_waking 으로 끝났을 때 — 사진을 다 올려 둔 upload_id (다시 올리지 않고 이 세션으로 commit 만 다시 부른다) */
  uploadId?: string;

  constructor(status: number, code: string, message: string, detail?: string) {
    super(message);
    this.name = 'SplatClientError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/** 로그인 세션 토큰이 있으면 Authorization 헤더 — 없으면 빈 객체(익명 잡으로 동작) */
function authHeaders(): Record<string, string> {
  try {
    const token = getStoredToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function isAbortLike(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null | undefined;
  if (!e) return false;
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true;
  return typeof e.message === 'string' && /abort/i.test(e.message);
}

function rawErrorDetail(err: unknown): string {
  if (!err) return '';
  const e = err as { name?: string; message?: string };
  const msg = typeof e?.message === 'string' ? e.message : String(err);
  return `${e?.name ? `${e.name}: ` : ''}${msg}`.slice(0, 200);
}

/** fetch 자체가 실패(연결 끊김 · 타임아웃)했을 때 — 원인을 뭉개지 않고 코드로 남긴다 */
function fetchFailure(err: unknown, opts: { timeoutCode: string; networkCode: string }): SplatClientError {
  if (isAbortLike(err)) {
    return new SplatClientError(408, opts.timeoutCode, splatErrorText(408, opts.timeoutCode), rawErrorDetail(err));
  }
  return new SplatClientError(0, opts.networkCode, splatErrorText(0, opts.networkCode), rawErrorDetail(err));
}

/**
 * 업로드 최대 대기 — 빌드 23에서 프레임 상한을 풀어 수백 장(수십~수백 MB)을 올릴 수 있으므로 10분으로 늘렸다.
 * (서버 업로드 용량 상한을 올리기 전에는 120장 이상에서 서버가 413 으로 거절한다)
 */
const UPLOAD_TIMEOUT_MS = 600000;
const STATUS_TIMEOUT_MS = 15000;
/** 잡 상태 조회 — done 응답은 그 자리에서 결과 보관(R2/D1)까지 끝내므로 넉넉하게 */
const JOB_STATUS_TIMEOUT_MS = 60000;
/** 서버 상태·기동 요청 — SaladCloud API 왕복 포함 */
const SERVER_TIMEOUT_MS = 25000;

async function errorFromResponse(res: Response): Promise<SplatClientError> {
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
    /* JSON 이 아닌 응답 (Cloudflare 오류 페이지 등) — 상태 코드로 원인을 정한다 */
  }
  if (!code) {
    if (res.status === 413) code = 'payload_too_large';
    else if (res.status === 404) code = 'not_found';
    else if (res.status === 400) code = 'bad_request';
    else if (res.status >= 500) code = 'server_error';
    else code = 'unknown';
  }
  return new SplatClientError(res.status, code, splatErrorText(res.status, code, message), raw || message);
}

/**
 * 3D 복원 서버 준비 정보 — GET /api/splat/jobs
 *  · configured=false → 서버 측 설정 자체가 없음 ("준비 중" 안내)
 *  · autoPower=true   → 꺼져 있어도 [3D로 만들기] 를 누르면 자동으로 켜진다
 *  · null → 확인 자체를 못 함 (오프라인 등)
 */
export async function fetchSplatJobsInfo(): Promise<SplatJobsInfo | null> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS) : null;
    try {
      const res = await fetch(SPLAT_JOBS_URL, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      return parseSplatJobsInfo(await res.json());
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * 3D 복원 서버가 설정돼 있는지 미리 확인 (구버전 호출 호환).
 *  · true  → 바로 올릴 수 있음
 *  · false → 서버 측 SPLAT_API_TOKEN / SPLAT_API_URL 미설정 ("준비 중")
 *  · null  → 확인 자체를 못 함 (오프라인 등) — 업로드해 보면 알 수 있음
 */
export async function fetchSplatReady(): Promise<boolean | null> {
  const info = await fetchSplatJobsInfo();
  return info ? info.configured : null;
}

/** 3D 서버(GPU) 현재 상태 — GET /api/splat/server (켜지 않는다 · 여는 동안 폴링) */
export async function fetchSplatServer(): Promise<SplatServerStatus | null> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), SERVER_TIMEOUT_MS) : null;
    try {
      const res = await fetch(SPLAT_SERVER_URL, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      return parseSplatServerStatus(await res.json());
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * 3D 서버 자동 켜기 — POST /api/splat/server/wake (idempotent)
 *  · state='ready'    → 바로 업로드
 *  · state='starting' → 폴링하며 기다렸다가 ready 가 되면 자동 업로드
 */
export async function wakeSplatServer(): Promise<SplatServerStatus> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), SERVER_TIMEOUT_MS) : null;
  let res: Response;
  try {
    res = await fetch(SPLAT_SERVER_WAKE_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', ...authHeaders() },
      signal: controller?.signal,
    });
  } catch (err) {
    throw fetchFailure(err, { timeoutCode: 'splat_unreachable', networkCode: 'splat_unreachable' });
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw await errorFromResponse(res);
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  const status = parseSplatServerStatus(payload);
  if (!status) throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  return status;
}

/** 걷기 스캔 프레임 업로드 진행 — 서버가 받은 장수 / 보내는 전체 장수 */
export type SplatUploadProgress = (uploaded: number, total: number) => void;
export interface SplatUploadOptions {
  /** 프레임별 파일 바이트 (알 수 있으면 4MB 목표로 묶음을 나눈다) */
  sizes?: (number | null | undefined)[];
  onProgress?: SplatUploadProgress;
}

/** 한 묶음(1~4장) 업로드 타임아웃 · commit · 업로드 시작 */
const CHUNK_TIMEOUT_MS = 120000;
const COMMIT_TIMEOUT_MS = 180000;
const UPLOAD_CREATE_TIMEOUT_MS = 60000;
/** commit 재시도 횟수 (클라이언트가 서버에 닿지 못한 경우만 — 서버가 이미 받았으면 중복 commit 이 같은 잡을 돌려준다) */
const COMMIT_RETRIES = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    throw fetchFailure(err, opts);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function retryAsync<T>(
  fn: (attempt: number) => Promise<T>,
  opts: { retries: number; retryable: (err: unknown) => boolean; onRetry?: (attempt: number) => void },
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= opts.retries; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= opts.retries || !opts.retryable(err)) break;
      opts.onRetry?.(attempt);
      await sleep(splatChunkRetryDelayMs(attempt));
    }
  }
  throw lastErr;
}

function uploadErrorStatus(err: unknown): { status: number; code: string } {
  if (err instanceof SplatClientError) return { status: err.status, code: err.code };
  return { status: 0, code: 'unknown' };
}

/** 나눠 올리기 시작 — POST /api/splat/uploads → { uploadId } · 404 면 null (서버에 기능이 없어 기존 업로드로 폴백) */
async function createChunkedUpload(quality: SplatQuality): Promise<{ uploadId: string; chunkSize: number } | null> {
  const res = await timedFetch(
    SPLAT_UPLOADS_URL,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ quality }),
    },
    UPLOAD_CREATE_TIMEOUT_MS,
    { timeoutCode: 'splat_unreachable', networkCode: 'splat_unreachable' },
  );
  // 나눠 올리기 엔드포인트가 없는 구서버(404)일 때만 통째 업로드로 폴백한다
  if (res.status === 404) return null;
  if (!res.ok) throw await errorFromResponse(res);
  let payload: { upload_id?: unknown; chunk_size?: unknown };
  try {
    payload = (await res.json()) as { upload_id?: unknown; chunk_size?: unknown };
  } catch {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  const uploadId = typeof payload?.upload_id === 'string' ? payload.upload_id : '';
  if (!/^[0-9a-f]{24}$/.test(uploadId)) {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  const rawChunk = Number(payload?.chunk_size);
  const chunkSize = Number.isFinite(rawChunk) && rawChunk >= 1 ? Math.min(SPLAT_UPLOAD_CHUNK_MAX_FRAMES + 4, Math.floor(rawChunk)) : SPLAT_UPLOAD_CHUNK_MAX_FRAMES;
  return { uploadId, chunkSize };
}

/** 로컬 프레임 파일(uri)을 바이트로 읽는다 — 못 읽으면 files_missing(다시 찍기) */
async function readFrameBytes(uri: string): Promise<Uint8Array> {
  try {
    const file = new File(uri);
    const bytes = await file.bytes();
    if (!bytes || bytes.byteLength === 0) throw new Error('empty frame');
    return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayLike<number>);
  } catch {
    throw new SplatClientError(400, 'files_missing', splatErrorText(400, 'files_missing'));
  }
}

/** 한 묶음(1~4장) 전송 → 서버가 받은 누적 장수(없으면 null) */
async function sendUploadChunk(uploadId: string, frames: string[], indices: number[]): Promise<number | null> {
  // expo/fetch 는 FormData 의 { uri } 파일 파트를 거부한다 → 파일 바이트로 multipart 본문을 직접 조립한다
  const boundary = createSplatMultipartBoundary();
  const parts: SplatMultipartPart[] = [];
  for (const idx of indices) {
    parts.push({
      field: SPLAT_MULTIPART_FRAME_FIELD,
      filename: splatFramePartName(idx),
      contentType: SPLAT_MULTIPART_FRAME_TYPE,
      bytes: await readFrameBytes(frames[idx]),
    });
  }
  const body = buildSplatMultipartBody(parts, boundary);
  const res = await timedFetch(
    splatUploadChunkUrl(uploadId),
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': splatMultipartContentType(boundary), ...authHeaders() },
      body: body as unknown as BodyInit,
    },
    CHUNK_TIMEOUT_MS,
    { timeoutCode: 'upload_timeout', networkCode: 'upload_network' },
  );
  if (!res.ok) throw await errorFromResponse(res);
  try {
    const payload = (await res.json()) as { received_count?: unknown };
    const n = Number(payload?.received_count);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  } catch {
    return null;
  }
}

/** 나눠 올린 사진들을 GPU 로 한 번에 → job_id (스테이징된 세션으로 commit 만 다시 부를 때도 쓴다) */
export async function commitChunkedUpload(uploadId: string, quality: SplatQuality): Promise<string> {
  const res = await timedFetch(
    splatUploadCommitUrl(uploadId),
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ quality }),
    },
    COMMIT_TIMEOUT_MS,
    { timeoutCode: 'upload_timeout', networkCode: 'upload_network' },
  );
  if (!res.ok) throw await errorFromResponse(res);
  let payload: { job_id?: unknown };
  try {
    payload = (await res.json()) as { job_id?: unknown };
  } catch {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  const jobId = typeof payload?.job_id === 'string' ? payload.job_id : '';
  if (!isValidSplatJobId(jobId)) {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  return jobId;
}

/** 예전 한 번에 통째 업로드 — 구서버(나눠 올리기 404) 폴백 전용 */
async function uploadWalkFramesSingle(frames: string[], quality: SplatQuality): Promise<string> {
  const boundary = createSplatMultipartBoundary();
  const parts: SplatMultipartPart[] = [{ field: 'quality', value: quality }];
  for (let i = 0; i < frames.length; i += 1) {
    parts.push({
      field: SPLAT_MULTIPART_FRAME_FIELD,
      filename: splatFramePartName(i),
      contentType: SPLAT_MULTIPART_FRAME_TYPE,
      bytes: await readFrameBytes(frames[i]),
    });
  }
  const body = buildSplatMultipartBody(parts, boundary);

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS) : null;
  let res: Response;
  try {
    res = await fetch(SPLAT_JOBS_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': splatMultipartContentType(boundary), ...authHeaders() },
      body: body as unknown as BodyInit,
      signal: controller?.signal,
    });
  } catch (err) {
    // 연결 끊김(Network request failed)과 업로드 타임아웃을 구분한다 — "네트워크를 확인해 주세요"로 뭉개지 않는다
    throw fetchFailure(err, { timeoutCode: 'upload_timeout', networkCode: 'upload_network' });
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!res.ok) throw await errorFromResponse(res);
  let payload: { ok?: unknown; job_id?: unknown };
  try {
    payload = (await res.json()) as { ok?: unknown; job_id?: unknown };
  } catch {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  const jobId = typeof payload?.job_id === 'string' ? payload.job_id : '';
  if (!isValidSplatJobId(jobId)) {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  return jobId;
}

/**
 * 걷기 스캔 프레임들(로컬 file:// URI)을 올리고 job_id 를 받는다.
 *  · 2026-12-28(IMG_5160): 1~4장(약 4MB)씩 나눠 올리고(각 묶음 실패 시 최대 3회 지수 백오프 재시도),
 *    마지막 commit 한 번으로 서버가 GPU POST /jobs 를 보낸다 → 큰 요청 한 방으로 연결이 끊기던 문제 해결.
 *  · 진행률은 onProgress(받은 장수, 전체 장수) 로 알려 준다 (`사진 올리는 중 12 / 48장`).
 *  · 나눠 올리기 엔드포인트가 404(구서버)일 때만 예전 통째 업로드로 폴백한다.
 */
export async function uploadWalkFrames(
  frames: string[],
  quality: SplatQuality,
  opts?: SplatUploadOptions,
): Promise<string> {
  if (!frames.length) throw new SplatClientError(400, 'bad_request', '올릴 사진이 없어요.');
  const total = frames.length;
  const report: SplatUploadProgress = (uploaded, all) => {
    try {
      opts?.onProgress?.(uploaded, all);
    } catch {
      /* 진행 콜백 오류가 업로드를 막지 않게 */
    }
  };

  // 1) 나눠 올리기 시작 — 404 면 구서버 → 통째 업로드로 폴백
  const ticket = await createChunkedUpload(quality);
  if (!ticket) {
    report(0, total);
    const jobId = await uploadWalkFramesSingle(frames, quality);
    report(total, total);
    return jobId;
  }
  const { uploadId, chunkSize } = ticket;

  // 2) 1~4장 · 약 4MB 묶음으로 나눠 올리기 (묶음마다 최대 3회 재시도)
  const chunks = planSplatUploadChunks(total, opts?.sizes, {
    maxFrames: Math.min(SPLAT_UPLOAD_CHUNK_MAX_FRAMES, chunkSize),
  });
  report(0, total);
  let uploaded = 0;
  for (let ci = 0; ci < chunks.length; ci += 1) {
    const batch = chunks[ci];
    const received = await retryAsync(
      () => sendUploadChunk(uploadId, frames, batch),
      {
        retries: WALK_SPLAT_CHUNK_RETRIES,
        retryable: (err) => {
          const { status, code } = uploadErrorStatus(err);
          // 업로드가 만료·정리됐으면 같은 uploadId 재시도는 소용없다 — 바깥(Store)이 전체를 다시 올린다
          if (code === 'upload_not_found') return false;
          return walkSplatErrorRetryable(status, code);
        },
      },
    );
    uploaded = received !== null ? Math.max(uploaded, received) : uploaded + batch.length;
    report(Math.min(total, uploaded), total);
  }

  // 3) commit — 서버가 스테이징된 사진을 frame_0001.jpg… 순서로 GPU POST /jobs 로 보낸다
  //    클라이언트가 서버에 닿지 못한 경우만 다시 시도 (서버가 이미 받았으면 중복 commit 이 같은 job_id 를 돌려준다)
  //    2026-12-29: commit 때 GPU 가 아직 기동 중이면 503 splat_waking 이 온다 — 올려 둔 uploadId 를 오류에 실어 보내
  //    앱이 사진을 다시 올리지 않고 이 세션으로 commit 만 다시 부르게 한다.
  let jobId: string;
  try {
    jobId = await retryAsync(() => commitChunkedUpload(uploadId, quality), {
      retries: COMMIT_RETRIES,
      retryable: (err) => {
        const { code } = uploadErrorStatus(err);
        return code === 'upload_network' || code === 'upload_timeout' || code === 'splat_unreachable';
      },
    });
  } catch (err) {
    if (err instanceof SplatClientError && err.code === 'splat_waking') err.uploadId = uploadId;
    throw err;
  }
  report(total, total);
  return jobId;
}

/** 잡 상태 조회 — 실패하면 SplatClientError */
export async function fetchSplatJob(jobId: string): Promise<SplatJobStatus> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), JOB_STATUS_TIMEOUT_MS) : null;
  let res: Response;
  try {
    res = await fetch(splatJobStatusUrl(jobId), {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
  } catch (err) {
    throw fetchFailure(err, { timeoutCode: 'splat_unreachable', networkCode: 'splat_unreachable' });
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw await errorFromResponse(res);
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  }
  const status = parseSplatJobStatus(payload, jobId);
  if (!status) throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  return status;
}
