/**
 * 자동 로드뷰 — 걷기 스캔 한 번을 그대로 써서 「지점·360° 파노라마·화살표」 투어를 자동으로 만든다.
 * (React Native 의존 없음 → node 테스트로 검증)
 *
 *  흐름: 걷기 스캔 저장물(frames/*.jpg + path.json: 프레임마다 px·py·pz·4×4 자세·intrinsics)
 *        → 2m 칸마다 프레임 자동 묶기(clusterWalkSpots)
 *        → 칸마다 「걸어간 방향」을 정면(0°)으로 삼은 360°×180° 위경도(equirect) 파노라마
 *           — 프레임의 4×4 자세 전체로 투영하므로 위로 든 프레임은 위쪽(천장)에 들어간다
 *        → 이웃 지점을 걸어간 방향대로 잇는 자동 화살표(planRoadview / planRoadviewLinks)
 *        → WebView 캔버스 스크립트(ROADVIEW_STITCH_SCRIPT)가 지점별로 파노라마 JPEG 생성
 *
 *  좌표 규약 (ARKit · 걷기 스캔 빌드 21+):
 *   · 월드: 오른손 · +Y 위 · 카메라 자세 m 은 열 우선 4×4 — 열0·1·2 가 카메라 X·Y·Z 축.
 *     카메라 축은 ARKit 센서(가로 버퍼) 기준이라 기기 방향과 무관하게 고정돼 있다:
 *     +X = 센서 오른쪽(세로로 든 화면에서는 아래쪽), +Y = 센서 위(세로 화면에서는 오른쪽), +Z = 뒤(사용자 쪽)·−Z 를 본다.
 *     저장 프레임은 capturedImage(가로 1920×1440 버퍼)를 .right(90° CW)로 세운 세로 사진이다
 *     (세로 사진의 위 = 센서 왼쪽, 오른쪽 = 센서 위 — WalkCaptureView.writeJPEG · WalkOnDevice3DCore 와 같은 규약).
 *     그래서 카메라 공간의 점 (Xc,Yc,Zc) · 깊이 d=−Zc 는 저장된 세로 프레임의 정규 좌표
 *        u = 0.5 + (fy/원본짧은변)·(Yc/d)      v = 0.5 + (fx/원본긴변)·(Xc/d)
 *     에 찍힌다 (fx≈fy, 원본은 가로 1920×1440 버퍼 — tourSweep 의 sweepFrameGeometry 와 같은 규약).
 *   · 파노라마(equirect): 가로 x = 방위 θ(왼쪽 끝 x=0 이 정면 h = 0°, + = 오른쪽 — tourSweep 스윕 파노라마와 같다),
 *     세로 y = 고도 φ(+위, −90~+90°). 뷰어(RoadviewTourViewer)와 tourStore.TourLink yaw 도 왼쪽 끝 = 0° 규약이다.
 *        dir(θ,φ) = cosφ·(cosθ·h + sinθ·r) + sinφ·(0,1,0),   r = (−h_z, 0, h_x)
 *   · 화살표 yawDeg: 파노라마 정면 h(0°) 기준 오른쪽 + 각도 — tourStore.TourLink 와 같은 규약.
 */

import { normalizeYaw, type TourFloor, type TourLinkKind } from './tourStore.ts';

/* ───────────────────────── 상수 ───────────────────────── */

/** 지점으로 묶는 칸 크기(m) — 걷기 스캔 360° 가이드의 2m 격자와 같다 */
export const ROADVIEW_CELL_M = 2;
/** 지점 하나가 되려면 필요한 AR 프레임 수 (지나가며 한 장 찍힌 칸은 지점이 아니다) */
export const ROADVIEW_MIN_SPOT_FRAMES = 6;
/** 투어 하나에 담는 지점 상한 */
export const ROADVIEW_MAX_SPOTS = 30;
/** 지점 하나에 쓰는 프레임 상한 (넘으면 고루 솎아 쓴다) */
export const ROADVIEW_MAX_FRAMES_PER_SPOT = 36;
/** 파노라마 해상도 — 1° 당 픽셀 (가로 360°=1800px · 세로 180°=900px) */
export const ROADVIEW_PX_PER_DEG = 5;
export const ROADVIEW_PANO_WIDTH = 360 * ROADVIEW_PX_PER_DEG;
export const ROADVIEW_PANO_HEIGHT = 180 * ROADVIEW_PX_PER_DEG;
/** WebView 에 넣기 전에 프레임을 줄이는 가로(px) — 1° 당 5px 결과에 충분 */
export const ROADVIEW_EMBED_WIDTH = 360;
export const ROADVIEW_EMBED_QUALITY = 0.7;
/** 파노라마 JPEG 품질 */
export const ROADVIEW_OUT_QUALITY = 0.78;
/** 스티칭(WebView) 이 이 시간 안에 결과를 주지 않으면 실패로 본다 */
export const ROADVIEW_STITCH_TIMEOUT_MS = 60000;

/* ───────────────────────── 층 · 계단 ───────────────────────── */

/** 지점을 높이 칸으로 나눌 때의 칸 높이(m) — 걷기 스캔 커버리지의 1.5m 층 칸과 같다 */
export const ROADVIEW_BAND_M = 1.5;
/** 같은 XZ 칸에서 옆 높이 칸의 평균 높이가 이보다 가까우면 한 지점으로 합친다 (칸 경계에서 갈렸을 때) */
export const ROADVIEW_BAND_MERGE_M = 0.9;
/** 층 높이 추정치(m) — 바닥에서 다음 바닥까지 (한국 주택·상가 2.7~3.1m) */
export const ROADVIEW_FLOOR_HEIGHT_M = 2.9;
/** 층 높이에서 이만큼 벗어난 높이면 계단 중간(계단실)로 본다 */
export const ROADVIEW_STAIR_TOLERANCE_M = 0.9;
/** 이웃 지점과 높이가 이만큼 다르면 계단으로 오르거나 내려간 것으로 본다 */
export const ROADVIEW_STAIR_STEP_M = 0.6;
/** 계단 높이로 보는 표시 층 */
export const ROADVIEW_STAIR_FLOOR: TourFloor = '계단실';

/** 안 찍힌 곳 — 프레임이 이만큼(이상) 모였는데 지점이 안 된 자리 */
export const ROADVIEW_GAP_SPOT_FRAMES = 3;
/** 안 찍힌 곳 — 이웃 지점의 수평 거리가 이보다 멀면 그 사이 구간이 안 찍힌 것으로 본다 */
export const ROADVIEW_GAP_MAX_DIST_M = 6;
/** 안 찍힌 곳 — 층 높이 부근에 이만큼 프레임이 있는데 그 층 지점이 없으면 안 찍힌 층으로 본다 */
export const ROADVIEW_GAP_FLOOR_FRAMES = 4;
/** 안내 문구 */
export const ROADVIEW_GAP_PATH_HINT = '이 구간은 아직 안 찍혔어요 — 여기를 한 번 더 찍어 주세요';

/* ───────────────────────── path.json 해석 ───────────────────────── */

