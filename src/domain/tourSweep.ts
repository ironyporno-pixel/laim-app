/**
 * 360° 로드뷰 투어 — 「한 바퀴 스윕 촬영」 순수 로직 (React Native 의존 없음)
 *
 *  지점을 찍을 때 사진 한 장 대신, 제자리에 서서 제자리에서 한 바퀴 도는 동안
 *  프레임을 모아(걸으며 3D 스캔의 LaimWalk AR 엔진 — 15° 마다 회전 캡처) 하나의 360° 파노라마로 이어 붙인다.
 *
 *  이 파일에는 전부 순수 함수만 둔다 (node 테스트로 검증).
 *   · 조준(回轉) 누적    : onGuide.yaw(10Hz · 시작 방향 0°, 오른쪽이 +) 를 이어 붙여 한 바퀴(360°)를 잰다
 *   · path.json 해석     : 프레임별 방위 yaw · 초점거리(intrinsics) — 네이티브가 남긴 AR 자세
 *   · 이어 붙이기 계획   : 프레임 사이 빈 곳(간격) 검사 · 결과 파노라마 크기(360° 가로 · 세로는 카메라 화각) 계산
 *   · 파노라마 HTML 생성 : WebView 안 캔버스에서 프레임들을 원통 투영으로 이어 붙이는 스크립트(문자열)
 *
 *  기하 (프레임은 세로(portrait) JPEG · 초점거리 f px · 중심 cx, cy):
 *   · 결과 파노라마는 「각도선형(equirect 고도) 원통 띠」 — 가로 x = 방위 θ(0~360°, 0°=촬영 시작 때 보던 방향, + = 오른쪽),
 *     세로 y = 고도 φ(+위). 카메라 프레임에서 보는 방향(θ, φ)의 픽셀은
 *        u = cx + f·tan(θ − ψ)        (ψ = 그 프레임의 방위 — 가로만의 함수)
 *        v = cy − f·tanφ / cos(θ − ψ)
 *     라서 세로줄마다 가로 픽셀 u 는 고정이고 세로만 tanφ 에 비례한다 → 캔버스에서 아주 빠르게 표본할 수 있다.
 *   · 프레임 경계는 가까운 두 프레임을 ±blendDeg 폭으로 겹쳐 섞고, 프레임별 평균 밝기를 가운데 값에 맞춘다.
 */

import { normalizeYaw, yawDelta } from './tourStore.ts';

/* ───────────────────────── 상수 ───────────────────────── */

/** 한 바퀴 기준 각도(°) */
export const SWEEP_FULL_TURN_DEG = 360;
/** 이만큼 돌면(살짝 더 — 시작 방향을 지나는 마지막 프레임까지 담기게) 자동으로 촬영을 끝낸다 */
export const SWEEP_DONE_DEG = 370;
/** 네이티브 회전 캡처에 맡길 최대 프레임 수 (안전 상한 — 360°면 보통 24~26장) */
export const SWEEP_MAX_FRAMES = 40;
/** 이보다 적은 프레임으로는 360°로 잇지 않는다 */
export const SWEEP_MIN_FRAMES = 10;
/** 이웃 프레임 중심 사이 허용 최대 각 간격 = 프레임 가로 화각 × 이 비율 (넘으면 빈 곳이 보인다) */
export const SWEEP_MAX_GAP_RATIO = 0.62;
/** 프레임 사이가 이보다 가까우면(같은 방향 중복 캡처) 한 장만 쓴다 */
export const SWEEP_DEDUPE_DEG = 5;
/** 저장 프레임의 긴 변(px) — 네이티브 captureMaxEdge 로 넘긴다 (결과 파노라마 1°당 10px 보다 촘촘하면 충분) */
export const SWEEP_MAX_EDGE = 1024;
/** 저장 프레임 JPEG 품질 — 네이티브에 넘긴다 (24장을 HTML 로 옮기므로 작게) */
export const SWEEP_JPEG_QUALITY = 0.6;
/** 결과 파노라마 가로 해상도: 1° 당 픽셀 → 360° = 3600px */
export const SWEEP_PX_PER_DEG = 10;
/** 프레임 세로 화각에서 가장자리를 조금 잘라 쓴다 (왜곡·검은 모서리 방지) */
export const SWEEP_VFOV_TRIM = 0.86;
/** 프레임 경계에서 겹쳐 섞는 각도 폭(° — 경계 양쪽 합쳐 2×) */
export const SWEEP_BLEND_DEG = 2.5;
/** 결과 파노라마 JPEG 품질 */
export const SWEEP_JPEG_OUT_QUALITY = 0.8;
/** WebView 가 원본 프레임을 다시 그릴 때 1° 당 픽셀 = 결과 × 이 배율 */
export const SWEEP_SRC_PX_PER_DEG_RATIO = 1.05;
/** 네이티브 「머무름/이동」 캡처를 끄는 간격(ms) — 회전 캡처(15° 마다)만 남긴다 */
export const SWEEP_HOLD_INTERVAL_MS = 60000;
/** 네이티브 「이동」 캡처를 끄는 최소 이동(m) */
export const SWEEP_MIN_MOVE_METERS = 500;
/** 스티칭(WebView) 이 이 시간 안에 결과를 주지 않으면 실패로 본다 */
export const SWEEP_STITCH_TIMEOUT_MS = 45000;

