// 실행: node --experimental-strip-types --test tests/roadview.test.mjs
// 자동 로드뷰(src/domain/roadview.ts) 순수 함수 단위 테스트
//  · path.json 해석 · 2m 칸 지점 묶기 · 정면/자동 화살표 · WebView 스티칭 스크립트(합성 프레임 → equirect)
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import {
  ROADVIEW_MIN_SPOT_FRAMES,
  ROADVIEW_STITCH_SCRIPT,
  buildRoadviewStitchHtml,
  clusterWalkSpots,
  panYawFromHeading,
  parseWalkPath,
  planRoadview,
} from '../src/domain/roadview.ts';

const INTR = [1560, 0, 0, 0, 1560, 0, 960, 720, 1]; // ARKit 1920×1440 · 초점 1560px

/**
 * 카메라 자세 열(9개) — 수평 방위 heading(도, 0=북(−Z) · 시계방향)과 위로 든 각 pitch(도).
 *  정면 f = (sin h·cos p, sin p, −cos h·cos p) · 오른쪽 r = (cos h, 0, sin h) · 뒤 c2 = −f · 위 c1 = c2 × r
 */
function rotFor(headingDeg = 0, pitchDeg = 0) {
  const h = (headingDeg * Math.PI) / 180;
  const p = (pitchDeg * Math.PI) / 180;
  const f = [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
  const r = [Math.cos(h), 0, Math.sin(h)];
  const c2 = [-f[0], -f[1], -f[2]];
  const c1 = [
    c2[1] * r[2] - c2[2] * r[1],
    c2[2] * r[0] - c2[0] * r[2],
    c2[0] * r[1] - c2[1] * r[0],
  ];
  return [r[0], r[1], r[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]];
}

function makePose(over = {}) {
  const rot = over.rot ?? rotFor(over.heading ?? 0, over.pitch ?? 0);
  const m = [
    rot[0], rot[1], rot[2], 0,
    rot[3], rot[4], rot[5], 0,
    rot[6], rot[7], rot[8], 0,
    over.px ?? 0, over.py ?? 0, over.pz ?? 0, 1,
  ];
  return {
    i: over.i ?? 1,
    px: over.px ?? 0,
    py: over.py ?? 0,
    pz: over.pz ?? 0,
    m,
    intrinsics: INTR,
    imageWidth: 1920,
    imageHeight: 1440,
    yaw: over.yaw ?? 0,
    capture: over.capture ?? 'turn',
  };
}

/* ── 1. path.json 해석 ── */

test('path.json 해석 — AR 프레임 자세를 번호 순으로 읽고 cameraOnly·깨진 값은 뺀다', () => {
  const arr = {
    poses: [
      makePose({ i: 3, px: 1, pz: -2 }),
      makePose({ i: 1, px: 0, pz: 0 }),
      { i: 2, cameraOnly: true, px: 0, pz: 0 },
      { i: 4, px: 0, pz: 0, m: [1, 0, 0], intrinsics: INTR, imageWidth: 1920, imageHeight: 1440 },
    ],
  };
  const poses = parseWalkPath(JSON.stringify(arr));
  assert.deepEqual(poses.map((p) => p.i), [1, 3]);
  assert.equal(poses[1].px, 1);
  assert.equal(poses[1].pz, -2);
  assert.equal(poses[0].fx, 1560);
  assert.equal(poses[0].capture, 'turn');
  assert.equal(poses[0].rot.length, 9);
  assert.deepEqual(parseWalkPath('nope'), []);
  assert.deepEqual(parseWalkPath(null), []);
});

/* ── 2. 2m 칸 지점 묶기 ── */

test('2m 칸 묶기 — 칸마다 지점, 걷기 순서대로 번호, 프레임 적은 칸은 버린다', () => {
  const poses = [];
  let n = 1;
  // 칸 A (0,0) 8장
  for (let k = 0; k < 8; k += 1) poses.push({ i: n++, px: 0.2 + k * 0.01, py: 0, pz: 0.1, rot: rotFor(k * 45), fx: 1560, fy: 1560, rawW: 1920, rawH: 1440, yaw: k * 45, capture: 'turn' });
  // 지나가며 한 장 (칸 중간) — 버려진다
  poses.push({ i: n++, px: 2.5, py: 0, pz: 0, rot: rotFor(0), fx: 1560, fy: 1560, rawW: 1920, rawH: 1440, yaw: 0, capture: 'move' });
  // 칸 B (4,0) 6장 — 남쪽으로 이동한 지점
  for (let k = 0; k < ROADVIEW_MIN_SPOT_FRAMES; k += 1) poses.push({ i: n++, px: 4.1, py: 0, pz: -0.1, rot: rotFor(k * 60), fx: 1560, fy: 1560, rawW: 1920, rawH: 1440, yaw: k * 60, capture: 'turn' });
  const spots = clusterWalkSpots(poses);
  assert.equal(spots.length, 2);
  assert.equal(spots[0].seq, 1);
  assert.equal(spots[0].name, '지점 1');
  assert.equal(spots[0].frames.length, 8);
  assert.equal(spots[1].seq, 2);
  assert.ok(Math.abs(spots[1].cx - 4.1) < 0.01);
  assert.ok(spots[0].firstFrame < spots[1].firstFrame);
});

test('2m 칸 묶기 — 지점당 프레임 상한을 넘으면 고루 솎는다', () => {
  const poses = [];
  for (let k = 0; k < 90; k += 1) poses.push({ i: k + 1, px: 0, py: 0, pz: 0, rot: rotFor(k * 4), fx: 1560, fy: 1560, rawW: 1920, rawH: 1440, yaw: k * 4, capture: 'turn' });
  const spots = clusterWalkSpots(poses, { maxFramesPerSpot: 20 });
  assert.equal(spots.length, 1);
  assert.equal(spots[0].frames.length, 20);
  assert.equal(spots[0].frames[0].i, 3);
  assert.ok(spots[0].frames[19].i > 70);
});

/* ── 3. 정면 · 자동 화살표 ── */

test('자동 화살표 — 걷기 순서 이웃 양방향, 앞은 정면(0°), 뒤는 180° 근처', () => {
  const c = (seq, cx, cz) => ({ seq, name: `지점 ${seq}`, cx, cz, firstFrame: seq, frames: [] });
  const clusters = [c(1, 0, 0), c(2, 0, -3), c(3, 3, -3)];
  const { spots, links } = planRoadview(clusters);
  // 지점 1 정면 = 지점 2 쪽 (북, −Z)
  assert.ok(Math.abs(spots[0].hx - 0) < 1e-6 && Math.abs(spots[0].hz + 1) < 1e-6);
  // 지점 2 정면 = 지점 3 쪽 (동, +X)
  assert.ok(Math.abs(spots[1].hx - 1) < 1e-6 && Math.abs(spots[1].hz) < 1e-6);
  // 마지막 지점 3 정면 = 들어온 방향 그대로 (동, +X)
  assert.ok(Math.abs(spots[2].hx - 1) < 1e-6 && Math.abs(spots[2].hz) < 1e-6);
  assert.equal(links.length, 4);
  const find = (from, to) => links.find((l) => l.from === from && l.to === to);
  assert.equal(find(1, 2).yawDeg, 0); // 앞을 보고 있다
  assert.equal(find(2, 1).yawDeg, 90); // 지점 2 정면(동) 기준 지점 1 은 남(오른쪽) → 90°
  assert.equal(find(2, 3).yawDeg, 0);
  assert.equal(find(3, 2).yawDeg, 180); // 마지막 지점 정면은 들어온 방향 → 돌아가는 화살표는 뒤
  assert.equal(find(1, 2).label, '지점 2');
  // 오른쪽은 + : 북을 정면으로 동쪽(오른쪽)은 90°
  assert.equal(panYawFromHeading(0, -1, 1, 0), 90);
  assert.equal(panYawFromHeading(0, -1, -1, 0), 270);
});

test('지점이 하나면 화살표 없음 · 정면은 가운데 프레임 방향', () => {
  const pose = { i: 1, px: 0, py: 0, pz: 0, rot: rotFor(90), fx: 1560, fy: 1560, rawW: 1920, rawH: 1440, yaw: 90, capture: 'turn' };
  const clusters = [clusterWalkSpots(Array.from({ length: 6 }, (_, k) => ({ ...pose, i: k + 1 })))[0]];
  const { spots, links } = planRoadview(clusters);
  assert.equal(links.length, 0);
  assert.ok(Math.abs(spots[0].hx - 1) < 1e-6); // 동쪽(90°)
});

/* ── 4. 스티칭 스크립트 (합성 프레임 → equirect) ── */

function panoScene(dir, hx, hz) {
  // 방향 → 파노라마 좌표 θ(0~360, 정면 h 기준 오른쪽 +) · φ(고도) → 색으로 부호화
  const rx = -hz;
  const rz = hx;
  const theta = ((Math.atan2(dir[0] * rx + dir[2] * rz, dir[0] * hx + dir[2] * hz) * 180) / Math.PI + 360) % 360;
  const phi = (Math.asin(Math.max(-1, Math.min(1, dir[1]))) * 180) / Math.PI;
  return [(theta / 360) * 255, ((phi + 90) / 180) * 255, 128];
}

async function runScript(job) {
  const metaBySrc = new Map();
  for (const f of job.frames) metaBySrc.set(f.src, f);
  const messages = [];
  let resolveDone;
  let rejectDone;
  const done = new Promise((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });
  const canvases = [];
  function synthPixels(sw, sh, meta) {
    const data = new Uint8ClampedArray(sw * sh * 4);
    const rot = meta.rot;
    for (let v = 0; v < sh; v += 1) {
      for (let u = 0; u < sw; u += 1) {
        const xd = (u + 0.5 - sw / 2) / (meta.ax * sw);
        const yd = -(v + 0.5 - sh / 2) / (meta.ay * sh);
        // 카메라 공간 광선 (xd, yd, -1) → 월드 dir = R · ray
        const l = Math.hypot(xd, yd, 1);
        const cx = xd / l;
        const cy = yd / l;
        const cz = -1 / l;
        const dir = [
          rot[0] * cx + rot[3] * cy + rot[6] * cz,
          rot[1] * cx + rot[4] * cy + rot[7] * cz,
          rot[2] * cx + rot[5] * cy + rot[8] * cz,
        ];
        const rgb = panoScene(dir, job.hx, job.hz);
        const p = (v * sw + u) * 4;
        data[p] = Math.round(rgb[0]);
        data[p + 1] = Math.round(rgb[1]);
        data[p + 2] = Math.round(rgb[2]);
        data[p + 3] = 255;
      }
    }
    return data;
  }
  class FakeImage {
    constructor() {
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this.onload = null;
      this.onerror = null;
    }
    set src(v) {
      this._src = v;
      const meta = metaBySrc.get(v);
      if (!meta) {
        setTimeout(() => this.onerror && this.onerror(new Error('not found')), 0);
        return;
      }
      this.naturalWidth = meta.sw;
      this.naturalHeight = meta.sh;
      this._meta = meta;
      setTimeout(() => this.onload && this.onload(), 0);
    }
    get src() {
      return this._src;
    }
  }
  const document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const c = { width: 0, height: 0 };
      const ctx = {
        drawImage(img, _x, _y, dw, dh) {
          c._img = img;
          c._dw = dw;
          c._dh = dh;
        },
        getImageData(x, y, w, h) {
          return { data: synthPixels(w, h, c._img._meta), width: w, height: h };
        },
        createImageData(w, h) {
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        },
        putImageData(imgData) {
          c._out = imgData;
        },
      };
      c.getContext = () => ctx;
      c.toDataURL = () => 'data:image/jpeg;base64,RkFLRQ==';
      canvases.push(c);
      return c;
    },
  };
  const sandbox = {
    Image: FakeImage,
    document,
    setTimeout: (fn) => setTimeout(fn, 0),
    window: {
      ReactNativeWebView: {
        postMessage: (raw) => {
          const msg = JSON.parse(raw);
          messages.push(msg);
          if (msg.type === 'spot') resolveDone(msg);
          if (msg.type === 'error') rejectDone(new Error(msg.message));
        },
      },
    },
  };
  const script = /<script>([\s\S]*)<\/script>/.exec(buildRoadviewStitchHtml(job))[1];
  vm.runInNewContext(script, sandbox);
  const result = await done;
  const outCanvas = canvases.find((c) => c._out);
  assert.ok(outCanvas, '결과 캔버스가 있어야 한다');
  return { result, out: outCanvas._out.data, messages };
}

