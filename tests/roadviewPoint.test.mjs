// 실행: node --experimental-strip-types --test tests/roadviewPoint.test.mjs
// 지점 360° 로드뷰(src/domain/roadviewPoint.ts) 순수 함수 단위 테스트
//  · path.json(node·ring) 해석 · 2m 칸 지점 묶기 · 월드 방위 화살표(2.4m / 0.6m) · 층·이름 · 스티칭 작업
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  POINT_FRAMES_PER_RING,
  POINT_LINK_MAX_M,
  POINT_PANO_HEIGHT,
  POINT_PANO_WIDTH,
  POINT_RING_COUNT,
  POINT_RINGS,
  POINT_SHARE_HEIGHT,
  POINT_SHARE_WIDTH,
  POINT_STEP_MIN_M,
  POINT_WORLD_FRONT,
  autoPointLinks,
  buildPointStitchJob,
  nameSpotsByFloor,
  parsePointPath,
  planPointRoadview,
  pointProgressLabel,
  pointRingLabel,
  pointTurnHint,
  worldYawDeg,
} from '../src/domain/roadviewPoint.ts';

const INTR = [1560, 0, 0, 0, 1560, 0, 960, 720, 1]; // ARKit 1920×1440 · 초점 1560px

/** 실기기 ARKit 세로 프레임 자세 — tests/roadview.test.mjs 와 같은 규약 */
function rotArkit(headingDeg = 0, pitchDeg = 0) {
  const h = (headingDeg * Math.PI) / 180;
  const p = (pitchDeg * Math.PI) / 180;
  const f = [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
  const c2 = [-f[0], -f[1], -f[2]];
  const c1 = [Math.cos(h), 0, Math.sin(h)];
  const up0 = [-Math.sin(h) * Math.sin(p), Math.cos(p), Math.cos(h) * Math.sin(p)];
  const c0 = [-up0[0], -up0[1], -up0[2]];
  return [c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]];
}

function makePose(over = {}) {
  const rot = over.rot ?? rotArkit(over.heading ?? 0, over.pitch ?? 0);
  const m = [
    rot[0], rot[1], rot[2], 0,
    rot[3], rot[4], rot[5], 0,
    rot[6], rot[7], rot[8], 0,
    over.px ?? 0, over.py ?? 0, over.pz ?? 0, 1,
  ];
  return {
    i: over.i ?? 1,
    node: over.node ?? 1,
    ring: over.ring ?? 0,
    t: over.t ?? 0,
    px: over.px ?? 0,
    py: over.py ?? 0,
    pz: over.pz ?? 0,
    m,
    intrinsics: INTR,
    imageWidth: 1920,
    imageHeight: 1440,
    yaw: over.yaw ?? 0,
    pitch: over.pitch ?? 0,
    capture: 'point',
  };
}

/** 한 지점의 3링 30장 (바퀴마다 36° 씩) */
function spotFrames(startIndex, node, x, y, z, jitter = 0) {
  const out = [];
  let i = startIndex;
  for (let ring = 0; ring < POINT_RING_COUNT; ring += 1) {
    const pitch = POINT_RINGS[ring].pitchDeg;
    for (let k = 0; k < POINT_FRAMES_PER_RING; k += 1) {
      const heading = (k * 360) / POINT_FRAMES_PER_RING + ring * 11;
      const dx = jitter ? Math.sin(i * 1.7) * jitter : 0;
      const dz = jitter ? Math.cos(i * 2.3) * jitter : 0;
      out.push(
        makePose({ i, node, ring, heading, pitch, px: x + dx, py: y, pz: z + dz, yaw: heading, t: i * 0.6 }),
      );
      i += 1;
    }
  }
  return out;
}

/* ── 1. 상수 ── */

test('상수 — 파노라마 4096×2048 · 공유용 2048×1024 · 3링 10장 · 자동 연결 2.4m / 0.6m', () => {
  assert.equal(POINT_PANO_WIDTH, 4096);
  assert.equal(POINT_PANO_HEIGHT, 2048);
  assert.equal(POINT_SHARE_WIDTH, 2048);
  assert.equal(POINT_SHARE_HEIGHT, 1024);
  assert.equal(POINT_RING_COUNT, 3);
  assert.deepEqual(POINT_RINGS.map((r) => r.label), ['가운데', '위', '아래']);
  assert.equal(POINT_RINGS[1].pitchDeg, 47);
  assert.equal(POINT_RINGS[2].pitchDeg, -50);
  assert.equal(POINT_FRAMES_PER_RING, 10);
  assert.equal(POINT_LINK_MAX_M, 2.4);
  assert.equal(POINT_STEP_MIN_M, 0.6);
  assert.deepEqual({ ...POINT_WORLD_FRONT }, { hx: 0, hz: -1 });
});

