import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { HomeCommandSheet } from './HomeCommandSheet';
import { LoginSheet } from './LoginSheet';
import { OrbDockButton } from './OrbDockButton';
import { OrbQuickMenu } from './OrbQuickMenu';
import { PressableScale } from './PressableScale';
import type { IoniconName } from './Buttons';
import { WriteFab } from './WriteFab';
import {
  DOCK_DOT_SLOT_OFFSET,
  DOCK_METRICS,
  DOCK_SLOTS,
  DOCK_TAB_CELL,
  DOCK_TAB_NAMES,
  ORB_METRICS,
  ORB_QUICK_ACTIONS,
  TAB_LABELS,
  dockIndicatorTranslateX,
  type DockTabName,
  type LaimTabName,
  type OrbQuickKey,
} from '@/domain/orbDock';
import {
  DOCK_SIDE,
  DOCK_WRAP_PAD_TOP,
  dockBottomSpace,
  tabFabBottom,
  tabHasWriteFab,
} from '@/domain/plusMenuLayout';
import { buildDockScrim } from '@/domain/dockScrim';
import { RAIL_WIDTH } from '@/domain/layout';
import { useHomeCommandFlow } from '@/hooks/useHomeCommandFlow';
import { useLayout } from '@/hooks/useLayout';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { unreadTotal, useApp } from '@/store/AppStore';
import { setHeaderOverlay, useHeaderOverlay } from '@/store/HeaderOverlayStore';
import { setSettingsSheetOpen, useSettingsSheetOpen } from '@/store/SettingsSheetStore';
import { setShopOrdersOpen, useShopOrdersOpen } from '@/store/ShopOrdersStore';
import { GLASS } from '@/theme/spatial';
import { colors, getThemeSkin, isLightSkin, useThemedStyles, useThemeVersion } from '@/theme/tokens';

const TAB_META: Record<DockTabName, { icon: IoniconName; active: IoniconName }> = {
  home: { icon: 'home-outline', active: 'home' },
  jobs: { icon: 'briefcase-outline', active: 'briefcase' },
  chats: { icon: 'chatbubble-ellipses-outline', active: 'chatbubble-ellipses' },
  my: { icon: 'person-outline', active: 'person' },
};

/** 채팅 숫자 배지 — 새 메시지가 있으면 은은한 펄스(고리 퍼짐 + 살짝 커졌다 작아짐) */
function ChatBadge({ count, reduceMotion }: { count: number; reduceMotion: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion || count <= 0) {
      cancelAnimation(pulse);
      pulse.value = 0;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 1100, easing: Easing.in(Easing.quad) }),
      ),
      -1,
      false,
    );
    return () => cancelAnimation(pulse);
  }, [count, reduceMotion, pulse]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pulse.value, [0, 1], [0.5, 0]),
    transform: [{ scale: interpolate(pulse.value, [0, 1], [1, 1.9]) }],
  }));
  const badgeStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(pulse.value, [0, 1], [1, 1.09]) }],
  }));

  return (
    <View style={styles.badgeWrap} pointerEvents="none">
      <Animated.View style={[styles.badgeRing, ringStyle]} />
      <Animated.View style={[styles.badge, badgeStyle]}>
        <Text style={styles.badgeText}>{count > 9 ? '9+' : count}</Text>
      </Animated.View>
    </View>
  );
}

