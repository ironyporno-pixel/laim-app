import React, { useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';

import { LaserLevel } from '@/components/LaserLevel';
import { CallOverlay } from '@/call/CallOverlay';
import { CallProvider } from '@/call/CallProvider';
import { AppProvider, useApp } from '@/store/AppStore';
import { colors, getThemeSkin, useThemeVersion } from '@/theme/tokens';
import { badgeCountForUnread, routeForNotificationData } from '@/utils/pushLinks';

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
      <CallProvider>
        <RootNavigator />
        {/* 앱 내 1:1 음성 통화 화면 — 수신 벨은 어느 화면에 있어도 이 오버레이로 뜬다 */}
        <CallOverlay />
      </CallProvider>
    </AppProvider>
  );
}

/** 스킨이 바뀌면 상태바 · 배경까지 함께 바뀐다 */
function RootNavigator() {
  useThemeVersion();
  const skin = getThemeSkin();
  useNotificationDeepLinks();
  useIconBadge();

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
      </Stack>
      {skin === 'laser' ? <LaserLevel /> : null}
    </>
  );
}

/**
 * 푸시 알림을 탭했을 때 해당 화면을 바로 연다 (빌드 22 · JS/OTA 영역)
 *  · 채팅 알림(data.roomId) → /room/[roomId], 그 밖의 알림 → /notifications
 *  · 앱이 꺼져 있다가 알림 탭으로 열린 경우(getLastNotificationResponse)도 한 번 처리한다.
 */
function useNotificationDeepLinks() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let alive = true;

    const open = (response: Notifications.NotificationResponse | null | undefined) => {
      if (!alive || !response) return;
      const data = response.notification?.request?.content?.data;
      const route = routeForNotificationData(data);
      if (!route) return;
      try {
        router.push(route as Parameters<typeof router.push>[0]);
      } catch {
        // 내비게이션 준비 전이면 무시 (다음 탭에서 다시 열린다)
      }
    };

    try {
      const last = Notifications.getLastNotificationResponse();
      if (last) {
        open(last);
        Notifications.clearLastNotificationResponseAsync().catch(() => {});
      }
    } catch {
      // 알림 모듈이 없는 환경
    }

    let sub: { remove: () => void } | null = null;
    try {
      sub = Notifications.addNotificationResponseReceivedListener((response) => {
        open(response);
      });
    } catch {
      // 무시
    }

    return () => {
      alive = false;
      try {
        sub?.remove();
      } catch {
        // 무시
      }
    };
  }, []);
}

/** 앱 아이콘 배지 숫자 = 안 읽은 알림 개수 (앱이 열려 있을 때 동기화) */
function useIconBadge() {
  const { state } = useApp();
  const unread = state.notices.filter((n) => !n.read).length;
  useEffect(() => {
    if (Platform.OS === 'web') return;
    Notifications.setBadgeCountAsync(badgeCountForUnread(unread)).catch(() => {});
  }, [unread]);
}