/* ── 2. 월드 방위 yaw ── */

test('월드 방위 yaw — 정면(−Z)=0° · 오른쪽(+X)=90° · 뒤(+Z)=180° · 왼쪽(−X)=270°', () => {
  assert.equal(worldYawDeg(0, -2), 0);
  assert.equal(worldYawDeg(2, 0), 90);
  assert.equal(worldYawDeg(0, 2), 180);
  assert.equal(worldYawDeg(-2, 0), 270);
  // 대각선: 앞 1 · 오른쪽 1 → 45°
  assert.equal(worldYawDeg(1, -1), 45);
  assert.equal(worldYawDeg(-1, -1), 315);
});

/* ── 3. path.json 해석 ── */

test('parsePointPath — node·ring·pitch 를 읽고 cameraOnly·깨진 항목은 뺀다', () => {
  const arr = {
    version: 1,
    kind: 'roadview-point',
    world: { hx: 0, hz: -1 },
    nodes: [
      { seq: 2, cx: 2, cy: 0.1, cz: 0, frames: [31, 32] },
      { seq: 1, cx: 0, cy: 0.1, cz: 0, frames: [1, 2, 3] },
      { seq: 9, cx: 'x', cy: 0, cz: 0, frames: [] },
    ],
    poses: [
      makePose({ i: 2, node: 1, ring: 1, pitch: 47, t: 1.2 }),
      makePose({ i: 1, node: 1, ring: 0, t: 0.3 }),
      { i: 3, cameraOnly: true, px: 0, py: 0, pz: 0 },
      { i: 4, node: 1, ring: 0, px: 0, py: 0, pz: 0, m: [1, 0, 0], intrinsics: INTR, imageWidth: 1920, imageHeight: 1440 },
    ],
  };
  const p = parsePointPath(JSON.stringify(arr));
  assert.deepEqual(p.poses.map((x) => x.i), [1, 2]);
  assert.equal(p.poses[1].node, 1);
  assert.equal(p.poses[1].ring, 1);
  assert.equal(p.poses[1].pitch, 47);
  assert.equal(p.poses[0].t, 0.3);
  assert.equal(p.poses[0].fx, 1560);
  assert.deepEqual(p.nodes.map((n) => n.seq), [1, 2]);
  assert.deepEqual(p.nodes[0].frames, [1, 2, 3]);
  assert.deepEqual(p.world, { hx: 0, hz: -1 });
  // 깨진 문자열·빈 값
  assert.deepEqual(parsePointPath(null).poses, []);
  assert.deepEqual(parsePointPath('{oops').poses, []);
  // world 가 없거나 이상하면 기본 월드 정면
  assert.deepEqual(parsePointPath(JSON.stringify({ poses: [] })).world, { hx: 0, hz: -1 });
  assert.deepEqual(parsePointPath(JSON.stringify({ poses: [], world: { hx: 0, hz: 0 } })).world, { hx: 0, hz: -1 });
});

/** 테스트용: path.json 문자열로 받은 것처럼 파싱한 뒤 계획 (앱에서는 parsePointPath 결과를 넘긴다) */
function planFromRaw(poses, opts) {
  return planPointRoadview(parsePointPath(JSON.stringify({ poses })).poses, opts);
}

/* ── 4. 지점 묶기 · 이름 · 층 ── */

