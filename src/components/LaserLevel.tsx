import React, { useEffect } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

/**
 * 레이저 레벨 스킨 전용 — 레벨기 빔이 화면을 아주 천천히 훑고 지나간다.
 * laser 스킨일 때만 루트 레이아웃에 올라가며, 터지는 막지 않는다(pointerEvents none).
 */
export function LaserLevel() {
  const { height } = useWindowDimensions();
  const y = useSharedValue(-40);

  useEffect(() => {
    y.value = -40;
    y.value = withRepeat(
      withTiming(height + 40, { duration: 6800, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
  }, [height, y]);

  const beamStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
  }));

  return (
    <View pointerEvents="none" style={styles.root}>
      <Animated.View style={[styles.beam, beamStyle]}>
        <View style={styles.halo} />
        <View style={styles.line} />
        <Text style={styles.tag}>0.0°</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, overflow: 'hidden' },
  beam: { position: 'absolute', left: 0, right: 0, top: 0, height: 18, justifyContent: 'center' },
  halo: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 18,
    backgroundColor: 'rgba(185,255,30,0.10)',
  },
  line: {
    height: 1.5,
    backgroundColor: '#C8FF3E',
    opacity: 0.62,
    shadowColor: '#B9FF1E',
    shadowOpacity: 0.9,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 0 },
  },
  tag: {
    position: 'absolute',
    right: 10,
    top: -13,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
    color: '#C8FF3E',
    opacity: 0.7,
  },
});
