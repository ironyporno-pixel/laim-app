import React, { useEffect } from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';

import { LaserLevel } from '@/components/LaserLevel';
import { WalkSplatOverlay } from '@/components/WalkSplatOverlay';
import { CallOverlay } from '@/call/CallOverlay';
import { CallProvider } from '@/call/CallProvider';
import { useDeviceOrientationLock } from '@/hooks/useDeviceOrientationLock';
import { AppProvider, useApp } from '@/store/AppStore';
import { WalkSplatProvider } from '@/store/WalkSplatStore';
import { colors, getThemeSkin, useThemeVersion } from '@/theme/tokens';
import { ensureGeofenceTaskDefined, restoreGeofenceRegistration } from '@/utils/geofenceTask';
import { badgeCountForUnread, routeForNotificationData } from '@/utils/pushLinks';

// 32번 현장 출퇴근 지오펜스 — 앱이 백그라운드에서 위치 이벤트로 깨었을 때도 태스크가 잡히도록
// 번들 전역(모듈 로드 시점)에서 한 번 정의한다. 웹·구형 빌드(네이티브 모듈 없음)에서는 조용히 넘어간다.
ensureGeofenceTaskDefined();

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  // 도구 메뉴의 '실물 모양' 아이콘(ToolGlyph)이 쓰는 MaterialCommunityIcons 글꼴도 함께 준비한다
  const [loaded, error] = useFonts({ ...Ionicons.font, ...MaterialCommunityIcons.font });
  // 휴대폰은 세로 고정, 접는 폰 펼침·태블릿은 자유 회전 (app.json orientation: default)
  useDeviceOrientationLock();

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <AppProvider>
      <CallProvider>
        <WalkSplatProvider>
          <RootNavigator />
          {/* 앱 내 1:1 음성 통화 화면 — 수신 벨은 어느 화면에 있어도 이 오버레이로 뜬다 */}
          <CallOverlay />
          {/* 걸으며 3D 스캔 백그라운드 생성 — 완료 배너 + 전역 3D 뷰어 (어느 화면에 있어도) */}
          <WalkSplatOverlay />
        </WalkSplatProvider>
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

  // 켜 둔 지오펜스가 있으면 앱을 다시 켰을 때 조용히 다시 등록한다 (권한 요청 없음)
  useEffect(() => {
    restoreGeofenceRegistration().catch(() => {});
  }, []);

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
        {/* 시작(웰컴/레이저 로딩) ↔ 홈 전환은 겹침 없는 즉시 전환 — 페이드로 두 화면이 반투명하게 겹쳐 보이지 않게 한다 */}
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="info" />
        <Stack.Screen name="work" />
        <Stack.Screen name="job/[id]" />
        <Stack.Screen name="user/[id]" />
        <Stack.Screen name="seeker-detail/[id]" />
        <Stack.Screen name="post/[id]" />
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
        <Stack.Screen name="inquiry" />
        {/* 자재 편집샵 — 앱 안 네이티브 화면 (2027-01-02). 오브 퀵 메뉴 · 마이 「내 주문」에서 router.push('/shop') */}
        <Stack.Screen name="shop" />
        {/* 현장 노트 (1~4단계 · 2026-12-29) — + 시트 「🏗 현장 노트」 → 현장 목록(/site) → 현장 상세(/site/[id]) · 내 달력(/site/calendar) · 내 지갑(/wallet) */}
        <Stack.Screen name="site/index" />
        <Stack.Screen name="site/[id]" />
        <Stack.Screen name="site/calendar" />
        <Stack.Screen name="wallet" />
        <Stack.Screen
          name="stud-finder"
          options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }}
        />
        {/* 현장 도구 전체 화면 — 화면 자체는 fade 로 열고, 스케일·페이드·스캔라인 모션은 ToolFrame 이 그린다.
            하단 전원 버튼으로 끈다 (도구 메뉴 그리드 → /tool/[id])
            ※ fullScreenModal 로 두면 expo-roomplan 이 rootVC.present() 할 때 이미 모달이 떠 있어 조용히 막히므로 기본 card 스택으로 둔다 */}
        <Stack.Screen
          name="tool/[id]"
          options={{ animation: 'fade', gestureEnabled: false }}
        />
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
