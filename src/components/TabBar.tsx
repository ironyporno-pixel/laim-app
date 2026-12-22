import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Platform, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { PressableScale } from './PressableScale';
import type { IoniconName } from './Buttons';
import { colors, type } from '@/theme/tokens';
import { unreadNoticeCount, unreadTotal, useApp } from '@/store/AppStore';

const TAB_META: Record<string, { label: string; icon: IoniconName; active: IoniconName }> = {
  home: { label: '홈', icon: 'home-outline', active: 'home' },
  community: { label: '커뮤니티', icon: 'people-outline', active: 'people' },
  chats: { label: '채팅', icon: 'chatbubble-ellipses-outline', active: 'chatbubble-ellipses' },
  notices: { label: '알림', icon: 'notifications-outline', active: 'notifications' },
  my: { label: '마이', icon: 'person-outline', active: 'person' },
};

/** 라임 하단 5탭 바 — 홈 · 커뮤니티 · 채팅 · 알림 · 마이 */
export function LaimTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { state: appState } = useApp();
  const unread = unreadTotal(appState);
  const unreadNotices = unreadNoticeCount(appState);
  const { routes } = state;

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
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
          if (Platform.OS !== 'web') {
            Haptics.selectionAsync().catch(() => {});
          }
        };
        return (
          <PressableScale
            key={route.key}
            onPress={onPress}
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

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.bg2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.10)',
    paddingTop: 8,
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
    color: colors.lime,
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
});