test('planPointRoadview — 3링 30장씩 6지점: 층 이름(1층 n · 계단실 n · 2층 n)과 중심 위치', () => {
  // 1층 A(0,0) B(2,0) C(0,-2.2) → 계단 S(0.6,-3.6, y=1.5) → 2층 U0(1.0,-5.0, y=3.0) U1(3.0,-5.0, y=3.0)
  const spec = [
    [0, 0.1, 0],
    [2, 0.1, 0],
    [0, 0.1, -2.2],
    [0.6, 1.6, -3.6],
    [1.0, 3.1, -5.0],
    [3.0, 3.1, -5.0],
  ];
  let poses = [];
  spec.forEach(([x, y, z], k) => {
    poses = poses.concat(spotFrames(poses.length + 1, k + 1, x, y, z, 0.04));
  });
  const { spots, links } = planFromRaw(poses);
  assert.equal(spots.length, 6);
  assert.deepEqual(spots.map((s) => s.name), ['1층 1', '1층 2', '1층 3', '계단실 1', '2층 1', '2층 2']);
  assert.deepEqual(spots.map((s) => s.floor), ['1층', '1층', '1층', '계단실', '2층', '2층']);
  assert.deepEqual(spots.map((s) => s.isStair), [false, false, false, true, false, false]);
  assert.deepEqual(spots.map((s) => s.level), [0, 0, 0, 1, 1, 1]);
  assert.equal(spots[0].frames.length, 30);
  assert.equal(spots[0].rings, 3);
  assert.ok(Math.abs(spots[1].cx - 2) < 0.1 && Math.abs(spots[1].cz) < 0.1);
  // 모든 지점 파노라마의 정면은 같은 월드 방위
  for (const s of spots) assert.deepEqual([s.hx, s.hz], [0, -1]);
  // 프레임 탄젠트: 세로 프레임 기준 ax=fy/짧은변 · ay=fx/긴변
  assert.ok(Math.abs(spots[0].frames[0].ax - 1560 / 1440) < 1e-4);
  assert.ok(Math.abs(spots[0].frames[0].ay - 1560 / 1920) < 1e-4);

  const at = (from, to) => links.find((l) => l.from === from && l.to === to);
  // yaw 는 0/360 경계를 넘나들 수 있어 원형 차이로 비교 (위치에 ±4cm 흔들림이 있어 3° 여유)
  const nearYaw = (actual, expected, tol = 3) => Math.abs(((actual - expected + 540) % 360) - 180) <= tol;
  // A(1)→B(2): 오른쪽 90° 걷기
  assert.deepEqual([at(1, 2).kind, at(1, 2).yawDeg], ['walk', 90]);
  // B(2)→A(1): 왼쪽 270°
  assert.deepEqual([at(2, 1).kind, at(2, 1).yawDeg], ['walk', 270]);
  // A(1)→C(3): 정면 0° 근처
  assert.equal(at(1, 3).kind, 'walk');
  assert.ok(nearYaw(at(1, 3).yawDeg, 0));
  assert.ok(nearYaw(at(3, 1).yawDeg, 180));
  // B(2)–C(3): 2.97m → 연결 없음
  assert.equal(at(2, 3), undefined);
  // C(3)→S(4): 1.52m · 높이 +1.5m → 계단 올라가기
  const cs = at(3, 4);
  assert.equal(cs.kind, 'stairs_up');
  assert.ok(cs.label.includes('올라가기'));
  assert.ok(Math.abs(cs.yawDeg - 23) <= 1); // dx 0.6 · 앞 1.4 → atan2(0.6,1.4)=23.2°
  assert.equal(at(4, 3).kind, 'stairs_down');
  assert.ok(at(4, 3).label.includes('내려가기'));
  // S(4)→U0(5): 1.46m · +1.5m → 계단 올라가기(2층으로)
  assert.equal(at(4, 5).kind, 'stairs_up');
  assert.ok(at(4, 5).label.includes('2층'));
  // U0(5)→U1(6): 2.0m 걷기 · 90°
  assert.deepEqual([at(5, 6).kind, at(5, 6).yawDeg], ['walk', 90]);
  // 층이 다른 걷기 화살표는 없다(높이 차 1.5m 이상은 모두 계단)
  for (const l of links) {
    const a = spots.find((s) => s.seq === l.from);
    const b = spots.find((s) => s.seq === l.to);
    if (Math.abs(a.cy - b.cy) >= 0.6) assert.ok(l.kind === 'stairs_up' || l.kind === 'stairs_down');
    else assert.equal(l.kind, 'walk');
    // 왕복 화살표가 항상 짝을 이룬다 (자동 연결은 대칭)
    assert.ok(at(l.to, l.from), `역방향 없음 ${l.from}→${l.to}`);
  }
});

test('자동 연결 경계 — 2.4m 이하는 잇고 2.41m 는 안 잇는다 · 0.25m 미만은 같은 자리로 본다', () => {
  const mk = (seq, cx, cy = 0) => ({ seq, name: `1층 ${seq}`, floor: '1층', isStair: false, cx, cy, cz: 0 });
  const a = autoPointLinks([mk(1, 0), mk(2, 2.4)]);
  assert.equal(a.length, 2);
  assert.equal(a[0].yawDeg, 90); // +X = 오른쪽
  assert.equal(a[1].yawDeg, 270);
  const b = autoPointLinks([mk(1, 0), mk(2, 2.41)]);
  assert.equal(b.length, 0);
  const c = autoPointLinks([mk(1, 0), mk(2, 0.2)]);
  assert.equal(c.length, 0);
});

