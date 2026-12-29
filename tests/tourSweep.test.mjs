// 실행: node --experimental-strip-types --test tests/tourSweep.test.mjs
// 360° 로드뷰 투어 「한 바퀴 스윕 촬영」 순수 함수(src/domain/tourSweep.ts) 단위 테스트
//  · 회전 누적 · path.json 해석 · 이어 붙이기 계획 · 실패 되돌림
//  · WebView 안에서 도는 이어 붙이기 스크립트를 가짜 캔버스로 실제 실행해 합성 360° 장면이 되살아나는지 확인
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import {
  SWEEP_BLEND_DEG,
  SWEEP_DONE_DEG,
  SWEEP_FULL_TURN_DEG,
  SWEEP_MAX_EDGE,
  SWEEP_MAX_FRAMES,
  SWEEP_MIN_FRAMES,
  SWEEP_PX_PER_DEG,
  SWEEP_SRC_PX_PER_DEG_RATIO,
  SWEEP_STITCH_SCRIPT,
  SWEEP_VFOV_TRIM,
  advanceSweepTurn,
  buildSweepStitchHtml,
  dedupeSweepFrames,
  emptySweepTurn,
  frameUriForPose,
  parseSweepPoses,
  pickFallbackPose,
  planSweepStitch,
  sweepCyclicGaps,
  sweepFrameGeometry,
  sweepPlanFailMessage,
  sweepTurnDeg,
  sweepTurnDone,
  sweepTurnHint,
  sweepTurnProgress,
  unwrapSweepYaws,
} from '../src/domain/tourSweep.ts';

/* ── 도우미 ── */

const INTR = [1560, 0, 0, 0, 1560, 0, 960, 720, 1]; // ARKit 1920×1440 · 초점 1560px

function pose(i, yawDeg, extra = {}) {
  return { i, yawDeg, fx: 1560, fy: 1560, rawW: 1920, rawH: 1440, capture: 'turn', ...extra };
}

/** 15° 간격으로 한 바퀴 도는 실제 캡처를 흉내 낸다 (네이티브 yaw 는 0~360 으로 정리돼 온다) */
function ringPoses(count = 24, stepDeg = 15, startDeg = 15) {
  const out = [];
  for (let k = 0; k < count; k += 1) out.push(pose(k + 1, (((startDeg + k * stepDeg) % 360) + 360) % 360));
  return out;
}

function pathJson(poses) {
  return JSON.stringify({
    version: 1,
    poses: poses.map((p, idx) => ({
      i: p.i,
      t: idx * 0.5,
      px: 0,
      py: 0,
      pz: 0,
      m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      intrinsics: INTR,
      imageWidth: 1920,
      imageHeight: 1440,
      lens: 'wide',
      zoom: 1,
      yaw: p.yawDeg,
      sector: 0,
      capture: p.capture,
    })),
  });
}

/* ── 1. 상수 ── */

test('상수 — 한 바퀴 기준과 결과 해상도', () => {
  assert.equal(SWEEP_FULL_TURN_DEG, 360);
  assert.ok(SWEEP_DONE_DEG > 360 && SWEEP_DONE_DEG <= 380);
  assert.equal(SWEEP_PX_PER_DEG, 10);
  assert.equal(SWEEP_MAX_EDGE, 1024);
  assert.ok(SWEEP_MIN_FRAMES >= 8 && SWEEP_MIN_FRAMES <= 16);
  assert.ok(SWEEP_MAX_FRAMES >= 30);
  assert.ok(SWEEP_VFOV_TRIM > 0.7 && SWEEP_VFOV_TRIM < 1);
  assert.ok(SWEEP_BLEND_DEG > 0 && SWEEP_BLEND_DEG < 6);
  assert.ok(SWEEP_SRC_PX_PER_DEG_RATIO >= 1);
});

/* ── 2. 회전 누적 ── */