/* ───────────────────────── 조준(회전) 누적 ───────────────────────── */

export type SweepTurnState = {
  /** 직전에 본 방위(0~360) — 아직 표본이 없으면 null */
  prevYaw: number | null;
  /** 시작 방향 기준 누적 회전각(° · 오른쪽이 +, 왼쪽이 −). 잠깐 뒤돌면 줄어든다 */
  total: number;
  /** 받은 표본 수 */
  samples: number;
};

export function emptySweepTurn(): SweepTurnState {
  return { prevYaw: null, total: 0, samples: 0 };
}

/**
 * onGuide.yaw 표본 하나(0~360 · 10Hz)를 받아 누적 회전각을 갱신한다.
 *  · 이웃 표본의 가장 짧은 각 차이(오른쪽 +)를 더한다 — 0°/360° 경계를 지나도 이어진다.
 *  · 10Hz 표본에서 한 번에 90° 넘게 튀는 값은 추적 오류로 보고 더하지 않는다.
 */
export function advanceSweepTurn(state: SweepTurnState, yawDeg: number): SweepTurnState {
  if (typeof yawDeg !== 'number' || !Number.isFinite(yawDeg)) return state;
  const yaw = normalizeYaw(yawDeg);
  if (state.prevYaw === null) return { prevYaw: yaw, total: 0, samples: state.samples + 1 };
  const d = yawDelta(state.prevYaw, yaw);
  if (Math.abs(d) > 90) return { prevYaw: yaw, total: state.total, samples: state.samples + 1 };
  const total = Math.round((state.total + d) * 100) / 100;
  return { prevYaw: yaw, total, samples: state.samples + 1 };
}

/** 지금까지 돌아간 각도(0~360) — 왼쪽으로 돌았어도 양수로 센다 */
export function sweepTurnDeg(state: SweepTurnState): number {
  const v = Math.abs(state.total);
  return v > SWEEP_FULL_TURN_DEG ? SWEEP_FULL_TURN_DEG : Math.round(v * 10) / 10;
}

/** 한 바퀴 진행률 0~1 */
export function sweepTurnProgress(state: SweepTurnState): number {
  return Math.min(1, Math.abs(state.total) / SWEEP_FULL_TURN_DEG);
}

/** 한 바퀴 다 돌았는지 (자동 종료) */
export function sweepTurnDone(state: SweepTurnState): boolean {
  return Math.abs(state.total) >= SWEEP_DONE_DEG;
}

/** 촬영 중 안내 한 줄 — 지금 방향·남은 각도에 맞춰 짧게 */
export function sweepTurnHint(state: SweepTurnState): string {
  if (state.prevYaw === null) return '휴대폰을 세운 채 「촬영 시작」을 누르고 천천히 한 바퀴 돌아 주세요';
  const p = Math.abs(state.total);
  if (p >= SWEEP_DONE_DEG) return '한 바퀴 다 돌았어요 — 이어 붙이는 중이에요';
  if (p < 8) return '이제 천천히 돌기 시작하세요';
  const dir = state.total >= 0 ? '오른쪽' : '왼쪽';
  if (p >= SWEEP_DONE_DEG - 45) return `거의 다 왔어요 — ${dir}으로 조금만 더!`;
  if (p >= 180) return `절반 넘었어요 — 그대로 ${dir}으로 계속 돌아 주세요`;
  return `천천히, ${dir}으로 계속 돌아 주세요`;
}

