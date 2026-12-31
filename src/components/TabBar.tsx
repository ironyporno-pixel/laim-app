import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { LoginSheet } from './LoginSheet';
import { PressableScale } from './PressableScale';
import { WriteFab } from './WriteFab';
import type { IoniconName } from './Buttons';
import {
  DOCK_DOT_SIZE,
  DOCK_HEIGHT,
  DOCK_METRICS,
  DOCK_SIDE,
  DOCK_TAB_LABELS,
  DOCK_TAB_NAMES,
  DOCK_WRAP_PAD_TOP,
  dockBottomSpace,
  tabFabBottom,
  tabHasWriteFab,
  type DockTabName,
} from '@/domain/plusMenuLayout';
import { RAIL_WIDTH } from '@/domain/layout';
import { useLayout } from '@/hooks/useLayout';
import { unreadTotal, useApp } from '@/store/AppStore';
import { setHeaderOverlay, useHeaderOverlay } from '@/store/HeaderOverlayStore';
import { setSettingsSheetOpen, useSettingsSheetOpen } from '@/store/SettingsSheetStore';
import { GLASS } from '@/theme/spatial';
import { colors, themedStyles } from '@/theme/tokens';

const TAB_META: Record<DockTabName, { icon: IoniconName; active: IoniconName }> = {
  home: { icon: 'home-outline', active: 'home' },
  jobs: { icon: 'briefcase-outline', active: 'briefcase' },
  community: { icon: 'people-outline', active: 'people' },
  tools: { icon: 'construct-outline', active: 'construct' },
  chats: { icon: 'chatbubble-ellipses-outline', active: 'chatbubble-ellipses' },
  my: { icon: 'person-outline', active: 'person' },
};

/**
 * 라임 하단 도크 (2026-12-30 개편 — 대표님 승인 시안 `laim-write-fab-mock-v2.png` · `laim-community-8tabs-mock.png`)
 *
 *  · 6칸: 홈 · 구인구직 · 커뮤니티 · 도구 · 채팅 · 마이 — `+` 버튼은 도크에서 빠졌다
 *  · 크기: 아이콘 18 · 라벨 9.5pt · 아이콘–라벨 간격 1
 *  · 좌우 여백(DOCK_SIDE)을 두고 떠 있는 둥근 유리 필, 활성 탭만 라임 아이콘 · 라임 라벨 · 라임 점 (testID="tabbar-indicator")
 *  · 도크는 화면 위에 떠 있는 절대 위치(투명 래퍼) — 도크 아래·양옆이 막히지 않고 배경·스크롤 콘텐츠가 그대로 비친다
 *  · `+`가 하던 글쓰기는 도크 바로 위 오른쪽의 둥근 라임 글쓰기 FAB(WriteFab)로 옮겼다.
 *    단, 글쓰기 FAB 는 글을 쓰는 탭인 구인구직·커뮤니티에만 뜬다 (2026-12-30 대표님 지시).
 *    구인구직 탭 → 구인/구직 글쓰기, 커뮤니티 탭 → 커뮤니티 글쓰기.
 *    홈·도구·채팅·마이 탭에서는 그리지 않는다 (그 자리는 비워 둔다).
 */
