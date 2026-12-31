/**
 * 지점 360° 로드뷰 — 폰 단독 「제자리 3링 촬영 → 온디바이스 equirect 스티칭 → 위치·높이 자동 화살표」
 * (React Native 의존 없음 → node 테스트 tests/roadviewPoint.test.mjs)
 *
 *  흐름:
 *   ① 촬영(네이티브 WalkPointCaptureView) — 한 지점에서 제자리 3바퀴(가운데 0° · 위 +47° · 아래 −50°),
 *      바퀴마다 36° 마다 1장(10장 = 3링 30장). 프레임마다 ARKit 4×4 pose·intrinsics·위치·높이·링을 저장.
 *   ② 묶기(clusterPointNodes) — 「이 자리 찍기」 한 번(세 바퀴 30장)이 한 지점이다. 같은 자리(1m 안)를
 *      다시 찍으면 기존 지점에 이어 붙인다. 옆 지점(1.5~2m 간격)과는 합쳐지지 않는다.
 *   ③ 스티칭(네이티브 WalkPanoStitchCore) — 프레임 pose 로 위경도 4096×2048 equirect 정지 이미지.
 *   ④ 자동 화살표(autoPointLinks) — 위치·높이만으로 잇는다(손으로 그리지 않는다):
 *        같은 높이(±0.6m) & 수평 ≤ 2.4m → 걷기 화살표
 *        높이 차 ≥ 0.6m & 수평 ≤ 2.4m → 계단 ↑/↓
 *   ⑤ 층 — 걷기 시작(1층) 높이에서 층 높이 2.9m 마다 한 층(classifyRoadviewLevel 재사용), 계단은 「계단실」.
 *
 *  좌표 규약 (기존 roadview.ts · tourStore · RoadviewTourViewer · laim-web Pannellum 과 같다):
 *   · 월드: ARKit 오른손 좌표(+Y 위). 카메라 자세 4×4 열 우선 — rot = 카메라 X·Y·Z 축 9개.
 *   · **모든 지점 파노라마의 0°(가로 왼쪽 끝 x=0) = 같은 월드 방위** `POINT_WORLD_FRONT`(월드 −Z —
 *     ARKit 세션이 시작될 때 폰이 보던 방향). 그래서 지점이 바뀌어도 같은 월드 방향은 같은 yaw 다.
 *   · equirect: dir(θ,φ) = cosφ·(cosθ·h + sinθ·r) + sinφ·(0,1,0), h=(hx,hz), r=(−hz,hx)  (− = 오른쪽)
 *   · 화살표 yawDeg = `worldYawDeg(dx,dz)` = atan2(dx, −dz) 를 0~360 으로 (월드 정면 기준 오른쪽 +)
 *     → 도착한 지점에서도 같은 월드 방향이 같은 yaw 라서 「걸어가던 방향을 그대로 본 채」 도착한다.
 */

import { classifyRoadviewLevel, panYawFromHeading, type WalkFramePose, type WalkSpotCluster } from './roadview.ts';
import { TOUR_FLOORS, TOUR_MAX_SPOTS, normalizeYaw, type TourFloor, type TourLinkKind } from './tourStore.ts';

/* ───────────────────────── 촬영 프로토콜 (문서 §2) ───────────────────────── */

export type PointRingId = 'mid' | 'up' | 'down';

export type PointRingSpec = {
  id: PointRingId;
  /** 안내에 쓰는 짧은 이름 */
  label: string;
  /** 이 링에서 폰을 기울여야 하는 각도(도, + 위 · − 아래) */
  pitchDeg: number;
};

