import React from 'react';
import { Tabs } from 'expo-router/js-tabs';

import { LaimTabBar } from '@/components/TabBar';
import { colors, useThemeVersion } from '@/theme/tokens';

/** 하단 6탭 — 홈 · 구인구직 · 커뮤니티 · 도구 · 채팅 · 마이 (알림은 상단 종 → /notifications 스택 화면) */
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
      <Tabs.Screen name="jobs" options={{ title: '구인구직' }} />
      <Tabs.Screen name="community" options={{ title: '커뮤니티' }} />
      <Tabs.Screen name="tools" options={{ title: '도구' }} />
      <Tabs.Screen name="chats" options={{ title: '채팅' }} />
      <Tabs.Screen name="my" options={{ title: '마이' }} />
    </Tabs>
  );
}