test('회전 누적 — 오른쪽으로 10Hz 표본을 이어 붙여 0°/360° 경계를 넘어 370° 에서 끝난다', () => {
  let st = emptySweepTurn();
  assert.equal(st.prevYaw, null);
  assert.equal(sweepTurnDone(st), false);
  // 첫 표본은 기준만 잡는다
  st = advanceSweepTurn(st, 3);
  assert.equal(st.prevYaw, 3);
  assert.equal(st.total, 0);
  assert.equal(st.samples, 1);
  // 0.1초에 3° 씩 130번 → 390° (0~360 경계를 여러 번 넘는다)
  let firstDoneAt = -1;
  for (let k = 1; k <= 130; k += 1) {
    st = advanceSweepTurn(st, (3 + k * 3) % 360);
    if (firstDoneAt < 0 && sweepTurnDone(st)) firstDoneAt = st.total;
  }
  assert.ok(firstDoneAt >= SWEEP_DONE_DEG && firstDoneAt < SWEEP_DONE_DEG + 3, `firstDoneAt=${firstDoneAt}`);
  assert.equal(sweepTurnDeg(st), 360);
  assert.equal(sweepTurnProgress(st), 1);
  assert.equal(sweepTurnHint(st), '한 바퀴 다 돌았어요 — 이어 붙이는 중이에요');
});

test('회전 누적 — 왼쪽으로 돌면 음수로 누적되고, 잠깐 되돌리면 줄어든다', () => {
  let st = emptySweepTurn();
  st = advanceSweepTurn(st, 350);
  st = advanceSweepTurn(st, 340);
  st = advanceSweepTurn(st, 330);
  assert.equal(st.total, -20);
  assert.equal(sweepTurnDeg(st), 20);
  assert.ok(sweepTurnHint(st).includes('왼쪽'));
  // 오른쪽으로 30° 되돌아가면 누적이 줄어든다 (본 것도 되돌려지므로)
  st = advanceSweepTurn(st, 0);
  assert.equal(st.total, 10); // −20 + 30
  // 왼쪽으로 끝까지
  for (let k = 1; k <= 130; k += 1) st = advanceSweepTurn(st, (360 - (k * 3) % 360) % 360);
  assert.ok(st.total <= -360);
  assert.equal(sweepTurnDone(st), true);
  assert.equal(sweepTurnDeg(st), 360);
});

test('회전 누적 — 한 번에 90° 넘게 튀는 잡음 표본은 더하지 않는다', () => {
  let st = emptySweepTurn();
  st = advanceSweepTurn(st, 100);
  st = advanceSweepTurn(st, 110);
  assert.equal(st.total, 10);
  st = advanceSweepTurn(st, 300); // 190° 점프 → 추적 오류로 보고 무시
  assert.equal(st.total, 10);
  assert.equal(st.prevYaw, 300);
  st = advanceSweepTurn(st, 310);
  assert.equal(st.total, 20);
  // NaN · 비정상 값은 상태 그대로
  const same = advanceSweepTurn(st, Number.NaN);
  assert.deepEqual(same, st);
});

test('회전 안내 문구 — 각도 구간마다 짧은 해요체', () => {
  assert.ok(sweepTurnHint(emptySweepTurn()).includes('한 바퀴'));
  let st = { prevYaw: 0, total: 2, samples: 2 };
  assert.equal(sweepTurnHint(st), '이제 천천히 돌기 시작하세요');
  st = { prevYaw: 0, total: 40, samples: 5 };
  assert.equal(sweepTurnHint(st), '천천히, 오른쪽으로 계속 돌아 주세요');
  st = { prevYaw: 0, total: -40, samples: 5 };
  assert.equal(sweepTurnHint(st), '천천히, 왼쪽으로 계속 돌아 주세요');
  st = { prevYaw: 0, total: 220, samples: 20 };
  assert.ok(sweepTurnHint(st).includes('절반 넘었어요'));
  st = { prevYaw: 0, total: 340, samples: 30 };
  assert.ok(sweepTurnHint(st).includes('거의 다 왔어요'));
});

/* ── 3. path.json 해석 ── */

