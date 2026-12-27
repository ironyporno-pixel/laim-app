/**
 * 걷며 3D 스캔(자동 캡처) · 가우시안 스플래트 복원 연결 — 순수 함수 (React Native 의존 없음 → node 테스트)
 *
 *  흐름: WalkScanModal(네이티브 자동 캡처) → POST /api/splat/jobs(사진 multipart) → GET /api/splat/jobs/{id} 폴링
 *        → https://laim.co.kr/splat/viewer.html?job={id} (WebView · WebGL2 가우시안 뷰어)
 *
 *  서버는 Cloudflare Pages Functions(laim-web) 프록시가 Modal GPU 서버(laim-splat-gpu)로 넘긴다.
 *  SPLAT_API_TOKEN·SPLAT_API_URL 이 아직 없으면 GET /api/splat/jobs 가 configured:false 를 돌려준다.
 */
import { PYEONG, type RoomPlanSummary } from './roomplan.ts';

export const SPLAT_API_BASE = 'https://laim.co.kr/api/splat';
export const SPLAT_JOBS_URL = `${SPLAT_API_BASE}/jobs`;
/** 3D 서버(GPU) 상태 · 자동 켜기 — GET/POST /api/splat/server(/wake) (빌드 22 OTA) */
export const SPLAT_SERVER_URL = `${SPLAT_API_BASE}/server`;
export const SPLAT_SERVER_WAKE_URL = `${SPLAT_API_BASE}/server/wake`;
export const SPLAT_VIEWER_URL = 'https://laim.co.kr/splat/viewer';
export const SPLAT_VIEWER_VERSION = '1';

export type SplatQuality = 'fast' | 'standard' | 'quality';

export interface WalkPreset {
  key: SplatQuality;
  label: string;
  desc: string;
  /** 캡처 최소 간격(ms) */
  intervalMs: number;
  /** 이만큼(미터) 움직였을 때만 다음 프레임 저장 */
  minMoveMeters: number;
  /** 저장 JPEG 긴 변 최대(px) */
  maxEdge: number;
  /** JPEG 품질 0~1 */
  jpegQuality: number;
}

/**
 * 화질 프리셋 — 프레임 장수 상한(빌드 23에서 해제)이 아니라
 * 걷는 동안 얼마나 촘촘하게(간격) · 얼마나 큰 해상도로 모으는지를 고른다.
 */
export const WALK_PRESETS: Record<SplatQuality, WalkPreset> = {
  fast: {
    key: 'fast',
    label: '빠르게',
    desc: '간격 넓게 · 1280px',
    intervalMs: 800,
    minMoveMeters: 0.18,
    maxEdge: 1280,
    jpegQuality: 0.7,
  },
  standard: {
    key: 'standard',
    label: '표준',
    desc: '보통 간격 · 1440px',
    intervalMs: 800,
    minMoveMeters: 0.15,
    maxEdge: 1440,
    jpegQuality: 0.72,
  },
  quality: {
    key: 'quality',
    label: '고품질',
    desc: '촘촘하게 · 1600px',
    intervalMs: 700,
    minMoveMeters: 0.12,
    maxEdge: 1600,
    jpegQuality: 0.75,
  },
};

export const WALK_QUALITY_KEYS: SplatQuality[] = ['fast', 'standard', 'quality'];

/** 3D 복원을 시도할 최소 프레임 수 */
export const WALK_MIN_FRAMES = 8;
/**
 * 프레임 하드 안전 상한(장) — 평소 걷기 스캔은 여기에 닿지 않는다.
 * 빌드 23: 120장 상한을 풀어 지하부터 위층까지 건물을 한 번에 걸어도 120장에서 자동 종료되지 않는다.
 * 저장 공간·메모리 보호용 방어선으로만 남긴다(네이티브 WalkCaptureView.swift · 서버 SPLAT_MAX_IMAGES 제안값과 맞춘다).
 */
export const WALK_MAX_FRAMES = 1000;
/** 하드 안전 상한에 이 비율 이상 차면 화면에 "/ 1000" 처럼 남은 한도를 보여 준다 */
export const WALK_FRAME_CAP_WARN_RATIO = 0.9;

/** 프레임 계수가 하드 안전 상한에 가까워졌는지 — 평소에는 false 라 화면에 상한을 안 보여 준다 */
export function walkFrameCapVisible(count: number, maxFrames: number = WALK_MAX_FRAMES): boolean {
  if (!Number.isFinite(maxFrames) || maxFrames <= 0) return false;
  const c = Number.isFinite(count) ? Math.max(0, count) : 0;
  return c >= maxFrames * WALK_FRAME_CAP_WARN_RATIO;
}

/** 네이티브 onWalk 이벤트의 hint 코드 → 화면 안내 문구 */
export const WALK_HINTS: Record<string, string> = {
  ok: '좋아요 — 천천히 일정한 속도로 걸어 주세요.',
  slow_down: '조금 빠르세요 — 천천히 걸어 주세요.',
  keep_moving: '멈춰 있어요 — 다음 공간(문·계단) 쪽으로 조금씩 이동해 주세요.',
  limited: '추적이 약해요 — 프레임은 계속 모으고 있어요. 벽·바닥을 조금씩 비춰 주세요.',
  camera_mode: '카메라 모드 — 천천히 걸으며 공간을 비춰 주세요.',
  ar_paused: '초광각·줌 모드예요 — AR 추적은 잠시 멈추고 프레임만 모아요. 1×를 누르면 AR 추적을 다시 켜요.',
  // 하드 안전 상한(WALK_MAX_FRAMES)에 닿았을 때만 — 화면은 자동으로 스캔을 마무리한다
  full: '저장 한도에 닿았어요 — 스캔을 여기서 마무리할게요.',
  // 빌드 23 · 360° 가이드 (각도가 붙는 문구는 walkGuideText 가 만든다)
  turn_right: '여기서 머무르세요 — 오른쪽으로 조금 더 돌아 주세요.',
  turn_left: '여기서 머무르세요 — 왼쪽으로 조금 더 돌아 주세요.',
  hold_still: '여기서 머무르세요 — 지금 방향을 잠깐 비춰 주세요.',
  move_door: '이 구역은 360° 다 찍었어요 — 문 밖으로 나가 계속 진행해 보세요.',
  move_stairs: '이 구역은 360° 다 찍었어요 — 계단으로 올라가 보세요.',
  move_next: '이 구역은 360° 다 찍었어요 — 문 밖이나 계단 쪽으로 이동해 보세요.',
};

