import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { apiRegisterPushToken, apiUnregisterPushToken } from '@/api/client';

let handlerConfigured = false;
let lastRegistered: { authToken: string; pushToken: string } | null = null;

function ensureForegroundHandler() {
  if (handlerConfigured || Platform.OS === 'web') return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // 무시
  }
}

function getEasProjectId(): string | undefined {
  const fromExtra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return fromExtra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/** 로그인된 실기기에서 알림 권한을 요청하고 Expo Push 토큰을 서버에 등록한다. */
export async function registerPushTokenForSession(authToken: string): Promise<void> {
  if (Platform.OS === 'web' || !Device.isDevice) return;
  ensureForegroundHandler();

  try {
    const perm = await Notifications.getPermissionsAsync();
    let status = perm.status;
    if (status !== 'granted') {
      // iOS: 알림 문구·소리와 함께 앱 아이콘 배지 숫자도 허용한다
      const asked = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      });
      status = asked.status;
    }
    if (status !== 'granted') return;

    const projectId = getEasProjectId();
    const res = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    const pushToken = res.data;
    if (!pushToken) return;

    if (lastRegistered?.authToken === authToken && lastRegistered.pushToken === pushToken) return;
    await apiRegisterPushToken(authToken, {
      token: pushToken,
      platform: Platform.OS === 'android' ? 'android' : 'ios',
    });
    lastRegistered = { authToken, pushToken };
  } catch {
    // 권한 거부·시뮬레이터·일시 네트워크 오류는 앱 사용을 막지 않는다
  }
}

/** 로그아웃 시 이 기기의 푸시 토큰 연결을 해제한다. */
export async function unregisterPushTokenForSession(authToken: string): Promise<void> {
  const pushToken = lastRegistered?.authToken === authToken ? lastRegistered.pushToken : undefined;
  lastRegistered = null;
  if (Platform.OS === 'web') return;
  try {
    await apiUnregisterPushToken(authToken, pushToken);
  } catch {
    // 무시
  }
}