export function LaimTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const router = useRouter();
  const layout = useLayout();
  const { state: appState, mode } = useApp();
  const unread = unreadTotal(appState);
  const { routes } = state;
  const focusedKey = routes[state.index]?.key;
  const focusedName = (routes[state.index]?.name ?? 'home') as DockTabName;
  // 글쓰기 FAB 는 구인구직·커뮤니티 탭에만 — 다른 탭에서는 아예 그리지 않는다 (자리를 비워 둔다)
  const showWriteFab = tabHasWriteFab(focusedName);

  /** 헤더 알림·마이 오버레이 — 탭을 옮길 때 닫는다 */
  const headerOverlay = useHeaderOverlay();
  /** 「내 프로필 · 설정」 카드 — 탭을 옮길 때 닫는다 (2026-12-30) */
  const settingsOpen = useSettingsSheetOpen();
  const [loginOpen, setLoginOpen] = useState(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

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
    };
  }, []);

  // 체험 모드에서는 등록·작성 대신 회원가입부터 이어지게 한다 (RegisterFab 과 같은 규칙)
  const go = (path: '/register' | '/seeker') => {
    if (mode !== 'live') {
      afterClose(() => setLoginOpen(true));
      return;
    }
    afterClose(() => router.push(path as never));
  };

  // 커뮤니티 글쓰기 — 커뮤니티 탭으로 보내며 w nonce 로 글쓰기 시트를 바로 열게 한다
  const openCommunityWrite = () => {
    if (mode !== 'live') {
      afterClose(() => setLoginOpen(true));
      return;
    }
    afterClose(() =>
      router.navigate({
        pathname: '/(tabs)/community',
        params: { w: String(Date.now()) },
      } as never),
    );
  };

  /** 탭 한 칸의 공통 정보 — 누르기 동작은 도크와 레일이 같다 */
  const tabInfo = (name: DockTabName) => {
    const route = routes.find((r) => r.name === name);
    if (!route) return null;
    const focused = route.key === focusedKey;
    const meta = TAB_META[name];
    const label = DOCK_TAB_LABELS[name];
    const onPress = () => {
      // 헤더 알림 오버레이가 열려 있으면 닫고 탭을 옮긴다
      if (headerOverlay) setHeaderOverlay(null);
      // 설정 카드가 열려 있으면 닫고 탭을 옮긴다 — 카드가 다른 탭 위에 얹혀 남지 않게
      if (settingsOpen) setSettingsSheetOpen(false);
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

  /** 탭 뱃지(안 읽은 채팅 수) — 도크·레일 공용 */
  const badge = (name: DockTabName) =>
    name === 'chats' && unread > 0 ? (
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
      </View>
    ) : null;

  const renderTab = (name: DockTabName) => {
    const info = tabInfo(name);
    if (!info) return null;
    const { route, focused, meta, label, onPress } = info;
    return (
      <PressableScale
        key={route.key}
        onPress={onPress}
        haptic="selection"
        pressedScale={0.95}
        style={styles.tab}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}>
        <View>
          <Ionicons
            name={focused ? meta.active : meta.icon}
            size={DOCK_METRICS.iconSize}
            color={focused ? GLASS.lime : GLASS.text3}
          />
          {badge(name)}
        </View>
        <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>
          {label}
        </Text>
        {focused ? <View testID="tabbar-indicator" style={styles.activeDot} /> : <View style={styles.dotSpacer} />}
      </PressableScale>
    );
  };

  /**
   * 넓은 화면(≥900 · 태블릿)의 왼쪽 세로 레일 — 하단 도크 대신 높은 화면을 살리는 내비게이션.
   * 탭 화면들은 layout.navWidth 만큼 왼쪽을 비워 이 레일 아래에 내용을 그린다.
   */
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
        <View>
          <Ionicons name={focused ? meta.active : meta.icon} size={23} color={focused ? GLASS.lime : GLASS.text3} />
          {badge(name)}
        </View>
        <Text style={[styles.railLabel, focused && styles.labelActive]} numberOfLines={1}>
          {label}
        </Text>
        {focused ? <View testID="tabbar-indicator" style={styles.railDot} /> : null}
      </PressableScale>
    );
  };

  /** 왼쪽 레일 (넓은 화면) — 하단 도크는 그리지 않는다 */
  const railEl = layout.rail ? (
    <View
      style={[
        styles.rail,
        { width: RAIL_WIDTH, paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 12) },
      ]}
      pointerEvents="box-none">
      <View style={styles.railTabs}>{DOCK_TAB_NAMES.map(renderRailTab)}</View>
    </View>
  ) : null;

  return (
    <>
      {railEl}
      {layout.rail ? null : (
      <View
        style={[styles.dockWrap, { paddingBottom: dockBottomSpace(insets.bottom) }]}
        pointerEvents="box-none">
        <View style={[styles.dock, layout.dockMaxWidth > 0 && !layout.phone ? { maxWidth: layout.dockMaxWidth, width: '100%', alignSelf: 'center' } : null]}>
          {/* 유리 결은 둥근 필 모양(안쪽 클리핑 래퍼) 안에서만 비친다 — 도크 자체에 overflow:hidden 을 주면 iOS 라임 섀도우까지 잘리므로 래퍼에서 자른다 */}
          <View style={styles.dockSheen} pointerEvents="none">
            <LinearGradient
              colors={GLASS.sheen}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          </View>
          <LinearGradient
            colors={GLASS.rim}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.dockRim}
            pointerEvents="none"
          />
          {DOCK_TAB_NAMES.map(renderTab)}
        </View>
      </View>
      )}

      {/* 도크 위 오른쪽 글쓰기 FAB — 구인구직(구인/구직 글쓰기)·커뮤니티(커뮤니티 글쓰기) 탭에만 뜬다 */}
      {showWriteFab ? (
        <WriteFab
          tabName={focusedName}
          bottom={tabFabBottom(insets.bottom)}
          onCommunityWrite={openCommunityWrite}
          onRegister={() => go('/register')}
          onSeeker={() => go('/seeker')}
        />
      ) : null}

      <LoginSheet
        visible={loginOpen}
        aboveDock
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home');
        }}
      />
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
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
    dock: {
      height: DOCK_HEIGHT,
      borderRadius: DOCK_HEIGHT / 2,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 4,
      backgroundColor: GLASS.tabBar,
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.22)',
      shadowColor: GLASS.lime,
      shadowOpacity: 0.16,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 6 },
      elevation: 12,
    },
    dockSheen: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      borderRadius: DOCK_HEIGHT / 2,
      overflow: 'hidden',
    },
    dockRim: {
      position: 'absolute',
      top: 0,
      left: 28,
      right: 28,
      height: 1.5,
    },
    tab: {
      flex: 1,
      height: DOCK_HEIGHT - 8,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      gap: DOCK_METRICS.iconGap,
    },
    label: {
      fontSize: DOCK_METRICS.labelSize,
      lineHeight: DOCK_METRICS.labelLineHeight,
      fontWeight: '600',
      letterSpacing: -0.3,
      color: GLASS.text3,
    },
    labelActive: {
      color: GLASS.lime,
      fontWeight: '800',
    },
    activeDot: {
      width: DOCK_DOT_SIZE,
      height: DOCK_DOT_SIZE,
      borderRadius: DOCK_DOT_SIZE / 2,
      backgroundColor: GLASS.lime,
    },
    dotSpacer: {
      width: DOCK_DOT_SIZE,
      height: DOCK_DOT_SIZE,
    },
    badge: {
      position: 'absolute',
      top: -5,
      right: -11,
      minWidth: 17,
      height: 17,
      paddingHorizontal: 4,
      borderRadius: 9,
      backgroundColor: GLASS.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: {
      fontSize: 10.5,
      lineHeight: 13,
      fontWeight: '700',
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
      backgroundColor: 'rgba(8,12,10,0.94)',
      borderRightWidth: 1,
      borderRightColor: GLASS.border,
    },
    railBrand: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      marginBottom: 22,
    },
    railBrandText: {
      fontSize: 23,
      lineHeight: 29,
      fontWeight: '900',
      letterSpacing: -0.6,
      color: '#FFFFFF',
    },
    railBrandDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      marginLeft: 2,
      marginTop: 2,
      backgroundColor: GLASS.lime,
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
      backgroundColor: GLASS.limeDim,
      borderWidth: 1,
      borderColor: GLASS.borderActive,
    },
    railLabel: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: GLASS.text3,
    },
    railDot: {
      position: 'absolute',
      bottom: 5,
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: GLASS.lime,
    },
  }),
);