/** 360° 가이드 문구에 붙는 숫자 정보 (onGuide 이벤트에서 온다) */
export interface WalkGuideInfo {
  /** 다음 섹터까지 남은 회전각 (도) */
  turnDeg?: number | null;
  /** 다 찍은 칸에서 이동할 옆 칸 방향 (오른쪽 +, 도) */
  moveDeg?: number | null;
}

/** 각도(도)를 5° 단위로 반올림 (최소 5°) */
export function roundTurnDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.max(5, Math.round(Math.abs(deg) / 5) * 5);
}

/** 'turn_right' · 'hold_still' · 'move_next' 같은 360° 가이드 hint → 실제 안내 문구 (각도 포함) */
export function walkGuideText(hint: string | null | undefined, guide?: WalkGuideInfo | null): string {
  const turnDeg = roundTurnDeg(guide?.turnDeg ?? 0);
  switch (hint) {
    case 'turn_right':
      return `여기서 머무르세요 — 오른쪽으로 ${turnDeg}°만 더 돌아 주세요.`;
    case 'turn_left':
      return `여기서 머무르세요 — 왼쪽으로 ${turnDeg}°만 더 돌아 주세요.`;
    case 'hold_still':
      return '여기서 머무르세요 — 지금 방향을 잠깐 비춰 주세요.';
    case 'move_door':
      return '이 구역은 360° 다 찍었어요 — 문 밖으로 나가 계속 진행해 보세요.';
    case 'move_stairs':
      return '이 구역은 360° 다 찍었어요 — 계단으로 올라가 보세요.';
    case 'move_next': {
      const md = guide?.moveDeg;
      if (typeof md === 'number' && Number.isFinite(md)) {
        if (Math.abs(md) <= 12) return '이 구역은 360° 다 찍었어요 — 앞으로 1~2m 이동해 보세요.';
        const deg = roundTurnDeg(md);
        return `이 구역은 360° 다 찍었어요 — ${md > 0 ? '오른쪽' : '왼쪽'}으로 ${deg}° 틀어 1~2m 이동해 보세요.`;
      }
      return '이 구역은 360° 다 찍었어요 — 문 밖이나 계단 쪽으로 이동해 보세요.';
    }
  }
  return (hint && WALK_HINTS[hint]) || '천천히 걸으며 공간을 비춰 주세요.';
}

export function walkHintText(hint: string | undefined | null, guide?: WalkGuideInfo | null): string {
  if (guide && hint && (hint === 'turn_right' || hint === 'turn_left' || hint === 'move_next')) {
    return walkGuideText(hint, guide);
  }
  return (hint && WALK_HINTS[hint]) || '천천히 걸으며 공간을 비춰 주세요.';
}

/** 경과 시간 mm:ss */
export function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** 걷은 거리 — 1m 미만은 cm */
export function formatWalkDistance(m: number): string {
  if (!Number.isFinite(m) || m <= 0) return '0m';
  if (m < 1) return `${Math.round(m * 100)}cm`;
  return `${m.toFixed(1)}m`;
}

/** 스캔 이름 (예: '걸으며 스캔 12-26 16:05') */
export function walkScanTitle(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `걸으며 스캔 ${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}`;
}

export function isValidSplatJobId(id: string | null | undefined): boolean {
  return typeof id === 'string' && /^[0-9a-f]{24}$/.test(id);
}

export function splatJobStatusUrl(jobId: string): string {
  return `${SPLAT_JOBS_URL}/${jobId}`;
}

export function splatResultUrl(jobId: string, format: 'splat' | 'ply' = 'splat'): string {
  return `${SPLAT_JOBS_URL}/${jobId}/result?format=${format}`;
}

/** WebView 뷰어 주소 — ?job= 이 있으면 뷰어가 그 잡의 .splat 을 바로 내려받아 연다 */
export function splatViewerUrl(jobId: string): string {
  return `${SPLAT_VIEWER_URL}?job=${encodeURIComponent(jobId)}&v=${SPLAT_VIEWER_VERSION}`;
}

/* ───────────────────────── 잡 상태 ───────────────────────── */

export type SplatJobState = 'queued' | 'running' | 'done' | 'failed';

export interface SplatJobStatus {
  jobId: string;
  status: SplatJobState;
  stage: string | null;
  /** 0~1 */
  progress: number;
  error: string | null;
  gaussians: number | null;
  resultUrl: string | null;
  /** 결과가 영구 보관소에 올라갔는지 (GPU 가 꺼져도 뷰어·내려받기 동작) */
  stored?: boolean;
  /** 보관소 종류 — 'r2' | 'd1' | null */
  storage?: string | null;
  /** 완료 직후 자동으로 GPU 를 껐는지 */
  stopped?: boolean;
}

const JOB_STATES: SplatJobState[] = ['queued', 'running', 'done', 'failed'];

export function parseSplatJobStatus(payload: unknown, jobId?: string): SplatJobStatus | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const status = typeof p.status === 'string' && (JOB_STATES as string[]).includes(p.status)
    ? (p.status as SplatJobState)
    : null;
  if (!status) return null;
  const id = typeof p.job_id === 'string' ? p.job_id : jobId ?? '';
  const progressRaw = typeof p.progress === 'number' ? p.progress : 0;
  const progress = Math.max(0, Math.min(1, Number.isFinite(progressRaw) ? progressRaw : 0));
  return {
    jobId: id,
    status,
    stage: typeof p.stage === 'string' ? p.stage : null,
    progress,
    error: typeof p.error === 'string' ? p.error : null,
    gaussians: typeof p.gaussians === 'number' ? p.gaussians : null,
    resultUrl: typeof p.result_url === 'string' ? p.result_url : null,
    stored: p.stored === true,
    storage: typeof p.storage === 'string' ? p.storage : null,
    stopped: p.stopped === true,
  };
}

