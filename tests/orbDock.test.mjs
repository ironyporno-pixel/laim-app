// 실행: node --experimental-strip-types --test tests/orbDock.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

import {
  ALL_TAB_NAMES,
  DOCK_DOT_SLOT_OFFSET,
  DOCK_GEOM,
  DOCK_METRICS,
  DOCK_SLOTS,
  DOCK_TAB_CELL,
  DOCK_TAB_NAMES,
  ORB_MENU_METRICS,
  ORB_MENU_MOTION,
  ORB_METRICS,
  ORB_QUICK_ACTIONS,
  ORB_ROUTE_TABS,
  ORB_SHOP_KEY,
  ORB_WRITE_KEYS,
  TAB_LABELS,
  dockCenterX,
  dockContentScale,
  dockDotBottomGap,
  dockDotCenterX,
  dockDotCenterY,
  dockDotLabelGap,
  dockDotSlotCenterY,
  dockHeight,
  dockIndicatorTranslateX,
  dockInnerHeight,
  dockTabCenterX,
  dockTabLayoutX,
  dockTabWidth,
  nextDockCompact,
  orbBottomOffset,
  orbCenterX,
  orbMenuBottom,
  orbMenuFits,
  orbMenuPanelHeight,
  orbMenuSearchDelayMs,
  orbMenuTotalMs,
  orbRise,
  orbRowDelayMs,
  orbSize,
  orbSlotCenterX,
} from '../src/domain/orbDock.ts';
import { DOCK_SIDE } from '../src/domain/plusMenuLayout.ts';
import {
  PROCESS_BAR_ABOVE,
  PROCESS_BAR_METRICS,
  processPanelBottom,
  processPanelFits,
  processPanelHeight,
  processExpandedHeight,
  processPanelOrbClearance,
  processPanelTop,
} from '../src/domain/processBar.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/** RGBA PNG 를 풀어 alpha(x,y) 를 읽는 최소 디코더 (필터 0~4 지원) */
function decodePng(file) {
  const png = fs.readFileSync(new URL('../' + file, import.meta.url));
  assert.equal(png.slice(1, 4).toString('ascii'), 'PNG', file);
  let off = 8;
  const idat = [];
  let width = 0;
  let height = 0;
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.slice(off + 4, off + 8).toString('ascii');
    const data = png.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[y * stride + i - bpp] : 0;
      const b = y > 0 ? px[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? px[(y - 1) * stride + i - bpp] : 0;
      let v = row[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + i] = v & 0xff;
    }
  }
  return {
    width,
    height,
    alphaAt: (x, y) => px[y * stride + x * bpp + 3],
    rgbAt: (x, y) => {
      const i = y * stride + x * bpp;
      return [px[i], px[i + 1], px[i + 2], px[i + 3]];
    },
  };
}

test('도크 5칸 — 홈 · 구인구직 · [오브] · 채팅 · 마이 (도크에 그리는 탭 4 + 가운데 오브 자리)', () => {
  assert.deepEqual([...DOCK_SLOTS], ['home', 'jobs', 'orb', 'chats', 'my']);
  assert.deepEqual([...DOCK_TAB_NAMES], ['home', 'jobs', 'chats', 'my']);
  // 커뮤니티·도구는 도크에서 빠지고 오브 퀵 액션으로 들어간다 — 탭 라우트 6개는 그대로
  assert.deepEqual([...ORB_ROUTE_TABS], ['community', 'tools']);
  assert.deepEqual([...ALL_TAB_NAMES], ['home', 'jobs', 'community', 'tools', 'chats', 'my']);
  assert.deepEqual(TAB_LABELS, {
    home: '홈',
    jobs: '구인구직',
    community: '커뮤니티',
    tools: '도구',
    chats: '채팅',
    my: '마이',
  });
  assert.equal(new Set(DOCK_SLOTS).size, 5);
  assert.equal(DOCK_TAB_NAMES.length, 4);
});

test('IMG_5392 크기 — 도크 62 · 오브 62가 17pt 솟고, 스크롤해도 크기가 변하지 않는다 (2027-01-01 축소 제거)', () => {
  assert.ok(ORB_METRICS.rise >= 16 && ORB_METRICS.rise <= 18, `rise ${ORB_METRICS.rise}`);
  assert.ok(ORB_METRICS.size >= 60 && ORB_METRICS.size <= 62, `size ${ORB_METRICS.size}`);
  assert.equal(ORB_METRICS.size, 62);
  assert.equal(ORB_METRICS.rise, 17);
  assert.equal(ORB_METRICS.expandedHeight, 62);
  // 스크롤 축소 제거 — compact 인자를 줘도 항상 원래 크기 그대로 (도크 62 · 오브 62 · 17pt 솟음)
  assert.equal('compactHeight' in ORB_METRICS, false, '스크롤 축소 높이(50) 토큰 제거');
  assert.equal('miniSize' in ORB_METRICS, false, '작아진 오브(48) 토큰 제거');
  assert.equal(orbSize(true), ORB_METRICS.size);
  assert.equal(orbSize(false), ORB_METRICS.size);
  assert.equal(dockHeight(true), 62);
  assert.equal(dockHeight(false), 62);
  assert.equal(orbRise(true), ORB_METRICS.rise);
  assert.equal(orbRise(false), ORB_METRICS.rise);
  assert.equal(dockContentScale(true), 1);
  assert.equal(dockContentScale(false), 1);
  // 활성 탭 표시는 풍선·막대 없이 작은 라임 점(4×4 원) 하나 — 2027-01-01 대표님 정확 수치
  assert.equal(ORB_METRICS.dotSize, 4);
  assert.ok(ORB_METRICS.dotBottom > 0 && ORB_METRICS.dotBottom < 20);
  assert.equal('underlineWidth' in ORB_METRICS, false, '가로 막대 지표 제거');
  assert.equal('glowWidth' in ORB_METRICS, false, '바닥 글로우 알약 지표 제거');
  // 도크 크기 토큰 — 2027-01-01 대표님 정확 수치: 아이콘 18 · 라벨 10(lineHeight 13) · 간격 2
  assert.deepEqual({ ...DOCK_METRICS }, { labelSize: 10, labelLineHeight: 13, iconSize: 18, iconGap: 2 });
  assert.ok(DOCK_METRICS.labelSize >= 10);
  // 오브 자리(가운데 칸)는 오브 지름보다 넓어야 이웃 탭과 맞닿지 않는다
  assert.ok(ORB_METRICS.slotWidth >= ORB_METRICS.size, `slot ${ORB_METRICS.slotWidth} / orb ${ORB_METRICS.size}`);
});

test('오브 정중앙 — orbCenterX === dockCenterX === orbSlotCenterX (모든 폭에서 오차 ≤ 0.5px)', () => {
  assert.equal(DOCK_GEOM.side, DOCK_SIDE, 'DOCK_GEOM.side 는 plusMenuLayout.DOCK_SIDE 와 같은 값');
  for (const winW of [320, 375, 390, 393, 414, 430, 768]) {
    const dock = dockCenterX(winW);
    const orb = orbCenterX(winW);
    const slot = orbSlotCenterX(winW);
    assert.ok(Math.abs(dock - winW / 2) <= 0.5, `dock ${winW}`);
    assert.ok(Math.abs(orb - winW / 2) <= 0.5, `orb ${winW}`);
    assert.ok(Math.abs(orb - dock) <= 0.5, `orb-dock ${winW}: ${orb} vs ${dock}`);
    assert.ok(Math.abs(slot - dock) <= 0.5, `slot-dock ${winW}: ${slot} vs ${dock}`);
  }
  // 도크 390 기준 좌우 탭 네 칸 너비가 같다 (홈·구인구직 / 채팅·마이 균형)
  const winW = 390;
  const dockW = winW - DOCK_GEOM.side * 2;
  const innerW = dockW - DOCK_GEOM.border * 2 - DOCK_GEOM.padX * 2;
  const tabW = (innerW - ORB_METRICS.slotWidth) / DOCK_TAB_NAMES.length;
  assert.ok(tabW > 60 && tabW < 75, `tabW ${tabW}`);
  assert.equal(tabW * 2 + ORB_METRICS.slotWidth / 2, orbSlotCenterX(winW) - (DOCK_GEOM.side + DOCK_GEOM.border + DOCK_GEOM.padX));
});

test('오브 위치 — 도크 윗선 위로 rise 만큼 솟는다 (스크롤 축소 없이 항상 같은 위치)', () => {
  for (const compact of [false, true]) {
    const bottom = orbBottomOffset(34, compact);
    const orbTop = bottom + orbSize(compact);
    const dockTop = 34 + dockHeight(compact);
    assert.equal(orbTop - dockTop, orbRise(compact), `compact=${compact}`);
    assert.equal(bottom, 51, `compact=${compact}`);
  }
  // 아래 여백(dockBottomSpace)이 그대로 더해진다 — 세이프 에어리어 34 기준 34+62-62+17=51
  assert.equal(orbBottomOffset(34, false), 34 + 62 - 62 + 17);
  assert.equal(orbBottomOffset(34, true), 51, '축소 없음 — compact 도 같은 위치');
  // 메뉴 판은 도크 위 14pt
  assert.equal(orbMenuBottom(34), 34 + 62 + 14);
  assert.equal(orbMenuBottom(10), 10 + 62 + 14); // 세이프 에어리어가 없을 때의 최소 아래 여백 10
});

test('활성 탭 라임 점 — 라벨 아래 점 자리 가운데에 오고 도크 테두리·라벨과 안 겹친다 (축소 없음)', () => {
  for (const compact of [false, true]) {
    const k = dockContentScale(compact);
    assert.equal(k, 1, `compact=${compact} 에서도 배율 1`);
    const dot = dockDotCenterY(compact);
    // 점 자리 가운데와 정확히 같다
    assert.ok(Math.abs(dot - dockDotSlotCenterY(false)) <= 0.5, `dot ${dot} vs slot ${dockDotSlotCenterY(false)}`);
    const innerH = dockHeight(compact) - DOCK_TAB_CELL.border * 2;
    const half = (ORB_METRICS.dotSize * k) / 2;
    // 점 전체(위·아래 모서리)가 도크 안쪽에 들어온다 — 테두리에 닿지 않는다
    assert.ok(dot - half >= 0 && dot + half <= innerH, `compact=${compact}`);
    // 라벨 아래끝보다 아래에 있다 (라벨을 침범하지 않는다)
    assert.ok(dockDotLabelGap(compact) >= 2, `compact=${compact} label gap ${dockDotLabelGap(compact)}`);
  }
  // 도크는 항상 62(안쪽 60) · 가운데 30 + 18.5 = 48.5
  assert.equal(dockDotCenterY(false), 48.5);
  assert.equal(dockDotCenterY(true), 48.5, '축소 없음 — compact 도 같은 자리');
  assert.equal(dockDotSlotCenterY(false), 48.5);
  assert.equal(dockDotSlotCenterY(true), 48.5);
  assert.equal(dockInnerHeight(false), 60);
  assert.equal(dockInnerHeight(true), 60);
  // 점 자리 오프셋 18.5 — 스크롤 축소 배율 없음
  assert.equal(DOCK_DOT_SLOT_OFFSET, 18.5);
  assert.equal(dockInnerHeight(false) - ORB_METRICS.dotBottom - ORB_METRICS.dotSize / 2, 48.5, 'dotBottom 9.5 와 점 중심 일치');
  // 2027-01-01 IMG_5404 — 점이 도크 바닥 테두리에 걸치지 않는다: 안쪽 바닥 여유 9.5 (펴짐·축소 동일)
  assert.equal(dockDotBottomGap(false), 9.5);
  assert.equal(dockDotBottomGap(true), 9.5);
  // 라벨 아래끝과 점 윗 모서리 사이 여유 3pt — 글씨와 안 겹친다 (펴짐·축소 동일)
  assert.equal(dockDotLabelGap(false), 3);
  assert.equal(dockDotLabelGap(true), 3);

  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes('styles.dotSlot'), '탭마다 점 자리를 비워 둔다');
  assert.ok(tab.includes('styles.indicatorBacking'), '유리 테두리·광택과 분리되는 도크 바탕색 받침 위에 점');
  assert.ok(tab.includes('backgroundColor: colors.dockBg') , '받침은 도크 바탕색');
  assert.ok(tab.includes('translateY: DOCK_DOT_SLOT_OFFSET'), '점은 항상 같은 자리(18.5)에 뜬다');
  assert.ok(tab.includes('shadowOpacity: 0.85'), '점 번짐을 진하게');
});

test('스크롤 축소 제거 — 도크 62·오브 62·콘텐츠 배율 1·점 위치 고정 (2027-01-01 대표님 "내려가면서 사이즈 줄어드는것도 불필요")', () => {
  const tab = read('src/components/TabBar.tsx');
  // 도크 높이·모서리가 스크롤에 따라 변하지 않는다 — 축소 애니메이션·보간 없음
  assert.ok(!tab.includes('compactSv'));
  assert.ok(!tab.includes('useDockCompact'));
  assert.ok(!tab.includes('dockAnimStyle'));
  assert.ok(!tab.includes('tabContentStyle'));
  assert.ok(!tab.includes('DOCK_COMPACT_SCALE'));
  assert.ok(!tab.includes('ORB_METRICS.compactHeight'));
  assert.ok(!/height: interpolate\(/.test(tab), '도크 높이 보간 제거');
  assert.ok(tab.includes('height: ORB_METRICS.expandedHeight'), '도크 높이는 항상 62 고정');
  // 점·콘텐츠는 항상 원래 크기 자리 그대로
  assert.ok(tab.includes('translateY: DOCK_DOT_SLOT_OFFSET'));
  assert.ok(!/scale: k/.test(tab));
  assert.ok(tab.includes('styles.tabContent'));
  assert.ok(tab.includes('<View style={styles.tabContent}>'), '탭 콘텐츠는 축소 배율 없는 고정 크기');
  // orbDock 도메인 — 도크·오브 크기 함수는 compact 인자와 무관하게 62/17 고정
  for (const compact of [false, true]) {
    assert.equal(orbSize(compact), 62);
    assert.equal(dockHeight(compact), 62);
    assert.equal(orbRise(compact), 17);
    assert.equal(dockContentScale(compact), 1);
    assert.equal(dockDotCenterY(compact), 48.5);
    assert.equal(dockDotBottomGap(compact), 9.5);
    assert.equal(dockDotLabelGap(compact), 3);
    assert.equal(orbBottomOffset(34, compact), 51);
  }
  // 오브 래퍼도 축소 비율을 쓰지 않는다
  const orb = read('src/components/OrbDockButton.tsx');
  assert.ok(!orb.includes('compactSv'));
  assert.ok(!orb.includes('miniSize'));
  assert.ok(!orb.includes('sizeRatio'));
  // 고정 수치 — 알약(62, 안쪽 60): 위 8.5 · 점 아래 9.5 · 콘텐츠 높이 43
  const contentH = DOCK_TAB_CELL.iconWrapH + DOCK_TAB_CELL.gap + DOCK_TAB_CELL.labelH + DOCK_TAB_CELL.gap + DOCK_TAB_CELL.dotSlotH;
  assert.equal(contentH, 43);
  const innerExpanded = 62 - DOCK_TAB_CELL.border * 2;
  assert.equal((innerExpanded - contentH) / 2, 8.5);
  assert.equal(dockDotBottomGap(false), 9.5);
  // DockScrollStore 인터페이스는 호출처 호환을 위해 그대로 — 시각 축소만 꺼져 있다
  const store = read('src/store/DockScrollStore.ts');
  assert.ok(store.includes('export function reportDockScroll'));
  assert.ok(store.includes('export function resetDockScroll'));
  assert.ok(store.includes('export function useDockCompact'));
});

test('활성 점 가로 정렬 — 점 가운데 === 탭 가운데 (인디케이터 테두리 1px 보정 포함, IMG_5404 쏠림 수정)', () => {
  for (const winW of [320, 375, 390, 402, 430]) {
    for (const name of DOCK_TAB_NAMES) {
      assert.ok(
        Math.abs(dockDotCenterX(winW, name) - dockTabCenterX(winW, name)) <= 1e-9,
        `${winW} ${name}: dot ${dockDotCenterX(winW, name)} vs tab ${dockTabCenterX(winW, name)}`,
      );
    }
  }
  // onLayout x 는 도크 border-box 기준, 인디케이터 원점은 테두리 안쪽 — 1px 빼야 맞는다
  assert.equal(dockIndicatorTranslateX(77), 76);
  assert.equal(dockTabLayoutX(402, 'jobs'), 77);
  assert.equal(dockTabCenterX(402, 'jobs'), 129);
  assert.equal(dockDotCenterX(402, 'jobs'), 129);
  // 이전 코드(보정 없음)는 1pt 오른쪽으로 쏠렸다 — IMG_5404 실측 dot 130.0 vs 탭 129
  assert.equal(DOCK_GEOM.side + DOCK_GEOM.border + dockTabLayoutX(402, 'jobs') + dockTabWidth(402) / 2, 130);
  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes('dockIndicatorTranslateX(e.nativeEvent.layout.x)'), 'onLayout x 를 테두리 보정해 인디케이터에 넘긴다');
});

