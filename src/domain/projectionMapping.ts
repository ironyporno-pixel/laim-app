/**
 * 프로젝터 매핑(매드매퍼 보정 · 2대 엣지 블렌딩 · 가운데 정렬 코치) — 순수 TypeScript 계산 모듈
 *
 * React Native · Expo 의존이 없다. 화면(src/components/MappingTool.tsx)과 테스트(tests/projectionMapping.test.mjs)
 * 가 같은 계산을 그대로 쓴다.
 *
 *  1. 3×3 호모그래피 — 사진 위 4점(TL·TR·BR·BL) ↔ 프로젝터 출력(정규화 0..1 · 해상도 px) 좌표 변환
 *  2. SVG 마스크 — 흰색 폴리곤(투사 영역) + 검정 배경 (1920×1080 / 1280×720 / 3840×2160)
 *  3. MadMapper Quad 좌표 JSON · python-osc 참고 스크립트
 *  4. 2대 프로젝터 엣지 블렌딩 계산기 — 배치(가로·세로) · 겹침 5~35% · 감마 1.0~3.0 · 페이드 커브
 *  5. 「현장 상황 파악」 추천과 「가운데 정렬 코치」 증상별 진단 · 5단계 체크리스트 데이터
 */

import { buildLiveTokenVoicePayload } from './liveVoice.ts';

/* ─────────────────────────── 기본 기하 타입 ─────────────────────────── */

export type Pt = { x: number; y: number };
export type CornerKey = 'tl' | 'tr' | 'br' | 'bl';
/** 시계 방향(좌상 → 우상 → 우하 → 좌하). 호모그래피·폴리곤·MadMapper 핸들 순서의 기준 */
export const CORNER_KEYS: CornerKey[] = ['tl', 'tr', 'br', 'bl'];
export const CORNER_LABELS: Record<CornerKey, string> = { tl: 'TL', tr: 'TR', br: 'BR', bl: 'BL' };
export const CORNER_NAMES_KO: Record<CornerKey, string> = {
  tl: '좌상',
  tr: '우상',
  br: '우하',
  bl: '좌하',
};
/** 4점(좌상·우상·우하·좌하) — 정규화 좌표(0..1) 또는 픽셀 좌표를 모두 같은 모양으로 다룬다 */
export type Quad = Record<CornerKey, Pt>;
/** 3×3 행렬 (행 우선 row-major 9개) */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function round(v: number, digits = 4): number {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

/** 핀을 처음 놓았을 때의 기본 4점 (사진 가장자리에서 안쪽으로 8%) */
export function createDefaultQuad(): Quad {
  return {
    tl: { x: 0.08, y: 0.08 },
    tr: { x: 0.92, y: 0.08 },
    br: { x: 0.92, y: 0.92 },
    bl: { x: 0.08, y: 0.92 },
  };
}

/** 4점 전체를 0..1 안으로 자른다 (핀을 화면 밖으로 끌어도 좌표가 넘치지 않게) */
export function clampQuad(quad: Quad): Quad {
  const out = {} as Quad;
  for (const k of CORNER_KEYS) out[k] = { x: clamp01(quad[k].x), y: clamp01(quad[k].y) };
  return out;
}

/** 사진 픽셀 좌표 → 정규화(0..1) */
export function normalizeQuad(quad: Quad, width: number, height: number): Quad {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const out = {} as Quad;
  for (const k of CORNER_KEYS) out[k] = { x: clamp01(quad[k].x / w), y: clamp01(quad[k].y / h) };
  return out;
}

/** 정규화(0..1) → 출력 해상도 픽셀 좌표 (반올림) */
export function quadToPixels(quad: Quad, width: number, height: number): Quad {
  const out = {} as Quad;
  for (const k of CORNER_KEYS) {
    out[k] = {
      x: Math.round(clamp01(quad[k].x) * width),
      y: Math.round(clamp01(quad[k].y) * height),
    };
  }
  return out;
}

function shoelace(pts: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** 4점 폴리곤의 면적 (정규화 좌표 기준, 0..1) */
export function quadArea(quad: Quad): number {
  return Math.abs(shoelace(CORNER_KEYS.map((k) => quad[k])));
}

export type QuadHealth = {
  ok: boolean;
  area: number;
  convex: boolean;
  message: string | null;
};

/** 4점이 시계 방향 볼록 사각형인지 점검 — 핀을 꼬았을 때 안내 문구를 띄우기 위함 */
export function quadHealth(quad: Quad): QuadHealth {
  const pts = CORNER_KEYS.map((k) => quad[k]);
  const area = Math.abs(shoelace(pts));
  let convex = true;
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) {
      convex = false;
      break;
    }
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) {
      convex = false;
      break;
    }
  }
  let message: string | null = null;
  if (!convex) {
    message = '4점 순서가 뒤집혔거나 오목해요. TL(좌상) → TR(우상) → BR(우하) → BL(좌하) 순서로 다시 맞춰 주세요.';
  } else if (area < 0.02) {
    message = '4점이 너무 좁게 모여 있어요. 화면 네 모서리에 맞게 더 넓게 펼쳐 주세요.';
  }
  return { ok: message === null, area, convex, message };
}

/* ─────────────────────────── 3×3 호모그래피 ─────────────────────────── */

/** 가우스 소거법 — n×n 연립방정식. 특이행렬이면 null */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = m[pivot];
      m[pivot] = m[col];
      m[col] = tmp;
    }
    const pv = m[col][col];
    for (let c = col; c <= n; c += 1) m[col][c] /= pv;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const f = m[r][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c += 1) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row) => row[n]);
}

/**
 * 4점 대응(src[i] → dst[i])으로 3×3 호모그래피 H(h33 = 1)를 구한다.
 *   dst = (h11 x + h12 y + h13, h21 x + h22 y + h23) / (h31 x + h32 y + 1)
 * 대응점이 일직선으로 모여 해가 없으면 null.
 */
export function computeHomography(src: Pt[], dst: Pt[]): Mat3 | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear(a, b);
  if (!h || h.some((n) => !Number.isFinite(n))) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/** 호모그래피로 점 하나를 옮긴다 */
export function applyHomography(h: Mat3, p: Pt): Pt {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  const d = Math.abs(w) < 1e-12 ? (w < 0 ? -1e-12 : 1e-12) : w;
  return {
    x: (h[0] * p.x + h[1] * p.y + h[2]) / d,
    y: (h[3] * p.x + h[4] * p.y + h[5]) / d,
  };
}

/** 3×3 행렬의 역행렬 (det 가 0 에 가까우면 null) */
export function invertMat3(h: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, i, j] = h;
  const A = e * j - f * i;
  const B = -(d * j - f * g);
  const C = d * i - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [
    A * inv,
    (c * i - b * j) * inv,
    (b * f - c * e) * inv,
    B * inv,
    (a * j - c * g) * inv,
    (c * d - a * f) * inv,
    C * inv,
    (b * g - a * i) * inv,
    (a * e - b * d) * inv,
  ];
}