/**
 * 라임 하단 유리 도크 + 솟아오른 오브 (2026-12-31 대표님 확정 — `IMG_5392`)
 *
 *  · 5칸: `홈 · 구인구직 · [오브] · 채팅 · 마이` — 커뮤니티·도구는 오브 퀵 액션 메뉴에서 들어간다
 *    (라우트 `(tabs)/community` · `(tabs)/tools` 는 그대로 있고 딥링크·알림 링크도 그대로 동작)
 *  · 풍선(알약 배경) 없음 — 활성 탭은 라임 아이콘·라임 라벨 + 아래 작은 라임 점(4×4)만.
 *    점은 누른 탭 자리까지 210ms 로 미끄러진다(`testID="tabbar-indicator"`).
 *  · 2027-01-01 대표님 `IMG_5404` 정확 수치 — 아이콘 18 · 라벨 10(lineHeight 13) · 배지 14×14(9px) ·
 *    점 4×4는 도크 안쪽 바닥에서 9.5pt 떠서 유리 테두리·라벨 어느 쪽에도 닿지 않는다.
 *    점 가운데는 탭 가운데와 정확히 같다(인디케이터 원점이 테두리 안쪽이라 1px 보정 — `dockIndicatorTranslateX`).
 *  · 가운데 오브가 도크 윗선 위로 17pt 솟아 있고(지름 62pt · 도크 정중앙), 누르면 3줄 퀵 액션 메뉴가 아래→위로 올라온다.
 *  · 오브 래퍼(OrbDockButton)는 left:0·right:0 + alignItems:'center' 로 화면 정중앙에 선다 — 예전 left:'50%' 쏠림 없음.
 *  · 오른쪽에 떠 있던 글쓰기 FAB(WriteFab)은 없앴다 — 구인 등록·구직글 쓰기·새 현장은 오브 메뉴로 통일.
 *    → 2027-01-02 대표님 지시로 되살렸다("구인구직 커뮤니티 글쓰기 어디있지!??" → "오른쪽아래").
 *    구인구직(jobs)·커뮤니티(community) 탭에서만 도크 바로 위 오른쪽에 뜨고(`tabHasWriteFab`),
 *    오브 퀵 메뉴가 열려 있을 때는 그리지 않는다(메뉴와 겹침 방지).
 *  · 2027-01-01 대표님 "내려가면서 사이즈 줄어드는것도 불필요" — 스크롤 축소(62→50) 제거.
 *    도크 62 · 오브 62 · 아이콘 18 · 라벨 10 · 배지 14 · 점 4 는 스크롤과 무관하게 항상 이 크기로 고정이다.
 *  · 넓은 화면(≥900 · 태블릿)은 왼쪽 세로 레일 + 같은 오브 메뉴.
 *  · 2027-01-01 대표님 — 스크롤 글씨가 유리 도크 뒤로 비치지 않게, 도크를 불투명하게 막지 않고
 *    **도크 밑에 스킨 배경색 계열의 그라데이션 스크림 한 겹**(`dock-scrim` · `buildDockScrim`)을 깐다.
 *    도크 윗선 56pt 위(오브 꼭대기 위 39pt)에서 투명 → 도크 윗선 88% → 화면 맨 아래(세이프 에어리어) 100%. 유리·림·
 *    도크 높이(62)는 그대로다. `pointerEvents="none"` 이라 스크롤·탭 터치를 가로채지 않는다.
 */