test('스티칭 — 수평 8방향 프레임 + 위로 든 프레임 → 위경도 파노라마가 장면 색과 맞는다', async () => {
  const W = 360; // 1° 당 1px (작게)
  const H = 180;
  const hx = 0;
  const hz = -1; // 정면 = 북
  const frames = [];
  const rotOf = (headingDeg, pitchDeg) => rotFor(headingDeg, pitchDeg);
  for (let k = 0; k < 8; k += 1) {
    frames.push({ src: `data:image/jpeg;base64,F${k}`, rot: rotOf(k * 45, 0), ax: 1560 / 1440, ay: 1560 / 1920, sw: 96, sh: 128 });
  }
  // 천장 프레임 — 위로 60° (정면 방향)
  frames.push({ src: 'data:image/jpeg;base64,UP', rot: rotOf(0, 60), ax: 1560 / 1440, ay: 1560 / 1920, sw: 96, sh: 128 });
  const { out, result, messages } = await runScript({ index: 3, width: W, height: H, quality: 0.78, hx, hz, noGain: true, frames });
  assert.equal(result.index, 3);
  assert.equal(result.width, W);
  assert.equal(result.height, H);
  assert.ok(messages.some((m) => m.type === 'spot'));

  const px = (x, y) => {
    const p = (y * W + x) * 4;
    return [out[p], out[p + 1], out[p + 2]];
  };
  // 수평 띠(φ ≈ 0) 여러 방위 — 장면 색(θ, φ)과 맞는지
  for (const deg of [10, 80, 170, 260, 340]) {
    const x = Math.floor(((deg + 180) / 360) * W);
    const y = Math.floor((0.5 - 0 / 180) * H);
    const c = px(x, y);
    assert.ok(Math.abs(c[0] - (deg / 360) * 255) < 14, `θ ${deg}° 적색 ${c[0]}`);
    assert.ok(Math.abs(c[1] - 127.5) < 14, `θ ${deg}° 녹색(고도 0°) ${c[1]}`);
    assert.equal(c[2], 128);
  }
  // 위로 든 프레임이 덮는 고도(φ ≈ 50°) — 하늘 색(녹색 ↑)이 위쪽에 들어와야 한다
  const yUp = Math.floor((0.5 - 50 / 180) * H);
  const xUp = Math.floor(((10 + 180) / 360) * W);
  const up = px(xUp, yUp);
  assert.ok(Math.abs(up[1] - ((50 + 90) / 180) * 255) < 16, `위쪽 녹색 ${up[1]}`);
  // 반대 방향(180°)의 위쪽은 위로 든 프레임이 안 덮는다 → 아래 색을 늘여 채운 자리(검정 아님)
  const yHigh = Math.floor((0.5 - 85 / 180) * H);
  const filled = px(Math.floor(((180 + 180) / 360) * W), yHigh);
  assert.notEqual(filled[2], 0);
});

test('스티칭 HTML — JSON 을 넣고 < 를 막으며 문법이 유효하다', () => {
  const html = buildRoadviewStitchHtml({
    index: 1,
    width: 100,
    height: 50,
    quality: 0.8,
    hx: 0,
    hz: -1,
    frames: [{ src: 'data:x,</script><b>', rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], ax: 1, ay: 1 }],
  });
  const m = /<script>([\s\S]*)<\/script>/.exec(html);
  assert.ok(m);
  assert.ok(m[1].includes('\\u003c/script>'));
  assert.ok(!m[1].includes('__JOB__'));
  assert.doesNotThrow(() => new Function(m[1]));
});