/** 한 지점 = 세 바퀴 — 가운데 → 위 47° → 아래 50° */
export const POINT_RINGS: readonly PointRingSpec[] = [
  { id: 'mid', label: '가운데', pitchDeg: 0 },
  { id: 'up', label: '위', pitchDeg: 47 },
  { id: 'down', label: '아래', pitchDeg: -50 },
];
export const POINT_RING_COUNT = POINT_RINGS.length;
/** 바퀴당 프레임 수 — 1× 세로(가로 화각 ≈53°)에서 36°마다 1장 = 32% 겹침 */
export const POINT_FRAMES_PER_RING = 10;
/** 프레임 사이 회전 각도(도) */
export const POINT_FRAME_STEP_DEG = 360 / POINT_FRAMES_PER_RING;
/** 한 바퀴 15~20초 = 초당 18~24° — 안내 문구용 */
export const POINT_TURN_SEC_MIN = 15;
export const POINT_TURN_SEC_MAX = 20;
export const POINT_TURN_DEG_PER_SEC_MIN = 18;
export const POINT_TURN_DEG_PER_SEC_MAX = 24;
/** 자동 셔터: 목표 방향에서 이 안에 들어오면(±) */
export const POINT_YAW_TOLERANCE_DEG = 7;
/** 자동 셔터: 목표 기울기에서 이 안에 들어오면(±) */
export const POINT_PITCH_TOLERANCE_DEG = 11;
/** 자동 셔터: 이보다 빠르게 돌면 잠깐 멈춰 세우게 안내한다(도/초) */
export const POINT_MAX_SPEED_DEG_PER_SEC = 45;
/** 다음 지점까지 권장 이동 거리(m) — 1.5~2m */
export const POINT_NEXT_SPOT_MIN_M = 1.5;
export const POINT_NEXT_SPOT_MAX_M = 2.0;
/** 계단은 걷지 말고 3~4개마다 서서 찍기 */
export const POINT_STAIR_STEP_RULE = '계단은 걷지 말고 3~4개마다 서서 찍어 주세요';

/* ───────────────────────── 파노라마 해상도 · 세계 방위 ───────────────────────── */

/** 지점 파노라마 equirect 2:1 — 권장 4096×2048 (최소 3840×1920) */
export const POINT_PANO_WIDTH = 4096;
export const POINT_PANO_HEIGHT = 2048;
/** 공유 링크(/s/<token>)에 올리는 축소본 2:1 */
export const POINT_SHARE_WIDTH = 2048;
export const POINT_SHARE_HEIGHT = 1024;
/** 파노라마 JPEG 품질 */
export const POINT_PANO_QUALITY = 0.82;
/** 촬영 프레임 저장 긴 변(px) — 4096 파노라마(1°≈11.4px)에 2배 이상 촘촘(1°≈25px) */
export const POINT_FRAME_MAX_EDGE = 1920;
/** 촬영 프레임 JPEG 품질 */
export const POINT_FRAME_QUALITY = 0.86;

/**
 * 모든 지점 파노라마의 0°(왼쪽 끝 x=0)가 가리키는 월드 방향 — ARKit 월드 −Z
 * (ARWorldTracking 세션이 시작될 때 카메라가 보던 방향).
 * 지점마다 파노라마 정면이 달라지면 화살표 yaw 가 지점마다 어긋나므로 세션 내내 같은 값을 쓴다.
 */
export const POINT_WORLD_FRONT = { hx: 0, hz: -1 } as const;

/* ───────────────────────── 자동 화살표 규칙 ───────────────────────── */

/** 이웃으로 자동 연결하는 최대 수평 거리(m) */
export const POINT_LINK_MAX_M = 2.4;
/** 이보다 가까우면 같은 자리(중복)로 보고 잇지 않는다(m) */
export const POINT_LINK_MIN_M = 0.25;
/** 높이 차가 이보다 크거나 같으면 계단으로 본다(m) */
export const POINT_STEP_MIN_M = 0.6;
/** 지점 하나에 자동으로 다는 화살표 상한 (가까운 순) */
export const POINT_MAX_LINKS_PER_SPOT = 8;
/** 지점 하나의 프레임 수 (3링 × 10장 = 30장, 여유 있게 48장까지) */
export const POINT_MAX_FRAMES_PER_SPOT = 48;
/**
 * 같은 자리로 보고 한 지점에 합치는 반경(m).
 *  · 촬영 규칙상 이웃 지점 간격(1.5~2m)보다 작게 잡아 옆 지점이 합쳐지지 않게 한다 —
 *    내려오는 길에 같은 자리를 다시 찍은 경우(재방문)만 한 지점으로 합쳐진다
 */