export function LaimTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  // 스킨이 바뀌면 도크·오브를 바로 다시 그린다 · 라이트 C안은 윗선 림을 흰빛으로
  const light = isLightSkin(useThemeVersion());
  // 스킨(black-lime ↔ white-lime)이 바뀌면 도크 유리 바탕·글씨 색을 다시 그린다
  // (React Compiler 가 JSX 를 메모해도 스타일이 스킨 버전에 묶여 다시 만들어진다)
  const styles = useThemedStyles(makeStyles);
  const router = useRouter();
  const layout = useLayout();
  const { state: appState, mode, notify } = useApp();
  const unread = unreadTotal(appState);
  const reduceMotion = useReduceMotion();
  const { routes } = state;
  const focusedKey = routes[state.index]?.key;
  const focusedName = (routes[state.index]?.name ?? 'home') as LaimTabName;
  /** 글쓰기 FAB — 구인구직(jobs)·커뮤니티(community) 탭에서만 도크 바로 위 오른쪽에 뜬다 (2027-01-02 대표님 "오른쪽아래") */
  const showWriteFab = tabHasWriteFab(focusedName);

  /** 헤더 알림·마이 오버레이 — 탭을 옮길 때 닫는다 */
  const headerOverlay = useHeaderOverlay();
  /** 「내 프로필 · 설정」 카드 — 탭을 옮길 때 닫는다 */
  const settingsOpen = useSettingsSheetOpen();
  /** 「내 주문」 시트 — 탭을 옮길 때 닫는다 */
  const ordersOpen = useShopOrdersOpen();
  const [loginOpen, setLoginOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  /** 오브 메뉴 맨 위 AI 검색 → 기존 HomeCommandSheet(규칙 파서 + AI 해석 + 음성 마이크) */
  const [commandOpen, setCommandOpen] = useState(false);
  /**
   * 오브 탭 → 퀵 액션 메뉴 열기/닫기.
   * (2027-01-02 재확인) 대표님: "오브를 눌렀을 때가 아니라 AI 버튼을 눌렀을 때 오브가 커지잖아. 그때"
   *  → 효과음은 여기가 아니라 AI 검색 시트(HomeCommandSheet)가 열리며 186pt 히어로 오브가 커지는 순간에 낸다.
   */
  const toggleOrbMenu = useCallback(() => {
    setMenuOpen((v) => !v);
  }, []);
  const commandFlow = useHomeCommandFlow();
  const [tabLayouts, setTabLayouts] = useState<Partial<Record<DockTabName, { x: number; w: number }>>>({});
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** AI 검색 — 오브 메뉴 Modal 이 완전히 내려간 뒤(onDismiss) 커맨드 시트를 연다 (단 한 번만) */
  const pendingCommandRef = useRef(false);
  const pendingCommandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 체험 모드에서 로그인을 마치면 이어서 열 화면 */
  const pendingActionRef = useRef<(() => void) | null>(null);

  const afterClose = useCallback((fn: () => void, ms = 100) => {
    const t = setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== t);
      fn();
    }, ms);
    timersRef.current.push(t);
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
      if (pendingCommandTimerRef.current) clearTimeout(pendingCommandTimerRef.current);
      pendingCommandTimerRef.current = null;
      pendingCommandRef.current = false;
    };
  }, []);

  /* ── 활성 탭 인디케이터(작은 라임 점) — 누른 탭 자리로 미끄러진다 · 스크롤 축소 없음(항상 62pt 고정) ── */
  const indX = useSharedValue(0);
  const indW = useSharedValue<number>(ORB_METRICS.dotSize);
  const indOpacity = useSharedValue(0);
  const focusedLayout = (DOCK_TAB_NAMES as readonly string[]).includes(focusedName)
    ? tabLayouts[focusedName as DockTabName]
    : undefined;

  useEffect(() => {
    const l = focusedLayout;
    if (!l) {
      // 커뮤니티·도구(오브 메뉴로 들어간 화면)이거나 아직 측정 전 — 인디케이터를 숨긴다
      indOpacity.value = reduceMotion ? 0 : withTiming(0, { duration: 140 });
      return;
    }
    if (reduceMotion) {
      cancelAnimation(indX);
      cancelAnimation(indW);
      indX.value = l.x;
      indW.value = l.w;
      indOpacity.value = 1;
      return;
    }
    if (indOpacity.value < 0.05) {
      // 처음 나타날 때는 애니메이션 없이 제자리에 놓고 페이드 인
      indX.value = l.x;
      indW.value = l.w;
      indOpacity.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.quad) });
      return;
    }
    const ease = Easing.out(Easing.cubic);
    indX.value = withTiming(l.x, { duration: 210, easing: ease });
    indW.value = withTiming(l.w, { duration: 210, easing: ease });
    indOpacity.value = withTiming(1, { duration: 160 });
  }, [focusedLayout, reduceMotion, indX, indW, indOpacity]);

  const indStyle = useAnimatedStyle(() => {
    return {
      width: indW.value,
      opacity: indOpacity.value,
      transform: [
        { translateX: indX.value },
        // 점 자리 오프셋 — 스크롤 축소가 없어 항상 같은 자리(18.5)에 뜬다
        { translateY: DOCK_DOT_SLOT_OFFSET },
      ],
    };
  });

  const onTabLayout = useCallback((name: DockTabName, x: number, w: number) => {
    setTabLayouts((prev) => {
      const cur = prev[name];
      if (cur && Math.abs(cur.x - x) < 0.5 && Math.abs(cur.w - w) < 0.5) return prev;
      return { ...prev, [name]: { x, w } };
    });
  }, []);

  /** 탭 한 칸의 공통 정보 — 누르기 동작은 도크와 레일이 같다 */
  const tabInfo = (name: DockTabName) => {
    const route = routes.find((r) => r.name === name);
    if (!route) return null;
    const focused = route.key === focusedKey;
    const meta = TAB_META[name];
    const label = TAB_LABELS[name];
    const onPress = () => {
      if (menuOpen) setMenuOpen(false);
      // 헤더 알림 오버레이가 열려 있으면 닫고 탭을 옮긴다
      if (headerOverlay) setHeaderOverlay(null);
      // 설정 카드 · 내 주문 시트가 열려 있으면 닫고 탭을 옮긴다 — 다른 탭 위에 얹혀 남지 않게
      if (settingsOpen) setSettingsSheetOpen(false);
      if (ordersOpen) setShopOrdersOpen(false);
      const event = emitter.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (!focused && !event.defaultPrevented) {
        navigateToTab(route.key);
      }
    };
    return { route, focused, meta, label, onPress };
  };

  /** 넓은 화면(≥900 · 태블릿)의 왼쪽 세로 레일 한 칸 */
  const renderRailTab = (name: DockTabName) => {
    const info = tabInfo(name);
    if (!info) return null;
    const { route, focused, meta, label, onPress } = info;
    return (
      <PressableScale
        key={route.key}
        onPress={onPress}
        haptic="selection"
        pressedScale={0.95}
        style={[styles.railTab, focused && styles.railTabActive]}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}>
        <View style={styles.iconWrap}>
          <Ionicons name={focused ? meta.active : meta.icon} size={23} color={focused ? colors.limeInk : colors.ink3} />
          {name === 'chats' && unread > 0 ? <ChatBadge count={unread} reduceMotion={reduceMotion} /> : null}
        </View>
        <Text style={[styles.railLabel, focused && styles.labelActive]} numberOfLines={1}>
          {label}
        </Text>
        {focused ? <View testID="tabbar-indicator" style={styles.railUnderline} /> : null}
      </PressableScale>
    );
  };

  /* ── 오브 퀵 액션 ── */
  const pickOrbAction = useCallback(
    (key: OrbQuickKey) => {
      const action = ORB_QUICK_ACTIONS.find((a) => a.key === key);
      if (!action) return;
      setMenuOpen(false);
      const run = () => {
        if (headerOverlay) setHeaderOverlay(null);
        if (settingsOpen) setSettingsSheetOpen(false);
        if (ordersOpen) setShopOrdersOpen(false);
        if (key === 'shop') {
          // 자재 편집샵 (2027-01-02 대표님 "라임 오브에 붙히자" → "앱안에서 작동되고 현재 라임느낌으로") —
          // 앱 안 네이티브 화면 `/shop` 으로 바로 간다 (앱 안 브라우저 WebBrowser 없음). 체험 모드에서도 로그인 없이 열린다.
          router.push('/shop' as never);
          return;
        }
        if (key === 'community' || key === 'tools') {
          // 탭 내비게이터의 탭을 그대로 바꾼다 — 도크 인디케이터·다른 탭과 같은 상태가 되어야 활성 표시가 어긋나지 않는다
          const target = routes.find((r) => r.name === key);
          if (!target) return;
          const event = emitter.emit({ type: 'tabPress', target: target.key, canPreventDefault: true });
          if (!event.defaultPrevented) navigateToTab(target.key);
          return;
        }
        if (mode !== 'live') {
          // 체험 모드 — 로그인(회원가입)부터 이어지게 한다 (현장노트도 같은 규칙)
          pendingActionRef.current = () => {
            router.push(action.route as never);
          };
          setLoginOpen(true);
          return;
        }
        // 도구·커뮤니티는 위에서 탭 전환 · 현장노트는 내 현장 목록(/site)으로 이동
        router.push(action.route as never);
      };
      afterClose(run, 80);
    },
    [afterClose, emitter, headerOverlay, mode, navigateToTab, notify, ordersOpen, router, routes, settingsOpen],
  );

  /** AI 검색 — 메뉴 Modal 이 완전히 내려간 뒤에만 커맨드 시트를 연다 (중복 실행 방지 ref 가드) */
  const flushPendingCommand = useCallback(() => {
    if (pendingCommandTimerRef.current) {
      clearTimeout(pendingCommandTimerRef.current);
      pendingCommandTimerRef.current = null;
    }
    if (!pendingCommandRef.current) return;
    pendingCommandRef.current = false;
    setCommandOpen(true);
  }, []);

  /**
   * 오브 메뉴 맨 위 AI 검색 바 — 메뉴를 닫고 기존 AI 검색·음성 시트(HomeCommandSheet)를 올린다.
   * iOS Modal 이중 충돌(먼저 뜬 Modal 이 내려가는 중에 두 번째 Modal 을 열면 뒤 Modal 이 버려지고
   * 투명 backdrop 이 터치를 가로채 홈 스크롤·검색이 먹통)을 막기 위해, 메뉴 Modal 의 onDismiss 가 부른다.
   * Android·웹은 onDismiss 가 오지 않아 450ms 폴백이 대신 부른다 — 어느 쪽이든 ref 가드로 단 한 번만.
   */
  const openOrbSearch = useCallback(() => {
    setMenuOpen(false);
    if (headerOverlay) setHeaderOverlay(null);
    if (settingsOpen) setSettingsSheetOpen(false);
    if (ordersOpen) setShopOrdersOpen(false);
    pendingCommandRef.current = true;
    if (pendingCommandTimerRef.current) clearTimeout(pendingCommandTimerRef.current);
    pendingCommandTimerRef.current = setTimeout(() => {
      pendingCommandTimerRef.current = null;
      flushPendingCommand();
    }, Platform.OS === 'ios' ? 900 : 450);
  }, [headerOverlay, settingsOpen, flushPendingCommand]);

  /* ── 글쓰기 FAB(WriteFab) 동작 — 구인구직 탭: 구인/구직 글쓰기 · 커뮤니티 탭: 커뮤니티 글쓰기 시트 ── */
  /** 체험 모드면 로그인(회원가입)부터 — 로그인을 마치면(onDone) 이어서 연다 (오브 메뉴와 같은 규칙) */
  const openAfterLogin = useCallback(
    (action: () => void) => {
      if (mode !== 'live') {
        pendingActionRef.current = action;
        setLoginOpen(true);
        return;
      }
      action();
    },
    [mode],
  );
  /** 구인 글쓰기 — /register */
  const openRegisterWrite = useCallback(() => {
    openAfterLogin(() => router.push('/register' as never));
  }, [openAfterLogin, router]);
  /** 구직 글쓰기 — /seeker */
  const openSeekerWrite = useCallback(() => {
    openAfterLogin(() => router.push('/seeker' as never));
  }, [openAfterLogin, router]);
  /** 커뮤니티 글쓰기 — 커뮤니티 탭으로 보내며 w nonce 로 글쓰기 시트(WriteSheet)를 바로 열게 한다 */
  const openCommunityWrite = useCallback(() => {
    openAfterLogin(() =>
      router.navigate({
        pathname: '/(tabs)/community',
        params: { w: String(Date.now()) },
      } as never),
    );
  }, [openAfterLogin, router]);

  const bottomSpace = dockBottomSpace(insets.bottom);
  /**
   * 도크 뒤 그라데이션 스크림 — 스킨(colors.dockScrim)과 도크 아래 여백에 맞춰 다시 계산한다.
   * `colors` 는 프록시라 React Compiler 가 일반 식을 메모하면 스킨이 바뀌어도 첫 스킨 색이 남는다
   * (도크 스타일을 `useThemedStyles` 로 다시 만드는 것과 같은 이유) — 스크림도 스킨 버전에 묶는다.
   */
  const scrim = useThemedStyles(() => buildDockScrim(bottomSpace, colors.dockScrim));

  /** 왼쪽 레일 (넓은 화면) — 하단 도크는 그리지 않는다 */
  const railEl = layout.rail ? (
    <View
      style={[
        styles.rail,
        { width: RAIL_WIDTH, paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 12) },
      ]}
      pointerEvents="box-none">
      <View style={styles.railTabs}>{DOCK_TAB_NAMES.map(renderRailTab)}</View>
      <View style={{ flex: 1 }} />
      <PressableScale
        onPress={toggleOrbMenu}
        haptic="medium"
        pressedScale={0.94}
        style={styles.railOrb}
        accessibilityRole="button"
        accessibilityLabel={menuOpen ? '빠른 실행 메뉴 닫기' : '빠른 실행 메뉴 열기'}>
        <Ionicons name="add" size={26} color={colors.limeInk} />
        <Text style={styles.railLabel}>빠른 실행</Text>
      </PressableScale>
    </View>
  ) : null;

  return (
    <>
      {railEl}
      {layout.rail ? null : (
        <View style={[styles.dockWrap, { paddingBottom: bottomSpace }]} pointerEvents="box-none">
          {/* 도크 뒤 그라데이션 스크림 — 스크롤 글씨가 도크에 닿기 전에 자연스럽게 가라앉아 유리 너머로 비치지 않는다.
              도크보다 먼저 그려 뒤에 깔리고, 터치는 그대로 통과시킨다(pointerEvents none). */}
          <LinearGradient
            testID="dock-scrim"
            pointerEvents="none"
            colors={scrim.colors}
            locations={scrim.locations}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={[styles.dockScrim, { height: scrim.height }]}
          />
          <View
            testID="laim-dock"
            style={[
              styles.dock,
              styles.dockShadow,
              layout.dockMaxWidth > 0 && !layout.phone ? { maxWidth: layout.dockMaxWidth, width: '100%', alignSelf: 'center' } : null,
            ]}>
            {/* 유리 결은 둥근 알약(안쪽 클리핑 래퍼) 안에서만 비친다 */}
            <View style={styles.dockSheen} pointerEvents="none">
              <LinearGradient
                colors={GLASS.sheen}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </View>
            {/* 윗선 가운데 얇은 림 하이라이트 (C안 라이트: 흰빛 / 다크: 라임) */}
            <LinearGradient
              colors={light ? ['rgba(255,255,255,0)', colors.dockRim, 'rgba(255,255,255,0)'] : ['rgba(200,255,62,0)', colors.dockRim, 'rgba(200,255,62,0)']}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.dockRim}
              pointerEvents="none"
            />

            {/* 활성 탭 인디케이터 — 풍선·막대 없이 작은 라임 점 하나만 (탭 칸 가운데 정렬로 점이 탭 중심을 따라간다) */}
            <Animated.View pointerEvents="none" style={[styles.indicator, indStyle]}>
              {/* 유리 테두리·광택과 분리되도록 도크 바탕색의 작은 받침 위에 점을 얹는다 */}
              <View style={styles.indicatorBacking}>
                <View testID="tabbar-indicator" style={styles.indicatorDot} />
              </View>
            </Animated.View>

            {/* 도크 4탭 — 풍선(알약 배경) 없이 아이콘·라벨 색만 바뀐다 (활성 표시는 위 인디케이터가 한다) */}
            {DOCK_SLOTS.map((slot) => {
              if (slot === 'orb') return <View key="orb" style={styles.orbSlot} pointerEvents="none" />;
              const info = tabInfo(slot);
              if (!info) return null;
              const { route, focused, meta, label, onPress } = info;
              return (
                <PressableScale
                  key={route.key}
                  onPress={onPress}
                  onLayout={(e) =>
                    onTabLayout(slot, dockIndicatorTranslateX(e.nativeEvent.layout.x), e.nativeEvent.layout.width)
                  }
                  haptic="selection"
                  pressedScale={0.94}
                  style={styles.tab}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel={label}>
                  <View style={styles.tabContent}>
                    <View style={styles.iconWrap}>
                      <Ionicons
                        name={focused ? meta.active : meta.icon}
                        size={DOCK_METRICS.iconSize}
                        color={focused ? colors.limeInk : colors.ink3}
                      />
                      {slot === 'chats' && unread > 0 ? <ChatBadge count={unread} reduceMotion={reduceMotion} /> : null}
                    </View>
                    <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>
                      {label}
                    </Text>
                    {/* 점 자리 — 활성 점이 라벨·테두리와 겹치지 않게 항상 같은 높이를 비워 둔다 */}
                    <View pointerEvents="none" style={styles.dotSlot} />
                  </View>
                </PressableScale>
              );
            })}
          </View>

          {/* 도크 윗선 위로 솟은 오브 — 누르면 퀵 액션 메뉴 */}
          <OrbDockButton
            bottomSpace={bottomSpace}
            reduceMotion={reduceMotion}
            hot={menuOpen}
            onPress={toggleOrbMenu}
          />
        </View>
      )}

      {/* 도크 바로 위 오른쪽 글쓰기 FAB — 구인구직(구인/구직 글쓰기)·커뮤니티(커뮤니티 글쓰기) 탭에만.
          오브 퀵 메뉴가 열려 있으면 그리지 않는다 — 메뉴 판·스크림과 겹쳐 보이지 않게 */}
      {showWriteFab && !menuOpen ? (
        <WriteFab
          tabName={focusedName}
          bottom={tabFabBottom(insets.bottom)}
          onCommunityWrite={openCommunityWrite}
          onRegister={openRegisterWrite}
          onSeeker={openSeekerWrite}
        />
      ) : null}

      {/* 중앙 오브 퀵 액션 메뉴 (아래에서 위로 3줄) — Modal dismiss 완료(onDismiss) 후에 AI 검색 시트를 연다 */}
      <OrbQuickMenu
        open={menuOpen}
        bottomSpace={bottomSpace}
        reduceMotion={reduceMotion}
        onClose={() => setMenuOpen(false)}
        onDismiss={flushPendingCommand}
        onPick={pickOrbAction}
        onSearch={openOrbSearch}
      />

      {/* 오브 메뉴 맨 위 AI 검색 → 기존 홈 커맨드 시트 — 열려 있을 때만 마운트해 투명 오버레이·터치 차단 가능성을 0으로 */}
      {commandOpen ? (
        <HomeCommandSheet visible onClose={() => setCommandOpen(false)} {...commandFlow} />
      ) : null}

      <LoginSheet
        visible={loginOpen}
        aboveDock
        onClose={() => {
          pendingActionRef.current = null;
          setLoginOpen(false);
        }}
        onDone={() => {
          setLoginOpen(false);
          const pending = pendingActionRef.current;
          pendingActionRef.current = null;
          if (pending) afterClose(pending, 220);
          else router.replace('/home');
        }}
      />
    </>
  );
}