/** 잡 단계 → 한국어 라벨 */
export function splatStageLabel(stage: string | null | undefined): string {
  switch (stage) {
    case 'extracting':
      return '사진 정리';
    case 'colmap':
      return '카메라 위치 계산';
    case 'training':
      return '3D 공간 학습';
    case 'exporting':
      return '3D 파일 만들기';
    case 'done':
      return '완성';
    default:
      return '준비';
  }
}

/** 진행 상태 한 줄 문구 */
export function splatStatusText(s: SplatJobStatus): string {
  if (s.status === 'queued') return '차례를 기다리는 중…';
  if (s.status === 'failed') return '3D 공간을 만들지 못했어요.';
  if (s.status === 'done') return '3D 공간이 완성됐어요.';
  const pct = Math.round(s.progress * 100);
  return `${splatStageLabel(s.stage)} 중… ${pct}%`;
}

/* ───────────────────────── 오류 문구 ───────────────────────── */

export interface SplatApiErrorInfo {
  status: number;
  code: string;
  error?: string;
}

/** 서버 오류 응답(JSON { ok:false, code, error }) → 화면에 보여 줄 문구 */
export function splatErrorText(status: number, code: string, fallback?: string): string {
  switch (code) {
    case 'splat_not_configured':
      return '3D 복원 서버가 아직 준비 중이에요. 지금 모은 사진은 이 기기에 저장돼 있고, 서버가 켜지면 다시 시도할 수 있어요.';
    case 'splat_busy':
      return '지금 3D 복원 작업이 많아요. 잠시 후 다시 시도해 주세요.';
    case 'payload_too_large':
      return '사진이 너무 많거나 커요. 화질을 낮추거나 장수를 줄여 주세요.';
    case 'splat_unreachable':
      return '3D 복원 서버에 연결하지 못했어요. 네트워크를 확인해 주세요.';
    case 'splat_auth':
      return '3D 복원 서버 인증 설정에 문제가 있어요. 잠시 후 관리자에게 알려 주세요.';
    case 'splat_not_ready':
      return '아직 3D 변환이 끝나지 않았어요. 잠시 후 다시 열어 주세요.';
    case 'not_found':
      return '스캔을 찾을 수 없어요. 보관 기간(14일)이 지났을 수 있어요.';
    case 'splat_bad_request':
      return fallback || '사진을 3D 복원 서버가 받지 못했어요. 다시 찍어 보세요.';
    case 'splat_waking':
      return '3D 서버를 켜고 있어요. 보통 4~7분 걸려요. 준비되면 자동으로 이어서 올려요.';
    case 'splat_power_unavailable':
      return '3D 서버가 꺼져 있고 자동으로 켤 수 없어요. 잠시 후 다시 시도해 주세요.';
    case 'splat_wake_failed':
      return '3D 서버를 켜지 못했어요. 잠시 후 다시 시도해 주세요.';
  }
  if (status === 413) return '사진이 너무 많거나 커요. 화질을 낮추거나 장수를 줄여 주세요.';
  if (status === 404) return '스캔을 찾을 수 없어요.';
  if (fallback) return fallback;
  return '3D 공간을 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
}

/** 뷰어 WebView 의 오류 코드 → 문구 */
export function viewerErrorText(codeOrMessage: string | undefined | null): string {
  const m = String(codeOrMessage ?? '');
  if (m === 'webgl2_unavailable') return '이 기기에서는 3D 뷰어(WebGL2)를 쓸 수 없어요.';
  if (m.startsWith('fetch_failed')) {
    if (m.includes('404')) return '3D 장면을 찾을 수 없어요. 보관 기간(14일)이 지났을 수 있어요.';
    if (m.includes('409')) return '아직 3D 변환이 끝나지 않았어요. 잠시 후 다시 열어 주세요.';
    return '3D 장면을 내려받지 못했어요. 네트워크를 확인해 주세요.';
  }
  if (m.includes('32의 배수')) return '3D 장면 파일이 손상됐어요. 다시 만들어 주세요.';
  return '3D 장면을 열지 못했어요.';
}

/* ───────────────────────── 뷰어에 붙이는 실측 치수(RoomPlan) ───────────────────────── */

export interface ViewerDim {
  name: string;
  value: number;
  unit: 'm' | 'm2' | 'm3';
  note?: string;
}

/**
 * RoomPlan 3D 스캔 요약 → 뷰어 '이름으로 묻기'에 붙일 실측 치수 목록.
 * (걸며 스캔한 같은 현장에 RoomPlan 스캔이 저장돼 있으면 v0.1 의 이름 검색이 실제 수치를 답한다)
 */
