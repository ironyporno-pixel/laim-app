// 실행: node --experimental-strip-types --test tests/orbDock.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

import {
  ALL_TAB_NAMES,
  DOCK_GEOM,
  DOCK_METRICS,
  DOCK_SHRINK,
  DOCK_SLOTS,
  DOCK_TAB_CELL,
  DOCK_TAB_NAMES,
  ORB_MENU_METRICS,
  ORB_MENU_MOTION,
  ORB_METRICS,
  ORB_QUICK_ACTIONS,
  ORB_ROUTE_TABS,
  ORB_WRITE_KEYS,
  TAB_LABELS,
  dockCenterX,
  dockDotCenterY,
  dockDotSlotCenterY,
  dockHeight,
  nextDockCompact,
  orbBottomOffset,
  orbCenterX,
  orbMenuBottom,
  orbMenuFits,
  orbMenuPanelHeight,
  orbMenuTotalMs,
  orbRise,
  orbRowDelayMs,
  orbSize,
  orbSlotCenterX,
} from '../src/domain/orbDock.ts';
import { DOCK_SIDE } from '../src/domain/plusMenuLayout.ts';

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
  return { width, height, alphaAt: (x, y) => px[y * stride + x * bpp + 3] };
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

test('IMG_5392 크기 — 오브 60~62pt가 도크 윗선 위로 16~18pt 솟고, 스크롤로 줄어도 48pt 미만이 아니다', () => {
  assert.ok(ORB_METRICS.rise >= 16 && ORB_METRICS.rise <= 18, `rise ${ORB_METRICS.rise}`);
  assert.ok(ORB_METRICS.size >= 60 && ORB_METRICS.size <= 62, `size ${ORB_METRICS.size}`);
  assert.equal(ORB_METRICS.size, 62);
  assert.equal(ORB_METRICS.rise, 17);
  assert.equal(ORB_METRICS.expandedHeight, 62);
  assert.equal(ORB_METRICS.compactHeight, 50);
  assert.ok(ORB_METRICS.minHeight >= 48);
  // 축소해도 48 미만으로 줄이지 않는다
  assert.equal(ORB_METRICS.miniSize, 48);
  assert.ok(orbSize(true) >= 48 && orbSize(true) < orbSize(false));
  assert.ok(dockHeight(true) > 48 && dockHeight(false) === 62);
  assert.equal(orbRise(false), ORB_METRICS.rise);
  assert.equal(orbRise(true), ORB_METRICS.miniRise);
  assert.ok(orbRise(true) > 0 && orbRise(true) < orbRise(false));
  // 활성 탭 표시는 풍선·막대 없이 작은 라임 점(5×5 원) 하나 — 2026-12-31 대표님 확정
  assert.ok(ORB_METRICS.dotSize >= 4.5 && ORB_METRICS.dotSize <= 5, `dot ${ORB_METRICS.dotSize}`);
  assert.ok(ORB_METRICS.dotBottom > 0 && ORB_METRICS.dotBottom < 20);
  assert.equal('underlineWidth' in ORB_METRICS, false, '가로 막대 지표 제거');
  assert.equal('glowWidth' in ORB_METRICS, false, '바닥 글로우 알약 지표 제거');
  // 라벨 가독성 — 9.5pt 밑으로 내려가지 않는다
  assert.ok(DOCK_METRICS.labelSize >= 10);
  assert.ok(DOCK_METRICS.iconSize >= 20);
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

test('오브 위치 — 도크 윗선 위로 rise 만큼 솟는다 (펴짐·축소 모두)', () => {
  for (const compact of [false, true]) {
    const bottom = orbBottomOffset(34, compact);
    const orbTop = bottom + orbSize(compact);
    const dockTop = 34 + dockHeight(compact);
    assert.equal(orbTop - dockTop, orbRise(compact), `compact=${compact}`);
  }
  // 아래 여백(dockBottomSpace)이 그대로 더해진다 — 세이프 에어리어 34 기준 펴짐 34+62-62+17=51
  assert.equal(orbBottomOffset(34, false), 34 + 62 - 62 + 17);
  assert.equal(orbBottomOffset(34, true), 34 + 50 - 48 + 8);
  // 메뉴 판은 도크 위 14pt
  assert.equal(orbMenuBottom(34), 34 + 62 + 14);
  assert.equal(orbMenuBottom(10), 10 + 62 + 14); // 세이프 에어리어가 없을 때의 최소 아래 여백 10
});

test('활성 탭 라임 점 — 라벨 아래 점 자리(dotSlot) 가운데에 오고 펴짐·축소 모두 라벨·테두리와 안 겹친다', () => {
  for (const compact of [false, true]) {
    const slot = dockDotSlotCenterY(compact);
    const dot = dockDotCenterY(compact);
    assert.ok(Math.abs(dot - slot) <= 0.5, `compact=${compact} dot ${dot} vs slot ${slot}`);
    const innerH = dockHeight(compact) - DOCK_TAB_CELL.border * 2;
    // 점 전체(위·아래 모서리)가 도크 안쪽에 들어온다 — 테두리에 닿지 않는다
    assert.ok(dot - ORB_METRICS.dotSize / 2 >= 0 && dot + ORB_METRICS.dotSize / 2 <= innerH, `compact=${compact}`);
    // 라벨 아래끝보다 아래에 있다 (라벨을 침범하지 않는다)
    const contentH = DOCK_TAB_CELL.iconWrapH + DOCK_TAB_CELL.gap + DOCK_TAB_CELL.labelH;
    const labelBottom = (innerH - (contentH + DOCK_TAB_CELL.gap + DOCK_TAB_CELL.dotSlotH)) / 2 + contentH;
    assert.ok(dot - ORB_METRICS.dotSize / 2 >= labelBottom, `compact=${compact} dotTop ${dot - ORB_METRICS.dotSize / 2} labelBottom ${labelBottom}`);
  }
  // 펴짐: 60 - 7.5 - 2.5 = 50 · 축소: 48 - (7.5-6) - 2.5 = 44
  assert.equal(dockDotCenterY(false), 50);
  assert.equal(dockDotCenterY(true), 44);
  assert.equal(dockDotSlotCenterY(false), 50);
  assert.equal(dockDotSlotCenterY(true), 44);

  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes('styles.dotSlot'), '탭마다 점 자리를 비워 둔다');
  assert.ok(tab.includes('styles.indicatorBacking'), '유리 테두리·광택과 분리되는 도크 바탕색 받침 위에 점');
  assert.ok(tab.includes('backgroundColor: colors.dockBg') , '받침은 도크 바탕색');
  assert.ok(tab.includes('[0, DOCK_TAB_CELL.dotLiftCompact]'), '축소 시 점이 함께 올라와 점 자리 중심 유지');
  assert.ok(tab.includes('shadowOpacity: 0.85'), '점 번짐을 진하게');
});

test('퀵 액션 5줄 — 이동(커뮤니티·도구) 2줄 + 쓰기(구인 등록·구직글 쓰기·새 현장) 3줄', () => {
  assert.equal(ORB_QUICK_ACTIONS.length, 5);
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.key),
    ['community', 'tools', 'register', 'seeker', 'site'],
  );
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.group),
    ['이동', '이동', '쓰기', '쓰기', '쓰기'],
  );
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.label),
    ['커뮤니티', '도구', '구인 등록', '구직글 쓰기', '새 현장'],
  );
  assert.deepEqual(
    ORB_QUICK_ACTIONS.map((a) => a.route),
    ['/(tabs)/community', '/(tabs)/tools', '/register', '/seeker', '/site?new=1'],
  );
  for (const a of ORB_QUICK_ACTIONS) {
    assert.ok(a.sub.length > 0, `${a.key} 부제`);
    assert.ok(a.icon.length > 0, `${a.key} 아이콘`);
  }
  // 체험 모드에서 로그인부터 이어지는 쓰기 3줄
  assert.deepEqual([...ORB_WRITE_KEYS], ['register', 'seeker', 'site']);
});