const makeStyles = () => {
  /** 2027-01-02 C안 — 라이트 도크는 쿨톤 그림자 · 라이트 글씨 — 다크는 기존 값 그대로 */
  const L = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
    dockWrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 10,
      paddingHorizontal: DOCK_SIDE,
      paddingTop: DOCK_WRAP_PAD_TOP,
      backgroundColor: 'transparent',
    },
    /**
     * 도크 뒤 그라데이션 스크림 — 화면 맨 아래에 붙어 도크 윗선보다 위까지 올라온다(height 는 buildDockScrim).
     * 좌우는 화면 끝까지 꽉 차게 두고(도크 좌우 여백 16 밖으로 스크롤 글씨가 새지 않게), 터치는 받지 않는다.
     */
    dockScrim: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
    },
    /** 유리 알약 — 높이·모서리 고정 (스크롤 축소 없음 · 항상 62pt) */
    dock: {
      height: ORB_METRICS.expandedHeight,
      borderRadius: ORB_METRICS.expandedHeight / 2,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 4,
      backgroundColor: colors.dockBg,
      borderWidth: 1,
      borderColor: colors.dockBorder,
    },
    /** 도크 아래쪽 부양감 — 그림자는 따로 둔다 (대비 검사기가 dock 바탕색을 읽게) */
    dockShadow: L
      ? { boxShadow: '0px 6px 18px rgba(60,80,100,0.11), 0px 1px 3px rgba(60,80,100,0.06)' }
      : {
          shadowColor: '#000000',
          shadowOpacity: 0.5,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 8 },
          elevation: 14,
        },
    dockSheen: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      borderRadius: ORB_METRICS.expandedHeight / 2,
      overflow: 'hidden',
    },
    dockRim: {
      position: 'absolute',
      top: 0,
      left: 26,
      right: 26,
      height: 1,
    },
    /** 인디케이터 기둥 — 활성 탭 한 칸 너비. 가운데 정렬 후 아래로 오프셋·배율을 준다 */
    indicator: {
      position: 'absolute',
      left: 0,
      top: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    /** 활성 점 받침 — 유리 테두리·광택과 분리되도록 도크 바탕색의 작은 원(8×8) 위에 4×4 점을 얹는다 */
    indicatorBacking: {
      width: DOCK_TAB_CELL.backingSize,
      height: DOCK_TAB_CELL.backingSize,
      borderRadius: 99,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.dockBg,
    },
    /** 활성 탭 아래 작은 라임 점 4×4 — 진한 받침 위에 또렷한 라임 + 좁은 번짐 */
    indicatorDot: {
      width: ORB_METRICS.dotSize,
      height: ORB_METRICS.dotSize,
      borderRadius: 99,
      backgroundColor: colors.limeInk,
      shadowColor: colors.lime,
      shadowOpacity: 0.85,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 0 },
      elevation: 4,
    },
    orbSlot: {
      width: ORB_METRICS.slotWidth,
      height: '100%',
    },
    tab: {
      flex: 1,
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
    },
    /** 탭 안 콘텐츠 — 스크롤 축소 없이 항상 같은 크기·자리 그대로 (아이콘 18 · 라벨 10 · 점 자리 6) */
    tabContent: {
      alignItems: 'center',
      gap: DOCK_METRICS.iconGap,
    },
    /** 라벨 아래 활성 점이 들어갈 자리 (6pt) — 아이콘·라벨·점 세 줄이 도크 높이 62 안에서 겹치지 않는다 */
    dotSlot: {
      height: DOCK_TAB_CELL.dotSlotH,
    },
    iconWrap: {
      width: DOCK_METRICS.iconSize + 10,
      height: DOCK_METRICS.iconSize + 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    label: {
      fontSize: DOCK_METRICS.labelSize,
      lineHeight: DOCK_METRICS.labelLineHeight,
      fontWeight: '600',
      letterSpacing: -0.25,
      color: colors.ink3,
    },
    labelActive: {
      color: colors.limeInk,
      fontWeight: L ? '700' : '800',
    },
    badgeWrap: {
      position: 'absolute',
      top: -5,
      right: -4,
      minWidth: 14,
      height: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeRing: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      borderRadius: 7,
      backgroundColor: colors.lime,
    },
    badge: {
      minWidth: 14,
      height: 14,
      paddingHorizontal: 3,
      borderRadius: 7,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: {
      fontSize: 9,
      lineHeight: 11,
      fontWeight: '800',
      color: colors.onLime,
    },
    /* ── 넓은 화면(≥900) 왼쪽 세로 레일 ── */
    rail: {
      position: 'absolute',
      left: 0,
      top: 0,
      bottom: 0,
      zIndex: 10,
      alignItems: 'center',
      backgroundColor: colors.dockBg,
      borderRightWidth: 1,
      borderRightColor: colors.dockBorder,
    },
    railTabs: {
      gap: 8,
    },
    railTab: {
      width: RAIL_WIDTH - 20,
      height: 66,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
    },
    railTabActive: {
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.dockBorder,
    },
    railLabel: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: colors.ink3,
    },
    railUnderline: {
      position: 'absolute',
      bottom: 6,
      width: ORB_METRICS.dotSize,
      height: ORB_METRICS.dotSize,
      borderRadius: 99,
      backgroundColor: colors.limeInk,
      shadowColor: colors.lime,
      shadowOpacity: 0.5,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
    },
    railOrb: {
      width: RAIL_WIDTH - 20,
      height: 66,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 1,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
  });
};