export const POINT_SPOT_MERGE_M = 1.0;
/** 합칠 때 허용하는 높이 차(m) — 계단·다른 층은 합치지 않는다 */
export const POINT_SPOT_MERGE_DY_M = 0.6;

/** 월드 방향(dx,dz) 의 파노라마 yaw(0~360, 오른쪽 +, 0° = POINT_WORLD_FRONT = 월드 −Z) */
export function worldYawDeg(dx: number, dz: number): number {
  return panYawFromHeading(POINT_WORLD_FRONT.hx, POINT_WORLD_FRONT.hz, dx, dz);
}

/* ───────────────────────── path.json 해석 ───────────────────────── */

export type PointFramePose = WalkFramePose & {
  /** 찍은 지점 번호 (1부터 — beginPoint 때 네이티브가 붙인다) */
  node: number;
  /** 링 번호 0=가운데 · 1=위 · 2=아래 */
  ring: number;
  /** 촬영 시각(세션 시작 기준 초) */
  t: number;
  /** 촬영 때 폰 기울기(도, + 위) */
  pitch: number;
};

export type PointNodeRecord = {
  seq: number;
  cx: number;
  cy: number;
  cz: number;
  frames: number[];
};

export type PointPath = {
  poses: PointFramePose[];
  /** 네이티브가 남긴 지점 기록 (없으면 빈 배열) */
  nodes: PointNodeRecord[];
  /** 촬영 세계 방위 — 우리가 읽는 값 */
  world: { hx: number; hz: number };
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * 지점 촬영 path.json 문자열 → 프레임 자세(프레임 번호 순) + 지점 기록.
 *  · 기존 걷기 path.json(WalkFramePose)과 같은 필드에 node·ring·t·pitch 가 더 붙은 형식
 *  · 자세·초점·위치가 빠졌거나 깨진 항목은 그 항목만 버린다 — 전부 없으면 poses []
 */
export function parsePointPath(pathJson: string | null | undefined): PointPath {
  const empty: PointPath = { poses: [], nodes: [], world: { ...POINT_WORLD_FRONT } };
  if (!pathJson || typeof pathJson !== 'string') return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(pathJson);
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== 'object') return empty;
  const obj = parsed as Record<string, unknown>;
  const rawPoses = Array.isArray(obj.poses) ? (obj.poses as unknown[]) : [];
  const poses: PointFramePose[] = [];
  const seen = new Set<number>();
  for (const raw of rawPoses) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    if (p.cameraOnly === true) continue;
    const i = Number(p.i);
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
    if (!Number.isInteger(i) || i < 1 || seen.has(i)) continue;
    seen.add(i);
    poses.push({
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
      capture: typeof p.capture === 'string' && p.capture ? p.capture : 'point',
      node: isNum(p.node) ? Math.max(1, Math.round(p.node)) : 1,
      ring: isNum(p.ring) ? Math.max(0, Math.round(p.ring)) : 0,
      t: isNum(p.t) ? p.t : 0,
      pitch: isNum(p.pitch) ? p.pitch : 0,
    });
  }
  poses.sort((a, b) => a.i - b.i);

  const nodes: PointNodeRecord[] = [];
  if (Array.isArray(obj.nodes)) {
    for (const raw of obj.nodes as unknown[]) {
      if (!raw || typeof raw !== 'object') continue;
      const n = raw as Record<string, unknown>;
      const seq = Number(n.seq);
      if (!Number.isInteger(seq) || seq < 1 || !isNum(n.cx) || !isNum(n.cy) || !isNum(n.cz)) continue;
      const frames = Array.isArray(n.frames) ? (n.frames as unknown[]).map(Number).filter((v) => Number.isInteger(v) && v >= 1) : [];
      nodes.push({ seq, cx: n.cx, cy: n.cy, cz: n.cz, frames });
    }
    nodes.sort((a, b) => a.seq - b.seq);
  }
  const worldRaw = obj.world && typeof obj.world === 'object' ? (obj.world as Record<string, unknown>) : null;
  const world =
    worldRaw && isNum(worldRaw.hx) && isNum(worldRaw.hz) && Math.hypot(worldRaw.hx, worldRaw.hz) > 0.9
      ? { hx: worldRaw.hx, hz: worldRaw.hz }
      : { ...POINT_WORLD_FRONT };
  return { poses, nodes, world };
}