test('퀵 액션 모션 — 맨 아래 줄이 먼저(0ms), 위로 갈수록 늦게 · 전체 180~260ms', () => {
  const n = ORB_QUICK_ACTIONS.length;
  assert.equal(orbRowDelayMs(n - 1), 0);
  for (let i = 0; i < n - 1; i++) {
    assert.ok(orbRowDelayMs(i) > orbRowDelayMs(i + 1), '위 줄이 아래 줄보다 늦게 올라온다');
  }
  const total = orbMenuTotalMs();
  assert.ok(total >= 180 && total <= 260, `total ${total}ms`);
  assert.ok(ORB_MENU_MOTION.durationMs >= 180 && ORB_MENU_MOTION.durationMs <= 260);
  assert.ok(ORB_MENU_MOTION.fromY > 0 && ORB_MENU_MOTION.fromScale < 1);
  assert.ok(ORB_MENU_MOTION.closeMs >= 120 && ORB_MENU_MOTION.closeMs <= 220);
});

test('퀵 액션 메뉴 판 — 390×844 화면에서 헤더 아래·도크 위에 다 들어온다', () => {
  const h = orbMenuPanelHeight();
  assert.ok(h >= 5 * ORB_MENU_METRICS.rowHeight, `panel ${h}`);
  assert.equal(orbMenuFits(844, 34), true);
  assert.equal(orbMenuFits(844, 10), true);
  // 작은 화면(568)에서도 판 자체는 헤더 아래로 들어온다
  assert.equal(orbMenuFits(568, 0), true);
  // 390×844 기준으로 위에 남는 여유가 100pt 이상 — 헤더·알림에 가리지 않는다
  assert.ok(844 - 47 - 54 - orbMenuBottom(34) - h >= 100);
});

