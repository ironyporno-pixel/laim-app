/**
 * LaimLaserLoader — 로그인 사용자에게 웰컴(둘러보기) 대신 보여 주는 '레이저 건축 스캔' 로딩 화면의 장면 계산 (순수 함수)
 *
 *  · 깊은 옵시디언 바탕 위에 바닥 투시 격자 + 입체 건축 볼륨(슬래브·홀·타워·저층동)을
 *    3D → 2D 원근 투영해 선분으로 잘라 준다. 무거운 3D·SVG 라이브러리 없이 RN View 로 그린다.
 *  · 선분마다 굵기·밝기·글로우 여부가 정해져 있고, 화면이 바뀌면(가로·세로·기기) 다시 계산한다.
 *  · 단위 테스트(tests/laserScene.test.mjs)로 모든 선분이 화면 안·유효 좌표인지 확인한다.
 */

export type LaserKind = 'grid' | 'edge' | 'core' | 'guide';

export interface LaserSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 0..1 — 라임 선의 불투명도 */
  alpha: number;
  /** 선 굵기(px) */
  width: number;
  /** 발광(글로우) 여부 — 핵심 윤곽선만 */
  glow: boolean;
  kind: LaserKind;
}

export interface LaserNode {
  x: number;
  y: number;
  alpha: number;
}

export interface LaserScene {
  width: number;
  height: number;
  segs: LaserSeg[];
  nodes: LaserNode[];
  /** 스캔 라인이 훑는 세로 범위(위→아래) */
  scanTop: number;
  scanBottom: number;
}

type Vec3 = [number, number, number];

/** 카메라(눈) — 건물 왼쪽 앞 위쪽에서 비스듬히 내려다본 3/4 뷰 */
const CAM: Vec3 = [-2.75, 2.5, -4.9];
/** 바라보는 지점 */
const TARGET: Vec3 = [0.1, 0.95, 0.35];

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

const FWD = norm(sub(TARGET, CAM));
const RIGHT = norm(cross([0, 1, 0], FWD));
const UP = norm(cross(FWD, RIGHT));

interface Projected {
  x: number;
  y: number;
  depth: number;
}

/** 3D 점 → 화면 좌표 (원근 투영). 카메라 뒤는 null */
function projectPoint(p: Vec3, w: number, h: number, focal: number, cy: number): Projected | null {
  const v = sub(p, CAM);
  const depth = dot(v, FWD);
  if (depth < 0.5) return null;
  const xc = dot(v, RIGHT);
  const yc = dot(v, UP);
  const k = focal / depth;
  return { x: w / 2 + xc * k, y: cy - yc * k, depth };
}

/** 건물 박스(직육면체) 한 개 — 바닥 사각형(x0..x1, z0..z1), 높이 y0..y1 */
interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  kind: 'edge' | 'core';
}

/** 미니어처 건축 모델 — 슬래브 위에 홀·저층동·타워 */
const BOXES: Box[] = [
  // 기단 슬래브(포디움)
  { x0: -1.55, x1: 1.55, z0: -0.55, z1: 1.05, y0: 0, y1: 0.1, kind: 'edge' },
  // 메인 홀
  { x0: -1.2, x1: 0.25, z0: -0.05, z1: 0.95, y0: 0.1, y1: 1.35, kind: 'core' },
  // 저층 별관
  { x0: 0.45, x1: 1.3, z0: -0.45, z1: 0.0, y0: 0.1, y1: 0.68, kind: 'edge' },
  // 타워
  { x0: 0.6, x1: 1.05, z0: 0.3, z1: 0.75, y0: 0.1, y1: 2.5, kind: 'core' },
];

/** 바닥 투시 격자 범위 */
const GRID = { xMin: -3.6, xMax: 3.6, zMin: -2.4, zMax: 7.2, step: 0.6 };

/** 거리에 따른 밝기 감쇠 — 가까울수록 또렷, 멀수록 옅게 */
function depthFade(depth: number): number {
  return Math.max(0.25, Math.min(1, 1.12 - (depth - 3.5) / 11));
}

const SEG_STYLE: Record<LaserKind, { alpha: number; width: number; glow: boolean }> = {
  grid: { alpha: 0.17, width: 1, glow: false },
  guide: { alpha: 0.16, width: 1, glow: false },
  edge: { alpha: 0.56, width: 1.2, glow: false },
  core: { alpha: 0.95, width: 1.6, glow: true },
};

/**
 * 화면 크기(w×h)에 맞춘 레이저 장면을 만든다.
 *  · 가운데 위쪽(세로 40% 부근)이 소실점(수평선) — 바닥 격자가 그 위로 모여든다
 *  · 높이가 아주 낮거나 아주 높아도 비율이 무너지지 않게 소실점·초점거리를 화면에 맞춰 잡는다
 */