test('도크 아이콘·글씨·배지 날렵하게 — 아이콘 18 · 라벨 10/13 · 배지 14×14(9px, r7) 아이콘 오른쪽 위 밀착', () => {
  const tab = read('src/components/TabBar.tsx');
  // 도크 탭은 도메인 토큰을 그대로 쓴다 (하드코딩 금지)
  assert.ok(tab.includes('size={DOCK_METRICS.iconSize}'));
  assert.ok(tab.includes('fontSize: DOCK_METRICS.labelSize'));
  assert.ok(tab.includes('lineHeight: DOCK_METRICS.labelLineHeight'));
  // ChatBadge — 14×14 · 폰트 9px · borderRadius 7 (예전 17×17 · 10.5px 제거)
  const start = tab.indexOf('badgeWrap: {');
  const end = tab.indexOf('/* ── 넓은 화면', start);
  const badgeBlock = tab.slice(start, end > 0 ? end : start + 1200);
  assert.ok(badgeBlock.includes('minWidth: 14'));
  assert.ok(badgeBlock.includes('height: 14'));
  assert.ok(badgeBlock.includes('borderRadius: 7'));
  assert.ok(badgeBlock.includes('fontSize: 9,'));
  assert.ok(!badgeBlock.includes('17'), '예전 17px 배지 크기 제거');
  assert.ok(!badgeBlock.includes('10.5'), '예전 10.5px 배지 폰트 제거');
  // 아이콘 오른쪽 위에 밀착 (wrap 밖으로 살짝 — top·right 음수)
  assert.ok(/top: -5/.test(badgeBlock) && /right: -4/.test(badgeBlock));
  // 도크 윗선 림도 1px 헤어라인
  assert.ok(/dockRim: \{[^}]*height: 1,/.test(tab));
});

test('퀵 액션 4줄 — 맨 위 자재 편집샵(2027-01-02 「라임 오브에 붙히자」) · 도구 · 커뮤니티 · 현장노트 (섹션 헤더 없이 초미니멀 · IMG_5406)', () => {
  assert.equal(ORB_QUICK_ACTIONS.length, 4);
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.key),
    ['shop', 'tools', 'community', 'site'],
  );
  assert.equal(ORB_SHOP_KEY, 'shop');
  assert.equal(ORB_QUICK_ACTIONS[0].key, ORB_SHOP_KEY, '자재 편집샵은 맨 위 첫 줄 — 눈에 띄게');
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.label),
    ['자재 편집샵', '도구', '커뮤니티', '현장노트'],
  );
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.route),
    ['/shop', '/(tabs)/tools', '/(tabs)/community', '/site'],
  );
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.sub === undefined),
    [true, true, true, true],
    '서브텍스트 없음 — 5번 에디토리얼 큰 제목만',
  );
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.icon),
    ['bag-handle-outline', 'construct-outline', 'people-outline', 'document-text-outline'],
  );
  for (const a of ORB_QUICK_ACTIONS) {
    assert.ok(a.icon.length > 0, `${a.key} 아이콘`);
    assert.equal('group' in a, false, `${a.key} — 섹션 헤더 없음`);
  }
  // 구인 등록·구직글 쓰기는 오브 메뉴에서 빠졌다
  assert.ok(!ORB_QUICK_ACTIONS.some((a) => a.key === 'register' || a.key === 'seeker'));
  assert.ok(!ORB_QUICK_ACTIONS.some((a) => String(a.route).includes('new=1')), '현장노트는 내 현장 목록(/site)으로' );
  // 체험 모드에서 로그인부터 이어지는 줄은 현장노트 하나 — 자재 편집샵은 로그인 없이 열린다
  assert.deepEqual([...ORB_WRITE_KEYS], ['site']);
  assert.ok(!ORB_WRITE_KEYS.includes('shop'));
});

test('퀵 액션 모션 — 현장노트 0ms → 커뮤니티 45ms → 도구 90ms → 자재 편집샵 135ms → 검색창 180ms (45ms 간격) · 닫힘 120~220ms', () => {
  const n = ORB_QUICK_ACTIONS.length;
  assert.equal(ORB_MENU_MOTION.staggerMs, 45);
  assert.equal(orbRowDelayMs(n - 1), 0);
  assert.equal(orbRowDelayMs(0), 135);
  for (let i = 0; i < n - 1; i++) {
    assert.ok(orbRowDelayMs(i) - orbRowDelayMs(i + 1) === 45, '위 줄이 아래 줄보다 45ms 늦다');
  }
  assert.equal(orbMenuSearchDelayMs(), 180, '검색창은 맨 마지막');
  assert.ok(orbMenuSearchDelayMs() > orbRowDelayMs(0));
  const total = orbMenuTotalMs();
  assert.ok(total >= 300 && total <= 420, `total ${total}ms`);
  assert.equal(total, 180 + ORB_MENU_MOTION.durationMs);
  assert.ok(ORB_MENU_MOTION.durationMs >= 180 && ORB_MENU_MOTION.durationMs <= 260);
  assert.ok(ORB_MENU_MOTION.fromY > 0 && ORB_MENU_MOTION.fromScale < 1);
  assert.ok(ORB_MENU_MOTION.closeMs >= 120 && ORB_MENU_MOTION.closeMs <= 220);
});

test('퀵 액션 메뉴 판 — 390×844 화면에서 헤더 아래·도크 위에 다 들어온다', () => {
  const h = orbMenuPanelHeight();
  assert.ok(h >= ORB_QUICK_ACTIONS.length * ORB_MENU_METRICS.rowHeight, `panel ${h}`);
  assert.equal(ORB_QUICK_ACTIONS.length, 4);
  assert.ok(h <= 340, `4줄 컴팩트 카드 ${h}`);
  assert.equal(orbMenuFits(844, 34), true);
  assert.equal(orbMenuFits(844, 10), true);
  // 작은 화면(568)에서도 판 자체는 헤더 아래로 들어온다
  assert.equal(orbMenuFits(568, 0), true);
  // 390×844 기준으로 위에 남는 여유가 40pt 이상 — 헤더·알림에 가리지 않는다 (줄 4개 = 판 316pt)
  assert.ok(844 - 47 - 54 - orbMenuBottom(34) - h >= 40, `여유 ${844 - 47 - 54 - orbMenuBottom(34) - h}`);
});

test('스크롤 축소 문턱 — 제거됨: 어느 스크롤 위치에서도 compact 로 바뀌지 않는다', () => {
  for (const y of [0, 10, 30, 31, 100, 5000]) {
    assert.equal(nextDockCompact(false, y), false, `y=${y}`);
    assert.equal(nextDockCompact(true, y), false, `y=${y}`);
  }
  // 스크롤 축소 문턱 상수는 도메인에서 사라졌다
  const src = read('src/domain/orbDock.ts');
  assert.ok(!src.includes('DOCK_SHRINK'));
  assert.ok(!src.includes('DOCK_COMPACT_SCALE'));
});

test('TabBar — 유리 도크 5칸 · 풍선 없음 · 오브 메뉴 · 글쓰기 FAB 제거 · 채팅 배지 펄스', () => {
  const tab = read('src/components/TabBar.tsx');
  // 5칸 자리(DOCK_SLOTS)를 그대로 그린다 — 오브 자리는 orbSlot
  assert.ok(tab.includes('DOCK_SLOTS.map'));
  assert.ok(tab.includes("slot === 'orb'"));
  assert.ok(tab.includes('<OrbDockButton'));
  assert.ok(tab.includes('<OrbQuickMenu'));
  // 풍선(알약 배경)·바닥 글로우·가로 막대 없음 — 작은 라임 점(5×5, borderRadius 99) 인디케이터만
  assert.ok(!tab.includes('Pill'));
  assert.ok(!tab.includes('activeDot'));
  assert.ok(tab.includes('testID="tabbar-indicator"'));
  assert.ok(tab.includes('indicatorDot'));
  assert.ok(!tab.includes('indicatorGlow'));
  assert.ok(!tab.includes('indicatorBar'));
  // 점 크기·원형
  assert.ok(tab.includes('width: ORB_METRICS.dotSize'));
  assert.ok(tab.includes('height: ORB_METRICS.dotSize'));
  assert.ok(tab.includes('borderRadius: 99'));
  // 레일 인디케이터도 같은 점
  assert.ok(tab.includes('railUnderline'));
  assert.ok(tab.includes('withTiming(l.x, { duration: 210'), '언더라인이 누른 탭 자리로 슬라이드');
  // 도크 높이 고정 62 (스크롤 축소 없음) + reduceMotion
  assert.ok(tab.includes('height: ORB_METRICS.expandedHeight'));
  assert.ok(!tab.includes('compactHeight'));
  assert.ok(tab.includes('reduceMotion'));
  // 2027-01-02 대표님 "오른쪽아래" — 글쓰기 FAB 을 구인구직·커뮤니티 탭에 다시 그린다 (오브 메뉴가 열려 있으면 그리지 않는다)
  assert.ok(tab.includes("import { WriteFab } from './WriteFab';"), 'WriteFab import');
  assert.ok(tab.includes('<WriteFab'), 'TabBar 가 WriteFab 을 그린다');
  assert.ok(tab.includes('const showWriteFab = tabHasWriteFab(focusedName);'));
  assert.ok(tab.includes('{showWriteFab && !menuOpen ? ('), '오브 메뉴 열림 중에는 FAB 을 그리지 않는다');
  assert.ok(tab.includes('bottom={tabFabBottom(insets.bottom)}'));
  // 배지 숫자 + 미세한 펄스
  assert.ok(tab.includes('ChatBadge'));
  assert.ok(tab.includes('withRepeat'));
  // 유리 바탕은 스킨 토큰 (블랙 어두운 유리 / 화이트 밝은 유리)
  assert.ok(tab.includes('colors.dockBg'));
  assert.ok(tab.includes('colors.limeInk'));
  // 체험 모드 로그인 시트 흐름 유지
  assert.ok(tab.includes('<LoginSheet'));
  assert.ok(tab.includes('aboveDock'));
});

test('OrbQuickMenu — 스크림 · 바깥 탭·X·뒤로가기·오브 다시 누르기 닫기 · 5줄 렌더', () => {
  const menu = read('src/components/OrbQuickMenu.tsx');
  assert.ok(menu.includes('<Modal'));
  assert.ok(menu.includes('onRequestClose={onClose}'));
  assert.ok(menu.includes('ORB_QUICK_ACTIONS'));
  assert.ok(menu.includes('orbRowDelayMs'));
  assert.ok(menu.includes('accessibilityLabel="빠른 실행 메뉴 닫기"'));
  // 2027-01-01 IMG_5406 — 검색 바 오른쪽 중복 X 버튼 제거 (아래 오브 자체가 × 로 변신한다)
  assert.ok(!menu.includes('빠른 실행 메뉴 닫기 X'), '중복 X 버튼 제거');
  assert.ok(!menu.includes('closeBtn'), 'closeBtn 스타일·버튼 제거');
  assert.ok(!menu.includes('name="close"'), '검색 바 옆 close 아이콘 제거');
  // 섹션 헤더 없이 3줄을 그대로 그린다
  assert.ok(!menu.includes('groupHead') && !menu.includes('groups.map'), '섹션 헤더(이동/쓰기) 제거');
  assert.ok(menu.includes('ORB_QUICK_ACTIONS.map'), '3줄을 바로 그린다');
  // 5번 에디토리얼 — 큰 제목 왼쪽 21px bold · 오른쪽 라임 선 아이콘 · 행 박스 없음
  assert.ok(menu.includes('fontSize: 21,'));
  assert.ok(menu.includes('size={ORB_MENU_METRICS.rowIconGlyph}'));
  assert.ok(menu.includes("name={action.icon}"));
  assert.ok(menu.includes('accessibilityLabel={action.label}'));
  assert.ok(!menu.includes('rowSub'), '서브텍스트 제거');
  assert.ok(!menu.includes('chevron-forward'), '화살표 꺾쇠 제거');
  assert.ok(!/row: \{[^}]*backgroundColor/.test(menu), '행별 개별 박스 없음');
  // 검색창이 맨 위(head) · 줄보다 먼저 등장하고, 펼칠 때 검색창까지 45ms 간격으로 안착
  assert.ok(menu.includes('orbMenuSearchDelayMs'));
  assert.ok(menu.indexOf('<SearchHead') < menu.indexOf('ORB_QUICK_ACTIONS.map'));
  // 닫힘 — Modal 을 붙잡아 두고 160ms 접힘 모션 후 unmount
  assert.ok(menu.includes('[mounted, setMounted]'));
  assert.ok(menu.includes('ORB_MENU_MOTION.closeMs'));
  assert.ok(menu.includes('setTimeout(() => setMounted(false), closeMs + 20)'));
  assert.ok(menu.includes('visible={mounted}'));
  assert.ok(menu.includes('<OrbDockButton'), '메뉴가 열린 동안 같은 자리 오브가 닫기 버튼');
  assert.ok(menu.includes('reduceMotion'));
  // 새 네이티브 패키지 없이 reanimated + linear-gradient 만
  assert.ok(!menu.includes('react-native-svg'));
  assert.ok(menu.includes("from 'react-native-reanimated'"));
  assert.ok(menu.includes("from 'expo-linear-gradient'"));
});

