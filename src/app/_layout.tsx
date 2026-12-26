import React, { useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';

import { LaserLevel } from '@/components/LaserLevel';
import { AppProvider } from '@/store/AppStore';
import { colors, getThemeSkin, useThemeVersion } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [loaded, error] = useFonts({ ...Ionicons.font });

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
      </Stack>
      {skin === 'laser' ? <LaserLevel /> : null}
    </>
  );
}
