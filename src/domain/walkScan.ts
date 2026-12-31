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
/** 나눠 올리기(chunked upload) — POST /api/splat/uploads → /:id/chunk → /:id/commit (2026-12-28) */
export const SPLAT_UPLOADS_URL = `${SPLAT_API_BASE}/uploads`;
export function splatUploadChunkUrl(uploadId: string): string {
  return `${SPLAT_UPLOADS_URL}/${uploadId}/chunk`;
}
export function splatUploadCommitUrl(uploadId: string): string {
  return `${SPLAT_UPLOADS_URL}/${uploadId}/commit`;
}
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
  ar_paused: '초광각·줌 모드예요 — AR 추적 없이 프레임만 모아요. 1×를 누르면 AR 추적을 다시 켜요.',
  // 빌드 27: 초광각·줌(카메라 엔진)의 자이로 방향 가이드(10Hz onGuide.motion)에서 동작 센서 샘플이 끊겼을 때
  motion_limited: '방향 센서가 잠시 흔들려요 — 폰을 세워 잠깐 기다려 주세요.',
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
    // ── 빌드 23 OTA(2026-12-27): 원인을 뭉개지 않고 구분한다 (앱이 실제로 받은 실패를 짧고 정확하게) ──
    case 'upload_network':
      return '사진을 올리는 중에 연결이 끊겼어요. Wi-Fi나 데이터가 잘 터지는 곳에서 다시 시도해 주세요.';
    case 'upload_timeout':
      return '사진을 올리는 데 시간이 너무 오래 걸려 멈췄어요. 다시 시도해 주세요.';
    case 'files_missing':
      return WALK_SPLAT_NO_FRAMES_TEXT;
    case 'splat_upstream_error':
      return '3D 복원 서버가 잠시 문제가 있어요. 잠시 후 다시 시도해 주세요.';
    case 'splat_invalid_response':
      return '3D 복원 서버 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.';
    case 'server_error':
      return '3D 서버가 잠시 문제가 있어요. 잠시 후 다시 시도해 주세요.';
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
/**
 * 기동 대기 한도(초) — 2026-12-29: 사진을 먼저 올려 두고 서버를 기다리는 흐름으로 바뀌어 12분 → 15분.
 * 실제 기동이 10분 45초까지 걸렸고, 업로드가 끝난 뒤 commit 대기로 넘어가면 남은 기동 시간이 그대로 기다림이 된다.
 */
export const SPLAT_WAKE_MAX_WAIT_SEC = 15 * 60;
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

/** 15분이 넘었으면 true — 앱이 기동 대기를 멈추고 오류로 안내 */
export function splatWakeTimedOut(elapsedSec: number): boolean {
  return elapsedSec >= SPLAT_WAKE_MAX_WAIT_SEC;
}

