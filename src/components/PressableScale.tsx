import React from 'react';
import { Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  pressedScale?: number;
  pressedOpacity?: number;
  children?: React.ReactNode;
};

/** 누르면 살짝 작아지며 반응하는 공통 터치 영역 */
export function PressableScale({
  style,
  pressedScale = 0.975,
  pressedOpacity = 0.92,
  children,
  ...rest
}: Props) {
  return (
    <Pressable
      {...rest}
      style={({ pressed }) => [
        style,
        pressed && { opacity: pressedOpacity, transform: [{ scale: pressedScale }] },
      ]}>
      {children}
    </Pressable>
  );
}