export type WalkFramePose = {
  /** 프레임 번호(1부터) — frames/frame_0001.jpg */
  i: number;
  /** AR 월드 위치(m) */
  px: number;
  py: number;
  pz: number;
  /** 카메라 자세 — 카메라 X·Y·Z 축(월드) 9개 [c0x,c0y,c0z, c1x,c1y,c1z, c2x,c2y,c2z] */
  rot: number[];
  /** ARKit intrinsics (원본 가로 버퍼 픽셀 기준) */
  fx: number;
  fy: number;
  rawW: number;
  rawH: number;
  /** 걷기 시작 기준 방위(오른쪽 +, 0~360) — 없으면 null */
  yaw: number | null;
  capture: string;
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * 걷기 스캔 path.json 문자열 → AR 프레임 자세 목록 (프레임 번호 순).
 *  · cameraOnly(카메라 단독) 프레임은 자세가 없으므로 뺀다
 *  · 자세(m)·초점·위치가 빠졌거나 깨진 항목은 그 항목만 버린다 — 전부 없으면 []
 */
export function parseWalkPath(pathJson: string | null | undefined): WalkFramePose[] {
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
  const out: WalkFramePose[] = [];
  const seen = new Set<number>();
  for (const raw of poses) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    if (p.cameraOnly === true) continue;
    const i = Number(p.i);
    if (!Number.isInteger(i) || i < 1 || seen.has(i)) continue;
    const m = Array.isArray(p.m) ? (p.m as unknown[]) : null;
    const intr = Array.isArray(p.intrinsics) ? (p.intrinsics as unknown[]) : null;
    if (!m || m.length < 12 || !intr || intr.length < 8) continue;
    if (!isNum(p.px) || !isNum(p.py) || !isNum(p.pz)) continue;
    const fx = Number(intr[0]);
    const fy = Number(intr[4]);
    const rawW = Number(p.imageWidth);
    const rawH = Number(p.imageHeight);
    if (!Number.isFinite(fx) || fx <= 0 || !Number.isFinite(fy) || fy <= 0) continue;
    if (!Number.isFinite(rawW) || rawW <= 0 || !Number.isFinite(rawH) || rawH <= 0) continue;
    const rot = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]].map((v) => Number(v));
    if (rot.some((v) => !Number.isFinite(v))) continue;
    seen.add(i);
    out.push({
      i,
      px: p.px,
      py: p.py,
      pz: p.pz,
      rot,
      fx,
      fy,
      rawW,
      rawH,
      yaw: isNum(p.yaw) ? normalizeYaw(p.yaw) : null,
      capture: typeof p.capture === 'string' && p.capture ? p.capture : 'turn',
    });
  }
  out.sort((a, b) => a.i - b.i);
  return out;
}

/* ───────────────────────── 2m 칸 지점 묶기 ───────────────────────── */

export type WalkSpotCluster = {
  /** 1부터 — 걷기 순서 */
  seq: number;
  name: string;
  /** 중심(프레임 위치 평균, m) */
  cx: number;
  cz: number;
  /** 중심 높이(프레임 py 평균, m — AR 월드) */
  cy: number;
  /** 이 칸에서 처음 찍힌 프레임 번호 — 걷기 순서 정렬에 쓴다 */
  firstFrame: number;
  frames: WalkFramePose[];
};

export type ClusterOptions = {
  cellM?: number;
  minFrames?: number;
  maxSpots?: number;
  maxFramesPerSpot?: number;
  /** 걷기 시작 높이(m) — 없으면 첫 프레임의 py */
  startY?: number;
};

/** 균등 솎기 — 순서를 유지하며 n장만 고른다 */
function sampleEvenly<T>(list: T[], n: number): T[] {
  if (list.length <= n) return list;
  const out: T[] = [];
  for (let k = 0; k < n; k += 1) {
    const idx = Math.min(list.length - 1, Math.round(((k + 0.5) / n) * list.length - 0.5));
    out.push(list[idx]);
  }
  return out;
}

export type WalkCellBin = {
  /** 같은 자리 판별 키 — 2m XZ 칸 + 높이 칸 */
  key: string;
  cx: number;
  cz: number;
  cy: number;
  firstFrame: number;
  frames: WalkFramePose[];
};

function meanY(frames: WalkFramePose[]): number {
  if (!frames.length) return 0;
  let s = 0;
  for (const f of frames) s += Number.isFinite(f.py) ? f.py : 0;
  return s / frames.length;
}

/**
 * 프레임을 「2m XZ 칸 + 1.5m 높이 칸」으로 묶는다 (지점이 안 되는 빈 칸까지 전부 돌려준다).
 *  · 높이는 걷기 시작(첫 프레임) 높이 기준 반올림한 높이 칸 — 계단을 올라간 프레임은 다른 높이 칸이 된다
 *  · 같은 XZ 칸에서 옆 높이 칸의 평균 높이가 ROADVIEW_BAND_MERGE_M 안이면 한 칸으로 합친다
 *    (층 높이가 1.5m 경계에 딱 걸려 같은 자리가 두 칸으로 갈리는 것 방지)
 */
export function groupWalkCells(poses: WalkFramePose[], opts?: ClusterOptions): WalkCellBin[] {
  const cellM = opts?.cellM && opts.cellM > 0 ? opts.cellM : ROADVIEW_CELL_M;
  const bandM = ROADVIEW_BAND_M;
  const list = Array.isArray(poses) ? [...poses].sort((a, b) => a.i - b.i) : [];
  if (!list.length) return [];
  const startY = isNum(opts?.startY) ? opts.startY : list[0].py;
  const byXZ = new Map<string, Map<number, WalkFramePose[]>>();
  for (const p of list) {
    const xzKey = `${Math.floor(p.px / cellM)},${Math.floor(p.pz / cellM)}`;
    const band = Math.round((p.py - startY) / bandM);
    let bands = byXZ.get(xzKey);
    if (!bands) {
      bands = new Map<number, WalkFramePose[]>();
      byXZ.set(xzKey, bands);
    }
    const arr = bands.get(band);
    if (arr) arr.push(p);
    else bands.set(band, [p]);
  }
  const bins: WalkCellBin[] = [];
  for (const [xzKey, bands] of byXZ) {
    const keys = [...bands.keys()].sort((a, b) => a - b);
    let run: WalkFramePose[] = [];
    const flush = () => {
      if (!run.length) return;
      const ordered = [...run].sort((a, b) => a.i - b.i);
      const cx = ordered.reduce((s, f) => s + f.px, 0) / ordered.length;
      const cz = ordered.reduce((s, f) => s + f.pz, 0) / ordered.length;
      const cy = meanY(ordered);
      const band = Math.round((cy - startY) / bandM);
      bins.push({
        key: `${xzKey},${band}`,
        cx: Math.round(cx * 1000) / 1000,
        cz: Math.round(cz * 1000) / 1000,
        cy: Math.round(cy * 1000) / 1000,
        firstFrame: ordered[0].i,
        frames: ordered,
      });
      run = [];
    };
    for (const k of keys) {
      const fr = bands.get(k)!;
      if (!run.length) {
        run = [...fr];
        continue;
      }
      if (Math.abs(meanY(fr) - meanY(run)) < ROADVIEW_BAND_MERGE_M) run = run.concat(fr);
      else {
        flush();
        run = [...fr];
      }
    }
    flush();
  }
  bins.sort((a, b) => a.firstFrame - b.firstFrame);
  return bins;
}

/**
 * 프레임 위치(px,py,pz)를 2m XZ 칸 × 1.5m 높이 칸으로 묶어 지점 목록을 만든다.
 *  · 프레임이 ROADVIEW_MIN_SPOT_FRAMES 장 미만인 칸은 버린다 (걸어 지나가며 한두 장 찍힌 칸)
 *  · 같은 자리라도 높이가 다르면(계단·다른 층) 다른 지점이 된다
 *  · 지점 순서 = 그 칸에서 처음 프레임이 찍힌 순서(걷기 순서) · 이름 「지점 1」…
 *  · 지점당 프레임이 너무 많으면 고루 솎는다 (ROADVIEW_MAX_FRAMES_PER_SPOT)
 */