/* ───────────────────────── 지점 계획 · 자동 화살표 ───────────────────────── */

export type PointStitchFrame = {
  /** 프레임 번호 frames/frame_0001.jpg */
  index: number;
  rot: number[];
  /** 저장된 세로 프레임 정규 좌표의 탄젠트 값 (roadview.ts 와 같은 규약) */
  ax: number;
  ay: number;
};

export type PointSpotPlan = {
  seq: number;
  name: string;
  floor: TourFloor;
  /** 층 번호 (0 = 1층 …) */
  level: number;
  /** 계단 중간(층 높이에서 벗어남) 지점인지 */
  isStair: boolean;
  cx: number;
  cy: number;
  cz: number;
  /** 걷기 시작(1층) 높이에서의 높이 차이(m) */
  relY: number;
  /** 파노라마 정면(0°)의 월드 방향 — 모든 지점이 같은 값(POINT_WORLD_FRONT) */
  hx: number;
  hz: number;
  frames: PointStitchFrame[];
  frameIndices: number[];
  /** 이 지점을 찍은 링 수(0~3) — 3이면 세 바퀴 다 찍은 것 */
  rings: number;
};

export type PointLinkPlan = {
  from: number;
  to: number;
  yawDeg: number;
  label: string;
  kind: TourLinkKind;
  /** 수평 거리(m) · 높이 차(m) — 지도 시트 표시용 */
  dist: number;
  dy: number;
};

