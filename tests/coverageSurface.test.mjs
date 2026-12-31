// 실행: node --experimental-strip-types --test tests/coverageSurface.test.mjs
//
// 빌드 33 · AR 커버리지 재설계(방 표면 기준) — Swift `WalkSurfaceCoverage` 의 보임 판정을 그대로 JS 로 옮긴
// 시뮬레이션으로 "방 가운데서 360° 돌면 모서리 칸이 빈 칸으로 남는가 · 걸어가면 찍히는가 · 천장·바닥·계단·
// 가구 뒤가 맞게 갈리는가 · 갱신 지연이 0.2초 안인가"를 수치로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COVERAGE_TIMING,
  STAIR_DETAIL_RELAX,
  STAIR_TREAD_STEP,
  SURFACE_GRADE_RULES,
  gradeSurface,
  surfaceCovered,
} from '../src/domain/coverageGuide.ts';

const S = 0.25; // 복셀 한 변 (m) — WalkCoverageRules.voxelSize
const DEG = Math.PI / 180;
const H_HALF = 26 * DEG; // 세로 들고 1× 광각의 가로 반화각
const V_HALF = 36 * DEG; // 세로 반화각
const OCC_MARGIN = 0.3; // 가림 여유 (Swift isOccluded margin)

const keyOf = (p) => `${Math.floor(p[0] / S)},${Math.floor(p[1] / S)},${Math.floor(p[2] / S)}`;
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class Coverage {
  constructor() {
    this.voxels = [];
    this.index = new Map();
  }
  add(center, normal, extra = {}) {
    const k = keyOf(center);
    if (this.index.has(k)) return this.index.get(k);
    const n = Math.hypot(normal[0], normal[1], normal[2]);
    const v = {
      key: k,
      c: center,
      n: [normal[0] / n, normal[1] / n, normal[2] / n],
      grade: 'normal',
      stairLike: false,
      stairRelax: false,
      frames: 0,
      bestAngleDeg: 90,
      minDistM: Infinity,
      covered: false,
      ...extra,
    };
    this.index.set(k, v);
    this.voxels.push(v);
    return v;
  }
  setGrades(fn) {
    for (const v of this.voxels) {
      v.grade = fn(v);
      v.stairLike = false;
      v.covered = false;
      v.frames = 0;
      v.bestAngleDeg = 90;
      v.minDistM = Infinity;
    }
  }
  occluded(cam, v, dist) {
    const dir = [(v.c[0] - cam[0]) / dist, (v.c[1] - cam[1]) / dist, (v.c[2] - cam[2]) / dist];
    const step = S * 0.5;
    for (let t = step; t < dist - OCC_MARGIN; t += step) {
      const p = [cam[0] + dir[0] * t, cam[1] + dir[1] * t, cam[2] + dir[2] * t];
      const k = keyOf(p);
      if (k === v.key) continue;
      const other = this.index.get(k);
      if (other && dist3(cam, other.c) < dist - OCC_MARGIN) return true;
    }
    return false;
  }
  /** 카메라 한 자세 — Swift updateVisibility 의 한 조각 판정과 같은 순서(거리² → 앞쪽 → 입사각 → 화면 → 가림) */
  observe(v, pose, stairActive = false) {
    if (v.covered) return;
    const relax = v.stairRelax || v.stairLike || (stairActive && v.grade === 'detail');
    const lim = relax
      ? { maxAngleDeg: STAIR_DETAIL_RELAX.maxAngleDeg, maxDistM: STAIR_DETAIL_RELAX.maxDistM }
      : SURFACE_GRADE_RULES[v.grade];
    const dx = v.c[0] - pose.pos[0];
    const dy = v.c[1] - pose.pos[1];
    const dz = v.c[2] - pose.pos[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    const reach = lim.maxDistM + 1.5;
    if (d2 < 0.0025 || d2 > reach * reach) return;
    const dist = Math.sqrt(d2);
    const dir = [dx / dist, dy / dist, dz / dist];
    if (dir[0] * pose.f[0] + dir[1] * pose.f[1] + dir[2] * pose.f[2] <= 0.05) return;
    // 입사각 — 법선 부호와 무관(abs)
    const cosA = Math.abs(v.n[0] * dir[0] + v.n[1] * dir[1] + v.n[2] * dir[2]);
    const angle = Math.acos(Math.max(-1, Math.min(1, cosA))) / DEG;
    if (angle > lim.maxAngleDeg + 25) return;
    // 화면 안 (projectPoint 대응)
    const zf = dir[0] * pose.f[0] + dir[1] * pose.f[1] + dir[2] * pose.f[2];
    const xf = dir[0] * pose.right[0] + dir[1] * pose.right[1] + dir[2] * pose.right[2];
    const yf = dir[0] * pose.up[0] + dir[1] * pose.up[1] + dir[2] * pose.up[2];
    if (zf <= 0 || Math.abs(xf) > Math.tan(H_HALF) * zf || Math.abs(yf) > Math.tan(V_HALF) * zf) return;
    if (this.occluded(pose.pos, v, dist)) return;
    v.frames = Math.min(1000, v.frames + 1);
    if (angle < v.bestAngleDeg) v.bestAngleDeg = angle;
    if (dist < v.minDistM) v.minDistM = dist;
    const relaxNow = v.stairRelax || v.stairLike || (stairActive && v.grade === 'detail');
    if (relaxNow && !surfaceCovered(v.grade, v, { stair: false }) && surfaceCovered(v.grade, v, { stair: true })) {
      v.stairRelax = true;
    }
    v.covered = surfaceCovered(v.grade, v, { stair: v.stairRelax || v.stairLike || (stairActive && v.grade === 'detail') });
  }
  sweep(pose, stairActive = false) {
    for (const v of this.voxels) this.observe(v, pose, stairActive);
  }
}

export function poseAt(pos, yawDeg, pitchDeg) {
  const y = yawDeg * DEG;
  const p = pitchDeg * DEG;
  const f = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
  const right = [Math.cos(y), 0, -Math.sin(y)];
  // up = f × right
  const up = [f[1] * right[2] - f[2] * right[1], f[2] * right[0] - f[0] * right[2], f[0] * right[1] - f[1] * right[0]];
  return { pos, f, right, up };
}

/** 방 하나 — 벽 4 + 천장 + 바닥을 0.25m 조각으로. 모서리·벽-천장/바닥 경계 줄은 detail 등급 (Swift 특징 계산과 같은 결과) */
export function buildRoom(cov, W = 4, D = 3.5, H = 2.5) {
  const nearEdge = S * 1.2;
  const nx = Math.round(W / S);
  const nz = Math.round(D / S);
  const ny = Math.round(H / S);
  const cx = (i) => (i + 0.5) * S;
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < nz; j += 1) {
      cov.add([cx(i), 0, cx(j)], [0, 1, 0]);
      cov.add([cx(i), H - 0.001, cx(j)], [0, -1, 0]);
    }
  }
  for (let i = 0; i < nx; i += 1) {
    for (let k = 0; k < ny; k += 1) {
      cov.add([cx(i), cx(k), 0], [0, 0, 1]);
      cov.add([cx(i), cx(k), D - 0.001], [0, 0, -1]);
    }
  }
  for (let j = 0; j < nz; j += 1) {
    for (let k = 0; k < ny; k += 1) {
      cov.add([0, cx(k), cx(j)], [1, 0, 0]);
      cov.add([W - 0.001, cx(k), cx(j)], [-1, 0, 0]);
    }
  }
  cov.setGrades((v) => {
    const [x, y, z] = v.c;
    const a = Math.abs(v.n[0]) > 0.5 ? z : x; // 벽이면 벽을 따라가는 좌표
    const b = Math.abs(v.n[1]) > 0.5 ? z : y;
    if (Math.abs(v.n[0]) > 0.5 || Math.abs(v.n[2]) > 0.5) {
      // 벽: 네 모서리 줄(x·z 꼭짓점 근처) 과 천장·바닥 경계 줄은 detail
      const nearCorner = a < nearEdge || a > (Math.abs(v.n[0]) > 0.5 ? D : W) - nearEdge;
      const nearFloorCeil = b < nearEdge || b > H - nearEdge;
      return nearCorner || nearFloorCeil ? 'detail' : 'normal';
    }
    // 바닥·천장: 벽에 붙은 한 줄은 detail
    const nearWall = x < nearEdge || x > W - nearEdge || z < nearEdge || z > D - nearEdge;
    return nearWall ? 'detail' : 'normal';
  });
  return { W, D, H, nx, nz, ny };
}