export function clusterWalkSpots(poses: WalkFramePose[], opts?: ClusterOptions): WalkSpotCluster[] {
  const minFrames = opts?.minFrames && opts.minFrames > 0 ? opts.minFrames : ROADVIEW_MIN_SPOT_FRAMES;
  const maxSpots = opts?.maxSpots && opts.maxSpots > 0 ? opts.maxSpots : ROADVIEW_MAX_SPOTS;
  const maxPerSpot = opts?.maxFramesPerSpot && opts.maxFramesPerSpot > 0 ? opts.maxFramesPerSpot : ROADVIEW_MAX_FRAMES_PER_SPOT;
  const bins = groupWalkCells(poses, opts);
  const clusters: WalkSpotCluster[] = [];
  for (const b of bins) {
    if (b.frames.length < minFrames) continue;
    clusters.push({
      seq: 0,
      name: '',
      cx: b.cx,
      cz: b.cz,
      cy: b.cy,
      firstFrame: b.firstFrame,
      frames: sampleEvenly(b.frames, maxPerSpot),
    });
  }
  clusters.sort((a, b) => a.firstFrame - b.firstFrame);
  const limited = clusters.slice(0, maxSpots);
  limited.forEach((c, k) => {
    c.seq = k + 1;
    c.name = `지점 ${k + 1}`;
  });
  return limited;
}

/* ───────────────────────── 파노라마 계획 · 자동 화살표 ───────────────────────── */

export type RoadviewFrame = {
  /** 프레임 번호 */
  index: number;
  rot: number[];
  /** 저장된 세로 프레임의 정규 좌표에 쓰는 탄젠트 값 (u = 0.5 + ax·Yc/d, v = 0.5 + ay·Xc/d) */
  ax: number;
  ay: number;
};

export type RoadviewSpotPlan = {
  seq: number;
  name: string;
  cx: number;
  cz: number;
  /** 중심 높이(m, AR 월드) */
  cy: number;
  /** 기준(걷기 시작) 높이에서의 높이 차이(m) */
  relY: number;
  /** 층 번호 — 0 = 1층, 1 = 2층, -1 = 지하 … (계단 지점은 가까운 층 번호) */
  level: number;
  /** 계단 중간(층 높이에서 ROADVIEW_STAIR_TOLERANCE_M 넘게 벗어남) 지점인지 */
  isStair: boolean;
  /** 표시 층 — 계단 지점은 '계단실' */
  floor: TourFloor;
  /** 파노라마 정면(0°)의 월드 XZ 방향 (단위벡터) */
  hx: number;
  hz: number;
  frames: RoadviewFrame[];
};

export type RoadviewLinkPlan = {
  /** 출발 지점 seq (1부터) */
  from: number;
  to: number;
  /** 파노라마 정면 기준 오른쪽 + 방향(0~360) */
  yawDeg: number;
  label: string;
  /** 평지 걷기 · 계단 올라가기 · 계단 내려가기 */
  kind: TourLinkKind;
};

export type RoadviewLevel = {
  /** 기준 높이에서의 높이 차이(m) */
  relY: number;
  /** 층 번호 (0 = 1층 …) */
  level: number;
  /** 계단 중간 높이인지 */
  isStair: boolean;
  /** 표시 층 — 계단 중간이면 '계단실' */
  floor: TourFloor;
};

/** 층 번호 → 층 표시 (0=1층 · 1=2층 · 2=3층 · 3 이상=옥상 · -1 이하=지하) */
export function roadviewFloorLabel(level: number): TourFloor {
  if (level <= -1) return '지하';
  if (level === 0) return '1층';
  if (level === 1) return '2층';
  if (level === 2) return '3층';
  return '옥상';
}

/** 걷기 시작 높이에서 이 지점까지의 높이 차이(m) → 층 번호·계단 여부·표시 층 */
export function classifyRoadviewLevel(relY: number, floorHeightM: number = ROADVIEW_FLOOR_HEIGHT_M): RoadviewLevel {
  const h = Number.isFinite(floorHeightM) && floorHeightM > 0.5 ? floorHeightM : ROADVIEW_FLOOR_HEIGHT_M;
  const y = Number.isFinite(relY) ? relY : 0;
  const level = Math.round(y / h);
  const off = Math.abs(y - level * h);
  const isStair = off > ROADVIEW_STAIR_TOLERANCE_M;
  return { relY: Math.round(y * 1000) / 1000, level, isStair, floor: isStair ? ROADVIEW_STAIR_FLOOR : roadviewFloorLabel(level) };
}

function len2(x: number, z: number): number {
  return Math.sqrt(x * x + z * z);
}

/** 카메라가 보는 수평 방향(월드 XZ) — 거의 위/아래를 보면 null */
function horizontalForward(rot: number[]): [number, number] | null {
  const fx = -rot[6];
  const fz = -rot[8];
  const l = len2(fx, fz);
  if (l < 0.2) return null;
  return [fx / l, fz / l];
}

/** 지점 k · k+1 사이 방향 → 정면(h) 기준 오른쪽 + 각도 (0~360) */
export function panYawFromHeading(hx: number, hz: number, dx: number, dz: number): number {
  const l = len2(dx, dz);
  if (l < 1e-6) return 0;
  const ux = dx / l;
  const uz = dz / l;
  // 오른쪽 벡터 r = (−hz, hx)
  const along = ux * hx + uz * hz;
  const right = ux * -hz + uz * hx;
  const deg = (Math.atan2(right, along) * 180) / Math.PI;
  return Math.round(normalizeYaw(deg));
}

/**
 * 지점 묶음 → 파노라마 계획(정면 방향·프레임·탄젠트·층) 과 이웃 지점 자동 화살표.
 *  · 정면(파노라마 x=0 의 0°) = 다음 지점 쪽 — 마지막 지점은 들어온 방향 그대로 (걸어가던 방향을 바라본 채 선다)
 *  · 화살표: 걷기 순서로 이웃한 (k → k+1) 양방향 — 각 지점의 정면 기준 yaw(걸어간 방향 ≈ 0°, 돌아가는 방향 ≈ 180°)
 *  · 층: 걷기 시작(첫 지점) 높이를 기준으로 층 높이 ROADVIEW_FLOOR_HEIGHT_M 마다 한 층 — 층 높이에서
 *    ROADVIEW_STAIR_TOLERANCE_M 넘게 벗어나면 계단 중간(계단실), 이웃 지점과 층·계단이 다르면 「계단으로
 *    올라가기/내려가기」 화살표(kind stairs_up/stairs_down)로 잇는다
 *  · 지점이 하나뿐이면 정면은 가운데 프레임이 보던 수평 방향, 화살표는 없다
 */