test('자동 연결 높이 경계 — 높이 차 0.59m 걷기 · 0.6m 부터 계단(낮은 쪽 stairs_up)', () => {
  const mk = (seq, cy) => ({ seq, name: `지점 ${seq}`, floor: '1층', isStair: false, cx: 0, cy, cz: seq === 1 ? 0 : -1.5 });
  const w = autoPointLinks([mk(1, 0), mk(2, 0.59)]);
  assert.equal(w[0].kind, 'walk');
  assert.equal(w[1].kind, 'walk');
  const s = autoPointLinks([mk(1, 0), mk(2, 0.6)]);
  assert.equal(s.find((l) => l.from === 1).kind, 'stairs_up');
  assert.equal(s.find((l) => l.from === 2).kind, 'stairs_down');
  assert.ok(s.find((l) => l.from === 1).label.includes('올라가기'));
  // 반대(높은 쪽이 먼저)여도 낮은 쪽 화살표가 stairs_up
  const s2 = autoPointLinks([mk(1, 1.2), mk(2, 0)]);
  assert.equal(s2.find((l) => l.from === 1).kind, 'stairs_down');
  assert.equal(s2.find((l) => l.from === 2).kind, 'stairs_up');
});

test('자동 연결 — 지점마다 가까운 이웃부터 상한(8)까지만 · 0.6m 이상 차이나면 계단실 이름의 계단 안내', () => {
  const spots = [];
  for (let k = 0; k < 12; k += 1) {
    const ang = (k * Math.PI) / 6;
    spots.push({ seq: k + 1, name: `1층 ${k + 1}`, floor: '1층', isStair: false, cx: Math.cos(ang) * 1.2, cy: 0, cz: Math.sin(ang) * 1.2 });
  }
  spots.push({ seq: 13, name: '계단실 1', floor: '계단실', isStair: true, cx: 0, cy: 1.6, cz: 1.2 });
  const links = autoPointLinks(spots);
  const from1 = links.filter((l) => l.from === 1);
  assert.equal(from1.length, 8);
  for (let k = 1; k < from1.length; k += 1) assert.ok(from1[k - 1].dist <= from1[k].dist);
  const toStair = links.find((l) => l.to === 13);
  assert.equal(toStair.kind, 'stairs_up');
  assert.equal(toStair.label, '계단으로 올라가기');
});

test('nameSpotsByFloor — 층마다 1부터 센다', () => {
  assert.deepEqual(nameSpotsByFloor(['1층', '1층', '계단실', '2층', '1층']), ['1층 1', '1층 2', '계단실 1', '2층 1', '1층 3']);
});

test('같은 자리를 다시 찍으면 한 지점에 합쳐진다 (1m 안 재방문) · 옆 지점(1.7m)은 합치지 않는다', () => {
  const a = spotFrames(1, 1, 0, 0, 0);
  const b = spotFrames(31, 2, 0.4, 0, 0.3); // 같은 자리 재방문
  const merged = planFromRaw([...a, ...b]);
  assert.equal(merged.spots.length, 1);
  assert.equal(merged.spots[0].frames.length, 48); // 상한(48장)으로 고루 솎임
  assert.equal(merged.spots[0].rings, 3);
  // 이웃 지점(1.7m)은 촬영 단위가 다르면 절대 합치지 않는다 · 2m 격자 경계에 걸쳐도 갈리지 않는다
  const c = spotFrames(61, 3, 1.7, 0, 0);
  const d = spotFrames(91, 4, 1.7, 0, 1.5); // 2m 격자 경계에 걸친 자리 — 예전 2m 칸 묶기라면 갈렸을 자리
  const apart = planFromRaw([...a, ...c, ...d]);
  assert.equal(apart.spots.length, 3);
  assert.deepEqual(apart.spots.map((s) => s.frames.length), [30, 30, 30]);
});

test('프레임이 모자란 자리(한 바퀴만)는 지점이 아니다 — 프레임 6장 미만', () => {
  const few = spotFrames(1, 1, 0, 0, 0).slice(0, 4);
  assert.equal(planFromRaw(few).spots.length, 0);
});

/* ── 5. 스티칭 작업 · 안내 문구 ── */

test('buildPointStitchJob — 4096×2048 · 공유 2048×1024 · 월드 정면 · 지점별 프레임 번호', () => {
  const poses = spotFrames(1, 1, 0, 0, 0).concat(spotFrames(31, 2, 2, 0, 0));
  const { spots } = planFromRaw(poses);
  const job = buildPointStitchJob(spots);
  assert.equal(job.width, 4096);
  assert.equal(job.height, 2048);
  assert.equal(job.shareWidth, 2048);
  assert.equal(job.shareHeight, 1024);
  assert.deepEqual([job.hx, job.hz], [0, -1]);
  assert.equal(job.spots.length, 2);
  assert.equal(job.spots[0].frames.length, 30);
  assert.equal(job.spots[0].frames[0], 1);
  assert.equal(job.spots[1].seq, 2);
});

