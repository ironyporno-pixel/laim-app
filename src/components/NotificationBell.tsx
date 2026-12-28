import React, { useEffect, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { unreadNoticeCount, useApp } from '@/store/AppStore';
import { setHeaderOverlay, useHeaderOverlay } from '@/store/HeaderOverlayStore';
import { colors, themedStyles } from '@/theme/tokens';

/**
 * 상단 헤더 알림 종 — 안 읽은 알림 수를 숫자 뱃지(9+)로 띄운다.
 * 2026-12-28 대표님 지시: 누르면 알림 화면으로 이동하지 않고, 제자리에서 종이 한 바퀴(360°) 돌며 X 로 바뀌고
 * 알림 오버레이 시트가 올라온다. X 를 다시 누르면(또는 시트 밖을 탭하면) 짧게 역회전하며 종으로 돌아온다.
 * 마이 오버레이가 열려 있는 동안에는 숨는다 (헤더엔 X 하나만).
 */
export function NotificationBell({ size = 42, color }: { size?: number; color?: string }) {
  const { state } = useApp();
  const count = unreadNoticeCount(state);
  const overlay = useHeaderOverlay();
  const open = overlay === 'notifications';
  const hidden = overlay === 'me';
  const reduceMotion = useReduceMotion();
  const turn = useRef(new Animated.Value(open ? 1 : 0)).current;
  const wasOpen = useRef(open);

  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    if (reduceMotion) {
      turn.setValue(open ? 1 : 0);
      return;
    }
    Animated.timing(turn, {
      toValue: open ? 1 : 0,
      duration: open ? 420 : 220,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [open, reduceMotion, turn]);

  if (hidden) return null;

  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const bellOpacity = turn.interpolate({
    inputRange: [0, 0.42, 0.62],
    outputRange: [1, 1, 0],
    extrapolate: 'clamp',
  });
  const xOpacity = turn.interpolate({
    inputRange: [0.42, 0.62, 1],
    outputRange: [0, 1, 1],
    extrapolate: 'clamp',
  });
  const ink = color ?? colors.ink;

  return (
    <PressableScale
      onPress={() => setHeaderOverlay(open ? null : 'notifications')}
      hitSlop={8}
      haptic="selection"
      accessibilityRole="button"
      accessibilityLabel={open ? '알림 닫기' : count > 0 ? `알림 ${count}개, 알림 열기` : '알림 열기'}
      style={[styles.btn, { width: size, height: size, borderRadius: size / 2 }]}>
      <View>
        <Animated.View style={{ transform: [{ rotate }] }}>
          <Animated.View style={{ opacity: bellOpacity }}>
            <Ionicons name="notifications-outline" size={24} color={ink} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, styles.center, { opacity: xOpacity }]}>
            <Ionicons name="close" size={26} color={ink} />
          </Animated.View>
        </Animated.View>
        {!open && count > 0 ? (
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
  center: { alignItems: 'center', justifyContent: 'center' },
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