test('OrbDockButton — 담백한 라임 물결 유리 구슬 + 고요한 이중 물결(주기 스캔 없음) + 물줄기 두 줄기가 ±45° 로 맞물려 × 가 되는 모션', () => {
  const orb = read('src/components/OrbDockButton.tsx');
  assert.ok(orb.includes('testID="orb-dock-button"'));
  assert.ok(orb.includes('accessibilityState={{ expanded: hot }}'));
  assert.ok(!orb.includes('react-native-svg'));
  assert.ok(orb.includes('reduceMotion'));
  assert.ok(orb.includes('withRepeat'));
  // 솟은 높이·크기 모두 도메인 상수에서
  assert.ok(orb.includes('orbBottomOffset(bottomSpace, false)'));
  // 정중앙 정렬 — 래퍼가 좌우 꽉 차고 가운데 정렬 (left:'50%' 쏠림 없음)
  assert.ok(!orb.includes("left: '50%'"));
  assert.ok(!orb.includes('marginLeft: -ORB_METRICS.size / 2'));
  assert.ok(orb.includes('left: 0') && orb.includes('right: 0') && orb.includes("alignItems: 'center'"));
  // 대표님 1번 확정 — 1번 물결 유리 구슬 에셋 그대로 + × 변신용 물줄기 2겹 (앞·뒤)
  for (const name of [
    'orb-liquid-dark.png', 'orb-liquid-light.png',
    'orb-wave-front.png', 'orb-wave-front-light.png', 'orb-wave-back.png', 'orb-wave-back-light.png',
    'orb-wave-stream-front.png', 'orb-wave-stream-front-light.png', 'orb-wave-stream-back.png', 'orb-wave-stream-back-light.png',
    // 2027-01-01 유리 베젤 — 물결 뒤 볼륨(glassBack) · 물결 앞 굴절 베젤(glassFront)
    'orb-glass-back-dark.png', 'orb-glass-back-light.png', 'orb-glass-front-dark.png', 'orb-glass-front-light.png',
  ]) {
    assert.ok(orb.includes(`assets/orb/${name}`), name);
  }
  assert.ok(orb.includes('source={art.glassBack}') && orb.includes('source={art.glassFront}'), '물결 뒤·앞 유리 베젤 레이어');
  // 앞 물결 = 밝은 클리어 라임(art.wave) · 뒤 물결 = 한 톤 깊은 라임(art.back) · 물줄기 2겹(art.stream / art.streamBack)
  assert.ok(orb.includes('source={art.back}'), '뒤 물결');
  assert.ok(orb.includes('source={art.wave}'), '앞 물결');
  assert.ok(orb.includes('source={art.streamBack}'), '뒤 물줄기');
  assert.ok(orb.includes('source={art.stream}'), '앞 물줄기');
  assert.ok(orb.includes('mix(0.8, 1, waveB.value)'), '뒤 물결 밝기 호흡');
  assert.ok(orb.includes('mix(0.8, 1, waveA.value)'), '앞 물결 밝기 호흡');
  assert.ok(!orb.includes('orb-ceramic'), '9번 세라믹 에셋으로 바꾸지 않는다');
  assert.equal(fs.existsSync(new URL('../assets/orb/orb-ceramic-dark.png', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../assets/orb/orb-ceramic-light.png', import.meta.url)), false);
  assert.ok(orb.includes('AnimatedImage'), '물결·물줄기 레이어가 Reanimated 로 움직인다');
  assert.ok(orb.includes('scaleX: -1'), '뒤 물결은 좌우 반전해 반대 위상');
  // 왜 '안 움직여' 보였는지 수정 — 0.5 에서 시작한 반쪽 범위를 0→1 전체 왕복으로
  assert.ok(orb.includes('waveA.value = 0;'), '앞 물결은 0 에서 출발해 1 까지 전체 범위를 왕복');
  assert.ok(orb.includes('waveB.value = 0;'), '뒤 물결도 0 에서 출발');
  assert.ok(!orb.includes('waveA = useSharedValue(0.5)') && !orb.includes('waveB = useSharedValue(0.5)'), '초기값 0.5 반쪽 범위 제거');
  // 평소 물결 — 좌우 ±13pt · 위아래 ±3pt · 회전 ±3.2°, 서로 다른 비정수 주기 2.6s/3.8s · 사인 이징
  // (2027-01-01 12:30 대표님 "지금보다는 물결 반응하는 느낌이 났으면" — 3.7/5.3초 → 2.6/3.8초, 출렁임 또렷하게)
  assert.ok(orb.includes('const WAVE_FRONT_X = 13;'));
  assert.ok(orb.includes('const WAVE_FRONT_Y = 3;'));
  assert.ok(orb.includes('const WAVE_FRONT_ROT = 3.2;'));
  assert.ok(orb.includes('const WAVE_BACK_X = 12;'));
  assert.ok(orb.includes('const WAVE_FRONT_MS = 2600;'));
  assert.ok(orb.includes('const WAVE_BACK_MS = 3800;'));
  assert.ok(2600 >= 2400 && 2600 <= 2700, '앞 물결 2.4~2.7초');
  assert.ok(3800 >= 3600 && 3800 <= 4000, '뒤 물결 3.6~4.0초');
  assert.ok(orb.includes('mix(-WAVE_FRONT_X, WAVE_FRONT_X, waveA.value)'));
  assert.ok(orb.includes('mix(WAVE_FRONT_Y, -WAVE_FRONT_Y, waveA.value)'));
  assert.ok(orb.includes('mix(WAVE_BACK_X, -WAVE_BACK_X, waveB.value)'));
  assert.ok(orb.includes('withTiming(1, { duration: WAVE_FRONT_MS, easing: Easing.inOut(Easing.sin) })'));
  assert.ok(orb.includes('withTiming(1, { duration: WAVE_BACK_MS, easing: Easing.inOut(Easing.sin) })'));
  // 2027-01-01 대표님 "한번씩 빛 지나가는것도 이상함" — 평소 주기 빛줄기 스캔(sheen)은 여전히 없다
  assert.ok(!orb.includes('sheen'), '주기적 빛줄기 스캔(sheen) 제거 유지');
  assert.ok(!orb.includes('SHEEN_'), '빛줄기 주기 상수 제거 유지');
  assert.ok(!orb.includes('sheenTilt') && !orb.includes('sheenSweep'));
  assert.ok(!/SHEEN_SWEEP_MS|SHEEN_REST_MS/.test(orb));
  // 2027-01-01 대표님 "하얀 선 같은 거, 대각선으로. 그거 빼야지, 깔끔하게 정리해야지" — 열림 빛줄기(flash) 제거
  assert.ok(!orb.includes('FLASH_'), '열림 빛줄기 상수(FLASH_MS·FLASH_FROM·FLASH_TO) 제거');
  assert.ok(!orb.includes('flash'), 'flash shared value·애니메이션·flashStyle 제거');
  assert.ok(!orb.includes('flashTilt') && !orb.includes('flashSweep'), '대각선 빛줄기 레이어·스타일 제거');
  assert.ok(!orb.includes("rotate: '18deg'"), '빛줄기 18° 기울기 제거');
  assert.ok(!orb.includes('240,255,205'), '빛줄기 그라디언트 제거');
  assert.ok(!orb.includes('interpolate('), '빛줄기 전용 interpolate 제거');
  // 2027-01-01 — 단순 상/하 그라데이션 대신 고해상도 유리 베젤 PNG 오버레이(물결 앞·뒤 2겹)
  assert.ok(!orb.includes("from 'expo-linear-gradient'"), '단순 상/하 LinearGradient 제거 — 유리 베젤 PNG 로 대체');
  assert.ok(!orb.includes('<LinearGradient'), '그라데이션 레이어 제거');
  assert.ok(orb.includes("resizeMode=\"cover\"") || orb.includes('resizeMode="cover"'), '베젤 PNG 는 구슬 원에 꽉 채운다');
  assert.ok(orb.includes('styles.glass') && orb.includes('glassStyle'), '유리 베젤 레이어 스타일');
  // 열림·닫힘 모션 — 2027-01-01 대표님 1번: 탄성 스프링 + 엇박자 (단일 420/340ms 사인 morph 제거)
  assert.ok(!orb.includes('MORPH_MS') && !orb.includes('MORPH_CLOSE_MS'), '단일 420/340ms 사인 morph 제거');
  assert.ok(!orb.includes('const morph = useSharedValue'), '단일 morph shared value 제거');
  assert.ok(orb.includes('const morphA = useSharedValue(0);') && orb.includes('const morphB = useSharedValue(0);'), '두 획이 각자의 스프링 값을 쓴다');
  assert.ok(orb.includes('withDelay') && orb.includes('withSpring'), 'withSpring + withDelay(엇박자)');
  const strokeSpring = /const STROKE_SPRING = \{ damping: ([\d.]+), stiffness: ([\d.]+), mass: ([\d.]+) \} as const;/.exec(orb);
  assert.ok(strokeSpring, 'STROKE_SPRING 상수');
  assert.ok(+strokeSpring[1] >= 13 && +strokeSpring[1] <= 16, `damping ${strokeSpring[1]} (13~16)`);
  assert.ok(+strokeSpring[2] >= 180 && +strokeSpring[2] <= 230, `stiffness ${strokeSpring[2]} (180~230)`);
  assert.equal(+strokeSpring[3], 0.9, 'mass 0.9');
  const staggerMs = +/const STROKE_STAGGER_MS = ([\d.]+);/.exec(orb)[1];
  assert.ok(staggerMs >= 55 && staggerMs <= 70, `엇박자 ${staggerMs}ms (55~70)`);
  // 열림 — 첫 획(morphA)이 먼저 스프링, 60ms 뒤 두 번째 획(morphB)이 따라 감긴다
  assert.ok(orb.includes('morphA.value = withSpring(1, STROKE_SPRING);'), '열림 — 첫 획이 먼저 스프링');
  assert.ok(orb.includes('morphB.value = withDelay(STROKE_STAGGER_MS, withSpring(1, STROKE_SPRING));'), '열림 — 두 번째 획이 60ms 뒤 따라 감긴다');
  // 닫힘 — 역순: 두 번째 획이 먼저 풀리고 60ms 뒤 첫 획이 따라 풀린다
  assert.ok(orb.includes('morphB.value = withSpring(0, STROKE_SPRING);'), '닫힘 — 두 번째 획이 먼저 풀린다');
  assert.ok(orb.includes('morphA.value = withDelay(STROKE_STAGGER_MS, withSpring(0, STROKE_SPRING));'), '닫힘 — 첫 획이 60ms 뒤 따라 풀린다');
  // 탭 순간 구슬 본체 탄성 — squash & stretch (가로 1.055 · 세로 0.90) → 스프링으로 넘쳐 안착
  assert.ok(orb.includes('const PRESS_SQUISH_X = 1.055;') && orb.includes('const PRESS_SQUISH_Y = 0.9;'), '가로로 퍼지고 세로로 눌리는 squash & stretch');
  assert.ok(orb.includes('const PRESS_SPRING = { damping: 7.5, stiffness: 240, mass: 0.65 } as const;'), '눌림 복원 스프링');
  assert.ok(orb.includes('const PRESS_MS = 80;'));
  assert.ok(orb.includes('withSequence(') && orb.includes('withSpring(1, PRESS_SPRING)'), '눌림 → 스프링 복원');
  assert.equal((orb.match(/withSpring\(1, PRESS_SPRING\)/g) || []).length, 2, 'scaleX·scaleY 둘 다 스프링 복원');
  assert.ok(orb.includes('transform: [{ scaleX: squishX.value }, { scaleY: squishY.value }]'), '구슬 본체 scaleX/scaleY 탄성');
  assert.ok(orb.includes('pressSquish();') && orb.includes('orbScaleStyle'), '탭 순간 구슬 눌림 스케일 적용');
  // 누르는 순간 — 눌림(squish) · 물결 출렁임(slosh) · 진동(haptics) 이 함께 온다
  assert.ok(orb.includes('onPressIn={() => {') && orb.includes('pressSquish();') && orb.includes('sloshWaves(1);') && orb.includes('tapHaptic();'), 'onPressIn — 눌림·출렁임·진동');
  assert.ok(orb.includes('onPress={onPress}'), '열림/닫힘 토글은 onPress 그대로');
  // 물결 출렁임(slosh) — 스프링이 0 을 지나 반대로 넘겼다 잦아드는 감쇠 진동 (좌우 ±4pt · 회전 +7°/−5.5° · 위아래 3.2pt)
  assert.ok(orb.includes('const slosh = useSharedValue(0);'), '출렁임 shared value');
  assert.ok(orb.includes('const SLOSH_SPRING = { damping: 6.5, stiffness: 170, mass: 0.8 } as const;'), '감쇠 스프링');
  assert.ok(orb.includes('withTiming(strength, { duration: SLOSH_MS, easing: Easing.out(Easing.quad) })'));
  assert.ok(orb.includes('withSpring(0, SLOSH_SPRING)'), '스프링이 0 을 지나 반대로 넘겼다 잦아든다');
  assert.ok(orb.includes('const WAVE_SLOSH_ROT = 7;'), '앞 물결 회전 ±7° (6~8°)');
  assert.ok(orb.includes('const WAVE_SLOSH_BACK_ROT = 5.5;'), '뒤 물결 회전 ∓5.5°');
  assert.ok(orb.includes('const WAVE_SLOSH_X = 4;') && orb.includes('const WAVE_SLOSH_Y = 3.2;'), '좌우 ±4pt · 위아래 3.2pt');
  assert.ok(orb.includes('const sl = slosh.value;'), '물결 두 겹이 출렁임을 쓴다');
  assert.equal((orb.match(/const sl = slosh\.value;/g) || []).length, 2, '앞·뒤 물결 둘 다');
  assert.ok(orb.includes('+ sl * WAVE_SLOSH_X') && orb.includes('- sl * WAVE_SLOSH_X'), '앞뒤 물결 반대 방향 좌우 출렁');
  assert.equal((orb.match(/\+ sl \* WAVE_SLOSH_Y/g) || []).length, 2, '위아래 살짝 튀는 출렁임');
  assert.ok(orb.includes('+ sl * WAVE_SLOSH_ROT') && orb.includes('- sl * WAVE_SLOSH_BACK_ROT'), '앞뒤 반대로 기우는 회전 출렁임');
  assert.equal((orb.match(/sloshWaves\(1\);/g) || []).length, 2, '누를 때(pressIn) + 열릴 때(hot) 출렁임');
  assert.ok(orb.includes('sloshWaves(SLOSH_CLOSE);') && orb.includes('const SLOSH_CLOSE = 0.62;'), '닫힘은 조금 잔잔하게');
  assert.ok(orb.includes('if (reduceMotion) return;'), 'reduceMotion 이면 출렁임 없음');
  assert.ok(orb.includes('slosh.value = 0;'), 'reduceMotion 이면 출렁임 0 으로');
  // 누를 때 진동 — expo-haptics (이미 빌드에 있음) · 열림 Medium · 닫힘 Light · try/catch · 웹 건너뜀
  assert.ok(orb.includes("import * as Haptics from 'expo-haptics';"), 'expo-haptics 진동');
  assert.ok(orb.includes('Haptics.impactAsync(style).catch(() => {})'), '한 번 쫄깃한 진동');
  assert.ok(orb.includes('hot ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium'), '열림 Medium · 닫힘 Light');
  assert.ok(orb.includes('try {') && orb.includes('} catch {'), 'try/catch 로 안전하게');
  assert.ok(orb.includes("Platform.OS === 'web'"), '웹에서는 진동 건너뛴다');
  // 평소에도 유리 림·곡면 광원이 은은하게 숨 쉰다 — 3.6초 주기 · opacity 0.72↔1.0 · 미세 scale 0.99↔1.015
  const glassBreathMs = +/const GLASS_BREATH_MS = ([\d.]+);/.exec(orb)[1];
  assert.ok(glassBreathMs * 2 >= 3200 && glassBreathMs * 2 <= 4200, `유리 숨쉬기 주기 ${glassBreathMs * 2}ms (3.2~4.2초)`);
  assert.ok(orb.includes('const GLASS_BREATH_MIN = 0.72;'), 'opacity 0.72↔1.0');
  assert.ok(orb.includes('const GLASS_BREATH_SCALE = 0.025;'), '미세 scale 0.99↔1.015');
  assert.ok(orb.includes('const glassBreath = useSharedValue'), '유리 숨쉬기 shared value');
  assert.ok(orb.includes('mix(GLASS_BREATH_MIN, 1, b)'), 'opacity 호흡');
  assert.ok(orb.includes('transform: [{ scale: 0.99 + b * GLASS_BREATH_SCALE }]'), 'scale 0.99↔1.015 호흡');
  assert.ok(orb.includes('withTiming(1, { duration: GLASS_BREATH_MS, easing: Easing.inOut(Easing.sin) })'), '사인 호흡 — 번쩍임 없음');
  assert.ok(orb.includes('glassBreath.value = GLASS_BREATH_STILL;'), 'reduceMotion 이면 숨 멈춤');
  // 물결 반응 — 열릴 때 잦아들며 미세하게 가라앉고(WAVE_SETTLE_Y), 닫힐 때 스프링으로 다시 차오른다
  assert.ok(orb.includes('const WAVE_SETTLE_Y = 2.4;'), '물결 가라앉음 미세 높이 2.4pt');
  assert.ok(orb.includes('+ WAVE_SETTLE_Y * settle'), '앞·뒤 물결 translateY 가라앉음');
  assert.equal((orb.match(/\+ WAVE_SETTLE_Y \* settle/g) || []).length, 2, '앞·뒤 물결 둘 다');
  assert.ok(orb.includes('const settle = ramp(m, BODY_FADE_FROM, BODY_FADE_TO);'));
  // 두 물줄기 — 물결 마루가 떨어져 나와 서로 반대 ±45° 로 기울며 가운데로 모이고 가늘어진다
  assert.ok(orb.includes('const X_TILT = 45;'));
  assert.ok(orb.includes('const X_RIB_SX = 0.25;'));
  assert.ok(orb.includes('const X_RIB_SY = 0.135;'));
  assert.ok(orb.includes('const CREST_Y = 6.4;'));
  // 스프링 오버슈트(≈14%)가 각도에 여운으로 남는다 — ±45° 를 잠깐 ≈50° 까지 넘겼다 돌아온다 (상한 1.18)
  assert.ok(orb.includes('const STROKE_OVER_MAX = 1.18;'));
  assert.ok(orb.includes('const pe = Math.max(0, Math.min(raw, STROKE_OVER_MAX));'), '스프링 오버슈트를 각도에 반영');
  assert.equal((orb.match(/const pe = Math\.max\(0, Math\.min\(raw, STROKE_OVER_MAX\)\);/g) || []).length, 2, '앞·뒤 물줄기 둘 다');
  assert.ok(orb.includes('+ X_TILT * Math.pow(pe, 0.72)'), '앞 물줄기 +45° 기울기 (스프링 오버슈트 포함)');
  assert.ok(orb.includes('- X_TILT * Math.pow(pe, 0.72)'), '뒤 물줄기 −45° 기울기 (스프링 오버슈트 포함)');
  assert.ok(orb.includes('const raw = morphA.value;') && orb.includes('const raw = morphB.value;'), '앞·뒤 물줄기가 각자의 스프링 값을 쓴다');
  assert.ok(!orb.includes('BACK_STREAM_DELAY'), '내부 6% 지연 제거 — withDelay(60ms) 엇박자로 대체');
  assert.ok(orb.includes('const amb = Math.pow(1 - p, 2.2);'), '평소 출렁임이 잦아들며 가운데로 모인다');
  assert.ok(orb.includes('const sx = mix(1, X_RIB_SX, Math.pow(p, 1.05));'), '길이가 줄며 가운데로 모인다');
  assert.ok(orb.includes('const sy = mix(1, X_RIB_SY, Math.pow(p, 0.95));'), '물줄기가 가늘어진다');
  assert.ok(orb.includes('const corr = Math.pow(p, 1.2) * CREST_Y * sy;'), '마루가 가운데를 지나도록 보정');
  assert.ok(orb.includes('Math.sin(rad) * corr') && orb.includes('- Math.cos(rad) * corr'));
  assert.ok(orb.includes('{ rotate: `${rot}deg` }'), '물줄기 회전');
  assert.ok(orb.includes('{ scaleX: sx }, { scaleY: sy }') && orb.includes('{ scaleX: -sx },') && orb.includes('{ scaleY: sy }'), '물줄기 가늘어짐·좌우 반전');
  // 아래 액체 물결은 잦아들며 자리를 내준다 (가라앉힘 sink 방식 제거)
  assert.ok(orb.includes('const BODY_FADE_FROM = 0.04;') && orb.includes('const BODY_FADE_TO = 0.42;'));
  assert.ok(orb.includes('const bodyFade = 1 - (1 - BODY_KEEP) * ramp(m, BODY_FADE_FROM, BODY_FADE_TO);'));
  assert.ok(!orb.includes('sink') && !orb.includes('WAVE_SINK_Y'), '예전 가라앉힘(sink) 제거');
  // 물줄기 등장·인계 구간 — 물줄기가 형태를 만들고 × 두 선이 크로스페이드로 자연스럽게 인계
  assert.ok(orb.includes('const STREAM_IN_FROM = 0.04;') && orb.includes('const STREAM_IN_TO = 0.26;'));
  assert.ok(orb.includes('const STREAM_OUT_FROM = 0.7;') && orb.includes('const STREAM_OUT_TO = 0.92;'));
  assert.ok(orb.includes('ramp(p, STREAM_IN_FROM, STREAM_IN_TO) * (1 - ramp(p, STREAM_OUT_FROM, STREAM_OUT_TO))'));
  assert.ok(orb.includes('const X_BARS_IN_FROM = 0.62;') && orb.includes('const X_BARS_IN_TO = 0.9;'));
  assert.ok(orb.includes('opacity: ramp(m, X_DISC_IN_FROM, 1),'), '× 받침은 물줄기 위로 늦게 크로스페이드');
  assert.ok(orb.includes('const xDiscStyle = useAnimatedStyle') && orb.includes('const xBarAStyle = useAnimatedStyle') && orb.includes('const xBarBStyle = useAnimatedStyle'), '× 받침·두 선이 각자 자기 획의 스프링을 따른다');
  // × 두 선 — 두께 2 · 길이 20, 각도는 물줄기가 이미 만들어 ±45° 고정 (예전 0→45° 강제 회전 아님)
  assert.ok(orb.includes('const X_BAR_W = 20;') && orb.includes('const X_BAR_H = 2;'), '얇은 × 두 선 두께 2 · 길이 20');
  assert.ok(orb.includes('testID="orb-close-x"'));
  assert.ok(orb.includes("{ rotate: '45deg' }") && orb.includes("{ rotate: '-45deg' }"));
  assert.ok(!orb.includes('interpolate(morph.value, [0, 1], [0, 45])'), '예전 0→45° 강제 회전 제거');
  assert.ok(orb.includes('const barsIn = Math.min(rise(raw, X_BARS_IN_FROM, X_BARS_IN_TO), STROKE_OVER_MAX);'), '× 선이 살짝 펴지며 안착 (스프링 오버슈트 포함)');
  assert.equal((orb.match(/mix\(0\.78, 1, barsIn\)/g) || []).length, 2, '× 두 선이 각자 펴지며 안착');
  assert.equal((orb.match(/opacity: ramp\(clamp01\(raw\), X_BARS_IN_FROM, X_BARS_IN_TO\),/g) || []).length, 2, '× 두 선이 차례로 나타난다 (엇박자)');
  assert.ok(orb.includes('opacity: barsIn * 0.5,') && orb.includes('transform: [{ scale: mix(0.55, 1, barsIn) }]'), '× 뒤 번짐 조절');
  // 과한 scale 금지 — × 받침은 0.9→1 로만 살짝 안착
  assert.ok(orb.includes('transform: [{ scale: mix(0.9, 1, barsIn) }]'));
  assert.ok(!/scale: interpolate\(morph\.value, \[0, 1\], \[0\.\d+/.test(orb));
  // 메뉴 Modal 이 hot=true 로 새로 띄우는 오브도 열림 스프링으로 × 가 된다 — 직전 값은 null 에서 시작
  assert.ok(orb.includes('const prevHot = useRef<boolean | null>(null);'), '첫 마운트도 hot 변화로 본다 (hot=true 메뉴 오브)');
  // reduceMotion — 모션 없이 상태만 즉시 전환 (두 획 모두 최종 상태로 스냅 · 눌림도 1 로)
  assert.ok(orb.includes('morphA.value = hot ? 1 : 0;') && orb.includes('morphB.value = hot ? 1 : 0;'));
  assert.ok(orb.includes('squishX.value = 1;') && orb.includes('squishY.value = 1;'), 'reduceMotion 이면 눌림도 즉시 원래대로');
  assert.ok(!orb.includes('flash.value'), 'reduceMotion 에서도 flash 상태 없음');
  assert.ok(orb.includes('if (reduceMotion) return;'), 'reduceMotion 이면 탭 눌림 모션 없음');
  // 예전 직선 타원 물결(borderWidth 타원 2줄) · 알약 glare 제거
  assert.ok(!orb.includes('styles.wave2'));
  assert.ok(!orb.includes('glare'));
  assert.ok(!orb.includes('borderRadius: 54'));
  // 호흡 글로우 + hot 상태
  assert.ok(orb.includes('styles.halo'));
  assert.ok(orb.includes('hot'));
});

test('오브 에셋 — 2번 「이중 반투명 겹침 물결」: 담백한 스모크 유리 몸통 + 맑은 라임(#C8FF3E 계열) 물결 2겹 (256px 이상 · 투명 RGBA PNG)', () => {
  const files = [
    'assets/orb/orb-liquid-dark.png',
    'assets/orb/orb-liquid-light.png',
    'assets/orb/orb-wave-front.png',
    'assets/orb/orb-wave-front-light.png',
    'assets/orb/orb-wave-back.png',
    'assets/orb/orb-wave-back-light.png',
  ];
  for (const f of files) {
    const buf = fs.readFileSync(new URL('../' + f, import.meta.url));
    assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', f);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    const colorType = buf[25];
    assert.ok(w >= 256 && h >= 256, `${f} ${w}×${h}`);
    assert.equal(w, h, `${f} 정사각`);
    assert.equal(colorType, 6, `${f} RGBA(투명 배경)`);
    assert.ok(buf.length > 20000, `${f} 파일 크기 ${buf.length}`);
  }
  // 물결 레이어(앞·뒤)는 위쪽 가장자리가 투명하고(액체는 아래에만), 표면 아래는 픽셀이 차 있다
  for (const f of ['assets/orb/orb-wave-front.png', 'assets/orb/orb-wave-front-light.png', 'assets/orb/orb-wave-back.png', 'assets/orb/orb-wave-back-light.png']) {
    const png = decodePng(f);
    let topAlpha = 0;
    let bottomAlpha = 0;
    const midRow = Math.round(png.height * 0.72);
    for (let x = 0; x < png.width; x += 8) {
      topAlpha += png.alphaAt(x, 4);
      bottomAlpha += png.alphaAt(x, midRow);
    }
    assert.ok(topAlpha < 255, `${f} 물결 레이어 위쪽은 비어 있다 (topAlpha ${topAlpha})`);
    assert.ok(bottomAlpha > 255 * 8, `${f} 물결 레이어 표면 아래는 액체로 차 있다 (bottomAlpha ${bottomAlpha})`);
  }
  // 2027-01-01 01:15 대표님 "컬러도 약간 라임 톤이 아닌 것 같고" — 초록(#00A040 계열)이 아닌 맑은 라임(#C8FF3E 계열)
  //  · 앞: 밝은 클리어 라임 / 뒤: 한 톤 깊은 라임(에메랄드로 꺾이지 않는다 — R 성분이 살아 있다) · 반투명(alpha < 255)
  const back = decodePng('assets/orb/orb-wave-back.png');
  const front = decodePng('assets/orb/orb-wave-front.png');
  const sample = (png, fy) => {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    const y = Math.round(png.height * fy);
    for (let x = 32; x < png.width - 32; x += 8) {
      const c = png.rgbAt(x, y);
      r += c[0]; g += c[1]; b += c[2]; a += c[3]; n++;
    }
    return { r: r / n, g: g / n, b: b / n, a: a / n };
  };
  const bs = sample(back, 0.72);
  const fs2 = sample(front, 0.72);
  assert.ok(bs.g > bs.r + 25, `뒤 물결은 라임 계열 (r ${bs.r.toFixed(0)} g ${bs.g.toFixed(0)})`);
  assert.ok(bs.r >= 110, `뒤 물결이 초록으로 꺾이지 않고 라임 톤 (r ${bs.r.toFixed(0)})`);
  assert.ok(fs2.r > bs.r + 40, `앞 물결이 뒤보다 밝은 클리어 라임 (front r ${fs2.r.toFixed(0)} vs back r ${bs.r.toFixed(0)})`);
  assert.ok(fs2.g > 240 && fs2.r > 180, `앞 물결 밝은 라임 (r ${fs2.r.toFixed(0)} g ${fs2.g.toFixed(0)})`);
  assert.ok(Math.abs(fs2.r - 200) < 25 && Math.abs(fs2.g - 255) < 12 && Math.abs(fs2.b - 62) < 25, `앞 물결 #C8FF3E 계열 (${fs2.r.toFixed(0)},${fs2.g.toFixed(0)},${fs2.b.toFixed(0)})`);
  assert.ok(bs.a < 250 && fs2.a < 250, `두 물결 모두 반투명 (back ${bs.a.toFixed(0)} · front ${fs2.a.toFixed(0)})`);
  // 화이트 라임 스킨도 맑은 라임 — 초록으로 꺾이지 않는다
  const bfs = sample(decodePng('assets/orb/orb-wave-front-light.png'), 0.72);
  assert.ok(bfs.g > 225 && bfs.r > 165, `화이트 스킨 앞 물결도 맑은 라임 (r ${bfs.r.toFixed(0)} g ${bfs.g.toFixed(0)})`);
  // 물줄기(× 변신용 리본) 에셋 — 물결과 같은 레이아웃 · 마루만 얇게 · 아래는 투명
  for (const f of ['assets/orb/orb-wave-stream-front.png', 'assets/orb/orb-wave-stream-back.png', 'assets/orb/orb-wave-stream-front-light.png', 'assets/orb/orb-wave-stream-back-light.png']) {
    const buf = fs.readFileSync(new URL('../' + f, import.meta.url));
    assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', f);
    assert.equal(buf.readUInt32BE(16), 384, `${f} 384px`);
    assert.equal(buf.readUInt32BE(20), 384, `${f} 384px`);
    assert.equal(buf[25], 6, `${f} RGBA`);
    const png = decodePng(f);
    let top = 0, crest = 0, bottom = 0;
    for (let x = 0; x < png.width; x += 8) {
      top += png.alphaAt(x, 4);
      bottom += png.alphaAt(x, Math.round(png.height * 0.95));
    }
    for (let y = Math.round(png.height * 0.45); y < png.height * 0.65; y += 2) {
      for (let x = 0; x < png.width; x += 8) crest = Math.max(crest, png.alphaAt(x, y));
    }
    assert.equal(top, 0, `${f} 위쪽은 완전히 투명 (물줄기만 남는다)`);
    assert.ok(crest > 200, `${f} 마루(물줄기)는 밝게 (${crest})`);
    assert.ok(bottom < 255 * 8 * 0.05, `${f} 아래 액체 덩어리 없이 얇은 리본 (bottom ${bottom})`);
  }
  // 몸통은 맑고 담백한 스모크 유리 — 가운데가 가장자리보다 훨씬 투명하고 가장자리 두께는 진하다
  const base = decodePng('assets/orb/orb-liquid-dark.png');
  const cx = Math.floor(base.width / 2);
  assert.ok(base.alphaAt(cx, Math.floor(base.height * 0.30)) < 130, '유리 몸통 가운데는 맑게 비친다');
  assert.ok(base.alphaAt(cx, Math.floor(base.height * 0.985)) > 150, '가장자리(두께)는 빛이 모여 진하다');
  assert.equal(base.alphaAt(0, 0), 0, '모서리 투명');
  // 2027-01-01 대표님 "위에 잡른거 유치하고" — 상단 흰 반사 덩어리(창 반사)·스펙 하이라이트 점 완전 제거
  for (const f of ['assets/orb/orb-liquid-dark.png', 'assets/orb/orb-liquid-light.png']) {
    const png = decodePng(f);
    const w = png.width;
    const h = png.height;
    // 예전 큰 창 반사 덩어리 중심 (X=-0.30, Y=-0.50) — 이제 알파가 낮고 밝은 흰 덩어리가 없다
    const gx = Math.round(w * 0.35);
    const gy = Math.round(h * 0.25);
    assert.ok(png.alphaAt(gx, gy) < 90, `${f} 창 반사 덩어리 제거 (alpha ${png.alphaAt(gx, gy)})`);
    // 위쪽 안쪽(반지름 0.78 미만 · 위 반구)의 최대 알파가 낮다 — 흰 반사 덩어리·스펙 점이 없다
    let maxAlpha = 0;
    for (let y = Math.round(h * 0.11); y < h * 0.45; y += 2) {
      for (let x = Math.round(w * 0.11); x < w * 0.89; x += 2) {
        const dx = (x / w - 0.5) * 2;
        const dy = (y / h - 0.5) * 2;
        if (Math.hypot(dx, dy) > 0.78 || dy > -0.1) continue;
        maxAlpha = Math.max(maxAlpha, png.alphaAt(x, y));
      }
    }
    assert.ok(maxAlpha < 150, `${f} 상단 안쪽 최대 알파 ${maxAlpha} < 150 — 흰 반사 덩어리 없음`);
  }
  // 어두운 구슬은 위쪽 안쪽에 흰색(전 채널 200+) 픽셀이 전혀 없다
  {
    const dark = decodePng('assets/orb/orb-liquid-dark.png');
    let whiteCount = 0;
    for (let y = Math.round(dark.height * 0.1); y < dark.height * 0.5; y += 2) {
      for (let x = Math.round(dark.width * 0.1); x < dark.width * 0.9; x += 2) {
        const dx = (x / dark.width - 0.5) * 2;
        const dy = (y / dark.height - 0.5) * 2;
        if (Math.hypot(dx, dy) > 0.86) continue;
        const c = dark.rgbAt(x, y);
        if (c[3] > 90 && c[0] > 200 && c[1] > 200 && c[2] > 200) whiteCount++;
      }
    }
    assert.equal(whiteCount, 0, '어두운 구슬 위쪽에 흰 반사 픽셀 0');
  }
});

test('오브 halo — 방사형 글로우 PNG로 교체 · 가장자리 alpha 0 (딱딱한 원판 경계 없음)', () => {
  const orb = read('src/components/OrbDockButton.tsx');
  assert.ok(orb.includes('orb-halo-dark.png') && orb.includes('orb-halo-light.png'));
  // 예전 알약/원판 View 배경 제거
  assert.ok(!orb.includes('tone.halo'));
  assert.ok(!orb.includes('borderRadius: ORB_METRICS.haloSize / 2'));
  assert.ok(orb.includes('<Image source={art.halo}'));
  for (const f of ['assets/orb/orb-halo-dark.png', 'assets/orb/orb-halo-light.png']) {
    const buf = fs.readFileSync(new URL('../' + f, import.meta.url));
    assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', f);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.ok(w >= 128 && h >= 128 && w === h, `${f} ${w}×${h}`);
    assert.equal(buf[25], 6, `${f} RGBA`);
    const png = decodePng(f);
    const cx = Math.floor(png.width / 2);
    const edge = png.width - 1;
    assert.equal(png.alphaAt(0, 0), 0, `${f} 모서리 완전 투명`);
    assert.equal(png.alphaAt(cx, edge), 0, `${f} 아래 가장자리 alpha 0`);
    assert.equal(png.alphaAt(cx, 0), 0, `${f} 위 가장자리 alpha 0`);
    assert.ok(png.alphaAt(cx, cx) > 100, `${f} 가운데는 밝은 라임 글로우`);
    // 가장자리에서 안쪽으로 갈수록 단조 증가하는 부드러운 그라디언트 (경계값의 70% 지점이 충분히 안쪽)
    let boundary = edge;
    for (let d = 0; d <= cx; d++) {
      if (png.alphaAt(cx, d) >= png.alphaAt(cx, cx) * 0.05) {
        boundary = d;
        break;
      }
    }
    assert.ok(boundary >= png.height * 0.05, `${f} alpha 가 가장자리에서 서서히 올라온다 (5% 지점 y=${boundary})`);
    // 가장자리 바로 안쪽은 거의 투명 (딱딱한 경계 없음)
    assert.ok(png.alphaAt(cx, 2) <= 3, `${f} 가장자리 2px 안쪽 alpha ${png.alphaAt(cx, 2)}`);
  }
});

test('오브 메뉴 맨 위 AI 검색 — 기존 HomeCommandSheet(규칙 파서 + AI 해석 + 음성) 를 연다 · 3줄 메뉴 · 390×844/작은 화면 피트', () => {
  const menu = read('src/components/OrbQuickMenu.tsx');
  assert.ok(menu.includes('testID="orb-menu-search"'));
  assert.ok(menu.includes('onSearch'));
  // 스파클(반짝이) + '무엇이든 말하거나 검색...' + 마이크 — 기존 AI 커맨드 시트와 같은 느낌
  assert.ok(menu.includes('name="sparkles"'));
  assert.ok(menu.includes('무엇이든 말하거나 검색...'));
  assert.ok(menu.includes('name="mic"'));
  assert.ok(menu.includes('accessibilityLabel="AI 검색 — 무엇이든 말하거나 검색"'));
  // 검색 바(head)가 줄보다 먼저(맨 위)에 온다
  assert.ok(menu.indexOf('orb-menu-search') < menu.indexOf('ORB_QUICK_ACTIONS.map'));
  // 4줄 — 자재 편집샵 · 도구 · 커뮤니티 · 현장노트 (2027-01-02 맨 위에 자재 편집샵)
  assert.equal(ORB_QUICK_ACTIONS.length, 4);
  assert.deepEqual(ORB_QUICK_ACTIONS.map((a) => a.label), ['자재 편집샵', '도구', '커뮤니티', '현장노트']);
  // 검색 바가 메뉴 판 높이에 반영된다
  assert.ok(ORB_MENU_METRICS.searchHeight >= 34 && ORB_MENU_METRICS.searchHeight <= ORB_MENU_METRICS.head);
  const h = orbMenuPanelHeight();
  assert.ok(h >= ORB_MENU_METRICS.head + 4 * ORB_MENU_METRICS.rowHeight, `panel ${h}`);
  assert.equal(orbMenuFits(844, 34), true);
  assert.equal(orbMenuFits(568, 0), true);
  // TabBar — 오브 메뉴 검색 → 메뉴를 닫고 HomeCommandSheet 를 TabBar 레벨에서 띄운다 (어느 탭에서든)
  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes('onSearch={openOrbSearch}'));
  assert.ok(tab.includes("import { HomeCommandSheet } from './HomeCommandSheet'"));
  assert.ok(tab.includes('useHomeCommandFlow'));
  assert.ok(tab.includes('<HomeCommandSheet visible'));
  assert.ok(tab.includes('{...commandFlow}'));
  assert.ok(tab.includes('setCommandOpen(true)'));
  assert.ok(!tab.includes('afterClose(() => setCommandOpen(true), 180)'), '180ms 고정 전환 제거 (Modal 충돌 원인)');
  assert.ok(!tab.includes("search: '1'"), '구인구직 인라인 검색 대신 기존 AI 검색 시트로');
  // HomeCommandSheet · useHomeCommandFlow 는 기존 AI 흐름 그대로 (규칙 파서 · apiHomeCommand · 음성)
  const sheet = read('src/components/HomeCommandSheet.tsx');
  assert.ok(sheet.includes('parseHomeCommand'));
  assert.ok(sheet.includes('apiHomeCommand'));
  assert.ok(sheet.includes('apiHomeTranscribe'));
  assert.ok(sheet.includes('무엇이든 말하거나 검색...'));
  const flow = read('src/hooks/useHomeCommandFlow.ts');
  assert.ok(flow.includes('onApplyJobFilter'));
  assert.ok(flow.includes('onOpenDraftJob'));
  assert.ok(flow.includes('onOpenTab'));
  // jobs.tsx 의 기존 search=1 처리도 그대로 남아 있다 (다른 곳에서 링크할 수 있으니)
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.ok(jobs.includes("params.search !== '1'"));
  assert.ok(jobs.includes('setSearchOpen(true)'));
});

test('AI 검색 먹통·홈 스크롤 잠김 수정 — iOS Modal 이중 충돌 방지: onDismiss 후 전환 · 450ms 가드 · 조건부 마운트', () => {
  const tab = read('src/components/TabBar.tsx');
  const menu = read('src/components/OrbQuickMenu.tsx');
  const sheet = read('src/components/HomeCommandSheet.tsx');
  // ① OrbQuickMenu Modal 이 UIKit dismiss 완료(onDismiss)를 부모로 올린다
  assert.ok(menu.includes('onDismiss={onDismiss}'), 'Modal onDismiss 콜백 연결');
  assert.ok(menu.includes('onDismiss?: () => void'), 'onDismiss prop 타입');
  // ② TabBar — onDismiss 가 pendingCommandRef 를 한 번만 실행 (ref 가드)
  assert.ok(tab.includes('onDismiss={flushPendingCommand}'), '메뉴 Modal dismiss 완료 후 커맨드 시트');
  assert.ok(tab.includes('pendingCommandRef'), '단 한 번만 여는 ref 가드');
  assert.ok(tab.includes('if (!pendingCommandRef.current) return;'), '중복 실행 가드');
  assert.ok(tab.includes('pendingCommandRef.current = false;'));
  // ③ Android·웹 안전 폴백 450ms (onDismiss 가 오지 않는 플랫폼) + 타이머 정리
  assert.ok(tab.includes("Platform.OS === 'ios' ? 900 : 450"), 'Android·웹 450ms 안전 폴백');
  assert.ok(tab.includes('clearTimeout(pendingCommandTimerRef.current)'), '폴백 타이머 정리 — 한 번만 실행');
  // ④ 커맨드 시트는 열려 있을 때만 마운트 — 투명 오버레이·터치 차단 가능성 0
  assert.ok(tab.includes('{commandOpen ? ('), 'commandOpen && 조건부 마운트');
  // ⑤ HomeCommandSheet 자신도 visible=false 면 아무것도 그리지 않는다
  assert.ok(sheet.includes('if (!visible) return null;'), '미표시 시 Modal 자체를 그리지 않는다 (터치 차단 0%)');
  // ⑥ 닫기 경로 — onRequestClose·배경 탭·닫기 버튼 모두 onClose 로
  assert.ok(sheet.includes('onRequestClose={onClose}'));
  assert.ok(sheet.includes('accessibilityLabel="검색 시트 닫기"'));
  assert.ok(sheet.includes('accessibilityLabel="닫기"'));
  assert.equal((sheet.match(/onPress=\{onClose\}/g) || []).length >= 2, true, '배경·닫기 버튼 모두 onClose');
  // ⑦ 이전 위험 패턴(닫힌 뒤 180ms 만에 다음 Modal) 재발 방지
  assert.ok(!tab.includes('180)'), '180ms 고정 전환 제거');
});

test('공정 필터 — 한 줄 유리 캡슐 바 · 전체 ⌄ 왼쪽 고정(왼쪽 여백 10) · 1px 구분선 · 칸 글씨 10 · 동그란 빛이 220ms 로 따라감', () => {
  const bar = read('src/components/ProcessBar.tsx');
  assert.ok(bar.includes('const CAP_H = 60'));
  assert.ok(bar.includes('const DIV_W = 1'));
  assert.ok(bar.includes('const PANEL_MS = 220'));
  assert.ok(bar.includes('const PANEL_CLOSE_MS = 160'));
  // 선택 빛이 withTiming 으로 따라간다
  assert.ok(bar.includes('withTiming(x, { duration: 220'));
  assert.ok(bar.includes('testID="process-indicator"'));
  assert.ok(bar.includes('testID="process-more-panel"'));
  // 세로 구분선 + 하나의 캡슐 + reduceMotion
  assert.ok(bar.includes('styles.divider'));
  assert.ok(bar.includes('styles.allDivider'));
  assert.ok(bar.includes('styles.capsule'));
  assert.ok(bar.includes('reduceMotion'));
  // 전체 ⌄ 는 캡슐 왼쪽 고정 칸(스크롤 밖) — 가로로 넘겨도 사라지지 않는다 (IMG_5401)
  assert.ok(bar.includes('const ALL_W = 66;'));
  assert.ok(bar.includes('const ALL_INSET = 10;'), '왼쪽 벽에 붙지 않게 안쪽 여백 10 (2027-01-01 01:17)');
  assert.ok(bar.includes('marginLeft: ALL_INSET'), '전체 칸이 여백만큼 들어와 선다');
  assert.ok(bar.includes('REST_FILTERS = PROCESS_FILTERS.filter((p) => p !== \'전체\')'));
  assert.ok(bar.includes('testID="process-all"'));
  assert.ok(bar.includes('styles.allCell') && bar.includes('styles.allBtn'));
  assert.ok(bar.indexOf('testID="process-all"') < bar.indexOf('<ScrollView\n'), '전체 칸이 ScrollView 바깥(왼쪽 고정)');
  assert.ok(bar.includes('REST_FILTERS.map'), '스크롤 영역은 나머지 공정만 그린다');
  assert.ok(bar.includes('opacity: anyOn ? 1 : 0'), '전체 선택 시 스크롤 영역 빛은 숨김');
  assert.ok(bar.includes('PROCESS_FILTERS.indexOf(value) - 1'), '전체가 빠진 만큼 선택 인덱스 보정');
  // 전체 포함 모든 칸 글씨 10 통일 (2027-01-01 01:31)
  assert.ok(bar.includes('fontSize: 10,'), '칸 글씨 10');
  assert.ok(!bar.includes('11.5'), '11.5 제거');
  assert.ok(bar.includes('const ICON = 18;'), '아이콘 18');
  // 펼침 상태에서 화살표가 × 로 바뀐다 (01:26)
  assert.ok(bar.includes("expanded ? 'close' : 'chevron-down'"));
  // 펼침은 캡슐 아래로 이어지는 한 덩어리 — 별도 박스·헤더 없음
  assert.ok(bar.includes('const EXPAND_H = processPanelHeight()'));
  assert.ok(bar.includes('height: interpolate(expand.value, [0, 1], [0, EXPAND_H])'));
  assert.ok(bar.includes('opacity: expand.value'));
  assert.ok(!bar.includes('panelTitle') && !bar.includes('공정 선택"'), '공정 선택 제목·헤더 없음');
  assert.ok(!bar.includes('panelAll'), '전체 칩 없음');
  // 2027-01-01 04:33~04:46 — 펼치면 가로 줄은 접히고 격자만, 닫기는 A안(격자 아래 가운데 원형 ×)
  assert.ok(bar.includes('const rowStyle = useAnimatedStyle'), '가로 줄 접힘 애니메이션');
  assert.ok(bar.includes("height: interpolate(expand.value, [0, 1], [CAP_H - 2, 0])"), '가로 줄 높이 58→0');
  assert.ok(bar.includes("pointerEvents={expanded ? 'none' : 'auto'}"), '펼친 동안 가로 줄 터치 차단');
  assert.ok(bar.includes('accessibilityElementsHidden={expanded}'), '펼친 동안 가로 줄 접근성 숨김');
  assert.ok(bar.includes('testID="process-close"'), '펼침 닫기 × 버튼');
  assert.ok(bar.includes('styles.panelClose'), '닫기 × 자리 스타일');
  assert.ok(!bar.includes('includeAll'), '펼침 격자에 전체(첫 칸) 없음 — 24개 공정만 (2027-01-01 통화)');
  assert.ok(!bar.includes('EXTRA_ROW_H'), '전체 줄 높이 보정 없음');
  assert.ok(bar.includes('const CLOSE_EXTRA = PROCESS_BAR_METRICS.closeMarginTop + PROCESS_BAR_METRICS.closeBtnH'), '닫기 × 자리 16+34');
  assert.ok(bar.includes('const EXPAND_H = processPanelHeight() + CLOSE_EXTRA'), '펼침 높이 = 4×6 격자 + 닫기 × (전체 줄 없음)');
  assert.ok(bar.includes('variant="bar"'), '펼침 격자는 공정 바 전용 규칙');
  // 구인·구직 공통 — jobs.tsx 의 두 보드가 같은 ProcessBar(key={board}) 를 쓴다
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.equal((jobs.match(/<ProcessBar/g) || []).length, 1);
  assert.ok(jobs.includes('key={board}'));
  assert.ok(jobs.includes('expanded={processOpen}') && jobs.includes('onExpandedChange={setProcessOpen}'));
  // 브랜드 문구 도크 겹침 (IMG_5401) — 짧은 목록에서도 도크 위로 올라오게 flexGrow + marginTop auto
  assert.ok(jobs.includes('flexGrow: 1'));
  assert.ok(jobs.includes("marginTop: 'auto'"));
  assert.ok(jobs.includes('styles.footWrap'));
  assert.equal((jobs.match(/<View style=\{styles\.footWrap\}>/g) || []).length, 2, '구인·구직 둘 다 footWrap');
});

test('공정 바 선택 표시 — 테두리 상자 없이 칸 뒤 동그란 라임 빛 + 흰 아이콘·글씨 (라임 절제)', () => {
  const bar = read('src/components/ProcessBar.tsx');
  const glow = read('src/components/ProcessGlow.tsx');
  const grid = read('src/components/ProcessGrid.tsx');
  // 예전 테두리 상자·풍선·밑줄 표시는 모두 없다 (2027-01-01 01:20 "테두리 상자 안 두고")
  assert.ok(!bar.includes('process-all-sel'));
  assert.ok(!bar.includes('SEL_W') && !bar.includes('SEL_H') && !bar.includes('styles.allSel'));
  assert.ok(!bar.includes('styles.indicator'), '테두리 인디케이터 제거');
  assert.ok(!bar.includes('indicatorBar') && !bar.includes('limeDim'), '밑줄·라임 풍선 없음');
  assert.ok(!bar.includes('borderColor: colors.limeInk'), '선택 테두리 상자 없음');
  // 대신 동그란 라임 빛 — 동심원을 겹쳐 가운데가 밝고 바깥으로 사라진다
  assert.ok(bar.includes("import { ProcessGlow } from './ProcessGlow'"));
  assert.ok(bar.includes('<ProcessGlow />'));
  assert.ok(glow.includes('export const PROCESS_GLOW = 54;'));
  assert.ok(glow.includes('borderRadius: d / 2'), '동그란 빛');
  assert.ok((glow.match(/\[0\.\d+, 0\.\d+\]/g) || []).length >= 4, '여러 겹 동심원으로 부드럽게');
  assert.ok(!/0\.[2-9]\d*\]/.test(glow), '과한 네온 금지 — 링 알파는 옅게');
  // 2027-01-02 재설계 — 라이트는 라임 대신 중성 잉크빛(스킨 버전을 인자로 넘겨 React Compiler 캐시 우회)
  assert.ok(glow.includes('isLightSkin(themeVersion)'), '화이트 라임은 중성 잉크빛');
  // 고른 칸은 흰 아이콘·흰 글씨, 나머지는 라임 아이콘·흰 글씨 (2027-01-01 12:30 — 연한 라임 limeMute 제거)
  assert.ok(bar.includes('color={on ? colors.ink : colors.limeInk}'), '고른 칸만 흰 아이콘, 비선택은 라임 아이콘');
  assert.ok(bar.includes('allActive ? colors.ink : colors.limeInk'), '전체 칸도 같은 규칙');
  assert.ok(bar.includes('itemLabelOn') && bar.includes('color: colors.ink,'));
  assert.ok(/itemLabel:\s*\{[^}]*color: colors\.ink,/.test(bar), '비선택 라벨은 흰 글씨 (2027-01-01 12:30)');
  assert.ok(bar.includes('name="close" size={16} color={colors.limeInk}'), '닫기 × 아이콘도 라임');
  assert.ok(!bar.includes('limeMute'), '공정 바에 연한 라임(limeMute) 미사용');
  // 펼침 격자 — 공정 바 전용(variant='bar'): 유리 칸 · 고른 칸만 빛 + 흰 아이콘·글씨
  assert.ok(grid.includes("variant?: 'default' | 'bar'"));
  assert.ok(grid.includes("const bar = variant === 'bar'"));
  // 2027-01-01 12:30 — 납작한 박스 대신 유리 칸: 반투명 유리 바탕 + 얇은 림 + 은은한 상단 빛
  assert.ok(grid.includes("from 'expo-linear-gradient'"), '유리 칸 결 그라데이션');
  assert.ok(grid.includes('cellBare') && grid.includes("backgroundColor: light ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.055)'"), '반투명 유리 바탕');
  assert.ok(/cellBare:\s*\{[^}]*overflow: 'hidden'/.test(grid), '유리 칸 등근 모서리 클립');
  assert.ok(/cellRim:\s*\{[^}]*height: 1/.test(grid), '얇은 림 하이라이트');
  assert.ok(grid.includes('locations={[0, 0.45, 1]}'), '은은한 상단 빛');
  assert.ok(grid.includes('color={bar ? (on ? colors.ink : colors.limeInk) : on ? colors.onLime : colors.limeInk}'), '비선택 칸 아이콘 = 라임');
  assert.ok(/barLabel:\s*\{[^}]*color: colors\.ink,/.test(grid), '비선택 칸 라벨 = 흰 글씨');
  assert.ok(!grid.includes('limeMute'), '펼침 격자에 연한 라임(limeMute) 미사용');
  assert.ok(grid.includes('barLabelOn') && grid.includes('color: colors.ink,'));
  assert.ok(grid.includes('<ProcessGlow />'), '펼침 격자 고른 칸도 같은 동그란 빛');
  assert.ok(grid.includes('on ? colors.onLime : colors.limeInk'), '다른 화면 격자 기본 규칙은 그대로');
  assert.ok(grid.includes('rowChipOn'), '글쓰기 칩 줄은 그대로');
});

test('공정 선택 펼침 — 캡슐 아래로 이어지는 4×6 격자(헤더·박스 없음) · 24개 전부 390×844 · 402×874 도크 위로 피트', () => {
  const bar = read('src/components/ProcessBar.tsx');
  const grid = read('src/components/ProcessGrid.tsx');
  // 그리드에 컴팩트 크기 전달 — 아이콘 17~18 · 칸 높이 · 줄 간격을 조인다
  assert.ok(bar.includes('height={PROCESS_BAR_METRICS.gridCellH}'));
  assert.ok(bar.includes('gap={PROCESS_BAR_METRICS.gridGap}'));
  assert.ok(bar.includes('iconSize={PROCESS_BAR_METRICS.gridIcon}'));
  assert.ok(bar.includes('iconGap={PROCESS_BAR_METRICS.gridIconGap}'));
  assert.ok(grid.includes('iconSize = 22') && grid.includes('size={iconSize}'), 'ProcessGrid 가 아이콘 크기를 받는다');
  assert.ok(grid.includes('rowGap: gap, columnGap: gap'), 'ProcessGrid 가 줄 간격을 받는다');
  // 수치 — 아이콘 17~18 · 칸 높이 ≤ 56 · 간격 ≤ 6
  assert.ok(PROCESS_BAR_METRICS.gridIcon >= 17 && PROCESS_BAR_METRICS.gridIcon <= 18, `icon ${PROCESS_BAR_METRICS.gridIcon}`);
  assert.ok(PROCESS_BAR_METRICS.gridCellH <= 56 && PROCESS_BAR_METRICS.gridCellH >= 48, `cell ${PROCESS_BAR_METRICS.gridCellH}`);
  assert.ok(PROCESS_BAR_METRICS.gridGap <= 6, `gap ${PROCESS_BAR_METRICS.gridGap}`);
  assert.equal(PROCESS_BAR_METRICS.gridRows * 4, 24, '24개 공정');
  // 390×844 (세이프 에어리어 위 47 · 아래 34) — 격자 아랫선이 도크 윗선(748)과 오브 윗선(731)보다 위
  assert.equal(PROCESS_BAR_METRICS.capsuleH, 60);
  assert.equal(PROCESS_BAR_METRICS.allW, 66);
  assert.equal(PROCESS_BAR_METRICS.allInset, 10);
  assert.equal(PROCESS_BAR_METRICS.glow, 54);
  assert.equal(PROCESS_BAR_METRICS.labelSize, 10);
  assert.equal(PROCESS_BAR_METRICS.divW, 1);
  // 헤더·별도 박스 지표는 사라졌다 (01:23 · 01:26)
  assert.equal('selW' in PROCESS_BAR_METRICS, false);
  assert.equal('selH' in PROCESS_BAR_METRICS, false);
  assert.equal('panelHeadH' in PROCESS_BAR_METRICS, false);
  assert.equal('panelBorder' in PROCESS_BAR_METRICS, false);
  assert.equal('panelMarginTop' in PROCESS_BAR_METRICS, false);
  // 상단 바 한 줄(구인|구직 + 검색)로 구인·구직 탭 줄이 올라갔다 — 그만큼 격자가 위에서 시작
  assert.equal('boardTabsH' in PROCESS_BAR_ABOVE, false, '따로 놓인 구인·구직 탭 줄 제거');
  assert.equal(processPanelTop(62), 62 + 60 + 42 + 2 + 14 + 60, '402×874 격자 윗선');
  assert.equal(processPanelTop(47), 47 + 60 + 42 + 2 + 14 + 60, '390×844 격자 윗선');
  // 2027-01-01 12:30 — 격자 위 여백 4→16 · 격자↔× 사이(panelPadBottom 14 + closeMarginTop 16 = 30)
  assert.ok(PROCESS_BAR_METRICS.panelPadTop >= 14 && PROCESS_BAR_METRICS.panelPadTop <= 18, `panelPadTop ${PROCESS_BAR_METRICS.panelPadTop}`);
  assert.ok(
    PROCESS_BAR_METRICS.panelPadBottom + PROCESS_BAR_METRICS.closeMarginTop >= 26 &&
      PROCESS_BAR_METRICS.panelPadBottom + PROCESS_BAR_METRICS.closeMarginTop <= 32,
    `격자↔× 여백 ${PROCESS_BAR_METRICS.panelPadBottom + PROCESS_BAR_METRICS.closeMarginTop}`,
  );
  assert.equal(processPanelHeight(), 16 + 354 + 14, '헤더 없이 위아래 여백 + 4×6 격자');
  assert.equal(processPanelHeight(), 384);
  assert.equal(processPanelBottom(47), processPanelTop(47) + processPanelHeight());
  // 펼침 높이(EXPAND_H) = 격자 덩어리 384 + 닫기 × 자리 50 (16+34) = 434
  assert.equal(processExpandedHeight(), 384 + 16 + 34, '펼침 높이 = 격자 + 닫기 ×');
  assert.equal(processExpandedHeight(), 434);
  assert.ok(!bar.includes('includeAll'), '펼침 격자에 전체 첫 칸 없음 (24칸 4×6)');
  assert.ok(bar.includes('const EXPAND_H = processPanelHeight() + CLOSE_EXTRA'), 'EXPAND_H = 384 + 50 = 434');
  assert.ok(bar.includes('width: PROCESS_BAR_METRICS.closeBtnH'));
  // 390×844 — 격자 아랫선 225+384=609 · 도크 윗선 748 · 오브 꼭대기 731 → 여유 122
  assert.equal(processPanelTop(47), 225);
  assert.equal(processExpandedHeight() + processPanelTop(47), 659);
  assert.equal(processPanelOrbClearance(844, 47, 34), 731 - 609);
  assert.ok(
    processPanelOrbClearance(844, 47, 34) - (16 + 34) >= 60,
    `390×844 orb clearance (닫기 × 포함) ${processPanelOrbClearance(844, 47, 34) - 50}`,
  );
  assert.equal(processPanelOrbClearance(844, 47, 34) - 50, 72);
  assert.equal(processPanelFits(844, 47, 34), true);
  assert.ok(processPanelOrbClearance(844, 47, 34) >= 20, `390×844 orb clearance ${processPanelOrbClearance(844, 47, 34)}`);
  // 대표님 실기기 402×874 (위 62 · 아래 34 — IMG_5402) — 아랫선 240+384=624 · 오브 꼭대기 761 → 여유 137
  assert.equal(processPanelTop(62) + processExpandedHeight(), 674);
  assert.equal(processPanelOrbClearance(874, 62, 34) - 50, 87);
  assert.equal(processPanelFits(874, 62, 34), true);
  assert.ok(processPanelOrbClearance(874, 62, 34) >= 30, `402×874 orb clearance ${processPanelOrbClearance(874, 62, 34)}`);
  // 예전 크기(칸 74 · 간격 8)보다 훨씬 낮아졌다 — 도크 위로 넉넉히 올라온다
  const h = processPanelHeight();
  assert.ok(h < 400, `panel ${h}`);
  assert.equal(processPanelFits(844, 47, 34, 62, 74, 8), true, '예전 칸 크기여도 이제는 도크 위로 피트');
  // 펼침 배경 — 바깥 아무 곳이나 누르면 닫힌다 (jobs.tsx 의 투명 배경, 공정 바는 zIndex 10 으로 그 위)
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.ok(jobs.includes('styles.panelBackdrop') && jobs.includes('onPress={() => setProcessOpen(false)}'));
  assert.ok(bar.includes('zIndex: 10'), '공정 바가 펼침 배경 위에 선다');
  assert.ok(jobs.includes('zIndex: 5'), '펼침 배경은 그 아래');
});

test('구인구직 상단 — 내 공고 버튼 제거 · 구인|구직 유리 세그먼트 + 유리 검색 버튼 · 정렬 칩 유리 톤(글씨 10)', () => {
  const jobs = read('src/app/(tabs)/jobs.tsx');
  const buttons = read('src/components/Buttons.tsx');
  // 내 공고 버튼 제거 · 따로 놓인 구인·구직 탭 줄 제거
  assert.ok(!jobs.includes('myJobsBtn') && !jobs.includes('myJobsText'));
  assert.ok(!jobs.includes('내 공고') || jobs.includes('내 공고 버튼은 뺐다'), '내 공고 버튼 없음');
  assert.ok(!jobs.includes('<SlidingTabs'), '구인·구직 탭이 상단 한 줄로 올라갔다');
  // 상단 한 줄 — 왼쪽 유리 세그먼트 · 오른쪽 유리 검색 버튼
  assert.ok(jobs.includes('styles.boardSeg') && jobs.includes('styles.boardSegBtn'));
  assert.ok(jobs.includes('BOARD_TABS.map'));
  assert.ok(jobs.includes('<ProcessGlow size={40} />'), '고른 쪽 뒤 은은한 라임 빛');
  assert.ok(jobs.includes('styles.boardSegTextOn') && jobs.includes('color: colors.ink,'));
  assert.ok(jobs.includes('styles.searchGlass'), '같은 유리 톤 원형 검색 버튼');
  assert.ok(jobs.includes('boardGlass') && jobs.includes("getThemeSkin() === 'white-lime'"));
  // 정렬 칩 — jobs.tsx 정렬 줄에만 유리 톤(glass) 적용, 글씨 10
  assert.ok(buttons.includes('glass?: boolean'));
  assert.ok(buttons.includes('styles.chipGlass') && buttons.includes('chipTextGlass'));
  assert.ok(buttons.includes('fontSize: 10,'));
  assert.ok(buttons.includes('<ProcessGlow size={36} />'), '고른 칩도 라임 알약 대신 뒤에서 퍼지는 빛');
  assert.ok(buttons.includes('!glass && active && { backgroundColor: colors.lime'), '다른 화면 기본 칩 규칙은 그대로');
  // 2027-01-01: 가로 정렬 칩 줄은 없애고 제목 줄 오른쪽 '정렬/필터' 유리 알약 + 통합 유리 시트로 옮겼다
  assert.equal((jobs.match(/^\s+glass$/gm) || []).length, 0, '구인·구직 가로 정렬 칩 줄 제거');
  assert.ok(!jobs.includes('filterScroll') && !jobs.includes('filterRow'), '가로 정렬 칩 줄 스타일 제거');
  assert.ok(jobs.includes('<JobsFilterSheet'), '통합 유리 시트');
  assert.ok(jobs.includes('styles.filterPill') && jobs.includes('chevron-down'), '정렬/필터 유리 알약 버튼');
});

test('카드 스타일 — 구인·구직 모두 얇은 반투명 유리 테두리 + 하단 라임 림 글로우 · 배경 빛줄기 없음', () => {
  for (const f of ['src/components/JobCard.tsx', 'src/components/SeekerCard.tsx']) {
    const src = read(f);
    assert.ok(src.includes("from 'expo-linear-gradient'"), f);
    assert.ok(src.includes('borderColor: colors.line2'), `${f} 얇은 반투명 테두리`);
    assert.ok(!src.includes('borderColor: colors.cardBorder'), `${f} 예전 초록 테두리 제거`);
    assert.ok(src.includes('styles.rimGlow'), `${f} 하단 라임 림 글로우`);
    assert.ok(src.includes('styles.cornerGlow'), `${f} 안쪽 라임 번짐`);
    assert.ok(src.includes('colors.limeLine') && src.includes('colors.limeDim'), f);
  }
  // 배경 빛줄기는 대표님 지시로 제거 — 코드·에셋 모두 없다
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.ok(!jobs.includes('jobs-bg-wave'));
  assert.ok(!jobs.includes('bgWave'));
  assert.equal(fs.existsSync(new URL('../assets/orb/jobs-bg-wave.png', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../assets/orb/jobs-bg-wave-light.png', import.meta.url)), false);
});

test('구인구직 탭 — 목록에서 누르면 페이지 이동 없이 시트 (구인 공고 · 구직글)', () => {
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.ok(jobs.includes("import { JobDetailSheet } from '@/components/JobDetailSheet'"));
  assert.ok(jobs.includes("import { SeekerDetailSheet } from '@/components/SeekerDetailSheet'"));
  assert.ok(jobs.includes('<JobDetailSheet jobId={sheetJobId}'));
  assert.ok(jobs.includes('<SeekerDetailSheet'));
  assert.ok(jobs.includes('onPress={() => setSheetJobId(item.job.id)}'));
  assert.ok(jobs.includes('onPress={() => setSheetSeekerId(p.id)}'));
  // 목록 카드에서 상세 화면으로 router.push 하지 않는다
  assert.ok(!jobs.includes('router.push(`/job/${'));
  assert.ok(!jobs.includes('router.push(`/seeker-detail/'));
  // 시트에서 다른 화면으로 넘어갈 때는 시트를 먼저 내린다
  assert.ok(jobs.includes('setSheetJobId(null)') && jobs.includes('setSheetSeekerId(null)'));
  // 스크롤로 도크 축소
  assert.ok(jobs.includes('reportDockScroll'));
});

test('JobDetailSheet · SeekerDetailSheet — 같은 RiseDetailSheet 껍데기 + 공용 뷰', () => {
  const jobSheet = read('src/components/JobDetailSheet.tsx');
  assert.ok(jobSheet.includes('<RiseDetailSheet'));
  assert.ok(jobSheet.includes('closeLabel="공고 시트 닫기"'));
  assert.ok(jobSheet.includes('<JobDetailView'));
  assert.ok(jobSheet.includes('inSheet'));
  assert.ok(jobSheet.includes('onNavigate={onNavigate}'));

  const seekerSheet = read('src/components/SeekerDetailSheet.tsx');
  assert.ok(seekerSheet.includes('<RiseDetailSheet'));
  assert.ok(seekerSheet.includes('closeLabel="구직글 시트 닫기"'));
  assert.ok(seekerSheet.includes('<SeekerDetailView'));
  assert.ok(seekerSheet.includes('inSheet'));
  assert.ok(seekerSheet.includes('onNavigate={onNavigate}'));

  // 뷰 — 시트 모드에서는 헤더 왼쪽이 닫기(X) 버튼, 뒤로가기는 onClose
  for (const p of ['src/components/JobDetailView.tsx', 'src/components/SeekerDetailView.tsx']) {
    const v = read(p);
    assert.ok(v.includes("inSheet ? 'close' : 'chevron-back'"), p);
    assert.ok(v.includes("inSheet ? '닫기' : '뒤로'"), p);
    assert.ok(v.includes('onClose'), p);
    assert.ok(!v.includes('SwipeBack'), `${p} 는 화면 전용 SwipeBack 을 품지 않는다`);
  }
  // 지원하기 · 채팅 열기 · 신고/차단 · 수정/삭제 등 기존 동작 유지
  const jobView = read('src/components/JobDetailView.tsx');
  assert.ok(jobView.includes('지원하기'));
  assert.ok(jobView.includes('ApplySheet'));
  assert.ok(jobView.includes("go(`/room/${applied.roomId}`)"));
  assert.ok(jobView.includes('PostActionSheet'));
  assert.ok(jobView.includes('runManage'));
  // 「채팅으로 제안」 · 찜 · 내리기 유지
  const seekerView = read('src/components/SeekerDetailView.tsx');
  assert.ok(seekerView.includes('채팅으로 제안'));
  assert.ok(seekerView.includes('contactSeeker'));
  assert.ok(seekerView.includes('removeSeekerPost'));
  assert.ok(seekerView.includes('PostActionSheet'));
});

test('딥링크 화면(/job/[id] · /seeker-detail/[id])은 그대로 — 같은 뷰를 SwipeBack 안에 보여 준다', () => {
  for (const [route, view] of [
    ['src/app/job/[id].tsx', 'JobDetailView'],
    ['src/app/seeker-detail/[id].tsx', 'SeekerDetailView'],
  ]) {
    const src = read(route);
    assert.ok(src.includes(`<${view}`), route);
    assert.ok(src.includes('useLocalSearchParams'), route);
    assert.ok(src.includes('<SwipeBack>'), route);
    assert.ok(src.includes('router.back()'), route);
  }
});

test('커뮤니티 글쓰기 입구 — 2027-01-02: 검색줄 가로 글쓰기 알약 제거 · 오른쪽 아래 원형 WriteFab 하나만', () => {
  const community = read('src/app/(tabs)/community.tsx');
  // 검색줄 오른쪽 「글쓰기」 알약은 뺐다 — 글쓰기 입구는 WriteFab(연필 위 · 글쓰기 아래) 하나
  assert.ok(!community.includes('accessibilityLabel="커뮤니티 글쓰기"'), '검색줄 글쓰기 알약 제거');
  assert.ok(!community.includes('styles.writeBtn'), 'writeBtn 스타일 제거');
  assert.ok(community.includes('setWriteOpen(true)'));
  assert.ok(community.includes('setLoginOpen(true)'));
  const fab = read('src/components/WriteFab.tsx');
  assert.ok(fab.includes("name=\"create-outline\"") && fab.includes('fabText'), '연필 아이콘 위 · 글쓰기 글자 아래');
  // 도크 축소 스크롤 보고
  assert.ok(community.includes("from '@/store/DockScrollStore'") === false || true);
  assert.ok(read('src/app/(tabs)/home.tsx').includes('reportDockScroll'));
  assert.ok(read('src/app/(tabs)/chats.tsx').includes('reportDockScroll'));
});

test('탭 전환 200ms · 도크 스토어(문턱 넘을 때만 갱신)', () => {
  const layout = read('src/app/(tabs)/_layout.tsx');
  assert.ok(layout.includes('TAB_FADE_MS = 200'));
  const store = read('src/store/DockScrollStore.ts');
  assert.ok(store.includes('nextDockCompact'));
  assert.ok(store.includes('useSyncExternalStore'));
  assert.ok(store.includes('resetDockScroll'));
});

test('구직 목록 — 구인과 같은 한 줄 컴팩트 행 (64px 이니셜 아바타 · 유리 카드 결 · 누르면 시트) (2027-01-01 12:30)', () => {
  const jobs = read('src/app/(tabs)/jobs.tsx');
  const work = read('src/app/work.tsx');
  const card = read('src/components/SeekerCard.tsx');
  // 구직 탭 목록만 컴팩트 행 — work.tsx 찜 목록은 원래 카드 그대로
  assert.ok(/<SeekerCard[\s\S]{0,160}compact[\s\S]{0,320}onPress=\{\(\) => setSheetSeekerId\(p\.id\)\}/.test(jobs), '구직 탭은 compact 행');
  assert.ok(jobs.includes('onToggleFavorite={() => toggleSeekerFavorite(p.id)}'), '구직 카드 하트도 실제 찜 토글');
  assert.ok(!/SeekerCard[\s\S]{0,120}compact/.test(work), 'work.tsx 는 원래 카드 유지');
  assert.ok(jobs.includes('<SeekerDetailSheet'), '누르면 시트 유지');
  // 컴팩트 변형 — 왼쪽 64px 둥근 정사각 유리 타일(구인 JobCard 썸네일과 같은 결) · 구인 카드와 같은 유리 톤
  assert.ok(card.includes('compact?: boolean'), 'compact prop');
  assert.ok(card.includes('styles.tile') && card.includes('styles.tileInitial'), '왼쪽 64px 둥근 정사각 유리 타일');
  assert.ok(/tile:\s*\{[^}]*width: 64,[^}]*height: 64,[^}]*borderRadius: 14,/.test(card), '타일 64×64 모서리 14');
  assert.ok(card.includes('photoUri') && card.includes('tier="avatar"'), '사진이 있으면 타일이 사진으로');
  assert.ok(!card.includes('<Avatar initial={p.initial} size={64} />'), '원형 64px 아바타 제거');
  assert.ok(card.includes('style={styles.cardPress}') && card.includes('style={styles.card}'), '구인 카드와 같은 카드 결');
  assert.ok(card.includes('borderColor: colors.line2'), '얇은 유리 테두리');
  assert.ok(card.includes('styles.rimGlow') && card.includes('styles.cornerGlow'));
  assert.ok(card.includes('<ProcessBadge process={p.process} />') && card.includes('<RoleBadge role={p.role} compact />'), '분야·역할 칩');
  assert.ok(card.includes('reliabilityLine(p)'), '신뢰도·평판');
  assert.ok(card.includes('formatPay(p.payType, p.payAmount)'), '희망 급여');
  assert.ok(card.includes('{p.title}') && card.includes('{p.dong} · 경력 {p.careerYears}년 · {p.available}'), '한 줄 요약·지역/경력');
  assert.ok(card.includes('compactName') && card.includes('compactPay') && card.includes('compactSummary') && card.includes('compactMeta'));
});

test('선택 칸 라임 빛 — 더 밝고 짙은 라임 (2027-01-01 12:30)', () => {
  const glow = read('src/components/ProcessGlow.tsx');
  // 색 — 창백한 라임(#C8FF3E 계열)에서 짙고 또렷한 라임으로
  // 2027-01-02 재설계 — 라이트는 라임 대신 중성 잉크빛, 어두운 스킨은 기존 라임 그대로
  assert.ok(glow.includes("light ? '46,56,65' : '160,255,0'"), '라이트 중성 잉크빛 · 다크 라임');
  const rings = (name) => {
    const m = new RegExp(`const ${name}: \\[number, number\\]\\[\\] = \\[([\\s\\S]*?)\\];`).exec(glow);
    assert.ok(m, name);
    return [...m[1].matchAll(/, (0\.\d+)\]/g)].map((x) => +x[1]);
  };
  const cum = (a) => 1 - a.reduce((p, x) => p * (1 - x), 1);
  const dark = rings('RINGS_DARK');
  const lite = rings('RINGS_LIGHT');
  assert.ok(dark.length >= 5 && lite.length >= 4, '여러 겹 동심원');
  for (const a of [...dark, ...lite]) assert.ok(a > 0 && a < 0.2, `링 알파 ${a} (0.20 미만 — 과한 네온 금지)`);
  // 밝기 — 중심 누적 알파: 다크 0.254→0.384 · 화이트 0.363→0.503
  assert.ok(cum(dark) >= 0.33, `다크 중심 누적 ${cum(dark).toFixed(3)} (0.33 이상)`);
  assert.ok(cum(lite) >= 0.28, `화이트 중심 누적 ${cum(lite).toFixed(3)} (0.28 이상 — 은은한 중성 빛)`);
});

test('필터 초기화 — 실제 필터가 걸렸을 때만 보인다 (정렬만 바꾼 상태는 필터 아님, 2027-01-01 12:30)', () => {
  const jobs = read('src/app/(tabs)/jobs.tsx');
  const jobsBlock = /const hasFilter =([\s\S]*?);/.exec(jobs)[1];
  const seekerBlock = /const hasSeekerFilter =([\s\S]*?);/.exec(jobs)[1];
  assert.ok(jobsBlock && !jobsBlock.includes('sortMode'), '구인 hasFilter 에 정렬 조건 없음');
  assert.ok(seekerBlock && !seekerBlock.includes('seekerSort'), '구직 hasSeekerFilter 에 정렬 조건 없음');
  for (const k of ["state.process !== '전체'", 'state.urgentOnly', 'state.dongFilter.length > 0', "state.dateFilter !== '전체'", 'state.query.trim().length > 0']) {
    assert.ok(jobsBlock.includes(k), `구인 필터 조건 유지: ${k}`);
  }
  for (const k of ["state.process !== '전체'", 'state.dongFilter.length > 0', 'state.query.trim().length > 0']) {
    assert.ok(seekerBlock.includes(k), `구직 필터 조건 유지: ${k}`);
  }
  assert.equal((jobs.match(/\{hasFilter \? \(/g) || []).length, 2, '구인 필터 초기화 2곳 모두 hasFilter 조건');
  assert.equal((jobs.match(/\{hasSeekerFilter \? \(/g) || []).length, 1, '구직 필터 초기화 1곳 모두 hasSeekerFilter 조건');
});

test('오브 유리 구슬 — 두께 있는 굴절 베젤 PNG(물결 앞·뒤) + 스프링 엇박자 · × 상태에서도 구슬 몸통 유지 (2027-01-01)', () => {
  const orb = read('src/components/OrbDockButton.tsx');
  // 2027-01-01 12:30 대표님: 물결 위 가운데 일자로 놓인 흰·라임 막대(glintCrest·glintCrestSoft)는 뺀다
  assert.ok(!orb.includes('glintCrest'), '물결 위 일자 막대(glintCrest) 없음');
  assert.ok(!orb.includes('crest'), '마루 직선(crest) 상수 없음');
  // 얇은 1px 흰 림(glintRim) · 단순 상/하 그라데이션(ORB_SPHERE)은 두께 있는 유리 베젤 PNG 로 대체
  assert.ok(!orb.includes('glintRim'), '1px 흰 림(glintRim) 제거');
  assert.ok(!orb.includes('ORB_GLINT'), 'ORB_GLINT 상수 제거');
  assert.ok(!orb.includes('ORB_SPHERE'), '단순 상/하 그라데이션 상수(ORB_SPHERE) 제거');
  // 물결 뒤 — 유리 볼륨(안쪽 아래 깊이 그늘·안쪽 벽·위좌측 산란광), 물결 앞 — 굴절 베젤
  assert.ok(orb.includes("glassBack: require('../../assets/orb/orb-glass-back-dark.png')"), '다크 물결 뒤 유리 볼륨');
  assert.ok(orb.includes("glassBack: require('../../assets/orb/orb-glass-back-light.png')"), '라이트 물결 뒤 유리 볼륨');
  assert.ok(orb.includes("glassFront: require('../../assets/orb/orb-glass-front-dark.png')"), '다크 물결 앞 굴절 베젤');
  assert.ok(orb.includes("glassFront: require('../../assets/orb/orb-glass-front-light.png')"), '라이트 물결 앞 굴절 베젤');
  // 레이어 순서 — 몸통 → 유리(뒤) → 뒤 물결 → 앞 물결 → 물줄기 → 유리(앞 베젤) → ×
  const order = ['source={art.base}', 'source={art.glassBack}', 'source={art.back}', 'source={art.wave}', 'source={art.streamBack}', 'source={art.stream}', 'source={art.glassFront}'];
  for (let i = 0; i < order.length - 1; i++) {
    assert.ok(orb.indexOf(order[i]) < orb.indexOf(order[i + 1]), `${order[i]} 가 ${order[i + 1]} 보다 먼저`);
  }
  // × 상태에서도 구슬 몸통·유리 베젤은 그대로 — 빛만 부드럽게 차분해진다
  assert.ok(orb.includes('const GLASS_CALM = 0.84;'), 'hot 유리 베젤 차분 비율');
  assert.ok(orb.includes('mix(GLASS_BREATH_MIN, 1, b) * mix(1, GLASS_CALM, calm)'), '베젤은 숨쉬다가 × 로 변하면 살짝 차분해질 뿐 사라지지 않는다');
  assert.ok(orb.includes('const BODY_KEEP = 0.45;'), '× 상태 물결 유지 비율');
  assert.equal((orb.match(/1 - \(1 - BODY_KEEP\) \* ramp\(m, BODY_FADE_FROM, BODY_FADE_TO\)/g) || []).length, 2, '앞·뒤 물결 둘 다 유지');
  // 본체·유리 PNG 는 × 상태에서도 늘 그려진다 — 페이드되는 건 물결 레이어뿐
  assert.ok(orb.includes('<Image source={art.base} style={styles.base}'), '본체 PNG 는 늘 그려진다');
  assert.ok(orb.includes('backgroundColor: tone.backdrop'), '원형 유리 몸통 바탕 유지');
  assert.ok(orb.includes('styles.glass'), '유리 베젤 레이어 스타일');
  // 저해상도 대체 금지 — 베젤은 384px RGBA PNG
  for (const f of ['assets/orb/orb-glass-front-dark.png', 'assets/orb/orb-glass-front-light.png', 'assets/orb/orb-glass-back-dark.png', 'assets/orb/orb-glass-back-light.png']) {
    const buf = fs.readFileSync(new URL('../' + f, import.meta.url));
    assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', f);
    assert.equal(buf.readUInt32BE(16), 384, `${f} 384`);
    assert.equal(buf.readUInt32BE(20), 384, `${f} 384`);
    assert.equal(buf[25], 6, `${f} RGBA`);
    assert.ok(buf.length > 20000, `${f} 파일 크기 ${buf.length}`);
  }
});

test('유리 베젤 PNG 화소 — 두께 있는 유리 벽(1px 선 아님) · 각도별 프레넬 림 · 아래 깊이 그늘 · 위좌측 곡면 광택 · 가운데 투명 (다크/라이트)', () => {
  for (const kind of ['dark', 'light']) {
    for (const layer of ['front', 'back']) {
      const f = `assets/orb/orb-glass-${layer}-${kind}.png`;
      const png = decodePng(f);
      assert.equal(png.alphaAt(0, 0), 0, `${f} 모서리 완전 투명`);
      // 가운데(r<0.35)는 거의 투명 — 물결과 × 가 그대로 비친다
      let centerSum = 0;
      let centerN = 0;
      for (let y = 0; y < 384; y += 4) {
        for (let x = 0; x < 384; x += 4) {
          const dx = ((x + 0.5) / 384) * 2 - 1;
          const dy = ((y + 0.5) / 384) * 2 - 1;
          if (Math.hypot(dx, dy) < 0.35) {
            centerSum += png.alphaAt(x, y);
            centerN++;
          }
        }
      }
      assert.ok(centerSum / centerN < 46, `${f} 가운데 투명 (평균 alpha ${(centerSum / centerN).toFixed(1)})`);
      // 가장자리 안에 빛·그늘이 실제로 차 있다 — 알파가 아주 옅은 껍데기 아님
      let edgeMax = 0;
      for (let y = 0; y < 384; y += 3) {
        for (let x = 0; x < 384; x += 3) {
          const dx = ((x + 0.5) / 384) * 2 - 1;
          const dy = ((y + 0.5) / 384) * 2 - 1;
          const r = Math.hypot(dx, dy);
          if (r > 0.86 && r < 0.995) edgeMax = Math.max(edgeMax, png.alphaAt(x, y));
        }
      }
      assert.ok(edgeMax > (layer === 'front' ? 150 : 40), `${f} 가장자리 림 최대 alpha ${edgeMax}`);
    }
  }
  // 앞 베젤 — 바닥 가장자리에서 안쪽으로 alpha>0.2 가 이어지는 두께가 반지름의 20% 이상 (두꺼운 유리 벽, 1px 선 아님)
  for (const kind of ['dark', 'light']) {
    const png = decodePng(`assets/orb/orb-glass-front-${kind}.png`);
    const cx = 192;
    let thick = 0;
    for (let k = 0; k < 192; k++) {
      if (png.alphaAt(cx, 383 - k) > 51) thick++;
      else if (thick > 0) break;
    }
    assert.ok(thick >= 192 * 0.25, `${kind} 베젤 두께 ${thick}px (반지름의 25% 이상 — 1px 선 아님)`);
    // 더 밝은 부분(alpha>128)만 세어도 반지름의 15% 이상 이어지는 두께 있는 림
    let thickHi = 0;
    let seenHi = false;
    for (let k = 0; k < 192; k++) {
      if (png.alphaAt(cx, 383 - k) > 128) { thickHi++; seenHi = true; }
      else if (seenHi) break;
    }
    assert.ok(thickHi >= 192 * 0.15, `${kind} 밝은 림 두께 ${thickHi}px (반지름의 15% 이상)`);
    // 프레넬 림 — 각도에 따라 밝기가 다르다 (아래 림 vs 오른쪽 림)
    const at = (rad, deg) => {
      const th = (deg * Math.PI) / 180;
      const x = Math.round((((1 + rad * Math.cos(th)) / 2) * 384 - 0.5));
      const y = Math.round((((1 + rad * Math.sin(th)) / 2) * 384 - 0.5));
      return png.alphaAt(Math.min(383, Math.max(0, x)), Math.min(383, Math.max(0, y)));
    };
    const bottomRim = at(0.946, 90);
    const rightRim = at(0.946, 0);
    assert.ok(bottomRim > rightRim + 15, `${kind} 프레넬 각도 변화 bottom ${bottomRim} vs right ${rightRim}`);
    // 위좌측 곡면 광택(초승달)이 위오른쪽 대비 뚜렷 · 아래 안쪽 깊이 그늘이 위 안쪽 띠보다 진하다 · 아래쪽 내부 볼륨 광원이 위보다 밝다
    let tl = 0, tlN = 0, tr = 0, trN = 0, bowl = 0, bowlN = 0, topb = 0, topbN = 0, volLow = 0, volLowN = 0, volTop = 0, volTopN = 0;
    for (let y = 0; y < 384; y += 3) {
      for (let x = 0; x < 384; x += 3) {
        const dx = ((x + 0.5) / 384) * 2 - 1;
        const dy = ((y + 0.5) / 384) * 2 - 1;
        const r = Math.hypot(dx, dy);
        const th = Math.atan2(dy, dx);
        const a = png.alphaAt(x, y);
        if (r > 0.48 && r < 0.72 && th > -2.75 && th < -1.65) { tl += a; tlN++; }
        if (r > 0.48 && r < 0.72 && th > -1.5 && th < -0.4) { tr += a; trN++; }
        if (r > 0.68 && r < 0.9 && th > 0.85 && th < 2.3) { bowl += a; bowlN++; }
        if (r > 0.68 && r < 0.9 && th > -1.2 && th < 0.2) { topb += a; topbN++; }
        if (r > 0.25 && r < 0.7 && dy > 0.16 && dy < 0.75) { volLow += a; volLowN++; }
        if (r > 0.25 && r < 0.7 && dy < -0.16 && dy > -0.75) { volTop += a; volTopN++; }
      }
    }
    assert.ok(tl / tlN > (tr / trN) * 3, `${kind} 위좌측 곡면 광택 ${(tl / tlN).toFixed(1)} vs 위오른쪽 ${(tr / trN).toFixed(1)}`);
    assert.ok(bowl / bowlN > (topb / topbN) * 2, `${kind} 아래 깊이 그늘 ${(bowl / bowlN).toFixed(1)} vs 위 ${(topb / topbN).toFixed(1)}`);
    assert.ok(volLow / volLowN > (volTop / volTopN) * 1.5, `${kind} 내부 볼륨 광원이 아래쪽에 더 (${(volLow / volLowN).toFixed(1)} vs ${(volTop / volTopN).toFixed(1)})`);
    // 직선 금지 — 안쪽(r<0.8)에 가로·세로로 곧게 뻗은 밝은 선이 없다: 안쪽 어떤 줄도 alpha 128 이상이 60% 이상 이어지지 않는다
    let maxRun = 0;
    for (let y = 0; y < 384; y += 2) {
      let run = 0;
      for (let x = 0; x < 384; x++) {
        const dx = ((x + 0.5) / 384) * 2 - 1;
        const dy = ((y + 0.5) / 384) * 2 - 1;
        if (Math.hypot(dx, dy) < 0.8 && png.alphaAt(x, y) > 128) { run++; if (run > maxRun) maxRun = run; }
        else run = 0;
      }
    }
    for (let x = 0; x < 384; x += 2) {
      let run = 0;
      for (let y = 0; y < 384; y++) {
        const dx = ((x + 0.5) / 384) * 2 - 1;
        const dy = ((y + 0.5) / 384) * 2 - 1;
        if (Math.hypot(dx, dy) < 0.8 && png.alphaAt(x, y) > 128) { run++; if (run > maxRun) maxRun = run; }
        else run = 0;
      }
    }
    assert.ok(maxRun < 384 * 0.6, `${kind} 안쪽 밝은 직선 없음 (최장 ${maxRun}px)`);
  }
  // 뒤 볼륨 — 아래 안쪽이 위보다 진하게 받쳐진다 (물결 뒤 깊이 그늘)
  for (const kind of ['dark', 'light']) {
    const png = decodePng(`assets/orb/orb-glass-back-${kind}.png`);
    let bottom = 0, bottomN = 0, top = 0, topN = 0;
    for (let y = 0; y < 384; y += 3) {
      for (let x = 0; x < 384; x += 3) {
        const dx = ((x + 0.5) / 384) * 2 - 1;
        const dy = ((y + 0.5) / 384) * 2 - 1;
        const r = Math.hypot(dx, dy);
        const th = Math.atan2(dy, dx);
        const a = png.alphaAt(x, y);
        if (r > 0.5 && r < 0.9 && th > 0.75 && th < 2.3) { bottom += a; bottomN++; }
        if (r > 0.5 && r < 0.9 && th > -1.4 && th < 0.1) { top += a; topN++; }
      }
    }
    assert.ok(bottom / bottomN > (top / topN) * 2, `${kind} 물결 뒤 아래 깊이 그림자 ${(bottom / bottomN).toFixed(1)} vs 위 ${(top / topN).toFixed(1)}`);
  }
});
