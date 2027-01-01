import React, { useCallback, useMemo } from 'react';
import { Easing, View } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';

import { HeaderOverlayHost } from '@/components/HeaderOverlayHost';
import { LaimTabBar } from '@/components/TabBar';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, useThemeVersion } from '@/theme/tokens';

/** 탭 전환 크로스페이드 — 200ms timing (도크 인디케이터 슬라이드 210ms 와 같은 결) */
const TAB_FADE_MS = 200;

/**
 * 스킨이 바뀌면 탭 화면 내용을 통째로 새로 마운트하는 경계 — 이 컴포넌트가 직접 스킨 버전을 구독한다.
 * (레이아웃 함수가 다시 불려도되는지와 무관하게, 버전이 오르면 key 가 바뀌어 children 이 새로 마운트된다)
 */
const ScreenSkinBoundary = React.memo(function ScreenSkinBoundary({ children }: { children: React.ReactNode }) {
  const version = useThemeVersion();
  return (
    <View key={`skin-v-${version}`} testID={`skin-boundary-${version}`} style={{ flex: 1 }}>
      {children}
    </View>
  );
});

/**
 * 하단 탭 라우트 6개 — 도크에는 `홈 · 구인구직 · [오브] · 채팅 · 마이` 4탭이 그려지고,
 * `커뮤니티`·`도구` 는 라우트로 남아 중앙 오브 퀵 액션 메뉴에서 들어간다 (2026-12-31 — `@/domain/orbDock`).
 */
export default function TabsLayout() {
  useThemeVersion();
  const reduceMotion = useReduceMotion();
  /**
   * 스킨(화면 테마)이 바뀌면 각 탭 화면을 새로 마운트한다 (2027-01-01 · H-7 실시간 스킨 전환).
   * 모듈 스코프 `themedStyles` 프록시는 React Compiler 가 상수처럼 보고 이전 스킨의 JSX 를 재사용할 수 있어,
   * 스킨만 바꾸면 '일부만 갱신'되는 문제가 있었다. 화면 경계가 스킨 버전을 구독해 children 을 리마운트하므로
   * 탭 화면 전체가 확실히 새 스킨으로 그려진다. (필터·검색어 같은 전역 상태는 AppStore 에 있어 그대로 유지된다)
   */
  const screenLayout = useCallback(
    ({ children }: { children: React.ReactNode }) => <ScreenSkinBoundary>{children}</ScreenSkinBoundary>,
    [],
  );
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
        screenLayout={screenLayout}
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
