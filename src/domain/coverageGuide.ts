/**
 * coverageGuide — AR 커버리지 가이드 판정 규칙 (JS/OTA · 빌드 23 360° 가이드 이벤트 위에서 돈다)
 *
 * 대표님 지시(2026-12-30): 아직 덜 찍힌 곳을 앱이 짚어 → 그쪽으로 걸어가 비추면 "잠깐 멈추세요"
 * → 자동 촬영 → "또 이동하세요" → 다음 곳. 디테일이 필요한 곳(천장 단차·간접등·틈새·모서리)만
 * 위로 들고 가까이, 평평한 천장은 한 번 훑고 넘어간다. 계단은 층-층 연결 지점으로 따로 안내한다.
 *
 *  · 지금 바이너리(빌드 25)가 보내는 360° 가이드(위치 칸 2m × 12방향 섹터 × 2장)만으로 동작한다.
 *  · 빌드 26+ (LiDAR 표면 판정)이 onGuide 에 detailPending · detailYaw · detailPitch 를 함께 보내면
 *    그 값을 우선해 디테일 지점을 안내한다 (없으면 지금처럼 pose 커버리지로 폴백).
 *  · 빌드 27+ · 0.5× 초광각·줌(카메라 엔진)은 AR 위치 추적이 없어 onGuide 에 motion:true 를 달고 온다.
 *    이때는 위치·이동·계단 없이 12방향(30°×12) “한 바퀴” 방향 커버리지만 안내한다.
 *    (잠깐 멈추세요 → 찍었어요 → 오른쪽/왼쪽으로 N° → 한 바퀴 다 찍었어요)
 *  · 순수 함수만 둔다 (RN 의존 없음) — 테스트하기 쉽게.
 */

export type CoveragePromptKind = 'pause' | 'captured' | 'turn' | 'move' | 'detail' | 'stairs' | 'warning' | 'done';

export interface CoveragePrompt {
  kind: CoveragePromptKind;
  /** 큰 글씨 한 줄 — '잠깐 멈추세요' · '왼쪽으로 15°' · '찍었어요' */
  title: string;
  /** 작은 글씨 한 줄 — '지금 방향을 잠깐 비춰 주세요' */
  sub: string;
  arrow: 'left' | 'right' | 'up' | 'down' | null;
  /** 화살표 회전각 (오른쪽 +, 도) — turn/detail 이면 delta */
  arrowDeg: number;
  /** 이 구역(2m 칸) 남은 방향 수 = total − filled */
  remaining: number;
  total: number;
  /** 층 구역 이름 — '1층 구역' · '지하 1층 구역' */
  zoneLabel: string;
  /** 다 찍고 지나온 구역 수 */
  zonesDone: number;
  /** 같은 key 면 같은 안내 (햅틱·애니메이션 중복 방지) */
  key: string;
}

export interface CoverageGuideSample {
  ar: boolean;
  /** 빌드 27+ · 초광각·줌 카메라 모드의 자이로 방향 커버리지 (ar:false 와 함께 온다) */
  motion?: boolean;
  hint: string;
  yaw: number;
  delta: number;
  targetSector: number;
  targetYaw?: number;
  arrowDeg: number;
  hasArrow: boolean;
  sectors: number[];
  minFrames: number;
  filled: number;
  total: number;
  cellComplete: boolean;
  cellsVisited: number;
  cellsComplete: number;
  doors?: number;
  level: number;
  moveDeg?: number;
  /** 빌드 26+ · LiDAR 표면 판정 — 아직 못 찍은 디테일 지점 수 */
  detailPending?: number;
  /** 빌드 26+ · 가장 가까운 디테일 지점까지 회전각 (오른쪽 +, 도) */
  detailYaw?: number;
  /** 빌드 26+ · 그 지점을 보려면 들어야 하는 위아래 기울기 (도, + 위) */
  detailPitch?: number;
  /** 빌드 26+ · 지금 카메라 위아래 기울기 (도, + 위) */
  pitch?: number;
  /** 빌드 33 · 표면 기준 커버리지 — 벽·천장·바닥·계단 조각이 화각·입사각·거리 안에 들어왔을 때만 "찍힘" */
  surfaceMode?: boolean;
  /** 찍을 대상 표면 조각 수 (전체) */
  surfaceTotal?: number;
  /** 기준을 채운 조각 수 */
  surfaceCovered?: number;
  /** 아직 못 찍은 조각 수 */
  surfacePending?: number;
  /** 가장 가까운 '안 본 조각'까지 회전각 (오른쪽 +, 도) — 닿는 곳이 없으면 없음 */
  surfaceYaw?: number;
  /** 그 조각을 보려면 들어야 하는 위아래 기울기 (도, + 위) */
  surfacePitch?: number;
  /** 그 조각까지 거리 (m) */
  surfaceDist?: number;
}