/** 단위 정사각형(0,0)(1,0)(1,1)(0,1) → Quad(TL·TR·BR·BL) 호모그래피 */
export function quadHomography(quad: Quad): Mat3 | null {
  const unit: Pt[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  return computeHomography(unit, CORNER_KEYS.map((k) => quad[k]));
}

/** 프로젝터 출력 정규화 좌표(0..1) → 사진 위 정규화 좌표 (Quad 가 펴진 사진 위치) */
export function projectorToPhoto(quad: Quad, p: Pt): Pt | null {
  const h = quadHomography(quad);
  if (!h) return null;
  return applyHomography(h, p);
}

/** 사진 위 정규화 좌표 → 프로젝터 출력 정규화 좌표 (호모그래피 역변환) */
export function photoToProjector(quad: Quad, p: Pt): Pt | null {
  const h = quadHomography(quad);
  if (!h) return null;
  const inv = invertMat3(h);
  if (!inv) return null;
  return applyHomography(inv, p);
}

/* ─────────────────────────── 출력 해상도 · SVG 마스크 ─────────────────────────── */

export type OutputResKey = '1080p' | '720p' | '4k';
export type OutputResolution = { key: OutputResKey; label: string; width: number; height: number };

/** 마스크 · 매핑 좌표의 기준 해상도 (프로젝터 기본 출력) */
export const OUTPUT_RESOLUTIONS: OutputResolution[] = [
  { key: '1080p', label: '1920×1080', width: 1920, height: 1080 },
  { key: '720p', label: '1280×720', width: 1280, height: 720 },
  { key: '4k', label: '3840×2160', width: 3840, height: 2160 },
];

export function resolutionByKey(key: OutputResKey): OutputResolution {
  return OUTPUT_RESOLUTIONS.find((r) => r.key === key) ?? OUTPUT_RESOLUTIONS[0];
}

/**
 * SVG 마스크 문자열 — 흰색 폴리곤 = 투사 영역, 검정 = 가림(마스킹).
 * 매드매퍼 Surface > Mask(또는 미디어)에 그대로 넣을 수 있는 순수 흑백 SVG.
 */
export function buildMaskSvg(quad: Quad, width: number, height: number, opts: { invert?: boolean } = {}): string {
  const px = quadToPixels(quad, width, height);
  const points = CORNER_KEYS.map((k) => `${px[k].x},${px[k].y}`).join(' ');
  const bg = opts.invert ? '#ffffff' : '#000000';
  const fg = opts.invert ? '#000000' : '#ffffff';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <!-- 라임(LAIM) 프로젝터 매핑 마스크 · ${opts.invert ? '검정=투사 영역' : '흰색=투사 영역'} · ${width}×${height} -->`,
    `  <rect x="0" y="0" width="${width}" height="${height}" fill="${bg}"/>`,
    `  <polygon points="${points}" fill="${fg}"/>`,
    `</svg>`,
  ].join('\n');
}

/* ─────────────────────────── JSON · OSC 스크립트 ─────────────────────────── */

export type MappingJsonInput = {
  /** 사진 위 4점 (정규화 0..1 · 좌상 원점) */
  quad: Quad;
  /** 마스크 · 좌표 기준 출력 해상도 */
  output: { width: number; height: number };
  /** 찍은 사진의 픽셀 크기 (있으면 photoPx 도 같이 적는다) */
  photo?: { width: number; height: number } | null;
  /** 매드매퍼 서피스 이름 (기본 'Quad 1') — OSC 주소에 그대로 들어간다 */
  surfaceName?: string;
  createdAt?: string;
};

export type MappingHandleJson = {
  index: number;
  corner: CornerKey;
  label: string;
  /** MadMapper 정규화 좌표 (x: 왼쪽 0 → 오른쪽 1, y: 아래 0 → 위 1 — MadMapper 는 y 축이 위로 증가) */
  x: number;
  y: number;
  /** 프로젝터 출력 픽셀 좌표 (좌상 원점, y 아래로) */
  px: [number, number];
  oscX: string;
  oscY: string;
};

export type MappingJson = {
  format: 'laim-mapping';
  version: 1;
  app: '라임 현장도구 · 매핑';
  createdAt: string;
  output: { width: number; height: number };
  photo: { width: number; height: number } | null;
  corners: Record<CornerKey, { norm: [number, number]; px: [number, number]; photoPx: [number, number] | null }>;
  /** 단위 정사각형 → Quad 호모그래피 (행 우선 3×3, h33 = 1) */
  homography: Mat3;
  madmapper: {
    surfaceName: string;
    handles: MappingHandleJson[];
    note: string;
  };
};

export function sanitizeSurfaceName(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed.length > 0 ? trimmed : 'Quad 1';
}

/** 매드매퍼 Quad 좌표 JSON — 정규화 · 픽셀 · MadMapper y-up 좌표 · OSC 주소를 함께 담는다 */
export function buildMappingJson(input: MappingJsonInput): MappingJson {
  const quad = clampQuad(input.quad);
  const { width, height } = input.output;
  const px = quadToPixels(quad, width, height);
  const photo = input.photo && input.photo.width > 0 && input.photo.height > 0 ? input.photo : null;
  const surfaceName = sanitizeSurfaceName(input.surfaceName);
  const h = quadHomography(quad) ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];

  const corners = {} as MappingJson['corners'];
  const handles: MappingHandleJson[] = [];
  CORNER_KEYS.forEach((k, index) => {
    const n = quad[k];
    const p = px[k];
    const photoPx: [number, number] | null = photo
      ? [Math.round(n.x * photo.width), Math.round(n.y * photo.height)]
      : null;
    corners[k] = { norm: [round(n.x), round(n.y)], px: [p.x, p.y], photoPx };
    handles.push({
      index,
      corner: k,
      label: `${CORNER_LABELS[k]} (${CORNER_NAMES_KO[k]})`,
      x: round(n.x, 4),
      // MadMapper 좌표계는 y 축이 위로 증가한다 → 위쪽이 1, 아래쪽이 0
      y: round(1 - n.y, 4),
      px: [p.x, p.y],
      oscX: `/surfaces/${surfaceName}/handles/${index}/x`,
      oscY: `/surfaces/${surfaceName}/handles/${index}/y`,
    });
  });

  return {
    format: 'laim-mapping',
    version: 1,
    app: '라임 현장도구 · 매핑',
    createdAt: input.createdAt ?? new Date().toISOString(),
    output: { width, height },
    photo: photo ? { width: photo.width, height: photo.height } : null,
    corners,
    homography: h.map((v) => round(v, 8)) as Mat3,
    madmapper: {
      surfaceName,
      handles,
      note: 'handles 의 x·y 는 MadMapper 정규화 좌표(0..1, y 축 위로 증가)입니다. 핸들 번호(0=TL, 1=TR, 2=BR, 3=BL)와 OSC 주소는 매드매퍼 버전·프로젝트에 따라 다를 수 있으니 매드매퍼에서 핸들을 우클릭 → Copy OSC address 로 먼저 확인하세요.',
    },
  };
}

export function buildMappingJsonText(input: MappingJsonInput): string {
  return JSON.stringify(buildMappingJson(input), null, 2);
}

/** python-osc 로 MadMapper Quad 핸들 좌표를 보내는 참고 스크립트 (복사해서 직접 실행) */
export function buildOscScript(input: MappingJsonInput): string {
  const json = buildMappingJson(input);
  const surfaceName = json.madmapper.surfaceName;
  const rows = json.madmapper.handles
    .map((hd) => `    (${hd.index}, ${hd.x.toFixed(4)}, ${hd.y.toFixed(4)}),  # ${CORNER_LABELS[hd.corner]} (${CORNER_NAMES_KO[hd.corner]})`)
    .join('\n');
  return [
    '# 라임(LAIM) 현장도구 · 매핑 → MadMapper OSC 참고 스크립트',
    '#  · 준비:  pip install python-osc',
    '#  · MadMapper > Preferences > OSC / MIDI 에서 Incoming port 확인 (기본 8000)',
    '#  · SURFACE 를 매드매퍼 서피스 이름과 똑같이 바꿔 주세요 (대소문자·공백까지).',
    '#  · 핸들 번호(0=TL, 1=TR, 2=BR, 3=BL)와 주소는 매드매퍼 버전·프로젝트마다 다를 수 있어요.',
    '#    매드매퍼에서 핸들 위젯을 우클릭 → "Copy OSC address" 로 주소를 먼저 확인해 주세요.',
    'from pythonosc.udp_client import SimpleUDPClient',
    '',
    'MM_IP = "127.0.0.1"',
    'MM_PORT = 8000',
    `SURFACE = "${surfaceName.replace(/"/g, '\\"')}"`,
    '',
    '# (index, x, y) — MadMapper 정규화 좌표 (x: 왼쪽 0 → 오른쪽 1, y: 아래 0 → 위 1)',
    `# 출력 ${json.output.width}×${json.output.height}px 기준 · Quad 좌표`,
    'HANDLES = [',
    rows,
    ']',
    '',
    '',
    'def main():',
    '    client = SimpleUDPClient(MM_IP, MM_PORT)',
    '    for index, x, y in HANDLES:',
    '        client.send_message(f"/surfaces/{SURFACE}/handles/{index}/x", float(x))',
    '        client.send_message(f"/surfaces/{SURFACE}/handles/{index}/y", float(y))',
    '    print(f"라임 매핑: 핸들 {len(HANDLES)}개를 {MM_IP}:{MM_PORT} 로 보냈어요.")',
    '',
    '',
    'if __name__ == "__main__":',
    '    main()',
    '',
  ].join('\n');
}

/* ─────────────────────────── 2대 프로젝터 엣지 블렌딩 ─────────────────────────── */

export type BlendArrangement = 'horizontal' | 'vertical';
export type BlendCurveKey = 'linear' | 'smoothstep' | 'cosine';

export const BLEND_OVERLAP_MIN = 5;
export const BLEND_OVERLAP_MAX = 35;
export const BLEND_GAMMA_MIN = 1.0;
export const BLEND_GAMMA_MAX = 3.0;
export const BLEND_DEFAULT_GAMMA = 2.2;
export const BLEND_DEFAULT_OVERLAP = 15;

export const BLEND_CURVES: { key: BlendCurveKey; label: string }[] = [
  { key: 'linear', label: '선형 (linear)' },
  { key: 'smoothstep', label: '부드럽게 (smoothstep)' },
  { key: 'cosine', label: '코사인 (cosine)' },
];

export type BlendSettings = {
  /** 가로 = 좌·우 배치 / 세로 = 상·하 배치 */
  arrangement: BlendArrangement;
  /** 프로젝터 1대 해상도 (px) */
  width: number;
  height: number;
  /** 겹침 폭 % (5~35) */
  overlapPercent: number;
  /** 프로젝터 감마 보정 지수 (1.0~3.0, 기본 2.2) */
  gamma: number;
  /** 페이드 커브 */
  curve: BlendCurveKey;
  /** 곡선 샘플 개수 (기본 21) */
  samples?: number;
};

export const DEFAULT_BLEND_SETTINGS: BlendSettings = {
  arrangement: 'horizontal',
  width: 1920,
  height: 1080,
  overlapPercent: BLEND_DEFAULT_OVERLAP,
  gamma: BLEND_DEFAULT_GAMMA,
  curve: 'linear',
  samples: 21,
};

/** 합친 전체 캔버스(소스) 안에서 프로젝터가 보여 주는 구간 — MadMapper 의 Input Rect / Input Crop */
export type BlendRect = { x: number; y: number; w: number; h: number };

export type BlendSample = {
  /** 겹침 구간 진행도 0(겹침 시작 · A 100%) → 1(겹침 끝 · B 100%) */
  t: number;
  /** A · B 프로젝터로 들어가는 마스크 신호 (0..1, 감마 보정 1/γ 반영) */
  aSignal: number;
  bSignal: number;
  /** 화면에서 보이는 실제 빛의 밝기 (신호^γ, 0..1) */
  aBrightness: number;
  bBrightness: number;
  /** 합산 밝기 = aBrightness + bBrightness (이상적으로 겹침 구간 전체에서 1) */
  sum: number;
};

export type BlendProjector = {
  name: 'A' | 'B';
  inputRect: BlendRect;
  /** 소프트 엣지가 걸리는 모서리 (A: 오른쪽/아래, B: 왼쪽/위) */
  blendSide: 'right' | 'left' | 'bottom' | 'top';
  /** 겹침 영역 (전체 캔버스 좌표) */
  blendRect: BlendRect;
};

export type EdgeBlendResult = {
  arrangement: BlendArrangement;
  width: number;
  height: number;
  overlapPercent: number;
  overlapPx: number;
  gamma: number;
  curve: BlendCurveKey;
  canvas: { width: number; height: number };
  projectorA: BlendProjector;
  projectorB: BlendProjector;
  samples: BlendSample[];
  /** 합산 밝기의 최소·최대 (1에 가까울수록 균일) */
  uniformity: { min: number; max: number };
};

/**
 * 페이드 커브 g(t) — 0 → 1 로 올라가는 B 쪽 몫. A 쪽 몫은 1 - g(t).
 *   linear      : t
 *   smoothstep  : 3t² - 2t³
 *   cosine      : (1 - cos(πt)) / 2
 */
export function blendCurveValue(curve: BlendCurveKey, t: number): number {
  const x = clamp01(t);
  if (curve === 'smoothstep') return x * x * (3 - 2 * x);
  if (curve === 'cosine') return (1 - Math.cos(Math.PI * x)) / 2;
  return x;
}

/**
 * 2대 프로젝터 엣지 블렌딩 계산.
 *
 *   가로 배치:  캔버스 W = 2·w - 겹침px,  H = h   (A 왼쪽 · B 오른쪽)
 *   세로 배치:  캔버스 W = w,  H = 2·h - 겹침px   (A 위 · B 아래)
 *
 *   겹침 구간에서 A 의 마스크 신호 = (1 - g(t))^(1/γ),  B = g(t)^(1/γ).
 *   프로젝터가 신호^γ 로 빛을 내면 화면의 빛 밝기는 (1 - g(t)) + g(t) = 1 로 일정해진다.
 *   (감마 보정 없이 신호를 그냥 선형으로 겹치면 가운데가 0.5^γ + 0.5^γ ≈ 0.44 로 어두워진다.)
 */
export function calculateEdgeBlend(settings: BlendSettings): EdgeBlendResult {
  const width = Math.max(1, Math.round(settings.width));
  const height = Math.max(1, Math.round(settings.height));
  const overlapPercent = clamp(settings.overlapPercent, BLEND_OVERLAP_MIN, BLEND_OVERLAP_MAX);
  const gamma = clamp(settings.gamma, BLEND_GAMMA_MIN, BLEND_GAMMA_MAX);
  const curve = settings.curve;
  const horizontal = settings.arrangement === 'horizontal';

  // 겹침 폭은 가로 배치면 가로 길이, 세로 배치면 세로 길이 기준
  const overlapPx = Math.max(1, Math.round(((horizontal ? width : height) * overlapPercent) / 100));

  let canvasW: number;
  let canvasH: number;
  let rectA: BlendRect;
  let rectB: BlendRect;
  let blendRect: BlendRect;

  if (horizontal) {
    canvasW = width * 2 - overlapPx;
    canvasH = height;
    rectA = { x: 0, y: 0, w: width, h: height };
    rectB = { x: canvasW - width, y: 0, w: width, h: height };
    blendRect = { x: width - overlapPx, y: 0, w: overlapPx, h: height };
  } else {
    canvasW = width;
    canvasH = height * 2 - overlapPx;
    rectA = { x: 0, y: 0, w: width, h: height };
    rectB = { x: 0, y: canvasH - height, w: width, h: height };
    blendRect = { x: 0, y: height - overlapPx, w: width, h: overlapPx };
  }

  const n = clamp(Math.round(settings.samples ?? 21), 2, 101);
  const samples: BlendSample[] = [];
  let min = Infinity;
  let max = -Infinity;
  const invGamma = 1 / gamma;
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    const g = blendCurveValue(curve, t);
    const rawA = 1 - g;
    const rawB = g;
    const aSignal = Math.pow(Math.max(0, rawA), invGamma);
    const bSignal = Math.pow(Math.max(0, rawB), invGamma);
    const aBrightness = Math.pow(aSignal, gamma);
    const bBrightness = Math.pow(bSignal, gamma);
    const sum = aBrightness + bBrightness;
    if (sum < min) min = sum;
    if (sum > max) max = sum;
    samples.push({ t, aSignal, bSignal, aBrightness, bBrightness, sum });
  }

  return {
    arrangement: settings.arrangement,
    width,
    height,
    overlapPercent,
    overlapPx,
    gamma,
    curve,
    canvas: { width: canvasW, height: canvasH },
    projectorA: {
      name: 'A',
      inputRect: rectA,
      blendSide: horizontal ? 'right' : 'bottom',
      blendRect,
    },
    projectorB: {
      name: 'B',
      inputRect: rectB,
      blendSide: horizontal ? 'left' : 'top',
      blendRect,
    },
    samples,
    uniformity: { min, max },
  };
}

