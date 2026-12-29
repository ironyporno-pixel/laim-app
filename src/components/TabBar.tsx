import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { HomeCommandSheet } from './HomeCommandSheet';
import { LoginSheet } from './LoginSheet';
import { PlusMenuSheet } from './PlusMenuSheet';
import { PressableScale } from './PressableScale';
import type { IoniconName } from './Buttons';
import { DOCK_HEIGHT, DOCK_METRICS, DOCK_SIDE, dockBottomSpace } from '@/domain/plusMenuLayout';
import { getTool, toolRoutePath, type ToolId } from '@/domain/toolsCatalog';
import { useHomeCommandFlow } from '@/hooks/useHomeCommandFlow';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { unreadTotal, useApp } from '@/store/AppStore';
import { setHeaderOverlay, useHeaderOverlay } from '@/store/HeaderOverlayStore';
import { GLASS } from '@/theme/spatial';
import { colors, themedStyles } from '@/theme/tokens';

const TAB_META: Record<string, { label: string; icon: IoniconName; active: IoniconName }> = {
  home: { label: '홈', icon: 'home-outline', active: 'home' },
  jobs: { label: '구인구직', icon: 'briefcase-outline', active: 'briefcase' },
  // 확정 B안: 커뮤니티는 도크에서 빠지고 + 시트 '바로 가기' 한 줄로 들어간다 (라우트는 그대로 유지)
  community: { label: '커뮤니티', icon: 'people-outline', active: 'people' },
  chats: { label: '채팅', icon: 'chatbubble-ellipses-outline', active: 'chatbubble-ellipses' },
  my: { label: '마이', icon: 'person-outline', active: 'person' },
};

/** 도크 왼쪽 2칸 · 오른쪽 2칸 — 가운데에 + (라임 원형). 확정 B안: 홈 · 구인구직 · + · 채팅 · 마이 */
const DOCK_LEFT = ['home', 'jobs'] as const;
const DOCK_RIGHT = ['chats', 'my'] as const;

/** + 시트가 닫히는 애니메이션(220ms) 뒤에 다음 화면/모달을 연다 */
const AFTER_CLOSE_MS = 280;

/**
 * 라임 하단 도크 (2026-12-28 개편 — 대표님 승인 시안 `laim-tabbar-option-a.png` · `laim-tabbar-plus-menu-fits.png`)
 *
 *  · 좌우 여백(DOCK_SIDE)을 두고 떠 있는 둥근 유리 필 — 위 + 메뉴 시트 판과 좌우 폭이 정확히 같다
 *  · 5칸: 홈 · 구인구직 · [+ 라임] · 채팅 · 마이  (확정 B안 — 도구 · 커뮤니티는 도크에서 빠진다)
 *      - 도구: + 시트의 현장 도구 그리드 · 전체 보기 › 에서 /(tabs)/tools 로
 *      - 커뮤니티: + 시트 '바로 가기' 한 줄로 이동 (탭 라우트 /(tabs)/community 는 그대로 유지)
 *      - 마이: 도크에서 /(tabs)/my 탭으로 (상단 헤더의 사람 아이콘은 제거 — 종 옆은 비움)
 *  · 활성 탭만 라임 아이콘 · 라임 라벨 · 라임 점 (testID="tabbar-indicator" 유지)
 *  · 도크는 화면 위에 떠 있는 절대 위치(투명 래퍼) — 도크 아래·양옆이 막히지 않고 배경·스크롤 콘텐츠가 그대로 비친다
 *    (2026-12-28 대표님: "하단에 검정 박스를 없애고 그냥 유리만 떠도 될 것 같아, 뒷면이 그냥 보이게 자연스럽게")
 *  · + 를 누르면 PlusMenuSheet(제목 없는 떠 있는 시트)가 열리고,
 *    그 안의 AI 입력칸/마이크는 홈과 같은 HomeCommandSheet(AI 커맨드) 흐름으로 이어진다
 */