export type PointPlanOptions = {
  baseY?: number;
  floorHeightM?: number;
  minFrames?: number;
  maxSpots?: number;
  maxFramesPerSpot?: number;
  /** 재방문 합치기 반경(m) */
  mergeM?: number;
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

/**
 * 지점 촬영 프레임을 촬영 단위(node — 「이 자리 찍기」 한 번 = 세 바퀴)로 묶는다.
 *  · 한 번 찍은 지점의 30장은 위치가 조금 흔들려도 절대 갈라지지 않는다 (2m 격자 경계에서 갈리는 문제 없음)
 *  · 같은 자리(반경 mergeM·높이 차 0.6m 안)를 다시 찍으면 기존 지점에 프레임을 이어 붙인다(재방문)
 *  · 프레임이 minFrames 장 미만인 지점은 버린다 · 지점 순서 = 처음 찍은 순서
 */
export function clusterPointNodes(poses: PointFramePose[], opts?: PointPlanOptions): WalkSpotCluster[] {
  const list = (Array.isArray(poses) ? [...poses] : []).sort((a, b) => a.i - b.i);
  if (!list.length) return [];
  const minFrames = opts?.minFrames && opts.minFrames > 0 ? opts.minFrames : 6;
  const maxSpots = opts?.maxSpots && opts.maxSpots > 0 ? opts.maxSpots : TOUR_MAX_SPOTS;
  const maxPerSpot = opts?.maxFramesPerSpot && opts.maxFramesPerSpot > 0 ? opts.maxFramesPerSpot : POINT_MAX_FRAMES_PER_SPOT;
  const mergeM = isNum(opts?.mergeM) && opts!.mergeM! > 0 ? opts!.mergeM! : POINT_SPOT_MERGE_M;
  const byNode = new Map<number, PointFramePose[]>();
  for (const p of list) {
    const key = Number.isFinite(p.node) ? Math.max(1, Math.round(p.node)) : 1;
    const arr = byNode.get(key);
    if (arr) arr.push(p);
    else byNode.set(key, [p]);
  }
  const groups = [...byNode.values()].filter((fr) => fr.length >= minFrames).sort((a, b) => a[0].i - b[0].i);
  type Bin = { cx: number; cz: number; cy: number; firstFrame: number; frames: PointFramePose[] };
  const bins: Bin[] = [];
  for (const fr of groups) {
    const mean = (xs: PointFramePose[], f: (p: PointFramePose) => number) => xs.reduce((s, p) => s + f(p), 0) / xs.length;
    const cx = mean(fr, (p) => p.px);
    const cy = mean(fr, (p) => p.py);
    const cz = mean(fr, (p) => p.pz);
    const target = bins.find((b) => Math.hypot(b.cx - cx, b.cz - cz) <= mergeM && Math.abs(b.cy - cy) <= POINT_SPOT_MERGE_DY_M);
    if (target) {
      target.frames = target.frames.concat(fr).sort((a, b) => a.i - b.i);
      target.cx = mean(target.frames, (p) => p.px);
      target.cy = mean(target.frames, (p) => p.py);
      target.cz = mean(target.frames, (p) => p.pz);
      target.firstFrame = Math.min(target.firstFrame, fr[0].i);
    } else {
      bins.push({ cx, cy, cz, firstFrame: fr[0].i, frames: fr });
    }
  }
  bins.sort((a, b) => a.firstFrame - b.firstFrame);
  return bins.slice(0, maxSpots).map((b, k) => ({
    seq: k + 1,
    name: `지점 ${k + 1}`,
    cx: Math.round(b.cx * 1000) / 1000,
    cz: Math.round(b.cz * 1000) / 1000,
    cy: Math.round(b.cy * 1000) / 1000,
    firstFrame: b.firstFrame,
    frames: sampleEvenly(b.frames, maxPerSpot),
  }));
}

/** 같은 층 이름이 계속 이어지도록 층마다 번호를 매긴다 — 예: 「1층 1」「1층 2」「계단실 1」「2층 1」 */
export function nameSpotsByFloor(floors: TourFloor[]): string[] {
  const counter = new Map<string, number>();
  return floors.map((f) => {
    const key = f || '지점';
    const n = (counter.get(key) ?? 0) + 1;
    counter.set(key, n);
    return `${key} ${n}`;
  });
}

/**
 * 지점 촬영 자세 목록 → 지점 계획(이름·층·중심·프레임) + 자동 화살표.
 *  · 촬영 단위(node)로 묶는다(clusterPointNodes — 같은 자리 재방문만 합치고 30장은 절대 갈리지 않는다)
 *  · 정면(0°)은 모든 지점이 같은 월드 방위(POINT_WORLD_FRONT) — 지점마다 정면이 다르면 화살표가 어긋난다
 *  · 화살표는 autoPointLinks: 수평 ≤ 2.4m 이웃만 — 높이 차 < 0.6m 는 걷기, ≥ 0.6m 는 계단 ↑/↓
 */
export function planPointRoadview(
  poses: PointFramePose[],
  opts?: PointPlanOptions,
): { spots: PointSpotPlan[]; links: PointLinkPlan[] } {
  const list = Array.isArray(poses) ? poses : [];
  const clusters = clusterPointNodes(list, { ...opts, maxSpots: opts?.maxSpots ?? TOUR_MAX_SPOTS });
  if (!clusters.length) return { spots: [], links: [] };
  const baseY = isNum(opts?.baseY) ? opts!.baseY! : clusters[0].cy;
  const floorH = opts?.floorHeightM;
  const levels = clusters.map((c) => classifyRoadviewLevel(c.cy - baseY, floorH));
  const names = nameSpotsByFloor(levels.map((l) => l.floor));
  const hx = POINT_WORLD_FRONT.hx;
  const hz = POINT_WORLD_FRONT.hz;
  const spots: PointSpotPlan[] = clusters.map((c, k) => {
    const lv = levels[k];
    const frames: PointStitchFrame[] = c.frames.map((f) => {
      const rawLong = Math.max(f.rawW, f.rawH);
      const rawShort = Math.min(f.rawW, f.rawH);
      return {
        index: f.i,
        rot: f.rot,
        ax: Math.round((f.fy / rawShort) * 100000) / 100000,
        ay: Math.round((f.fx / rawLong) * 100000) / 100000,
      };
    });
    const rings = new Set<number>();
    for (const f of c.frames as PointFramePose[]) if (isNum(f.ring)) rings.add(f.ring);
    return {
      seq: c.seq,
      name: names[k],
      floor: lv.floor,
      level: lv.level,
      isStair: lv.isStair,
      cx: Math.round(c.cx * 1000) / 1000,
      cy: Math.round(c.cy * 1000) / 1000,
      cz: Math.round(c.cz * 1000) / 1000,
      relY: lv.relY,
      hx,
      hz,
      frames,
      frameIndices: c.frames.map((f) => f.i),
      rings: rings.size,
    };
  });
  return { spots, links: autoPointLinks(spots) };
}

/**
 * 위치·높이만으로 화살표를 자동으로 만든다 — 손으로 그리지 않는다.
 *   · 수평 0.25~2.4m 안의 이웃 쌍마다 양방향 화살표
 *   · |높이 차| < 0.6m  → 걷기 화살표(walk)
 *   · |높이 차| ≥ 0.6m  → 낮은 쪽에서 높은 쪽은 stairs_up, 높은 쪽에서 낮은 쪽은 stairs_down
 *   · yaw 는 모든 파노라마가 공유하는 월드 정면 기준 — worldYawDeg(dx,dz)
 *   · 지점마다 가까운 이웃부터 POINT_MAX_LINKS_PER_SPOT 개까지
 */
export function autoPointLinks(
  spots: Pick<PointSpotPlan, 'seq' | 'name' | 'floor' | 'isStair' | 'cx' | 'cy' | 'cz'>[],
  opts?: { maxDistM?: number; minDistM?: number; stepM?: number; maxPerSpot?: number },
): PointLinkPlan[] {
  const maxM = opts?.maxDistM ?? POINT_LINK_MAX_M;
  const minM = opts?.minDistM ?? POINT_LINK_MIN_M;
  const stepM = opts?.stepM ?? POINT_STEP_MIN_M;
  const maxPerSpot = opts?.maxPerSpot ?? POINT_MAX_LINKS_PER_SPOT;
  const list = Array.isArray(spots) ? spots : [];
  const multiFloor = new Set(list.map((s) => s.floor)).size > 1;
  type Cand = { to: number; yawDeg: number; label: string; kind: TourLinkKind; dist: number; dy: number };
  const out = new Map<number, Cand[]>();
  for (const s of list) out.set(s.seq, []);
  const labelFor = (from: { floor: TourFloor }, to: { name: string; floor: TourFloor; isStair: boolean }, kind: TourLinkKind, dy: number) => {
    if (kind !== 'walk') {
      const word = kind === 'stairs_up' ? '올라가기' : '내려가기';
      return to.isStair ? `계단으로 ${word}` : `${to.floor}으로 ${word}`;
    }
    return multiFloor ? `${to.floor} ${to.name}` : to.name;
  };
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      const dx = b.cx - a.cx;
      const dz = b.cz - a.cz;
      const d = Math.hypot(dx, dz);
      if (!(d <= maxM) || d < minM) continue;
      const dy = b.cy - a.cy;
      const stair = Math.abs(dy) >= stepM;
      const kindAB: TourLinkKind = stair ? (dy > 0 ? 'stairs_up' : 'stairs_down') : 'walk';
      const kindBA: TourLinkKind = stair ? (dy > 0 ? 'stairs_down' : 'stairs_up') : 'walk';
      const yawAB = worldYawDeg(dx, dz);
      const yawBA = normalizeYaw(yawAB + 180);
      const dist = Math.round(d * 100) / 100;
      out.get(a.seq)!.push({ to: b.seq, yawDeg: yawAB, label: labelFor(a, b, kindAB, dy), kind: kindAB, dist, dy: Math.round(dy * 100) / 100 });
      out.get(b.seq)!.push({ to: a.seq, yawDeg: yawBA, label: labelFor(b, a, kindBA, -dy), kind: kindBA, dist, dy: Math.round(-dy * 100) / 100 });
    }
  }
  const links: PointLinkPlan[] = [];
  for (const s of list) {
    const arr = (out.get(s.seq) ?? []).sort((p, q) => p.dist - q.dist || p.to - q.to).slice(0, Math.max(1, maxPerSpot));
    for (const c of arr) links.push({ from: s.seq, to: c.to, yawDeg: c.yawDeg, label: c.label, kind: c.kind, dist: c.dist, dy: c.dy });
  }
  return links;
}