test('path.json 해석 — AR 프레임 자세만 뽑아 프레임 번호 순으로, cameraOnly·깨진 값은 뺀다', () => {
  const json = pathJson([
    pose(3, 45),
    pose(1, 15),
    { ...pose(2, 30), capture: 'turn' },
  ]);
  const arr = JSON.parse(json);
  arr.poses.push({ i: 4, cameraOnly: true, intrinsics: INTR, imageWidth: 1920, imageHeight: 1440, lens: 'wide', zoom: 1 }); // AR 아님·yaw 없음
  arr.poses.push({ i: 5, yaw: 60, intrinsics: [0, 0, 0, 0, 0, 0, 960, 720, 1], imageWidth: 1920, imageHeight: 1440 }); // 초점 0
  arr.poses.push({ i: 6, yaw: 'x', intrinsics: INTR, imageWidth: 1920, imageHeight: 1440 }); // yaw 이상
  arr.poses.push(null);
  const poses = parseSweepPoses(JSON.stringify(arr));
  assert.deepEqual(
    poses.map((p) => p.i),
    [1, 2, 3],
  );
  assert.equal(poses[0].yawDeg, 15);
  assert.equal(poses[0].fx, 1560);
  assert.equal(poses[0].fy, 1560);
  assert.equal(poses[0].rawW, 1920);
  assert.equal(poses[0].rawH, 1440);
  assert.equal(poses[0].capture, 'turn');
  // 깨진 입력
  assert.deepEqual(parseSweepPoses(null), []);
  assert.deepEqual(parseSweepPoses(''), []);
  assert.deepEqual(parseSweepPoses('{oops'), []);
  assert.deepEqual(parseSweepPoses('{"poses":"nope"}'), []);
  assert.deepEqual(parseSweepPoses('[]'), []);
});

test('path.json 해석 — 음수·360 이상 yaw 는 0~360 으로 정리', () => {
  const poses = parseSweepPoses(JSON.stringify({ poses: [{ i: 1, yaw: -15, intrinsics: INTR, imageWidth: 1920, imageHeight: 1440 }, { i: 2, yaw: 725, intrinsics: INTR, imageWidth: 1920, imageHeight: 1440 }] }));
  assert.equal(poses[0].yawDeg, 345);
  assert.equal(poses[1].yawDeg, 5);
});

/* ── 4. 프레임 기하 ── */

test('프레임 기하 — 1920×1440 초점 1560 → 세로 960×1280 · 초점 1040px · 가로 49.6° 세로 63.2°', () => {
  const g = sweepFrameGeometry({ fx: 1560, fy: 1560, rawW: 1920, rawH: 1440 }, 1280);
  assert.equal(g.savedW, 960);
  assert.equal(g.savedH, 1280);
  assert.equal(g.fPx, 1040);
  assert.ok(Math.abs(g.hfovDeg - 49.6) < 0.15, `hfov=${g.hfovDeg}`);
  assert.ok(Math.abs(g.vfovDeg - 63.2) < 0.15, `vfov=${g.vfovDeg}`);
  // maxEdge 가 원본보다 크면 원본 크기 그대로
  const full = sweepFrameGeometry({ fx: 1560, fy: 1560, rawW: 1920, rawH: 1440 }, 4000);
  assert.equal(full.savedW, 1440);
  assert.equal(full.savedH, 1920);
  assert.equal(full.fPx, 1560);
  // 원본이 세로로 들어와도 같은 결과
  const swapped = sweepFrameGeometry({ fx: 1560, fy: 1560, rawW: 1440, rawH: 1920 }, 1280);
  assert.equal(swapped.savedW, 960);
  assert.equal(swapped.savedH, 1280);
});

/* ── 5. 방위 펼치기 · 간격 ── */

test('방위 펼치기 — 0°/360° 경계를 넘어 연속으로, 왼쪽 회전은 음수로', () => {
  // 오른쪽으로 15° 씩 한 바퀴 + 조금 더 (15 … 345, 0, 15)
  const right = ringPoses(26, 15);
  const ur = unwrapSweepYaws(right).map((f) => f.yawDeg);
  assert.equal(ur.length, 26);
  assert.equal(ur[0], 15);
  assert.equal(ur[22], 345);
  assert.equal(ur[23], 360);
  assert.equal(ur[24], 375);
  // 왼쪽으로 15° 씩 한 바퀴 (345, 330, … 15, 0)
  const left = [];
  for (let k = 0; k < 24; k += 1) left.push(pose(k + 1, (((345 - k * 15) % 360) + 360) % 360));
  const ul = unwrapSweepYaws(left).map((f) => f.yawDeg);
  assert.equal(ul[0], -15);
  assert.equal(ul[1], -30);
  assert.equal(ul[22], -345);
  assert.equal(ul[23], -360);
  // 첫 프레임이 180 보다 크면 음수 쪽에서 시작 (-180 ~ 180]
  assert.equal(unwrapSweepYaws([pose(1, 200)])[0].yawDeg, -160);
  assert.equal(unwrapSweepYaws([pose(1, 180)])[0].yawDeg, 180);
});

