/**
 * 걷기 스캔 3D 복원 API 호출 — laim.co.kr 프록시(/api/splat/jobs)를 거쳐 Modal GPU 서버로 간다.
 *
 *  · 토큰(SPLAT_API_TOKEN)은 서버에만 있고 앱에는 내려오지 않는다.
 *  · 업로드는 multipart/form-data: images(프레임 JPEG들) + quality.
 */
import {
  SPLAT_JOBS_URL,
  SPLAT_SERVER_URL,
  SPLAT_SERVER_WAKE_URL,
  isValidSplatJobId,
  parseSplatJobsInfo,
  parseSplatJobStatus,
  parseSplatServerStatus,
  splatErrorText,
  splatJobStatusUrl,
  type SplatJobStatus,
  type SplatJobsInfo,
  type SplatQuality,
  type SplatServerStatus,
} from '@/domain/walkScan';

export class SplatClientError extends Error {
  code: string;
  status: number;
  /** 실제로 받은 원문 오류 (진단용 · 화면에는 안 보여 준다) */
  detail?: string;

  constructor(status: number, code: string, message: string, detail?: string) {
    super(message);
    this.name = 'SplatClientError';
    this.status = status;
    this.code = code;
    this.detail = detail;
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
  const status = parseSplatServerStatus(payload);
  if (!status) throw new SplatClientError(502, 'splat_invalid_response', splatErrorText(502, 'splat_invalid_response'));
  return status;
}

/** 걷기 스캔 프레임들(로컬 file:// URI)을 한 번에 올리고 job_id 를 받는다 */
export async function uploadWalkFrames(frames: string[], quality: SplatQuality): Promise<string> {
  if (!frames.length) throw new SplatClientError(400, 'bad_request', '올릴 사진이 없어요.');

  const form = new FormData();
  form.append('quality', quality);
  frames.forEach((uri, i) => {
    const name = `frame_${String(i + 1).padStart(4, '0')}.jpg`;
    // React Native FormData: 로컬 파일 URI 를 그대로 첨부한다
    form.append('images', { uri, name, type: 'image/jpeg' } as unknown as Blob);
  });

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS) : null;
  let res: Response;
  try {
    res = await fetch(SPLAT_JOBS_URL, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: form,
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