/* ───────────────────────── path.json (네이티브 AR 자세) 해석 ───────────────────────── */

/** path.json poses 중 AR 프레임 하나에서 뽑은 값 (카메라 단독 프레임 cameraOnly 는 제외) */
export type SweepRawPose = {
  /** 프레임 번호(1부터) — frames/frame_0001.jpg … 의 번호 */
  i: number;
  /** 시작 방향 기준 시계방향 방위(0~360°) */
  yawDeg: number;
  /** ARKit intrinsics — 원본(raw) 이미지 픽셀 기준 초점거리(px) */
  fx: number;
  fy: number;
  /** 원본 ARKit 이미지 크기 (가로 방향 · 보통 1920×1440) */
  rawW: number;
  rawH: number;
  /** 회전 캡처 종류: turn · hold · move … */
  capture: string;
};

/**
 * 네이티브가 남긴 path.json 문자열 → AR 프레임 자세 목록 (프레임 번호 순).
 *  · intrinsics 는 열 우선 9개 `[fx,0,0, 0,fy,0, cx,cy,1]`
 *  · cameraOnly 프레임(AR 추적이 아닌 카메라 단독)은 방위가 없으므로 뺀다
 *  · 형식이 깨졌거나 값이 이상하면 그 항목만 버린다 — 전부 없으면 []
 */
export function parseSweepPoses(pathJson: string | null | undefined): SweepRawPose[] {
  if (!pathJson || typeof pathJson !== 'string') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(pathJson);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object') return [];
  const poses = (parsed as { poses?: unknown }).poses;
  if (!Array.isArray(poses)) return [];
  const out: SweepRawPose[] = [];
  const seen = new Set<number>();
  for (const raw of poses) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    if (p.cameraOnly === true) continue;
    const i = Number(p.i);
    const yaw = Number(p.yaw);
    const intr = Array.isArray(p.intrinsics) ? (p.intrinsics as unknown[]).map((v) => Number(v)) : [];
    const fx = intr[0];
    const fy = intr[4];
    const rawW = Number(p.imageWidth);
    const rawH = Number(p.imageHeight);
    if (!Number.isFinite(i) || i < 1 || Math.round(i) !== i) continue;
    if (!Number.isFinite(yaw)) continue;
    if (!Number.isFinite(fx) || fx <= 0 || !Number.isFinite(fy) || fy <= 0) continue;
    if (!Number.isFinite(rawW) || rawW <= 0 || !Number.isFinite(rawH) || rawH <= 0) continue;
    if (seen.has(i)) continue;
    seen.add(i);
    out.push({
      i,
      yawDeg: normalizeYaw(yaw),
      fx,
      fy,
      rawW,
      rawH,
      capture: typeof p.capture === 'string' && p.capture ? p.capture : 'turn',
    });
  }
  out.sort((a, b) => a.i - b.i);
  return out;
}

/** 0~360 → (-180, 180] — 시작 방향 0° 를 가운데에 놓을 때 쓴다 */
function wrapHalfTurn(deg: number): number {
  const n = normalizeYaw(deg);
  return n > 180 ? n - 360 : n;
}

export type SweepFrame = {
  /** 프레임 번호(pose.i) */
  index: number;
  /** 끊기지 않게 펼친(unwrapped) 방위(°) — 0° = 촬영 시작 방향, + = 오른쪽. 360° 를 넘어 이어진다 */
  yawDeg: number;
};

/**
 * 프레임 방위(0~360, 15° 마다)를 끊기지 않는 연속 각도로 펼친다.
 *  · 첫 프레임은 (-180, 180] 로 시작 방향에 가깝게 놓는다 (예: 15° 는 15, 345° 는 −15)
 *  · 다음 프레임부터는 직전 방위와의 가장 짧은 차이를 더한다 — 0°/360° 경계를 지나도 이어지고,
 *    왼쪽으로 돌았으면 음수로 내려간다.
 */