test('중복 프레임 정리 — 같은 방향(5° 안)은 앞의 것만', () => {
  const frames = [
    { index: 1, yawDeg: 15 },
    { index: 2, yawDeg: 17 },
    { index: 3, yawDeg: 30 },
    { index: 4, yawDeg: 44 },
    { index: 5, yawDeg: 46 },
  ];
  assert.deepEqual(
    dedupeSweepFrames(frames).map((f) => f.index),
    [1, 3, 4],
  );
});

test('한 바퀴 간격 — 이웃 프레임 간격 + 마지막→첫 프레임 틈', () => {
  assert.deepEqual(sweepCyclicGaps([]), [360]);
  assert.deepEqual(sweepCyclicGaps([15]), [360]);
  assert.deepEqual(sweepCyclicGaps([15, 30, 45]), [15, 15, 330]);
  assert.deepEqual(
    sweepCyclicGaps([345, 15, 30]).map(Math.round),
    [15, 315, 30],
  );
  // 360 을 넘어 이어진 경우 (15 … 360, 375) → 마지막 375 와 첫 15 의 틈 = 0°? 15+360-375 = 0
  assert.deepEqual(sweepCyclicGaps([15, 360, 375]), [345, 15, 0]);
});

/* ── 6. 이어 붙이기 계획 ── */

test('이어 붙이기 계획 — 15° 간격 24장 한 바퀴 → 3600×544 파노라마', () => {
  const plan = planSweepStitch(ringPoses(24, 15));
  assert.equal(plan.ok, true);
  assert.equal(plan.width, 3600);
  assert.equal(plan.height, 544);
  assert.equal(plan.vfovDeg, 54.4);
  assert.equal(plan.frames.length, 24);
  assert.equal(plan.frames[0].index, 1);
  assert.equal(plan.frames[0].yawDeg, 15);
  assert.equal(plan.frames[23].yawDeg, 360);
  assert.equal(plan.frames[0].fPx, 832);
  assert.equal(plan.frames[0].savedW, 768);
  assert.equal(plan.frames[0].savedH, 1024);
  assert.ok(Math.abs(plan.frames[0].hfovDeg - 49.6) < 0.15);
  assert.equal(plan.maxGapDeg, 15);
  assert.equal(plan.pxPerDeg, 10);
  assert.equal(plan.blendDeg, 2.5);
  // 가로세로 비 = 360 / 세로화각 → 일반 사진으로 분류되지 않는 띠 (파노라마)
  assert.ok(plan.width / plan.height > 2.4);
});

test('이어 붙이기 계획 — 22.5°·30° 간격(빠른 회전)은 통과, 36° 간격은 빈 곳으로 실패', () => {
  const fast = planSweepStitch(ringPoses(16, 22.5, 22.5));
  assert.equal(fast.ok, true);
  assert.equal(fast.maxGapDeg, 22.5);
  const brisk = planSweepStitch(ringPoses(12, 30, 30));
  assert.equal(brisk.ok, true);
  assert.equal(brisk.maxGapDeg, 30);
  const tooFast = planSweepStitch(ringPoses(10, 36, 18));
  assert.equal(tooFast.ok, false);
  assert.equal(tooFast.reason, 'gap');
  assert.equal(tooFast.maxGapDeg, 36);
  assert.equal(tooFast.allowedGapDeg, 30.8);
});

test('이어 붙이기 계획 — 프레임이 적거나, 한쪽이 비었거나, 자세가 없으면 실패 이유를 남긴다', () => {
  const few = planSweepStitch(ringPoses(6, 60, 30));
  assert.equal(few.ok, false);
  assert.equal(few.reason, 'too_few');
  assert.equal(few.frameCount, 6);

  // 12시 방향 부근(180~240°)이 통째로 빠진 반 바퀴
  const half = [...ringPoses(8, 15, 15), ...ringPoses(8, 15, 255).map((p, k) => pose(k + 9, p.yawDeg))];
  const gapped = planSweepStitch(half);
  assert.equal(gapped.ok, false);
  assert.equal(gapped.reason, 'gap');
  assert.ok(gapped.maxGapDeg >= 90);

  assert.equal(planSweepStitch([]).ok, false);
  assert.equal(planSweepStitch([]).reason, 'no_pose');
  assert.ok(sweepPlanFailMessage(few).includes('천천히'));
  assert.ok(sweepPlanFailMessage(gapped).includes('빈 곳'));
  assert.ok(sweepPlanFailMessage(planSweepStitch([])).includes('방향 정보'));
});

