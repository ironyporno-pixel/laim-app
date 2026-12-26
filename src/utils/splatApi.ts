/**
 * 걷기 스캔 3D 복원 API 호출 — laim.co.kr 프록시(/api/splat/jobs)를 거쳐 Modal GPU 서버로 간다.
 *
 *  · 토큰(SPLAT_API_TOKEN)은 서버에만 있고 앱에는 내려오지 않는다.
 *  · 업로드는 multipart/form-data: images(프레임 JPEG들) + quality.
 */
import {
  SPLAT_JOBS_URL,
  isValidSplatJobId,
  parseSplatJobStatus,
  splatErrorText,
  splatJobStatusUrl,
  type SplatJobStatus,
  type SplatQuality,
} from '@/domain/walkScan';

export class SplatClientError extends Error {
  code: string;
  status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'SplatClientError';
    this.status = status;
    this.code = code;
  }
}

/**
 * 업로드 최대 대기 — 빌드 23에서 프레임 상한을 풀어 수백 장(수십~수백 MB)을 올릴 수 있으므로 10분으로 늘렸다.
 * (서버 업로드 용량 상한을 올리기 전에는 120장 이상에서 서버가 413 으로 거절한다)
 */
const UPLOAD_TIMEOUT_MS = 600000;
const STATUS_TIMEOUT_MS = 15000;

async function errorFromResponse(res: Response): Promise<SplatClientError> {
  let code = 'unknown';
  let message = '';
  try {
    const payload = (await res.json()) as { code?: unknown; error?: unknown };
    if (typeof payload?.code === 'string') code = payload.code;
    if (typeof payload?.error === 'string') message = payload.error;
  } catch {
    /* JSON 이 아닌 응답 */
  }
  return new SplatClientError(res.status, code, splatErrorText(res.status, code, message));
}

/**
 * 3D 복원 서버가 설정돼 있는지 미리 확인.
 *  · true  → 바로 올릴 수 있음
 *  · false → 서버 측 SPLAT_API_TOKEN / SPLAT_API_URL 미설정 ("준비 중")
 *  · null  → 확인 자체를 못 함 (오프라인 등) — 업로드해 보면 알 수 있음
 */
export async function fetchSplatReady(): Promise<boolean | null> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS) : null;
    try {
      const res = await fetch(SPLAT_JOBS_URL, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as { configured?: unknown };
      return !!payload?.configured;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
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
  } catch {
    throw new SplatClientError(
      0,
      'splat_unreachable',
      splatErrorText(0, 'splat_unreachable'),
    );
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
  const timer = controller ? setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS) : null;
  let res: Response;
  try {
    res = await fetch(splatJobStatusUrl(jobId), {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
  } catch {
    throw new SplatClientError(0, 'splat_unreachable', splatErrorText(0, 'splat_unreachable'));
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
