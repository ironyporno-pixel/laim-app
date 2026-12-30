// 실행: node --experimental-strip-types --test tests/borderBeam.test.mjs
// 급구 카드 보더 빔 — 밝은 라임 빛줄기 하나가 라임 고리(2px) 위를 한 바퀴(위 → 오른쪽 → 아래 → 왼쪽) 도는 궤적
import test from 'node:test';
import assert from 'node:assert/strict';

import { BEAM_INPUTS, BEAM_STOPS, BORDER_BEAM, beamCornerU, beamOffsets } from '../src/domain/borderBeam.ts';

const W = 300;
const H = 100;
const C = BORDER_BEAM.cometPx;
const HALF = C / 2;
const P = 2 * (W + H);
const at = (s) => beamOffsets(s / P, W, H);
const cornerAt = (s, corner) => beamCornerU(s / P, W, H, corner);

const parse = (c) => c.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/).slice(1).map(Number);

/** 진행 위치 u(0~1)의 빛줄기 알파 — BEAM_STOPS 를 선형 보간 */
const alphaAt = (u) => {
  if (u <= 0 || u >= 1) return 0;
  for (let i = 0; i < BEAM_STOPS.length - 1; i += 1) {
    const a = BEAM_STOPS[i];
    const b = BEAM_STOPS[i + 1];
    if (a.at <= u && u <= b.at) return a.a + (b.a - a.a) * ((u - a.at) / (b.at - a.at));
  }
  return 0;
};

/** 한 변 띠(offset 에서 시작해 comet 길이)가 변 길이 sideLen 안에서 내는 가장 밝은 알파 */
const bandMaxAlpha = (offset, sideLen, comet = C) => {
  let m = 0;
  for (let x = 0; x <= sideLen; x += 1) m = Math.max(m, alphaAt((x - offset) / comet));
  return m;
};

test('보더 빔 상수 — 6.5초/바퀴, 고리 두께 2px, 밝은 라임 계열(파랑 아님)의 은은한 빛줄기', () => {
  assert.ok(BORDER_BEAM.periodMs >= 6000 && BORDER_BEAM.periodMs <= 7000, '주기는 6~7초');
  assert.equal(BORDER_BEAM.rimPx, 2, '빛줄기는 라임 고리 두께(2px)와 같다');
  assert.equal(BORDER_BEAM.cardBorderPx, 1, '고리는 카드 1px 테두리 안쪽에 그려진다');
  assert.ok(BORDER_BEAM.cometPx >= 180 && BORDER_BEAM.cometPx < W, '빛줄기는 길지만 카드 한 변보다 짧다');
  assert.equal(BORDER_BEAM.colors.length, BEAM_STOPS.length);
  assert.ok(BORDER_BEAM.colors.length >= 6);

  // 양 끝은 투명
  assert.equal(parse(BORDER_BEAM.colors[0])[3], 0);
  assert.equal(parse(BORDER_BEAM.colors[BORDER_BEAM.colors.length - 1])[3], 0);

  // 색은 모두 라임 계열 — 초록이 가장 밝고(R·B 보다 G), 파랑 계열(B > G)은 없다
  for (const s of BEAM_STOPS) {
    assert.ok(s.g >= s.r && s.g > s.b, `라임 계열이어야 한다: ${JSON.stringify(s)}`);
  }
  // 밝은 라임 — 꼬리(200,255,62) 보다 밝은 색(R·B 상승)이 있어야 한다
  const peak = BEAM_STOPS.reduce((a, b) => (b.a > a.a ? b : a));
  assert.ok(peak.r >= 230 && peak.b >= 150, `머리 색은 더 밝은 라임: ${JSON.stringify(peak)}`);
  // 과하게 희지 않다 — 코어는 흰색이 아니고, 고리를 살짝 밝히는 정도의 알파(0.4~0.65)
  assert.ok(peak.b <= 215, '코어가 흰색(#FFFFFF)에 가깝지 않다');
  assert.ok(peak.a >= 0.4 && peak.a <= 0.65, `최대 알파는 은은한 정도: ${peak.a}`);
  // 꼬리는 길게 페이드 — 진행률의 뒤쪽 절반 구간에 활성 스톱이 분포한다
  assert.ok(BEAM_STOPS.some((s) => s.at > 0 && s.at <= 0.4 && s.a > 0), '꼬리 쪽에도 약한 빛 스톱');
  // at 은 0 → 1 로 단조 증가
  assert.equal(BEAM_INPUTS[0], 0);
  assert.equal(BEAM_INPUTS[BEAM_INPUTS.length - 1], 1);
  for (let i = 1; i < BEAM_INPUTS.length; i += 1) assert.ok(BEAM_INPUTS[i] > BEAM_INPUTS[i - 1]);
});

test('위 변 — p=0에 왼쪽 끝에서 시작해 p=W/P에 오른쪽 끝에 닿는다', () => {
  assert.equal(at(0).top, -HALF);
  assert.equal(at(W).top, W - HALF);
  assert.ok(at(W / 2).top > at(0).top && at(W / 2).top < at(W).top, '왼쪽에서 오른쪽으로 간다');
  // 위 변이 진행하는 동안 오른쪽·아래·왼쪽 띠는 화면 밖에 있다
  const mid = at(W / 2);
  assert.ok(mid.right <= -C, '오른쪽 띠는 위쪽 밖');
  assert.ok(mid.bottom >= W, '아래 띠는 오른쪽 밖');
  assert.ok(mid.left >= H, '왼쪽 띠는 아래쪽 밖');
});

