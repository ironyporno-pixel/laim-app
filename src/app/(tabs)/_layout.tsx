import React, { useMemo } from 'react';
import { Easing } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';

import { HeaderOverlayHost } from '@/components/HeaderOverlayHost';
import { LaimTabBar } from '@/components/TabBar';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, useThemeVersion } from '@/theme/tokens';

/** 탭 전환 크로스페이드 — 200ms timing (도크 인디케이터 슬라이드 210ms 와 같은 결) */
const TAB_FADE_MS = 200;

/**
 * 하단 탭 라우트 6개 — 도크에는 `홈 · 구인구직 · [오브] · 채팅 · 마이` 4탭이 그려지고,
 * `커뮤니티`·`도구` 는 라우트로 남아 중앙 오브 퀵 액션 메뉴에서 들어간다 (2026-12-31 — `@/domain/orbDock`).
 */
export default function TabsLayout() {
  useThemeVersion();
  const reduceMotion = useReduceMotion();
  const transitionSpec = useMemo(
    () => ({
      animation: 'timing' as const,
      config: { duration: TAB_FADE_MS, easing: Easing.out(Easing.quad) },
    }),
    [],
  );
  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
          // 내장 탭 전환 애니메이션(새 패키지·에셋 없음) · 동작 줄이기면 끔
          animation: reduceMotion ? 'none' : 'fade',
          transitionSpec,
        }}
        tabBar={(props) => <LaimTabBar {...props} />}>
        <Tabs.Screen name="home" options={{ title: '홈' }} />
        <Tabs.Screen name="jobs" options={{ title: '구인구직' }} />
        <Tabs.Screen name="community" options={{ title: '커뮤니티' }} />
        <Tabs.Screen name="tools" options={{ title: '도구' }} />
        <Tabs.Screen name="chats" options={{ title: '채팅' }} />
        <Tabs.Screen name="my" options={{ title: '마이' }} />
      </Tabs>
      {/* 헤더 알림 · 마이 오버레이 시트 호스트 — 어느 탭에서든 헤더 아이콘으로 같은 시트를 연다 */}
      <HeaderOverlayHost />
    </>
  );
}
