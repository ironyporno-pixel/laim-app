// 실행: node --experimental-strip-types --test tests/layout.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LAYOUT_BREAKS,
  RAIL_WIDTH,
  getLayout,
  gridAreaWidth,
  gridItemWidth,
  shouldLockPortrait,
  sideInsetFor,
  toolBoxWidth,
} from '../src/domain/layout.ts';

test('휴대폰(390)은 기존 레이아웃 그대로', () => {
  const l = getLayout(390, 844);
  assert.equal(l.phone, true);
  assert.equal(l.columns, 1);
  assert.equal(l.toolColumns, 2);
  assert.equal(l.gutter, 16);
  assert.equal(l.rail, false);
  assert.equal(l.navWidth, 0);
  assert.equal(l.dockMaxWidth, 390);
  assert.equal(l.sheetMaxWidth, 390);
  assert.equal(gridItemWidth(l, 10), 0);
  // 도구 2열 박스 폭은 기존 공식과 같다: (min(390,560) - 32 - 12) / 2 = 173
  assert.equal(toolBoxWidth(l, 12), 173);
});

test('접는 폰 펼침(700) — 2열 목록 · 3열 도구 · 여백 24', () => {
  const l = getLayout(700, 840);
  assert.equal(l.fold, true);
  assert.equal(l.tablet, false);
  assert.equal(l.rail, false);
  assert.equal(l.columns, 2);
  assert.equal(l.toolColumns, 3);
  assert.equal(l.gutter, 24);
  assert.equal(l.sheetMaxWidth, 560);
  assert.equal(l.dockMaxWidth, 480);
  // 700 - 48 = 652 안쪽 폭, 간격 12 → (652-12)/2 = 320
  assert.equal(gridItemWidth(l, 12), 320);
  assert.equal(toolBoxWidth(l, 12), Math.floor((652 - 24) / 3));
});

test('태블릿 768 — 2열 · 4열 도구 · 레일 없음', () => {
  // 768 은 태블릿(아이패드 9세대·미니)이지만 3열 기준(1000) 전이라 2열
  const l = getLayout(768, 1024);
  assert.equal(l.tablet, true);
  assert.equal(l.rail, false);
  assert.equal(l.columns, 2);
  assert.equal(l.toolColumns, 4);
  assert.equal(l.gutter, 32);
});

test('태블릿 1024 — 레일 내비 · 3열 목록 · 4열 도구', () => {
  const l = getLayout(1024, 1366);
  assert.equal(l.rail, true);
  assert.equal(l.navWidth, RAIL_WIDTH);
  assert.equal(l.usableWidth, 1024 - RAIL_WIDTH);
  assert.equal(l.columns, 3);
  assert.equal(l.toolColumns, 4);
  assert.equal(l.gutter, 32);
  assert.equal(l.dockMaxWidth, 0);
  const w = gridItemWidth(l, 12);
  assert.ok(w > 240 && w < 300, `3열 카드 폭 ${w}`);
  assert.equal(w * 3 + 12 * 2, gridAreaWidth(l));
});

test('가로 태블릿 1366 — 3열 · 5열 도구', () => {
  const l = getLayout(1366, 1024);
  assert.equal(l.isLandscape, true);
  assert.equal(l.columns, 3);
  assert.equal(l.toolColumns, 5);
  assert.equal(l.rail, true);
});

test('아이패드 슬림 분할창(320)은 휴대폰 레이아웃으로 떨어진다', () => {
  const l = getLayout(320, 1024);
  assert.equal(l.phone, true);
  assert.equal(l.columns, 1);
  assert.equal(l.toolColumns, 2);
  assert.equal(l.rail, false);
});

test('경계값 — 599/600 · 739/740 · 899/900 · 999/1000 · 1099/1100', () => {
  assert.equal(getLayout(599, 900).columns, 1);
  assert.equal(getLayout(600, 900).fold, true);
  assert.equal(getLayout(739, 900).fold, true);
  assert.equal(getLayout(739, 900).tablet, false);
  assert.equal(getLayout(740, 900).tablet, true);
  assert.equal(getLayout(899, 900).rail, false);
  assert.equal(getLayout(900, 900).rail, true);
  assert.equal(getLayout(999, 900).columns, 2);
  assert.equal(getLayout(1000, 900).columns, 3);
  assert.equal(getLayout(1099, 900).toolColumns, 4);
  assert.equal(getLayout(1100, 900).toolColumns, 5);
  assert.equal(LAYOUT_BREAKS.fold, 600);
});

test('세로 고정 판단 — 휴대폰(390·430)만 세로 고정, 폴드 펼침·태블릿은 자유', () => {
  assert.equal(shouldLockPortrait(390, 844), true);
  assert.equal(shouldLockPortrait(430, 932), true);
  assert.equal(shouldLockPortrait(600, 800), false);
  assert.equal(shouldLockPortrait(700, 840), false);
  assert.equal(shouldLockPortrait(1024, 1366), false);
});

test('고정 하단 바 좌우 여백', () => {
  assert.equal(sideInsetFor(390, 760), 0);
  assert.equal(sideInsetFor(1024, 760), 132);
});