export function splatWakeTimeoutText(): string {
  const mins = Math.round(SPLAT_WAKE_MAX_WAIT_SEC / 60);
  return `3D 서버가 ${mins}분 안에 켜지지 않았어요. 잠시 후 다시 시도해 주세요. 모은 프레임은 이 기기에 그대로 있어요.`;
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
  /** 빌드 33 · 표면 기준 커버리지 — 찍을 대상 표면 조각 수 · 기준을 채운 조각 수 (LiDAR 메시가 있을 때만) */
  surfaceTotal?: number;
  surfaceCovered?: number;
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
        surfaceTotal: coverageNum(rawCoverage.surfaceTotal),
        surfaceCovered: coverageNum(rawCoverage.surfaceCovered),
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
  coverage?: {
    cellsVisited?: number;
    cellsComplete?: number;
    sectorsFilled?: number;
    sectorsTotal?: number;
    surfaceTotal?: number;
    surfaceCovered?: number;
  } | null,
): string {
  if (!coverage) return '';
  const visited = Math.max(0, Number(coverage.cellsVisited) || 0);
  if (visited === 0) return '';
  const complete = Math.max(0, Number(coverage.cellsComplete) || 0);
  const filled = Math.max(0, Number(coverage.sectorsFilled) || 0);
  const total = Math.max(0, Number(coverage.sectorsTotal) || 0);
  const parts = [`360° 다 찍은 구역 ${complete}/${visited}`];
  if (total > 0) parts.push(`방향 ${filled}/${total}`);
  // 빌드 33 · 표면 기준 커버리지 (벽·천장·바닥·계단 조각)
  const surfaceTotal = Math.max(0, Number(coverage.surfaceTotal) || 0);
  if (surfaceTotal > 0) {
    const surfaceCovered = Math.min(surfaceTotal, Math.max(0, Number(coverage.surfaceCovered) || 0));
    parts.push(`표면 ${surfaceCovered}/${surfaceTotal}칸 (${Math.round((surfaceCovered / surfaceTotal) * 100)}%)`);
  }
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

/* ───────────────────── 3D 생성 백그라운드 잡 · 완성 저장 목록 (빌드 23 OTA · 2026-12-27) ─────────────────────
 *
 *  [3D로 만들기] 를 누르면 앱이 전면 로딩 화면으로 막지 않고, 이 잡을 전역 매니저(WalkSplatStore)에
 *  등록한 뒤 안내 카드를 한 번 띄우고 바로 라임을 계속 쓸 수 있다.
 *  · phase  waking(3D 서버 자동 켜기) → uploading(프레임 업로드) → processing(복원 상태 폴링) → done / error
 *  · 잡은 AsyncStorage(laim:walk:splatJob:v1)에 저장돼 앱을 껐다 켜도 이어서 폴링한다
 *  · 완성되면 결과(jobId·제목·시각·치수)를 저장 목록(laim:walk:splatResults:v1)에 남긴다
 */

export type WalkSplatPhase = 'idle' | 'waking' | 'uploading' | 'processing' | 'done' | 'error';

const WALK_SPLAT_PHASES: WalkSplatPhase[] = ['idle', 'waking', 'uploading', 'processing', 'done', 'error'];

export const WALK_SPLAT_JOB_KEY = 'laim:walk:splatJob:v1';
export const WALK_SPLAT_JOB_VERSION = 1;
export const WALK_SPLAT_RESULTS_KEY = 'laim:walk:splatResults:v1';
export const WALK_SPLAT_RESULTS_VERSION = 1;
/** 완성본 저장 목록 최대 개수 (최신순) */
export const WALK_SPLAT_RESULTS_MAX = 30;
/** 저장된 진행 잡을 이어서 폴링하는 최대 나이 */
export const WALK_SPLAT_JOB_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** 예전 버전에서 남은 '마지막 스캔의 jobId' 를 백그라운드 잡으로 이어받는 최대 나이 */
export const WALK_SPLAT_ADOPT_MAX_AGE_MS = 60 * 60 * 1000;

/** 백그라운드 3D 복원 폴링 간격 · 최대 대기 */
export const WALK_SPLAT_POLL_INTERVAL_MS = 3000;
export const WALK_SPLAT_WAKE_POLL_INTERVAL_MS = 4000;
export const WALK_SPLAT_WAKE_REWAKE_MS = 30000;
/**
 * 기동 대기 tick 사이가 이보다 벌어지면 앱이 백그라운드에 있어 JS 타이머가 멈춰 있던 시간으로 본다.
 * (정상 폴링 간격은 4초 — 응답이 조금 늦어도 30초 안에 다음 tick 이 돈다)
 */
export const WALK_SPLAT_WAKE_SLEEP_GAP_MS = 30000;
export const WALK_SPLAT_POLL_MAX_MS = 25 * 60 * 1000;
/** 완료 배너 자동으로 닫히는 시간 */
export const WALK_SPLAT_BANNER_MS = 20000;

/** [3D로 만들기] 직후 한 번 뜨는 안내 (대표님 요청 문구) */
export const WALK_SPLAT_NOTICE_TITLE = '3D 모델을 만들고 있어요';
export const WALK_SPLAT_NOTICE_BODY =
  '보통 4~7분 정도 걸릴 예정이에요. 완성되면 3D 스캔 아래쪽에 자동으로 저장돼요. 그동안 라임을 계속 이용하셔도 됩니다.';
/** 앱 어디에 있어도 뜨는 완료 배너 문구 */
export const WALK_SPLAT_DONE_BANNER_TEXT = '3D 스캔이 완성돼 아래쪽에 저장됐어요';
/** 복원이 너무 오래 걸려 확인을 멈췄을 때 */
export const WALK_SPLAT_POLL_TIMEOUT_TEXT =
  '3D 변환 시간이 너무 길어 확인을 멈췄어요. 잠시 후 다시 시도해 주세요.';
export const WALK_SPLAT_NOT_FOUND_TEXT =
  '3D 요청을 찾지 못했어요. 보관 기간(14일)이 지났거나 서버에서 지워졌어요. 모은 프레임으로 다시 만들 수 있어요.';
export const WALK_SPLAT_RESULT_FAILED_TEXT =
  '3D 공간을 만들지 못했어요. 흔들림이 크거나 겹치는 부분이 적으면 실패할 수 있어요. 천천히 다시 찍어 보세요.';
export const WALK_SPLAT_NO_FRAMES_TEXT =
  '지난 스캔 사진이 기기에서 지워졌어요. 새로 찍어 주세요.';

/**
 * 복원 실패(잡 status=failed)의 서버 error 요약을 앱 문구로 바꾼다 (2026-12-29).
 *
 *  지금까지는 status.error 를 버리고 늘 같은 문구(WALK_SPLAT_RESULT_FAILED_TEXT)만 보여줬다.
 *  GPU 서버가 이제 error 앞머리에 원인을 요약한다 — 예)
 *    "COLMAP 카메라 포즈 추정 실패: 등록된 이미지 0/49장 · 시도: mapper_1=0장 …"
 *  원인을 알아보는 경우에만 짧게 바꿔 주고, 모르면 기존 문구 그대로.
 */
export function walkSplatFailedText(error: string | null | undefined): string {
  const e = String(error ?? '');
  if (
    e.includes('COLMAP 카메라 포즈 추정 실패') ||
    e.includes('No good initial image pair') ||
    e.includes('failed to create sparse model')
  ) {
    return '사진에서 같은 곳이 겹쳐 보이는 부분이 너무 적어 3D 위치를 잡지 못했어요. 같은 자리에서 돌기보다 천천히 걸으며 같은 곳을 계속 비춰 주세요.';
  }
  return WALK_SPLAT_RESULT_FAILED_TEXT;
}

/* ───────────────────── 업로드 안정화 · 파일 목록 · 오류 행동 (빌드 23 OTA · 2026-12-27) ─────────────────────
 *
 *  IMG_5142: 49장을 한 번에 올리던 중 연결이 끊겼는데 `catch {}` 가 원인을 삼켜
 *  "네트워크를 확인해 주세요" 한 줄로 뭉갠 데다, 서버는 ready 라고 맞은편에 떠 있는 모순까지 있었다.
 *  · 업로드 전 기기의 프레임 파일을 실제로 확인한다 (없으면 files_missing → [다시 찍기]).
 *  · 서버 상한(120장 · 80MB)에 맞춰 프레임을 고르게 추린다 (장수만 빠짐없이 골라 담는다).
 *  · 일시적 네트워크·타임아웃·5xx 는 조용히 두 번 더 시도하고, 그래도 안 되면 원인을 정확히 보여 준다.
 */

/** 서버 GET /api/splat/jobs · /api/splat/uploads 의 max_frames 와 맞춘 한 번에 올릴 수 있는 최대 장수
 *  (2026-12-28 나눠 올리기: commit 재조립 메모리 안전 상한 100장 · 36MB → 앱은 여유 있게 100장 · 34MB) */
export const WALK_SPLAT_UPLOAD_MAX_IMAGES = 100;
/** 서버 스테이징 상한(36MB)보다 조금 낮게 잡은 총 용량 선 */
export const WALK_SPLAT_UPLOAD_MAX_BYTES = 34 * 1024 * 1024;
/** 나눠 올리기 한 묶음 최대 장수(서버 chunk_size 4) · 목표 용량(약 4MB) */
export const SPLAT_UPLOAD_CHUNK_MAX_FRAMES = 4;
export const SPLAT_UPLOAD_CHUNK_TARGET_BYTES = 4 * 1024 * 1024;
/** 한 묶음이 실패했을 때 그 묶음만 조용히 다시 보내는 횟수 · 지수 백오프(ms) */
export const WALK_SPLAT_CHUNK_RETRIES = 3;
export const WALK_SPLAT_CHUNK_RETRY_DELAYS_MS = [800, 1600, 3200] as const;
/** 일시적 실패 시 조용히 다시 해 보는 횟수와 기다리는 시간(ms) — 통째 업로드 폴백용 */
export const WALK_SPLAT_UPLOAD_RETRIES = 2;
export const WALK_SPLAT_UPLOAD_RETRY_DELAYS_MS = [1200, 3000] as const;

/**
 * 나눠 올리기 묶음 나누기 — 프레임 indices(0-based)를 1~4장 · 약 4MB 이하 묶음으로 나눈다.
 *  · 한 장이 목표 용량보다 커도 그 한 장은 혼자 한 묶음으로 보낸다.
 *  · sizes 가 없거나 null 인 프레임은 0바이트로 보고 장수 상한(4장)만 지킨다.
 */
export function planSplatUploadChunks(
  count: number,
  sizes?: (number | null | undefined)[],
  opts?: { maxFrames?: number; maxBytes?: number },
): number[][] {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const maxFrames = Math.max(1, Math.floor(opts?.maxFrames ?? SPLAT_UPLOAD_CHUNK_MAX_FRAMES));
  const maxBytes = Math.max(1, Math.floor(opts?.maxBytes ?? SPLAT_UPLOAD_CHUNK_TARGET_BYTES));
  const out: number[][] = [];
  let cur: number[] = [];
  let curBytes = 0;
  for (let i = 0; i < n; i += 1) {
    const raw = Array.isArray(sizes) ? sizes[i] : 0;
    const b = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
    if (cur.length > 0 && (cur.length >= maxFrames || curBytes + b > maxBytes)) {
      out.push(cur);
      cur = [];
      curBytes = 0;
    }
    cur.push(i);
    curBytes += b;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** 묶음 재시도 대기 시간(ms) — 0.8s · 1.6s · 3.2s 지수 백오프 */
export function splatChunkRetryDelayMs(attempt: number): number {
  const i = Math.max(0, Math.floor(Number(attempt) || 0));
  return WALK_SPLAT_CHUNK_RETRY_DELAYS_MS[Math.min(i, WALK_SPLAT_CHUNK_RETRY_DELAYS_MS.length - 1)];
}

/* ───────────────────── multipart/form-data 본문 직접 조립 (2026-12-28 · 나눠 올리기 0장 실패 수정) ─────────────────────
 *
 *  이 앱의 전역 fetch 는 Expo SDK 58 의 expo/fetch 다 (expo/src/winter/runtime.native.ts 가 globalThis.fetch 를 덮어쓴다).
 *  expo/fetch 의 FormData 변환은 string · Blob · bytes() 를 가진 객체만 받고,
 *  React Native 식 `{ uri, name, type }` 파일 파트는 `Unsupported FormDataPart implementation` 예외로 거부한다
 *  (expo/src/winter/fetch/convertFormData.ts) — 요청이 네트워크로 나가지도 못하고 즉시 reject 된다.
 *  → 사진 묶음은 FormData 대신 파일 바이트(expo-file-system File.bytes())로 본문을 직접 조립해 보낸다.
 */

export const SPLAT_MULTIPART_FRAME_FIELD = 'images';
export const SPLAT_MULTIPART_FRAME_TYPE = 'image/jpeg';

/** 올리는 순번(0-based) → 서버가 기대하는 파일 이름 frame_0001.jpg */
export function splatFramePartName(index: number): string {
  const n = Math.max(0, Math.floor(Number(index) || 0)) + 1;
  return `frame_${String(n).padStart(4, '0')}.jpg`;
}

/** multipart boundary — 매 요청 새로 만든다 (요청 본문에 쓰이면 안 되는 문자를 피한다) */
export function createSplatMultipartBoundary(rand: () => number = Math.random): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '----LaimSplatFormBoundary';
  for (let i = 0; i < 16; i += 1) {
    const r = Number(rand());
    const idx = Math.min(chars.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * chars.length)));
    out += chars[idx];
  }
  return out;
}