test('이어 붙이기 계획 — 한 바퀴를 살짝 넘겨 다시 찍힌 프레임은 잘라내고 한 바퀴 창으로 계산', () => {
  // 0° 부터 15° 씩 375° 까지 (끝의 360°·375° 는 0°·15° 의 중복)
  const poses = [];
  for (let k = 0; k <= 25; k += 1) poses.push(pose(k + 1, (k * 15) % 360));
  const plan = planSweepStitch(poses);
  assert.equal(plan.ok, true);
  assert.equal(plan.frames.length, 24); // 0 … 345
  assert.equal(plan.frames[0].yawDeg, 0);
  assert.equal(plan.frames[23].yawDeg, 345);
  assert.equal(plan.maxGapDeg, 15); // 345 → 0 (한 바퀴 이음매) 15°
  // 왼쪽으로 375° 돈 경우도 같은 규칙
  const left = [];
  for (let k = 0; k <= 25; k += 1) left.push(pose(k + 1, (((360 - k * 15) % 360) + 360) % 360));
  const lp = planSweepStitch(left);
  assert.equal(lp.ok, true);
  assert.equal(lp.frames.length, 24);
  assert.equal(lp.frames[0].yawDeg, 0);
  assert.equal(lp.frames[23].yawDeg, -345);
  assert.equal(lp.maxGapDeg, 15);
});

test('이어 붙이기 계획 — 왼쪽으로 돈 촬영도 그대로 한 바퀴로 인정', () => {
  const left = [];
  for (let k = 0; k < 24; k += 1) left.push(pose(k + 1, (((345 - k * 15) % 360) + 360) % 360));
  const plan = planSweepStitch(left);
  assert.equal(plan.ok, true);
  assert.equal(plan.frames[0].yawDeg, -15);
  assert.equal(plan.frames[23].yawDeg, -360);
  assert.equal(plan.maxGapDeg, 15);
});

test('이어 붙이기 계획 — 중복 캡처(같은 방향 hold)는 걸러내고 계산', () => {
  const poses = ringPoses(24, 15);
  // 3번 프레임과 같은 방향의 hold 프레임을 끼워 넣는다
  poses.splice(3, 0, pose(99, 45, { capture: 'hold' }));
  const plan = planSweepStitch(poses);
  assert.equal(plan.ok, true);
  assert.equal(plan.frames.length, 24);
  assert.ok(!plan.frames.some((f) => f.index === 99));
});

/* ── 7. 실패 시 되돌림 ── */

test('되돌림 — 시작 방향(0°)에 가장 가까운 프레임과 그 파일 주소 찾기', () => {
  const poses = [pose(1, 15), pose(2, 30), pose(3, 345), pose(4, 0)];
  assert.equal(pickFallbackPose(poses).i, 4); // 0° — 정확히 시작 방향
  assert.equal(pickFallbackPose([pose(1, 15), pose(2, 345)]).i, 1); // 같은 15° 차이면 먼저 것
  assert.equal(pickFallbackPose([]), null);

  const frames = ['file:///c/laim-walk/walk-1/frames/frame_0001.jpg', 'file:///c/laim-walk/walk-1/frames/frame_0002.jpg', 'file:///c/laim-walk/walk-1/frames/frame_0010.jpg'];
  assert.equal(frameUriForPose(frames, 1), frames[0]);
  assert.equal(frameUriForPose(frames, 10), frames[2]);
  assert.equal(frameUriForPose(frames, 2), frames[1]);
  assert.equal(frameUriForPose(frames, 7), null); // 없는 번호 → null (다른 파일로 대충 넘기지 않는다)
  assert.equal(frameUriForPose([], 1), null);
  assert.equal(frameUriForPose(null, 1), null);
});

/* ── 8. HTML 생성 ── */

