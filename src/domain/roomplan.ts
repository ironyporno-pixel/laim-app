/**
 * Apple RoomPlan 스캔 JSON(치수) 순수 함수 모음
 *
 *  · parseRoomPlanJson / parseRoomPlanExport — CapturedRoom(iOS 16)·CapturedStructure(iOS 17+) JSON 파싱
 *  · buildFloorPlan   — 벽·문·창문·개구부의 세그먼트를 바닥 평면(XZ, m)으로 변환
 *  · layoutFloorPlan  — 화면 사각형(px)으로 축척·회전·치수 라벨까지 배치 (렌더는 RN View 가 그대로 그림)
 *  · buildCalcSeed    — 물량 계산기 자동 입력 값 (스캔 면적 그대로 + 같은 면적·둘레의 등가 직사각형)
 *  · buildQuoteStudioUrl — 수공간 견적 스튜디오(laim.co.kr/quote/)로 넘기는 요약 쿼리
 *
 * 전부 React Native 에 의존하지 않는 순수 함수라 node 테스트(tests/roomplan.test.mjs)로 검증한다.
 * RoomPlan JSON 형식 참고:
 *  - surfaces(wall/door/window/opening/floor): { identifier, category, dimensions:[w,h,d], transform:[16 floats, 열 우선 4x4], polygonCorners:[[x,y,z]...] }
 *  - CapturedStructure(iOS 17+): { rooms:[...], walls, doors, windows, openings, objects, floors, sections } — 합쳐진 top-level 배열을 우선 쓴다
 *  - 벽 면의 local X 축이 벽의 가로 방향, local Y 가 높이(위), 원점(transform 의 마지막 열)이 벽 중심이다.
 */

export const PYEONG = 3.305785;

export type RoomSurface = {
  dimensions?: number[];
  transform?: number[];
  polygonCorners?: number[][];
  identifier?: string;
  parentIdentifier?: string | null;
  category?: unknown;
};

type SurfaceBag = {
  walls?: RoomSurface[];
  doors?: RoomSurface[];
  windows?: RoomSurface[];
  openings?: RoomSurface[];
  floors?: RoomSurface[];
  objects?: unknown[];
  rooms?: SurfaceBag[];
};

export type WallSummary = { id: string; widthM: number; heightM: number; areaSqm: number };
export type OpeningSummary = { widthM: number; heightM: number };

export type RoomPlanSummary = {
  floorSqm: number | null;
  floorEstimated: boolean;
  /** 벽면 전체(문·창문·개구부 면적을 빼지 않은 겉면적) = Σ(벽 가로 × 높이) */
  wallTotalSqm: number;
  /** 문·창문·개구부 면적 합 — 참고용(벽 면적에서 빼지 않음) */
  openingAreaSqm: number;
  perimeterM: number;
  avgHeightM: number;
  /** 벽 높이 중앙값(median) — 이상치가 섞여 평균이 튈 때 참고용. 예전 저장 항목에는 없을 수 있다 */
  medianHeightM?: number;
  walls: WallSummary[];
  doors: OpeningSummary[];
  windows: OpeningSummary[];
  openings: OpeningSummary[];
  objectCount: number;
  roomCount: number;
};

export type PlanSegmentKind = 'wall' | 'door' | 'window' | 'opening';

/** 바닥 평면(XZ, 단위 m) 위의 선분 — 위에서 본 벽·문·창문 */
export type PlanSegment = {
  kind: PlanSegmentKind;
  /** 벽 1..N / 문 1..N 처럼 화면 표의 순번과 맞춘 번호 */
  index: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  lengthM: number;
  heightM: number;
};