export function formatBlendRect(r: BlendRect): string {
  return `x ${r.x} · y ${r.y} · w ${r.w} · h ${r.h}`;
}

export function blendSideLabel(side: BlendProjector['blendSide']): string {
  if (side === 'right') return '오른쪽';
  if (side === 'left') return '왼쪽';
  if (side === 'bottom') return '아래쪽';
  return '위쪽';
}

export function arrangementLabel(a: BlendArrangement): string {
  return a === 'horizontal' ? '가로 (좌·우)' : '세로 (상·하)';
}

export function curveLabel(c: BlendCurveKey): string {
  return BLEND_CURVES.find((it) => it.key === c)?.label ?? c;
}

/** 엣지 블렌딩 세팅을 공유용 텍스트로 정리 */
export function buildBlendShareText(settings: BlendSettings): string {
  const r = calculateEdgeBlend(settings);
  const mid = r.samples[Math.floor(r.samples.length / 2)];
  return [
    '[라임 매핑 · 2대 엣지 블렌딩]',
    `배치: ${arrangementLabel(r.arrangement)} · 해상도 ${r.width}×${r.height} · 겹침 ${r.overlapPercent}% (${r.overlapPx}px) · Gamma ${r.gamma.toFixed(1)} · 커브 ${curveLabel(r.curve)}`,
    `전체 캔버스: ${r.canvas.width}×${r.canvas.height}px`,
    `프로젝터 A Input Rect: ${formatBlendRect(r.projectorA.inputRect)}  (Soft Edge ${blendSideLabel(r.projectorA.blendSide)} ${r.overlapPx}px)`,
    `프로젝터 B Input Rect: ${formatBlendRect(r.projectorB.inputRect)}  (Soft Edge ${blendSideLabel(r.projectorB.blendSide)} ${r.overlapPx}px)`,
    `겹침 구간(캔버스 좌표): ${formatBlendRect(r.projectorA.blendRect)}`,
    `겹침 가운데 마스크 신호: A ${mid.aSignal.toFixed(3)} · B ${mid.bSignal.toFixed(3)} → 합산 밝기 ${mid.sum.toFixed(3)}`,
    '※ 매드매퍼: A·B Quad 를 함께 선택 → Soft Edge 체크 → Auto Setup → Power(Gamma) 와 Width(겹침 px) 를 위 값에 맞춤',
  ].join('\n');
}

/* ─────────────────────────── 「가운데 정렬 코치」 데이터 ─────────────────────────── */

export type AlignmentSymptomId =
  | 'tilted-seam'
  | 'height-gap'
  | 'double-grid'
  | 'bowed-center'
  | 'hot-center'
  | 'dark-band';

export type AlignmentSymptom = {
  id: AlignmentSymptomId;
  /** 증상 카드 제목 */
  title: string;
  /** 언제 보이는 모양인지 */
  looks: string;
  /** 원인 */
  cause: string;
  /** 다이어그램에서 강조할 B 의 코너들 (빈 배열이면 영역 강조) */
  targetCorners: CornerKey[];
  /** 다이어그램에서 강조할 영역 */
  highlight: 'corners' | 'overlap' | 'mesh';
  /** 어느 코너/설정을 미는지 한 줄 요약 */
  where: string;
  /** 정확한 매드매퍼 해결법 순서 */
  steps: string[];
  /** 감마 등 설정 힌트 */
  gammaHint?: string;
};