export function sweepAll(cov, pos, stairActive = false, yaws = 12) {
  for (let i = 0; i < yaws; i += 1) {
    for (const pitch of [-25, 0, 25]) cov.sweep(poseAt(pos, (i * 360) / yaws, pitch), stairActive);
  }
}

const count = (cov, fn) => cov.voxels.filter(fn).length;

test('방 가운데서 360° 돌기 — 평평한 벽·천장은 칠해지지만 모서리·발밑 바닥은 빈 칸으로 남는다 (화각·입사각·거리 기준)', () => {
  const cov = new Coverage();
  const room = buildRoom(cov);
  const center = [room.W / 2, 1.5, room.D / 2];
  sweepAll(cov, center);

  const wallNormal = count(cov, (v) => v.grade === 'normal' && Math.abs(v.n[1]) < 0.5);
  const wallNormalCovered = count(cov, (v) => v.grade === 'normal' && Math.abs(v.n[1]) < 0.5 && v.covered);
  // 평평한 벽 가운데는 가운데서도 입사각 70°·4.5m 안이라 찍힌다
  assert.ok(wallNormalCovered > 0, '평평한 벽 가운데는 찍혀야 한다');
  assert.ok(wallNormalCovered / wallNormal > 0.5, `벽 normal ${wallNormalCovered}/${wallNormal} > 50%`);

  // 모서리 기둥(방 네 꼭짓점의 수직 줄) — detail 52°·2.4m. 가운데서는 거리(~3.0m)·입사각(>50°)이 넘어 안 찍힌다
  const corner = cov.voxels.filter((v) => {
    if (Math.abs(v.n[1]) > 0.5) return false;
    const [x, y, z] = v.c;
    const nearX = x < S * 1.2 || x > room.W - S * 1.2;
    const nearZ = z < S * 1.2 || z > room.D - S * 1.2;
    return nearX && nearZ && y > 0.6 && y < room.H - 0.6;
  });
  assert.ok(corner.length >= 4, `모서리 조각 ${corner.length}개`);
  const cornerCovered = corner.filter((v) => v.covered).length;
  assert.equal(cornerCovered, 0, `가운데 360° 로는 모서리 기둥이 하나도 찍히면 안 된다 (찍힘 ${cornerCovered}/${corner.length})`);

  // 천장 — 위로 들면(25°) 바로 위 천장은 찍힌다 (빌드 33 부터 천장도 대상)
  const ceilNormal = count(cov, (v) => v.n[1] < -0.5 && v.grade === 'normal');
  const ceilCovered = count(cov, (v) => v.n[1] < -0.5 && v.grade === 'normal' && v.covered);
  assert.ok(ceilCovered > 0, `천장도 찍혀야 한다 (${ceilCovered}/${ceilNormal})`);
  // 천장 멀리(가운데서 수평거리 1.2m 밖, 화각 밖)는 남는다 — 한 번 훑는 걸로 전부 덮지 않는다
  assert.ok(ceilCovered < ceilNormal, `천장 ${ceilCovered}/${ceilNormal} — 화각 안 만`);

  // 발밑 바닥 — 입사각이 70° 를 넘어(수평거리 < 0.55m) 가운데에 서 있으면 안 찍힌다
  const underFeet = cov.voxels.filter(
    (v) => v.n[1] > 0.5 && Math.hypot(v.c[0] - center[0], v.c[2] - center[2]) < 0.4,
  );
  assert.ok(underFeet.length > 0);
  assert.equal(underFeet.filter((v) => v.covered).length, 0, '발밑 바닥은 빈 칸으로 남는다');
});