/* ───────────────────────── 스티칭 작업 · 안내 문구 ───────────────────────── */

export type PointStitchJobSpot = {
  seq: number;
  frames: number[];
};

export type PointStitchJob = {
  width: number;
  height: number;
  shareWidth: number;
  shareHeight: number;
  quality: number;
  /** 파노라마 정면(0°) 월드 방향 */
  hx: number;
  hz: number;
  spots: PointStitchJobSpot[];
};

/** 네이티브 스티처(stitchRoadviewPanorama)에 넘기는 작업 JSON — 지점·프레임 번호만 넘기고 pose 는 네이티브가 path.json 에서 읽는다 */
export function buildPointStitchJob(spots: Pick<PointSpotPlan, 'seq' | 'frameIndices'>[], opts?: { width?: number; height?: number; quality?: number }): PointStitchJob {
  return {
    width: opts?.width ?? POINT_PANO_WIDTH,
    height: opts?.height ?? POINT_PANO_HEIGHT,
    shareWidth: POINT_SHARE_WIDTH,
    shareHeight: POINT_SHARE_HEIGHT,
    quality: opts?.quality ?? POINT_PANO_QUALITY,
    hx: POINT_WORLD_FRONT.hx,
    hz: POINT_WORLD_FRONT.hz,
    spots: (Array.isArray(spots) ? spots : []).map((s) => ({ seq: s.seq, frames: [...s.frameIndices] })),
  };
}

