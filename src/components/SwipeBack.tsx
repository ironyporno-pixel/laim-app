import React, { useMemo, useRef } from 'react';
import { GestureResponderEvent, PanResponder, Platform, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

/** 왼쪽 끝에서 이만큼 안쪽에서 시작한 가로 드래그만 뒤로가기로 인식 */
const EDGE_ZONE = 30;
const DISMISS_X = 96;
const DISMISS_VX = 0.45;
const SPRING_BACK = { damping: 20, stiffness: 300, mass: 0.7 };

function startXOf(e: GestureResponderEvent, dx: number): number {
  const ne = e.nativeEvent as unknown as { pageX?: number; locationX?: number };
  const pageX = typeof ne.pageX === 'number' ? ne.pageX : (ne.locationX ?? 9999);
  return pageX - dx;
}

/**
 * 왼쪽 끝에서 오른쪽으로 밀어 뒤로가기.
 * · 네이티브(iOS/Android)는 스택의 자체 스와이프 제스처(gestureEnabled)를 그대로 쓰고,
 * · 웹에서는 이 래퍼가 손가락을 따라 화면을 밀고, 충분히 밀거나 튕기면 router.back() 한다.
 */
export function SwipeBack({ children, enabled = true }: { children: React.ReactNode; enabled?: boolean }) {
  const router = useRouter();
  const translateX = useSharedValue(0);
  const progress = useSharedValue(0);
  const widthRef = useRef(420);
  const activeRef = useRef(false);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (e, g) => {
          if (!enabled || activeRef.current) return false;
          const startX = startXOf(e, g.dx);
          return startX <= EDGE_ZONE && g.dx > 6 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4;
        },
        onMoveShouldSetPanResponderCapture: (e, g) => {
          if (!enabled || activeRef.current) return false;
          const startX = startXOf(e, g.dx);
          return startX <= EDGE_ZONE && g.dx > 6 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4;
        },
        onPanResponderGrant: () => {
          activeRef.current = true;
        },
        onPanResponderMove: (_e, g) => {
          const x = Math.max(0, g.dx);
          translateX.value = x;
          progress.value = Math.min(1, x / widthRef.current);
        },
        onPanResponderRelease: (_e, g) => {
          activeRef.current = false;
          if (g.dx > DISMISS_X || g.vx > DISMISS_VX) {
            translateX.value = withTiming(
              widthRef.current,
              { duration: 190, easing: Easing.out(Easing.cubic) },
              (finished) => {
                if (finished) runOnJS(router.back)();
              },
            );
            progress.value = withTiming(1, { duration: 190 });
            // 뒤로 가지 못하는 화면(직접 진입 등)이면 잠시 뒤 제자리로
            setTimeout(() => {
              if (translateX.value >= widthRef.current - 1) {
                translateX.value = withTiming(0, { duration: 120 });
                progress.value = withTiming(0, { duration: 120 });
              }
            }, 360);
          } else {
            translateX.value = withSpring(0, SPRING_BACK);
            progress.value = withSpring(0, SPRING_BACK);
          }
        },
        onPanResponderTerminate: () => {
          activeRef.current = false;
          translateX.value = withSpring(0, SPRING_BACK);
          progress.value = withSpring(0, SPRING_BACK);
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [enabled, progress, router, translateX],
  );

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));
  const shadeStyle = useAnimatedStyle(() => ({ opacity: progress.value * 0.35 }));

  const onLayout = (w: number) => {
    if (w > 0) widthRef.current = w;
  };

  if (Platform.OS !== 'web') {
    return <>{children}</>;
  }

  return (
    <View style={styles.root} onLayout={(e) => onLayout(e.nativeEvent.layout.width)} {...pan.panHandlers}>
      <Animated.View style={[styles.screen, contentStyle]}>{children}</Animated.View>
      <Animated.View pointerEvents="none" style={[styles.shade, shadeStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  screen: { flex: 1 },
  shade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#000',
  },
});