export function planRoadview(
  clusters: WalkSpotCluster[],
  opts?: { baseY?: number; floorHeightM?: number },
): { spots: RoadviewSpotPlan[]; links: RoadviewLinkPlan[] } {
  const list = Array.isArray(clusters) ? [...clusters].sort((a, b) => a.seq - b.seq) : [];
  const cyOf = (c: WalkSpotCluster) => (isNum(c.cy) ? c.cy : 0);
  const baseY = isNum(opts?.baseY) ? opts.baseY : list.length ? cyOf(list[0]) : 0;
  const floorH = opts?.floorHeightM && opts.floorHeightM > 0.5 ? opts.floorHeightM : ROADVIEW_FLOOR_HEIGHT_M;
  const spots: RoadviewSpotPlan[] = list.map((c, k) => {
    const prev = k > 0 ? list[k - 1] : null;
    const next = k < list.length - 1 ? list[k + 1] : null;
    let hx = 0;
    let hz = 0;
    if (next) {
      hx = next.cx - c.cx;
      hz = next.cz - c.cz;
    } else if (prev) {
      // 마지막 지점: 걸어 들어온 방향을 그대로 정면으로 (돌아가는 화살표는 뒤 180°)
      hx = c.cx - prev.cx;
      hz = c.cz - prev.cz;
    }
    let l = len2(hx, hz);
    if (l < 0.05) {
      // 아주 가까우면 가운데 프레임이 보던 방향을 쓴다
      const mid = c.frames[Math.floor(c.frames.length / 2)];
      const fwd = mid ? horizontalForward(mid.rot) : null;
      hx = fwd ? fwd[0] : 0;
      hz = fwd ? fwd[1] : -1;
      l = len2(hx, hz) || 1;
    }
    hx /= l;
    hz /= l;
    const frames: RoadviewFrame[] = c.frames.map((f) => {
      const rawLong = Math.max(f.rawW, f.rawH);
      const rawShort = Math.min(f.rawW, f.rawH);
      return {
        index: f.i,
        rot: f.rot,
        ax: Math.round((f.fy / rawShort) * 100000) / 100000,
        ay: Math.round((f.fx / rawLong) * 100000) / 100000,
      };
    });
    const cy = cyOf(c);
    const lv = classifyRoadviewLevel(cy - baseY, floorH);
    return {
      seq: c.seq,
      name: c.name,
      cx: c.cx,
      cz: c.cz,
      cy: Math.round(cy * 1000) / 1000,
      relY: lv.relY,
      level: lv.level,
      isStair: lv.isStair,
      floor: lv.floor,
      hx,
      hz,
      frames,
    };
  });

  const multiFloor = new Set(spots.map((s) => s.floor)).size > 1;

  const pairLink = (from: RoadviewSpotPlan, to: RoadviewSpotPlan) => {
    const dx = to.cx - from.cx;
    const dz = to.cz - from.cz;
    const dy = to.cy - from.cy;
    const stairMove =
      from.isStair || to.isStair || from.floor !== to.floor || from.level !== to.level || Math.abs(dy) >= ROADVIEW_STAIR_STEP_M;
    let kind: TourLinkKind = 'walk';
    let label: string;
    if (stairMove) {
      kind = dy >= 0 ? 'stairs_up' : 'stairs_down';
      const dirWord = kind === 'stairs_up' ? '올라가기' : '내려가기';
      label = to.isStair ? `계단으로 ${dirWord}` : `${to.floor}으로 ${dirWord}`;
    } else {
      label = multiFloor ? `${to.floor} ${to.name}` : to.name;
    }
    return { from: from.seq, to: to.seq, yawDeg: panYawFromHeading(from.hx, from.hz, dx, dz), label, kind };
  };

  const links: RoadviewLinkPlan[] = [];
  for (let k = 0; k + 1 < spots.length; k += 1) {
    links.push(pairLink(spots[k], spots[k + 1]));
    links.push(pairLink(spots[k + 1], spots[k]));
  }
  return { spots, links };
}

/* ───────────────────────── 안 찍힌 곳 (빈 구간) ───────────────────────── */

export type RoadviewGapKind = 'few_frames' | 'path_gap' | 'stairs_gap';

export type RoadviewGap = {
  /** 같은 스캔에서 다시 계산해도 같은 값 — 투어의 제외(ignoredGaps)에 쌓인다 */
  id: string;
  kind: RoadviewGapKind;
  /** 대략 위치(m, AR 월드) */
  cx: number;
  cz: number;
  cy: number;
  /** 표시 층 (계산되면) */
  floor?: TourFloor;
  /** 짧은 제목 */
  title: string;
  /** 무엇을 더 찍어야 하는지 한 줄 */
  hint: string;
  /** 가까운 지점 seq (없으면 null) */
  nearSeq: number | null;
  /** 그 지점에서 이 빈 곳을 보는 방향(정면 0°, 오른쪽 +) */
  yawDeg?: number;
};

export type RoadviewGapOptions = {
  cellM?: number;
  minFrames?: number;
  maxDistM?: number;
  floorHeightM?: number;
  baseY?: number;
  maxGaps?: number;
};

/** 한 칸의 프레임들이 바라본 45° 방향 칸 수 — 걸어 지나가며 한 방향만 찍은 칸(1~2)과 돌며 찍은 칸(3↑)을 가른다 */
function yawBinsCovered(frames: WalkFramePose[]): number {
  const seen = new Set<number>();
  for (const f of frames) {
    if (f.yaw === null || !Number.isFinite(f.yaw)) continue;
    seen.add(Math.floor(normalizeYaw(f.yaw) / 45) % 8);
  }
  return seen.size;
}

/**
 * 걷기 스캔 경로에서 「아직 안 찍힌 곳」을 찾는다 — 사용자가 닫을 수 있는 안내용(강제 아님).
 *  ① few_frames  — 프레임은 모였는데(>=3장, 3방향 이상) 지점이 될 만큼(6장) 안 돼 360°가 안 채워진 자리
 *  ② path_gap    — 이어지는 지점이 없거나(1곳) 이웃 지점이 ROADVIEW_GAP_MAX_DIST_M 보다 멀리 떠난 구간
 *                   (시작 쪽 · 마무리 쪽도 포함) — 자동 화살표가 이어지지 않는 구간
 *  ③ stairs_gap  — 계단·다른 층으로 이어지지 못한 곳 — 어느 층 높이에 프레임은 있는데 그 층 지점이 없거나,
 *                   계단 중간 프레임은 있는데 계단 지점이 없는 경우
 *  · 겹치는 자리는 하나만 남기고, 위치는 가까운 지점(nearSeq)과 그 방향(yawDeg)을 함께 돌려준다.
 */