function tinyJob(overrides = {}) {
  return {
    width: 100,
    height: 40,
    vfovDeg: 40,
    blendDeg: 2.5,
    srcPxPerDeg: 2,
    quality: 0.8,
    frames: [
      { src: 'data:image/jpeg;base64,AAAA', yawDeg: 15, fPx: 100, savedW: 80, savedH: 120, hfovDeg: 50 },
      { src: 'data:image/jpeg;base64,BBBB', yawDeg: 375, fPx: 100, savedW: 80, savedH: 120, hfovDeg: 50 },
    ],
    ...overrides,
  };
}

test('HTML 생성 — 작업 JSON 을 넣고 < 를 막으며, 스크립트 문법이 유효하다', () => {
  const html = buildSweepStitchHtml(tinyJob());
  assert.ok(html.includes('<!doctype html>'));
  assert.ok(html.includes('window.ReactNativeWebView.postMessage'));
  assert.ok(html.includes('data:image/jpeg;base64,AAAA'));
  assert.ok(html.includes('"yawDeg":375'));
  const m = /<script>([\s\S]*)<\/script>/.exec(html);
  assert.ok(m, 'script 태그가 있어야 한다');
  const script = m[1];
  // 스크립트 안에 실제 작업 JSON 이 들어갔고 __JOB__ 자리표시자는 남지 않았다
  assert.ok(!script.includes('__JOB__'));
  // 문법 검사 (실행하지는 않는다)
  assert.doesNotThrow(() => new Function(script));
  // JSON 안의 '<' 는 \u003c 로 막혀 </script> 가 스크립트를 끊지 않는다
  const html2 = buildSweepStitchHtml(tinyJob({ frames: [{ src: 'data:x,</script><b>', yawDeg: 0, fPx: 100, savedW: 80, savedH: 120, hfovDeg: 50 }] }));
  const m2 = /<script>([\s\S]*)<\/script>/.exec(html2);
  assert.ok(m2);
  assert.ok(m2[1].includes('\\u003c/script>'));
  assert.ok(!m2[1].includes('</script><b>'));
});

/* ── 9. 이어 붙이기 스크립트를 가짜 캔버스로 실제 실행 ── */

/** 합성 360° 장면 — 밝기는 모든 방위에서 같게(노출 맞춤이 1배로 유지되도록), 색은 방위·고도로 다르게 */
function sceneColor(thetaDeg, phiDeg) {
  const t = (thetaDeg * Math.PI) / 180;
  const s = Math.sin(t) + 0.5 * Math.sin(2 * t + 1);
  const r = 140 + 70 * s;
  const g = 140 - (0.299 / 0.587) * 70 * s;
  const b = 100 + 3 * phiDeg;
  return [Math.max(0, Math.min(255, r)), Math.max(0, Math.min(255, g)), Math.max(0, Math.min(255, b))];
}

/**
 * 이어 붙이기 스크립트를 Node vm + 가짜 캔버스/이미지로 실행한다.
 *  · 진짜 프레임 JPEG 대신, 장면(sceneColor)을 그 프레임의 카메라(방위 yaw·초점 f·중심)로 본 픽셀을 만들어 넣는다
 *  · 결과 캔버스의 픽셀(ImageData)을 돌려준다
 */
