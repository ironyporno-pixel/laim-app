// 실행: node --experimental-strip-types --test tests/dockScrim.test.mjs
//
// 도크 뒤 그라데이션 스크림(2027-01-01 대표님 확정 — 무료 OTA):
//  도크는 그대로 반투명 유리(불투명하게 막지 않음)이고, 도크 밑에 스킨 배경색 계열의 세로 그라데이션을 한 겹 깔아
//  스크롤 글씨가 도크에 닿기 전에 가라앉게 한다. 이 테스트는 기하(높이·정지점), 스킨별 색, 도크 뒤 글씨 비침(수치),
//  그리고 TabBar 배치(도크보다 먼저 · 터치 통과 · 도크 유지)를 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  DOCK_SCRIM,
  bleedThrough,
  buildDockScrim,
  hexRgb,
  scrimAlphaAt,
  scrimRgba,
} from '../src/domain/dockScrim.ts';
import { DOCK_HEIGHT, DOCK_WRAP_PAD_TOP, dockBottomSpace } from '../src/domain/plusMenuLayout.ts';
import { ORB_METRICS } from '../src/domain/orbDock.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const tokensSrc = read('src/theme/tokens.ts');
const tabSrc = read('src/components/TabBar.tsx');
const scrSrc = read('src/domain/dockScrim.ts');

