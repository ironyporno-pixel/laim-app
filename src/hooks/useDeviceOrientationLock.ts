import { useEffect } from 'react';
import { Dimensions, Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

import { shouldLockPortrait } from '@/domain/layout';

/**
 * 기기 방향 규칙 (2026-12-31 — 태블릿·접는 폰 반응형)
 *
 *  · app.json orientation 은 "default" (iOS 아이패드 멀티태스킹은 모든 방향을 지원해야 한다)
 *  · 휴대폰(짧은 변 < 600)은 지금처럼 세로(PORTRAIT_UP)로 고정한다
 *  · 접는 폰 펼침 · 태블릿은 자유 회전 (가로·세로 모두 반응형 레이아웃이 받는다)
 */
export function useDeviceOrientationLock(): void {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const { width, height } = Dimensions.get('screen');
    const apply = async () => {
      try {
        if (shouldLockPortrait(width, height)) {
          await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
        } else {
          await ScreenOrientation.unlockAsync();
        }
      } catch {
        // 기기·화면이 방향 잠금을 지원하지 않으면 app.json 기본값대로 둔다
      }
    };
    void apply();
  }, []);
}