export function buildViewerDims(summary?: RoomPlanSummary | null): ViewerDim[] {
  if (!summary) return [];
  const out: ViewerDim[] = [];
  const r2 = (v: number) => Math.round(v * 100) / 100;
  if (typeof summary.floorSqm === 'number' && summary.floorSqm > 0) {
    out.push({
      name: '바닥 면적',
      value: r2(summary.floorSqm),
      unit: 'm2',
      note: `${(summary.floorSqm / PYEONG).toFixed(1)}평${summary.floorEstimated ? ' · 추정' : ''}`,
    });
  }
  if (summary.perimeterM > 0) out.push({ name: '둘레 합계', value: r2(summary.perimeterM), unit: 'm' });
  if (summary.avgHeightM > 0) out.push({ name: '평균 천장고', value: r2(summary.avgHeightM), unit: 'm' });
  if (summary.wallTotalSqm > 0) out.push({ name: '총 벽 면적', value: r2(summary.wallTotalSqm), unit: 'm2' });
  (summary.walls ?? []).forEach((w, i) => {
    out.push({
      name: `벽 ${i + 1}`,
      value: r2(w.widthM),
      unit: 'm',
      note: `가로 ${w.widthM.toFixed(2)}m × 높이 ${w.heightM.toFixed(2)}m`,
    });
  });
  (summary.doors ?? []).forEach((d, i) => {
    out.push({
      name: `문 ${i + 1}`,
      value: r2(d.widthM),
      unit: 'm',
      note: `폭 ${d.widthM.toFixed(2)}m × 높이 ${d.heightM.toFixed(2)}m`,
    });
  });
  (summary.windows ?? []).forEach((w, i) => {
    out.push({
      name: `창문 ${i + 1}`,
      value: r2(w.widthM),
      unit: 'm',
      note: `폭 ${w.widthM.toFixed(2)}m × 높이 ${w.heightM.toFixed(2)}m`,
    });
  });
  (summary.openings ?? []).forEach((o, i) => {
    out.push({
      name: `개구부 ${i + 1}`,
      value: r2(o.widthM),
      unit: 'm',
      note: `폭 ${o.widthM.toFixed(2)}m × 높이 ${o.heightM.toFixed(2)}m`,
    });
  });
  return out;
}

/* ───────────────────────── AR 줄자(두 점 측정) 도우미 ───────────────────────── */

export interface MeasurePoint3D {
  x: number;
  y: number;
  z: number;
}

/** 두 3D 점(미터) 사이 거리 */
export function distanceBetween(a: MeasurePoint3D, b: MeasurePoint3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** 거리(m) → 화면 표기 (mm 단위까지) */
export function formatMeasureMeters(m: number): string {
  if (!Number.isFinite(m) || m <= 0) return '0 cm';
  if (m < 1) return `${Math.round(m * 1000) / 10} cm`;
  return `${m.toFixed(2)} m`;
}

/** 선분 목록(연속한 점 사이)의 거리 합 + 각 구간 */
export function measureSegments(points: MeasurePoint3D[]): { segments: number[]; total: number } {
  const segments: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const d = distanceBetween(points[i - 1], points[i]);
    segments.push(d);
    total += d;
  }
  return { segments, total };
}

/* ───────────────────────── 렌즈 · 수동 줌 (빌드 22) ───────────────────────── */

export type WalkLensId = 'ultraWide' | 'wide' | 'telephoto';

/** 화면용 배율 표기 — 0.5× · 1.0× · 1.5× (소수 첫째 자리) */
export function formatEffectiveZoom(effective: number): string {
  if (!Number.isFinite(effective) || effective <= 0) return '1.0×';
  return `${(Math.round(effective * 10) / 10).toFixed(1)}×`;
}

/** 렌즈 상대 배율을 [minZoom, maxZoom] 안으로 자른다 */
export function clampWalkZoom(zoom: number, minZoom: number, maxZoom: number): number {
  const lo = Number.isFinite(minZoom) && minZoom > 0 ? minZoom : 1;
  const hi = Number.isFinite(maxZoom) && maxZoom >= lo ? maxZoom : lo;
  if (!Number.isFinite(zoom)) return lo;
  return Math.max(lo, Math.min(hi, zoom));
}

/** 렌즈 상대 배율(1.0 = 렌즈 기본 화각) → wide 기준 실제 배율 */
export function effectiveZoomForRelative(zoom: number, opticalFactor: number): number {
  const optical = Number.isFinite(opticalFactor) && opticalFactor > 0 ? opticalFactor : 1;
  if (!Number.isFinite(zoom) || zoom <= 0) return optical;
  return zoom * optical;
}

/** 슬라이더 위치(0~1) → 렌즈 상대 배율 */
export function zoomForSliderFraction(fraction: number, minZoom: number, maxZoom: number): number {
  const lo = Number.isFinite(minZoom) && minZoom > 0 ? minZoom : 1;
  const hi = Number.isFinite(maxZoom) && maxZoom >= lo ? maxZoom : lo;
  const f = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
  return lo + (hi - lo) * f;
}

/** 렌즈 상대 배율 → 슬라이더 위치(0~1) */
export function zoomSliderFraction(zoom: number, minZoom: number, maxZoom: number): number {
  const lo = Number.isFinite(minZoom) && minZoom > 0 ? minZoom : 1;
  const hi = Number.isFinite(maxZoom) && maxZoom >= lo ? maxZoom : lo;
  if (hi - lo < 1e-6) return 0;
  const v = clampWalkZoom(zoom, lo, hi);
  return (v - lo) / (hi - lo);
}

/** 렌즈 한국어 이름 */
export function walkLensName(lens: string | null | undefined): string {
  if (lens === 'ultraWide') return '초광각';
  if (lens === 'telephoto') return '망원';
  return '표준';
}

/**
 * 걸으며 스캔 결과 한 줄 요약.
 *  - AR 추적만: 카메라 위치(pose)와 함께 모음 (1×)
 *  - 카메라만: 초광각·망원·줌 등 — 프레임만, AR 위치·공간 지도 없음
 *  - 섞음: AR 구간과 카메라 렌즈 구간이 섞임
 */
