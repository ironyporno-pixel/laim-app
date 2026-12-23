import React, { useCallback } from 'react';
import {
  GestureResponderEvent,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

/** 누를 때 울리는 햅틱 종류 — 웹에서는 아무 일도 하지 않는다 */
export type PressHaptic = 'light' | 'medium' | 'selection' | 'none';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  /** 눌렸을 때 줄어드는 크기 */
  pressedScale?: number;
  /** 눌렸을 때 살짝 가라앉는 투명도 */
  pressedOpacity?: number;
  /** 누르는 순간의 진동 — 기본은 가벼운 임팩트(Light) */
  haptic?: PressHaptic;
  children?: React.ReactNode;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** 누를 때 탄성 있게 오그라들고, 뗄 때 살짝 튀어 오르며 돌아오는 스프링 */
const SPRING_PRESS_IN = { damping: 16, stiffness: 520, mass: 0.55 };
const SPRING_PRESS_OUT = { damping: 11, stiffness: 380, mass: 0.62 };

function fireHaptic(kind: PressHaptic) {
  if (kind === 'none' || Platform.OS === 'web') return;
  try {
    if (kind === 'selection') {
      Haptics.selectionAsync().catch(() => {});
    } else {
      Haptics.impactAsync(
        kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
      ).catch(() => {});
    }
  } catch {
    /* 햅틱을 지원하지 않는 기기·웹에서는 조용히 넘어간다 */
  }
}

/**
 * 라임 공통 터치 영역 — '쫀득한' 버튼 터치.
 * · 눌림: 약 0.97배(기본) 스프링으로 오그라들고 뗄 때 살짝 튀며 복귀
 * · 햅틱: 지원되는 네이티브 iOS/Android 에서 누르는 순간 가벼운 진동, 웹은 no-op
 */
export function PressableScale({
  style,
  pressedScale = 0.97,
  pressedOpacity = 0.95,
  haptic = 'light',
  children,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: Props) {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const handlePressIn = useCallback(
    (e: GestureResponderEvent) => {
      if (!disabled) {
        scale.value = withSpring(pressedScale, SPRING_PRESS_IN);
        opacity.value = withTiming(pressedOpacity, { duration: 80 });
        fireHaptic(haptic);
      }
      onPressIn?.(e);
    },
    [disabled, haptic, onPressIn, opacity, pressedOpacity, pressedScale, scale],
  );

  const handlePressOut = useCallback(
    (e: GestureResponderEvent) => {
      scale.value = withSpring(1, SPRING_PRESS_OUT);
      opacity.value = withTiming(1, { duration: 160 });
      onPressOut?.(e);
    },
    [onPressOut, opacity, scale],
  );

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[style, animStyle]}>
      {children}
    </AnimatedPressable>
  );
}