export function LaimTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const router = useRouter();
  const { state: appState, mode } = useApp();
  const unread = unreadTotal(appState);
  const flow = useHomeCommandFlow();
  const { routes } = state;
  const focusedKey = routes[state.index]?.key;

  const [plusOpen, setPlusOpen] = useState(false);
  const reduceMotion = useReduceMotion();
  /** 헤더 알림·마이 오버레이 — + 시트와 서로 겹치지 않게 한쪽이 열리면 다른 쪽을 닫는다 */
  const headerOverlay = useHeaderOverlay();
  /** + 버튼 모션 — 열 때 `+`가 45° 돌아 ×가 되고, 버튼이 살짝 튀어 오른다(1 → 1.10 → 1.04 유지) */
  const plusTurn = useRef(new Animated.Value(0)).current; // 0 → 1 (0° → 45°)
  const plusPop = useRef(new Animated.Value(1)).current; // 1 → 1.10 → 1.04
  const plusWasOpen = useRef(false);
  const [loginOpen, setLoginOpen] = useState(false);
  /** + 시트에서 넘어온 AI 커맨드 — 열려 있는 동안 HomeCommandSheet 가 이어서 처리한다 */
  const [cmd, setCmd] = useState<{ text?: string; voice?: boolean } | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const afterClose = useCallback((fn: () => void, ms = AFTER_CLOSE_MS) => {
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

  // + 시트 ↔ 헤더 오버레이(알림·마이) 는 서로 배타 — overlay 가 열리면 + 시트를 닫고, + 시트가 열리면 overlay 를 닫는다
  useEffect(() => {
    if (headerOverlay) setPlusOpen(false);
  }, [headerOverlay]);
  useEffect(() => {
    if (plusOpen) setHeaderOverlay(null);
  }, [plusOpen]);

  // + 시트가 열리고 닫힐 때의 + 버튼 모션 (동작 줄이기면 회전만 즉시·팝 생략)
  useEffect(() => {
    if (plusOpen === plusWasOpen.current) return;
    plusWasOpen.current = plusOpen;
    if (reduceMotion) {
      plusTurn.setValue(plusOpen ? 1 : 0);
      plusPop.setValue(plusOpen ? 1.04 : 1);
      return;
    }
    if (plusOpen) {
      Animated.parallel([
        Animated.spring(plusTurn, {
          toValue: 1,
          useNativeDriver: true,
          damping: 12,
          stiffness: 210,
          mass: 0.7,
        }),
        Animated.sequence([
          Animated.timing(plusPop, {
            toValue: 1.1,
            duration: 150,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.spring(plusPop, {
            toValue: 1.04,
            useNativeDriver: true,
            damping: 12,
            stiffness: 260,
            mass: 0.6,
          }),
        ]),
      ]).start();
    } else {
      Animated.parallel([
        Animated.spring(plusTurn, {
          toValue: 0,
          useNativeDriver: true,
          damping: 15,
          stiffness: 220,
          mass: 0.6,
        }),
        Animated.spring(plusPop, {
          toValue: 1,
          useNativeDriver: true,
          damping: 15,
          stiffness: 220,
          mass: 0.6,
        }),
      ]).start();
    }
  }, [plusOpen, reduceMotion, plusTurn, plusPop]);

  const plusTurnDeg = plusTurn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] });

  // 체험 모드에서는 등록 대신 회원가입부터 이어지게 한다 (RegisterFab 과 같은 규칙)
  const go = (path: '/register' | '/seeker') => {
    setPlusOpen(false);
    if (mode !== 'live') {
      afterClose(() => setLoginOpen(true));
      return;
    }
    afterClose(() => router.push(path as never));
  };

  // 커뮤니티 글쓰기 — go 와 같은 규칙. 커뮤니티 탭으로 보내며 w nonce 로 글쓰기 시트를 바로 열게 한다
  const openCommunityWrite = () => {
    setPlusOpen(false);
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

  // + 시트 '바로 가기' — 커뮤니티 탭으로 이동 (탭 라우트는 도크에서 빠져도 그대로 살아 있다)
  const openCommunityTab = () => {
    setPlusOpen(false);
    afterClose(() =>
      router.navigate({
        pathname: '/(tabs)/community',
        params: { t: String(Date.now()) },
      } as never),
    );
  };

  // 현장 노트 — + 시트 맨 위 한 줄. 체험 모드에서는 등록과 같은 규칙으로 로그인 시트를 먼저 띄운다
  const openSites = () => {
    setPlusOpen(false);
    if (mode !== 'live') {
      afterClose(() => setLoginOpen(true));
      return;
    }
    afterClose(() => router.push('/site' as never));
  };

  // 현장 도구 6칸 → 기존 도구 라우팅 그대로 (/tool/[id], 각재 찾기 같은 전용 라우트는 toolRoutePath)
  const openTool = (id: ToolId) => {
    setPlusOpen(false);
    const item = getTool(id);
    afterClose(() => {
      if (item.open === 'route') router.push(toolRoutePath(id) as never);
      else router.push({ pathname: '/tool/[id]', params: { id } } as never);
    });
  };

  const viewAllTools = () => {
    setPlusOpen(false);
    afterClose(() =>
      router.navigate({ pathname: '/(tabs)/tools', params: { t: String(Date.now()) } } as never),
    );
  };

  const submitCommand = (text: string) => {
    setPlusOpen(false);
    // + 시트 Modal 이 내려간 뒤에 홈 커맨드 시트를 올린다 (iOS 에서 Modal 두 개가 겹치지 않게)
    afterClose(() => setCmd({ text }), 300);
  };

  const startVoice = () => {
    setPlusOpen(false);
    afterClose(() => setCmd({ voice: true }), 300);
  };

  const renderTab = (name: (typeof DOCK_LEFT)[number] | (typeof DOCK_RIGHT)[number]) => {
    const route = routes.find((r) => r.name === name);
    if (!route) return null;
    const focused = route.key === focusedKey;
    const meta = TAB_META[name];
    const onPress = () => {
      // 헤더 알림 오버레이가 열려 있으면 닫고 탭을 옮긴다
      if (headerOverlay) setHeaderOverlay(null);
      const event = emitter.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (!focused && !event.defaultPrevented) {
        navigateToTab(route.key);
      }
    };
    return (
      <PressableScale
        key={route.key}
        onPress={onPress}
        haptic="selection"
        pressedScale={0.95}
        style={styles.tab}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={meta.label}>
        <View>
          <Ionicons
            name={focused ? meta.active : meta.icon}
            size={DOCK_METRICS.iconSize}
            color={focused ? GLASS.lime : GLASS.text3}
          />
          {name === 'chats' && unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>
          {meta.label}
        </Text>
        {focused ? <View testID="tabbar-indicator" style={styles.activeDot} /> : <View style={styles.dotSpacer} />}
      </PressableScale>
    );
  };

  return (
    <>
      <View
        style={[styles.dockWrap, { paddingBottom: dockBottomSpace(insets.bottom) }]}
        pointerEvents="box-none">
        <View style={styles.dock}>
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
          {DOCK_LEFT.map(renderTab)}

          <View style={styles.plusSlot}>
            {/* 팝(scale)은 바깥 래퍼, 눌림 스케일은 PressableScale 안쪽 — 서로 겹치지 않는다 */}
            <Animated.View style={{ transform: [{ scale: plusPop }] }}>
              <PressableScale
                onPress={() => setPlusOpen((v) => !v)}
                haptic="medium"
                pressedScale={0.92}
                style={styles.plusBtn}
                accessibilityRole="button"
                accessibilityLabel={plusOpen ? '등록 메뉴 닫기' : '등록 메뉴 열기'}>
                <Animated.View style={{ transform: [{ rotate: plusTurnDeg }] }}>
                  <Ionicons name="add" size={DOCK_METRICS.plusIconSize} color={GLASS.onLime} />
                </Animated.View>
              </PressableScale>
            </Animated.View>
          </View>

          {DOCK_RIGHT.map(renderTab)}
        </View>
      </View>

      <PlusMenuSheet
        visible={plusOpen}
        onClose={() => setPlusOpen(false)}
        onOpenSites={openSites}
        onOpenTool={openTool}
        onViewAllTools={viewAllTools}
        onRegister={() => go('/register')}
        onSeeker={() => go('/seeker')}
        onCommunity={openCommunityWrite}
        onCommunityTab={openCommunityTab}
        onSubmitCommand={submitCommand}
        onStartVoice={startVoice}
      />

      {/* + 시트에서 이어지는 AI 커맨드 — 홈(HomeCommandSheet)과 똑같은 규칙/AI/음성 흐름 */}
      <HomeCommandSheet
        visible={!!cmd}
        onClose={() => setCmd(null)}
        jobs={flow.jobs}
        seekers={flow.seekers}
        posts={flow.posts}
        recentJobs={flow.recentJobs}
        onOpenJob={flow.onOpenJob}
        onOpenSeeker={flow.onOpenSeeker}
        onOpenCommunity={flow.onOpenCommunity}
        onQuickTool={flow.onQuickTool}
        onWriteJob={flow.onWriteJob}
        onApplyJobFilter={flow.onApplyJobFilter}
        onOpenDraftJob={flow.onOpenDraftJob}
        onOpenTab={flow.onOpenTab}
        initialQuery={cmd?.text}
        autoRecord={!!cmd?.voice}
      />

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
      paddingTop: 6,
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
      gap: 2,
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
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: GLASS.lime,
    },
    dotSpacer: {
      width: 4,
      height: 4,
    },
    plusSlot: {
      width: DOCK_METRICS.plusSlotWidth,
      alignItems: 'center',
      justifyContent: 'center',
    },
    plusBtn: {
      width: DOCK_METRICS.plusBtnSize,
      height: DOCK_METRICS.plusBtnSize,
      borderRadius: DOCK_METRICS.plusBtnRadius,
      backgroundColor: GLASS.lime,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: GLASS.lime,
      shadowOpacity: 0.55,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 4 },
      elevation: 12,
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
  }),
);
