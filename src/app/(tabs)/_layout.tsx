import React from 'react';
import { Tabs } from 'expo-router/js-tabs';

import { LaimTabBar } from '@/components/TabBar';
import { colors } from '@/theme/tokens';

/** 하단 3탭 — 홈 · 채팅 · 마이 (＋ 등록 FAB 는 홈/내 작업 화면 안에서 탭 바 위에 뜬다. 내 활동은 마이 페이지 메뉴로 들어간다) */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
      }}
      tabBar={(props) => <LaimTabBar {...props} />}>
      <Tabs.Screen name="home" options={{ title: '홈' }} />
      <Tabs.Screen name="chats" options={{ title: '채팅' }} />
      <Tabs.Screen name="my" options={{ title: '마이' }} />
    </Tabs>
  );
}