export interface CoveragePromptState {
  prompt: CoveragePrompt | null;
  key: string;
  since: number;
  pendingKey: string;
  pendingSince: number;
  /** 자동 촬영 직후 '찍었어요' 를 보여 주는 마지막 시각(ms) */
  capturedUntil: number;
  lastCount: number;
  lastLevel: number;
  /** 계단(층 level 변화) 안내를 보여 주는 마지막 시각 */
  stairsUntil: number;
  /** 이 칸에서 '천장·틈새 한 번 더' 안내를 이미 보여 줬는지 */
  detailShownFor: string;
  detailUntil: number;
  /** 층 구역 완료 세기 */
  floor: number;
  floorBaseVisited: number;
  floorBaseComplete: number;
  lastVisited: number;
  lastComplete: number;
  zonesDone: number;
}

export function initialCoveragePromptState(): CoveragePromptState {
  return {
    prompt: null,
    key: '',
    since: 0,
    pendingKey: '',
    pendingSince: 0,
    capturedUntil: 0,
    lastCount: 0,
    lastLevel: 0,
    stairsUntil: 0,
    detailShownFor: '',
    detailUntil: 0,
    floor: 1,
    floorBaseVisited: 0,
    floorBaseComplete: 0,
    lastVisited: 0,
    lastComplete: 0,
    zonesDone: 0,
  };
}

/** 안내가 너무 잦지 않게 — 방향·이동 안내는 같은 문구가 이만큼 유지돼야 바꾼다 */
export const COVERAGE_DWELL_MS = 450;
/** '찍었어요 — 또 이동하세요' 를 보여 주는 시간 */
export const COVERAGE_CAPTURED_MS = 1600;
/** 계단(층 level 변화) 안내를 보여 주는 시간 */
export const COVERAGE_STAIRS_MS = 2600;
/** 다 찍은 칸에서 '천장·틈새는 한 번 더' 를 보여 주는 시간 */
export const COVERAGE_DETAIL_MS = 3200;
/** 디테일 지점 조준 완료로 보는 각도 (±도) — 이 안이면 '잠깐 멈추세요' */
export const COVERAGE_ALIGN_DEG = 15;
/** 위로 들이라는 기울기 기준 (도) */
export const COVERAGE_PITCH_UP_DEG = 15;

/** 각도(도)를 5° 단위로 반올림 (최소 5°) */
export function roundCoverageDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.max(5, Math.round(Math.abs(deg) / 5) * 5);
}

/**
 * level(1.5m 높이 띠) → 층 번호. 층고 3m = level 2칸으로 본다.
 * level 0·1 → 1층, 2·3 → 2층, -1·-2 → 지하 1층…
 */
export function floorFromLevel(level: number): number {
  const l = Number.isFinite(level) ? level : 0;
  return Math.round(l / 2) + 1;
}

/** 층 번호 → 구역 이름 ('1층 구역' · '지하 1층 구역') */
export function coverageZoneLabel(level: number): string {
  const floor = floorFromLevel(level);
  if (floor >= 1) return `${floor}층 구역`;
  if (floor === 0) return '지하 1층 구역';
  return `지하 ${1 - floor}층 구역`;
}