/** 투어 층 표기로 정리 — 우리가 쓰는 값만 통과, 나머지는 '' */
export function normalizePointFloor(v: unknown): TourFloor {
  return typeof v === 'string' && (TOUR_FLOORS as readonly string[]).includes(v) ? (v as TourFloor) : '';
}

/** 촬영 화면이 보여 주는 링 이름 */
export function pointRingLabel(ring: number): string {
  return POINT_RINGS[Math.max(0, Math.min(POINT_RING_COUNT - 1, Math.round(ring)))]?.label ?? '';
}

/** 다음 목표까지 남은 각도 안내 한 줄 (자동 셔터 안내 — 네이티브 hint 와 같은 말) */
export function pointTurnHint(targetDeltaDeg: number): string {
  const d = Math.round(targetDeltaDeg);
  if (Math.abs(d) <= POINT_YAW_TOLERANCE_DEG) return '지금 방향에서 잠깐 멈춰 주세요';
  if (d > 0) return `오른쪽으로 ${d}°`;
  return `왼쪽으로 ${Math.abs(d)}°`;
}

/** 촬영 순서 요약 — 「1/3 가운데 · 4/10장」 */
export function pointProgressLabel(ring: number, ringFrames: number): string {
  return `${Math.min(POINT_RING_COUNT, Math.max(0, ring) + 1)}/${POINT_RING_COUNT} ${pointRingLabel(ring)} · ${ringFrames}/${POINT_FRAMES_PER_RING}장`;
}

/** 촬영 안내 단계 (시작 화면) */
export const POINT_CAPTURE_STEPS: readonly string[] = [
  '조명을 다 켜고, 설 자리를 가운데로 비워요',
  '「이 자리 찍기」를 누르고 가운데 바퀴 — 천천히 오른쪽으로 한 바퀴 (15~20초)',
  '폰을 위로 47° 기울여 두 번째 바퀴 — 천장까지',
  '폰을 아래로 50° 기울여 세 번째 바퀴 — 바닥까지',
  '1.5~2m 옮겨 서서 다시 찍어요 · 계단은 걷지 말고 3~4개마다 서서',
];

/** 안내 문구 — 다음 지점으로 옮길 때 */
export const POINT_MOVE_HINT = '1.5~2m 옮겨 서서 「이 자리 찍기」를 눌러 주세요';