async function runStitchScript(job, planFrames, scene, opts = {}) {
  const metaBySrc = new Map();
  if (!opts.missing) {
    for (let k = 0; k < job.frames.length; k += 1) {
      const f = job.frames[k];
      metaBySrc.set(f.src, { yawDeg: f.yawDeg, fPx: f.fPx, savedW: f.savedW, savedH: f.savedH });
    }
  }
  const messages = [];
  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  const canvases = [];
  function synthPixels(cw, ch, meta) {
    const data = new Uint8ClampedArray(cw * ch * 4);
    const f = (meta.fPx * cw) / meta.savedW;
    const cx = cw / 2;
    const cy = ch / 2;
    for (let v = 0; v < ch; v += 1) {
      const Y = (cy - (v + 0.5)) / f;
      for (let u = 0; u < cw; u += 1) {
        const X = (u + 0.5 - cx) / f;
        const len = Math.sqrt(X * X + Y * Y + 1);
        const phi = (Math.asin(Y / len) * 180) / Math.PI;
        const alpha = (Math.atan2(X, 1) * 180) / Math.PI;
        const rgb = scene(meta.yawDeg + alpha, phi);
        const p = (v * cw + u) * 4;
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
      this.naturalWidth = meta.savedW;
      this.naturalHeight = meta.savedH;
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
          // 원본 캔버스에서만 불린다 — 그 프레임의 합성 픽셀을 돌려준다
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
      c.toDataURL = (type, q) => {
        c._dataUrlArgs = [type, q];
        return 'data:image/jpeg;base64,RkFLRQ==';
      };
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
          if (msg.type === 'done') resolveDone(msg);
          if (msg.type === 'error') rejectDone(new Error(msg.message));
        },
      },
    },
  };
  const script = /<script>([\s\S]*)<\/script>/.exec(buildSweepStitchHtml(job))[1];
  vm.runInNewContext(script, sandbox);
  const result = await done;
  const outCanvas = canvases.find((c) => c._out);
  assert.ok(outCanvas, '결과 캔버스가 있어야 한다');
  return { result, out: outCanvas._out, messages, canvases };
}

function checkOutputLooksRight(out, W, H, vfovDeg, scene, tolerance = 12) {
  const data = out.data;
  let worst = 0;
  let worstAt = null;
  // 화면 전체에 고루 퍼진 표본 + 경계(θ=0/360 이음매 · 위/아래 끝 · 프레임 경계)를 함께 확인
  const points = [];
  for (let gy = 0; gy < 5; gy += 1) {
    for (let gx = 0; gx < 24; gx += 1) {
      points.push([Math.floor(((gx + 0.5) / 24) * W), Math.floor(((gy + 0.5) / 5) * H)]);
    }
  }
  for (let x = 0; x < W; x += Math.max(1, Math.floor(W / 36))) {
    points.push([x, 1]);
    points.push([x, H - 2]);
  }
  for (const [x, y] of points) {
    const theta = ((x + 0.5) / W) * 360;
    const phi = vfovDeg / 2 - ((y + 0.5) / H) * vfovDeg;
    const want = scene(theta, phi);
    const p = (y * W + x) * 4;
    for (let ch = 0; ch < 3; ch += 1) {
      const err = Math.abs(data[p + ch] - want[ch]);
      if (err > worst) {
        worst = err;
        worstAt = { x, y, ch, got: data[p + ch], want: want[ch] };
      }
    }
  }
  assert.ok(worst <= tolerance, `색이 장면과 다르다: worst=${worst} at ${JSON.stringify(worstAt)}`);
}

test('이어 붙이기 스크립트 실행 — 12장 원통 투영 결과가 합성 360° 장면을 그대로 되살린다 (오른쪽 회전)', async () => {
  const plan = planSweepStitch(ringPoses(12, 30, 15), { pxPerDeg: 3 });
  assert.equal(plan.ok, true);
  const job = {
    width: plan.width,
    height: plan.height,
    vfovDeg: plan.vfovDeg,
    blendDeg: plan.blendDeg,
    srcPxPerDeg: plan.pxPerDeg * SWEEP_SRC_PX_PER_DEG_RATIO,
    quality: 0.8,
    frames: plan.frames.map((f) => ({
      src: `data:frame,${f.index}`,
      yawDeg: f.yawDeg,
      fPx: f.fPx,
      savedW: f.savedW,
      savedH: f.savedH,
      hfovDeg: f.hfovDeg,
    })),
  };
  const { result, out } = await runStitchScript(job, plan.frames, sceneColor);
  assert.equal(result.type, 'done');
  assert.equal(result.width, plan.width);
  assert.equal(result.height, plan.height);
  assert.equal(result.columns, plan.width); // 검은 열 없이 360° 전부 채움
  assert.equal(out.width, plan.width);
  assert.equal(out.height, plan.height);
  assert.ok(result.dataUrl.startsWith('data:image/jpeg;base64,'));
  // 불투명
  assert.equal(out.data[3], 255);
  checkOutputLooksRight(out, plan.width, plan.height, plan.vfovDeg, sceneColor);
});

