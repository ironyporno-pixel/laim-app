/**
 * 자동 로드뷰 원격 공유 — 업로드 API 어댑터
 *
 *  · 로그인 상태(Authorization: Bearer <앱 세션 토큰>)여야 한다 — 서버가 본인 투어만 받는다.
 *  · POST /api/scans/tours { label, manifest } → 토큰 · 조각 크기
 *  · 지점마다 POST /api/scans/tours/:token/photo?i=N&seq=S (원시 바이트 · 768KB 조각)
 *  · POST /api/scans/tours/:token/complete → https://laim.co.kr/s/:token
 *  · 실패하면 만들던 공유 세션을 지운다 (DELETE /api/scans/tours/:token).
 */
import { File, FileMode } from 'expo-file-system';

import { apiBaseUrl, getStoredToken } from '@/api/client';
import { scanShareErrorText } from '@/domain/scanShare';
import {
  TOUR_SHARE_API_PATH,
  TOUR_SHARE_CHUNK_BYTES,
  TOUR_SHARE_MAX_BYTES,
  buildTourShareManifest,
  parseTourShareComplete,
  parseTourShareSession,
  tourSharePhotoChunks,
} from '@/domain/tourShare';
import { sortedSpots, type Tour } from '@/domain/tourStore';

class TourShareError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'TourShareError';
    this.status = status;
    this.code = code;
  }
}

function toursUrl(path = ''): string {
  return `${apiBaseUrl()}${TOUR_SHARE_API_PATH}${path}`;
}

function authHeaders(): Record<string, string> {
  try {
    const token = getStoredToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function timedFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...init, signal: controller?.signal });
  } catch (err) {
    const e = err as { name?: string } | null;
    const timeout = e?.name === 'AbortError' || e?.name === 'TimeoutError';
    throw new TourShareError(timeout ? 408 : 0, timeout ? 'upload_timeout' : 'upload_network', scanShareErrorText(timeout ? 408 : 0));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function errorFrom(res: Response): Promise<TourShareError> {
  let code = '';
  let message = '';
  try {
    const payload = JSON.parse(await res.text()) as { code?: unknown; error?: unknown };
    if (typeof payload?.code === 'string') code = payload.code;
    if (typeof payload?.error === 'string') message = payload.error;
  } catch {
    /* JSON 아님 */
  }
  return new TourShareError(res.status, code || 'unknown', scanShareErrorText(res.status, code || undefined, message));
}

export interface TourShareUploadResult {
  token: string;
  url: string;
  spots: number;
}

export interface TourShareUploadOptions {
  onProgress?: (doneChunks: number, totalChunks: number) => void;
}

/** 투어 하나를 서버에 나눠 올리고 공유 링크를 돌려준다 */
export async function uploadTourShare(tour: Tour, opts?: TourShareUploadOptions): Promise<TourShareUploadResult> {
  const spots = sortedSpots(tour);
  if (spots.length === 0) throw new TourShareError(400, 'empty', '공유할 지점이 없어요.');
  const files: File[] = [];
  const sizes: number[] = [];
  for (const s of spots) {
    let f: File | null = null;
    // 공유용 축소본(2048×1024)이 있으면 그것을 올린다 — 4096×2048 원본은 폰에만 둔다
    if (s.shareUri) {
      try {
        const small = new File(s.shareUri);
        if (small.exists) f = small;
      } catch {
        f = null;
      }
    }
    if (!f) {
      try {
        f = new File(s.photoUri);
      } catch {
        f = null;
      }
    }
    if (!f || !f.exists) throw new TourShareError(400, 'file_missing', '지점 사진을 찾지 못했어요. 다시 만들어 주세요.');
    const size = Number(f.size);
    if (!Number.isFinite(size) || size <= 0) throw new TourShareError(400, 'file_missing', '지점 사진이 비어 있어요.');
    files.push(f);
    sizes.push(size);
  }
  const manifest = buildTourShareManifest(tour, sizes);
  if (!manifest) throw new TourShareError(413, 'payload_too_large', '투어 전체 사진이 너무 커요(최대 60MB).');
  if (!getStoredToken()) throw new TourShareError(401, 'unauthorized', scanShareErrorText(401));

  // 1) 세션 만들기
  const createRes = await timedFetch(
    toursUrl(),
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ label: tour.name, manifest }),
    },
    20000,
  );
  if (!createRes.ok) throw await errorFrom(createRes);
  let session;
  try {
    session = parseTourShareSession(await createRes.json());
  } catch {
    session = null;
  }
  if (!session) throw new TourShareError(502, 'invalid_response', '서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
  const chunkBytes = session.chunkBytes > 0 ? Math.min(session.chunkBytes, TOUR_SHARE_CHUNK_BYTES) : TOUR_SHARE_CHUNK_BYTES;

  const chunkPlan = sizes.map((b) => tourSharePhotoChunks(b, chunkBytes));
  const totalChunks = chunkPlan.reduce((a, b) => a + b, 0);
  let doneChunks = 0;
  const report = () => {
    try {
      opts?.onProgress?.(doneChunks, totalChunks);
    } catch {
      /* 무시 */
    }
  };
  report();

  try {
    // 2) 지점 사진 조각 올리기
    for (let i = 0; i < files.length; i += 1) {
      const n = chunkPlan[i];
      const handle = files[i].open(FileMode.ReadOnly);
      try {
        for (let seq = 0; seq < n; seq += 1) {
          const offset = seq * chunkBytes;
          const length = Math.min(chunkBytes, sizes[i] - offset);
          handle.offset = offset;
          const bytes = await handle.readBytes(length);
          if (!bytes || bytes.byteLength !== length) {
            throw new TourShareError(400, 'file_read_failed', '지점 사진을 읽지 못했어요.');
          }
          let lastErr: unknown = null;
          let ok = false;
          for (let attempt = 0; attempt < 3 && !ok; attempt += 1) {
            try {
              const res = await timedFetch(
                toursUrl(`/${session!.token}/photo?i=${i}&seq=${seq}`),
                {
                  method: 'POST',
                  headers: { Accept: 'application/json', 'Content-Type': 'application/octet-stream', ...authHeaders() },
                  body: bytes as unknown as BodyInit,
                },
                60000,
              );
              if (!res.ok) throw await errorFrom(res);
              ok = true;
            } catch (err) {
              lastErr = err;
              const retryable = err instanceof TourShareError && (err.status === 0 || err.status === 408 || err.status >= 500);
              if (attempt >= 2 || !retryable) break;
              await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
            }
          }
          if (!ok) throw lastErr;
          doneChunks += 1;
          report();
        }
      } finally {
        try {
          handle.close();
        } catch {
          /* 이미 닫힘 */
        }
      }
    }

    // 3) 마감
    const compRes = await timedFetch(
      toursUrl(`/${session.token}/complete`),
      { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() }, body: '{}' },
      30000,
    );
    if (!compRes.ok) throw await errorFrom(compRes);
    let done;
    try {
      done = parseTourShareComplete(await compRes.json());
    } catch {
      done = null;
    }
    if (!done) throw new TourShareError(502, 'invalid_response', '서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
    return { token: done.token, url: done.url, spots: spots.length };
  } catch (err) {
    try {
      await timedFetch(toursUrl(`/${session.token}`), { method: 'DELETE', headers: { Accept: 'application/json', ...authHeaders() } }, 15000);
    } catch {
      /* 정리 실패는 원래 오류를 가리지 않는다 */
    }
    throw err;
  }
}

export { TOUR_SHARE_MAX_BYTES };
