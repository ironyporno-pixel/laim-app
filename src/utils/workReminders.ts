/**
 * 작업 확정 알림 예약 — 기기 로컬 알림 (expo-notifications, 새 네이티브 모듈 없음)
 *  · confirmJob 이 성공하면 약속 하루 전 · 1시간 전 · 도착/완료 확인 알림을 예약한다.
 *  · 작업이 완료되면(completeJob) 그 방의 예약 알림을 지운다.
 */
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { buildWorkReminders } from '@/domain/workReminders';
import type { ConfirmCard } from '@/domain/types';

const KEY = (roomId: string) => `laim.work.reminders.v1.${roomId}`;

export async function cancelWorkReminders(roomId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const raw = await AsyncStorage.getItem(KEY(roomId));
    if (!raw) return;
    const ids = JSON.parse(raw) as string[];
    await Promise.all(
      (Array.isArray(ids) ? ids : []).map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
    );
    await AsyncStorage.removeItem(KEY(roomId));
  } catch {
    /* 무시 */
  }
}

export async function scheduleWorkReminders(
  roomId: string,
  card: ConfirmCard,
  meta: { jobTitle: string; peerName: string },
): Promise<number> {
  if (Platform.OS === 'web') return 0;
  try {
    let perm = await Notifications.getPermissionsAsync();
    let granted = !!perm.granted || perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    if (!granted) {
      perm = await Notifications.requestPermissionsAsync();
      granted = !!perm.granted || perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    }
    if (!granted) return 0;

    await cancelWorkReminders(roomId);
    const list = buildWorkReminders(card, meta, Date.now());
    const ids: string[] = [];
    for (const r of list) {
      try {
        const id = await Notifications.scheduleNotificationAsync({
          content: {
            title: r.title,
            body: r.body,
            data: { type: 'workReminder', roomId, key: r.key },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(r.at),
          },
        });
        ids.push(id);
      } catch {
        /* 하나가 실패해도 나머지는 예약 */
      }
    }
    await AsyncStorage.setItem(KEY(roomId), JSON.stringify(ids));
    return ids.length;
  } catch {
    return 0;
  }
}