/** Content-Type 헤더 값 — boundary 를 함께 넘긴다 */
export function splatMultipartContentType(boundary: string): string {
  return `multipart/form-data; boundary=${boundary}`;
}

/** 텍스트 파트(quality 등) 또는 파일 바이트 파트(이미지) */
export type SplatMultipartPart =
  | { field: string; value: string }
  | { field: string; filename: string; contentType?: string; bytes: Uint8Array };

function splatMultipartFieldName(field: string): string {
  return String(field ?? '').replace(/[\r\n"]/g, '');
}

/** multipart/form-data 본문(Uint8Array) — 파트 순서대로 헤더와 바이트를 이어 붙인다 */
export function buildSplatMultipartBody(parts: SplatMultipartPart[], boundary: string): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushText = (text: string) => {
    chunks.push(encoder.encode(text));
  };
  for (const part of parts) {
    const field = splatMultipartFieldName(part.field);
    if ('value' in part) {
      pushText(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"\r\n\r\n${part.value}\r\n`);
    } else {
      const filename = splatMultipartFieldName(part.filename);
      const type = part.contentType || SPLAT_MULTIPART_FRAME_TYPE;
      pushText(
        `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
      );
      chunks.push(part.bytes);
      pushText('\r\n');
    }
  }
  pushText(`--${boundary}--\r\n`);
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** 지난번 스캔본을 '이어서 3D 제작 가능'으로 다시 꺼내 보여 주는 최대 나이 (24시간) */
export const WALK_RESUME_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function walkSavedScanIsResumable(savedAt: number, now: number = Date.now()): boolean {
  if (!Number.isFinite(savedAt) || savedAt <= 0) return false;
  return now - savedAt <= WALK_RESUME_MAX_AGE_MS;
}

/** 모은 프레임 파일 하나의 확인 결과 (파일 목록 화면 · 업로드 전 점검에 같이 쓴다) */
export interface WalkFrameFileInfo {
  uri: string;
  /** 표시용 파일 이름 (frame_0001.jpg) */
  name: string;
  exists: boolean;
  /** 바이트 크기 — 알 수 없으면 null */
  bytes: number | null;
}

/** file:// …/frame_0001.jpg → frame_0001.jpg */
export function frameFileName(uri: string): string {
  const raw = String(uri ?? '');
  const cut = raw.split(/[?#]/)[0];
  const seg = cut.substring(cut.lastIndexOf('/') + 1);
  let name = seg;
  try {
    name = decodeURIComponent(seg);
  } catch {
    name = seg;
  }
  return name || 'frame';
}

/** 412000 → '402KB' · 12500000 → '11.9MB' */
export function formatFileSizeKb(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** 프레임 URI 목록 + 파일 확인 함수 → 파일 목록 (순수 함수 — 단위 테스트) */
export function inspectWalkFrameList(
  frames: string[],
  stat: (uri: string) => { exists: boolean; bytes: number | null },
): WalkFrameFileInfo[] {
  if (!Array.isArray(frames)) return [];
  const out: WalkFrameFileInfo[] = [];
  for (const uri of frames) {
    if (typeof uri !== 'string' || !uri) continue;
    let s: { exists: boolean; bytes: number | null } = { exists: false, bytes: null };
    try {
      s = stat(uri);
    } catch {
      s = { exists: false, bytes: null };
    }
    const exists = !!s?.exists;
    const bytes = exists && typeof s?.bytes === 'number' && Number.isFinite(s.bytes) && s.bytes > 0 ? s.bytes : null;
    out.push({ uri, name: frameFileName(uri), exists, bytes });
  }
  return out;
}

export interface WalkFrameFilesSummary {
  total: number;
  present: number;
  missing: number;
  totalBytes: number;
  /** '49장 모두 있음 · 17.2MB' / '45장 있음 · 4장 없음' */
  text: string;
}

export function summarizeWalkFrameFiles(files: WalkFrameFileInfo[]): WalkFrameFilesSummary {
  const list = Array.isArray(files) ? files : [];
  let present = 0;
  let totalBytes = 0;
  for (const f of list) {
    if (!f?.exists) continue;
    present += 1;
    if (typeof f.bytes === 'number' && Number.isFinite(f.bytes) && f.bytes > 0) totalBytes += f.bytes;
  }
  const total = list.length;
  const missing = total - present;
  const sizeTxt = formatFileSizeKb(totalBytes);
  let text: string;
  if (total === 0) text = '파일이 없어요';
  else if (missing === 0) text = `${present}장 모두 있음${sizeTxt ? ` · ${sizeTxt}` : ''}`;
  else if (present === 0) text = `${missing}장 모두 없음 — 새로 찍어 주세요`;
  else text = `${present}장 있음 · ${missing}장 없음`;
  return { total, present, missing, totalBytes, text };
}

/**
 * 서버 상한(장수 · 총 용량)에 맞춰 프레임을 고르게 추린다.
 *  · 상한 안이면 그대로 전부 돌려준다.
 *  · 넘으면 처음·끝을 살리고 같은 간격으로 maxImages 장을 고른다.
 *  · sizes(바이트)가 있으면 총 용량도 maxBytes 아래로 들어오게 더 드문드문 고른다.
 */
export function planWalkUploadFrames(
  frames: string[],
  opts?: { sizes?: (number | null | undefined)[]; maxImages?: number; maxBytes?: number; minFrames?: number },
): string[] {
  const list = Array.isArray(frames) ? frames.filter((f): f is string => typeof f === 'string' && f.length > 0) : [];
  const n = list.length;
  if (n === 0) return [];
  const maxImages = Math.max(1, Math.floor(opts?.maxImages ?? WALK_SPLAT_UPLOAD_MAX_IMAGES));
  const maxBytes = Math.max(1, Math.floor(opts?.maxBytes ?? WALK_SPLAT_UPLOAD_MAX_BYTES));
  const minFrames = Math.max(1, Math.min(maxImages, Math.floor(opts?.minFrames ?? 1)));
  const sizes = Array.isArray(opts?.sizes) ? opts!.sizes! : [];
  const sizeAt = (i: number): number => {
    const b = sizes[i];
    return typeof b === 'number' && Number.isFinite(b) && b > 0 ? b : 0;
  };

  const pickEven = (count: number): string[] => {
    const m = Math.min(n, Math.max(1, count));
    if (m >= n) return list.slice();
    const out: string[] = [];
    let lastIdx = -1;
    for (let j = 0; j < m; j += 1) {
      let idx = Math.round((j * (n - 1)) / (m - 1));
      if (idx <= lastIdx) idx = lastIdx + 1;
      if (idx >= n) idx = n - 1;
      lastIdx = idx;
      out.push(list[idx]);
    }
    return out;
  };
  const bytesOf = (pickedCount: number): number => {
    // 고른 개수로 원래 인덱스를 다시 계산해 크기를 합한다 (idx 계산은 pickEven 과 같은 규칙)
    if (pickedCount >= n) return sizes.length ? list.reduce((s, _, i) => s + sizeAt(i), 0) : 0;
    let sum = 0;
    let lastIdx = -1;
    for (let j = 0; j < pickedCount; j += 1) {
      let idx = Math.round((j * (n - 1)) / (pickedCount - 1));
      if (idx <= lastIdx) idx = lastIdx + 1;
      if (idx >= n) idx = n - 1;
      lastIdx = idx;
      sum += sizeAt(idx);
    }
    return sum;
  };

  let count = Math.min(n, maxImages);
  if (!sizes.length) return pickEven(count);
  if (count >= n && bytesOf(count) <= maxBytes) return list.slice();
  let guard = 0;
  while (count > minFrames && bytesOf(count) > maxBytes && guard < 64) {
    count = Math.max(minFrames, Math.floor(count * 0.85));
    guard += 1;
  }
  return pickEven(count);
}

/** 이 실패를 조용히 다시 시도해 볼 만한지 (일시적 네트워크 · 타임아웃 · 5xx) */
export function walkSplatErrorRetryable(status: number, code: string): boolean {
  if (
    code === 'upload_network' ||
    code === 'upload_timeout' ||
    code === 'splat_unreachable' ||
    code === 'splat_upstream_error' ||
    code === 'splat_invalid_response' ||
    // 나눠 올리기 도중 업로드가 만료·정리됐다 → 처음부터 다시 올리면 된다
    code === 'upload_not_found'
  ) {
    return true;
  }
  if (
    code === 'splat_not_configured' ||
    code === 'splat_power_unavailable' ||
    code === 'splat_wake_failed' ||
    code === 'splat_auth' ||
    code === 'splat_bad_request' ||
    code === 'bad_request' ||
    code === 'payload_too_large' ||
    code === 'splat_busy' ||
    code === 'splat_waking' ||
    code === 'not_found' ||
    code === 'splat_not_ready' ||
    code === 'files_missing'
  ) {
    return false;
  }
  return status >= 500;
}

/** 실패한 잡에서 하단 메인 버튼이 할 일 — 'retry'(다시 시도) · 'retake'(다시 찍기) · 'none' */
export type WalkSplatErrorCta = 'retry' | 'retake' | 'none';

export function walkSplatErrorCta(job: WalkSplatJob | null | undefined): WalkSplatErrorCta {
  if (!job || job.phase !== 'error') return 'none';
  if (job.errorCode === 'files_missing') return 'retake';
  return 'retry';
}

/* ───────────────────── [다시 시도] — 실패한 서버 잡을 새 업로드로 다시 시작 (2026-12-29) ─────────────────────
 *
 *  버그(2026-12-29 · 잡 55b97ee6739d8865402b02a4 COLMAP exit 1): 서버가 복원을 실패한 잡(=`jobId` 있음)에서
 *  [다시 시도]를 누르면 `retryJob` 이 같은 (이미 failed 인) `jobId` 를 그대로 다시 폴링했다. 업로드가 끝나며
 *  `frames` 를 비웠으니 다시 올리지도 못하고, 3초 뒤 같은 실패를 보고 → 같은 화면이 끝없이 반복됐다.
 *  · 서버가 실패로 끝낸 잡(splat_failed · 예전 저장 잡의 errorCode null 포함) → 남은 프레임으로 **새 업로드 세션**
 *    (chunk → commit → 새 job)을 시작한다. `jobId` 는 비운다.
 *  · 25분 확인 시간 초과(poll_timeout)는 서버 잡이 아직 살아 있을 수 있으니 같은 `jobId` 를 이어서 폴링한다.
 *  · 프레임이 기기에 남아 있지 않으면 files_missing → [다시 찍기].
 */

/** 실패한 잡의 [다시 시도] 가 할 일 — 'resume'(같은 서버 잡 이어 폴링) · 'reupload'(새 업로드 세션) · 'none' */
export type WalkSplatRetryKind = 'resume' | 'reupload' | 'none';

export function walkSplatRetryKind(job: WalkSplatJob | null | undefined): WalkSplatRetryKind {
  if (!job || job.phase !== 'error') return 'none';
  if (job.jobId && job.errorCode === 'poll_timeout') return 'resume';
  return 'reupload';
}

/** [다시 시도] 로 이어 갈 다음 잡 상태 (순수 함수 — 남은 프레임 확인은 호출자가 해서 넘긴다) */
export interface WalkSplatRetryPlan {
  kind: WalkSplatRetryKind | 'no-frames';
  job: WalkSplatJob | null;
}

export function planWalkSplatRetry(
  job: WalkSplatJob | null | undefined,
  frames: string[],
  now: number,
): WalkSplatRetryPlan {
  const kind = walkSplatRetryKind(job);
  if (!job || kind === 'none') return { kind: 'none', job: null };
  if (kind === 'resume') {
    return {
      kind: 'resume',
      job: {
        ...job,
        phase: 'processing',
        processingStartedAt: now,
        progress: 0,
        stage: null,
        errorText: null,
        errorCode: null,
      },
    };
  }
  const present = Array.isArray(frames) ? frames.filter((f): f is string => typeof f === 'string' && f.length > 0) : [];
  if (present.length < WALK_MIN_FRAMES) {
    return {
      kind: 'no-frames',
      job: {
        ...job,
        jobId: null,
        frames: [],
        errorText: WALK_SPLAT_NO_FRAMES_TEXT,
        errorCode: 'files_missing',
      },
    };
  }
  return {
    kind: 'reupload',
    job: {
      ...job,
      phase: 'waking',
      wakeStartedAt: now,
      uploadStartedAt: null,
      processingStartedAt: null,
      serverElapsedSec: null,
      progress: 0,
      stage: null,
      errorText: null,
      errorCode: null,
      uploadAttempt: 0,
      uploadedCount: 0,
      uploadTotalCount: 0,
      stagedUploadId: null,
      stagedAt: null,
      jobId: null,
      frames: present,
      frameCount: present.length,
    },
  };
}

/** 걸으며 3D 결과 제목 (예: '걸으며 3D 12-27 16:45') */
export function walkSplatResultTitle(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `걸으며 3D ${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}`;
}

/** 진행 중(백그라운드에서 돌고 있는) 단계인지 */
export function walkSplatIsActive(phase: WalkSplatPhase | null | undefined): boolean {
  return phase === 'waking' || phase === 'uploading' || phase === 'processing';
}

/** 단계 한 줄 이름 */
export function walkSplatStepLabel(phase: WalkSplatPhase | null | undefined): string {
  switch (phase) {
    case 'waking':
      return '3D 서버 켜는 중…';
    case 'uploading':
      return '프레임 올리는 중…';
    case 'processing':
      return '3D 만드는 중…';
    case 'done':
      return '3D 스캔 완성';
    case 'error':
      return '3D 만들기를 멈췄어요';
    default:
      return '3D 대기';
  }
}

/**
 * 진행 중이거나 실패한 3D 생성 잡
 *  2026-12-29: 사진을 먼저 올려 두고 GPU 기동을 기다리는 흐름 — 업로드를 마친 upload_id 를
 *  `stagedUploadId` 에 기억해 두고, 서버가 깨면 사진을 다시 올리지 않고 그 세션으로 commit 만 다시 부른다.
 */
export interface WalkSplatJob {
  id: string;
  phase: WalkSplatPhase;
  createdAt: number;
  wakeStartedAt: number | null;
  uploadStartedAt: number | null;
  processingStartedAt: number | null;
  quality: SplatQuality;
  frameCount: number;
  /** 업로드·재시도에 쓸 프레임 URI (업로드가 끝나면 비운다) */
  frames: string[];
  /** 뷰어 '이름으로 묻기'에 붙일 실측 치수 */
  dims: ViewerDim[];
  /** 서버 잡 ID (업로드가 끝나면 채워진다) */
  jobId: string | null;
  /** 0~1 (복원 진행률) */
  progress: number;
  stage: string | null;
  etaMinSec: number;
  etaMaxSec: number;
  /** 서버가 알려 준 기동 경과(초) */
  serverElapsedSec: number | null;
  errorText: string | null;
  /** 실패 원인 코드 (upload_network · upload_timeout · files_missing …) — 하단 버튼이 다시 시도/다시 찍기를 고른다 */
  errorCode?: string | null;
  /** 업로드 재시도 횟수 (0 = 첫 시도) */
  uploadAttempt?: number;
  /** 나눠 올리기 진행 — 서버가 받은 장수 / 보내는 전체 장수 (0 이면 아직 시작 전) */
  uploadedCount?: number;
  uploadTotalCount?: number;
  /** 사진을 다 올려 둔 업로드 세션 id — 서버가 깨면 이 세션으로 commit 만 다시 부른다 (commit 503 splat_waking 뒤) */
  stagedUploadId?: string | null;
  /** stagedUploadId 를 기억해 둔 시각 — 서버 스테이징 TTL(30분)을 넘기면 이어 쓰지 않는다 */
  stagedAt?: number | null;
  title: string;
}

/** 완성돼 저장 목록에 남는 3D 스캔 */
export interface WalkSplatResult {
  jobId: string;
  title: string;
  createdAt: number;
  completedAt: number;
  quality: SplatQuality;
  frameCount: number;
  gaussians: number | null;
  dims: ViewerDim[];
}

/** 모은 프레임으로 백그라운드 3D 생성 잡을 만든다 (서버 켜기 대기부터 시작) */
export function createWalkSplatJob(input: {
  scan: WalkScanSnapshot;
  quality: SplatQuality;
  dims?: ViewerDim[];
  now?: number;
}): WalkSplatJob {
  const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
  const frames = Array.isArray(input.scan?.frames)
    ? input.scan.frames.filter((f): f is string => typeof f === 'string' && f.length > 0)
    : [];
  return {
    id: `ws-${now.toString(36)}`,
    phase: 'waking',
    createdAt: now,
    wakeStartedAt: now,
    uploadStartedAt: null,
    processingStartedAt: null,
    quality: (WALK_QUALITY_KEYS as string[]).includes(String(input.quality)) ? input.quality : 'standard',
    frameCount: frames.length,
    frames,
    dims: Array.isArray(input.dims) ? input.dims : [],
    jobId: null,
    progress: 0,
    stage: null,
    etaMinSec: SPLAT_WAKE_ETA_MIN_SEC,
    etaMaxSec: SPLAT_WAKE_ETA_MAX_SEC,
    serverElapsedSec: null,
    errorText: null,
    errorCode: null,
    uploadAttempt: 0,
    uploadedCount: 0,
    uploadTotalCount: 0,
    stagedUploadId: null,
    stagedAt: null,
    title: walkSplatResultTitle(new Date(now)),
  };
}

/** 진행 카드에 쓸 문구 — 단계 이름 · 보조 설명 · 진행률(0~1, null 이면 막대 생략) */
export interface WalkSplatCardLines {
  label: string;
  detail: string;
  progress: number | null;
}

export function walkSplatElapsedSec(job: WalkSplatJob, now: number): number {
  const start = job.processingStartedAt ?? job.createdAt;
  return Math.max(0, Math.floor((now - start) / 1000));
}

export function walkSplatCardLines(job: WalkSplatJob, now: number): WalkSplatCardLines {
  const etaMin = job.etaMinSec > 0 ? job.etaMinSec : SPLAT_WAKE_ETA_MIN_SEC;
  const etaMax = job.etaMaxSec > 0 ? job.etaMaxSec : SPLAT_WAKE_ETA_MAX_SEC;
  const lo = Math.max(1, Math.round(etaMin / 60));
  const hi = Math.max(lo, Math.round(etaMax / 60));
  switch (job.phase) {
    case 'waking': {
      const el = wakeElapsedSec(job.wakeStartedAt, job.serverElapsedSec, now);
      const elTxt = formatElapsed(el);
      let detail: string;
      if (el < etaMin) detail = `지금 ${elTxt} 지남 · 보통 ${lo}~${hi}분 걸려요`;
      else if (el < etaMax) {
        const left = Math.max(1, Math.ceil((etaMax - el) / 60));
        detail = `지금 ${elTxt} · 약 ${left}분 남았어요`;
      } else detail = `지금 ${elTxt} · 조금만 더 기다려 주세요`;
      // 사진을 이미 다 올려 두고 GPU 기동을 기다리는 중 — 한 줄로 그 사실을 알려 준다
      if (job.stagedUploadId) {
        return {
          label: '사진 올리기 완료 · 3D 서버 켜는 중…',
          detail: `사진 ${Math.max(0, Math.floor(job.frameCount || job.frames.length || 0))}장 올려 둠 · ${detail}`,
          progress: splatWakeProgress(el, etaMax),
        };
      }
      return { label: '3D 서버 켜는 중…', detail, progress: splatWakeProgress(el, etaMax) };
    }
    case 'uploading': {
      if (job.stagedUploadId) {
        return {
          label: '3D로 보내는 중…',
          detail: `올려 둔 사진 ${Math.max(0, Math.floor(job.frameCount || 0))}장을 3D 서버로 보내는 중`,
          progress: null,
        };
      }
      const attempt = typeof job.uploadAttempt === 'number' && job.uploadAttempt > 0 ? Math.floor(job.uploadAttempt) : 0;
      const total = Math.max(
        0,
        typeof job.uploadTotalCount === 'number' && job.uploadTotalCount > 0
          ? Math.floor(job.uploadTotalCount)
          : Math.floor(job.frameCount || 0),
      );
      const uploaded =
        typeof job.uploadedCount === 'number' && job.uploadedCount > 0
          ? Math.min(total, Math.floor(job.uploadedCount))
          : 0;
      const retryNote = attempt > 0 ? ` · 다시 연결하는 중 (${attempt + 1}번째 시도)` : '';
      const hasProgress = uploaded > 0 && total > 0;
      return {
        label: hasProgress
          ? `사진 올리는 중 ${uploaded} / ${total}장`
          : attempt > 0
            ? '프레임 다시 올리는 중…'
            : '프레임 올리는 중…',
        detail: `${total || job.frameCount}장 보내는 중 · 지금 ${formatElapsed(walkSplatElapsedSec(job, now))}${retryNote}`,
        progress: hasProgress ? uploaded / total : null,
      };
    }
    case 'processing': {
      const pct = Math.round((Number.isFinite(job.progress) ? job.progress : 0) * 100);
      const stage = job.stage ? splatStageLabel(job.stage) : '차례 기다리는 중';
      return {
        label: `3D 만드는 중… ${pct}%`,
        detail: `${stage} · 지금 ${formatElapsed(walkSplatElapsedSec(job, now))} · 보통 4~7분 걸려요`,
        progress: Math.max(0, Math.min(1, job.progress || 0)),
      };
    }
    case 'error':
      return { label: '3D 만들기를 멈췄어요', detail: job.errorText ?? '잠시 후 다시 시도해 주세요.', progress: 0 };
    case 'done':
      return { label: '3D 스캔 완성', detail: '아래 3D 스캔 목록에 저장됐어요', progress: 1 };
    default:
      return { label: '3D 대기', detail: '', progress: 0 };
  }
}

/**
 * 기동 대기 중 서버 상태를 받았을 때 다음 동작 (순수 함수 — 단위 테스트)
 *
 *  2026-12-29: 사진을 먼저 올려 두는 흐름 — 서버가 starting 이어도(기동 중) 이제 POST /api/splat/uploads 가
 *  200 을 주므로 바로 업로드로 넘어간다.
 *  단, 사진을 다 올려 둔 세션(stagedUploadId)이 있으면 서버가 ready 가 될 때까지 기다렸다가 그 세션으로 commit 만 다시 부른다.
 */
export interface WalkSplatWakeOutcome {
  action: 'upload' | 'wait' | 'error';
  errorText?: string;
  etaMinSec: number;
  etaMaxSec: number;
  serverElapsedSec: number | null;
}

export function walkSplatWakeOutcome(
  job: WalkSplatJob,
  server: SplatServerStatus | null,
  now: number,
): WalkSplatWakeOutcome {
  const etaMinSec = server && server.etaMinSec > 0 ? server.etaMinSec : job.etaMinSec > 0 ? job.etaMinSec : SPLAT_WAKE_ETA_MIN_SEC;
  const etaMaxSec = server && server.etaMaxSec > 0 ? server.etaMaxSec : job.etaMaxSec > 0 ? job.etaMaxSec : SPLAT_WAKE_ETA_MAX_SEC;
  const serverElapsedSec =
    server && typeof server.elapsedSec === 'number' && Number.isFinite(server.elapsedSec)
      ? Math.max(0, Math.floor(server.elapsedSec))
      : job.serverElapsedSec;
  const base = { etaMinSec, etaMaxSec, serverElapsedSec };
  const elapsed = wakeElapsedSec(job.wakeStartedAt, serverElapsedSec, now);
  if (server) {
    if (server.state === 'ready') return { action: 'upload', ...base };
    if (server.state === 'failed') return { action: 'error', errorText: splatErrorText(0, 'splat_wake_failed'), ...base };
    if (server.state === 'unavailable') {
      return { action: 'error', errorText: splatErrorText(0, 'splat_power_unavailable'), ...base };
    }
  }
  if (splatWakeTimedOut(elapsed)) return { action: 'error', errorText: splatWakeTimeoutText(), ...base };
  // 기동 중(starting)이어도 사진은 먼저 올려 둔다 — 단, 이미 다 올려 둔 세션이 있으면 ready 가 될 때까지 기다린다
  if (server && server.state === 'starting' && !job.stagedUploadId) return { action: 'upload', ...base };
  return { action: 'wait', ...base };
}

/**
 * 앱이 백그라운드에 있어 JS 타이머가 멈춰 있던 시간(sleepGapMs)은 기동 대기 12분 경과에서 뺀다.
 *
 *  2026-12-28 16:28 스캔(IMG_5179): [3D로 만들기] 직후 다른 앱(통화)으로 돌아가면 iOS 가 이 앱의 JS 타이머를 멈춘다.
 *  20분 뒤 앱으로 돌아오면 첫 tick 이 (30초 넘게 지났으므로) 서버를 다시 깨우면서, 멈추기 전 wakeStartedAt 으로
 *  20분31초를 경과로 세어 곧바로 '3D 서버가 12분 안에 켜지지 않았어요' 로 실패시켰다 — 서버는 그때 막 켜진 상태였다.
 *  잠시 멈춰 있던 시간만큼 wakeStartedAt 을 뒤로 밀어, 깨어난 뒤 실제로 기다린 시간만 세게 한다.
 *  (sleepGapMs 가 임계값 이하이면 정상 폴링이므로 잡을 그대로 돌려준다)
 */
export function excludeWalkSplatWakeSleep(job: WalkSplatJob, sleepGapMs: number): WalkSplatJob {
  if (!job || typeof job.wakeStartedAt !== 'number' || !Number.isFinite(job.wakeStartedAt)) return job;
  if (!Number.isFinite(sleepGapMs) || sleepGapMs <= WALK_SPLAT_WAKE_SLEEP_GAP_MS) return job;
  return {
    ...job,
    wakeStartedAt: job.wakeStartedAt + Math.floor(sleepGapMs),
    serverElapsedSec: null,
  };
}

/** 복원 상태(잡) 응답을 받았을 때 다음 동작 (순수 함수 — 단위 테스트) */
export interface WalkSplatPollOutcome {
  action: 'done' | 'wait' | 'error';
  errorText?: string;
  /** 'splat_failed'(서버 잡이 실패로 끝남) · 'poll_timeout'(확인 시간 초과 — 서버 잡은 살아 있을 수 있음) */
  errorCode?: string | null;
  progress: number;
  stage: string | null;
}

export function walkSplatPollOutcome(job: WalkSplatJob, status: SplatJobStatus, now: number): WalkSplatPollOutcome {
  const progress = Math.max(0, Math.min(1, Number.isFinite(status.progress) ? status.progress : 0));
  if (status.status === 'done') return { action: 'done', progress: 1, stage: status.stage ?? 'done' };
  if (status.status === 'failed') {
    return {
      action: 'error',
      errorText: walkSplatFailedText(status.error),
      errorCode: 'splat_failed',
      progress,
      stage: status.stage,
    };
  }
  const startedAt = job.processingStartedAt ?? job.createdAt;
  if (Number.isFinite(now) && now - startedAt > WALK_SPLAT_POLL_MAX_MS) {
    return { action: 'error', errorText: WALK_SPLAT_POLL_TIMEOUT_TEXT, errorCode: 'poll_timeout', progress, stage: status.stage };
  }
  return { action: 'wait', progress, stage: status.stage };
}

/** 완성된 잡 → 저장 목록 항목 */
export function walkSplatResultFromJob(job: WalkSplatJob, status: SplatJobStatus | null, now: number): WalkSplatResult {
  return {
    jobId: job.jobId ?? status?.jobId ?? '',
    title: job.title,
    createdAt: job.createdAt,
    completedAt: now,
    quality: job.quality,
    frameCount: job.frameCount,
    gaussians: status && typeof status.gaussians === 'number' ? status.gaussians : null,
    dims: Array.isArray(job.dims) ? job.dims : [],
  };
}

/** 완성 목록에 추가 — 같은 jobId 는 하나만, 최신순, 최대 WALK_SPLAT_RESULTS_MAX 개 */
export function upsertWalkSplatResult(list: WalkSplatResult[], result: WalkSplatResult): WalkSplatResult[] {
  const prev = Array.isArray(list) ? list : [];
  if (!result || !isValidSplatJobId(result.jobId)) return prev;
  const rest = prev.filter((r) => r && r.jobId !== result.jobId);
  return [result, ...rest].slice(0, WALK_SPLAT_RESULTS_MAX);
}

export function removeWalkSplatResult(list: WalkSplatResult[], jobId: string): WalkSplatResult[] {
  return (Array.isArray(list) ? list : []).filter((r) => r && r.jobId !== jobId);
}

export function findWalkSplatResult(list: WalkSplatResult[], jobId: string | null | undefined): WalkSplatResult | null {
  if (!jobId || !Array.isArray(list)) return null;
  return list.find((r) => r && r.jobId === jobId) ?? null;
}

/**
 * 사진을 다 올려 둔 업로드 세션(stagedUploadId)을 앱을 다시 열었을 때 이어 써도 되는지.
 *  · 2026-12-29(서버 자동 commit): GPU 가 ready 가 되면 서버(reap cron)가 대신 commit 해 주어, 앱을 다시 열었을 때는
 *    이 세션이 이미 committed(잡 진행 중 · 결과 보관까지 기한 90분)일 수 있다. 그래서 앱이 임의로 25분에 버리지 않고,
 *    90분 안이면 그 세션으로 commit 을 먼저 불러 본다 — 서버가 404 upload_not_found 를 주면 그때 세션을 버리고
 *    기기 프레임으로 다시 올린다. (열려 있는 세션은 서버가 기동 중에 만료를 늘려 주고, 마지막 chunk + 30분이 기본 TTL)
 */
export const WALK_SPLAT_STAGED_RESUME_MAX_MS = 90 * 60 * 1000;

export function walkSplatStagedResumable(job: WalkSplatJob | null | undefined, now: number): boolean {
  if (!job || !isValidSplatJobId(job.stagedUploadId ?? null)) return false;
  if (job.phase !== 'waking' && job.phase !== 'uploading') return false;
  const at = typeof job.stagedAt === 'number' && Number.isFinite(job.stagedAt) ? job.stagedAt : job.createdAt;
  return Math.max(0, now - at) <= WALK_SPLAT_STAGED_RESUME_MAX_MS;
}

/** 잡 → 저장 문자열 (업로드가 끝난 뒤에는 프레임 목록을 빼서 저장 크기를 줄인다) */
export function serializeWalkSplatJob(job: WalkSplatJob): string {
  const frames = job.phase === 'processing' || job.phase === 'done' ? [] : job.frames;
  return JSON.stringify({ v: WALK_SPLAT_JOB_VERSION, ...job, frames });
}

function parseViewerDims(raw: unknown): ViewerDim[] {
  if (!Array.isArray(raw)) return [];
  const out: ViewerDim[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    if (typeof d.name !== 'string') continue;
    if (typeof d.value !== 'number' || !Number.isFinite(d.value)) continue;
    if (d.unit !== 'm' && d.unit !== 'm2' && d.unit !== 'm3') continue;
    out.push({
      name: d.name,
      value: d.value,
      unit: d.unit,
      ...(typeof d.note === 'string' ? { note: d.note } : {}),
    });
  }
  return out;
}

/** AsyncStorage 문자열 → 진행 잡 (형식이 틀리거나 너무 오래됐으면 null) */
export function deserializeWalkSplatJob(raw: string | null | undefined, now: number = Date.now()): WalkSplatJob | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const p = parsed as Record<string, unknown>;
  if (p.v !== WALK_SPLAT_JOB_VERSION) return null;
  const id = typeof p.id === 'string' && p.id ? p.id : null;
  const phase = typeof p.phase === 'string' && (WALK_SPLAT_PHASES as string[]).includes(p.phase) ? (p.phase as WalkSplatPhase) : null;
  if (!id || !phase) return null;
  const createdAt = typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : 0;
  if (!createdAt) return null;
  if (now - createdAt > WALK_SPLAT_JOB_MAX_AGE_MS) return null;
  const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const frames = Array.isArray(p.frames) ? p.frames.filter((f): f is string => typeof f === 'string' && f.length > 0) : [];
  const quality: SplatQuality = (WALK_QUALITY_KEYS as string[]).includes(String(p.quality))
    ? (p.quality as SplatQuality)
    : 'standard';
  const progressRaw = typeof p.progress === 'number' && Number.isFinite(p.progress) ? p.progress : 0;
  return {
    id,
    phase,
    createdAt,
    wakeStartedAt: numOrNull(p.wakeStartedAt),
    uploadStartedAt: numOrNull(p.uploadStartedAt),
    processingStartedAt: numOrNull(p.processingStartedAt),
    quality,
    frameCount: typeof p.frameCount === 'number' && Number.isFinite(p.frameCount) ? Math.max(0, Math.floor(p.frameCount)) : frames.length,
    frames,
    dims: parseViewerDims(p.dims),
    jobId: typeof p.jobId === 'string' && isValidSplatJobId(p.jobId) ? p.jobId : null,
    progress: Math.max(0, Math.min(1, progressRaw)),
    stage: typeof p.stage === 'string' ? p.stage : null,
    etaMinSec: typeof p.etaMinSec === 'number' && p.etaMinSec > 0 ? p.etaMinSec : SPLAT_WAKE_ETA_MIN_SEC,
    etaMaxSec: typeof p.etaMaxSec === 'number' && p.etaMaxSec > 0 ? p.etaMaxSec : SPLAT_WAKE_ETA_MAX_SEC,
    serverElapsedSec: numOrNull(p.serverElapsedSec),
    errorText: typeof p.errorText === 'string' ? p.errorText : null,
    errorCode: typeof p.errorCode === 'string' && p.errorCode ? p.errorCode : null,
    uploadAttempt:
      typeof p.uploadAttempt === 'number' && Number.isFinite(p.uploadAttempt)
        ? Math.max(0, Math.floor(p.uploadAttempt))
        : 0,
    uploadedCount:
      typeof p.uploadedCount === 'number' && Number.isFinite(p.uploadedCount)
        ? Math.max(0, Math.floor(p.uploadedCount))
        : 0,
    uploadTotalCount:
      typeof p.uploadTotalCount === 'number' && Number.isFinite(p.uploadTotalCount)
        ? Math.max(0, Math.floor(p.uploadTotalCount))
        : 0,
    stagedUploadId:
      (phase === 'waking' || phase === 'uploading') && typeof p.stagedUploadId === 'string' && isValidSplatJobId(p.stagedUploadId)
        ? p.stagedUploadId
        : null,
    stagedAt: numOrNull(p.stagedAt),
    title: typeof p.title === 'string' && p.title ? p.title : walkSplatResultTitle(new Date(createdAt)),
  };
}

export function serializeWalkSplatResults(list: WalkSplatResult[]): string {
  return JSON.stringify({ v: WALK_SPLAT_RESULTS_VERSION, results: Array.isArray(list) ? list : [] });
}

/** AsyncStorage 문자열 → 완성 저장 목록 (형식이 틀린 항목은 버린다) */
export function deserializeWalkSplatResults(raw: string | null | undefined): WalkSplatResult[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object') return [];
  const p = parsed as Record<string, unknown>;
  if (p.v !== WALK_SPLAT_RESULTS_VERSION || !Array.isArray(p.results)) return [];
  const out: WalkSplatResult[] = [];
  for (const item of p.results) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const jobId = typeof r.jobId === 'string' && isValidSplatJobId(r.jobId) ? r.jobId : '';
    if (!jobId) continue;
    const createdAt = typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0;
    const completedAt = typeof r.completedAt === 'number' && Number.isFinite(r.completedAt) ? r.completedAt : createdAt;
    if (!createdAt) continue;
    const quality: SplatQuality = (WALK_QUALITY_KEYS as string[]).includes(String(r.quality))
      ? (r.quality as SplatQuality)
      : 'standard';
    out.push({
      jobId,
      title: typeof r.title === 'string' && r.title ? r.title : walkSplatResultTitle(new Date(createdAt)),
      createdAt,
      completedAt,
      quality,
      frameCount: typeof r.frameCount === 'number' && Number.isFinite(r.frameCount) ? Math.max(0, Math.floor(r.frameCount)) : 0,
      gaussians: typeof r.gaussians === 'number' && Number.isFinite(r.gaussians) ? r.gaussians : null,
      dims: parseViewerDims(r.dims),
    });
  }
  out.sort((a, b) => b.completedAt - a.completedAt);
  return out.slice(0, WALK_SPLAT_RESULTS_MAX);
}

/* ───────────────────── 자유 걷기 모드 — 캡처 중 한 줄 안내 (빌드 23 OTA · 2026-12-27) ─────────────────────
 * 숙제처럼 지시하는 문구(오른쪽으로 도세요 · 여기서 머무르세요 …)는 기본으로 띄우지 않고,
 * 평온한 한 줄만 보여 준다. 트래킹이 약할 때(limited · ar_paused)만 짧은 주의 문구로 바꾼다.
 */
export const WALK_CALM_HINT = '천천히 걸으며 공간을 훑어 주세요';
/** 빌드 27: 0.5× 초광각·줌(자이로 방향 가이드) 캡처 중 한 줄 — 위치·거리 안내 없이 방향만 안내한다 */
export const WALK_MOTION_HINT = '초광각·줌 모드예요 — 방향만 안내해요';

export function walkCaptureBannerText(hint: string | null | undefined, motion?: boolean): string {
  if (hint === 'limited' || hint === 'ar_paused' || hint === 'motion_limited') return WALK_HINTS[hint];
  if (motion) return WALK_MOTION_HINT;
  return WALK_CALM_HINT;
}

/** 캡처 중 주의 문구인지 (색·아이콘을 경고로 바꾼다) */
export function walkCaptureWarning(hint: string | null | undefined): boolean {
  return hint === 'limited' || hint === 'ar_paused' || hint === 'motion_limited';
}

/** 완성 시각 표기 — 방금 전 · N분 전 · N시간 전 · 그 밖에는 'M-D HH:mm' */
export function walkSplatTimeAgo(ts: number, now: number = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return '방금 전';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}분 전`;
  if (diffSec < 24 * 3600) return `${Math.floor(diffSec / 3600)}시간 전`;
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ───────────────────── 온디바이스 3D (빌드 28 · M3) — 걷기 스캔 GPU 업로드 끄기 ─────────────────────
 * 2026-12-30 대표님 지시: 3D 스캔 주력을 GPU(SaladCloud COLMAP+gsplat · 과금)에서 폰 안에서 끝나는
 * 온디바이스 3D(LiDAR 메시 + 사진 텍스처 → USDZ → AR Quick Look)로 전환한다.
 *  · WALK_GPU_3D_ENABLED = false — 걷기 스캔 [3D로 만들기] 는 서버로 아무것도 올리지 않는다
 *    (자동 서버 켜기·업로드·폴링·서버 자동 commit 없음). 예전 GPU 결과 보관록은 그대로 읽을 수 있다.
 *  · 결과 USDZ 는 AR Quick Look(앱 안) · 기존 「링크 공유」(/api/scans/shares · 60MB 상한)로 본다.
 */
export const WALK_GPU_3D_ENABLED = false;
/** 온디바이스 3D 만들기 시간 상한(초) — 넘으면 네이티브가 멈추고 ok:false reason:'timeout' */
export const WALK_ONDEVICE_3D_MAX_SECONDS = 90;
/** 공유 링크 업로드 상한(60MB — scanShare.ts SCAN_SHARE_MAX_BYTES 와 같은 값) */
export const WALK_ONDEVICE_3D_MAX_BYTES = 60 * 1024 * 1024;
/** 마지막 온디바이스 3D 결과(기기): { usdz, name, createdAt, triangles?, bytes?, coverage? } */
export const WALK_ONDEVICE_LAST_KEY = 'laim:lidar3d:last:v1';

/** 온디바이스 3D 실패 reason → 사용자 안내 문구 */
export function walkOnDevice3dErrorText(reason: string | null | undefined): string {
  switch (reason) {
    case 'unsupported':
      return '온디바이스 3D는 새 빌드(28)에서 쓸 수 있어요. 그 전에는 같은 스캔을 링크 공유로 볼 수 있어요.';
    case 'no_mesh':
    case 'mesh_parse_failed':
      return 'LiDAR 메시가 없어서 3D를 만들지 못했어요. 아이폰 프로에서 「LiDAR 메시도 함께 저장」을 켜고 다시 찍어 주세요.';
    case 'no_poses':
    case 'path_parse_failed':
      return '사진의 위치 정보가 없어요. 1× 표준 렌즈로 AR 추적을 켜고 다시 찍어 주세요.';
    case 'no_frames':
    case 'bad_dir':
      return '찍어 둔 사진을 찾지 못했어요. 다시 스캔해 주세요.';
    case 'timeout':
      return '3D를 만드는 데 시간이 오래 걸려 멈췄어요. 조금 더 짧게 다시 찍어 주세요.';
    case 'texture_failed':
    case 'usdz_failed':
      return '3D 파일을 마무리하지 못했어요. 한 번 더 시도하거나 다시 찍어 주세요.';
    default:
      return '3D 파일을 만들지 못했어요. 한 번 더 시도해 주세요.';
  }
}

/** 온디바이스 3D 걸린 시간 표기 — '12.3초' / '1분 5초' */
export function formatOnDevice3dSeconds(ms: number | null | undefined): string {
  if (!Number.isFinite(Number(ms)) || Number(ms) < 0) return '';
  const s = Number(ms) / 1000;
  if (s < 60) return `${s.toFixed(1)}초`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s - m * 60);
  return `${m}분 ${rest}초`;
}

/** 결과 요약 한 줄 — '3.2만 삼각형 · 질감 86% · 12.4MB · 크기 4.0×5.4×3.0m · 12.3초' (값이 없으면 빼고) */
export function onDevice3dSummary(r: {
  triangles?: number;
  coverage?: number;
  bytes?: number;
  durationMs?: number;
  sizeM?: number[];
}): string {
  const parts: string[] = [];
  const tri = Number(r.triangles);
  if (Number.isFinite(tri) && tri > 0) {
    parts.push(tri >= 10000 ? `${(tri / 10000).toFixed(1)}만 삼각형` : `${Math.round(tri)}개 삼각형`);
  }
  const cov = Number(r.coverage);
  if (Number.isFinite(cov) && cov > 0) parts.push(`질감 ${Math.round(Math.min(1, cov) * 100)}%`);
  const bytes = Number(r.bytes);
  if (Number.isFinite(bytes) && bytes > 0) parts.push(`${(bytes / (1024 * 1024)).toFixed(1)}MB`);
  // 빌드 29: 메시 전체 치수 (가로 × 높이 × 깊이 m) — 다층이면 높이가 층 높이 합이 된다
  const dims = Array.isArray(r.sizeM) ? r.sizeM.map(Number) : [];
  if (dims.length === 3 && dims.every((v) => Number.isFinite(v) && v > 0) && Math.max(...dims) > 0.01) {
    parts.push(`크기 ${formatOnDevice3dSize(dims[0])}×${formatOnDevice3dSize(dims[1])}×${formatOnDevice3dSize(dims[2])}m`);
  }
  const sec = formatOnDevice3dSeconds(r.durationMs);
  if (sec) parts.push(sec);
  return parts.join(' · ');
}

/** 치수 한 값 — 1m 미만은 cm 로: 0.42 → '42cm', 4.02 → '4.0' */
export function formatOnDevice3dSize(m: number): string {
  if (!Number.isFinite(m) || m <= 0) return '0';
  if (m < 1) return `${Math.round(m * 100)}cm`;
  return m.toFixed(1);
}

/** 공유 링크 올리기 전 상한 확인 — 60MB 넘으면 false */
export function walkOnDevice3dWithinShareLimit(bytes: number | null | undefined): boolean {
  const b = Number(bytes);
  return Number.isFinite(b) && b > 0 && b <= WALK_ONDEVICE_3D_MAX_BYTES;
}