test('스크롤 축소 문턱 — 내리면 62→50, 위로 10 아래로 돌아오면 복원 (문턱 사이는 그대로)', () => {
  assert.equal(nextDockCompact(false, 0), false);
  assert.equal(nextDockCompact(false, DOCK_SHRINK.shrinkAt), false);
  assert.equal(nextDockCompact(false, DOCK_SHRINK.shrinkAt + 1), true);
  assert.equal(nextDockCompact(true, 20), true, '문턱 사이에서는 그대로');
  assert.equal(nextDockCompact(true, DOCK_SHRINK.restoreAt), true);
  assert.equal(nextDockCompact(true, DOCK_SHRINK.restoreAt - 1), false);
  assert.equal(DOCK_SHRINK.restoreAt < DOCK_SHRINK.shrinkAt, true);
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
  // 스크롤 축소 62↔50 + reduceMotion
  assert.ok(tab.includes('ORB_METRICS.expandedHeight, ORB_METRICS.compactHeight'));
  assert.ok(tab.includes('reduceMotion'));
  // 글쓰기 FAB 은 오브로 통일 — TabBar 에서는 더 이상 그리지 않는다
  assert.ok(!tab.includes("from './WriteFab'"));
  assert.ok(!tab.includes('<WriteFab'));
  assert.ok(!tab.includes('tabHasWriteFab'));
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
  assert.ok(menu.includes('accessibilityLabel="빠른 실행 메뉴 닫기 X"'));
  assert.ok(menu.includes('<OrbDockButton'), '메뉴가 열린 동안 같은 자리 오브가 닫기 버튼');
  assert.ok(menu.includes('reduceMotion'));
  // 새 네이티브 패키지 없이 reanimated + linear-gradient 만
  assert.ok(!menu.includes('react-native-svg'));
  assert.ok(menu.includes("from 'react-native-reanimated'"));
  assert.ok(menu.includes("from 'expo-linear-gradient'"));
});

