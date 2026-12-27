import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { unreadNoticeCount, useApp } from '@/store/AppStore';
import { colors, themedStyles } from '@/theme/tokens';

/** 상단 바 알림 종 — 안 읽은 알림 수를 숫자 뱃지(9+)로 띄우고, 누르면 알림 화면으로 이동 */
export function NotificationBell({ size = 42, color }: { size?: number; color?: string }) {
  const router = useRouter();
  const { state } = useApp();
  const count = unreadNoticeCount(state);

  return (
    <PressableScale
      onPress={() => router.push('/notifications' as never)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `알림 ${count}개, 알림 화면 열기` : '알림 화면 열기'}
      style={[styles.btn, { width: size, height: size, borderRadius: size / 2 }]}>
      <View>
        <Ionicons name="notifications-outline" size={24} color={color ?? colors.ink} />
        {count > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{count > 9 ? '9+' : count}</Text>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  btn: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '700',
    color: colors.onLime,
  },
}));
