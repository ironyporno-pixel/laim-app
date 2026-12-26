import React, { useEffect } from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';

import { LaserLevel } from '@/components/LaserLevel';
import { AppProvider } from '@/store/AppStore';
import { colors, getThemeSkin, useThemeVersion } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  // 도구 메뉴의 '실물 모양' 아이콘(ToolGlyph)이 쓰는 MaterialCommunityIcons 글꼴도 함께 준비한다
  const [loaded, error] = useFonts({ ...Ionicons.font, ...MaterialCommunityIcons.font });

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <AppProvider>
      <RootNavigator />
    </AppProvider>
  );
}

/** 스킨이 바뀌면 상태바 · 배경까지 함께 바뀐다 */
function RootNavigator() {
  useThemeVersion();
  const skin = getThemeSkin();

  return (
    <>
      <StatusBar style={skin === 'white-lime' ? 'dark' : 'light'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'slide_from_right',
          // 와이드 스택 전환 — iOS/Android 에서 왼쪽 끝을 밀어 뒤로가기 (표준 엣지 스와이프)
          gestureEnabled: true,
        }}>
        <Stack.Screen name="index" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="info" />
        <Stack.Screen name="work" />
        <Stack.Screen name="job/[id]" />
        <Stack.Screen name="applicants/[jobId]" />
        <Stack.Screen name="room/[roomId]" />
        <Stack.Screen name="register" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="verify" />
        <Stack.Screen name="seeker" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="profile" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="terms/[slug]" />
        <Stack.Screen name="regulars" />
        <Stack.Screen name="ledger" />
        <Stack.Screen name="safety" />
        <Stack.Screen
          name="stud-finder"
          options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }}
        />
        {/* 현장 도구 전체 화면 — 화면 자체는 fade 로 열고, 스케일·페이드·스캔라인 모션은 ToolFrame 이 그린다.
            하단 전원 버튼으로 끈다 (도구 메뉴 그리드 → /tool/[id]) */}
        <Stack.Screen
          name="tool/[id]"
          options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }}
        />
      </Stack>
      {skin === 'laser' ? <LaserLevel /> : null}
    </>
  );
}