export function findRoadviewGaps(
  poses: WalkFramePose[],
  clusters: WalkSpotCluster[],
  plan?: { spots: RoadviewSpotPlan[] } | null,
  opts?: RoadviewGapOptions,
): RoadviewGap[] {
  const list = Array.isArray(poses) ? [...poses].sort((a, b) => a.i - b.i) : [];
  if (!list.length) return [];
  const cellM = opts?.cellM && opts.cellM > 0 ? opts.cellM : ROADVIEW_CELL_M;
  const minFrames = opts?.minFrames && opts.minFrames > 0 ? opts.minFrames : ROADVIEW_MIN_SPOT_FRAMES;
  const maxDist = opts?.maxDistM && opts.maxDistM > 0 ? opts.maxDistM : ROADVIEW_GAP_MAX_DIST_M;
  const floorH = opts?.floorHeightM && opts.floorHeightM > 0.5 ? opts.floorHeightM : ROADVIEW_FLOOR_HEIGHT_M;
  const maxGaps = opts?.maxGaps && opts.maxGaps > 0 ? opts.maxGaps : 12;
  const startY = list[0].py;
  const ordered = [...(Array.isArray(clusters) ? clusters : [])].sort((a, b) => a.seq - b.seq);
  const baseY = isNum(opts?.baseY) ? opts.baseY : ordered.length && isNum(ordered[0].cy) ? ordered[0].cy : list[0].py;
  const planSpots = Array.isArray(plan?.spots) ? plan!.spots : [];

  type SpotInfo = { seq: number; cx: number; cz: number; cy: number; level: number; isStair: boolean; firstFrame: number };
  const spotInfo: SpotInfo[] = ordered.map((c) => {
    const cy = isNum(c.cy) ? c.cy : 0;
    const lv = classifyRoadviewLevel(cy - baseY, floorH);
    return { seq: c.seq, cx: c.cx, cz: c.cz, cy, level: lv.level, isStair: lv.isStair, firstFrame: c.firstFrame };
  });
  const headingOf = (seq: number): { hx: number; hz: number } | null => {
    const p = planSpots.find((s) => s.seq === seq);
    return p ? { hx: p.hx, hz: p.hz } : null;
  };
  const yawFrom = (seq: number, cx: number, cz: number): number | undefined => {
    const s = spotInfo.find((x) => x.seq === seq);
    const h = headingOf(seq);
    if (!s || !h) return undefined;
    if (len2(cx - s.cx, cz - s.cz) < 0.4) return 0;
    return panYawFromHeading(h.hx, h.hz, cx - s.cx, cz - s.cz);
  };
  const nearestSpot = (cx: number, cz: number, cy: number): SpotInfo | null => {
    let best: SpotInfo | null = null;
    let bd = Infinity;
    for (const s of spotInfo) {
      const d = Math.hypot(s.cx - cx, s.cz - cz) + Math.abs(s.cy - cy) * 0.5;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  };
  const r3 = (v: number) => Math.round(v * 1000) / 1000;

  const gaps: RoadviewGap[] = [];

  /* ① 프레임이 부족해 360°가 안 채워진 자리 */
  const bins = groupWalkCells(list, { cellM, startY });
  const binByFirstFrame = new Map<number, WalkCellBin>();
  for (const b of bins) binByFirstFrame.set(b.firstFrame, b);
  // 걷기 시작 방향(첫 프레임이 보던 월드 XZ) — 프레임의 yaw(걷기 시작 기준)를 월드 방향으로 바꿔
  // 「360°가 덜 찬 지점」의 빈 방향을 파노라마 정면 기준 yaw 로 돌려준다
  const startFwd = horizontalForward(list[0].rot) ?? [0, -1];
  const yawDir = (yawDeg: number): [number, number] => {
    const t = (normalizeYaw(yawDeg) * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    // 걷기 시작 방향 s, 오른쪽 r = (−s_z, s_x)
    return [c * startFwd[0] + s * -startFwd[1], c * startFwd[1] + s * startFwd[0]];
  };
  for (const b of bins) {
    if (b.frames.length >= minFrames) {
      // 지점이 된 자리 — 프레임이 바라본 45° 방향이 8칸 중 6칸 미만이면 360°가 덜 찬 것
      if (yawBinsCovered(b.frames) >= 6) continue;
      const spot = spotInfo.find((s) => s.firstFrame === b.firstFrame) ?? null;
      if (!spot) continue;
      const seen = new Set<number>();
      for (const f of b.frames) if (f.yaw !== null && Number.isFinite(f.yaw)) seen.add(Math.floor(normalizeYaw(f.yaw) / 45) % 8);
      // 빈 방향 중 가장 넓게 이어진 구간의 가운데 (−
      let bestStart = -1;
      let bestLen = 0;
      for (let k = 0; k < 8; k += 1) {
        if (seen.has(k)) continue;
        let len = 0;
        while (len < 8 && !seen.has((k + len) % 8)) len += 1;
        if (len > bestLen) {
          bestLen = len;
          bestStart = k;
        }
      }
      const gap: RoadviewGap = {
        id: `cover-${b.key}`,
        kind: 'few_frames',
        cx: b.cx,
        cz: b.cz,
        cy: b.cy,
        floor: classifyRoadviewLevel(b.cy - baseY, floorH).isStair
          ? ROADVIEW_STAIR_FLOOR
          : roadviewFloorLabel(classifyRoadviewLevel(b.cy - baseY, floorH).level),
        title: '360°가 덜 찬 지점',
        hint: '이 지점은 360°가 다 안 채워졌어요 — 여기서 한 바퀴 더 돌아 주세요',
        nearSeq: spot.seq,
      };
      const h = headingOf(spot.seq);
      if (h && bestStart >= 0) {
        const centerDeg = (bestStart + bestLen / 2) * 45;
        const [wx, wz] = yawDir(centerDeg);
        gap.yawDeg = panYawFromHeading(h.hx, h.hz, wx, wz);
      }
      gaps.push(gap);
      continue;
    }
    if (b.frames.length < ROADVIEW_GAP_SPOT_FRAMES) continue;
    if (yawBinsCovered(b.frames) < 3) continue;
    const near = nearestSpot(b.cx, b.cz, b.cy);
    if (near && Math.hypot(near.cx - b.cx, near.cz - b.cz) < 1.2 && Math.abs(near.cy - b.cy) < 1.2) continue;
    const lv = classifyRoadviewLevel(b.cy - baseY, floorH);
    const nearSeq = near?.seq ?? null;
    const gap: RoadviewGap = {
      id: `few-${b.key}`,
      kind: 'few_frames',
      cx: b.cx,
      cz: b.cz,
      cy: b.cy,
      floor: lv.floor,
      title: '프레임이 부족한 지점',
      hint: '이 지점은 아직 다 안 찍혔어요 — 여기서 한 바퀴 더 돌아 주세요',
      nearSeq,
    };
    if (nearSeq !== null) {
      const y = yawFrom(nearSeq, b.cx, b.cz);
      if (y !== undefined) gap.yawDeg = y;
    }
    gaps.push(gap);
  }

  /* ② 이어지는 지점이 없거나 너무 멀어 화살표가 이어지지 않는 구간 */
  const spotGap = (id: string, kind: RoadviewGapKind, title: string, hint: string, cx: number, cz: number, cy: number, nearSeq: number | null): RoadviewGap => {
    const lv = classifyRoadviewLevel(cy - baseY, floorH);
    const gap: RoadviewGap = { id, kind, cx: r3(cx), cz: r3(cz), cy: r3(cy), title, hint, nearSeq };
    if (lv.isStair) gap.floor = lv.floor;
    if (nearSeq !== null) {
      const y = yawFrom(nearSeq, cx, cz);
      if (y !== undefined) gap.yawDeg = y;
    }
    return gap;
  };

  if (spotInfo.length === 1) {
    const s = spotInfo[0];
    gaps.push(
      spotGap(`path-single-${s.seq}`, 'path_gap', '이어지는 지점 없음', '다른 자리도 한 번 더 찍어야 화살표로 이어져요', s.cx, s.cz, s.cy, s.seq),
    );
  } else if (spotInfo.length > 1) {
    const firstPose = list[0];
    const lastPose = list[list.length - 1];
    const firstSpotBin = binByFirstFrame.get(spotInfo[0].firstFrame);
    const lastSpotInfo = spotInfo[spotInfo.length - 1];
    const lastSpotBin = binByFirstFrame.get(lastSpotInfo.firstFrame);
    const lastSpotLastPose = lastSpotBin ? lastSpotBin.frames[lastSpotBin.frames.length - 1] : null;

    const dStart = len2(spotInfo[0].cx - firstPose.px, spotInfo[0].cz - firstPose.pz);
    if (dStart > maxDist) {
      const mx = (spotInfo[0].cx + firstPose.px) / 2;
      const mz = (spotInfo[0].cz + firstPose.pz) / 2;
      const my = (spotInfo[0].cy + firstPose.py) / 2;
      gaps.push(spotGap(`path-start-${spotInfo[0].seq}`, 'path_gap', '시작 쪽 안 찍힌 구간', ROADVIEW_GAP_PATH_HINT, mx, mz, my, spotInfo[0].seq));
    }
    if (lastSpotLastPose) {
      const dEnd = len2(lastPose.px - lastSpotInfo.cx, lastPose.pz - lastSpotInfo.cz);
      if (dEnd > maxDist) {
        const mx = (lastSpotInfo.cx + lastPose.px) / 2;
        const mz = (lastSpotInfo.cz + lastPose.pz) / 2;
        const my = (lastSpotInfo.cy + lastPose.py) / 2;
        gaps.push(spotGap(`path-end-${lastSpotInfo.seq}`, 'path_gap', '마무리 쪽 안 찍힌 구간', ROADVIEW_GAP_PATH_HINT, mx, mz, my, lastSpotInfo.seq));
      }
    }
    for (let k = 0; k + 1 < spotInfo.length; k += 1) {
      const a = spotInfo[k];
      const b = spotInfo[k + 1];
      const d = len2(b.cx - a.cx, b.cz - a.cz);
      if (d <= maxDist) continue;
      gaps.push(
        spotGap(
          `path-${a.seq}-${b.seq}`,
          'path_gap',
          `지점 ${a.seq} – 지점 ${b.seq} 사이`,
          ROADVIEW_GAP_PATH_HINT,
          (a.cx + b.cx) / 2,
          (a.cz + b.cz) / 2,
          (a.cy + b.cy) / 2,
          a.seq,
        ),
      );
    }
    void firstSpotBin;
  }

  /* ③ 계단·다른 층으로 이어지지 못한 곳 — 프레임은 있는데 그 층·계단 지점이 없다 */
  const floorFrames = new Map<number, { n: number; sx: number; sy: number; sz: number }>();
  const stairAcc = { n: 0, sx: 0, sy: 0, sz: 0 };
  for (const p of list) {
    const lv = classifyRoadviewLevel(p.py - baseY, floorH);
    if (lv.isStair) {
      stairAcc.n += 1;
      stairAcc.sx += p.px;
      stairAcc.sy += p.py;
      stairAcc.sz += p.pz;
    } else {
      const acc = floorFrames.get(lv.level) ?? { n: 0, sx: 0, sy: 0, sz: 0 };
      acc.n += 1;
      acc.sx += p.px;
      acc.sy += p.py;
      acc.sz += p.pz;
      floorFrames.set(lv.level, acc);
    }
  }
  const hasFloorSpot = (level: number) => spotInfo.some((s) => !s.isStair && s.level === level);
  const hasStairSpot = spotInfo.some((s) => s.isStair);
  const levels = [...floorFrames.keys()].sort((a, b) => a - b);
  for (const L of levels) {
    const acc = floorFrames.get(L)!;
    if (acc.n < ROADVIEW_GAP_FLOOR_FRAMES) continue;
    if (hasFloorSpot(L)) continue;
    const cx = acc.sx / acc.n;
    const cy = acc.sy / acc.n;
    const cz = acc.sz / acc.n;
    const floor = roadviewFloorLabel(L);
    const near = nearestSpot(cx, cz, cy);
    const fg = spotGap(
      `floor-${L}`,
      'stairs_gap',
      `${floor} 안 찍힌 곳`,
      `${floor} 쪽이 아직 안 찍혔어요 — ${floor}에서 한 번 더 돌아 주세요`,
      cx,
      cz,
      cy,
      near?.seq ?? null,
    );
    fg.floor = floor;
    gaps.push(fg);
  }
  if (stairAcc.n >= ROADVIEW_GAP_FLOOR_FRAMES && !hasStairSpot) {
    const cx = stairAcc.sx / stairAcc.n;
    const cy = stairAcc.sy / stairAcc.n;
    const cz = stairAcc.sz / stairAcc.n;
    const near = nearestSpot(cx, cz, cy);
    const g = spotGap(
      'stairs-mid',
      'stairs_gap',
      '계단 중간',
      '계단 구간은 아직 안 찍혔어요 — 계단 중간에서 한 번 멈춰 찍어 주세요',
      cx,
      cz,
      cy,
      near?.seq ?? null,
    );
    g.floor = ROADVIEW_STAIR_FLOOR;
    gaps.push(g);
  }

  return gaps.slice(0, maxGaps);
}

/** 지점 자세 → 한 지점 파노라마 크기 (고정 equirect 2:1) */
export function roadviewPanoSize(): { width: number; height: number } {
  return { width: ROADVIEW_PANO_WIDTH, height: ROADVIEW_PANO_HEIGHT };
}

/* ───────────────────────── 스티칭 HTML (WebView 캔버스) ───────────────────────── */

export type RoadviewStitchFrame = {
  /** data:image/jpeg;base64,… (앱이 ROADVIEW_EMBED_WIDTH 로 줄인 프레임) */
  src: string;
  rot: number[];
  ax: number;
  ay: number;
};

export type RoadviewStitchJob = {
  /** 지점 seq — 결과 메시지에 그대로 돌아온다 */
  index: number;
  width: number;
  height: number;
  quality: number;
  hx: number;
  hz: number;
  /** 노출 맞춤(프레임 밝기를 중앙값에 맞춤)을 끈다 — 테스트용 */
  noGain?: boolean;
  frames: RoadviewStitchFrame[];
};

export function roadviewStitchJobJson(job: RoadviewStitchJob): string {
  return JSON.stringify(job).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** 이어 붙이기 HTML — WebView(react-native-webview)에 그대로 넘긴다 */
export function buildRoadviewStitchHtml(job: RoadviewStitchJob): string {
  return (
    '<!doctype html><html><head><meta charset="utf-8"/>' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"/>' +
    '<style>html,body{margin:0;background:#000;color:#fff;font:12px -apple-system,sans-serif}</style>' +
    '</head><body><div id="s">자동 로드뷰 파노라마를 만드는 중…</div>' +
    '<script>' +
    ROADVIEW_STITCH_SCRIPT.replace('__JOB__', () => roadviewStitchJobJson(job)) +
    '</script></body></html>'
  );
}

/**
 * WebView 안에서 도는 자동 로드뷰 스티칭 스크립트.
 *  · 프레임마다 카메라 자세(rot)로 결과 equirect 픽셀을 정면 투영(forward splat)한다 —
 *    각 프레임이 덮는 각도 창만 훑고, 겹치는 픽셀은 「가중 평균」으로 부드럽게 섞는다(페더링):
 *      ① 가장자리 페더 — 프레임 테두리(u·v 가 0 또는 sw/sh 에 가까울수록)에서 가중치를 낮춘다
 *      ② 중심 가중 — 화각 가운데에서 먼(원근 왜곡이 큰) 픽셀일수록 낮춘다
 *      ③ 기울기 가중 — 롤(세로 사진의 오른쪽이 기울어진 정도)·위아래로 든 피치가 클수록 낮춘다
 *    → 프레임 경계에서 d 가 가장 큰 프레임 하나로 뚝 바뀌던 세로 이음새가 사라진다.
 *  · 프레임 밝기는 가운데 띠 평균을 중앙값에 맞춘다(0.85~1.2배) — 프레임 사이 노출 차이 완화
 *  · 프레임이 하나도 안 덮은 픽셀(천장·바닥 구멍 등)은 세로줄을 그대로 늘여 채우지 않고,
 *    경계 픽셀에서 시작해 가로로 부드럽게 번진 저주파 색(가까운 번짐 → 먼 번짐)으로 이어 준다 —
 *    날카로운 세로 줄무늬가 생기지 않는다.
 *  · 메모리: 누적 버퍼(sumR/G/B/W Float32Array 4개) + 덮음 표시(Uint8Array 1개) 만 쓴다.
 *  · 결과: window.ReactNativeWebView.postMessage({type:'spot', index, dataUrl, width, height})
 *           진행: {type:'progress', phase:'decode'|'render', done, total} · 실패: {type:'error', message}
 */
export const ROADVIEW_STITCH_SCRIPT = `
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
async function run(){
  var W = JOB.width, H = JOB.height;
  var hx = JOB.hx, hz = JOB.hz;
  var rx = -hz, rz = hx; // 오른쪽 벡터
  var frames = JOB.frames || [];
  if (!frames.length) throw new Error('no_frames');
  var RAD = Math.PI / 180;
  var i, k, x, y;
  var src = [];
  for (i = 0; i < frames.length; i++){
    var fd = frames[i];
    var img = await loadImage(fd.src);
    var nw = img.naturalWidth || 360, nh = img.naturalHeight || 480;
    var sw = nw > 480 ? 480 : nw;
    var sh = Math.round(sw * nh / nw);
    var c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    var g2 = c.getContext('2d');
    g2.drawImage(img, 0, 0, sw, sh);
    var id = g2.getImageData(0, 0, sw, sh);
    var r = fd.rot || [1,0,0, 0,1,0, 0,0,1];
    // 가운데 띠 밝기 (노출 맞춤용)
    var sum = 0, n = 0;
    var y0 = Math.floor(sh * 0.3), y1 = Math.floor(sh * 0.7);
    var x0 = Math.floor(sw * 0.3), x1 = Math.floor(sw * 0.7);
    for (y = y0; y < y1; y += 4){
      for (x = x0; x < x1; x += 4){
        var p = (y * sw + x) * 4;
        sum += 0.299 * id.data[p] + 0.587 * id.data[p + 1] + 0.114 * id.data[p + 2];
        n++;
      }
    }
    var fwd = [-r[6], -r[7], -r[8]];
    // 기울기 가중 — 세로 사진의 오른쪽(카메라 +Y)이 월드 위쪽에서 기울어진 롤 · 앞이 위·아래를 보는 피치
    var tilt = (1 - 0.65 * Math.abs(r[4])) * (1 - 0.2 * Math.abs(fwd[1]));
    if (tilt < 0.3) tilt = 0.3;
    src.push({ data: id.data, sw: sw, sh: sh, rot: r, ax: fd.ax, ay: fd.ay, gain: 1,
      lum: n > 0 ? sum / n : 1, fx: fwd[0], fy: fwd[1], fz: fwd[2], tilt: tilt,
      thetaF: Math.atan2(fwd[0] * rx + fwd[2] * rz, fwd[0] * hx + fwd[2] * hz),
      phiF: Math.asin(Math.max(-1, Math.min(1, fwd[1]))) });
    img = null;
    post({ type: 'progress', phase: 'decode', done: i + 1, total: frames.length });
  }
  // 노출 맞춤
  if (!JOB.noGain){
    var lums = src.map(function(t){ return t.lum; }).sort(function(a, b){ return a - b; });
    var med = lums[Math.floor(lums.length / 2)] || 1;
    for (i = 0; i < src.length; i++){
      var g = med / Math.max(1, src[i].lum);
      src[i].gain = Math.max(0.85, Math.min(1.2, g));
    }
  }
  var N = W * H;
  var cov = new Uint8Array(N); // 프레임이 덮은 픽셀 (1 = 관측됨)
  var sumR = new Float32Array(N), sumG = new Float32Array(N), sumB = new Float32Array(N), sumW = new Float32Array(N);
  var cosT = new Float32Array(W), sinT = new Float32Array(W);
  // 왼쪽 끝(x=0)이 정면(θ=0), 오른쪽으로 + — 스윕 파노라마(tourSweep)·RoadviewTourViewer·tourStore yaw 규약과 같다
  for (x = 0; x < W; x++){
    var th = ((x + 0.5) / W) * 2 * Math.PI;
    cosT[x] = Math.cos(th); sinT[x] = Math.sin(th);
  }
  var EDGE_U = 0.14, EDGE_V = 0.12; // 가장자리 페더 폭 (프레임 가로·세로 비율)
  for (k = 0; k < src.length; k++){
    var f = src[k];
    var data = f.data, sw = f.sw, sh = f.sh, rot = f.rot;
    // 프레임이 덮을 수 있는 최대 각(화각 네 귀퉁이까지) — 기울어(롤) 찍힌 프레임도 빠짐없이 훑도록
    var corner = Math.min(Math.PI * 0.5, Math.atan(Math.sqrt(0.25 / Math.max(0.0025, f.ax * f.ax) + 0.25 / Math.max(0.0025, f.ay * f.ay))) + 0.06);
    var halfT = corner, halfP = corner;
    var yLo = Math.floor(((0.5 - (f.phiF + halfP) / Math.PI)) * H);
    var yHi = Math.ceil(((0.5 - (f.phiF - halfP) / Math.PI)) * H);
    if (yLo < 0) yLo = 0;
    if (yHi > H) yHi = H;
    for (y = yLo; y < yHi; y++){
      var phi = (0.5 - (y + 0.5) / H) * Math.PI;
      var cph = Math.cos(phi), sph = Math.sin(phi);
      var dT = Math.min(Math.PI, halfT / Math.max(0.15, cph));
      var xLo = Math.floor(((f.thetaF - dT) / (2 * Math.PI)) * W);
      var xHi = Math.ceil(((f.thetaF + dT) / (2 * Math.PI)) * W);
      if (xHi - xLo >= W){ xLo = 0; xHi = W; }
      for (x = xLo; x < xHi; x++){
        var xi = x % W;
        if (xi < 0) xi += W;
        var ct = cosT[xi], st = sinT[xi];
        var dx = cph * (ct * hx + st * rx);
        var dy = sph;
        var dz = cph * (ct * hz + st * rz);
        // 카메라 좌표: vc = R^T · dir — ARKit 카메라 공간(가로 센서 기준): +X 센서 오른쪽(세로 화면 아래),
        // +Y 센서 위(세로 화면 오른쪽), −Z 앞
        var vx = rot[0] * dx + rot[1] * dy + rot[2] * dz;
        var vy = rot[3] * dx + rot[4] * dy + rot[5] * dz;
        var vz = rot[6] * dx + rot[7] * dy + rot[8] * dz;
        var d = -vz;
        if (d <= 0.02) continue;
        // 저장 프레임은 .right(90° CW)로 세운 세로 사진: 가로(오른쪽) = 카메라 +Y · 세로(아래) = 카메라 +X
        var u = (0.5 + f.ax * vy / d) * sw;
        var v = (0.5 + f.ay * vx / d) * sh;
        if (u < 0 || u > sw - 1 || v < 0 || v > sh - 1) continue;
        var idx = y * W + xi;
        cov[idx] = 1;
        // 가중치 = 가장자리 페더 × 중심 가중 × 기울기
        var eu = u < sw - 1 - u ? u : sw - 1 - u;
        var ev = v < sh - 1 - v ? v : sh - 1 - v;
        var tu = eu / (sw * EDGE_U); if (tu > 1) tu = 1;
        var tv = ev / (sh * EDGE_V); if (tv > 1) tv = 1;
        var we = (0.08 + 0.92 * tu * tu * (3 - 2 * tu)) * (0.08 + 0.92 * tv * tv * (3 - 2 * tv));
        var nu = (u / sw - 0.5) * 2, nv = (v / sh - 0.5) * 2;
        var wt = f.tilt * we / (1 + 1.3 * (nu * nu + nv * nv));
        var ux = u | 0, vx0 = v | 0;
        var ux1 = ux + 1 < sw ? ux + 1 : ux;
        var vy1 = vx0 + 1 < sh ? vx0 + 1 : vx0;
        var fu = u - ux, fv = v - vx0;
        var p00 = (vx0 * sw + ux) * 4, p10 = (vx0 * sw + ux1) * 4;
        var p01 = (vy1 * sw + ux) * 4, p11 = (vy1 * sw + ux1) * 4;
        var w00 = (1 - fu) * (1 - fv), w10 = fu * (1 - fv), w01 = (1 - fu) * fv, w11 = fu * fv;
        var gw = f.gain * wt;
        sumR[idx] += (data[p00] * w00 + data[p10] * w10 + data[p01] * w01 + data[p11] * w11) * gw;
        sumG[idx] += (data[p00 + 1] * w00 + data[p10 + 1] * w10 + data[p01 + 1] * w01 + data[p11 + 1] * w11) * gw;
        sumB[idx] += (data[p00 + 2] * w00 + data[p10 + 2] * w10 + data[p01 + 2] * w01 + data[p11 + 2] * w11) * gw;
        sumW[idx] += wt;
      }
    }
    post({ type: 'progress', phase: 'render', done: k + 1, total: src.length });
  }
  // 가중 평균으로 확정 (cov 밖의 빈 픽셀은 아래에서 채운다)
  var out = new Uint8ClampedArray(N * 4);
  var gR = 0, gG = 0, gB = 0, gN = 0;
  for (y = 0; y < H; y++){
    var rowBase = y * W;
    for (x = 0; x < W; x++){
      var ii = rowBase + x;
      if (!cov[ii]) continue;
      var ww = sumW[ii];
      var oo = ii * 4;
      if (ww > 0){
        var cr = sumR[ii] / ww, cg = sumG[ii] / ww, cb = sumB[ii] / ww;
        out[oo] = cr; out[oo + 1] = cg; out[oo + 2] = cb;
        gR += cr; gG += cg; gB += cb; gN++;
      }
      out[oo + 3] = 255;
    }
  }
  sumR = null; sumG = null; sumB = null; sumW = null;
  // ── 안 찍힌 천장·바닥 채우기 ──
  //  세로줄 색을 그대로 위·아래로 늘이던 방식은 줄무늬가 생긴다 → ① 먼저 세로 방향으로
  //  가장 가까운 관측 픽셀 색을 채우고(위·아래 둘 다 있으면 거리 비율로 선형 혼합)
  //  ② 관측에서 멀어진 거리에 따라 가로로 부드럽게 번진 색(가까운 번짐 R1 → 먼 번짐 R2)으로
  //  서서히 바꾼다 — 날카로운 세로 줄무늬 없이 저주파 색으로 이어진다.
  var meanR = gN > 0 ? gR / gN : 128, meanG = gN > 0 ? gG / gN : 128, meanB = gN > 0 ? gB / gN : 128;
  var R1 = Math.max(3, Math.round(W / 36));
  var R2 = Math.max(R1 * 2, Math.round(W / 9));
  function smooth(t){ return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); }
  var dCov = new Uint16Array(N); // 관측 안 된 픽셀 — 가장 가까운 관측까지 세로 거리(px)
  var upDist = new Uint16Array(N); // 관측 안 된 픽셀 — 위쪽 관측까지 거리(px)
  var noData = 30000;
  for (x = 0; x < W; x++){
    var yA = -1;
    for (y = 0; y < H; y++){
      var ia = y * W + x;
      if (cov[ia]){ yA = y; continue; }
      if (yA >= 0) upDist[ia] = y - yA;
    }
    var yB = -1; // 이 세로줄에서 아래쪽으로 가장 가까운 관측 행
    for (y = H - 1; y >= 0; y--){
      var ib = y * W + x;
      if (cov[ib]){ yB = y; continue; }
      var ob = ib * 4;
      var up = upDist[ib]; // 위쪽으로 가장 가까운 관측까지 거리 (0 = 위에 관측 없음)
      if (yB < 0){
        if (up > 0){
          var oa0 = ((y - up) * W + x) * 4;
          out[ob] = out[oa0]; out[ob + 1] = out[oa0 + 1]; out[ob + 2] = out[oa0 + 2]; out[ob + 3] = 255;
          dCov[ib] = up;
        } else {
          dCov[ib] = noData; // 이 세로줄은 관측이 하나도 없다 — 전체 평균색
          out[ob] = meanR; out[ob + 1] = meanG; out[ob + 2] = meanB; out[ob + 3] = 255;
        }
        continue;
      }
      var obb = (yB * W + x) * 4;
      if (up === 0){
        out[ob] = out[obb]; out[ob + 1] = out[obb + 1]; out[ob + 2] = out[obb + 2]; out[ob + 3] = 255;
        dCov[ib] = yB - y;
      } else {
        var dd = yB - y;
        var oaa = ((y - up) * W + x) * 4;
        var tt = up / (up + dd);
        out[ob] = out[oaa] * (1 - tt) + out[obb] * tt;
        out[ob + 1] = out[oaa + 1] * (1 - tt) + out[obb + 1] * tt;
        out[ob + 2] = out[oaa + 2] * (1 - tt) + out[obb + 2] * tt;
        out[ob + 3] = 255;
        dCov[ib] = up < dd ? up : dd;
      }
    }
  }
  // 가로 번짐 — 한 줄을 원형(좌우 끝이 이어짐)으로 상자 번짐 3번
  var rowBuf = new Float32Array(W), blurA = new Float32Array(W), blurB = new Float32Array(W);
  var preBuf = new Float64Array(W + 1);
  function boxRow(src, r, dst){
    var jj, sum = 0;
    preBuf[0] = 0;
    for (jj = 0; jj < W; jj++){ sum += src[jj]; preBuf[jj + 1] = sum; }
    var span = 2 * r + 1, total = sum;
    for (jj = 0; jj < W; jj++){
      var lo = jj - r, hi = jj + r, val;
      if (lo < 0) val = preBuf[hi + 1] + (total - preBuf[W + lo]);
      else if (hi >= W) val = (preBuf[W] - preBuf[lo]) + preBuf[hi - W + 1];
      else val = preBuf[hi + 1] - preBuf[lo];
      dst[jj] = val / span;
    }
  }
  for (y = 0; y < H; y++){
    var baseRow = y * W, hole = false;
    for (x = 0; x < W; x++){ if (!cov[baseRow + x]){ hole = true; break; } }
    if (!hole) continue;
    for (var ch = 0; ch < 3; ch++){
      for (x = 0; x < W; x++){ rowBuf[x] = out[(baseRow + x) * 4 + ch]; }
      boxRow(rowBuf, R1, blurA); boxRow(blurA, R1, blurB); boxRow(blurB, R1, blurA); // 가까운 번짐 R1
      var nearB = blurA;
      boxRow(rowBuf, R2, blurB); boxRow(blurB, R2, blurA); boxRow(blurA, R2, blurB); // 먼 번짐 R2
      var farB = blurB;
      for (x = 0; x < W; x++){
        var ip = baseRow + x;
        if (cov[ip]) continue;
        var dc = dCov[ip];
        var t1 = smooth(dc / R1), t2 = smooth(dc / R2);
        var v0 = out[ip * 4 + ch];
        var v1 = v0 * (1 - t1) + nearB[x] * t1;
        out[ip * 4 + ch] = v1 * (1 - t2) + farB[x] * t2;
      }
    }
  }
  var canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  var ctx = canvas.getContext('2d');
  var imageData = ctx.createImageData(W, H);
  imageData.data.set(out);
  ctx.putImageData(imageData, 0, 0);
  post({ type: 'progress', phase: 'encode', done: 1, total: 1 });
  var url = canvas.toDataURL('image/jpeg', JOB.quality || 0.78);
  post({ type: 'spot', index: JOB.index, dataUrl: url, width: W, height: H });
}
run().catch(function(e){ post({ type: 'error', message: String(e && e.message ? e.message : e) }); });
`;