export function unwrapSweepYaws(poses: SweepRawPose[]): SweepFrame[] {
  const out: SweepFrame[] = [];
  let prev: number | null = null;
  let cur = 0;
  for (const p of poses) {
    if (prev === null) cur = wrapHalfTurn(p.yawDeg);
    else cur += yawDelta(prev, p.yawDeg);
    out.push({ index: p.i, yawDeg: Math.round(cur * 100) / 100 });
    prev = p.yawDeg;
  }
  return out;
}

/** 같은 방향에 너무 가까운(중복) 프레임을 뺀다 — 앞의 것을 남긴다 */
export function dedupeSweepFrames(frames: SweepFrame[], minStepDeg: number = SWEEP_DEDUPE_DEG): SweepFrame[] {
  const out: SweepFrame[] = [];
  for (const f of frames) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(f.yawDeg - prev.yawDeg) < minStepDeg) continue;
    out.push(f);
  }
  return out;
}

/** 끊기지 않는 한 바퀴 위에서 이웃 프레임 사이의 각 간격들(° · 첫 프레임←마지막 프레임을 잇는 틈 포함) */
export function sweepCyclicGaps(yaws: number[]): number[] {
  if (!Array.isArray(yaws) || yaws.length === 0) return [360];
  if (yaws.length === 1) return [360];
  const sorted = [...yaws].sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let k = 1; k < sorted.length; k += 1) gaps.push(Math.round((sorted[k] - sorted[k - 1]) * 100) / 100);
  gaps.push(Math.round((sorted[0] + 360 - sorted[sorted.length - 1]) * 100) / 100);
  return gaps;
}

/** 프레임 하나의 저장 크기·화각 (세로 JPEG 로 저장된 뒤 기준) */
export type SweepFrameGeometry = {
  savedW: number;
  savedH: number;
  /** 저장된 세로 프레임 기준 초점거리(px) — 가로·세로 공통(정사각 픽셀) */
  fPx: number;
  hfovDeg: number;
  vfovDeg: number;
};

/**
 * 원본 ARKit 자세(가로 이미지 · 초점거리) → 세로로 세워 저장된 프레임의 크기·초점거리·화각.
 *  · 네이티브(LaimWalk)가 프레임을 세로로 세워(.right) 긴 변을 maxEdge 로 줄여 JPEG 저장한다
 *  · 세로 프레임의 가로(짧은 변) 방향 초점은 원본 짧은 변의 초점(fy — ARKit 은 가로 이미지 기준),
 *    세로(긴 변) 방향은 원본 긴 변의 초점(fx)이다. (보통 fx≈fy)
 */
