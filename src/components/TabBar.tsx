import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { PressableScale } from './PressableScale';
import type { IoniconName } from './Buttons';
import { colors, type, themedStyles } from '@/theme/tokens';
import { unreadNoticeCount, unreadTotal, useApp } from '@/store/AppStore';

const TAB_META: Record<string, { label: string; icon: IoniconName; active: IoniconName }> = {
  home: { label: '홈', icon: 'home-outline', active: 'home' },
  community: { label: '커뮤니티', icon: 'people-outline', active: 'people' },
  chats: { label: '채팅', icon: 'chatbubble-ellipses-outline', active: 'chatbubble-ellipses' },
  notices: { label: '알림', icon: 'notifications-outline', active: 'notifications' },
  my: { label: '마이', icon: 'person-outline', active: 'person' },
};

const INDICATOR_SPRING = { damping: 18, stiffness: 210, mass: 0.75 };

/** 라임 하단 5탭 바 — 홈 · 커뮤니티 · 채팅 · 알림 · 마이 (선택 표시가 스르륵 미끄러진다) */
export function LaimTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { state: appState } = useApp();
  const unread = unreadTotal(appState);
  const unreadNotices = unreadNoticeCount(appState);
  const { routes } = state;

  const [barW, setBarW] = useState(0);
  const tabW = routes.length > 0 && barW > 0 ? barW / routes.length : 0;
  const pillW = Math.max(18, Math.min(42, tabW * 0.34));

  const slot = useSharedValue(state.index);

  useEffect(() => {
    slot.value = withSpring(state.index, INDICATOR_SPRING);
  }, [state.index, slot]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: slot.value * tabW + (tabW - pillW) / 2 }],
  }));

  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}
      onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
      {tabW > 0 ? (
        <Animated.View
          pointerEvents="none"
          testID="tabbar-indicator"
          style={[styles.indicator, { width: pillW }, indicatorStyle]}
        />
      ) : null}
      {routes.map((route, index) => {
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
                color={focused ? colors.limeInk : colors.ink4}
              />
              {(route.name === 'chats' && unread > 0) || (route.name === 'notices' && unreadNotices > 0) ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {(route.name === 'chats' ? unread : unreadNotices) > 9
                      ? '9+'
                      : route.name === 'chats'
                        ? unread
                        : unreadNotices}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>
              {meta.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.bg2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 8,
  },
  indicator: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.lime,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 48,
    paddingVertical: 2,
  },
  label: {
    ...type.tab,
    color: colors.ink4,
  },
  labelActive: {
    color: colors.limeInk,
    fontWeight: '700',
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
}));