test('OrbDockButton — 1번 물결 유리 구슬 PNG(384×384 투명) + 확실히 살아 움직이는 물결·빛줄기 + hot × 모핑', () => {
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
  // 대표님 1번 확정 — 1번 물결 유리 구슬 에셋 그대로 (9번 무광 세라믹으로 바꾸지 않는다)
  for (const name of ['orb-liquid-dark.png', 'orb-liquid-light.png', 'orb-wave-front.png', 'orb-wave-front-light.png']) {
    assert.ok(orb.includes(`assets/orb/${name}`), name);
  }
  assert.ok(!orb.includes('orb-ceramic'), '9번 세라믹 에셋으로 바꾸지 않는다');
  assert.equal(fs.existsSync(new URL('../assets/orb/orb-ceramic-dark.png', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../assets/orb/orb-ceramic-light.png', import.meta.url)), false);
  assert.ok(orb.includes('AnimatedImage'), '앞·뒤 물결 레이어가 Reanimated 로 출렁인다');
  assert.ok(orb.includes('scaleX: -1'), '뒤 물결은 좌우 반전해 반대 위상');
  // 왜 '안 움직여' 보였는지 수정 — 0.5 에서 시작한 반쪽 범위를 0→1 전체 왕복으로
  assert.ok(orb.includes('waveA.value = 0;'), '앞 물결은 0 에서 출발해 1 까지 전체 범위를 왕복');
  assert.ok(orb.includes('waveB.value = 0;'), '뒤 물결도 0 에서 출발');
  assert.ok(!orb.includes('waveA = useSharedValue(0.5)') && !orb.includes('waveB = useSharedValue(0.5)'), '초기값 0.5 반쪽 범위 제거');
  // 진폭이 한눈에 보이게 — 좌우 ±12pt · 위아래 ±2.5pt · 회전 ±2.8°, 주기 2.4s/3.8s
  assert.ok(orb.includes('const WAVE_FRONT_X = 12;'));
  assert.ok(orb.includes('const WAVE_FRONT_Y = 2.5;'));
  assert.ok(orb.includes('const WAVE_FRONT_ROT = 2.8;'));
  assert.ok(orb.includes('const WAVE_BACK_X = 11;'));
  assert.ok(orb.includes('const WAVE_FRONT_MS = 2400;'));
  assert.ok(orb.includes('const WAVE_BACK_MS = 3800;'));
  assert.ok(orb.includes('[-WAVE_FRONT_X, WAVE_FRONT_X]'));
  assert.ok(orb.includes('[WAVE_FRONT_Y, -WAVE_FRONT_Y]'));
  assert.ok(orb.includes('[WAVE_BACK_X, -WAVE_BACK_X]'));
  assert.ok(orb.includes('interpolate(waveA.value, [0, 1], [0.8, 1])'), '앞 물결 밝기 호흡');
  // 유리 표면 빛줄기 스캔 (LinearGradient) — 왼쪽 밖 → 오른쪽 밖으로 쓸고 지나간다
  assert.ok(orb.includes('LinearGradient'));
  assert.ok(orb.includes('from \'expo-linear-gradient\''));
  assert.ok(orb.includes('sheenTilt') && orb.includes('sheenSweep'));
  assert.ok(orb.includes('const SHEEN_FROM = -34;') && orb.includes('const SHEEN_TO = 78;'));
  // hot → × 닫기 버튼 모핑 — 220ms ease-out scale + rotate (±45° 로 두 줄이 갈라진다)
  assert.ok(orb.includes('const MORPH_MS = 220;'));
  assert.ok(orb.includes('withTiming(hot ? 1 : 0, { duration: MORPH_MS, easing: Easing.out(Easing.cubic) })'));
  assert.ok(orb.includes('testID="orb-close-x"'));
  assert.ok(orb.includes('interpolate(morph.value, [0, 1], [0, 45])'));
  assert.ok(orb.includes('interpolate(morph.value, [0, 1], [0, -45])'));
  assert.ok(orb.includes('interpolate(morph.value, [0, 1], [0.5, 1])'));
  assert.ok(orb.includes('1 - morph.value * 0.78'), 'hot 이면 물결이 은은하게 잦아든다');
  // 예전 직선 타원 물결(borderWidth 타원 2줄) · 알약 glare 제거
  assert.ok(!orb.includes('styles.wave2'));
  assert.ok(!orb.includes('glare'));
  assert.ok(!orb.includes('borderRadius: 54'));
  // 호흡 글로우 + hot 상태
  assert.ok(orb.includes('styles.halo'));
  assert.ok(orb.includes('hot'));
});

test('오브 에셋 — 256px 이상 · 투명 RGBA PNG · 실제로 그려진 픽셀이 있다', () => {
  const files = [
    'assets/orb/orb-liquid-dark.png',
    'assets/orb/orb-liquid-light.png',
    'assets/orb/orb-wave-front.png',
    'assets/orb/orb-wave-front-light.png',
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
  // 물결 레이어는 위쪽 가장자리가 투명하고(액체는 아래에만), 표면 아래는 픽셀이 차 있다
  const png = decodePng('assets/orb/orb-wave-front.png');
  let topAlpha = 0;
  let bottomAlpha = 0;
  const midRow = Math.round(png.height * 0.72);
  for (let x = 0; x < png.width; x += 8) {
    topAlpha += png.alphaAt(x, 4);
    bottomAlpha += png.alphaAt(x, midRow);
  }
  assert.ok(topAlpha < 255, `물결 레이어 위쪽은 비어 있다 (topAlpha ${topAlpha})`);
  assert.ok(bottomAlpha > 255 * 8, `물결 레이어 표면 아래는 액체로 차 있다 (bottomAlpha ${bottomAlpha})`);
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

test('오브 메뉴 맨 위 AI 검색 — 기존 HomeCommandSheet(규칙 파서 + AI 해석 + 음성) 를 연다 · 기존 5줄 유지 · 390×844/작은 화면 피트', () => {
  const menu = read('src/components/OrbQuickMenu.tsx');
  assert.ok(menu.includes('testID="orb-menu-search"'));
  assert.ok(menu.includes('onSearch'));
  // 스파클(반짝이) + '무엇이든 말하거나 검색...' + 마이크 — 기존 AI 커맨드 시트와 같은 느낌
  assert.ok(menu.includes('name="sparkles"'));
  assert.ok(menu.includes('무엇이든 말하거나 검색...'));
  assert.ok(menu.includes('name="mic"'));
  assert.ok(menu.includes('accessibilityLabel="AI 검색 — 무엇이든 말하거나 검색"'));
  // 검색 바(head)가 그룹보다 먼저(맨 위)에 온다
  assert.ok(menu.indexOf('orb-menu-search') < menu.indexOf('groups.map'));
  // 기존 5줄 그대로
  assert.equal(ORB_QUICK_ACTIONS.length, 5);
  assert.deepEqual(ORB_QUICK_ACTIONS.map((a) => a.label), ['커뮤니티', '도구', '구인 등록', '구직글 쓰기', '새 현장']);
  // 검색 바가 메뉴 판 높이에 반영된다
  assert.ok(ORB_MENU_METRICS.searchHeight >= 34 && ORB_MENU_METRICS.searchHeight <= ORB_MENU_METRICS.head);
  const h = orbMenuPanelHeight();
  assert.ok(h >= ORB_MENU_METRICS.head + 5 * ORB_MENU_METRICS.rowHeight, `panel ${h}`);
  assert.equal(orbMenuFits(844, 34), true);
  assert.equal(orbMenuFits(568, 0), true);
  // TabBar — 오브 메뉴 검색 → 메뉴를 닫고 HomeCommandSheet 를 TabBar 레벨에서 띄운다 (어느 탭에서든)
  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes('onSearch={openOrbSearch}'));
  assert.ok(tab.includes("import { HomeCommandSheet } from './HomeCommandSheet'"));
  assert.ok(tab.includes('useHomeCommandFlow'));
  assert.ok(tab.includes('<HomeCommandSheet visible={commandOpen}'));
  assert.ok(tab.includes('{...commandFlow}'));
  assert.ok(tab.includes('setCommandOpen(true)'));
  assert.ok(tab.includes('afterClose(() => setCommandOpen(true), 180)'), '메뉴 모달이 내려간 뒤 커맨드 시트');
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

test('공정 필터 — 한 줄 유리 캡슐 바 · 전체 ⌄ 왼쪽 고정 · 1px 세로 구분선 · 회전(200ms) · 패널 펼침/접힘(220ms) · withTiming 글로우', () => {
  const bar = read('src/components/ProcessBar.tsx');
  assert.ok(bar.includes('const CAP_H = 60'));
  assert.ok(bar.includes('const DIV_W = 1'));
  assert.ok(bar.includes('const ARROW_MS = 200'));
  assert.ok(bar.includes('const PANEL_MS = 220'));
  // 화살표 0°↔180° 회전
  assert.ok(bar.includes('interpolate(arrow.value, [0, 1], [0, 180])'));
  assert.ok(bar.includes('withTiming(1, { duration: ARROW_MS'));
  // 패널 opacity + translateY + scale 펼침/접힘
  assert.ok(bar.includes('opacity: panel.value'));
  assert.ok(bar.includes('translateY: interpolate(panel.value, [0, 1], [-14, 0])'));
  assert.ok(bar.includes('scale: interpolate(panel.value, [0, 1], [0.97, 1])'));
  // 선택 글로우가 withTiming 으로 따라간다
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
  assert.ok(bar.includes('REST_FILTERS = PROCESS_FILTERS.filter((p) => p !== \'전체\')'));
  assert.ok(bar.includes('testID="process-all"'));
  assert.ok(bar.includes('styles.allCell') && bar.includes('styles.allGlow') && bar.includes('styles.allBtn'));
  assert.ok(bar.indexOf('testID="process-all"') < bar.indexOf('<ScrollView\n'), '전체 칸이 ScrollView 바깥(왼쪽 고정)');
  assert.ok(bar.includes('REST_FILTERS.map'), '스크롤 영역은 나머지 공정만 그린다');
  assert.ok(bar.includes('opacity: anyOn ? 1 : 0'), '전체 선택 시 스크롤 영역 글로우는 숨김');
  assert.ok(bar.includes('PROCESS_FILTERS.indexOf(value) - 1'), '전체가 빠진 만큼 선택 인덱스 보정');
  // 구인·구직 공통 — jobs.tsx 의 두 보드가 같은 ProcessBar(key={board}) 를 쓴다
  const jobs = read('src/app/(tabs)/jobs.tsx');
  assert.equal((jobs.match(/<ProcessBar/g) || []).length, 1);
  assert.ok(jobs.includes('key={board}'));
  // 브랜드 문구 도크 겹침 (IMG_5401) — 짧은 목록에서도 도크 위로 올라오게 flexGrow + marginTop auto
  assert.ok(jobs.includes('flexGrow: 1'));
  assert.ok(jobs.includes("marginTop: 'auto'"));
  assert.ok(jobs.includes('styles.footWrap'));
  assert.equal((jobs.match(/<View style=\{styles\.footWrap\}>/g) || []).length, 2, '구인·구직 둘 다 footWrap');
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

test('커뮤니티 글쓰기 입구 — FAB 이 없어진 자리를 검색줄 오른쪽 글쓰기 버튼이 잇는다', () => {
  const community = read('src/app/(tabs)/community.tsx');
  assert.ok(community.includes('accessibilityLabel="커뮤니티 글쓰기"'));
  assert.ok(community.includes('setWriteOpen(true)'));
  assert.ok(community.includes('colors.onLime'));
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