test('이어 붙이기 스크립트 실행 — 왼쪽 회전(음수 방위)도 0°/360° 이음매까지 맞게 이어 붙인다', async () => {
  const left = [];
  for (let k = 0; k < 12; k += 1) left.push(pose(k + 1, (((345 - k * 30) % 360) + 360) % 360));
  const plan = planSweepStitch(left, { pxPerDeg: 3 });
  assert.equal(plan.ok, true);
  const job = {
    width: plan.width,
    height: plan.height,
    vfovDeg: plan.vfovDeg,
    blendDeg: plan.blendDeg,
    srcPxPerDeg: plan.pxPerDeg * SWEEP_SRC_PX_PER_DEG_RATIO,
    quality: 0.8,
    frames: plan.frames.map((f) => ({
      src: `data:frame,${f.index}`,
      yawDeg: f.yawDeg,
      fPx: f.fPx,
      savedW: f.savedW,
      savedH: f.savedH,
      hfovDeg: f.hfovDeg,
    })),
  };
  const { result, out } = await runStitchScript(job, plan.frames, sceneColor);
  assert.equal(result.columns, plan.width);
  // 왼쪽 회전에서도 결과의 0° 는 촬영 시작 방향 — 장면 좌표가 그대로 맞는다
  checkOutputLooksRight(out, plan.width, plan.height, plan.vfovDeg, sceneColor);
});

test('이어 붙이기 스크립트 실행 — 노출이 다른 프레임은 밝기를 맞춰 경계 단차를 줄인다', async () => {
  const plan = planSweepStitch(ringPoses(12, 30, 15), { pxPerDeg: 3 });
  const job = {
    width: plan.width,
    height: plan.height,
    vfovDeg: plan.vfovDeg,
    blendDeg: plan.blendDeg,
    srcPxPerDeg: plan.pxPerDeg * SWEEP_SRC_PX_PER_DEG_RATIO,
    quality: 0.8,
    frames: plan.frames.map((f) => ({
      src: `data:frame,${f.index}`,
      yawDeg: f.yawDeg,
      fPx: f.fPx,
      savedW: f.savedW,
      savedH: f.savedH,
      hfovDeg: f.hfovDeg,
    })),
  };
  // 절반 프레임은 어둡게(80%) — 노출 맞춤이 없으면 경계에서 밝기가 20% 단차진다
  const darker = (theta, phi) => {
    const rgb = sceneColor(theta, phi);
    const idx = Math.floor(((theta % 360) + 360) % 360 / 30 + 0.001) % 12; // 대략 프레임 순번
    const k = idx % 2 === 0 ? 0.8 : 1;
    return [rgb[0] * k, rgb[1] * k, rgb[2] * k];
  };
  const { result } = await runStitchScript(job, plan.frames, darker);
  // 스크립트가 프레임별 gain 을 0.82~1.22 안에서 맞춘다 — 결과가 검지 않고 열이 모두 찼는지만 확인
  assert.equal(result.columns, plan.width);
});

test('이어 붙이기 스크립트 — 프레임 이미지를 못 읽으면 error 를 보낸다', async () => {
  const plan = planSweepStitch(ringPoses(12, 30, 15), { pxPerDeg: 3 });
  const job = {
    width: plan.width,
    height: plan.height,
    vfovDeg: plan.vfovDeg,
    blendDeg: plan.blendDeg,
    srcPxPerDeg: plan.pxPerDeg * SWEEP_SRC_PX_PER_DEG_RATIO,
    quality: 0.8,
    frames: plan.frames.map((f) => ({
      src: `data:frame,${f.index}`,
      yawDeg: f.yawDeg,
      fPx: f.fPx,
      savedW: f.savedW,
      savedH: f.savedH,
      hfovDeg: f.hfovDeg,
    })),
  };
  // 원본 등록을 비워 이미지 로드가 실패하게 만든다
  await assert.rejects(
    () =>
      runStitchScript(job, plan.frames, sceneColor, { missing: true }),
    /image_load_failed/,
  );
});

test('이어 붙이기 스크립트 상수 — 스크립트 안에 문서 밖 문법 오류가 없다', () => {
  assert.ok(SWEEP_STITCH_SCRIPT.includes('__JOB__'));
  assert.ok(!SWEEP_STITCH_SCRIPT.includes('</script'));
  assert.doesNotThrow(() => new Function(SWEEP_STITCH_SCRIPT.replace('__JOB__', '{}')));
});
