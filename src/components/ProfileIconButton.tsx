import React, { useEffect, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { setHeaderOverlay, useHeaderOverlay } from '@/store/HeaderOverlayStore';
import { themedStyles } from '@/theme/tokens';

/**
 * 상단 헤더 마이(프로필) 아이콘 — 2026-12-28 대표님 지시:
 * 누르면 마이 탭으로 가지 않고 제자리에서 살짝(90°) 돌며 X 로 바뀌고 마이 오버레이 시트가 올라온다.
 * (× 모양은 90° 돌아도 같은 모양이라 끝나면 제자리 X 로 보인다 · 종은 360° 한 바퀴)
 * 알림 오버레이가 열려 있는 동안에는 숨는다 (헤더엔 X 하나만).
 */
export function ProfileIconButton({ color }: { color: string }) {
  const overlay = useHeaderOverlay();
  const open = overlay === 'me';
  const hidden = overlay === 'notifications';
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
      duration: open ? 300 : 200,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [open, reduceMotion, turn]);

  if (hidden) {
    // 알림 오버레이가 열린 동안 마이는 보이지 않지만 자리는 비워 둔다 — 종이 X 로 바뀔 때 종의 제자리에 그대로 있도록
    return (
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.profileBtn}
      />
    );
  }

  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] });
  const personOpacity = turn.interpolate({
    inputRange: [0, 0.4, 0.62],
    outputRange: [1, 1, 0],
    extrapolate: 'clamp',
  });
  const xOpacity = turn.interpolate({
    inputRange: [0.4, 0.62, 1],
    outputRange: [0, 1, 1],
    extrapolate: 'clamp',
  });

  return (
    <PressableScale
      onPress={() => setHeaderOverlay(open ? null : 'me')}
      haptic="selection"
      pressedScale={0.94}
      style={styles.profileBtn}
      accessibilityRole="button"
      accessibilityLabel={open ? '마이 닫기' : '마이'}>
      <View>
        <Animated.View style={{ transform: [{ rotate }] }}>
          <Animated.View style={{ opacity: personOpacity }}>
            <Ionicons name="person-outline" size={23} color={color} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, styles.center, { opacity: xOpacity }]}>
            <Ionicons name="close" size={25} color={color} />
          </Animated.View>
        </Animated.View>
      </View>
    </PressableScale>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    profileBtn: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 2,
    },
    center: { alignItems: 'center', justifyContent: 'center' },
  }),
);