test('안내 문구 — 링 이름·진행·남은 각도', () => {
  assert.equal(pointRingLabel(0), '가운데');
  assert.equal(pointRingLabel(1), '위');
  assert.equal(pointRingLabel(2), '아래');
  assert.equal(pointRingLabel(9), '아래');
  assert.equal(pointProgressLabel(1, 4), '2/3 위 · 4/10장');
  assert.equal(pointTurnHint(36), '오른쪽으로 36°');
  assert.equal(pointTurnHint(-12), '왼쪽으로 12°');
  assert.equal(pointTurnHint(3), '지금 방향에서 잠깐 멈춰 주세요');
});

/* ── 6. 투어 저장 · 공유 manifest (위치·층·축소본) ── */

import { addSpot, createTour, parseTour, serializeTours, deserializeTours, countLinks } from '../src/domain/tourStore.ts';
import { buildTourShareManifest } from '../src/domain/tourShare.ts';

test('투어 저장 — 지점 위치(wx·wy·wz)·공유 축소본(shareUri)이 저장·복원되고 공유 manifest 에 층·좌표·계단 종류가 실린다', () => {
  const poses = spotFrames(1, 1, 0, 0.1, 0).concat(spotFrames(31, 2, 2, 0.1, 0), spotFrames(61, 3, 2, 1.7, -1.4));
  const { spots, links } = planFromRaw(poses);
  let list = createTour([], { name: '지점 로드뷰 테스트', id: 'tour-t1' }).list;
  const idBySeq = new Map();
  for (const sp of spots) {
    const res = addSpot(list, 'tour-t1', {
      name: sp.name,
      floor: sp.floor,
      photoUri: `file:///doc/laim-tours/${sp.seq}.jpg`,
      photoType: 'equirect',
      width: 4096,
      height: 2048,
      wx: sp.cx,
      wy: sp.cy,
      wz: sp.cz,
      shareUri: `file:///doc/laim-tours/${sp.seq}-s.jpg`,
    });
    list = res.list;
    idBySeq.set(sp.seq, res.spot.id);
  }
  let tour = list[0];
  for (const l of links) {
    tour = addLinkRaw(tour, idBySeq.get(l.from), idBySeq.get(l.to), l.yawDeg, l.label, l.kind);
  }
  list = [tour];
  // 저장 → 복원
  const restored = deserializeTours(serializeTours(list));
  assert.equal(restored.length, 1);
  const r = restored[0];
  assert.equal(r.spots.length, 3);
  assert.deepEqual(r.spots.map((s) => s.floor), ['1층', '1층', '계단실']);
  assert.ok(Math.abs(r.spots[1].wx - 2) < 0.1 && Math.abs(r.spots[1].wz) < 0.1 && Math.abs(r.spots[1].wy - 0.1) < 0.01);
  assert.equal(r.spots[0].shareUri, 'file:///doc/laim-tours/1-s.jpg');
  assert.equal(countLinks(r), links.length);
  // 공유 manifest — 층·좌표·계단 kind
  const m = buildTourShareManifest(r, [1000, 1200, 900]);
  assert.ok(m);
  assert.equal(m.spots.length, 3);
  assert.equal(m.spots[2].floor, '계단실');
  assert.equal(typeof m.spots[1].x, 'number');
  assert.equal(typeof m.spots[1].z, 'number');
  const stairs = m.spots.flatMap((s) => s.links).find((l) => l.kind === 'stairs_up');
  assert.ok(stairs, '계단 화살표는 kind:stairs_up 로 manifest 에 실린다');
  // parseTour 도 위치·shareUri 를 그대로 읽는다
  const pt = parseTour(JSON.parse(JSON.stringify(r)), 0);
  assert.ok(Math.abs(pt.spots[0].wy - 0.1) < 0.01);
  assert.equal(pt.spots[2].shareUri, 'file:///doc/laim-tours/3-s.jpg');
});

function addLinkRaw(tour, fromId, toId, yawDeg, label, kind) {
  return {
    ...tour,
    spots: tour.spots.map((s) =>
      s.id === fromId
        ? {
            ...s,
            links: [
              ...s.links,
              { id: `l-${fromId}-${toId}`, toSpotId: toId, label, yawDeg, ...(kind && kind !== 'walk' ? { kind } : {}) },
            ],
          }
        : s,
    ),
  };
}