test('방을 걸어 다니면 모서리·발밑 바닥까지 찍힌다 — 벽·천장·바닥·계단 모두 표면 기준', () => {
  const cov = new Coverage();
  const room = buildRoom(cov);
  sweepAll(cov, [room.W / 2, 1.5, room.D / 2]);
  const before = count(cov, (v) => v.covered);
  // 방 둘레(벽 0.6m 앞)를 돌며 360° — 실제로 걸어 다니며 비추는 것과 같은 자세들
  const ring = [
    [0.6, 1.5, room.D / 2],
    [room.W - 0.6, 1.5, room.D / 2],
    [room.W / 2, 1.5, 0.6],
    [room.W / 2, 1.5, room.D - 0.6],
    [0.6, 1.5, 0.6],
    [room.W - 0.6, 1.5, 0.6],
    [0.6, 1.5, room.D - 0.6],
    [room.W - 0.6, 1.5, room.D - 0.6],
  ];
  for (const p of ring) sweepAll(cov, p);
  const after = count(cov, (v) => v.covered);
  const total = cov.voxels.length;
  assert.ok(after > before, `걸으면 늘어난다 ${before} → ${after}`);
  assert.ok(after / total >= 0.9, `둘레를 돌면 ${after}/${total} (${Math.round((after / total) * 100)}%) ≥ 90%`);

  const corner = cov.voxels.filter((v) => {
    if (Math.abs(v.n[1]) > 0.5) return false;
    const [x, y, z] = v.c;
    return (x < S * 1.2 || x > room.W - S * 1.2) && (z < S * 1.2 || z > room.D - S * 1.2) && y > 0.6 && y < room.H - 0.6;
  });
  const cornerCovered = corner.filter((v) => v.covered).length;
  assert.ok(cornerCovered / corner.length >= 0.8, `모서리도 가까이 가면 찍힌다 ${cornerCovered}/${corner.length}`);
});