/* ───────────────────── 표면(LiDAR 메시) 판정 등급 — 빌드 26+ Swift 와 같은 규칙 ─────────────────────
 *  빌드 33 (대표님 2026-12-31 18:2x "천장이랑 바닥이랑 계단까지 다 해서 그렇게 짜자") 재설계:
 *   · 카메라 위치·방향(2m 칸 × 12방향)을 세지 않고 **표면 조각 하나하나**가 카메라 화각 안에
 *     · 충분히 곧은 입사각 · 가까운 거리 · 가림 없이 들어왔을 때만 "찍힘"으로 센다.
 *  · detail : 높이 단차 ≥ 6cm (간접등 단차·선반·계단 단) · 법선 꺽임 ≥ 30° (벽 모서리·벽-바닥 경계) · 경계·구멍
 *  · normal : 평평한 벽 · 바닥 · 천장 (빌드 33 부터 천장도 skip 없이 찍을 대상)
 *  등급별로 "찍었다" 고 인정하는 프레임 수·각도·거리 기준도 함께 둔다 (Swift WalkCoverageRules 와 같은 값).
 */
export type CoverageGrade = 'detail' | 'normal';

export interface SurfaceSample {
  heightStepM: number;
  normalBendDeg: number;
  edge: boolean;
  hole: boolean;
  /** 천장도 normal 등급으로 찍을 대상이 됐다 (빌드 33 — 예전엔 skip) */
  ceiling: boolean;
}

export function gradeSurface(s: SurfaceSample): CoverageGrade {
  if (s.heightStepM >= 0.06 || s.normalBendDeg >= 30 || s.edge || s.hole) return 'detail';
  return 'normal';
}

export const SURFACE_GRADE_RULES: Record<CoverageGrade, { frames: number; maxAngleDeg: number; maxDistM: number }> = {
  detail: { frames: 1, maxAngleDeg: 52, maxDistM: 2.4 },
  normal: { frames: 1, maxAngleDeg: 70, maxDistM: 4.5 },
};

/**
 * 빌드 31 · 계단 구역 완화 기준 — 계단 단·디딤판은 단차·꺾임 때문에 detail 등급이 되는데,
 * 계단을 오르며 위에서 내려다보면 입사각이 35°를 넘기 쉽고 거리가 멀어진다.
 * 계단 구역에 있는 동안(단차를 연달아 지나는 중 + 1.5초)은 detail 조각을 이 기준까지 인정한다.
 * (Swift `WalkCoverageRules.stairDetailMaxAngleDeg · stairDetailMaxDistM` 과 같은 값)
 */
export const STAIR_DETAIL_RELAX = { maxAngleDeg: 65, maxDistM: 3.2 } as const;

/**
 * 빌드 33 · 계단 단(디딤판)으로 보는 높이 차 — 이 조각은 계단 완화 기준(65° · 3.2m)을 쓴다
 * (Swift `WalkCoverageRules.stairTreadMinM · stairTreadMaxM` 과 같은 값)
 */
export const STAIR_TREAD_STEP = { minM: 0.08, maxM: 0.3 } as const;

/**
 * 빌드 33 · 갱신 속도 값 미러 — Swift `WalkCoverageRules` · `WalkCoverageOverlay` 와 같은 값.
 * (전: 보임 검사 0.12초마다 640개 라운드로빈 + 표시 재생성 0.3초 → 8,000조각이면 한 바퀴 1.5초 + 0.3초)
 */
export const COVERAGE_TIMING = {
  visibilityIntervalS: 0.06,
  ingestIntervalS: 0.1,
  ingestFaceBudget: 12000,
  featureIntervalS: 0.05,
  featureBudget: 3000,
  targetIntervalS: 0.2,
  overlayRebuildIntervalS: 0.12,
  maxFillQuads: 10000,
} as const;