export function sweepFrameGeometry(pose: Pick<SweepRawPose, 'fx' | 'fy' | 'rawW' | 'rawH'>, maxEdge: number = SWEEP_MAX_EDGE): SweepFrameGeometry {
  const rawLong = Math.max(pose.rawW, pose.rawH);
  const rawShort = Math.min(pose.rawW, pose.rawH);
  const scale = Math.min(1, maxEdge / rawLong);
  const savedW = Math.round(rawShort * scale);
  const savedH = Math.round(rawLong * scale);
  const longIsRawW = pose.rawW >= pose.rawH;
  // 원본 가로 축(rawW) 초점 = fx, 세로 축(rawH) 초점 = fy
  const focalPortraitV = (longIsRawW ? pose.fx : pose.fy) * scale; // 세로(긴 변 1920→savedH)
  const focalPortraitH = (longIsRawW ? pose.fy : pose.fx) * scale; // 가로(짧은 변 1440→savedW)
  const hfovDeg = (2 * Math.atan(savedW / 2 / focalPortraitH) * 180) / Math.PI;
  const vfovDeg = (2 * Math.atan(savedH / 2 / focalPortraitV) * 180) / Math.PI;
  return { savedW, savedH, fPx: Math.round(focalPortraitH * 100) / 100, hfovDeg: round1(hfovDeg), vfovDeg: round1(vfovDeg) };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/* ───────────────────────── 이어 붙이기 계획 ───────────────────────── */

export type SweepStitchFrame = {
  /** 프레임 번호 — frames/frame_000{i}.jpg */
  index: number;
  /** 펼친 방위(°) — 0° = 촬영 시작 방향, + = 오른쪽 */
  yawDeg: number;
  /** 저장된 세로 프레임 기준 초점거리(px) */
  fPx: number;
  savedW: number;
  savedH: number;
  hfovDeg: number;
};

export type SweepStitchPlanOk = {
  ok: true;
  /** 결과 파노라마 크기(px) — 가로 360° × 세로 카메라 세로 화각(가장자리 조금 잘라냄) */
  width: number;
  height: number;
  vfovDeg: number;
  hfovDeg: number;
  pxPerDeg: number;
  blendDeg: number;
  /** 프레임 번호 순 */
  frames: SweepStitchFrame[];
  /** 이웃 프레임 최대 각 간격(°) */
  maxGapDeg: number;
};

export type SweepStitchPlanFail = {
  ok: false;
  reason: 'no_pose' | 'too_few' | 'gap';
  frameCount: number;
  maxGapDeg?: number;
  allowedGapDeg?: number;
};

export type SweepStitchPlan = SweepStitchPlanOk | SweepStitchPlanFail;

/**
 * AR 프레임 자세 목록 → 360° 파노라마 이어 붙이기 계획.
 *  · 프레임이 너무 적거나(too_few) 이웃 프레임 사이가 벌어졌으면(gap) 잇지 않는다 — 부르는 쪽이 한 장 사진으로 되돌린다.
 *  · 결과 세로 화각 = 프레임 세로 화각 × SWEEP_VFOV_TRIM, 가로 = 360° × pxPerDeg.
 */
export function planSweepStitch(
  poses: SweepRawPose[],
  opts?: { maxEdge?: number; pxPerDeg?: number; blendDeg?: number },
): SweepStitchPlan {
  const maxEdge = opts?.maxEdge ?? SWEEP_MAX_EDGE;
  const pxPerDeg = opts?.pxPerDeg ?? SWEEP_PX_PER_DEG;
  const blendDeg = opts?.blendDeg ?? SWEEP_BLEND_DEG;
  const arPoses = (Array.isArray(poses) ? poses : []).filter((p) => p && p.capture !== 'cameraOnly');
  if (arPoses.length === 0) return { ok: false, reason: 'no_pose', frameCount: 0 };

  const poseByIndex = new Map<number, SweepRawPose>();
  for (const p of arPoses) poseByIndex.set(p.i, p);

  const unwrapped = unwrapSweepYaws(arPoses);
  const unique = dedupeSweepFrames(unwrapped);
  // 한 바퀴를 살짝 넘겨 찍힌 프레임(예: 370° 까지 돌아 0°·15° 가 다시 찍힘)은 뺀다 — 한 바퀴 창(|Δ| < 358°) 안만 쓴다
  const base = unique.length > 0 ? unique[0].yawDeg : 0;
  const frames0 = unique.filter((f) => Math.abs(f.yawDeg - base) < SWEEP_FULL_TURN_DEG - 2);
  if (frames0.length < SWEEP_MIN_FRAMES) {
    return { ok: false, reason: 'too_few', frameCount: frames0.length };
  }

  const geos = frames0.map((f) => sweepFrameGeometry(poseByIndex.get(f.index)!, maxEdge));
  const hfovList = [...geos.map((g) => g.hfovDeg)].sort((a, b) => a - b);
  const vfovList = [...geos.map((g) => g.vfovDeg)].sort((a, b) => a - b);
  const hfovDeg = hfovList[Math.floor(hfovList.length / 2)] ?? 0;
  const vfovDeg = vfovList[Math.floor(vfovList.length / 2)] ?? 0;
  if (!(hfovDeg > 5) || !(vfovDeg > 5)) return { ok: false, reason: 'no_pose', frameCount: frames0.length };

  const gaps = sweepCyclicGaps(frames0.map((f) => f.yawDeg));
  const maxGapDeg = gaps.reduce((m, g) => (g > m ? g : m), 0);
  const allowedGapDeg = round1(hfovDeg * SWEEP_MAX_GAP_RATIO);
  if (maxGapDeg > allowedGapDeg) {
    return { ok: false, reason: 'gap', frameCount: frames0.length, maxGapDeg: round1(maxGapDeg), allowedGapDeg };
  }

  const outVfov = round1(vfovDeg * SWEEP_VFOV_TRIM);
  const width = Math.round(SWEEP_FULL_TURN_DEG * pxPerDeg);
  let height = Math.round(outVfov * pxPerDeg);
  if (height % 2 === 1) height += 1;
  if (height < 32) return { ok: false, reason: 'no_pose', frameCount: frames0.length };

  const frames: SweepStitchFrame[] = frames0.map((f, k) => ({
    index: f.index,
    yawDeg: f.yawDeg,
    fPx: geos[k].fPx,
    savedW: geos[k].savedW,
    savedH: geos[k].savedH,
    hfovDeg: geos[k].hfovDeg,
  }));

  return {
    ok: true,
    width,
    height,
    vfovDeg: outVfov,
    hfovDeg,
    pxPerDeg,
    blendDeg,
    frames,
    maxGapDeg: round1(maxGapDeg),
  };
}

/** 이어 붙이지 못한 이유 → 화면에 보여 줄 짧은 안내 */
export function sweepPlanFailMessage(plan: SweepPlanLikeFail): string {
  if (plan.reason === 'too_few') {
    return `모은 프레임이 ${plan.frameCount}장뿐이에요. 조금 더 천천히 한 바퀴 돌아 주세요.`;
  }
  if (plan.reason === 'gap') {
    return `프레임 사이에 빈 곳(약 ${Math.round(plan.maxGapDeg ?? 0)}°)이 있어요. 조금 더 천천히 돌아 주세요.`;
  }
  return '프레임의 방향 정보를 읽지 못했어요. 다시 한 번 돌아 주세요.';
}

export type SweepPlanLikeFail = { reason: 'no_pose' | 'too_few' | 'gap'; frameCount: number; maxGapDeg?: number };

/* ───────────────────────── 실패 시 한 장 되돌림 ───────────────────────── */

/** 시작 방향(0°)에 가장 가까운 프레임 — 이어 붙이기 실패 시 이 한 장을 일반 사진으로 저장한다 */
export function pickFallbackPose(poses: SweepRawPose[]): SweepRawPose | null {
  if (!Array.isArray(poses) || poses.length === 0) return null;
  let best: SweepRawPose | null = null;
  let bestD = 181;
  for (const p of poses) {
    const d = Math.abs(wrapHalfTurn(p.yawDeg));
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** 네이티브 stop 결과의 frames(주소 목록)에서 프레임 번호 i 의 파일 주소 찾기 (frame_0001.jpg …) */
export function frameUriForPose(frames: string[], index: number): string | null {
  if (!Array.isArray(frames) || !(index >= 1)) return null;
  const name = `frame_${String(index).padStart(4, '0')}.jpg`;
  for (const uri of frames) {
    if (typeof uri === 'string' && (uri.endsWith(`/${name}`) || uri.endsWith(name))) return uri;
  }
  return null;
}

/* ───────────────────────── 이어 붙이기 HTML (WebView 캔버스) ───────────────────────── */

export type SweepStitchJobFrame = {
  /** data:image/jpeg;base64,… */
  src: string;
  yawDeg: number;
  fPx: number;
  savedW: number;
  savedH: number;
  hfovDeg: number;
};

export type SweepStitchJob = {
  width: number;
  height: number;
  vfovDeg: number;
  blendDeg: number;
  srcPxPerDeg: number;
  quality: number;
  frames: SweepStitchJobFrame[];
};

/**
 * WebView 안에서 도는 이어 붙이기 스크립트가 읽을 작업 JSON 을 만든다.
 *  · `<` 는 \u003c 로 바꿔 </script> 같은 문자열이 HTML 을 깨지 않게 한다
 */
export function sweepStitchJobJson(job: SweepStitchJob): string {
  return JSON.stringify(job).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/**
 * 이어 붙이기 HTML — WebView(react-native-webview)에 그대로 넘긴다.
 *  · 캔버스 2D 로 프레임을 원통 투영해 결과 JPEG(data URL)를 만들고
 *    window.ReactNativeWebView.postMessage 로 `{type:'done', dataUrl}` / `{type:'error', message}` 를 보낸다.
 *  · 진행 상황은 `{type:'progress', phase, done, total}`.
 */
export function buildSweepStitchHtml(job: SweepStitchJob): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8"/>' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"/>' +
    '<style>html,body{margin:0;background:#000;color:#fff;font:12px -apple-system,sans-serif}</style>' +
    '</head><body><div id="s">360° 파노라마로 이어 붙이는 중…</div>' +
    '<script>' +
    // 함수로 바꿔 끼운다 — JSON 안의 $ 패턴이 치환 문자로 해석되지 않게
    SWEEP_STITCH_SCRIPT.replace('__JOB__', () => sweepStitchJobJson(job)) +
    '</script></body></html>'
  );
}

/**
 * WebView 안에서 실행되는 이어 붙이기 스크립트 본문 (한 곳에서만 관리).
 *  · 프레임마다 원본을 1° 당 srcPxPerDeg 픽셀로 줄여 그린다 (메모리 절약)
 *  · 노출 맞춤: 프레임 가운데 띠의 평균 밝기를 전체 중앙값에 맞춘다 (0.82~1.22 배)
 *  · 결과 열 x → 방위 θ = (x+0.5)/W×360. 가장 가까운 두 프레임 중 가까운 쪽(경계 ±blendDeg 는 섞음)
 *    세로줄마다 u 고정 · v = cy − f·tanφ/cos(d) — 한 열씩 통째로 칠한다.
 */
export const SWEEP_STITCH_SCRIPT = `
var JOB = __JOB__;
function post(o){ try { window.ReactNativeWebView.postMessage(JSON.stringify(o)); } catch (e) {} }
function loadImage(src){
  return new Promise(function(resolve, reject){
    var img = new Image();
    img.onload = function(){ resolve(img); };
    img.onerror = function(){ reject(new Error('image_load_failed')); };
    img.src = src;
  });
}
function wrap180(v){ return v - Math.round(v / 360) * 360; }
function addSample(f, u, v, w, acc){
  var d = f.data, sw = f.sw, sh = f.sh;
  if (u < 0) u = 0; else if (u > sw - 1) u = sw - 1;
  if (v < 0) v = 0; else if (v > sh - 1) v = sh - 1;
  var x0 = u | 0, y0 = v | 0;
  var x1 = x0 + 1 < sw ? x0 + 1 : x0;
  var y1 = y0 + 1 < sh ? y0 + 1 : y0;
  var fx = u - x0, fy = v - y0;
  var a = (1 - fx) * (1 - fy) * w, b = fx * (1 - fy) * w, c = (1 - fx) * fy * w, e = fx * fy * w;
  var p00 = (y0 * sw + x0) * 4, p10 = (y0 * sw + x1) * 4, p01 = (y1 * sw + x0) * 4, p11 = (y1 * sw + x1) * 4;
  var g = f.gain;
  acc[0] += (d[p00] * a + d[p10] * b + d[p01] * c + d[p11] * e) * g;
  acc[1] += (d[p00 + 1] * a + d[p10 + 1] * b + d[p01 + 1] * c + d[p11 + 1] * e) * g;
  acc[2] += (d[p00 + 2] * a + d[p10 + 2] * b + d[p01 + 2] * c + d[p11 + 2] * e) * g;
}
async function run(){
  var W = JOB.width, H = JOB.height;
  var vfov = JOB.vfovDeg;
  var srcPpd = JOB.srcPxPerDeg || (W / 360);
  var frames = JOB.frames || [];
  if (!frames.length) throw new Error('no_frames');
  var src = [];
  var i, k, x, y;
  for (i = 0; i < frames.length; i++){
    var fd = frames[i];
    var img = await loadImage(fd.src);
    var nw = img.naturalWidth || fd.savedW, nh = img.naturalHeight || fd.savedH;
    var sw = Math.round(fd.hfovDeg * srcPpd);
    if (sw > nw) sw = nw;
    if (sw < 32) sw = 32;
    var sh = Math.max(32, Math.round(sw * nh / nw));
    var c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    var g2 = c.getContext('2d');
    g2.drawImage(img, 0, 0, sw, sh);
    var id = g2.getImageData(0, 0, sw, sh);
    var scale = sw / nw;
    src.push({ data: id.data, sw: sw, sh: sh, f: fd.fPx * scale, cx: sw / 2, cy: sh / 2, yaw: fd.yawDeg, hfov: fd.hfovDeg, gain: 1, lum: 1 });
    img = null;
    post({ type: 'progress', phase: 'decode', done: i + 1, total: frames.length });
  }
  for (i = 0; i < src.length; i++){
    var s = src[i], d = s.data;
    var band = Math.max(8, s.f * Math.tan(7 * Math.PI / 180));
    var x0 = Math.max(0, Math.round(s.cx - band));
    var x1 = Math.min(s.sw - 1, Math.round(s.cx + band));
    var y0 = Math.round(s.sh * 0.2), y1 = Math.round(s.sh * 0.8);
    var sum = 0, n = 0;
    for (y = y0; y < y1; y += 4){
      for (x = x0; x <= x1; x += 4){
        var p = (y * s.sw + x) * 4;
        sum += 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
        n++;
      }
    }
    s.lum = n > 0 ? sum / n : 1;
  }
  var lums = src.map(function(t){ return t.lum; }).sort(function(a, b){ return a - b; });
  var med = lums[Math.floor(lums.length / 2)] || 1;
  for (i = 0; i < src.length; i++){
    var gain = med / Math.max(1, src[i].lum);
    src[i].gain = Math.max(0.82, Math.min(1.22, gain));
  }
  var canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  var ctx = canvas.getContext('2d');
  var out = ctx.createImageData(W, H);
  var od = out.data;
  var RAD = Math.PI / 180;
  var halfV = (vfov / 2) * RAD;
  var tanPhi = new Float64Array(H);
  for (y = 0; y < H; y++){
    var phi = halfV - ((y + 0.5) / H) * (2 * halfV);
    tanPhi[y] = Math.tan(phi);
  }
  var blend = JOB.blendDeg || 3;
  var acc = [0, 0, 0];
  var filled = 0;
  for (x = 0; x < W; x++){
    var theta = ((x + 0.5) / W) * 360;
    var b0 = -1, b1 = -1, sd0 = 0, sd1 = 0, a0 = 1e9, a1 = 1e9;
    for (k = 0; k < src.length; k++){
      var dd = wrap180(theta - src[k].yaw);
      var ad = dd < 0 ? -dd : dd;
      if (ad < a0){ b1 = b0; sd1 = sd0; a1 = a0; b0 = k; sd0 = dd; a0 = ad; }
      else if (ad < a1){ b1 = k; sd1 = dd; a1 = ad; }
    }
    if (b0 < 0) continue;
    var f0 = src[b0];
    if (a0 > f0.hfov * 0.5 * 0.98) continue;
    var u0 = f0.cx + f0.f * Math.tan(sd0 * RAD);
    var inv0 = f0.f / Math.cos(sd0 * RAD);
    var f1 = null, u1 = 0, inv1 = 0, w1 = 0;
    if (b1 >= 0 && sd0 * sd1 < 0){
      var gap = a0 + a1;
      var tt = (a1 - a0) / Math.max(gap, 1e-6);
      var zone = (blend * 2) / Math.max(gap, 1e-6);
      var f1c = src[b1];
      if (zone > 0 && tt < zone && a1 <= f1c.hfov * 0.5 * 0.98){
        f1 = f1c;
        u1 = f1.cx + f1.f * Math.tan(sd1 * RAD);
        inv1 = f1.f / Math.cos(sd1 * RAD);
        w1 = 0.5 * (1 - tt / zone);
      }
    }
    for (y = 0; y < H; y++){
      var tp = tanPhi[y];
      var idx = (y * W + x) * 4;
      acc[0] = 0; acc[1] = 0; acc[2] = 0;
      addSample(f0, u0, f0.cy - inv0 * tp, 1 - w1, acc);
      if (f1) addSample(f1, u1, f1.cy - inv1 * tp, w1, acc);
      od[idx] = acc[0]; od[idx + 1] = acc[1]; od[idx + 2] = acc[2]; od[idx + 3] = 255;
    }
    filled++;
  }
  ctx.putImageData(out, 0, 0);
  post({ type: 'progress', phase: 'encode', done: W, total: W });
  var url = canvas.toDataURL('image/jpeg', JOB.quality || 0.8);
  post({ type: 'done', dataUrl: url, width: W, height: H, columns: filled });
}
run().catch(function(e){ post({ type: 'error', message: String(e && e.message ? e.message : e) }); });
`;
