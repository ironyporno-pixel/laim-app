import React from 'react';
import { Tabs } from 'expo-router/js-tabs';

import { LaimTabBar } from '@/components/TabBar';
import { colors, useThemeVersion } from '@/theme/tokens';

/** 하단 5탭 — 홈(구인·구직) · 커뮤니티 · 채팅 · 알림 · 마이 (내 활동은 마이 페이지 메뉴) */
export default function TabsLayout() {
  useThemeVersion();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
      }}
      tabBar={(props) => <LaimTabBar {...props} />}>
      <Tabs.Screen name="home" options={{ title: '홈' }} />
      <Tabs.Screen name="community" options={{ title: '커뮤니티' }} />
      <Tabs.Screen name="chats" options={{ title: '채팅' }} />
      <Tabs.Screen name="notices" options={{ title: '알림' }} />
      <Tabs.Screen name="my" options={{ title: '마이' }} />
    </Tabs>
  );
}