test('오른쪽 변 — 빛줄기 머리가 모서리에서 다음 변으로 이어진다(위 → 아래)', () => {
  assert.equal(at(W).right, -HALF);
  assert.equal(at(W + H).right, H - HALF);
  assert.ok(at(W + H / 2).right > at(W).right, '위에서 아래로 간다');
  // 위 변 끝에 꼬리가 남아 있고, 아래 변은 꼬리 끝만 걸쳐 사실상 투명하다 = 모서리를 도는 중
  assert.equal(at(W).top, W - HALF);
  assert.ok(bandMaxAlpha(at(W).top, W) > 0.1, '위 변 끝에 꼬리가 남아 있다');
  assert.ok(bandMaxAlpha(at(W).bottom, W) < 0.05, '아래 변은 아직 빛이 없다');
});

test('아래 변은 오른쪽 → 왼쪽, 왼쪽 변은 아래 → 위로 돌아 p=1에 왼쪽 위 모서리에서 끝난다', () => {
  assert.equal(at(W + H).bottom, W - HALF);
  assert.equal(at(2 * W + H).bottom, -HALF);
  assert.ok(at(W + H + 20).bottom < at(W + H).bottom, '아래 변은 오른쪽에서 왼쪽으로');

  assert.equal(at(2 * W + H).left, H - HALF);
  assert.equal(at(P).left, -HALF);
  assert.ok(at(P - 20).left < at(2 * W + H).left, '왼쪽 변은 아래에서 위로');

  // p=1 → p=0 으로 되돌아갈 때: 왼쪽 띠는 위 모서리, 위 띠는 왼쪽 모서리 — 같은 자리에서 이어진다
  assert.equal(at(P).left, at(0).top);
});

test('진행 구간 밖의 띠는 같은 속도로 계속 흘러 화면 밖으로 나간다', () => {
  const topOff = at(W + H).top; // 위 변이 끝난 뒤에도 오른쪽으로 계속 흘러
  assert.ok(topOff > W - C, '위 띠는 오른쪽으로 흘러갔다');
  assert.ok(bandMaxAlpha(topOff, W) < 0.05, '위 변에는 더 이상 빛이 없다');
  const rightBefore = at(0).right; // 오른쪽 변 시작 전에는 위쪽 밖
  assert.ok(rightBefore <= -C);
  const leftAtStart = at(0).left; // 왼쪽 변 시작 전에는 아래쪽 밖
  assert.ok(leftAtStart >= H);
  assert.equal(bandMaxAlpha(rightBefore, H), 0);
  assert.equal(bandMaxAlpha(leftAtStart, H), 0);
  // 한 바퀴 어느 순간에도 빛줄기는 어딘가 한 곳에 있다 — 꼬리가 기니(260px) 짧은 변(100px)을 낀 작은 테스트 카드에서는 안 변에도 옅은 꼬리가 걸칠 수 있다
  for (let i = 0; i < 200; i += 1) {
    const o = beamOffsets(i / 200, W, H);
    const bright = [
      bandMaxAlpha(o.top, W) >= 0.08,
      bandMaxAlpha(o.right, H) >= 0.08,
      bandMaxAlpha(o.bottom, W) >= 0.08,
      bandMaxAlpha(o.left, H) >= 0.08,
    ].filter(Boolean).length;
    assert.ok(bright >= 1 && bright <= 3, `p=${i / 200}: 밝게 보이는 변 ${bright}개`);
  }
});

test('모서리 원호 — 꼭짓점에 빛줄기 머리가 오면 u=1, 꼬리가 떠나면 u=0, 멀면 투명(0 또는 1)', () => {
  // 꼭짓점 경로 위치: TL 0, TR W, BR W+H, BL 2W+H
  const verts = [0, W, W + H, 2 * W + H];
  for (let k = 0; k < 4; k += 1) {
    // 머리가 꼭짓점에 오는 순간 s = sv - HALF → d = HALF → u = 1
    assert.ok(Math.abs(cornerAt(verts[k] - HALF, k) - 1) < 1e-9, `corner ${k}: 머리 도착 u=1`);
    // 빛줄기 중심이 꼭짓점 위에 있을 때 s = sv → u = 0.5
    assert.ok(Math.abs(cornerAt(verts[k], k) - 0.5) < 1e-9, `corner ${k}: 중심 u=0.5`);
    // 꼬리 끝이 떠나는 순간 s = sv + HALF → u = 0
    assert.ok(Math.abs(cornerAt(verts[k] + HALF, k) - 0) < 1e-9, `corner ${k}: 꼬리 떠남 u=0`);
    // 빛줄기가 반 바퀴 떨어져 있으면 0 또는 1(양 끝 = 투명)
    const far = cornerAt(verts[k] + P / 2, k);
    assert.ok(far === 0 || far === 1, `corner ${k}: 멀면 투명 (${far})`);
  }
  // TL 모서리는 p=0 과 p=1 에서 같은 상태로 이어진다(한 바퀴 매끄럽게 반복)
  assert.ok(Math.abs(cornerAt(0, 0) - cornerAt(P, 0)) < 1e-9);
  // 잘못된 크기면 투명값(1)으로 안전하게
  assert.equal(beamCornerU(0.3, 0, 100, 0), 1);
  assert.equal(beamCornerU(0.3, 100, 0, 0), 1);
  assert.equal(beamCornerU(Number.NaN, 100, 100, 0), 1);
});

test('크기가 없거나 잘못된 값이면 모두 화면 밖으로 안전하게 돌려준다', () => {
  for (const bad of [
    beamOffsets(0.3, 0, 100),
    beamOffsets(0.3, 100, 0),
    beamOffsets(Number.NaN, 100, 100),
    beamOffsets(0.5, 100, 100, 0),
  ]) {
    assert.deepEqual(bad, { top: -C, right: -C, bottom: -C, left: -C });
  }
});
