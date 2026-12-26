// 실행: node --experimental-strip-types --test tests/toolMotion.test.mjs   (Node 22.11)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REDUCED_TOOL_MOTION,
  SCANLINE_FRAMES,
  TOOL_MOTION,
  boxPressMotion,
  clamp01,
  easeOutCubic,
  lerp,
  scanlineMotion,
  toolMotion,
} from '../src/domain/toolMotion.ts';

test('toolMotion — 기본은 전체 모션, 동작 줄이기는 최소 모션', () => {
  assert.equal(toolMotion(false), TOOL_MOTION);
  assert.equal(toolMotion(true), REDUCED_TOOL_MOTION);
});

test('전체 모션 — 박스 누름 반응 0.15~0.25초, 열기·스캔라인은 0.6초 안에 끝난다', () => {
  assert.ok(TOOL_MOTION.pressInMs >= 100 && TOOL_MOTION.pressInMs <= 250);
  assert.ok(TOOL_MOTION.pressOutMs >= 100 && TOOL_MOTION.pressOutMs <= 300);
  assert.ok(TOOL_MOTION.openMs >= 250 && TOOL_MOTION.openMs <= 500);
  assert.ok(TOOL_MOTION.scanDelayMs + TOOL_MOTION.scanMs <= 600);
  assert.ok(TOOL_MOTION.closeMs >= 180 && TOOL_MOTION.closeMs <= 320);
  // 스케일 인 · 살짝 상승 · 닫힐 때 작아지며 내려가기
  assert.ok(TOOL_MOTION.openScaleFrom < 1 && TOOL_MOTION.openScaleFrom >= 0.9);
  assert.ok(TOOL_MOTION.closeScaleTo < 1);
  assert.ok(TOOL_MOTION.openRisePx > 0 && TOOL_MOTION.scanTravelPx > 0);
  assert.ok(TOOL_MOTION.closeDropRatio > 0 && TOOL_MOTION.closeDropRatio < 0.3);
  assert.ok(TOOL_MOTION.pressGlyphScale > 1 && TOOL_MOTION.glyphFrom < 1);
});

test('동작 줄이기 — 크기·이동·스캔라인을 빼고 짧은 페이드만 남긴다', () => {
  const r = REDUCED_TOOL_MOTION;
  assert.equal(r.pressInMs, 0);
  assert.equal(r.pressOutMs, 0);
  assert.equal(r.pressGlyphScale, 1);
  assert.equal(r.openScaleFrom, 1);
  assert.equal(r.openRisePx, 0);
  assert.equal(r.glyphFrom, 1);
  assert.equal(r.scanDelayMs + r.scanMs, 0);
  assert.equal(r.scanTravelPx, 0);
  assert.equal(r.closeScaleTo, 1);
  assert.equal(r.closeDropRatio, 0);
  assert.ok(r.closeMs > 0 && r.closeMs <= 160);
});

test('clamp01 · lerp · easeOutCubic', () => {
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(0.5), 0.5);
  assert.equal(clamp01(2), 1);
  assert.equal(clamp01(Number.NaN), 0);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.ok(easeOutCubic(0.5) > 0.5);
});

test('scanlineMotion — 키프레임 불투명도와 양 끝 값, 범위 밖은 고정', () => {
  const [i0, i1, i2, i3] = SCANLINE_FRAMES.input;
  const [o0, o1, o2, o3] = SCANLINE_FRAMES.opacity;
  const at = (t) => scanlineMotion(t, TOOL_MOTION.scanTravelPx);

  assert.equal(at(i0).opacity, o0);
  assert.equal(at(i0).translateY, 0);
  assert.equal(at(i0).scaleX, SCANLINE_FRAMES.scaleXFrom);
  assert.equal(at(i1).opacity, o1);
  assert.equal(at(i2).opacity, o2);
  assert.equal(at(i3).opacity, o3);
  assert.equal(at(i3).translateY, TOOL_MOTION.scanTravelPx);
  assert.equal(at(i3).scaleX, 1);
  // 스캔라인은 내려가기만 한다
  assert.ok(at(0.5).translateY > at(0.25).translateY);
  assert.ok(at(0.8).opacity < at(0.5).opacity);
  // 범위 밖은 양 끝으로 고정
  assert.deepEqual(at(-1), at(0));
  assert.deepEqual(at(2), at(1));
});

test('boxPressMotion — 누르면 글로우가 켜지고 아이콘이 살짝 커진다', () => {
  const off = boxPressMotion(0, TOOL_MOTION.pressGlyphScale);
  const on = boxPressMotion(1, TOOL_MOTION.pressGlyphScale);
  const mid = boxPressMotion(0.5, TOOL_MOTION.pressGlyphScale);

  assert.equal(off.glowOpacity, 0);
  assert.equal(off.glyphScale, 1);
  assert.equal(on.glowOpacity, 1);
  assert.equal(on.glyphScale, TOOL_MOTION.pressGlyphScale);
  assert.ok(mid.glowOpacity > 0 && mid.glowOpacity < 1);
  assert.ok(mid.glyphScale > 1 && mid.glyphScale < TOOL_MOTION.pressGlyphScale);
  // 동작 줄이기에서는 배율 고정
  assert.equal(boxPressMotion(1, REDUCED_TOOL_MOTION.pressGlyphScale).glyphScale, 1);
});