export const ALIGNMENT_SYMPTOMS: AlignmentSymptom[] = [
  {
    id: 'tilted-seam',
    title: '가운데 세로선이 사선(기울어짐)',
    looks: '가운데에서 A와 B의 격자 세로선이 한 줄로 안 겹치고 위아래로 어긋나 비스듬해 보여요.',
    cause: 'B의 왼쪽 세로선(Quad의 TL–BL)이 수직에서 벗어났어요. A까지 같이 움직이면 기준이 없어져요.',
    targetCorners: ['tl', 'bl'],
    highlight: 'corners',
    where: 'B의 TL(상좌)·BL(하좌) 중 기울어진 반대쪽으로 미세 이동 · A는 고정',
    steps: [
      'B를 선택하고 Quad 핸들의 TL(상좌)과 BL(하좌)만 봐요 — A의 4점은 고정해요.',
      '세로선 윗부분이 오른쪽으로 기울면 B의 TL을 왼쪽으로, 왼쪽으로 기울면 TL을 오른쪽으로 1~2px씩 밀어요.',
      '아랫부분도 같은 요령으로 — 기울어진 방향의 반대로 B의 BL을 1~2px 밀어요.',
      'TL·BL을 번갈아 조금씩 옮겨 가운데 세로선이 A와 정확히 한 줄이 될 때까지 반복해요.',
    ],
  },
  {
    id: 'height-gap',
    title: '두 그림이 위아래로 어긋남(높이 차)',
    looks: '가운데 겹침 구간에서 가로선 높이가 A와 B가 서로 달라 두 줄로 보여요.',
    cause: '두 프로젝터의 실제 높이·기울기·렌즈 쉬프트 차이 또는 B Quad 의 상하 위치가 어긋난 것.',
    targetCorners: ['tl', 'tr', 'bl', 'br'],
    highlight: 'corners',
    where: '물리 높이·렌즈 쉬프트 확인 후 B의 상·하 두 점을 같은 px만큼 위/아래로',
    steps: [
      '두 프로젝터의 렌즈 높이(삼각대·브래킷)와 수평을 맞추고, 렌즈 쉬프트(Shift)는 수직 중간값으로 놓아요.',
      'A·B에 같은 격자 카드를 띄워 가운데 겹침 구간의 가로선 높이를 비교해요.',
      'B가 A보다 높으면 B의 상단 두 점(TL·TR)과 하단 두 점(BL·BR)을 모두 같은 px만큼 아래로 내려요. (낮으면 위로)',
      '2~4px씩만 옮기고, A 고정 상태에서 가운데 가로선이 한 줄로 포개지는지 확인해요.',
    ],
  },
  {
    id: 'double-grid',
    title: '가운데 격자가 두 줄로 겹침(스케일/폭 불일치)',
    looks: '가운데 겹침 구간에서 세로 격자 칸이 두 개로 보이거나 A와 B의 격자 칸 폭이 달라요.',
    cause: '투사 거리(화면 크기) 차이로 스케일이 다르거나, 실제 겹침 폭과 Input Crop(겹침 px)이 안 맞아요.',
    targetCorners: ['tr', 'br'],
    highlight: 'corners',
    where: '겹침 폭(Overlap px)·투사 거리 확인 → B의 Input Crop과 TR/BR 폭 조절',
    steps: [
      '「② 엣지 블렌딩」 탭에서 계산한 겹침 px(예: 15% = 288px)을 확인해요.',
      '두 프로젝터의 투사 거리가 다르면 가까운 쪽 그림이 커요 — 거리/줌을 맞춰 A와 B의 격자 한 칸 크기를 먼저 같게 해요.',
      '매드매퍼에서 B를 선택 → Input(UV)의 왼쪽을 겹침 폭만큼 잘라요(Input Crop — 겹침 비율과 같은 비율).',
      'B의 오른쪽 두 점(TR·BR)을 좌우로 같은 px만큼 밀어 가운데 격자 칸 수를 A와 딱 맞춰요. (한쪽만 밀면 기울어져요)',
    ],
  },
  {
    id: 'bowed-center',
    title: '가운데가 볼록/오목하게 휨',
    looks: '선은 맞는데 가운데 겹침 구간만 안쪽으로 오목하거나 바깥으로 볼록하게 휘어 보여요.',
    cause: 'Quad(4점)만으로는 휜 벽면·렌즈 왜곡을 펼 수 없어요.',
    targetCorners: [],
    highlight: 'mesh',
    where: 'Quad 대신 Mesh Warping(2×2 이상)으로 전환하고 가운데 제어점만 당기기',
    steps: [
      '매드매퍼 Surface Inspector에서 B(문제 쪽)의 Warping을 Mesh Warping으로 바꿔요 — 2×2 이상, 곡면은 3×3 이상.',
      '가장자리 4모서리 점은 그대로 두고, 겹침 구간의 가운데 제어점만 휘어진 반대 방향으로 조금씩 당겨요.',
      'A는 건드리지 말고 B의 가운데 점만 움직여 A의 직선과 겹쳐지게 해요.',
      '평평한 벽인데도 휜다면 렌즈 왜곡일 수 있어요 — 투사 거리를 조금 멀리 두고 초점을 다시 맞춰 봐요.',
    ],
  },
  {
    id: 'hot-center',
    title: '선은 맞는데 가운데만 하얗게 뜸',
    looks: '기하 보정은 끝났는데 겹침 구간만 주변보다 밝은 하얀 띠(핫스팟)로 보여요.',
    cause: 'Soft Edge 가 꺼져 있거나, Gamma 가 낮거나, Soft Edge 폭이 실제 겹침보다 좁아요.',
    targetCorners: [],
    highlight: 'overlap',
    where: '매드매퍼 Edge Blending Gamma를 2.2로 올리고 Soft Edge 폭 재확인',
    steps: [
      'A·B 두 Quad 를 함께 선택 → Surface Inspector 의 Soft Edge 체크 → Auto Setup 을 눌러요.',
      '겹침 쪽(가로면 A의 오른쪽·B의 왼쪽) Soft Edge Width 가 「② 엣지 블렌딩」의 겹침 px과 같은지 확인해요.',
      '각 Quad 의 Soft Edge Power(Gamma)를 2.2부터 시작해 올려요 — 그래도 하얗면 2.4~2.6까지.',
      '여전히 밝으면 실제 겹침 폭보다 Width 가 좁은지 확인하고 Width 를 조금 넓혀요.',
    ],
    gammaHint: 'Gamma 2.2 → 2.4~2.6 (하얗게 뜰수록 올림)',
  },
  {
    id: 'dark-band',
    title: '선은 맞는데 가운데가 어두운 띠',
    looks: '겹침 구간만 주변보다 어둡게 꺼진 띠로 보여요.',
    cause: 'Gamma 가 너무 높아 과보정됐거나, 겹침 영역의 Input/Output 이 실제와 안 맞거나, 두 대 밝기 차이.',
    targetCorners: [],
    highlight: 'overlap',
    where: 'Gamma를 1.8~2.0으로 낮추거나 겹침 영역 Input/Output 일치 확인',
    steps: [
      'A·B의 Soft Edge Power(Gamma)를 1.8~2.0으로 낮춰 봐요.',
      'A의 오른쪽 Input Rect 와 B의 왼쪽 Input Rect 가 실제 겹침 폭(겹침 px)과 정확히 같은지 확인해요.',
      'Soft Edge Width 가 겹침 px보다 넓으면 가운데가 어두워져요 — Width 를 겹침 px에 맞춰 줄여요.',
      '두 프로젝터의 밝기(램프 수명·레이저 밝기·브라이트니스 설정)가 다르면 어두운 쪽 밝기를 올려 맞춰요.',
    ],
    gammaHint: 'Gamma 2.2 → 1.8~2.0 (어두울수록 낮춤)',
  },
];

export type AlignmentStep = {
  id: string;
  no: number;
  title: string;
  detail: string;
  tip: string;
};

/** 가운데 정렬 5단계 — 위에서부터 순서대로 따라 한다 */
export const ALIGNMENT_STEPS: AlignmentStep[] = [
  {
    id: 'soft-off',
    no: 1,
    title: 'Soft Edge 끄기',
    detail: 'A·B 두 Quad 를 각각 선택해 Soft Edge 체크를 해제해요. 가운데 겹침 구간이 또렷하게 보여야 어디가 틀어졌는지 알 수 있어요.',
    tip: 'Auto Setup 으로 켜 둔 Soft Edge 도 일단 해제.',
  },
  {
    id: 'physical',
    no: 2,
    title: '두 대 높이·거리·수평 맞추기',
    detail: '물리 먼저! 두 프로젝터 렌즈 높이와 수평(수평계·레이저 레벨), 투사 거리를 같게 맞추고 렌즈 쉬프트는 중간값에서 시작해요. 같은 격자 카드를 쏴서 두 그림 크기를 같게 해요.',
    tip: '단차가 크면 소프트웨어로는 다 못 메워요.',
  },
  {
    id: 'lock-a',
    no: 3,
    title: 'A 고정 + 격자 켜기',
    detail: 'A 를 기준으로 잠그고 A·B 에 같은 격자(캘리브레이션 카드) 미디어를 할당해요. 이제부터 A 의 4점은 절대 움직이지 않아요.',
    tip: '매드매퍼에서 A 는 선택만 해 두고 B 만 손대는 습관.',
  },
  {
    id: 'align-b',
    no: 4,
    title: 'B만 조절해 가운데 세로·수평선 일치',
    detail: 'B 의 Quad 4점만 1~2px씩 미세 이동해요. 겹침 구간에서 A 와 B 의 세로 격자선·가로 격자선이 한 줄로 포개지게 맞춰요.',
    tip: '세로선은 TL·BL 좌우로, 가로선은 TL·TR / BL·BR 상하로.',
  },
  {
    id: 'blend-on',
    no: 5,
    title: '마지막에 Soft Edge + Gamma 2.2 켜기',
    detail: 'A·B 를 함께 선택 → Soft Edge 체크 → Auto Setup → 겹침 쪽 Width 를 겹침 px과 같게, Power(Gamma) 는 2.2부터 시작해요. 가운데가 하얗면 2.4~2.6으로 올리고, 어두우면 1.8~2.0으로 낮춰요.',
    tip: '밝기 문제는 위 증상 카드 「하얗게 뜸 / 어두운 띠」 참고.',
  },
];

/* ─────────────────────────── 「현장 상황 파악」 추천 ─────────────────────────── */

export type ProjectorSetup = 'one' | 'two-h' | 'two-v';
export type WallType = 'flat' | 'corner' | 'curved';
export type CurrentState = 'fresh' | 'center' | 'brightness';

export type MappingSituation = {
  projectors: ProjectorSetup | null;
  wall: WallType | null;
  state: CurrentState | null;
};

export const EMPTY_SITUATION: MappingSituation = { projectors: null, wall: null, state: null };

export type MappingSubTabKey = 'fix' | 'blend' | 'coach' | 'guide';

export type SituationPlan = {
  /** 가장 먼저 열어 볼 서브 탭 */
  tab: MappingSubTabKey;
  headline: string;
  /** 1단계부터 따라 하는 추천 순서 */
  steps: string[];
  /** 지금 상황에서 특히 조심할 점 */
  warnings: string[];
};

export const SITUATION_OPTIONS: {
  key: keyof MappingSituation;
  label: string;
  items: { value: string; label: string; hint?: string }[];
}[] = [
  {
    key: 'projectors',
    label: '프로젝터 대수',
    items: [
      { value: 'one', label: '1대' },
      { value: 'two-h', label: '2대 가로' },
      { value: 'two-v', label: '2대 세로' },
    ],
  },
  {
    key: 'wall',
    label: '벽면 형태',
    items: [
      { value: 'flat', label: '평면' },
      { value: 'corner', label: '모서리·기둥' },
      { value: 'curved', label: '곡면' },
    ],
  },
  {
    key: 'state',
    label: '현재 상태',
    items: [
      { value: 'fresh', label: '처음 세팅' },
      { value: 'center', label: '가운데 각도·선 안 맞음' },
      { value: 'brightness', label: '가운데 밝기 이상' },
    ],
  },
];