test('가구 뒤 벽은 가림으로 남고, 가구 앞면·그 옆 벽은 찍힌다', () => {
  const cov = new Coverage();
  buildRoom(cov, 3, 3, 2.5);
  // 벽 z=0 앞에 가구(가로 1m × 높이 1m) — 앞면(z=0.5) 조각만
  for (let i = 0; i < 4; i += 1) {
    for (let k = 0; k < 4; k += 1) {
      cov.add([1.0 + (i + 0.5) * S, 0.1 + (k + 0.5) * S, 0.5], [0, 0, 1]);
    }
  }
  cov.setGrades((v) => (v.c[2] > 0.3 && v.c[2] < 0.6 ? 'normal' : 'normal'));
  // 가운데(1.5, 1.5, 2.2)에서 벽 z=0 쪽을 본다 (pitch 아래로: 가구·벽 높이)
  for (let i = 0; i < 12; i += 1) {
    for (const pitch of [-15, 0, 15]) cov.sweep(poseAt([1.5, 1.5, 2.2], (i * 360) / 12, pitch));
  }
  const front = cov.voxels.filter((v) => v.c[2] > 0.3 && v.c[2] < 0.6);
  assert.ok(front.some((v) => v.covered), '가구 앞면은 찍힌다');
  // 가구 뒤(z=0 벽, 가구 그림자 안) — 가구 높이 아래·가구 너비 안쪽 벽 조각은 안 찍혀야 한다
  const behind = cov.voxels.filter(
    (v) => v.c[2] < 0.2 && v.n[2] > 0.5 && v.c[0] > 1.1 && v.c[0] < 1.9 && v.c[1] < 0.8,
  );
  assert.ok(behind.length >= 4, `가구 뒤 벽 조각 ${behind.length}개`);
  assert.equal(behind.filter((v) => v.covered).length, 0, '가구 뒤 벽은 가려서 안 찍힌다');
  // 가구 그림자 밖 벽은 찍힌다
  const side = cov.voxels.filter((v) => v.c[2] < 0.2 && v.n[2] > 0.5 && v.c[0] < 0.7 && v.c[1] < 1.2);
  assert.ok(side.some((v) => v.covered), '가구 옆 벽은 찍힌다');
});

