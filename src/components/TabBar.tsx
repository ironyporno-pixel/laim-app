import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { BottomSheet } from './BottomSheet';
import { LoginSheet } from './LoginSheet';
import { PressableScale } from './PressableScale';
import type { IoniconName } from './Buttons';
import { useApp } from '@/store/AppStore';
import { colors, getThemeSkin, type, themedStyles } from '@/theme/tokens';
import { GLASS } from '@/theme/spatial';
import { unreadTotal } from '@/store/AppStore';

const TAB_META: Record<string, { label: string; icon: IoniconName; active: IoniconName }> = {
  home: { label: '홈', icon: 'home-outline', active: 'home' },
  jobs: { label: '구인구직', icon: 'briefcase-outline', active: 'briefcase' },
  community: { label: '커뮤니티', icon: 'people-outline', active: 'people' },
  tools: { label: '도구', icon: 'construct-outline', active: 'construct' },
  chats: { label: '채팅', icon: 'chatbubble-ellipses-outline', active: 'chatbubble-ellipses' },
  my: { label: '마이', icon: 'person-outline', active: 'person' },
};

/**
 * 라임 하단 6탭 바 — 홈 · 구인구직 · 커뮤니티 · [+ 등록] · 도구 · 채팅 · 마이
 * 2026-12-28 6탭 디자인 패키지:
 *  · 어두운 반투명 유리 바탕 + 얇은 상단 라인 (1px)
 *  · 활성 탭만 라임 아이콘 · 라임 라벨 · 라임 점
 *  · 중앙 + 는 라임 원형 강조 — 누르면 구인 등록 / 구직글 쓰기 시트 (기존 등록 FAB 과 같은 동작)
 */
export function LaimTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const router = useRouter();
  const { state: appState, mode } = useApp();
  const unread = unreadTotal(appState);
  const { routes } = state;
  const [plusOpen, setPlusOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  // 체험 모드에서는 등록 대신 회원가입부터 이어지게 한다 (RegisterFab 과 같은 규칙)
  const go = (path: '/register' | '/seeker') => {
    setPlusOpen(false);
    if (mode !== 'live') {
      setLoginOpen(true);
      return;
    }
    router.push(path as never);
  };

  const plusAt = Math.ceil(routes.length / 2);
  const before = routes.slice(0, plusAt);
  const after = routes.slice(plusAt);

  const renderTab = (route: (typeof routes)[number], index: number) => {
    const focused = index === state.index;
    const meta = TAB_META[route.name] ?? {
      label: route.name,
      icon: 'ellipse-outline' as IoniconName,
      active: 'ellipse' as IoniconName,
    };
    const onPress = () => {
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
        pressedScale={0.94}
        style={styles.tab}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={meta.label}>
        <View>
          <Ionicons
            name={focused ? meta.active : meta.icon}
            size={24}
            color={focused ? colors.lime : colors.ink4}
          />
          {route.name === 'chats' && unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.label, routes.length >= 6 && styles.labelCompact, focused && styles.labelActive]} numberOfLines={1}>
          {meta.label}
        </Text>
        {focused ? <View testID="tabbar-indicator" style={styles.activeDot} /> : <View style={styles.dotSpacer} />}
      </PressableScale>
    );
  };

  return (
    <>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {before.map((route, i) => renderTab(route, i))}

        <View style={styles.plusSlot}>
          <PressableScale
            onPress={() => (mode === 'live' ? setPlusOpen(true) : setLoginOpen(true))}
            haptic="medium"
            pressedScale={0.92}
            style={styles.plusBtn}
            accessibilityRole="button"
            accessibilityLabel="등록">
            <Ionicons name="add" size={30} color={GLASS.onLime} />
          </PressableScale>
        </View>

        {after.map((route, i) => renderTab(route, plusAt + i))}
      </View>

      {/* 중앙 + — 무엇을 등록할까요? (구인 등록 · 구직글 쓰기) */}
      <BottomSheet
        visible={plusOpen}
        onClose={() => setPlusOpen(false)}
        title="무엇을 등록할까요?"
        subtitle="구인하는 분은 구인을, 일을 찾는 분은 구직글을 올려요.">
        <View style={{ gap: 10 }}>
          <PlusOption
            icon="briefcase-outline"
            title="구인 등록"
            sub="현장 일손을 구해요 · 공고를 올리면 작업자가 지원해요"
            onPress={() => go('/register')}
          />
          <PlusOption
            icon="create-outline"
            title="구직글 쓰기"
            sub="내 소개와 희망 급여를 올리면 구인하는 분이 봐요"
            onPress={() => go('/seeker')}
          />
        </View>
      </BottomSheet>

      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home');
        }}
      />
    </>
  );
}

function PlusOption({
  icon,
  title,
  sub,
  onPress,
}: {
  icon: IoniconName;
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={styles.option}
      accessibilityRole="button"
      accessibilityLabel={title}>
      <View style={styles.optionIcon}>
        <Ionicons name={icon} size={22} color={colors.limeInk} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
    </PressableScale>
  );
}

const styles = themedStyles(() => {
  const light = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      // 어두운 반투명 유리 바탕 (라이트 스킨은 기존 스킨 색 유지)
      backgroundColor: light ? colors.bg : GLASS.tabBar,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: light ? colors.line : GLASS.tabBarLine,
      paddingTop: 7,
    },
    tab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      minHeight: 50,
      paddingVertical: 2,
    },
    label: {
      ...type.tab,
      color: colors.ink4,
    },
    labelCompact: {
      fontSize: 11.5,
    },
    labelActive: {
      color: colors.limeInk,
      fontWeight: '700',
    },
    activeDot: {
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.lime,
    },
    dotSpacer: {
      width: 4,
      height: 4,
    },
    plusSlot: {
      width: 66,
      alignItems: 'center',
      justifyContent: 'flex-end',
      paddingBottom: 4,
      marginTop: -26,
    },
    plusBtn: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: GLASS.lime,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: GLASS.lime,
      shadowOpacity: 0.5,
      shadowRadius: 18,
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
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: {
      fontSize: 10.5,
      lineHeight: 13,
      fontWeight: '700',
      color: colors.onLime,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 14,
      borderRadius: 18,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    optionIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    optionTitle: { ...type.cardTitle },
    optionSub: { ...type.small, color: colors.ink3, marginTop: 2, lineHeight: 18 },
  });
});