export function isSituationComplete(s: MappingSituation): boolean {
  return !!(s.projectors && s.wall && s.state);
}

/** 현장 상황 선택값 → 먼저 볼 서브 탭 + 추천 가이드 */
export function buildSituationPlan(s: MappingSituation): SituationPlan | null {
  if (!s.projectors || !s.wall || !s.state) return null;
  const warnings: string[] = [];
  if (s.wall === 'curved') {
    warnings.push('곡면 벽은 Quad(4점)로 펴지지 않아요 — 매드매퍼에서 Mesh Warping(2×2 이상)을 먼저 켜 두세요.');
  }
  if (s.wall === 'corner') {
    warnings.push('모서리·기둥이 끼면 두 대를 이어 붙이기보다 1대 + 내부 마스크(Internal Mask)가 훨씬 깔끔해요.');
  }
  if (s.state === 'brightness' && s.projectors !== 'one') {
    warnings.push('선(기하)이 다 맞은 뒤에 밝기를 손대야 해요 — 밝기부터 만지면 정렬이 다시 틀어져요.');
  }

  if (s.projectors === 'one') {
    const steps = [
      '「④ 패턴·가이드」에서 4모서리 패턴을 전체화면으로 쏴요.',
      '「① 보정·4점」에서 화면을 폰 카메라로 정면에 가깝게 찍어요.',
      '사진 위 4개 핀(TL·TR·BR·BL)을 실제 화면 네 모서리에 맞춰 끌어요.',
      'SVG 마스크 · Quad 좌표 JSON · OSC 스크립트를 매드매퍼에 적용해요.',
    ];
    if (s.state === 'center') {
      steps.splice(2, 0, '기울어짐은 「③ 가운데 정렬」의 「가운데 세로선이 사선」 카드를 참고해요.');
    }
    if (s.state === 'brightness') {
      steps.push('밝기 차이는 프로젝터 자체의 밝기·감마 설정에서 먼저 맞춰요 (1대는 엣지 블렌딩 없음).');
    }
    return {
      tab: 'fix',
      headline: '1대 프로젝터 · 4점 보정부터',
      steps,
      warnings,
    };
  }

  const horizontal = s.projectors === 'two-h';
  const arrangementText = horizontal ? '2대 가로(좌·우)' : '2대 세로(상·하)';

  if (s.state === 'center') {
    return {
      tab: 'coach',
      headline: `${arrangementText} · 가운데 정렬부터 — A 고정, B만 조정`,
      steps: [
        '「③ 가운데 정렬」에서 지금 보이는 증상 카드를 먼저 눌러 어느 코너를 밀지 확인해요.',
        '같은 탭의 다이어그램으로 B의 TL·TR·BR·BL 위치를 눈에 익혀요.',
        '체크리스트 1~4단계 순서대로: Soft Edge 끄기 → 높이·거리·수평 → A 고정 + 격자 → B만 미세 조정.',
        '선이 다 맞으면 5단계: Soft Edge 를 켜고 「② 엣지 블렌딩」에서 구한 겹침 px·Gamma 2.2 를 넣어요.',
      ],
      warnings,
    };
  }

  if (s.state === 'brightness') {
    return {
      tab: 'blend',
      headline: `${arrangementText} · 엣지 블렌딩 겹침·감마부터 점검`,
      steps: [
        `「② 엣지 블렌딩」에서 배치(${horizontal ? '가로' : '세로'})·해상도·겹침 %·Gamma 를 실제와 맞춰요.`,
        '계산된 겹침 px을 매드매퍼 Soft Edge Width 에 그대로 넣어요.',
        '가운데가 하얗게 뜨면 Gamma 를 2.2 → 2.4~2.6으로, 어두운 띠면 1.8~2.0으로 맞춰 봐요.',
        '그래도 안 되면 「③ 가운데 정렬」의 「하얗게 뜸 / 어두운 띠」 증상 카드를 따라 해요.',
      ],
      warnings,
    };
  }

  // status === 'fresh'
  return {
    tab: 'guide',
    headline: `${arrangementText} · 처음 세팅 — 패턴 쏘기부터`,
    steps: [
      '「④ 패턴·가이드」에서 4모서리+십자선 패턴을 화면에 띄워요.',
      '「③ 가운데 정렬」 체크리스트 1~4단계: Soft Edge 끄기 → 높이·거리·수평 → A 고정 + 격자 → B만 조정해 가운데 선 맞추기.',
      '「② 엣지 블렌딩」에서 겹침 %·Gamma 2.2 로 겹침 px을 구해 매드매퍼 Soft Edge Width·Power 에 넣어요.',
      '마지막으로 체크리스트 5단계 — Soft Edge + Gamma 2.2 를 켜고 가운데 밝기를 확인해요.',
    ],
    warnings,
  };
}

/* ─────────────────────────── AI 카메라 진단 · 음성 코치 (POST /api/mapping/diagnose) ─────────────────────────── */

/** 라임 웹(claim-web)의 AI 매핑 진단 엔드포인트 — Gemini Vision(gemini-3.5-flash-lite) */
export const DIAGNOSE_ENDPOINT = 'https://laim.co.kr/api/mapping/diagnose';
/** 진단 요청 대기 시간 (ms) */
export const DIAGNOSE_TIMEOUT_MS = 30_000;
/** 업로드 전 사진 긴 변 최대 px · JPEG 품질 (보통 100~300KB) */
export const DIAGNOSE_PHOTO_MAX_SIDE = 1280;
export const DIAGNOSE_PHOTO_QUALITY = 0.75;
/** 서버가 받는 base64 문자 수 상한 — 6MB */
export const DIAGNOSE_MAX_BASE64_CHARS = 6 * 1024 * 1024;

export type DiagnoseStatus = 'aligned' | 'needs_adjust' | 'retake';
export type DiagnoseMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type DiagnoseStep = { target: string; action: string; reason: string };

export const DIAGNOSE_STATUS_LABELS: Record<DiagnoseStatus, string> = {
  aligned: '정렬 완료',
  needs_adjust: '조정 필요',
  retake: '다시 찍기',
};

/** 서버(context)로 보내는 현장 정보 — 보낼 수 있는 값만 담는다 */
export type DiagnoseContext = {
  /** '1' | '2h' | '2v' (1대 / 2대 가로 / 2대 세로) */
  projectors?: '1' | '2h' | '2v';
  wallType?: WallType;
  symptom?: string;
  overlapPct?: number;
  gamma?: number;
  note?: string;
};

export type DiagnoseRequest = {
  imageBase64: string;
  mimeType: DiagnoseMime;
  context?: DiagnoseContext;
};

export type DiagnoseResult = {
  status: DiagnoseStatus;
  summary: string;
  speech: string;
  steps: DiagnoseStep[];
  blendTip: string;
  model?: string;
  latencyMs?: number;
  /** 선택 필드 — 서버가 보내 줄 때만 있다 (2대 컬러 매칭 체크) */
  colorCheck?: DiagnoseColorCheck;
  /** 선택 필드 — 프로젝터 자체 설정 체크리스트 */
  projectorSettings?: DiagnoseProjectorSetting[];
  /** 선택 필드 — 마지막 미세조정 한 줄 */
  fineTune?: string;
  /** 선택 필드 — AI가 사람에게 되묻는 질문 + 답변 선택지 (2~4개) */
  question?: DiagnoseQuestion;
};

/** AI가 사람에게 묻는 한 줄 질문과 선택지 — 답을 고르면 context.note 에 담아 바로 재진단 */
export type DiagnoseQuestion = { text: string; options: string[] };

/** 사진 진단 context.note 최대 길이 (buildDiagnoseContext 와 같은 값) */
export const DIAGNOSE_NOTE_MAX = 300;

/** 2대 엣지 블렌딩 컬러 매칭 — 항목별 짧은 안내 (서버 선택 필드) */
export type DiagnoseColorCheck = {
  brightness: string;
  colorTemp: string;
  rgbAdjust: string;
  contrast: string;
};

/** 프로젝터 자체 설정 체크 — 항목 + 확인할 내용 (서버 선택 필드) */
export type DiagnoseProjectorSetting = { item: string; check: string }; 