export function buildLaserScene(w: number, h: number): LaserScene {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  const focal = Math.min(width * 1.15, height * 0.66);
  const cy = height * 0.4;

  const segs: LaserSeg[] = [];
  const nodes: LaserNode[] = [];

  const push = (a: Vec3, b: Vec3, kind: LaserKind, alphaScale = 1) => {
    const pa = projectPoint(a, width, height, focal, cy);
    const pb = projectPoint(b, width, height, focal, cy);
    if (!pa || !pb) return;
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    if (Math.hypot(dx, dy) < 0.75) return;
    // 화면 밖으로 완전히 벗어난 선분은 버린다 (스크롤·클리핑 부담 줄이기)
    const inView =
      Math.max(pa.x, pb.x) >= -80 &&
      Math.min(pa.x, pb.x) <= width + 80 &&
      Math.max(pa.y, pb.y) >= -80 &&
      Math.min(pa.y, pb.y) <= height + 80;
    if (!inView) return;
    const st = SEG_STYLE[kind];
    const midDepth = (pa.depth + pb.depth) / 2;
    segs.push({
      x1: Math.round(pa.x * 10) / 10,
      y1: Math.round(pa.y * 10) / 10,
      x2: Math.round(pb.x * 10) / 10,
      y2: Math.round(pb.y * 10) / 10,
      alpha: Math.round(Math.max(0.05, Math.min(1, st.alpha * alphaScale * depthFade(midDepth))) * 100) / 100,
      width: st.width,
      glow: st.glow,
      kind,
    });
  };

  /* 1. 바닥 투시 격자 — x 방향 선, z 방향 선 */
  {
    const steps = Math.round((GRID.xMax - GRID.xMin) / GRID.step);
    for (let i = 0; i <= steps; i++) {
      const x = GRID.xMin + i * GRID.step;
      push([x, 0, GRID.zMin], [x, 0, GRID.zMax], 'grid', Math.abs(x) < 0.01 ? 1.5 : 1);
    }
    const zSteps = Math.round((GRID.zMax - GRID.zMin) / GRID.step);
    for (let i = 0; i <= zSteps; i++) {
      const z = GRID.zMin + i * GRID.step;
      push([GRID.xMin, 0, z], [GRID.xMax, 0, z], 'grid', Math.abs(z) < 0.01 ? 1.5 : 1);
    }
  }

  /* 2. 건축 볼륨 윤곽선 — 박스마다 바닥 4 · 천장 4 · 수직 4 */
  for (const b of BOXES) {
    const c: Vec3[] = [
      [b.x0, b.y0, b.z0],
      [b.x1, b.y0, b.z0],
      [b.x1, b.y0, b.z1],
      [b.x0, b.y0, b.z1],
    ];
    const t: Vec3[] = [
      [b.x0, b.y1, b.z0],
      [b.x1, b.y1, b.z0],
      [b.x1, b.y1, b.z1],
      [b.x0, b.y1, b.z1],
    ];
    for (let i = 0; i < 4; i++) {
      push(c[i], c[(i + 1) % 4], b.kind, 0.4);
      push(t[i], t[(i + 1) % 4], b.kind, 1);
      push(c[i], t[i], b.kind, 1);
    }
    // 꼭짓점 노드 — 천장 모서리 4개에 작은 라임 점
    for (const p of t) {
      const pp = projectPoint(p, width, height, focal, cy);
      if (pp) nodes.push({ x: Math.round(pp.x * 10) / 10, y: Math.round(pp.y * 10) / 10, alpha: b.kind === 'core' ? 0.9 : 0.55 });
    }
  }

  /* 3. 레이저 기준면(데이텀 프레임) — 모델 위 공중에 떠 있는 가는 사각 기준 평면 + 타워 안테나 */
  {
    const dy = 3.05;
    const fx0 = -1.85;
    const fx1 = 1.85;
    const fz0 = -0.85;
    const fz1 = 1.35;
    const frame: Vec3[] = [
      [fx0, dy, fz0],
      [fx1, dy, fz0],
      [fx1, dy, fz1],
      [fx0, dy, fz1],
    ];
    for (let i = 0; i < 4; i++) push(frame[i], frame[(i + 1) % 4], 'guide', 1);
  }
  // 안테나(타워 꼭대기 중심에서 위로)
  push([0.825, 2.5, 0.525], [0.825, 3.15, 0.525], 'core', 0.85);
  {
    const top = projectPoint([0.825, 3.15, 0.525], width, height, focal, cy);
    if (top) nodes.push({ x: Math.round(top.x * 10) / 10, y: Math.round(top.y * 10) / 10, alpha: 1 });
  }

  // 배열 순서: 격자 → 안내선 → 일반 윤곽 → 핵심(글로우) 순으로 위에 오게
  const order: Record<LaserKind, number> = { grid: 0, guide: 1, edge: 2, core: 3 };
  segs.sort((a, b) => order[a.kind] - order[b.kind]);

  return { width, height, segs, nodes, scanTop: 0, scanBottom: height };
}