export function walkCaptureSummary(info: {
  mode?: string | null;
  lens?: string | null;
  zoom?: number | null;
  opticalFactor?: number | null;
  arFrames?: number | null;
  cameraFrames?: number | null;
  worldMap?: boolean | null;
}): string {
  let ar = typeof info.arFrames === 'number' ? info.arFrames : undefined;
  let cam = typeof info.cameraFrames === 'number' ? info.cameraFrames : undefined;
  if (ar === undefined && cam === undefined) {
    // 빌드 21 이전 결과(프레임 수 필드 없음) — mode 로만 추정
    ar = info.mode === 'ar' ? 1 : 0;
    cam = info.mode === 'camera' ? 1 : 0;
  }
  ar = ar ?? 0;
  cam = cam ?? 0;
  const optical =
    typeof info.opticalFactor === 'number' && info.opticalFactor > 0
      ? info.opticalFactor
      : info.lens === 'ultraWide'
        ? 0.5
        : info.lens === 'telephoto'
          ? 2
          : 1;
  const zoomRel = typeof info.zoom === 'number' && info.zoom > 0 ? info.zoom : 1;
  if (ar > 0 && cam > 0) {
    return 'AR 추적으로 시작해 초광각·망원·줌 구간을 함께 모았어요. 배율을 바꾼 구간은 AR 위치·공간 지도 없이 프레임만 담았어요.';
  }
  if (ar > 0) {
    return `AR 카메라(1×)로 카메라 위치와 함께 모았어요.${info.worldMap ? ' · 공간 지도(ARWorldMap)도 저장했어요.' : ''}`;
  }
  const lensLabel = walkLensName(info.lens);
  const eff = formatEffectiveZoom(effectiveZoomForRelative(zoomRel, optical));
  return `${lensLabel}(${eff}) 렌즈로 프레임만 모았어요 (AR 위치·공간 지도 없음).`;
}

/* ───────────────────────── 손전등(토치) (빌드 22) ───────────────────────── */

/** 손전등 모드 — 끔 → 켬 → 깜빡임 → 끔 순환 */
export type TorchMode = 'off' | 'on' | 'blink';

/** 깜빡임 간격(ms) — 켜고 끄기를 번갈아 하는 주기 */
export const TORCH_BLINK_INTERVAL_MS = 350;

/** 버튼을 누를 때마다 다음 모드로 */
export function nextTorchMode(mode: TorchMode): TorchMode {
  if (mode === 'off') return 'on';
  if (mode === 'on') return 'blink';
  return 'off';
}

/** 화면 버튼에 쓰는 짧은 이름 */
export function torchModeLabel(mode: TorchMode): string {
  if (mode === 'on') return '손전등 켬';
  if (mode === 'blink') return '깜빡임';
  return '손전등';
}

/* ───────────────────────── AR 평면(planes.json) (빌드 22) ───────────────────────── */

/** ARPlaneAnchor.Classification → 한국어 이름 */
export function planeClassLabel(classification: string | null | undefined): string {
  switch (classification) {
    case 'wall':
      return '벽';
    case 'floor':
      return '바닥';
    case 'ceiling':
      return '천장';
    case 'table':
      return '테이블';
    case 'seat':
      return '의자';
    case 'window':
      return '창문';
    case 'door':
      return '문';
    case 'unknown':
      return '미분류';
    default:
      return '기타';
  }
}