/* ── 색 계산 (check-contrast.mjs 와 같은 WCAG 식 — 독립 계산이라 실제 값으로 검증된다) ── */
function parseColor(s) {
  let m = /^#([0-9a-fA-F]{6})$/.exec(String(s).trim());
  if (m) {
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(String(s).trim());
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  throw new Error('색을 읽지 못했습니다: ' + s);
}
function over(fg, bg) {
  const a = fg.a + bg.a * (1 - fg.a);
  return {
    r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
    g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
    b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
    a,
  };
}
function lum(c) {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function ratio(a, b) {
  const l1 = lum(a);
  const l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function palette(name) {
  const m = new RegExp(`const ${name}: Palette = \\{([\\s\\S]*?)\\n\\};`).exec(tokensSrc);
  assert.ok(m, name + ' 팔레트를 읽지 못했습니다');
  const tokens = {};
  const re = /(\w+):\s*'([^']+)'/g;
  let t;
  while ((t = re.exec(m[1]))) tokens[t[1]] = t[2];
  return tokens;
}
const SKINS = {
  'black-lime': palette('BLACK_LIME'),
  'white-lime': palette('WHITE_LIME'),
  laser: palette('LASER'),
};
const alphaOf = (rgba) => {
  const m = /rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/.exec(rgba);
  assert.ok(m, 'rgba 알파를 읽지 못했습니다: ' + rgba);
  return +m[1];
};

/* ───────────────────────── 1) 기하 ───────────────────────── */

test('스크림 높이 — 도크 윗선 56pt 위에서 시작해 화면 맨 아래(세이프 에어리어)까지 덮는다', () => {
  const screenH = 844; // iPhone 14
  for (const safeBottom of [0, 21, 34]) {
    const bottomSpace = dockBottomSpace(safeBottom);
    const spec = buildDockScrim(bottomSpace, '#050608');
    // 높이 = 페이드 56 + 도크 62 + 도크 아래 여백
    assert.equal(spec.height, DOCK_SCRIM.fadeAbove + DOCK_HEIGHT + bottomSpace);
    // 화면 좌표로: 도크 윗선 = 화면 바닥 − 도크 아래 여백 − 도크 높이
    const dockTopY = screenH - bottomSpace - DOCK_HEIGHT;
    const scrimTopY = screenH - spec.height; // bottom:0 으로 화면 바닥에 붙으므로
    assert.equal(dockTopY - scrimTopY, DOCK_SCRIM.fadeAbove, '페이드 시작은 도크 윗선보다 정확히 56pt 위');
    assert.equal(scrimTopY + spec.height, screenH, '스크림 아랫선은 화면 맨 아래(홈 인디케이터 자리)까지');
    assert.equal(spec.height, 56 + 62 + bottomSpace);
  }
  // 페이드 시작은 솟아오른 오브 꼭대기(도크 윗선 위 17pt)보다도 더 위 — 오브 주변 글씨도 먼저 가라앉는다
  assert.equal(ORB_METRICS.rise, 17);
  assert.ok(DOCK_SCRIM.fadeAbove > ORB_METRICS.rise);
  assert.equal(DOCK_SCRIM.fadeAbove - ORB_METRICS.rise, 39);
  // 도크 높이·래퍼 여백은 그대로 (레이아웃 불변)
  assert.equal(DOCK_HEIGHT, 62);
  assert.equal(ORB_METRICS.expandedHeight, 62);
  assert.equal(DOCK_WRAP_PAD_TOP, 6);
});

test('작은 화면(SE 568pt)에서도 스크림이 화면 위쪽 절반을 넘지 않는다', () => {
  const spec = buildDockScrim(dockBottomSpace(10), '#050608');
  assert.ok(spec.height < 568 / 2, 'SE 높이 ' + spec.height);
  assert.equal(spec.height, 56 + 62 + 10);
  // 하단 도크가 있는 화면에서만 그린다 — 레일(태블릿) 분기 뒤, 도크 래퍼 안
  const railIdx = tabSrc.indexOf('layout.rail ? null : (');
  const scrimIdx = tabSrc.indexOf('testID="dock-scrim"');
  assert.ok(railIdx > 0 && scrimIdx > railIdx, '스크림은 하단 도크(비-레일) 분기 안에 있어야 한다');
});

/* ───────────────────────── 2) 정지점 · 페이드 곡선 ───────────────────────── */

test('그라데이션 정지점 — 0..1 오름차순, 도크 윗선에서 55%, 맨 아래 100%, 맨 위는 투명', () => {
  const bottomSpace = 34;
  const spec = buildDockScrim(bottomSpace, '#050608');
  assert.equal(spec.colors.length, spec.locations.length);
  assert.ok(spec.colors.length >= 4);
  assert.equal(spec.locations[0], 0);
  assert.equal(spec.locations[spec.locations.length - 1], 1);
  for (let i = 1; i < spec.locations.length; i++) {
    assert.ok(spec.locations[i] > spec.locations[i - 1], '정지점은 오름차순이어야 한다: ' + spec.locations.join(','));
  }
  const alphas = spec.colors.map(alphaOf);
  assert.equal(alphas[0], 0, '맨 위는 완전 투명');
  assert.equal(alphas[alphas.length - 1], DOCK_SCRIM.bottomAlpha, '화면 맨 아래는 bottomAlpha');
  // 2027-01-01 02:00 대표님 "유리 느낌이 안 난다" → 0.88 에서 0.55 로 옅게 (유리 질감 살림)
  assert.equal(DOCK_SCRIM.peakAlpha, 0.55);
  assert.equal(DOCK_SCRIM.bottomAlpha, 1, '화면 맨 끝(세이프 에어리어)은 100% — 그 아래로 지나는 글씨도 남지 않는다');
  // 도크 윗선(정지점 위치 = fadeAbove / height)의 색은 peakAlpha
  const dockTopLoc = DOCK_SCRIM.fadeAbove / spec.height;
  const i = spec.locations.findIndex((l) => Math.abs(l - dockTopLoc) < 1e-4);
  assert.ok(i > 0, '도크 윗선 정지점이 있어야 한다');
  assert.equal(alphas[i], DOCK_SCRIM.peakAlpha, '도크 윗선에 닿을 때 이미 55%');
  for (let k = 1; k < alphas.length; k++) {
    assert.ok(alphas[k] > alphas[k - 1], '아래로 갈수록 점점 진해진다: ' + alphas.join(','));
  }
  // 도크 뒤(윗선 아래)는 전부 55% 이상 — 도크 높이 62 구간 내내 글씨가 억제된다
  for (let k = 0; k < spec.locations.length; k++) {
    if (spec.locations[k] >= dockTopLoc - 1e-9) assert.ok(alphas[k] >= DOCK_SCRIM.peakAlpha - 1e-9);
  }
});

test('페이드 곡선 — 위는 옅고 도크에 가까워질수록 빠르게 가라앉는다(ease-in), 중간에 툭 끊기는 구간 없음', () => {
  assert.equal(scrimAlphaAt(DOCK_SCRIM.fadeAbove), 0);
  assert.equal(scrimAlphaAt(DOCK_SCRIM.fadeAbove + 20), 0);
  assert.equal(scrimAlphaAt(0), DOCK_SCRIM.peakAlpha);
  assert.equal(scrimAlphaAt(-10), DOCK_SCRIM.peakAlpha);
  let prev = -1;
  for (let rise = DOCK_SCRIM.fadeAbove; rise >= 0; rise -= 4) {
    const a = scrimAlphaAt(rise);
    assert.ok(a >= prev, 'rise 가 줄수록(도크에 가까울수록) 알파는 커져야 한다');
    prev = a;
  }
  const mid = scrimAlphaAt(DOCK_SCRIM.fadeAbove / 2);
  assert.ok(mid > 0.15 && mid < 0.35, '중간(위에서 28pt)은 직선(0.44)보다 옅다: ' + mid);
 // 오브 꼭대기(도크 윗선 위 17pt)에서도 옅게 — 오브 주변에 스크림이 진하게 깔리지 않는다 (0.55 곡선 1.7 → 0.30)
  const orbTop = scrimAlphaAt(ORB_METRICS.rise);
  assert.ok(orbTop > 0.2 && orbTop < 0.45, '오브 꼭대기 알파: ' + orbTop);
  // 정지점 사이 알파 간격이 매끄럽다 (0.22 초과 점프 없음, 맨 위 두 점은 0.05 미만)
  const alphas = buildDockScrim(34, '#050608').colors.map(alphaOf);
  for (let k = 1; k < alphas.length - 1; k++) {
    const d = alphas[k] - alphas[k - 1];
    assert.ok(d > 0 && d <= 0.21, `정지점 ${k} 알파 점프 ${d.toFixed(3)}`);
  }
  assert.ok(alphas[1] < 0.05, '맨 위는 아주 옅게 시작');
});

/* ───────────────────────── 3) 스킨별 스크림 색 ───────────────────────── */

test('스킨별 스크림 색 — 각 스킨의 배경색 계열(black-lime·laser 검정, white-lime 쿨 화이트)', () => {
  assert.equal(SKINS['black-lime'].dockScrim, '#050608');
  assert.equal(SKINS['black-lime'].dockScrim, SKINS['black-lime'].bg);
  assert.equal(SKINS['white-lime'].dockScrim, '#F1F3F5');
  assert.equal(SKINS['white-lime'].dockScrim, SKINS['white-lime'].bg);
  assert.equal(SKINS.laser.dockScrim, '#050608');
  assert.equal(SKINS.laser.dockScrim, SKINS.laser.bg);
  // 팔레트 3종 모두 dockScrim 토큰을 갖는다
  for (const [name, p] of Object.entries(SKINS)) {
    assert.match(p.dockScrim, /^#[0-9A-Fa-f]{6}$/, name + ' dockScrim');
    assert.deepEqual(hexRgb(p.dockScrim), hexRgb(p.bg), name + ': 스크림은 배경색 계열');
  }
  // 실제 그라데이션 색도 스킨 색을 따른다
  assert.equal(buildDockScrim(34, SKINS['black-lime'].dockScrim).colors[0], 'rgba(5,6,8,0)');
  const white = buildDockScrim(34, SKINS['white-lime'].dockScrim);
  assert.equal(white.colors[0], 'rgba(241,243,245,0)');
  assert.equal(white.colors[white.colors.length - 1], scrimRgba('#F1F3F5', 1));
  assert.equal(scrimRgba('#050608', 0.55), 'rgba(5,6,8,0.55)');
  assert.equal(scrimRgba('#050608', 1), 'rgba(5,6,8,1)');
  assert.equal(scrimRgba('#F1F3F5', 1), 'rgba(241,243,245,1)');
  assert.deepEqual(hexRgb('#F1F3F5'), { r: 241, g: 243, b: 245 });
  assert.deepEqual(hexRgb('이상한값'), { r: 5, g: 6, b: 8 }, '잘못된 색은 기본 스크린 배경으로');
});

/* ───────────────────────── 4) 도크 뒤 글씨 비침 (수치) ───────────────────────── */

test('도크 뒤 글씨 비침 — 4~8% (유리 질감 살리되 글씨는 읽히지 않을 정도 · 스킨 3종)', () => {
  const peak = DOCK_SCRIM.peakAlpha;
  for (const [name, p] of Object.entries(SKINS)) {
    const bg = parseColor(p.bg);
    const dockBg = parseColor(p.dockBg);
    const scrim = parseColor(scrimRgba(p.dockScrim, peak));
    const ink = parseColor(p.ink); // 스킨 본문 글씨색(어두운 스킨 흰색, 화이트 스킨 흑갈색)
    assert.equal(dockBg.a < 1, true, name + ': 도크는 여전히 반투명 유리');

    // 스크림 → 도크 유리 순서로 덮인 뒤 화면에 남는 글씨 픽셀 vs 글씨 없는 바탕
    const behindWithText = over(dockBg, over(scrim, ink));
    const behindNoText = over(dockBg, over(scrim, bg));
    const after = ratio(behindWithText, behindNoText);

    // 이전(스크림 없음) — 유리만 덮였을 때
    const beforeText = over(dockBg, ink);
    const beforeNo = over(dockBg, bg);
    const before = ratio(beforeText, beforeNo);

    // 유리만 덮였을 때(1.55·1.21·1.42)보다는 눈에 덜 띄지만, 88% 때(1.03·1.02·1.03)처럼 완전히 막지는 않는다
    assert.ok(after > 1.05, `${name}: 스크림 뒤 글씨 대비 ${after.toFixed(3)} — 유리 느낌이 남아 있을 만큼은 비친다`);
    assert.ok(after < 1.3, `${name}: 스크림 뒤 글씨 대비 ${after.toFixed(3)} (1.3 미만 — 눈에 띄게 읽히지는 않는다)`);
    // 대비 초과분(대비−1)의 절반 이상은 사라진다 — 실측 black-lime 1.552→1.166 · white-lime 1.207→1.086 · laser 1.417→1.127
    const reduced = (before - 1 - (after - 1)) / (before - 1);
    assert.ok(reduced > 0.55, `${name}: 대비 초과분 감소 ${(reduced * 100).toFixed(1)}% (이전 ${before.toFixed(3)} → 이후 ${after.toFixed(3)})`);
    // 도크 유리 뒤로 지나는 글씨의 남는 비침 (1−s)(1−g) — 목표 4~8%
    const bleed = bleedThrough(peak, dockBg.a);
    assert.ok(bleed >= 0.04 && bleed <= 0.08, `${name}: 남는 비침 ${(bleed * 100).toFixed(2)}% (4~8% 안이어야 함)`);
    assert.ok(Math.abs(bleed - (1 - peak) * (1 - dockBg.a)) < 1e-12);
  }
  // 화면 맨 끝(bottomAlpha 1)에서는 남는 비침 0% — 유리 뒤가 아니라 완전히 덮인다
  assert.equal(bleedThrough(DOCK_SCRIM.bottomAlpha, 0.84), 0);
  assert.equal(bleedThrough(DOCK_SCRIM.bottomAlpha, 0.9), 0);
  // 참고 수치: black-lime 유리 0.84 → 비침 7.20%, white-lime 유리 0.90 → 4.50%, laser 0.86 → 6.30%
  assert.equal(+(bleedThrough(0.55, 0.84) * 100).toFixed(2), 7.2);
  assert.equal(+(bleedThrough(0.55, 0.9) * 100).toFixed(2), 4.5);
  assert.equal(+(bleedThrough(0.55, 0.86) * 100).toFixed(2), 6.3);
});

test('도크 유리는 그대로 — 불투명하게 막지 않았다(유리 농도 유지 · 62pt 고정)', () => {
  const a = (s) => alphaOf(SKINS[s].dockBg);
  assert.equal(a('black-lime'), 0.84);
  assert.equal(a('white-lime'), 0.84);
  assert.equal(a('laser'), 0.86);
  for (const s of Object.keys(SKINS)) assert.ok(a(s) <= 0.9, s + ' 도크 유리는 반투명 유지');
  // TabBar 도크 스타일은 여전히 유리 토큰(dockBg)을 쓰고, sheen·림 하이라이트도 남아 있다
  assert.ok(tabSrc.includes('backgroundColor: colors.dockBg'));
  assert.ok(tabSrc.includes('styles.dockSheen'));
  assert.ok(tabSrc.includes('colors={GLASS.sheen}'));
  assert.ok(tabSrc.includes('styles.dockRim'));
  // 스크림은 도크를 덮지 않고 '뒤'(먼저 그려지는 자리)에 깔린다
  const scrimIdx = tabSrc.indexOf('testID="dock-scrim"');
  const dockIdx = tabSrc.indexOf('testID="laim-dock"');
  assert.ok(scrimIdx > 0 && dockIdx > scrimIdx, '스크림은 dock(laim-dock)보다 먼저 그려져야 한다');
  // 스크림은 도크 정렬을 방해하지 않는다 — dockWrap 은 그대로 flex column(스크림은 absolute)
  const scrimStyle = /dockScrim:\s*\{([^}]*)\}/.exec(tabSrc);
  assert.ok(scrimStyle, 'styles.dockScrim 이 있어야 한다');
  assert.match(scrimStyle[1], /position:\s*'absolute'/);
  assert.match(scrimStyle[1], /left:\s*0/);
  assert.match(scrimStyle[1], /right:\s*0/);
  assert.match(scrimStyle[1], /bottom:\s*0/);
  assert.ok(!/backgroundColor/.test(scrimStyle[1]), '스크림 바탕은 그라데이션(expo-linear-gradient)만');
});

/* ───────────────────────── 5) TabBar 배치 · 터치 ───────────────────────── */

test('TabBar — 스크림은 도크 밑 한 겹, 터치는 통과(pointerEvents none), 스킨·여백에 맞춰 계산', () => {
  assert.ok(tabSrc.includes("import { buildDockScrim } from '@/domain/dockScrim';"));
  assert.ok(tabSrc.includes('buildDockScrim(bottomSpace, colors.dockScrim)'));
  // 스킨(colors 프록시)이 바뀜 때 스크림 색도 다시 계산되도록 스킨 버전에 묶어 둔다(React Compiler 메모 방지)
  assert.ok(
    tabSrc.includes('useThemedStyles(() => buildDockScrim(bottomSpace, colors.dockScrim))'),
    '스크림은 useThemedStyles 로 스킨 버전에 묶여야 한다(white-lime 에서 검정 스크림이 남지 않는다)',
  );
  assert.equal((tabSrc.match(/testID="dock-scrim"/g) || []).length, 1, '스크림은 한 겹만');
  // 스크림 LinearGradient 블록
  const block = /<LinearGradient\s+testID="dock-scrim"[\s\S]*?\/>/.exec(tabSrc);
  assert.ok(block, 'dock-scrim LinearGradient 블록');
  const b = block[0];
  assert.ok(b.includes('pointerEvents="none"'), '터치를 받지 않는다');
  assert.ok(b.includes('colors={scrim.colors}'));
  assert.ok(b.includes('locations={scrim.locations}'));
  assert.ok(b.includes('start={{ x: 0, y: 0 }}') && b.includes('end={{ x: 0, y: 1 }}'), '위→아래 세로 그라데이션');
  assert.ok(b.includes('height: scrim.height'));
  assert.ok(!/onPress|Pressable|PanResponder/.test(b), '스크림에 터치 핸들러 없음');
  // 다른 탭 전환·시트를 막지 않는다 — 스크림은 dockWrap(zIndex 10) 안에 있고, 시트류는 Modal 로 그 위에 뜬다
  const wrapIdx = tabSrc.indexOf('style={[styles.dockWrap, { paddingBottom: bottomSpace }]}');
  const scrimIdx = tabSrc.indexOf('testID="dock-scrim"');
  const orbIdx = tabSrc.indexOf('<OrbDockButton');
  assert.ok(wrapIdx < scrimIdx && scrimIdx < orbIdx, 'dockWrap 안 · 오브보다 먼저');
  assert.match(tabSrc, /dockWrap:\s*\{[^}]*zIndex:\s*10/);
  // 스크림은 오브·도크 탭에 들지 않는 장식이다 — 스크림 래퍼는 LinearGradient 하나로 끝
  assert.ok(!/export function DockScrim/.test(tabSrc));
  // 순수 모듈은 React Native 를 쓰지 않는다 (단위 테스트에서 바로 import)
  assert.ok(!/from 'react-native'|from 'expo/.test(scrSrc), 'dockScrim.ts 는 RN 비의존 순수 모듈');
});
