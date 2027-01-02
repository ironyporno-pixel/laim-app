// 실행: node --experimental-strip-types --test tests/writeFabMotion.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  WRITE_FAB_MOTION,
  WRITE_FAB_ROW_COUNT,
  closeScaleSteps,
  easeOutCubic,
  penOpacity,
  ringOpacity,
  ringRadius,
  ringScale,
  rowDelayMs,
  springFromFrequency,
  xOpacity,
} from '../src/domain/writeFabMotion.ts';
import { TAB_FAB_SIZE, WRITE_MENU_METRICS } from '../src/domain/plusMenuLayout.ts';

test('A안 공통 — FAB 60(연필 위·글쓰기 아래 세로 배치) · 아이콘 22 (레이아웃 상수와 일치)', () => {
  assert.equal(WRITE_FAB_MOTION.fabSize, 60);
  assert.equal(WRITE_FAB_MOTION.iconSize, 22);
  assert.equal(WRITE_FAB_MOTION.fabSize, TAB_FAB_SIZE);
  assert.equal(WRITE_FAB_ROW_COUNT, 3);
  assert.equal(WRITE_MENU_METRICS.width, 244);
  assert.equal(WRITE_MENU_METRICS.gapAboveFab, 12);
  assert.equal(WRITE_MENU_METRICS.rowGap, 6);
  assert.equal(WRITE_MENU_METRICS.rowHeight, 58);
  assert.equal(WRITE_MENU_METRICS.radius, 16);
});

test('FAB 스케일 키프레임 — 1.0 → 0.88(60ms) → 1.085(170ms) → 0.985(260ms) → 1.0(340ms)', () => {
  assert.deepEqual(
    WRITE_FAB_MOTION.scaleFrames.map((f) => [f.atMs, f.scale]),
    [
      [0, 1],
      [60, 0.88],
      [170, 1.085],
      [260, 0.985],
      [340, 1],
    ],
  );
  assert.deepEqual([...WRITE_FAB_MOTION.scaleEasings], ['outQuad', 'outCubic', 'inOutCubic', 'inOutCubic']);
  // 0.42초 안에 자리잡는다 (링·글로우까지 포함해도 0.48초)
  assert.ok(WRITE_FAB_MOTION.glow.endMs <= 480);
  assert.ok(WRITE_FAB_MOTION.ring.delayMs + WRITE_FAB_MOTION.ring.durationMs <= 440);
});

test('링 물결 한 번 — 20~440ms, 반지름 24→68, 투명도 (1-u)^1.7 × 0.92', () => {
  const r = WRITE_FAB_MOTION.ring;
  assert.equal(r.delayMs, 20);
  assert.equal(r.durationMs, 420);
  assert.equal(r.radiusFrom, 24);
  assert.equal(r.radiusTo, 68);
  assert.equal(ringRadius(0), 24);
  assert.equal(ringRadius(1), 68);
  assert.ok(ringRadius(0.5) > 44, 'easeOutCubic — 반지름이 빠르게 퍼진다');
  assert.ok(ringRadius(0.3) < ringRadius(0.6));
  assert.equal(ringOpacity(0), 0.92);
  assert.equal(ringOpacity(1), 0);
  assert.ok(ringOpacity(0.5) < 0.4 && ringOpacity(0.5) > 0.2);
  assert.equal(Math.round(ringScale(0) * 100) / 100, 0.35);
  assert.equal(ringScale(1), 1);
  assert.ok(easeOutCubic(0.5) > 0.5);
});

test('글로우 펄스 — 0 → 0.55(60ms) → 0.24(200ms) → 0(480ms), 스케일 1→1.55', () => {
  const g = WRITE_FAB_MOTION.glow;
  assert.equal(g.peakMs, 60);
  assert.equal(g.peakOpacity, 0.55);
  assert.equal(g.midMs, 200);
  assert.equal(g.midOpacity, 0.24);
  assert.equal(g.endMs, 480);
  assert.equal(g.scaleTo, 1.55);
  assert.equal(g.scaleMs, 420);
});

test('펜 → X 아이콘 — 30~200ms, 90° 회전 크로스페이드', () => {
  const ic = WRITE_FAB_MOTION.icon;
  assert.equal(ic.delayMs, 30);
  assert.equal(ic.durationMs, 170);
  assert.equal(ic.rotateDeg, 90);
  // p=0 이면 펜만, p=1 이면 X 만 보인다
  assert.equal(penOpacity(0), 1);
  assert.equal(xOpacity(0), 0);
  assert.equal(penOpacity(1), 0);
  assert.ok(Math.abs(xOpacity(1) - 1) < 1e-9);
  // 중간에서 둘이 교차한다
  const mid = 0.5;
  assert.ok(penOpacity(mid) < 1 && penOpacity(mid) > 0);
  assert.ok(xOpacity(mid) < 1 && xOpacity(mid) > 0);
  // 범위 밖은 잘린다
  assert.equal(penOpacity(-1), 1);
  assert.ok(Math.abs(xOpacity(2) - 1) < 1e-9);
  assert.equal(penOpacity(2), 0);
  assert.equal(xOpacity(-1), 0);
});

test('3줄 메뉴 스프링 — f 3.6Hz · ζ 0.50 → stiffness 512 · damping 22.6, 딜레이 100 + i×22ms', () => {
  const rows = WRITE_FAB_MOTION.rows;
  const s = springFromFrequency(3.6, 0.5);
  assert.equal(s.stiffness, 512);
  assert.equal(s.damping, 22.6);
  assert.equal(s.mass, 1);
  assert.equal(rows.stiffness, 512);
  assert.equal(rows.damping, 22.6);
  assert.equal(rows.fromY, 14);
  assert.equal(rows.fromScale, 0.955);
  assert.equal(rows.fadeMs, 80);
  assert.deepEqual([0, 1, 2].map(rowDelayMs), [100, 122, 144]);
  // 머리말 — 딜레이 80ms, f 3.6Hz · ζ 0.62 → damping 28.0
  const head = WRITE_FAB_MOTION.head;
  const hs = springFromFrequency(3.6, 0.62);
  assert.equal(hs.stiffness, 512);
  assert.equal(hs.damping, 28);
  assert.equal(head.stiffness, 512);
  assert.equal(head.damping, 28);
  assert.equal(head.delayMs, 80);
  assert.equal(head.fromY, 8);
  assert.equal(head.fadeMs, 100);
  assert.equal(head.fadeDelayMs, 60);
});

test('스크림 — 50~270ms, 최대 0.64', () => {
  assert.deepEqual({ ...WRITE_FAB_MOTION.scrim }, { delayMs: 50, durationMs: 270, maxOpacity: 0.64 });
});

test('닫힘 — 220ms 되감기, 스케일 1 → 0.985 → 1.085 → 0.88 → 1.0', () => {
  assert.equal(WRITE_FAB_MOTION.closeMs, 220);
  const steps = closeScaleSteps();
  assert.deepEqual(
    steps.map((s) => s.toScale),
    [0.985, 1.085, 0.88, 1],
  );
  assert.equal(
    steps.reduce((sum, s) => sum + s.durationMs, 0),
    220,
  );
  for (const s of steps) assert.ok(s.durationMs > 0);
  // 되감기는 열림 곡선의 역방향 이징 — 앞 구간(out)은 in 이 된다
  assert.equal(steps[0].easing, 'inOutCubic');
  assert.equal(steps[1].easing, 'inOutCubic');
  assert.equal(steps[2].easing, 'inCubic');
  assert.equal(steps[3].easing, 'inQuad');
});
