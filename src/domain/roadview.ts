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
 *   · 월드: 오른손 · +Y 위 · 카메라 자세 m 은 열 우선 4×4 — 열0·1·2 가 카메라 X(오른쪽)·Y(위)·Z(뒤)축.
 *     카메라는 −Z 를 본다. 세로로 세워 저장된 프레임(가로 = 카메라 +X, 위 = 카메라 +Y)을 전제한다.
 *     카메라 공간의 점 (Xc,Yc,Zc) · 깊이 d=−Zc 는 저장된 프레임의 정규 좌표
 *        u = 0.5 + (fy/원본짧은변)·(Xc/d)      v = 0.5 − (fx/원본긴변)·(Yc/d)
 *     에 찍힌다 (fx≈fy, 원본은 가로 1920×1440 버퍼 — tourSweep 의 sweepFrameGeometry 와 같은 규약).
 *   · 파노라마(equirect): 가로 x = 방위 θ(가운데 0° = 정면 h, + = 오른쪽, 왼쪽 끝 −180°·오른쪽 끝 +180°),
 *     세로 y = 고도 φ(+위, −90~+90°). 가운데 정면 0° 는 tourStore·Pannellum 뷰어 규약과 같다.
 *        dir(θ,φ) = cosφ·(cosθ·h + sinθ·r) + sinφ·(0,1,0),   r = (−h_z, 0, h_x)
 *   · 화살표 yawDeg: 파노라마 정면(0°) 기준 오른쪽 + 각도 — tourStore.TourLink 와 같은 규약.
 */

import { normalizeYaw } from './tourStore.ts';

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
  /** 이 칸에서 처음 찍힌 프레임 번호 — 걷기 순서 정렬에 쓴다 */
  firstFrame: number;
  frames: WalkFramePose[];
};