/** 진단 실패를 화면·음성 안내용 한국어 문구와 함께 던진다 */
export class MappingDiagnoseError extends Error {
  /** HTTP 상태 (네트워크 실패 · 타임아웃은 0) */
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'MappingDiagnoseError';
    this.status = status;
    this.code = code;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * 앱의 현장 상황 + 엣지 블렌딩 세팅 → 서버 context.
 *   projectors: one → '1' · two-h → '2h' · two-v → '2v'
 *   overlapPct 는 0~60, gamma 는 1~3.2 로 자르고, symptom ≤200자 · note ≤300자
 */
export function buildDiagnoseContext(
  situation: MappingSituation,
  blend: { overlapPercent: number; gamma: number },
  extra?: { symptom?: string | null; note?: string | null },
): DiagnoseContext {
  const ctx: DiagnoseContext = {};
  if (situation.projectors === 'one') ctx.projectors = '1';
  else if (situation.projectors === 'two-h') ctx.projectors = '2h';
  else if (situation.projectors === 'two-v') ctx.projectors = '2v';
  if (situation.wall) ctx.wallType = situation.wall;
  const ov = Number(blend.overlapPercent);
  if (Number.isFinite(ov)) ctx.overlapPct = Math.round(clamp(ov, 0, 60) * 10) / 10;
  const gm = Number(blend.gamma);
  if (Number.isFinite(gm)) ctx.gamma = Math.round(clamp(gm, 1, 3.2) * 100) / 100;
  const symptom = (extra?.symptom ?? '').trim().slice(0, 200);
  if (symptom) ctx.symptom = symptom;
  const note = (extra?.note ?? '').trim().slice(0, DIAGNOSE_NOTE_MAX);
  if (note) ctx.note = note;
  return ctx;
}

/** data URL 이 아니면 `data:<mime>;base64,` 를 붙여 서버가 바로 읽게 한다 */
export function buildDiagnoseRequest(input: {
  imageBase64: string;
  mimeType?: DiagnoseMime;
  context?: DiagnoseContext;
}): DiagnoseRequest {
  const mimeType: DiagnoseMime = input.mimeType ?? 'image/jpeg';
  const raw = (input.imageBase64 ?? '').trim();
  const imageBase64 = /^data:/i.test(raw) ? raw : `data:${mimeType};base64,${raw}`;
  const req: DiagnoseRequest = { imageBase64, mimeType };
  if (input.context) req.context = input.context;
  return req;
}

/** 사진 긴 변이 maxSide 보다 크면 줄이는 resize 액션 (expo-image-manipulator). 이미 작으면 null */
export type PhotoResizeAction = { resize: { width: number } } | { resize: { height: number } } | null;

export function photoResizeAction(width: number, height: number, maxSide = DIAGNOSE_PHOTO_MAX_SIDE): PhotoResizeAction {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const limit = Math.max(1, Math.round(maxSide));
  if (Math.max(w, h) <= limit) return null;
  return w >= h ? { resize: { width: limit } } : { resize: { height: limit } };
}

/** HTTP 상태 · 서버 code → 현장에서 바로 읽을 수 있는 한국어 안내 문구 */
export function mappingDiagnoseErrorMessage(status: number, code?: string, serverMessage?: string): string {
  if (status === 400) return '사진 정보를 읽지 못했어요. 사진을 다시 골라 주세요.';
  if (status === 413) return '사진이 너무 커요. 조금 더 작게 줄여서 다시 보내 주세요.';
  if (status === 429) return '진단 요청이 너무 잦아요. 10분쯤 뒤에 다시 시도해 주세요.';
  if (status === 503) return 'AI 진단이 아직 준비 중이에요. 잠시 후 다시 시도해 주세요.';
  if (status === 502) {
    switch (code) {
      case 'ai_timeout':
        return 'AI 진단이 시간 안에 끝나지 않았어요. 잠시 후 다시 시도해 주세요.';
      case 'ai_rate_limited':
        return 'AI 사용량이 잠시 한도에 닿았어요. 잠시 후 다시 시도해 주세요.';
      case 'ai_blocked':
        return '이 사진은 AI가 진단할 수 없는 내용으로 판단했어요. 다른 사진으로 다시 시도해 주세요.';
      case 'ai_unreachable':
        return 'AI 진단 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
      case 'ai_invalid_response':
        return 'AI 응답을 해석하지 못했어요. 다시 시도해 주세요.';
      case 'ai_failed':
        return 'AI 진단 요청을 처리하지 못했어요. 사진 형식을 확인해 주세요.';
      default:
        return 'AI 진단 서비스가 잠시 응답하지 않아요. 잠시 후 다시 시도해 주세요.';
    }
  }
  if (status === 0) {
    if (code === 'timeout') return '진단이 30초 안에 끝나지 않았어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
    return '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.';
  }
  const server = (serverMessage ?? '').trim();
  if (server && status >= 400 && status < 500) return server;
  return `진단을 처리하지 못했어요 (${status}). 잠시 후 다시 시도해 주세요.`;
}

/** 서버 응답(200 JSON) → DiagnoseResult. status 가 이상하면 needs_adjust 로, 빈 summary·speech 면 오류 */
export function parseDiagnoseResponse(raw: unknown): DiagnoseResult {
  const rec = asRecord(raw);
  if (!rec || rec.ok !== true) {
    throw new MappingDiagnoseError(502, 'ai_invalid_response', mappingDiagnoseErrorMessage(502, 'ai_invalid_response'));
  }
  const status: DiagnoseStatus =
    rec.status === 'aligned' || rec.status === 'needs_adjust' || rec.status === 'retake' ? rec.status : 'needs_adjust';
  const rawSteps = Array.isArray(rec.steps) ? rec.steps : [];
  const steps: DiagnoseStep[] = rawSteps
    .map((s) => asRecord(s))
    .filter((s): s is Record<string, unknown> => !!s)
    .map((s) => ({ target: cleanText(s.target, 80), action: cleanText(s.action, 120), reason: cleanText(s.reason, 160) }))
    .filter((s) => s.target || s.action)
    .slice(0, 3);
  const summary = cleanText(rec.summary, 120);
  const speech = cleanText(rec.speech, 500);
  const blendTip = cleanText(rec.blendTip, 240);
  if (!summary && !speech) {
    throw new MappingDiagnoseError(502, 'ai_invalid_response', mappingDiagnoseErrorMessage(502, 'ai_invalid_response'));
  }
  const model = typeof rec.model === 'string' && rec.model.trim() ? rec.model.trim() : undefined;
  const latencyMs =
    typeof rec.latencyMs === 'number' && Number.isFinite(rec.latencyMs) && rec.latencyMs >= 0 ? rec.latencyMs : undefined;
  const colorCheck = parseColorCheck(rec.colorCheck);
  const projectorSettings = parseProjectorSettings(rec.projectorSettings);
  const fineTune = cleanText(rec.fineTune, 300).trim();
  const question = parseDiagnoseQuestion(rec.question);
  return {
    status,
    summary: summary || speech,
    speech: speech || summary,
    steps,
    blendTip,
    model,
    latencyMs,
    ...(colorCheck ? { colorCheck } : {}),
    ...(projectorSettings.length > 0 ? { projectorSettings } : {}),
    ...(fineTune ? { fineTune } : {}),
    ...(question ? { question } : {}),
  };
}

/** 선택 필드 question — { text, options(문자열, 2~4개) } 를 안전하게 정리 */
function parseDiagnoseQuestion(raw: unknown): DiagnoseQuestion | undefined {
  const rec = asRecord(raw);
  if (!rec) return undefined;
  const text = cleanText(rec.text, 240).replace(/\s+/g, ' ');
  const options = Array.isArray(rec.options)
    ? rec.options
        .map((o) => (typeof o === 'string' ? o.trim().slice(0, 60) : ''))
        .filter((o, i, arr) => !!o && arr.indexOf(o) === i)
        .slice(0, 4)
    : [];
  if (!text && options.length === 0) return undefined;
  return { text, options };
}

/**
 * AI 질문에 고른 답변을 context.note 에 친어 붙인다 — 「질문: … / 답변: …」
 * 여러 번 묻고 답해도 note 를 300자 이하로 유지하려고 오래된 답변부터 버린다.
 */
export function appendAnswerNote(previous: string | null | undefined, questionText: string, answer: string): string {
  const q = (questionText ?? '').replace(/\s+/g, ' ').trim();
  const a = (answer ?? '').replace(/\s+/g, ' ').trim();
  if (!a) return (previous ?? '').trim();
  const entry = q ? `질문: ${q} / 답변: ${a}` : `답변: ${a}`;
  const prev = (previous ?? '').trim();
  const list = prev ? prev.split(' | ') : [];
  list.push(entry);
  while (list.length > 1 && list.join(' | ').length > DIAGNOSE_NOTE_MAX) list.shift();
  const out = list.join(' | ');
  return out.length > DIAGNOSE_NOTE_MAX ? out.slice(out.length - DIAGNOSE_NOTE_MAX) : out;
}

/** 선택 필드 colorCheck — 있는 항목만 문자열로 정리, 비어 있으면 undefined */
function parseColorCheck(raw: unknown): DiagnoseColorCheck | undefined {
  const rec = asRecord(raw);
  if (!rec) return undefined;
  const out: DiagnoseColorCheck = {
    brightness: cleanText(rec.brightness, 120),
    colorTemp: cleanText(rec.colorTemp, 120),
    rgbAdjust: cleanText(rec.rgbAdjust, 120),
    contrast: cleanText(rec.contrast, 120),
  };
  return out.brightness || out.colorTemp || out.rgbAdjust || out.contrast ? out : undefined;
}

/** 선택 필드 projectorSettings — { item, check } 목록 정리 (최대 8개) */
function parseProjectorSettings(raw: unknown): DiagnoseProjectorSetting[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => asRecord(s))
    .filter((s): s is Record<string, unknown> => !!s)
    .map((s) => ({ item: cleanText(s.item, 80), check: cleanText(s.check, 200) }))
    .filter((s) => s.item || s.check)
    .slice(0, 8);
}

/** 선택 필드(컬러 매칭 · 프로젝터 설정 · 미세조정)가 하나라도 있는지 */
export function hasDiagnoseExtras(r: DiagnoseResult | null | undefined): boolean {
  if (!r) return false;
  return !!(r.colorCheck || (r.projectorSettings && r.projectorSettings.length > 0) || r.fineTune);
}

type DiagnoseFetchResponse = { ok: boolean; status: number; text: () => Promise<string> };
type DiagnoseFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<DiagnoseFetchResponse>;

/**
 * 사진(압축한 data URL) + 현장 context 를 라임 AI 매핑 진단 API 로 보내고 결과를 받는다.
 *  · 실패는 전부 MappingDiagnoseError(한국어 message) 로 던진다
 *  · 30초 타임아웃 · 네이티브 RN 과 Node 테스트 모두에서 fetch 를 주입해 검증 가능
 */