test('계단 — 디딤판(높이 단차 8~30cm)은 계단 완화(65°·3.2m)로 위에서 내려다볼 때 찍힌다', () => {
  const cov = new Coverage();
  // 계단 8단: 디딤판 깊이 0.25m · 단차 0.18m
  const rise = 0.18;
  for (let s = 1; s <= 8; s += 1) {
    for (let i = 0; i < 4; i += 1) {
      cov.add([0.125 + i * S + 0.5, s * rise, s * S], [0, 1, 0]);
    }
  }
  cov.setGrades((v) => gradeSurface({ heightStepM: rise, normalBendDeg: 90, edge: false, hole: false, ceiling: false }));
  for (const v of cov.voxels) v.stairLike = rise >= STAIR_TREAD_STEP.minM && rise <= STAIR_TREAD_STEP.maxM;
  assert.ok(cov.voxels.every((v) => v.stairLike && v.grade === 'detail'));

  // 아래(z=0, 높이 1.5m)에 서서 위 계단을 올려다본다 — 4단(높이 0.72m, 1.0m 앞)까지가 화각·입사각 안
  cov.sweep(poseAt([1.0, 1.5, -0.5], 0, 20));
  const fromBelow = cov.voxels.filter((v) => v.covered).length;
  // 시선 높이보다 훨씬 위 디딤판(6~8단)은 윗면이 안 보인다
  assert.ok(cov.voxels.filter((v) => v.c[2] >= 6 * S && v.covered).length === 0, '눈높이보다 위 디딤판은 안 찍힌다');

  // 계단을 절반 올라간 자리(높이 1.5 + 0.72)에서 내려다본다 — 아래 디딤판들이 65°·3.2m 완화로 찍힌다
  for (const z of [0.6, 0.5]) cov.sweep(poseAt([1.0, 1.5 + 3 * rise, z], 0, -35));
  const afterClimb = cov.voxels.filter((v) => v.covered).length;
  assert.ok(afterClimb > fromBelow, `올라가며 찍힌다 ${fromBelow} → ${afterClimb}`);
  // 완화 기준이 어느 관측을 찍은 것인지 — 52° 초과 65° 이하 관측이 실제로 있었는지 확인
  const viaRelax = cov.voxels.filter((v) => v.covered && v.bestAngleDeg > SURFACE_GRADE_RULES.detail.maxAngleDeg);
  assert.ok(viaRelax.length > 0, `계단 완화(52°~65°)로 찍힌 디딤판 ${viaRelax.length}개`);
  assert.ok(viaRelax.every((v) => v.stairRelax === true), '완화로 찍힌 조각은 stairRelax 로 고정');
  // 계단 조각은 완화 없이(일반 detail 기준)는 기준을 못 채운다 — 완화가 실제로 일했음
  assert.ok(viaRelax.every((v) => !surfaceCovered('detail', v, { stair: false })));
});

test('갱신 지연 — 전 1.86초 → 빌드 33 은 0.18초 (8,000조각 기준)', () => {
  const N = 8000;
  const oldBatch = 640;
  const oldInterval = 0.12;
  const oldRebuild = 0.3;
  const oldWorst = oldInterval * Math.ceil(N / oldBatch) + oldRebuild;
  const newWorst = COVERAGE_TIMING.visibilityIntervalS + COVERAGE_TIMING.overlayRebuildIntervalS;
  assert.ok(Math.abs(oldWorst - 1.86) < 1e-9, `전 ${oldWorst.toFixed(2)}초`);
  assert.ok(Math.abs(newWorst - 0.18) < 1e-9, `후 ${newWorst.toFixed(2)}초`);
  assert.ok(newWorst <= 0.2);
  assert.ok(oldWorst / newWorst > 10);
  // 메시 처리 예산: 12,000 삼각형/0.1초 = 초당 12만 — 앱 규모(로비 12.6만 삼각형)를 1초 남짓에 다 읽는다
  assert.ok(COVERAGE_TIMING.ingestFaceBudget / COVERAGE_TIMING.ingestIntervalS >= 100000);
  // 한 번에 읽는 조각 수·안내 계산 주기 (전에는 60Hz 매 프레임 nearestTarget)
  assert.ok(COVERAGE_TIMING.targetIntervalS >= 0.1);
  assert.ok(COVERAGE_TIMING.featureBudget >= 1000);
});