/** 평면 분류별 개수 → '벽 3 · 바닥 1 · 문 1' (많은 순) */
export function planeClassesSummary(counts: Record<string, number> | null | undefined): string {
  if (!counts || typeof counts !== 'object') return '';
  return Object.entries(counts)
    .filter(([, n]) => typeof n === 'number' && Number.isFinite(n) && n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${planeClassLabel(k)} ${n}`)
    .join(' · ');
}

/* ───────────────────────── 3D 서버 자동 켜기 · 이어하기 (2026-12-26 빌드 22 OTA) ───────────────────────── */

export type SplatServerState =
  | 'ready'
  | 'starting'
  | 'stopping'
  | 'stopped'
  | 'failed'
  | 'unknown'
  | 'unavailable';

export interface SplatServerStatus {
  state: SplatServerState;
  autoPower: boolean;
  /** starting 일 때 기동 요청 이후 경과(초) */
  elapsedSec: number | null;
  etaMinSec: number;
  etaMaxSec: number;
  leaseLeftSec: number;
  activeJobId: string | null;
  storage: string | null;
}

const SERVER_STATES: SplatServerState[] = [
  'ready',
  'starting',
  'stopping',
  'stopped',
  'failed',
  'unknown',
  'unavailable',
];

/** 경과(초) */
export const SPLAT_WAKE_MAX_WAIT_SEC = 12 * 60;
export const SPLAT_WAKE_ETA_MIN_SEC = 240;
export const SPLAT_WAKE_ETA_MAX_SEC = 420;

/** GET /api/splat/server · POST /api/splat/server/wake 응답 → 상태 (형식이 아니면 null) */
export function parseSplatServerStatus(payload: unknown): SplatServerStatus | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (p.configured === false) {
    return {
      state: 'unavailable',
      autoPower: false,
      elapsedSec: null,
      etaMinSec: SPLAT_WAKE_ETA_MIN_SEC,
      etaMaxSec: SPLAT_WAKE_ETA_MAX_SEC,
      leaseLeftSec: 0,
      activeJobId: null,
      storage: null,
    };
  }
  const state =
    typeof p.state === 'string' && (SERVER_STATES as string[]).includes(p.state)
      ? (p.state as SplatServerState)
      : null;
  if (!state) return null;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const elapsed =
    typeof p.elapsedSec === 'number' && Number.isFinite(p.elapsedSec)
      ? Math.max(0, Math.floor(p.elapsedSec))
      : null;
  return {
    state,
    autoPower: p.autoPower === true,
    elapsedSec: elapsed,
    etaMinSec: num(p.etaMinSec, SPLAT_WAKE_ETA_MIN_SEC),
    etaMaxSec: num(p.etaMaxSec, SPLAT_WAKE_ETA_MAX_SEC),
    leaseLeftSec: num(p.leaseLeftSec, 0),
    activeJobId: typeof p.activeJobId === 'string' ? p.activeJobId : null,
    storage: typeof p.storage === 'string' ? p.storage : null,
  };
}

export interface SplatJobsInfo {
  configured: boolean;
  /** SALAD_API_KEY 가 있어 꺼진 3D 서버를 자동으로 켤 수 있는지 */
  autoPower: boolean;
  /** 지금 게이트웨이 /health 가 OK 인지 */
  serverReady: boolean;
  storage: string | null;
}

/** GET /api/splat/jobs 응답 → 준비 정보 (configured=false 면 서버 설정 자체가 없음) */
export function parseSplatJobsInfo(payload: unknown): SplatJobsInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  return {
    configured: p.configured === true,
    autoPower: p.autoPower === true,
    serverReady: p.serverReady === true,
    storage: typeof p.storage === 'string' ? p.storage : null,
  };
}

/** 기동 대기 경과(초) — 기기에서 잰 시간과 서버 elapsedSec 중 큰 값 */
export function wakeElapsedSec(localStartedAt: number | null, serverElapsedSec: number | null, now: number): number {
  const local = localStartedAt ? Math.max(0, Math.floor((now - localStartedAt) / 1000)) : 0;
  const remote =
    typeof serverElapsedSec === 'number' && Number.isFinite(serverElapsedSec)
      ? Math.max(0, Math.floor(serverElapsedSec))
      : 0;
  return Math.max(local, remote);
}

/** 기동 대기 제목 */
export function splatWakingTitle(elapsedSec: number, etaMaxSec: number = SPLAT_WAKE_ETA_MAX_SEC): string {
  if (elapsedSec > etaMaxSec) return '3D 서버가 거의 다 켜졌어요';
  return '3D 서버를 켜고 있어요';
}

/** 기동 대기 한 줄 안내 (예상 4~7분 · 경과 · 남은 시간) */
export function splatWakingText(
  elapsedSec: number,
  etaMinSec: number = SPLAT_WAKE_ETA_MIN_SEC,
  etaMaxSec: number = SPLAT_WAKE_ETA_MAX_SEC,
): string {
  const el = formatElapsed(elapsedSec);
  const lo = Math.max(1, Math.round(etaMinSec / 60));
  const hi = Math.max(lo, Math.round(etaMaxSec / 60));
  if (elapsedSec < etaMinSec) return `보통 ${lo}~${hi}분 걸려요 · 지금 ${el} 지났어요`;
  if (elapsedSec < etaMaxSec) {
    const left = Math.max(1, Math.ceil((etaMaxSec - elapsedSec) / 60));
    return `보통 ${lo}~${hi}분 걸려요 · 지금 ${el} · 약 ${left}분 남았어요`;
  }
  return `예상보다 조금 오래 걸리고 있어요 · 지금 ${el} · 조금만 더 기다려 주세요`;
}

/** 기동 대기 진행 막대(0~1) — 예상 상한(7분)에서 0.9, 대기 상한(12분)에서 0.97 */
export function splatWakeProgress(
  elapsedSec: number,
  etaMaxSec: number = SPLAT_WAKE_ETA_MAX_SEC,
): number {
  const e = Math.max(0, elapsedSec);
  const cap = Math.max(60, Math.min(SPLAT_WAKE_MAX_WAIT_SEC, etaMaxSec || SPLAT_WAKE_ETA_MAX_SEC));
  if (e <= cap) return Math.max(0.05, Math.min(0.9, (e / cap) * 0.9));
  const over = Math.min(1, (e - cap) / Math.max(1, SPLAT_WAKE_MAX_WAIT_SEC - cap));
  return 0.9 + 0.07 * over;
}

/** 12분이 넘었으면 true — 앱이 기동 대기를 멈추고 오류로 안내 */
export function splatWakeTimedOut(elapsedSec: number): boolean {
  return elapsedSec >= SPLAT_WAKE_MAX_WAIT_SEC;
}

export function splatWakeTimeoutText(): string {
  return '3D 서버가 12분 안에 켜지지 않았어요. 잠시 후 다시 시도해 주세요. 모은 프레임은 이 기기에 그대로 있어요.';
}

/* ───────────────────────── 마지막 스캔 이어하기 (기기에 저장) ───────────────────────── */

export const WALK_LAST_SCAN_KEY = 'laim:walk:last:v1';
export const WALK_LAST_SCAN_VERSION = 1;
/** 이보다 오래된 프레임은 이어하기를 권하지 않는다(캐시 정리 가능) */
export const WALK_SAVED_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** 360° 가이드 커버리지 요약 (빌드 23) — 네이티브 stopWalk.coverage 와 같은 모양 */
export interface WalkScanCoverage {
  cellsVisited?: number;
  cellsComplete?: number;
  sectorsFilled?: number;
  sectorsTotal?: number;
}

/** 모은 프레임 요약 — 네이티브 stopWalk 결과 중 화면·재시도에 쓰는 필드 */
export interface WalkScanSnapshot {
  dir: string;
  count: number;
  frames: string[];
  elapsed: number;
  distance: number;
  mode: string;
  lens?: WalkLensId;
  zoom?: number;
  arFrames?: number;
  cameraFrames?: number;
  worldMap?: boolean;
  mesh?: boolean;
  planes?: boolean;
  planeCount?: number;
  planeClasses?: Record<string, number>;
  /** 빌드 23: 360° 가이드 커버리지 요약 */
  coverage?: WalkScanCoverage;
}

export interface WalkSavedScan {
  v: number;
  savedAt: number;
  quality: SplatQuality;
  /** 만든 3D 잡 — 있으면 다시 열었을 때 그 잡을 이어서 본다 */
  jobId: string | null;
  scan: WalkScanSnapshot;
}

/** stopWalk 결과(또는 비슷한 모양) → 저장용 스냅숏 */
export function walkSnapshotFromStop(stop: WalkScanSnapshot): WalkScanSnapshot {
  return {
    dir: typeof stop.dir === 'string' ? stop.dir : '',
    count: stop.frames.length,
    frames: stop.frames.slice(0, WALK_MAX_FRAMES),
    elapsed: Number.isFinite(stop.elapsed) ? stop.elapsed : 0,
    distance: Number.isFinite(stop.distance) ? stop.distance : 0,
    mode: stop.mode || 'ar',
    lens: stop.lens,
    zoom: stop.zoom,
    arFrames: stop.arFrames,
    cameraFrames: stop.cameraFrames,
    worldMap: stop.worldMap,
    mesh: stop.mesh,
    planes: stop.planes,
    planeCount: stop.planeCount,
    planeClasses: stop.planeClasses,
    coverage: stop.coverage,
  };
}

export function serializeWalkSavedScan(saved: WalkSavedScan): string {
  return JSON.stringify({ ...saved, v: WALK_LAST_SCAN_VERSION });
}

/** AsyncStorage 에서 읽은 문자열 → 저장 스캔 (형식이 틀리면 null) */
export function deserializeWalkSavedScan(raw: string | null | undefined, now: number = Date.now()): WalkSavedScan | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const p = parsed as Record<string, unknown>;
  if (p.v !== WALK_LAST_SCAN_VERSION) return null;
  const savedAt = typeof p.savedAt === 'number' && Number.isFinite(p.savedAt) ? p.savedAt : 0;
  if (!savedAt || now - savedAt > WALK_SAVED_MAX_AGE_MS) return null;
  const quality: SplatQuality = (WALK_QUALITY_KEYS as string[]).includes(String(p.quality))
    ? (p.quality as SplatQuality)
    : 'standard';
  const rawScan = p.scan && typeof p.scan === 'object' ? (p.scan as Record<string, unknown>) : null;
  if (!rawScan) return null;
  const frames = Array.isArray(rawScan.frames) ? rawScan.frames.filter((f): f is string => typeof f === 'string' && f.length > 0) : [];
  if (frames.length === 0) return null;
  const lens: WalkLensId | undefined =
    rawScan.lens === 'ultraWide' || rawScan.lens === 'wide' || rawScan.lens === 'telephoto' ? rawScan.lens : undefined;
  const planeClasses: Record<string, number> | undefined =
    rawScan.planeClasses && typeof rawScan.planeClasses === 'object'
      ? Object.fromEntries(
          Object.entries(rawScan.planeClasses as Record<string, unknown>).filter(
            (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]),
          ),
        )
      : undefined;
  const rawCoverage = rawScan.coverage && typeof rawScan.coverage === 'object' ? (rawScan.coverage as Record<string, unknown>) : null;
  const coverageNum = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : undefined;
  const coverage: WalkScanCoverage | undefined = rawCoverage
    ? {
        cellsVisited: coverageNum(rawCoverage.cellsVisited),
        cellsComplete: coverageNum(rawCoverage.cellsComplete),
        sectorsFilled: coverageNum(rawCoverage.sectorsFilled),
        sectorsTotal: coverageNum(rawCoverage.sectorsTotal),
      }
    : undefined;
  const jobId = typeof p.jobId === 'string' && /^[0-9a-f]{24}$/.test(p.jobId) ? p.jobId : null;
  return {
    v: WALK_LAST_SCAN_VERSION,
    savedAt,
    quality,
    jobId,
    scan: {
      dir: typeof rawScan.dir === 'string' ? rawScan.dir : '',
      count: frames.length,
      frames,
      elapsed: typeof rawScan.elapsed === 'number' ? rawScan.elapsed : 0,
      distance: typeof rawScan.distance === 'number' ? rawScan.distance : 0,
      mode: typeof rawScan.mode === 'string' ? rawScan.mode : 'ar',
      lens,
      zoom: typeof rawScan.zoom === 'number' ? rawScan.zoom : undefined,
      arFrames: typeof rawScan.arFrames === 'number' ? rawScan.arFrames : undefined,
      cameraFrames: typeof rawScan.cameraFrames === 'number' ? rawScan.cameraFrames : undefined,
      worldMap: rawScan.worldMap === true,
      mesh: rawScan.mesh === true,
      planes: rawScan.planes === true,
      planeCount: typeof rawScan.planeCount === 'number' ? rawScan.planeCount : undefined,
      planeClasses,
      coverage,
    },
  };
}

/* ───────────────────────── 360° 가이드 커버리지 (빌드 23) ─────────────────────────
 *
 * 네이티브(WalkCoverage)와 같은 규칙:
 *  · 스캔 시작 때 보던 방향을 0° 로 한 시계방향(오른쪽) 각도 yaw (0~360)
 *  · 30° 씩 12방향 섹터 — 프레임 yaw 가 가까운 섹터 중심 ±15° 에 한 장씩 쌓인다
 *  · 섹터마다 2장 이상이면 '채움' (12/12 면 그 위치 칸의 360° 완료)
 *  · 위치는 2m 격자 칸 — 칸마다 섹터를 따로 센다
 */
export const WALK_COVERAGE_SECTORS = 12;
export const WALK_COVERAGE_SECTOR_DEG = 30;
export const WALK_COVERAGE_MIN_FRAMES = 2;
export const WALK_COVERAGE_CELL_M = 2;

/** 각도를 0~360 으로 정규화 */
export function normalizeAngle(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

/** from → to 최단 회전각 (오른쪽/시계 방향 +, 결과 (-180, 180]) */
export function signedAngleDelta(fromDeg: number, toDeg: number): number {
  let d = normalizeAngle(toDeg - fromDeg);
  if (d > 180) d -= 360;
  return d;
}

/** 시작 방향 기준 시계방향 각도(도) → 12방향 섹터 index (가까운 섹터 중심) */
export function coverageSectorIndex(yawDeg: number): number {
  const n = Math.round(normalizeAngle(yawDeg) / WALK_COVERAGE_SECTOR_DEG);
  return ((n % WALK_COVERAGE_SECTORS) + WALK_COVERAGE_SECTORS) % WALK_COVERAGE_SECTORS;
}

/** 섹터 index → 그 섹터 중심의 시계방향 각도(도, 0°·30°…330°) */
export function coverageSectorCenter(sector: number): number {
  return normalizeAngle(sector * WALK_COVERAGE_SECTOR_DEG);
}

/** 채워진 섹터 수 (섹터마다 minFrames 장 이상) */
export function coverageFilledCount(sectors: number[], minFrames: number = WALK_COVERAGE_MIN_FRAMES): number {
  if (!Array.isArray(sectors)) return 0;
  let n = 0;
  for (let i = 0; i < WALK_COVERAGE_SECTORS; i += 1) {
    if ((Number(sectors[i]) || 0) >= minFrames) n += 1;
  }
  return n;
}

/**
 * 지금 보고 있는 방향(yawDeg)에서 가장 가까운 '아직 덜 채운' 섹터.
 *  · 다 채웠으면 null
 *  · delta 는 오른쪽(시계 방향)+, 왼쪽− 최단 회전각 (도)
 *  · 같은 거리면 오른쪽을 고른다 (네이티브와 같은 규칙)
 */
export function nextCoverageSector(
  sectors: number[],
  yawDeg: number,
  minFrames: number = WALK_COVERAGE_MIN_FRAMES,
): { sector: number; targetYaw: number; delta: number } | null {
  let best: { sector: number; targetYaw: number; delta: number } | null = null;
  for (let i = 0; i < WALK_COVERAGE_SECTORS; i += 1) {
    const count = Number(sectors?.[i]) || 0;
    if (count >= minFrames) continue;
    const targetYaw = coverageSectorCenter(i);
    const delta = signedAngleDelta(yawDeg, targetYaw);
    if (!best) {
      best = { sector: i, targetYaw, delta };
      continue;
    }
    const ads = Math.abs(delta);
    const bestAds = Math.abs(best.delta);
    if (ads < bestAds - 1e-6 || (Math.abs(ads - bestAds) <= 1e-6 && delta > 0 && best.delta <= 0)) {
      best = { sector: i, targetYaw, delta };
    }
  }
  return best;
}

/** 스캔 결과의 커버리지 요약 → '360° 다 찍은 구역 2/3 · 방향 28/36' (없으면 '') */
export function walkCoverageSummary(
  coverage?: { cellsVisited?: number; cellsComplete?: number; sectorsFilled?: number; sectorsTotal?: number } | null,
): string {
  if (!coverage) return '';
  const visited = Math.max(0, Number(coverage.cellsVisited) || 0);
  if (visited === 0) return '';
  const complete = Math.max(0, Number(coverage.cellsComplete) || 0);
  const filled = Math.max(0, Number(coverage.sectorsFilled) || 0);
  const total = Math.max(0, Number(coverage.sectorsTotal) || 0);
  const parts = [`360° 다 찍은 구역 ${complete}/${visited}`];
  if (total > 0) parts.push(`방향 ${filled}/${total}`);
  return parts.join(' · ');
}

/* ───────────────────── 360° 가이드 화면 매핑 (빌드 23 OTA — 전체화면 노란 막) ─────────────────────
 *
 * 카메라(세로 화면)의 가로 시야각 안에 12방향 섹터(30°씩)가 화면 어디에 걸치는지 계산한다.
 *  · 화면 가운데(0.5) = 지금 보고 있는 방향(yaw). 오른쪽 끝 = 1, 왼쪽 끝 = 0.
 *  · 오른쪽(시계 방향)으로 돌면(yaw 증가) 세상은 화면 왼쪽으로 흐르므로,
 *    어떤 방향의 화면 위치 = 0.5 + (그 방향 − yaw) / 가로 시야각.
 *  · 세로로 든 아이폰 후면 광각(1×) 카메라의 가로 화면 기준 시야각 ≈ 64° (30° 섹터가 화면 폭의 약 47%).
 *  · 섹터의 왼/오른 경계는 화면 밖(<0, >1)일 수도 있다 — 그 섹터는 그만큼 화면 밖에 있다.
 */
export const WALK_GUIDE_HFOV_DEG = 64;

export interface WalkGuideSectorSpan {
  /** 섹터 index (0~11) */
  sector: number;
  /** 지금 보는 방향(yaw)에서 이 섹터 중심까지의 각도 차 (오른쪽 +, -180~180) */
  centerDelta: number;
  /** 화면 왼쪽 끝 = 0, 오른쪽 끝 = 1 (화면 밖이면 0 미만 / 1 초과) */
  left: number;
  right: number;
  /** 화면에 조금이라도 걸치는지 */
  visible: boolean;
}

/** 섹터 하나가 지금 카메라 화면의 가로 몇 %~몇 %를 덮는지 (화면 밖이면 0~1 밖의 값) */
export function guideSectorSpan(
  sector: number,
  yawDeg: number,
  hfovDeg: number = WALK_GUIDE_HFOV_DEG,
): WalkGuideSectorSpan {
  const fov = Number.isFinite(hfovDeg) && hfovDeg > 1 ? hfovDeg : WALK_GUIDE_HFOV_DEG;
  const n = Math.round(Number.isFinite(sector) ? sector : 0);
  const normSector = ((n % WALK_COVERAGE_SECTORS) + WALK_COVERAGE_SECTORS) % WALK_COVERAGE_SECTORS;
  const center = coverageSectorCenter(normSector);
  const centerDelta = signedAngleDelta(yawDeg, center);
  const half = WALK_COVERAGE_SECTOR_DEG / 2;
  const left = 0.5 + (centerDelta - half) / fov;
  const right = 0.5 + (centerDelta + half) / fov;
  return { sector: normSector, centerDelta, left, right, visible: right > 0 && left < 1 };
}

/** 지금 화면(가로 시야각)에 걸치는 섹터만 — 화면 왼쪽부터 순서대로 */
export function guideVisibleSectorSpans(
  yawDeg: number,
  hfovDeg: number = WALK_GUIDE_HFOV_DEG,
): WalkGuideSectorSpan[] {
  const out: WalkGuideSectorSpan[] = [];
  for (let i = 0; i < WALK_COVERAGE_SECTORS; i += 1) {
    const span = guideSectorSpan(i, yawDeg, hfovDeg);
    if (span.visible) out.push(span);
  }
  return out.sort((a, b) => a.left - b.left);
}