export type FloorPlanModel = {
  walls: PlanSegment[];
  openings: PlanSegment[];
  /** 바닥 폴리곤(월드 XZ) — 여러 방이면 여러 개 */
  floorPolygons: { x: number; z: number }[][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  roomCount: number;
};

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function safeNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

type SurfaceCollection = {
  walls: RoomSurface[];
  doors: RoomSurface[];
  windows: RoomSurface[];
  openings: RoomSurface[];
  floors: RoomSurface[];
  objects: unknown[];
  roomCount: number;
};

/** CapturedStructure(rooms + 합쳐진 배열)와 CapturedRoom(평면 배열) 모두에서 표면 배열을 모은다 */
function collectSurfaces(data: SurfaceBag): SurfaceCollection {
  const rooms = asArray<SurfaceBag>(data.rooms);
  const pick = (key: 'walls' | 'doors' | 'windows' | 'openings' | 'floors'): RoomSurface[] => {
    const top = asArray<RoomSurface>(data[key]);
    if (top.length > 0) return top;
    const out: RoomSurface[] = [];
    for (const r of rooms) {
      if (!r || typeof r !== 'object') continue;
      out.push(...asArray<RoomSurface>(r[key]));
    }
    return out;
  };
  const topObjects = asArray<unknown>(data.objects);
  let objects: unknown[] = topObjects;
  if (objects.length === 0 && rooms.length > 0) {
    const out: unknown[] = [];
    for (const r of rooms) out.push(...asArray<unknown>(r && r.objects));
    objects = out;
  }
  const walls = pick('walls');
  return {
    walls,
    doors: pick('doors'),
    windows: pick('windows'),
    openings: pick('openings'),
    floors: pick('floors'),
    objects,
    roomCount: rooms.length > 0 ? rooms.length : walls.length > 0 ? 1 : 0,
  };
}

function surfaceSize(s: RoomSurface): { w: number; h: number; d: number } {
  const d = asArray<number>(s?.dimensions);
  return { w: Math.abs(safeNum(d[0])), h: Math.abs(safeNum(d[1])), d: Math.abs(safeNum(d[2])) };
}

/** 표면의 가로선을 바닥 평면(XZ)에 투영한 선분. transform 이 없으면 null */
function surfaceSegment(s: RoomSurface): { x1: number; z1: number; x2: number; z2: number; lengthM: number } | null {
  const t = s?.transform;
  if (!Array.isArray(t) || t.length < 16) return null;
  const { w } = surfaceSize(s);
  if (!(w > 0)) return null;
  const cx = safeNum(t[12]);
  const cz = safeNum(t[14]);
  // local X 축(열 0)을 바닥 평면에 투영
  let ux = safeNum(t[0]);
  let uz = safeNum(t[2]);
  const len = Math.hypot(ux, uz);
  if (!(len > 1e-6)) {
    ux = 1;
    uz = 0;
  } else {
    ux /= len;
    uz /= len;
  }
  const half = w / 2;
  return {
    x1: cx - ux * half,
    z1: cz - uz * half,
    x2: cx + ux * half,
    z2: cz + uz * half,
    lengthM: w,
  };
}

/** 3차원 점(로컬) 배열에서 가장 넓게 퍼진 두 축(폴리곤이 놓인 평면)을 고른다 */
function planeAxes(points: number[][]): [number, number] {
  const ranges = [0, 1, 2].map((axis) => {
    let min = Infinity;
    let max = -Infinity;
    for (const p of points) {
      const v = safeNum(Array.isArray(p) ? p[axis] : 0);
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return Number.isFinite(min) ? max - min : 0;
  });
  const order = [0, 1, 2].sort((a, b) => ranges[b] - ranges[a]);
  return [order[0], order[1]];
}

function shoelace(points: [number, number][]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

/** 로컬 평면 좌표의 폴리곤 면적 — 좌표계가 [x,y,0] 이든 [x,0,z] 든 상관없이 평면의 두 축으로 계산 */
export function polygonAreaLocal(corners: number[][]): number {
  if (!Array.isArray(corners) || corners.length < 3) return 0;
  const pts = corners.filter((c) => Array.isArray(c));
  if (pts.length < 3) return 0;
  const [i, j] = planeAxes(pts);
  return shoelace(pts.map((p) => [safeNum(p[i]), safeNum(p[j])] as [number, number]));
}

/** 로컬 평면 폴리곤을 transform 으로 월드 XZ 로 옮긴다 (transform 없으면 로컬 두 축을 그대로 씀) */
function polygonToWorldXZ(corners: number[][], transform?: number[]): { x: number; z: number }[] {
  const pts = asArray<number[]>(corners).filter((c) => Array.isArray(c));
  if (pts.length < 3) return [];
  const [i, j] = planeAxes(pts);
  const t = Array.isArray(transform) && transform.length >= 16 ? transform : null;
  if (!t) {
    return pts.map((p) => ({ x: safeNum(p[i]), z: safeNum(p[j]) }));
  }
  const ci = i * 4;
  const cj = j * 4;
  return pts.map((p) => {
    const a = safeNum(p[i]);
    const b = safeNum(p[j]);
    return {
      x: safeNum(t[12]) + a * safeNum(t[ci]) + b * safeNum(t[cj]),
      z: safeNum(t[14]) + a * safeNum(t[ci + 2]) + b * safeNum(t[cj + 2]),
    };
  });
}

function parseCollection(col: SurfaceCollection): { summary: RoomPlanSummary; plan: FloorPlanModel } {
  const walls = col.walls
    .map((w, idx) => {
      const { w: widthM, h: heightM } = surfaceSize(w);
      return { raw: w, id: `벽 ${idx + 1}`, widthM, heightM, areaSqm: widthM * heightM };
    })
    .filter((w) => w.widthM > 0 && w.heightM > 0);

  const mapOpening = (arr: RoomSurface[]): OpeningSummary[] =>
    arr
      .map((o) => surfaceSize(o))
      .map((s) => ({ widthM: s.w, heightM: s.h }))
      .filter((o) => o.widthM > 0 && o.heightM > 0);

  const doors = mapOpening(col.doors);
  const windows = mapOpening(col.windows);
  const openings = mapOpening(col.openings);

  const perimeterM = walls.reduce((acc, w) => acc + w.widthM, 0);
  const wallTotalSqm = walls.reduce((acc, w) => acc + w.areaSqm, 0);
  const avgHeightM = walls.length > 0 ? walls.reduce((acc, w) => acc + w.heightM, 0) / walls.length : 0;
  const medianHeightM = medianOf(walls.map((w) => w.heightM));
  const openingAreaSqm = [...doors, ...windows, ...openings].reduce((acc, o) => acc + o.widthM * o.heightM, 0);

  // 바닥 면적: 1) floors 폴리곤 2) floors dimensions(큰 두 값) 3) 벽 중심 좌표 bounding box 추정
  let floorSqm: number | null = null;
  let floorEstimated = false;
  const floorPolygons: { x: number; z: number }[][] = [];

  if (col.floors.length > 0) {
    let total = 0;
    for (const fl of col.floors) {
      if (Array.isArray(fl.polygonCorners) && fl.polygonCorners.length >= 3) {
        const area = polygonAreaLocal(fl.polygonCorners);
        if (area > 0.01) {
          total += area;
          const poly = polygonToWorldXZ(fl.polygonCorners, fl.transform);
          if (poly.length >= 3) floorPolygons.push(poly);
          continue;
        }
      }
      const dims = asArray<number>(fl.dimensions)
        .map((n) => Math.abs(safeNum(n)))
        .filter((n) => n > 0)
        .sort((a, b) => b - a);
      if (dims.length >= 2) total += dims[0] * dims[1];
    }
    if (total > 0) floorSqm = total;
  }

  if (floorSqm === null && col.walls.length >= 2) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const w of col.walls) {
      const t = w.transform;
      if (Array.isArray(t) && t.length >= 15) {
        const x = safeNum(t[12], NaN);
        const z = safeNum(t[14], NaN);
        if (Number.isFinite(x) && Number.isFinite(z)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }
    }
    if (Number.isFinite(minX) && maxX > minX && maxZ > minZ) {
      floorSqm = (maxX - minX) * (maxZ - minZ);
      floorEstimated = true;
    }
  }

  const summary: RoomPlanSummary = {
    floorSqm,
    floorEstimated,
    wallTotalSqm,
    openingAreaSqm,
    perimeterM,
    avgHeightM,
    medianHeightM,
    walls: walls.map((w) => ({ id: w.id, widthM: w.widthM, heightM: w.heightM, areaSqm: w.areaSqm })),
    doors,
    windows,
    openings,
    objectCount: col.objects.length,
    roomCount: col.roomCount,
  };

  // 2D 평면도 세그먼트
  const wallSegs: PlanSegment[] = [];
  walls.forEach((w, i) => {
    const seg = surfaceSegment(w.raw);
    if (!seg) return;
    wallSegs.push({ kind: 'wall', index: i + 1, ...seg, heightM: w.heightM });
  });

  const openingSegs: PlanSegment[] = [];
  const pushOpenings = (arr: RoomSurface[], kind: PlanSegmentKind) => {
    let n = 0;
    for (const o of arr) {
      const s = surfaceSize(o);
      if (!(s.w > 0 && s.h > 0)) continue;
      const seg = surfaceSegment(o);
      if (!seg) continue;
      n += 1;
      openingSegs.push({ kind, index: n, ...seg, heightM: s.h });
    }
  };
  pushOpenings(col.doors, 'door');
  pushOpenings(col.windows, 'window');
  pushOpenings(col.openings, 'opening');

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const grow = (x: number, z: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  for (const s of [...wallSegs, ...openingSegs]) {
    grow(s.x1, s.z1);
    grow(s.x2, s.z2);
  }
  for (const poly of floorPolygons) for (const p of poly) grow(p.x, p.z);
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 0;
    minZ = 0;
    maxZ = 0;
  }

  const plan: FloorPlanModel = {
    walls: wallSegs,
    openings: openingSegs,
    floorPolygons,
    minX,
    maxX,
    minZ,
    maxZ,
    roomCount: col.roomCount,
  };

  return { summary, plan };
}

/** JSON 문자열 → 요약 + 2D 평면 모델. JSON 이 아니거나 방 데이터가 없으면 null */
export function parseRoomPlanExport(raw: string): { summary: RoomPlanSummary; plan: FloorPlanModel } | null {
  try {
    const data = JSON.parse(raw) as SurfaceBag;
    if (!data || typeof data !== 'object') return null;
    const col = collectSurfaces(data);
    if (col.walls.length === 0 && col.floors.length === 0 && col.doors.length === 0) return null;
    const result = parseCollection(col);
    const s = result.summary;
    const meaningful = s.walls.length > 0 || s.floorSqm !== null || s.doors.length > 0 || s.windows.length > 0 || s.openings.length > 0;
    return meaningful ? result : null;
  } catch {
    return null;
  }
}

/** 기존 호출부 호환용 — 요약만 돌려준다 */
export function parseRoomPlanJson(raw: string): RoomPlanSummary | null {
  return parseRoomPlanExport(raw)?.summary ?? null;
}

export function fmtMm(m: number): string {
  return `${Math.round(m * 1000).toLocaleString()}mm`;
}

/** 숫자 배열의 중앙값 — 비었으면 0, 짝수 개면 가운데 두 값의 평균 */
export function medianOf(values: number[]): number {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (list.length === 0) return 0;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 === 1 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

/** 벽 높이 편차가 이만큼(0.6m) 이상이면 "높이가 벽마다 크게 달라요" 안내를 띄운다 */
export const HEIGHT_SPREAD_WARN_M = 0.6;

export type HeightSpread = { minM: number; maxM: number; medianM: number; spreadM: number };

/** 벽 높이의 최저·최고·중앙값 — 벽 목록(원본)에서 바로 계산하므로 예전 저장 스캔에도 쓸 수 있다 */
export function heightSpread(sum: RoomPlanSummary): HeightSpread | null {
  const heights = sum.walls.map((w) => w.heightM).filter((h) => h > 0);
  if (heights.length === 0) return null;
  const minM = Math.min(...heights);
  const maxM = Math.max(...heights);
  const medianM = sum.medianHeightM && sum.medianHeightM > 0 ? sum.medianHeightM : medianOf(heights);
  return { minM, maxM, medianM, spreadM: maxM - minM };
}

/** 높이 편차가 클 때 요약 아래 한 줄 안내. 편차가 작으면 null */
export function heightSpreadNote(sum: RoomPlanSummary): string | null {
  const sp = heightSpread(sum);
  if (!sp || sp.spreadM < HEIGHT_SPREAD_WARN_M) return null;
  return `높이가 벽마다 크게 달라요(최저 ${sp.minM.toFixed(2)}m~최고 ${sp.maxM.toFixed(2)}m · 중앙값 ${sp.medianM.toFixed(2)}m)`;
}

function fmtM2(n: number): string {
  return `${n.toFixed(1)}㎡`;
}

export function buildSummaryText(sum: RoomPlanSummary): string {
  const lines: string[] = ['[라임 3D 스캔 치수 요약]'];
  if (sum.floorSqm !== null) {
    lines.push(
      `${sum.floorEstimated ? '추정 바닥 면적' : '바닥 면적'}: ${fmtM2(sum.floorSqm)} (${(sum.floorSqm / PYEONG).toFixed(1)}평)`,
    );
  }
  lines.push(`둘레 합계: ${sum.perimeterM.toFixed(2)}m`);
  lines.push(`총 벽 면적: ${fmtM2(sum.wallTotalSqm)}`);
  if (sum.avgHeightM > 0) lines.push(`평균 천장고: ${sum.avgHeightM.toFixed(2)}m (${fmtMm(sum.avgHeightM)})`);
  const spread = heightSpread(sum);
  if (spread && spread.spreadM >= HEIGHT_SPREAD_WARN_M) {
    lines.push(
      `천장고 편차 큼: 최저 ${spread.minM.toFixed(2)}m ~ 최고 ${spread.maxM.toFixed(2)}m · 중앙값 ${spread.medianM.toFixed(2)}m`,
    );
  }
  if (sum.walls.length > 0) {
    lines.push('', '벽별 치수:');
    sum.walls.forEach((w) => {
      lines.push(`- ${w.id}: ${w.widthM.toFixed(2)}m × ${w.heightM.toFixed(2)}m (${fmtM2(w.areaSqm)})`);
    });
  }
  const openParts: string[] = [];
  if (sum.doors.length > 0) openParts.push(`문 ${sum.doors.length}개`);
  if (sum.windows.length > 0) openParts.push(`창문 ${sum.windows.length}개`);
  if (sum.openings.length > 0) openParts.push(`개구부 ${sum.openings.length}개`);
  if (openParts.length > 0) lines.push('', openParts.join(' · '));
  return lines.join('\n');
}

/* ============================================================
   2D 평면도 배치 (RN View 절대 위치 + rotate 로 그릴 수 있는 사각형)
   ============================================================ */

export type PlanScreenSegment = {
  kind: PlanSegmentKind;
  index: number;
  /** RN View: left/top = 회전 전 사각형의 왼쪽 위, widthPx×heightPx, 가운데 기준 rotate(angleDeg) */
  left: number;
  top: number;
  widthPx: number;
  heightPx: number;
  angleDeg: number;
  cx: number;
  cy: number;
  lengthM: number;
  /** 벽 가로 치수 라벨(예: "4,200") — layout 에서 자리를 잡는다 */
  dimText: string;
  labelLeft: number;
  labelTop: number;
  /** 너무 짧거나 다른 라벨·면적 문구와 겹쳐서 치수 라벨을 숨겼는지 (벽 자체는 그대로 그린다) */
  labelHidden: boolean;
};

export type PlanLayout = {
  width: number;
  height: number;
  /** 화면 px / 실제 m */
  scale: number;
  wallStroke: number;
  walls: PlanScreenSegment[];
  openings: PlanScreenSegment[];
  floors: { x: number; y: number }[][];
  areaLabel: { text: string; left: number; top: number } | null;
  centroid: { x: number; y: number } | null;
  spanX: number;
  spanZ: number;
};

export type PlanLayoutOptions = {
  width: number;
  height: number;
  padding?: number;
  /** 방 가운데 표시할 면적 문구(예: "17.0평") — 비우면 표시하지 않음 */
  areaText?: string;
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/* ---------- 2D 평면도: 일직선으로 이어진 벽 조각 합치기 ---------- */

/** 이 각도(°) 이내로 기울어진 두 벽만 같은 직선으로 본다 */
export const WALL_MERGE_MAX_ANGLE_DEG = 10;
/** 이 거리(m) 이내로 끝점이 맞닿아야 이어진 벽으로 본다 */
export const WALL_MERGE_MAX_GAP_M = 0.25;
/** 직선에서 옆으로 이만큼(m) 이상 벗어나면 같은 직선이 아니다 */
export const WALL_MERGE_MAX_OFFSET_M = 0.25;
/** 치수 라벨을 숨기는 벽 길이 기준 — 700mm 미만 또는 화면 44px 미만 */
export const WALL_LABEL_MIN_LENGTH_M = 0.7;
export const WALL_LABEL_MIN_PX = 44;
const LABEL_W = 44;
const LABEL_H = 14;
const AREA_LABEL_W = 68;
const AREA_LABEL_H = 20;

type LabelBox = { x0: number; y0: number; x1: number; y1: number };

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

function dirAngleDiffDeg(ax: number, az: number, bx: number, bz: number): number {
  const la = Math.hypot(ax, az);
  const lb = Math.hypot(bx, bz);
  if (!(la > 1e-9) || !(lb > 1e-9)) return 180;
  const cos = Math.min(1, Math.abs((ax * bx + az * bz) / (la * lb)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** 두 벽 조각이 같은 직선 위에서 맞닿으면 하나로 합친 세그먼트를 돌려준다. 아니면 null */
function tryMergeWalls(a: PlanSegment, b: PlanSegment): PlanSegment | null {
  if (a.kind !== 'wall' || b.kind !== 'wall') return null;
  const adx = a.x2 - a.x1;
  const adz = a.z2 - a.z1;
  const bdx = b.x2 - b.x1;
  const bdz = b.z2 - b.z1;
  const la = Math.hypot(adx, adz);
  const lb = Math.hypot(bdx, bdz);
  if (!(la > 1e-6) || !(lb > 1e-6)) return null;
  if (dirAngleDiffDeg(adx, adz, bdx, bdz) > WALL_MERGE_MAX_ANGLE_DEG) return null;
  const ux = adx / la;
  const uz = adz / la;
  // B 의 두 끝점이 A 의 직선에서 옆으로 벗어난 거리
  const offset = (x: number, z: number) => Math.abs((x - a.x1) * uz - (z - a.z1) * ux);
  if (offset(b.x1, b.z1) > WALL_MERGE_MAX_OFFSET_M || offset(b.x2, b.z2) > WALL_MERGE_MAX_OFFSET_M) return null;
  // 가장 가까운 끝점끼리의 거리
  const gap = Math.min(
    Math.hypot(a.x1 - b.x1, a.z1 - b.z1),
    Math.hypot(a.x1 - b.x2, a.z1 - b.z2),
    Math.hypot(a.x2 - b.x1, a.z2 - b.z1),
    Math.hypot(a.x2 - b.x2, a.z2 - b.z2),
  );
  if (gap > WALL_MERGE_MAX_GAP_M) return null;
  // A 방향으로 투영한 B 구간이 A 구간과 겹치면(중복·교차) 합치지 않는다
  const proj = (x: number, z: number) => (x - a.x1) * ux + (z - a.z1) * uz;
  const pb1 = proj(b.x1, b.z1);
  const pb2 = proj(b.x2, b.z2);
  const overlap = Math.min(la, Math.max(pb1, pb2)) - Math.max(0, Math.min(pb1, pb2));
  if (overlap > 0.05) return null;

  const pts: [number, number, number][] = [
    [a.x1, a.z1, proj(a.x1, a.z1)],
    [a.x2, a.z2, proj(a.x2, a.z2)],
    [b.x1, b.z1, pb1],
    [b.x2, b.z2, pb2],
  ];
  let lo = pts[0];
  let hi = pts[0];
  for (const p of pts) {
    if (p[2] < lo[2]) lo = p;
    if (p[2] > hi[2]) hi = p;
  }
  const lengthM = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]);
  if (!(lengthM > 0)) return null;
  const heightM = (a.heightM * la + b.heightM * lb) / (la + lb);
  return {
    kind: 'wall',
    index: Math.min(a.index, b.index),
    x1: lo[0],
    z1: lo[1],
    x2: hi[0],
    z2: hi[1],
    lengthM,
    heightM,
  };
}

/**
 * 가구·기둥 때문에 잘게 쪼개진 벽 조각을 도면용으로 하나로 합친다.
 *  · 각도 차 ≤ 10°, 직선 이탈 ≤ 0.25m, 끝점 간격 ≤ 0.25m, 겹침 없음 일 때만 합친다.
 *  · 원본 summary.walls / plan.walls 데이터는 그대로 두고, layoutFloorPlan 이 그릴 때만 쓴다.
 */
export function mergeCollinearWalls(walls: PlanSegment[]): PlanSegment[] {
  const out = walls.map((w) => ({ ...w }));
  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    outer: for (let i = 0; i < out.length; i += 1) {
      for (let j = i + 1; j < out.length; j += 1) {
        const merged = tryMergeWalls(out[i], out[j]);
        if (merged) {
          out[i] = merged;
          out.splice(j, 1);
          mergedAny = true;
          break outer;
        }
      }
    }
  }
  return out;
}

/** 바닥 평면 모델을 width×height 화면에 꽉 차게 배치한다. 벽이 없으면 null */
export function layoutFloorPlan(model: FloorPlanModel, opts: PlanLayoutOptions): PlanLayout | null {
  const width = Math.max(40, opts.width);
  const height = Math.max(40, opts.height);
  const padding = opts.padding ?? 34;
  if (model.walls.length === 0) return null;

  const spanX = Math.max(0.2, model.maxX - model.minX);
  const spanZ = Math.max(0.2, model.maxZ - model.minZ);
  const innerW = Math.max(10, width - padding * 2);
  const innerH = Math.max(10, height - padding * 2);
  const scale = Math.min(innerW / spanX, innerH / spanZ);
  const offX = (width - spanX * scale) / 2;
  const offZ = (height - spanZ * scale) / 2;
  const px = (x: number) => offX + (x - model.minX) * scale;
  const py = (z: number) => offZ + (z - model.minZ) * scale;

  const wallStroke = clamp(0.12 * scale, 4, 9);
  const openingStroke = wallStroke + 2;

  const toScreen = (s: PlanSegment, heightPx: number): PlanScreenSegment => {
    const x1 = px(s.x1);
    const y1 = py(s.z1);
    const x2 = px(s.x2);
    const y2 = py(s.z2);
    const lenPx = Math.hypot(x2 - x1, y2 - y1);
    const angleDeg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    return {
      kind: s.kind,
      index: s.index,
      left: (x1 + x2) / 2 - lenPx / 2,
      top: (y1 + y2) / 2 - heightPx / 2,
      widthPx: lenPx,
      heightPx,
      angleDeg,
      cx: (x1 + x2) / 2,
      cy: (y1 + y2) / 2,
      lengthM: s.lengthM,
      dimText: Math.round(s.lengthM * 1000).toLocaleString(),
      labelLeft: 0,
      labelTop: 0,
      labelHidden: false,
    };
  };

  // 도면 계산용: 일직선으로 이어진 벽 조각을 하나로 합쳐 긴 벽으로 그린다 (원본 데이터는 그대로)
  const displayWalls = mergeCollinearWalls(model.walls);
  const walls = displayWalls.map((s) => toScreen(s, wallStroke));
  const openings = model.openings.map((s) => toScreen(s, openingStroke));
  const floors = model.floorPolygons.map((poly) => poly.map((p) => ({ x: px(p.x), y: py(p.z) })));

  // 방 가운데(면적 가중 중심) — 바닥 폴리곤이 있으면 폴리곤 중심, 없으면 벽 중점 평균
  let centroid: { x: number; y: number } | null = null;
  const bigFloor = floors.reduce<{ x: number; y: number }[] | null>((best, poly) => {
    if (!best) return poly;
    return shoelace(poly.map((p) => [p.x, p.y] as [number, number])) >
      shoelace(best.map((p) => [p.x, p.y] as [number, number]))
      ? poly
      : best;
  }, null);
  if (bigFloor && bigFloor.length >= 3) {
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < bigFloor.length; i += 1) {
      const p = bigFloor[i];
      const q = bigFloor[(i + 1) % bigFloor.length];
      const cross = p.x * q.y - q.x * p.y;
      a += cross;
      cx += (p.x + q.x) * cross;
      cy += (p.y + q.y) * cross;
    }
    if (Math.abs(a) > 1e-6) centroid = { x: cx / (3 * a), y: cy / (3 * a) };
  }
  if (!centroid && walls.length > 0) {
    centroid = {
      x: walls.reduce((s, w) => s + w.cx, 0) / walls.length,
      y: walls.reduce((s, w) => s + w.cy, 0) / walls.length,
    };
  }

  // 치수 라벨: 벽 중점에서 방 가운데 쪽으로 살짝 들어온 자리 (방 밖으로 나가지 않게)
  if (centroid) {
    for (const w of walls) {
      let dx = centroid.x - w.cx;
      let dy = centroid.y - w.cy;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      // 라벨 너비(44px)의 절반 + 벽 두께 절반 + 2px 여유 — 글자가 벽 선을 덮지 않게
      const inset = wallStroke / 2 + LABEL_W / 2 + 2;
      const lx = w.cx + dx * inset;
      const ly = w.cy + dy * inset;
      w.labelLeft = clamp(lx - LABEL_W / 2, 1, width - LABEL_W - 1);
      w.labelTop = clamp(ly - LABEL_H / 2, 1, height - LABEL_H - 1);
    }
  }

  let areaLabel: PlanLayout['areaLabel'] = null;
  if (opts.areaText && centroid) {
    areaLabel = {
      text: opts.areaText,
      left: clamp(centroid.x - AREA_LABEL_W / 2, 1, width - AREA_LABEL_W - 1),
      top: clamp(centroid.y - AREA_LABEL_H / 2 + 1, 1, height - AREA_LABEL_H - 1),
    };
  }

  // 치수 라벨 충돌 회피 — 면적 문구(맨 위) 자리를 먼저 잡고,
  //  ① 700mm 미만 또는 화면 44px 미만인 짧은 벽,
  //  ② 면적 문구·먼저 자리 잡은 다른 치수 라벨과 겹치는 라벨은 숨긴다 (긴 벽 라벨부터 우선)
  const hiddenLabels = new Set<PlanScreenSegment>();
  const placedBoxes: LabelBox[] = [];
  if (areaLabel) {
    placedBoxes.push({
      x0: areaLabel.left - 2,
      y0: areaLabel.top - 2,
      x1: areaLabel.left + AREA_LABEL_W + 2,
      y1: areaLabel.top + AREA_LABEL_H + 2,
    });
  }
  const labelOrder = [...walls].sort((a, b) => b.widthPx - a.widthPx || a.index - b.index);
  for (const w of labelOrder) {
    if (w.lengthM < WALL_LABEL_MIN_LENGTH_M || w.widthPx < WALL_LABEL_MIN_PX) {
      hiddenLabels.add(w);
      continue;
    }
    const box: LabelBox = {
      x0: w.labelLeft - 2,
      y0: w.labelTop - 2,
      x1: w.labelLeft + LABEL_W + 2,
      y1: w.labelTop + LABEL_H + 2,
    };
    if (placedBoxes.some((p) => boxesOverlap(box, p))) {
      hiddenLabels.add(w);
      continue;
    }
    placedBoxes.push({ x0: w.labelLeft, y0: w.labelTop, x1: w.labelLeft + LABEL_W, y1: w.labelTop + LABEL_H });
  }
  for (const w of walls) w.labelHidden = hiddenLabels.has(w);

  return {
    width,
    height,
    scale,
    wallStroke,
    walls,
    openings,
    floors,
    areaLabel,
    centroid,
    spanX,
    spanZ,
  };
}

/* ============================================================
   물량 계산기 · 견적 스튜디오로 넘길 값
   ============================================================ */

export type CalcSeed = {
  source: 'scan';
  floorSqm: number;
  wallSqm: number;
  openingAreaSqm: number;
  heightM: number;
  perimeterM: number;
  /** 같은 바닥 면적·같은 둘레를 갖는 등가 직사각형 (긴 변 rectW, 짧은 변 rectD) */
  rectW: number;
  rectD: number;
  wallCount: number;
  doors: number;
  windows: number;
  openings: number;
  floorEstimated: boolean;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 물량 계산기 자동 입력 값.
 * 가로×세로×천장고 3입력 모델과 호환되도록 "바닥 면적 A·둘레 P 가 같은 직사각형"을 푼다:
 *   w + d = P/2,  w · d = A   →   t² − (P/2)t + A = 0
 * 이러면 계산기의 바닥(w·d)과 벽면 2(w+d)·h 가 스캔의 바닥 면적·둘레·천장고와 같은 값이 된다.
 * (정사각형일 때만 P² = 16A 이고, ㄱ자·오목한 방은 P² > 16A 라 근이 항상 있다)
 */
export function buildCalcSeed(sum: RoomPlanSummary): CalcSeed | null {
  if (sum.floorSqm === null || !(sum.floorSqm > 0)) return null;
  const area = sum.floorSqm;
  const halfP = sum.perimeterM / 2;
  let w: number;
  let d: number;
  const disc = halfP * halfP - 4 * area;
  if (sum.perimeterM > 0 && disc >= 0) {
    const root = Math.sqrt(disc);
    w = (halfP + root) / 2;
    d = (halfP - root) / 2;
  } else {
    w = Math.sqrt(area);
    d = w;
  }
  if (!(d > 0.2) || !(w > 0.2)) {
    return null;
  }
  return {
    source: 'scan',
    floorSqm: round2(area),
    wallSqm: round2(sum.wallTotalSqm),
    openingAreaSqm: round2(sum.openingAreaSqm),
    heightM: round2(sum.avgHeightM),
    perimeterM: round2(sum.perimeterM),
    rectW: round2(w),
    rectD: round2(d),
    wallCount: sum.walls.length,
    doors: sum.doors.length,
    windows: sum.windows.length,
    openings: sum.openings.length,
    floorEstimated: sum.floorEstimated,
  };
}

/** 소수점 아래 꼬리를 자른다 — 56.20 → "56.2", 2.350 → "2.35" */
function numStr(n: number, digits: number): string {
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  return String(r);
}

/** 견적 스튜디오(laim.co.kr/quote/)로 넘기는 요약 쿼리 문자열 (앞의 ? 포함) */
export function buildQuoteStudioQuery(sum: RoomPlanSummary): string {
  const parts: string[] = ['scan=1'];
  if (sum.floorSqm !== null) {
    parts.push(`fa=${numStr(sum.floorSqm, 1)}`);
    if (sum.floorEstimated) parts.push('fe=1');
  }
  if (sum.wallTotalSqm > 0) parts.push(`wa=${numStr(sum.wallTotalSqm, 1)}`);
  if (sum.avgHeightM > 0) parts.push(`ch=${numStr(sum.avgHeightM, 2)}`);
  if (sum.perimeterM > 0) parts.push(`pm=${numStr(sum.perimeterM, 1)}`);
  parts.push(`dn=${sum.doors.length}`, `wn=${sum.windows.length}`, `on=${sum.openings.length}`);
  parts.push(`wl=${sum.walls.length}`);
  if (sum.roomCount > 0) parts.push(`rm=${sum.roomCount}`);
  return `?${parts.join('&')}`;
}

export const QUOTE_STUDIO_URL = 'https://laim.co.kr/quote/';

export function buildQuoteStudioUrl(sum: RoomPlanSummary): string {
  return `${QUOTE_STUDIO_URL}${buildQuoteStudioQuery(sum)}`;
}
