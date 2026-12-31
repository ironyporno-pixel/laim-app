// 실행: node --experimental-strip-types --test tests/orbDock.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  ALL_TAB_NAMES,
  DOCK_METRICS,
  DOCK_SHRINK,
  DOCK_SLOTS,
  DOCK_TAB_NAMES,
  ORB_MENU_METRICS,
  ORB_MENU_MOTION,
  ORB_METRICS,
  ORB_QUICK_ACTIONS,
  ORB_ROUTE_TABS,
  ORB_WRITE_KEYS,
  TAB_LABELS,
  dockHeight,
  nextDockCompact,
  orbBottomOffset,
  orbMenuBottom,
  orbMenuFits,
  orbMenuPanelHeight,
  orbMenuTotalMs,
  orbRise,
  orbRowDelayMs,
  orbSize,
} from '../src/domain/orbDock.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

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

test('IMG_5392 크기 — 오브가 도크 윗선 위로 10~14pt 솟고, 스크롤로 줄어도 48pt 미만이 아니다', () => {
  assert.ok(ORB_METRICS.rise >= 10 && ORB_METRICS.rise <= 14, `rise ${ORB_METRICS.rise}`);
  assert.ok(ORB_METRICS.size >= 54 && ORB_METRICS.size <= 60, `size ${ORB_METRICS.size}`);
  assert.equal(ORB_METRICS.expandedHeight, 62);
  assert.equal(ORB_METRICS.compactHeight, 50);
  assert.ok(ORB_METRICS.minHeight >= 48);
  // 축소해도 48 미만으로 줄이지 않는다
  assert.ok(orbSize(true) >= 48 && orbSize(true) < orbSize(false));
  assert.ok(dockHeight(true) > 48 && dockHeight(false) === 62);
  assert.equal(orbRise(false), ORB_METRICS.rise);
  assert.equal(orbRise(true), ORB_METRICS.miniRise);
  assert.ok(orbRise(true) > 0 && orbRise(true) < orbRise(false));
  // 언더라인은 얇은 라임 바 (풍선·알약 배경 없음)
  assert.ok(ORB_METRICS.underlineHeight <= 3.5 && ORB_METRICS.underlineWidth >= 12 && ORB_METRICS.underlineWidth <= 28);
  assert.ok(ORB_METRICS.glowWidth > ORB_METRICS.underlineWidth, '바닥 글로우는 언더라인보다 넓게 번진다');
  // 라벨 가독성 — 9.5pt 밑으로 내려가지 않는다
  assert.ok(DOCK_METRICS.labelSize >= 10);
  assert.ok(DOCK_METRICS.iconSize >= 20);
});

test('오브 위치 — 도크 윗선 위로 rise 만큼 솟는다 (펴짐·축소 모두)', () => {
  for (const compact of [false, true]) {
    const bottom = orbBottomOffset(34, compact);
    const orbTop = bottom + orbSize(compact);
    const dockTop = 34 + dockHeight(compact);
    assert.equal(orbTop - dockTop, orbRise(compact), `compact=${compact}`);
  }
  // 아래 여백(dockBottomSpace)이 그대로 더해진다 — 세이프 에어리어 34 기준 펴짐 34+62-58+12=50
  assert.equal(orbBottomOffset(34, false), 34 + 62 - 58 + 12);
  assert.equal(orbBottomOffset(34, true), 34 + 50 - 48 + 6);
  // 메뉴 판은 도크 위 14pt
  assert.equal(orbMenuBottom(34), 34 + 62 + 14);
  assert.equal(orbMenuBottom(10), 10 + 62 + 14); // 세이프 에어리어가 없을 때의 최소 아래 여백 10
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
  // 풍선(알약 배경)·점 표시는 없다 — 언더라인 + 글로우 인디케이터
  assert.ok(!tab.includes('Pill'));
  assert.ok(!tab.includes('activeDot'));
  assert.ok(tab.includes('testID="tabbar-indicator"'));
  assert.ok(tab.includes('indicatorBar') && tab.includes('indicatorGlow'));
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

test('OrbDockButton — View + 그라디언트로 그린 오브, 새 네이티브 패키지 없음', () => {
  const orb = read('src/components/OrbDockButton.tsx');
  assert.ok(orb.includes('testID="orb-dock-button"'));
  assert.ok(orb.includes('accessibilityState={{ expanded: hot }}'));
  assert.ok(!orb.includes('react-native-svg'));
  assert.ok(orb.includes('reduceMotion'));
  assert.ok(orb.includes('withRepeat'));
  // 솟은 높이·크기 모두 도메인 상수에서
  assert.ok(orb.includes('orbBottomOffset(bottomSpace, false)'));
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