export async function diagnoseMappingPhoto(
  input: { imageBase64: string; mimeType?: DiagnoseMime; context?: DiagnoseContext },
  options?: { endpoint?: string; timeoutMs?: number; fetchImpl?: DiagnoseFetch },
): Promise<DiagnoseResult> {
  const endpoint = options?.endpoint ?? DIAGNOSE_ENDPOINT;
  const timeoutMs = options?.timeoutMs ?? DIAGNOSE_TIMEOUT_MS;
  const fetchImpl = options?.fetchImpl ?? (typeof fetch !== 'undefined' ? (fetch as unknown as DiagnoseFetch) : null);
  if (!fetchImpl) {
    throw new MappingDiagnoseError(0, 'network_error', mappingDiagnoseErrorMessage(0, 'network_error'));
  }
  const payload = buildDiagnoseRequest(input);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller?.signal,
    });
    const text = await res.text().catch(() => '');
    let body: Record<string, unknown> | null = null;
    try {
      body = text ? asRecord(JSON.parse(text)) : null;
    } catch {
      body = null;
    }
    if (!res.ok || !body || body.ok !== true) {
      const code = typeof body?.code === 'string' ? body.code : res.ok ? 'ai_invalid_response' : `http_${res.status}`;
      const serverMsg = typeof body?.error === 'string' ? body.error : undefined;
      const status = res.ok ? 502 : res.status;
      throw new MappingDiagnoseError(status, code, mappingDiagnoseErrorMessage(status, code, serverMsg));
    }
    return parseDiagnoseResponse(body);
  } catch (err) {
    if (err instanceof MappingDiagnoseError) throw err;
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new MappingDiagnoseError(0, 'timeout', mappingDiagnoseErrorMessage(0, 'timeout'));
    }
    throw new MappingDiagnoseError(0, 'network_error', mappingDiagnoseErrorMessage(0, 'network_error'));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ─────────────────────────── 실시간 카메라 코칭 (셔터 없이 자동 프레임 진단) ─────────────────────────── */

/** 실시간 자동 코칭은 세션 횟수 제한 없이 이어 간다 (나오기 · 일시정지 · 정렬 완료까지) */
/** API·네트워크 오류가 이만큼 연속되면 무한 오류 루프를 막기 위해 자동 일시정지 */
export const LIVE_COACH_ERROR_PAUSE_STREAK = 3;
export const LIVE_COACH_ERROR_PAUSE_MESSAGE = '네트워크 응답이 3번 연속 실패해 잠시 멈췄어요';
/** 음성이 꺼져 있을 때 이전 응답 후 다음 프레임까지 간격 */
export const LIVE_COACH_MIN_INTERVAL_MS = 4000;
/** 음성 재생이 끝난 뒤 다음 프레임까지 간격 */
export const LIVE_COACH_AFTER_SPEECH_MS = 1500;
/** 음성 onDone 이 오지 않을 때를 대비한 안전 타이머 여유 */
export const LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS = 4000;
/** 진단 실패 후 재시도 간격 */
export const LIVE_COACH_ERROR_RETRY_MS = 8000;
/** 실시간 프레임 긴 변 최대 px · JPEG 품질 (일반 진단보다 작고 빠르게) */
export const LIVE_COACH_FRAME_MAX_SIDE = 1024;
export const LIVE_COACH_FRAME_QUALITY = 0.45;
/** status 가 aligned 로 나오면 말하고 자동으로 일시정지 */
export const LIVE_COACH_ALIGNED_MESSAGE = '완벽하게 맞았어요! 이제 Soft Edge를 켜셔도 됩니다.';

/** 한국어 TTS 대략 재생 시간(ms) — 글자당 190ms + 600ms (음성 onDone 안전 타이머용). rate 가 느리면 비례해 길어진다 */
export function estimateSpeechMs(text: string | null | undefined, rate: number = DEFAULT_VOICE_SETTINGS.rate): number {
  const len = (text ?? '').trim().length;
  if (len === 0) return 0;
  const r = typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? clamp(rate, VOICE_RATE_MIN, VOICE_RATE_MAX) : DEFAULT_VOICE_SETTINGS.rate;
  return Math.round(600 + len * 190 * (DEFAULT_VOICE_SETTINGS.rate / r));
}

/** 다음 실시간 프레임까지 기다릴 시간 — 음성 중이면 예상 재생 + 4초, 아니면 4초 */
export function liveCoachNextDelayMs(
  speechText: string | null | undefined,
  voiceOn: boolean,
  rate: number = DEFAULT_VOICE_SETTINGS.rate,
): number {
  if (!voiceOn || !speechText) return LIVE_COACH_MIN_INTERVAL_MS;
  return estimateSpeechMs(speechText, rate) + LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS;
}

export type LiveCoachNextStep = 'continue' | 'pause_aligned';

/** 진단 결과 뒤에 무엇을 할지 — 거의 맞으면 일시정지, 아니면 횟수 제한 없이 계속 */
export function liveCoachStepAfterResult(status: DiagnoseStatus): LiveCoachNextStep {
  return status === 'aligned' ? 'pause_aligned' : 'continue';
}

/** API·네트워크 오류가 연속 N회인지 — 그만큼 실패하면 자동 일시정지한다 */
export function shouldPauseLiveCoachForErrors(consecutiveErrors: number): boolean {
  return consecutiveErrors >= LIVE_COACH_ERROR_PAUSE_STREAK;
}

/* ─────────────────────────── 한국어 목소리 설정 (expo-speech · 기기 내장 TTS) ─────────────────────────── */

/**
 * 매핑 코치 음성 설정 — AsyncStorage(laim:mapping:v1)에 함께 저장한다.
 * 새 네이티브 모듈 없이 이미 설치된 expo-speech 만 쓴다 (빌드 19·20 모두 OTA 호환).
 */
export type MappingVoiceSettings = {
  /** expo-speech Voice 의 identifier — null 이면 기기 기본 한국어 목소리 */
  voiceIdentifier: string | null;
  /** 말하기 속도 — 1.0 이 보통 (기본 0.98) */
  rate: number;
  /** 목소리 높낮이 — 1.0 이 보통, 낮을수록 굵고 높을수록 밝다 */
  pitch: number;
};

export const VOICE_RATE_MIN = 0.5;
export const VOICE_RATE_MAX = 2.0;
export const VOICE_PITCH_MIN = 0.5;
export const VOICE_PITCH_MAX = 2.0;

export const DEFAULT_VOICE_SETTINGS: MappingVoiceSettings = { voiceIdentifier: null, rate: 0.98, pitch: 1.0 };

/** 말하기 속도 선택 칩 */
export const VOICE_RATE_OPTIONS: { value: number; label: string }[] = [
  { value: 0.8, label: '느리게' },
  { value: 0.9, label: '차분히' },
  { value: 0.98, label: '기본' },
  { value: 1.1, label: '빠르게' },
  { value: 1.25, label: '빠르게+' },
];

/** 목소리 높낮이 선택 칩 */
export const VOICE_PITCH_OPTIONS: { value: number; label: string }[] = [
  { value: 0.85, label: '낮게' },
  { value: 1.0, label: '기본' },
  { value: 1.15, label: '밝게' },
];

/** 「이 목소리로 들어보기」 미리 듣기 문장 */
export const VOICE_PREVIEW_TEXT =
  '프로젝터 A는 고정하고, 오른쪽 프로젝터 B의 상단 왼쪽 코너를 조금 내려 주세요.';

/** 기기 음성 목록의 한국어 목소리 (expo-speech Voice 와 같은 모양) */
export type KoreanVoice = {
  identifier: string;
  name: string;
  language: string;
  quality?: string | null;
};

/** 잘못된 저장값 · 너무 큰 값도 안전하게 기본값으로 되돌린다 */
export function sanitizeVoiceSettings(raw: unknown): MappingVoiceSettings {
  if (raw === null || raw === undefined) return { ...DEFAULT_VOICE_SETTINGS };
  const rec = asRecord(raw);
  if (!rec) return { ...DEFAULT_VOICE_SETTINGS };
  const rateNum = typeof rec.rate === 'number' && Number.isFinite(rec.rate) ? rec.rate : DEFAULT_VOICE_SETTINGS.rate;
  const pitchNum = typeof rec.pitch === 'number' && Number.isFinite(rec.pitch) ? rec.pitch : DEFAULT_VOICE_SETTINGS.pitch;
  const rate = Math.round(clamp(rateNum, VOICE_RATE_MIN, VOICE_RATE_MAX) * 100) / 100;
  const pitch = Math.round(clamp(pitchNum, VOICE_PITCH_MIN, VOICE_PITCH_MAX) * 100) / 100;
  const voiceIdentifier =
    typeof rec.voiceIdentifier === 'string' && rec.voiceIdentifier.trim()
      ? rec.voiceIdentifier.trim().slice(0, 240)
      : null;
  return { voiceIdentifier, rate, pitch };
}

/** 기기 음성 목록에서 한국어(ko-KR · ko_KR · ko)만 골라 고음질(Enhanced) → 이름순으로 정렬 */
export function pickKoreanVoices(voices: unknown): KoreanVoice[] {
  if (!Array.isArray(voices)) return [];
  const seen = new Set<string>();
  const out: KoreanVoice[] = [];
  for (const v of voices) {
    const rec = asRecord(v);
    if (!rec) continue;
    const identifier = typeof rec.identifier === 'string' ? rec.identifier.trim() : '';
    const language = typeof rec.language === 'string' ? rec.language.trim() : '';
    if (!identifier || !/^ko([-_]|$)/i.test(language)) continue;
    const key = identifier.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      identifier,
      name: (typeof rec.name === 'string' && rec.name.trim()) || identifier,
      language,
      quality: typeof rec.quality === 'string' ? rec.quality : null,
    });
  }
  const rank = (q: string | null | undefined) => (q && /enhanced|premium/i.test(q) ? 0 : 1);
  out.sort((a, b) => rank(a.quality) - rank(b.quality) || a.name.localeCompare(b.name, 'ko'));
  return out;
}

/** 목소리 품질 표시 — Enhanced 는 「고음질」 */
export function voiceQualityLabel(quality: string | null | undefined): string {
  return quality && /enhanced|premium/i.test(quality) ? '고음질' : '기본';
}