export type ClusterOptions = {
  cellM?: number;
  minFrames?: number;
  maxSpots?: number;
  maxFramesPerSpot?: number;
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
 * 프레임 위치(px,pz)를 2m 칸으로 묶어 지점 목록을 만든다.
 *  · 프레임이 ROADVIEW_MIN_SPOT_FRAMES 장 미만인 칸은 버린다 (걸어 지나가며 한두 장 찍힌 칸)
 *  · 지점 순서 = 그 칸에서 처음 프레임이 찍힌 순서(걷기 순서) · 이름 「지점 1」…
 *  · 지점당 프레임이 너무 많으면 고루 솎는다 (ROADVIEW_MAX_FRAMES_PER_SPOT)
 */
export function clusterWalkSpots(poses: WalkFramePose[], opts?: ClusterOptions): WalkSpotCluster[] {
  const cellM = opts?.cellM && opts.cellM > 0 ? opts.cellM : ROADVIEW_CELL_M;
  const minFrames = opts?.minFrames && opts.minFrames > 0 ? opts.minFrames : ROADVIEW_MIN_SPOT_FRAMES;
  const maxSpots = opts?.maxSpots && opts.maxSpots > 0 ? opts.maxSpots : ROADVIEW_MAX_SPOTS;
  const maxPerSpot = opts?.maxFramesPerSpot && opts.maxFramesPerSpot > 0 ? opts.maxFramesPerSpot : ROADVIEW_MAX_FRAMES_PER_SPOT;
  const list = Array.isArray(poses) ? [...poses].sort((a, b) => a.i - b.i) : [];
  const cells = new Map<string, WalkFramePose[]>();
  for (const p of list) {
    const key = `${Math.floor(p.px / cellM)},${Math.floor(p.pz / cellM)}`;
    const arr = cells.get(key);
    if (arr) arr.push(p);
    else cells.set(key, [p]);
  }
  const clusters: WalkSpotCluster[] = [];
  for (const frames of cells.values()) {
    if (frames.length < minFrames) continue;
    const ordered = [...frames].sort((a, b) => a.i - b.i);
    const cx = ordered.reduce((s, f) => s + f.px, 0) / ordered.length;
    const cz = ordered.reduce((s, f) => s + f.pz, 0) / ordered.length;
    clusters.push({
      seq: 0,
      name: '',
      cx: Math.round(cx * 1000) / 1000,
      cz: Math.round(cz * 1000) / 1000,
      firstFrame: ordered[0].i,
      frames: sampleEvenly(ordered, maxPerSpot),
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
  /** 저장 프레임의 정규 좌표에 쓰는 탄젠트 값 (u = 0.5 + ax·Xc/d, v = 0.5 − ay·Yc/d) */
  ax: number;
  ay: number;
};

export type RoadviewSpotPlan = {
  seq: number;
  name: string;
  cx: number;
  cz: number;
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
};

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
 * 지점 묶음 → 파노라마 계획(정면 방향·프레임·탄젠트) 과 이웃 지점 자동 화살표.
 *  · 정면(파노라마 가운데 0°) = 다음 지점 쪽 — 마지막 지점은 들어온 방향 그대로 (걸어가던 방향을 바라본 채 선다)
 *  · 화살표: 걷기 순서로 이웃한 (k → k+1) 양방향 — 각 지점의 정면 기준 yaw(걸어간 방향 ≈ 0°, 돌아가는 방향 ≈ 180°)
 *  · 지점이 하나뿐이면 정면은 가운데 프레임이 보던 수평 방향, 화살표는 없다
 */
export function planRoadview(
  clusters: WalkSpotCluster[],
): { spots: RoadviewSpotPlan[]; links: RoadviewLinkPlan[] } {
  const list = Array.isArray(clusters) ? [...clusters].sort((a, b) => a.seq - b.seq) : [];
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
    return { seq: c.seq, name: c.name, cx: c.cx, cz: c.cz, hx, hz, frames };
  });

  const links: RoadviewLinkPlan[] = [];
  for (let k = 0; k + 1 < spots.length; k += 1) {
    const a = spots[k];
    const b = spots[k + 1];
    const dx = b.cx - a.cx;
    const dz = b.cz - a.cz;
    links.push({ from: a.seq, to: b.seq, yawDeg: panYawFromHeading(a.hx, a.hz, dx, dz), label: b.name });
    links.push({ from: b.seq, to: a.seq, yawDeg: panYawFromHeading(b.hx, b.hz, -dx, -dz), label: a.name });
  }
  return { spots, links };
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
 *    각 프레임이 덮는 각도 창만 훑고, 결과 픽셀마다 「카메라 정면에 가장 가까운 프레임」(깊이 d 최대)을 고른다.
 *  · 프레임 밝기는 가운데 띠 평균을 중앙값에 맞춘다(0.85~1.2배) — 프레임 사이 노출 차이 완화
 *  · 프레임이 하나도 안 덮은 픽셀(천장·바닥 구멍 등)은 같은 세로줄의 가까운 색을 위·아래로 늘여 채운다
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
    src.push({ data: id.data, sw: sw, sh: sh, rot: r, ax: fd.ax, ay: fd.ay, gain: 1,
      lum: n > 0 ? sum / n : 1, fx: fwd[0], fy: fwd[1], fz: fwd[2],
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
  var best = new Float32Array(N);
  var out = new Uint8ClampedArray(N * 4);
  var cosT = new Float32Array(W), sinT = new Float32Array(W);
  // 가운데(x=W/2)가 정면(θ=0) — 왼쪽 끝 −180°, 오른쪽 끝 +180° (Pannellum·tourStore 뷰어 규약과 같다)
  for (x = 0; x < W; x++){
    var th = ((x + 0.5) / W - 0.5) * 2 * Math.PI;
    cosT[x] = Math.cos(th); sinT[x] = Math.sin(th);
  }
  for (k = 0; k < src.length; k++){
    var f = src[k];
    var data = f.data, sw = f.sw, sh = f.sh, rot = f.rot;
    var halfT = Math.min(Math.PI * 0.5, Math.atan(0.5 / Math.max(0.05, f.ax)) * 1.3 + 0.1);
    var halfP = Math.min(Math.PI * 0.5, Math.atan(0.5 / Math.max(0.05, f.ay)) * 1.3 + 0.1);
    var yLo = Math.floor(((0.5 - (f.phiF + halfP) / Math.PI)) * H);
    var yHi = Math.ceil(((0.5 - (f.phiF - halfP) / Math.PI)) * H);
    if (yLo < 0) yLo = 0;
    if (yHi > H) yHi = H;
    for (y = yLo; y < yHi; y++){
      var phi = (0.5 - (y + 0.5) / H) * Math.PI;
      var cph = Math.cos(phi), sph = Math.sin(phi);
      var dT = Math.min(Math.PI, halfT / Math.max(0.15, cph));
      var xLo = Math.floor((((f.thetaF - dT) / (2 * Math.PI)) + 0.5) * W);
      var xHi = Math.ceil((((f.thetaF + dT) / (2 * Math.PI)) + 0.5) * W);
      if (xHi - xLo >= W){ xLo = 0; xHi = W; }
      for (x = xLo; x < xHi; x++){
        var xi = x % W;
        if (xi < 0) xi += W;
        var ct = cosT[xi], st = sinT[xi];
        var dx = cph * (ct * hx + st * rx);
        var dy = sph;
        var dz = cph * (ct * hz + st * rz);
        // 카메라 좌표: vc = R^T · dir
        var vx = rot[0] * dx + rot[1] * dy + rot[2] * dz;
        var vy = rot[3] * dx + rot[4] * dy + rot[5] * dz;
        var vz = rot[6] * dx + rot[7] * dy + rot[8] * dz;
        var d = -vz;
        if (d <= 0.02) continue;
        var u = (0.5 + f.ax * vx / d) * sw;
        var v = (0.5 - f.ay * vy / d) * sh;
        if (u < 0 || u > sw - 1 || v < 0 || v > sh - 1) continue;
        var idx = y * W + xi;
        if (d <= best[idx]) continue;
        best[idx] = d;
        var ux = u | 0, vx0 = v | 0;
        var ux1 = ux + 1 < sw ? ux + 1 : ux;
        var vy1 = vx0 + 1 < sh ? vx0 + 1 : vx0;
        var fu = u - ux, fv = v - vx0;
        var p00 = (vx0 * sw + ux) * 4, p10 = (vx0 * sw + ux1) * 4;
        var p01 = (vy1 * sw + ux) * 4, p11 = (vy1 * sw + ux1) * 4;
        var w00 = (1 - fu) * (1 - fv), w10 = fu * (1 - fv), w01 = (1 - fu) * fv, w11 = fu * fv;
        var o = idx * 4, gain = f.gain;
        out[o] = (data[p00] * w00 + data[p10] * w10 + data[p01] * w01 + data[p11] * w11) * gain;
        out[o + 1] = (data[p00 + 1] * w00 + data[p10 + 1] * w10 + data[p01 + 1] * w01 + data[p11 + 1] * w11) * gain;
        out[o + 2] = (data[p00 + 2] * w00 + data[p10 + 2] * w10 + data[p01 + 2] * w01 + data[p11 + 2] * w11) * gain;
        out[o + 3] = 255;
      }
    }
    post({ type: 'progress', phase: 'render', done: k + 1, total: src.length });
  }
  // 빈 픽셀(위·아래 구멍) — 같은 세로줄의 가까운 색을 위로·아래로 늘여 채운다
  for (x = 0; x < W; x++){
    var have = false;
    for (y = 0; y < H; y++){
      var ii = (y * W + x) * 4;
      if (best[y * W + x] > 0){ have = true; }
      else if (have){
        var pa = ((y - 1) * W + x) * 4;
        out[ii] = out[pa]; out[ii + 1] = out[pa + 1]; out[ii + 2] = out[pa + 2]; out[ii + 3] = 255;
      }
    }
    have = false;
    for (y = H - 1; y >= 0; y--){
      var jj = (y * W + x) * 4;
      if (best[y * W + x] > 0){ have = true; }
      else if (have){
        var pb = ((y + 1) * W + x) * 4;
        out[jj] = out[pb]; out[jj + 1] = out[pb + 1]; out[jj + 2] = out[pb + 2]; out[jj + 3] = 255;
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