/** 이 표면 조각을 등급 기준으로 "찍었다" 고 볼 수 있는지 (본 횟수 · 가장 잘 본 입사각 · 가장 가까운 거리)
 *  · opts.stair 가 true 면 detail 조각에만 계단 완화 기준(65° · 3.2m)을 쓴다 */
export function surfaceCovered(
  grade: CoverageGrade,
  obs: { frames: number; bestAngleDeg: number; minDistM: number },
  opts?: { stair?: boolean },
): boolean {
  const r = SURFACE_GRADE_RULES[grade];
  if (!r) return false;
  if (!obs || obs.frames < r.frames) return false;
  const stairRelax = !!opts?.stair && grade === 'detail';
  const maxAngle = stairRelax ? STAIR_DETAIL_RELAX.maxAngleDeg : r.maxAngleDeg;
  const maxDist = stairRelax ? STAIR_DETAIL_RELAX.maxDistM : r.maxDistM;
  if (obs.bestAngleDeg > maxAngle) return false;
  if (obs.minDistM > maxDist) return false;
  return true;
}

/** 표면 조각 목록 요약 → 아직 못 찍은 디테일·보통 개수 */
export function summarizeSurfaces(
  list: { grade: CoverageGrade; covered: boolean }[],
): { detailPending: number; normalPending: number; detailTotal: number; normalTotal: number } {
  let detailPending = 0;
  let normalPending = 0;
  let detailTotal = 0;
  let normalTotal = 0;
  for (const it of Array.isArray(list) ? list : []) {
    if (it.grade === 'detail') {
      detailTotal += 1;
      if (!it.covered) detailPending += 1;
    } else {
      normalTotal += 1;
      if (!it.covered) normalPending += 1;
    }
  }
  return { detailPending, normalPending, detailTotal, normalTotal };
}

/* ───────────────────── 안내 상태 판정 ───────────────────── */

interface Candidate {
  kind: CoveragePromptKind;
  title: string;
  sub: string;
  arrow: 'left' | 'right' | 'up' | 'down' | null;
  arrowDeg: number;
  urgent: boolean;
}

function isUrgentKind(kind: CoveragePromptKind | '' | null | undefined): boolean {
  return kind === 'pause' || kind === 'captured' || kind === 'warning' || kind === 'stairs';
}

/**
 * (가이드 이벤트 1개 + 지금까지 찍은 장수 + 시각) → 화면에 띄울 한 가지 안내.
 *  · 잠깐 멈추세요(pause) → 장수가 늘면 찍었어요(captured) → 또 이동하세요
 *  · 방향·이동 안내는 COVERAGE_DWELL_MS 동안 같은 문구여야 바꾼다 (깜빡임 방지)
 *  · 계단(level 변화) · 다 찍은 칸의 '천장·틈새 한 번 더' · (빌드 26+) 디테일 지점을 차례로 우선한다
 */