/** 저장된 목소리 identifier 가 이 기기에 없으면 null(기본 목소리)로 되돌린다 */
export function resolveVoiceIdentifier(
  voiceIdentifier: string | null | undefined,
  voices: KoreanVoice[],
): string | null {
  if (!voiceIdentifier) return null;
  return voices.some((v) => v.identifier === voiceIdentifier) ? voiceIdentifier : null;
}

/** expo-speech Speech.speak() 에 넘길 옵션 — language 외에는 저장된 설정 그대로 */
export function buildSpeechOptions(
  settings: MappingVoiceSettings,
  callbacks?: { onDone?: () => void; onError?: () => void },
): { language: string; rate: number; pitch: number; voice?: string; onDone?: () => void; onError?: () => void } {
  const s = sanitizeVoiceSettings(settings);
  const opts: { language: string; rate: number; pitch: number; voice?: string; onDone?: () => void; onError?: () => void } = {
    language: 'ko-KR',
    rate: s.rate,
    pitch: s.pitch,
  };
  if (s.voiceIdentifier) opts.voice = s.voiceIdentifier;
  if (callbacks?.onDone) opts.onDone = callbacks.onDone;
  if (callbacks?.onError) opts.onError = callbacks.onError;
  return opts;
}

/** 설정 요약 한 줄 — 「한국어 · 속도 0.98 · 높낮이 기본」 */
export function voiceSettingsSummary(settings: MappingVoiceSettings): string {
  const s = sanitizeVoiceSettings(settings);
  const rateOpt = VOICE_RATE_OPTIONS.find((o) => Math.abs(o.value - s.rate) < 0.005);
  const pitchOpt = VOICE_PITCH_OPTIONS.find((o) => Math.abs(o.value - s.pitch) < 0.005);
  const rateTxt = rateOpt ? `${rateOpt.label} ${s.rate.toFixed(2)}` : s.rate.toFixed(2);
  const pitchTxt = pitchOpt ? pitchOpt.label : s.pitch.toFixed(2);
  return `한국어 · 속도 ${rateTxt} · 높낮이 ${pitchTxt}`;
}

/* ─────────────────────────── 실시간 양방향 음성 코치용 임시 토큰 (POST /api/mapping/live-token) ─────────────────────────── */

/** 라임 웹의 Gemini Live 임시 토큰 엔드포인트 — 15분짜리 일회용 토큰 발급 (GEMINI_API_KEY 는 앱에 오지 않는다) */
export const LIVE_TOKEN_ENDPOINT = 'https://laim.co.kr/api/mapping/live-token';
/** 토큰 발급 요청 대기 시간 (ms) — 서버가 Gemini 를 부르므로 20초 */
export const LIVE_TOKEN_TIMEOUT_MS = 20_000;
/** Gemini Live WebSocket 주소 (서버 응답에 wsUrl 이 없을 때 쓰는 기본값) */
export const LIVE_WS_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';

export type MappingLiveToken = {
  token: string;
  wsUrl: string;
  model: string;
  expireTime: string;
  newSessionExpireTime: string;
  expiresInSec: number;
  newSessionExpiresInSec: number;
  systemInstruction?: string;
  /** 토큰에 잠긴 AI 코치 목소리 ID (서버가 실제로 적용한 값) */
  voice?: string;
  setupLocked: boolean;
  latencyMs?: number;
};

/** HTTP 상태 · 서버 code → 현장에서 바로 읽을 수 있는 한국어 안내 문구 */
export function mappingLiveTokenErrorMessage(status: number, code?: string, serverMessage?: string): string {
  if (status === 400) return '현장 정보를 읽지 못했어요. 다시 시도해 주세요.';
  if (status === 405) return '실시간 코치 요청 형식이 맞지 않았어요. 잠시 후 다시 시도해 주세요.';
  if (status === 413) return '요청 내용이 너무 커요. 조금 줄여서 다시 시도해 주세요.';
  if (status === 429) return '실시간 코치 토큰 요청이 너무 잦아요. 10분쯤 뒤에 다시 시도해 주세요.';
  if (status === 503) return '실시간 코치가 아직 준비 중이에요. 잠시 후 다시 시도해 주세요.';
  if (status === 502) {
    switch (code) {
      case 'gemini_timeout':
        return '실시간 코치 토큰 발급이 시간 안에 끝나지 않았어요. 잠시 후 다시 시도해 주세요.';
      case 'gemini_unreachable':
        return '실시간 코치 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
      case 'gemini_invalid_response':
        return '실시간 코치 응답을 해석하지 못했어요. 다시 시도해 주세요.';
      case 'gemini_failed':
      default:
        return '실시간 코치 토큰을 발급하지 못했어요. 잠시 후 다시 시도해 주세요.';
    }
  }
  if (status === 0) {
    if (code === 'timeout') return '토큰 요청이 20초 안에 끝나지 않았어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
    return '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.';
  }
  const server = (serverMessage ?? '').trim();
  if (server && status >= 400 && status < 500) return server;
  return `실시간 코치 토큰을 받지 못했어요 (${status}). 잠시 후 다시 시도해 주세요.`;
}

/** 서버 응답(200 JSON) → MappingLiveToken. 토큰이 없거나 auth_tokens/ 로 시작하지 않으면 오류 */
export function parseLiveTokenResponse(raw: unknown): MappingLiveToken {
  const rec = asRecord(raw);
  const token = typeof rec?.token === 'string' ? rec.token.trim() : '';
  if (!rec || rec.ok !== true || !token.startsWith('auth_tokens/')) {
    throw new MappingDiagnoseError(
      502,
      'gemini_invalid_response',
      mappingLiveTokenErrorMessage(502, 'gemini_invalid_response'),
    );
  }
  const wsUrl = typeof rec.wsUrl === 'string' && rec.wsUrl.trim() ? rec.wsUrl.trim() : LIVE_WS_URL;
  const model = typeof rec.model === 'string' && rec.model.trim() ? rec.model.trim() : 'models/gemini-live-1';
  const num = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
  const out: MappingLiveToken = {
    token,
    wsUrl,
    model,
    expireTime: cleanText(rec.expireTime, 40),
    newSessionExpireTime: cleanText(rec.newSessionExpireTime, 40),
    expiresInSec: num(rec.expiresInSec, 900),
    newSessionExpiresInSec: num(rec.newSessionExpiresInSec, 120),
    setupLocked: rec.setupLocked !== false,
  };
  if (typeof rec.systemInstruction === 'string' && rec.systemInstruction.trim()) {
    out.systemInstruction = rec.systemInstruction;
  }
  if (typeof rec.voice === 'string' && rec.voice.trim()) {
    out.voice = rec.voice.trim();
  }
  if (typeof rec.latencyMs === 'number' && Number.isFinite(rec.latencyMs) && rec.latencyMs >= 0) {
    out.latencyMs = rec.latencyMs;
  }
  return out;
}

/** 토큰 + wsUrl → Gemini Live WebSocket 주소 (`?access_token=...`) */
export function buildLiveWebSocketUrl(token: string, wsUrl: string = LIVE_WS_URL): string {
  const base = (wsUrl || LIVE_WS_URL).trim();
  return `${base}${base.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`;
}

/**
 * 실시간 양방향 음성 코치(Gemini Live)용 15분짜리 일회용 토큰을 받아 온다.
 *  · context(선택)는 진단 API 와 같은 현장 정보 — 토큰에 코치 지시문이 잠긴다
 *  · options.voice(선택)는 AI 코치 목소리 ID — 서버가 토큰의 speechConfig 에 넣어 잠근다(토큰 setup 이 잠겨 있으므로
 *    클라이언트 setup 으로는 목소리를 바꿀 수 없다). 빈 문자열 · 미지원 값이면 voice 를 아예 보내지 않는다(기본 목소리)
 *  · 실패는 전부 MappingDiagnoseError(한국어 message) 로 던진다
 *  · 20초 타임아웃 · fetch 주입으로 Node 테스트에서 검증 가능
 */
export async function requestMappingLiveToken(
  context?: DiagnoseContext | null,
  options?: { endpoint?: string; timeoutMs?: number; fetchImpl?: DiagnoseFetch; voice?: string | null },
): Promise<MappingLiveToken> {
  const endpoint = options?.endpoint ?? LIVE_TOKEN_ENDPOINT;
  const timeoutMs = options?.timeoutMs ?? LIVE_TOKEN_TIMEOUT_MS;
  const fetchImpl = options?.fetchImpl ?? (typeof fetch !== 'undefined' ? (fetch as unknown as DiagnoseFetch) : null);
  if (!fetchImpl) {
    throw new MappingDiagnoseError(0, 'network_error', mappingLiveTokenErrorMessage(0, 'network_error'));
  }
  const payload: Record<string, unknown> = {
    ...(context ? { context } : {}),
    ...buildLiveTokenVoicePayload(options?.voice),
  };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller?.signal,
    });
    const text = await res.text().catch(() => '');
    let body: Record<string, unknown> | null = null;
    try {
      body = text ? asRecord(JSON.parse(text)) : null;
    } catch {
      body = null;
    }
    if (!res.ok || !body || body.ok !== true) {
      const code = typeof body?.code === 'string' ? body.code : res.ok ? 'gemini_invalid_response' : `http_${res.status}`;
      const serverMsg = typeof body?.error === 'string' ? body.error : undefined;
      const status = res.ok ? 502 : res.status;
      throw new MappingDiagnoseError(status, code, mappingLiveTokenErrorMessage(status, code, serverMsg));
    }
    return parseLiveTokenResponse(body);
  } catch (err) {
    if (err instanceof MappingDiagnoseError) throw err;
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new MappingDiagnoseError(0, 'timeout', mappingLiveTokenErrorMessage(0, 'timeout'));
    }
    throw new MappingDiagnoseError(0, 'network_error', mappingLiveTokenErrorMessage(0, 'network_error'));
  } finally {
    if (timer) clearTimeout(timer);
  }
}
