// 실행: node --experimental-strip-types --test tests/borderBeam.test.mjs
// 급구 카드 보더 빔 — 파란 빛줄기 하나가 테두리를 한 바퀴(위 → 오른쪽 → 아래 → 왼쪽) 도는 궤적
import test from 'node:test';
import assert from 'node:assert/strict';

import { BORDER_BEAM, beamOffsets } from '../src/domain/borderBeam.ts';

const W = 300;
const H = 100;
const C = BORDER_BEAM.cometPx;
const HALF = C / 2;
const P = 2 * (W + H);
const at = (s) => beamOffsets(s / P, W, H);

test('보더 빔 상수 — 한 바퀴 3~4초, 테두리 2px, 파란 계열(#4AA8FF~#8FD8FF) 빛줄기', () => {
  assert.ok(BORDER_BEAM.periodMs >= 3000 && BORDER_BEAM.periodMs <= 4000, '주기는 3~4초');
  assert.equal(BORDER_BEAM.rimPx, 2);
  assert.ok(BORDER_BEAM.cometPx >= 60 && BORDER_BEAM.cometPx < W, '빛줄기는 카드 한 변보다 짧다');
  assert.ok(BORDER_BEAM.colors.length >= 4);
  assert.equal(BORDER_BEAM.colors[0], 'rgba(74,168,255,0)');
  assert.equal(BORDER_BEAM.colors[BORDER_BEAM.colors.length - 1], 'rgba(74,168,255,0)');
  assert.ok(BORDER_BEAM.colors.some((c) => c.includes('143,216,255')), '밝은 하늘색 #8FD8FF 포함');
  assert.ok(BORDER_BEAM.colors.some((c) => c.includes('74,168,255')), '파랑 #4AA8FF 포함');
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
  // 꼬리가 위 변 끝에 남아 있고, 아래 변 띠는 아직 화면 오른쪽 밖에 있다 = 모서리를 도는 중
  assert.equal(at(W).top, W - HALF);
  assert.ok(at(W).bottom > W);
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
  const topOff = at(W + H).top; // 위 변이 끝난 뒤에도 오른쪽으로 계속
  assert.ok(topOff > W, '위 띠는 오른쪽 밖');
  const rightBefore = at(0).right; // 오른쪽 변 시작 전에는 위쪽 밖
  assert.ok(rightBefore <= -C);
  const leftAtStart = at(0).left; // 왼쪽 변 시작 전에는 아래쪽 밖
  assert.ok(leftAtStart >= H);
  // 한 바퀴 어느 순간에도 빛줄기 띠는 정확히 한 변 구간에서만 보인다
  for (let i = 0; i < 100; i += 1) {
    const o = beamOffsets(i / 100, W, H);
    const visible = [
      o.top > -C && o.top < W,
      o.right > -C && o.right < H,
      o.bottom > -C && o.bottom < W,
      o.left > -C && o.left < H,
    ].filter(Boolean).length;
    assert.ok(visible >= 1 && visible <= 2, `p=${i / 100}: 보이는 변 ${visible}개 (모서리에서 최대 2개)`);
  }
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
