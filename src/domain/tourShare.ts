/**
 * 자동 로드뷰 원격 공유 — 투어 묶음(지점 여러 개·지점마다 360° 파노라마·화살표)을
 * https://laim.co.kr/s/<토큰> 링크로 여는 순수 함수 (React Native 의존 없음 → node 테스트)
 *
 *  서버(laim-web): POST /api/scans/tours { label, manifest } → 토큰
 *                  POST /api/scans/tours/:token/photo?i=N&seq=S (원시 바이트 · 768KB 조각) → 지점 사진
 *                  POST /api/scans/tours/:token/complete · DELETE /:token
 *                  공개 페이지 GET /s/:token (360° 뷰어 · 위아래·좌우 회전 · 화살표 핫스팟)
 *  manifest 는 지점 순서(투어의 찍은 순서)대로의 목록 — links.to 는 그 목록의 0부터 index.
 */

import { normalizeYaw, sortedSpots, type Tour } from './tourStore.ts';

export const TOUR_SHARE_ORIGIN = 'https://laim.co.kr';
export const TOUR_SHARE_API_PATH = '/scans/tours';
/** 서버 조각 크기(768KB)와 같은 기본값 — 서버가 응답의 chunk_bytes 로 알려 준다 */
export const TOUR_SHARE_CHUNK_BYTES = 786_432;
export const TOUR_SHARE_MAX_BYTES = 60 * 1024 * 1024;
export const TOUR_SHARE_MAX_SPOTS = 60;
export const TOUR_SHARE_LABEL_MAX = 60;
export const TOUR_SHARE_SPOT_NAME_MAX = 24;
export const TOUR_SHARE_TOKEN_RE = /^[0-9a-f]{32}$/;

export type TourShareManifestSpot = {
  name: string;
  /** 그 지점 파노라마 JPEG 크기(바이트) */
  bytes: number;
  /** 층 표시(1층·2층·계단실 …) — 웹 뷰어 층 칩 (선택) */
  floor?: string;
  /** 지점 위치(m) — 웹 뷰어 「지도 · 자동 연결」 시트 (선택) */
  x?: number;
  z?: number;
  links: { to: number; yaw: number; label: string; kind?: 'stairs_up' | 'stairs_down' }[];
};

export type TourShareManifest = {
  v: 1;
  title: string;
  spots: TourShareManifestSpot[];
};

function clean(s: string, max: number): string {
  return String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** 투어 + 지점별 사진 크기(찍은 순서) → 공유 manifest. 쓸 수 없으면 null */
export function buildTourShareManifest(tour: Tour, photoBytes: number[]): TourShareManifest | null {
  const spots = sortedSpots(tour);
  if (spots.length === 0 || spots.length > TOUR_SHARE_MAX_SPOTS) return null;
  const indexById = new Map<string, number>();
  spots.forEach((s, i) => indexById.set(s.id, i));
  const out: TourShareManifestSpot[] = [];
  for (let i = 0; i < spots.length; i += 1) {
    const s = spots[i];
    const bytes = photoBytes[i];
    if (!Number.isInteger(bytes) || bytes <= 0) return null;
    const links: TourShareManifestSpot['links'] = [];
    const seen = new Set<number>();
    for (const l of s.links) {
      const to = indexById.get(l.toSpotId);
      if (to === undefined || to === i || seen.has(to)) continue;
      seen.add(to);
      const link: TourShareManifestSpot['links'][number] = {
        to,
        yaw: Math.round(normalizeYaw(l.yawDeg)),
        label: clean(l.label || spots[to].name, TOUR_SHARE_SPOT_NAME_MAX),
      };
      if (l.kind === 'stairs_up' || l.kind === 'stairs_down') link.kind = l.kind;
      links.push(link);
    }
    const spot: TourShareManifestSpot = {
      name: clean(s.name || `지점 ${i + 1}`, TOUR_SHARE_SPOT_NAME_MAX) || `지점 ${i + 1}`,
      bytes,
      links,
    };
    if (s.floor) spot.floor = s.floor;
    if (typeof s.wx === 'number' && Number.isFinite(s.wx) && typeof s.wz === 'number' && Number.isFinite(s.wz)) {
      spot.x = Math.round(s.wx * 100) / 100;
      spot.z = Math.round(s.wz * 100) / 100;
    }
    out.push(spot);
  }
  const total = photoBytes.reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0);
  if (total > TOUR_SHARE_MAX_BYTES) return null;
  return { v: 1, title: clean(tour.name, TOUR_SHARE_LABEL_MAX) || '라임 자동 로드뷰', spots: out };
}

export function isValidTourShareToken(v: unknown): v is string {
  return typeof v === 'string' && TOUR_SHARE_TOKEN_RE.test(v);
}

export function tourShareViewerUrl(token: string): string {
  return `${TOUR_SHARE_ORIGIN}/s/${token}`;
}

/** 사진 하나가 차지하는 조각 수 */
export function tourSharePhotoChunks(bytes: number, chunkBytes: number = TOUR_SHARE_CHUNK_BYTES): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  const c = Number.isFinite(chunkBytes) && chunkBytes > 0 ? Math.floor(chunkBytes) : TOUR_SHARE_CHUNK_BYTES;
  return Math.ceil(bytes / c);
}

export type TourShareSession = {
  token: string;
  url: string;
  chunkBytes: number;
};

/** POST /api/scans/tours 응답 해석 */
export function parseTourShareSession(payload: unknown): TourShareSession | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const o = payload as Record<string, unknown>;
  const token = typeof o.token === 'string' ? o.token : '';
  if (!isValidTourShareToken(token)) return null;
  const chunkBytes = Number(o.chunk_bytes);
  const url = typeof o.url === 'string' && /^https:\/\/laim\.co\.kr\/s\/[0-9a-f]{32}$/.test(o.url) ? o.url : tourShareViewerUrl(token);
  return { token, url, chunkBytes: Number.isInteger(chunkBytes) && chunkBytes > 0 ? chunkBytes : TOUR_SHARE_CHUNK_BYTES };
}

export type TourShareComplete = { token: string; url: string };

export function parseTourShareComplete(payload: unknown): TourShareComplete | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const o = payload as Record<string, unknown>;
  const token = typeof o.token === 'string' ? o.token : '';
  if (!isValidTourShareToken(token)) return null;
  const url = typeof o.url === 'string' && /^https:\/\/laim\.co\.kr\/s\/[0-9a-f]{32}$/.test(o.url) ? o.url : tourShareViewerUrl(token);
  return { token, url };
}