export function judgeCoveragePrompt(
  sample: CoverageGuideSample,
  count: number,
  now: number,
  prev: CoveragePromptState,
): { prompt: CoveragePrompt | null; state: CoveragePromptState } {
  // 빌드 27: 초광각·줌 카메라 모드 — AR 위치 추적 대신 자이로 방향만으로 360° 한 칸을 채운다
  const isMotion = !sample.ar && sample.motion === true;
  // 빌드 33 · 표면 기준 커버리지 (벽·천장·바닥·계단 조각) — 12방향/위치 칸 대신 아직 안 본 조각을 가리킨다
  const surfaceTotal = Math.max(0, Math.round(Number(sample.surfaceTotal) || 0));
  const surfacePending = Math.max(0, Math.round(Number(sample.surfacePending) || 0));
  const surfaceMode = !isMotion && sample.ar !== false && sample.surfaceMode === true && surfaceTotal > 0;
  const total = surfaceMode ? surfaceTotal : sample.total > 0 ? sample.total : 12;
  const remaining = surfaceMode ? surfacePending : Math.max(0, total - (Number(sample.filled) || 0));
  const zoneLabel = isMotion ? '360° 한 바퀴' : coverageZoneLabel(sample.level);
  const next: CoveragePromptState = { ...prev };

  // 층 구역 완료 세기 — 층이 바뀔 때 지난 층의 방문/완료 차이를 본다 (방향 모드는 층 정보가 없어 그대로 둔다)
  const floor = floorFromLevel(sample.level);
  const fv = Math.max(0, Number(sample.cellsVisited) || 0);
  const fc = Math.max(0, Number(sample.cellsComplete) || 0);
  if (!isMotion && floor !== next.floor) {
    // 지난 층에서의 방문/완료는 '이 층에 들어온 직전' 값까지 — 낸 값이거나 같으면 그 층은 다 찍은 구역
    const dv = Math.max(0, prev.lastVisited - next.floorBaseVisited);
    const dc = Math.max(0, prev.lastComplete - next.floorBaseComplete);
    if (dv > 0 && dc >= dv) next.zonesDone += 1;
    next.floor = floor;
    next.floorBaseVisited = prev.lastVisited;
    next.floorBaseComplete = prev.lastComplete;
  }
  if (!isMotion) {
    next.lastVisited = fv;
    next.lastComplete = fc;
  }

  // 자동 촬영 감지 — '잠깐 멈추세요' 상태에서 장수가 늘면 '찍었어요'
  const c = Math.max(0, Number(count) || 0);
  if (c > prev.lastCount && prev.prompt && prev.prompt.kind === 'pause') {
    next.capturedUntil = now + COVERAGE_CAPTURED_MS;
  }
  next.lastCount = c;

  // 계단 — 높이 level 이 바뀌면 계단참 안내를 잠깐 띄운다 (방향 모드는 level 이 항상 0이라 건너뛴다)
  if (!isMotion && sample.level !== prev.lastLevel && (prev.lastCount > 0 || prev.lastLevel !== 0 || sample.level !== 0)) {
    next.stairsUntil = now + COVERAGE_STAIRS_MS;
  }
  if (!isMotion) next.lastLevel = sample.level;

  const cellId = `${sample.level}#${sample.cellsVisited}`;
  let cand: Candidate | null = null;

  if (!sample.ar && !isMotion) {
    cand = null;
  } else if (now < next.capturedUntil) {
    cand = {
      kind: 'captured',
      title: '찍었어요',
      sub: isMotion ? '좋아요 — 이어서 돌아보세요' : '또 이동하세요',
      arrow: null,
      arrowDeg: 0,
      urgent: true,
    };
  } else if (sample.hint === 'limited' || sample.hint === 'ar_paused' || sample.hint === 'motion_limited') {
    cand = {
      kind: 'warning',
      title: '잠시만요',
      sub:
        sample.hint === 'motion_limited'
          ? '방향 센서가 잠시 흔들려요 — 폰을 세워 주세요'
          : sample.hint === 'limited'
            ? '추적이 약해요 — 벽·바닥을 비춰 주세요'
            : '1× 로 돌아오면 AR 추적을 다시 켜요',
      arrow: null,
      arrowDeg: 0,
      urgent: true,
    };
  } else if (sample.hint === 'slow_down') {
    cand = { kind: 'warning', title: '천천히 걸어가요', sub: '조금 빠르면 사진이 흐려져요', arrow: null, arrowDeg: 0, urgent: true };
  } else if (surfaceMode) {
    // 빌드 33 · 표면 기준 — 벽·천장·바닥·계단 조각 중 아직 화각·입사각 안에 안 들어온 곳을 가리킨다
    if (now < next.stairsUntil) {
      cand = {
        kind: 'stairs',
        title: '계단이에요',
        sub: '계단참에서 위·아래를 한 번씩 비춰 보세요',
        arrow: 'up',
        arrowDeg: 0,
        urgent: true,
      };
    } else {
      const sy = sample.surfaceYaw;
      const upHint = (sample.surfacePitch ?? 0) >= COVERAGE_PITCH_UP_DEG ? ' · 위로 들고' : '';
      if (surfacePending > 0 && typeof sy === 'number' && Number.isFinite(sy)) {
        if (Math.abs(sy) <= COVERAGE_ALIGN_DEG) {
          cand = {
            kind: 'pause',
            title: '잠깐 멈추세요',
            sub: `아직 안 본 곳 ${surfacePending}칸${upHint}`,
            arrow: upHint ? 'up' : null,
            arrowDeg: 0,
            urgent: true,
          };
        } else {
          const right = sy > 0;
          cand = {
            kind: 'detail',
            title: `${right ? '오른쪽' : '왼쪽'}으로 ${roundCoverageDeg(sy)}°`,
            sub: `아직 안 본 곳 ${surfacePending}칸${upHint}`,
            arrow: right ? 'right' : 'left',
            arrowDeg: sy,
            urgent: false,
          };
        }
      } else if (surfacePending > 0) {
        // 지금 닿는 곳엔 안 본 조각이 없다 — 걸어가서 이어 찍는다
        cand = {
          kind: 'move',
          title: '앞으로 걸어가세요',
          sub: '아직 안 본 곳이 남아 있어요',
          arrow: 'up',
          arrowDeg: 0,
          urgent: false,
        };
      } else {
        cand = {
          kind: 'done',
          title: '이 공간을 다 찍었어요',
          sub: '안 본 곳 없이 다 채웠어요 — 스캔 끝내기',
          arrow: null,
          arrowDeg: 0,
          urgent: false,
        };
      }
    }
  } else if (
    !isMotion &&
    typeof sample.detailPending === 'number' &&
    sample.detailPending > 0 &&
    typeof sample.detailYaw === 'number' &&
    Number.isFinite(sample.detailYaw)
  ) {
    // 빌드 26+ · LiDAR 표면 판정: 디테일 필요한 곳이 남아 있을 때 우선
    const dy = sample.detailYaw;
    const upHint = (sample.detailPitch ?? 0) >= COVERAGE_PITCH_UP_DEG ? ' · 위로 들고' : '';
    if (Math.abs(dy) <= COVERAGE_ALIGN_DEG) {
      cand = {
        kind: 'pause',
        title: '잠깐 멈추세요',
        sub: `디테일을 찍고 있어요${upHint}`,
        arrow: upHint ? 'up' : null,
        arrowDeg: 0,
        urgent: true,
      };
    } else {
      const right = dy > 0;
      cand = {
        kind: 'detail',
        title: `${right ? '오른쪽' : '왼쪽'}으로 ${roundCoverageDeg(dy)}°`,
        sub: `디테일 필요한 곳 ${sample.detailPending}곳${upHint}`,
        arrow: right ? 'right' : 'left',
        arrowDeg: dy,
        urgent: false,
      };
    }
  } else if (sample.hint === 'hold_still' && sample.targetSector >= 0 && !sample.cellComplete) {
    cand = {
      kind: 'pause',
      title: '잠깐 멈추세요',
      sub: '지금 방향을 잠깐 비춰 주세요',
      arrow: null,
      arrowDeg: 0,
      urgent: true,
    };
  } else if (!isMotion && now < next.stairsUntil) {
    cand = {
      kind: 'stairs',
      title: '계단이에요',
      sub: '계단참에서 위·아래를 한 번씩 비춰 보세요',
      arrow: 'up',
      arrowDeg: 0,
      urgent: true,
    };
  } else if (sample.cellComplete) {
    if (isMotion) {
      // 초광각·줌 방향 모드 — 위치가 없으니 “한 바퀴 다 찍었다”로 방향 가이드를 마친다
      cand = {
        kind: 'done',
        title: '한 바퀴 다 찍었어요',
        sub: '초광각 방향 가이드 완료 — 이어서 찍어도 돼요',
        arrow: null,
        arrowDeg: 0,
        urgent: false,
      };
    } else {
      const canDetailPrompt = typeof sample.detailPending !== 'number';
      if (canDetailPrompt && next.detailShownFor !== cellId) {
        next.detailShownFor = cellId;
        next.detailUntil = now + COVERAGE_DETAIL_MS;
      }
      if (canDetailPrompt && now < next.detailUntil) {
        cand = {
          kind: 'detail',
          title: '천장·틈새는 한 번 더',
          sub: '간접등·단차가 있는 곳만 위로 들고 가까이 (평평하면 넘어가요)',
          arrow: 'up',
          arrowDeg: 0,
          urgent: false,
        };
      } else if (typeof sample.moveDeg === 'number' && Number.isFinite(sample.moveDeg) && Math.abs(sample.moveDeg) > 12) {
        const right = sample.moveDeg > 0;
        cand = {
          kind: 'move',
          title: `${right ? '오른쪽' : '왼쪽'}으로 ${roundCoverageDeg(sample.moveDeg)}° 틀어`,
          sub: '1~2m 이동해 이어서 찍어요',
          arrow: right ? 'right' : 'left',
          arrowDeg: sample.moveDeg,
          urgent: false,
        };
      } else {
        cand = {
          kind: 'move',
          title: '앞으로 걸어가세요',
          sub: (sample.doors ?? 0) > 0 ? '문 밖이나 다음 자리로 이동' : '다음 자리로 이동',
          arrow: 'up',
          arrowDeg: 0,
          urgent: false,
        };
      }
    }
  } else if (sample.hint === 'turn_left' || sample.hint === 'turn_right') {
    const right = sample.hint === 'turn_right';
    const d = Number.isFinite(sample.delta) && Math.abs(sample.delta) > 1 ? sample.delta : sample.arrowDeg;
    cand = {
      kind: 'turn',
      title: `${right ? '오른쪽' : '왼쪽'}으로 ${roundCoverageDeg(Math.abs(d))}°`,
      sub: '천천히 돌아 주세요',
      arrow: right ? 'right' : 'left',
      arrowDeg: d,
      urgent: false,
    };
  } else if (sample.hint === 'move_next' || sample.hint === 'move_door' || sample.hint === 'move_stairs') {
    cand = {
      kind: 'move',
      title: '다음 자리로 이동',
      sub: sample.hint === 'move_stairs' ? '계단 쪽으로 이어서' : '문 밖이나 다음 자리로',
      arrow: 'up',
      arrowDeg: 0,
      urgent: false,
    };
  }

  const finish = (base: Omit<CoveragePrompt, 'remaining' | 'total' | 'zoneLabel' | 'zonesDone' | 'key'>): CoveragePrompt => ({
    ...base,
    remaining,
    total,
    zoneLabel,
    zonesDone: next.zonesDone,
    key: `${base.kind}|${base.title}|${base.sub}|${base.arrow ?? '-'}`,
  });

  let accepted: CoveragePrompt | null;
  if (!cand) {
    next.prompt = null;
    next.key = '';
    next.pendingKey = '';
    next.since = now;
    return { prompt: null, state: next };
  }

  const key = `${cand.kind}|${cand.title}|${cand.sub}|${cand.arrow ?? '-'}`;
  if (cand.urgent || isUrgentKind(prev.prompt?.kind) || !prev.prompt) {
    accepted = finish(cand);
    next.prompt = accepted;
    next.key = key;
    next.pendingKey = '';
    next.since = now;
  } else if (key === prev.key) {
    accepted = finish(cand);
    next.prompt = accepted;
  } else {
    // 같은 문구가 COVERAGE_DWELL_MS 동안 유지돼야 바꾼다
    if (prev.pendingKey !== key) {
      next.pendingKey = key;
      next.pendingSince = now;
      accepted = prev.prompt ? finish({ ...prev.prompt }) : null;
    } else if (now - prev.pendingSince >= COVERAGE_DWELL_MS) {
      accepted = finish(cand);
      next.prompt = accepted;
      next.key = key;
      next.pendingKey = '';
      next.since = now;
    } else {
      accepted = prev.prompt ? finish({ ...prev.prompt }) : null;
    }
  }
  return { prompt: accepted, state: next };
}
