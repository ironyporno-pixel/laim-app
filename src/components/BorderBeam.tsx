import React, { useCallback, useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { BORDER_BEAM, beamOffsets } from '@/domain/borderBeam';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, radius, themedStyles } from '@/theme/tokens';

const R = radius.lg; // 카드 모서리 반지름(18) — JobCard 와 같다
const RIM = BORDER_BEAM.rimPx;
const DEPTH = BORDER_BEAM.stripDepth;
const COMET = BORDER_BEAM.cometPx;

/**
 * 급구 카드 전용 보더 빔 — 라임 테두리 위로 파란 빛줄기 하나가 테두리를 한 바퀴 돈다.
 *
 * · 카드 안에 첫 자식으로(절대 배치) 넣는다 → 내용 글씨는 그 위에 그려지고, 빛줄기는 테두리 고리에서만 보인다.
 * · 바깥 둥근 사각형(clip)으로 모서리를 자르고, 안쪽 둥근 사각형(mask)으로 가운데를 가려 2px 고리만 남긴다.
 * · 네 변 띠(위·오른쪽·아래·왼쪽)는 shared value p 하나를 같이 읽어 한 바퀴를 잇는다.
 * · '동작 줄이기'면 모션 없이 라임 테두리만 정적으로 보여 준다.
 * · SVG·네이티브 모듈 없이 expo-linear-gradient + reanimated 만 쓴다(무료 OTA 호환).
 */
export function BorderBeam() {
  const reduceMotion = useReduceMotion();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox((prev) =>
      Math.abs(prev.w - width) < 0.5 && Math.abs(prev.h - height) < 0.5 ? prev : { w: width, h: height },
    );
  }, []);

  const w = box.w;
  const h = box.h;
  const animate = !reduceMotion && w > 0 && h > 0;

  const p = useSharedValue(0);
  useEffect(() => {
    if (!animate) {
      cancelAnimation(p);
      p.value = 0;
      return;
    }
    p.value = 0;
    p.value = withRepeat(withTiming(1, { duration: BORDER_BEAM.periodMs, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(p);
  }, [animate, p]);

  const topStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: beamOffsets(p.value, w, h, COMET).top }] }),
    [w, h],
  );
  const rightStyle = useAnimatedStyle(
    () => ({ transform: [{ translateY: beamOffsets(p.value, w, h, COMET).right }] }),
    [w, h],
  );
  const bottomStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: beamOffsets(p.value, w, h, COMET).bottom }] }),
    [w, h],
  );
  const leftStyle = useAnimatedStyle(
    () => ({ transform: [{ translateY: beamOffsets(p.value, w, h, COMET).left }] }),
    [w, h],
  );

  return (
    <View pointerEvents="none" style={styles.root} onLayout={onLayout}>
      {/* 라임 액센트 테두리 — 빛줄기가 지나가지 않을 때도 급구 카드의 기본 테두리 */}
      <View style={styles.ring} />
      {animate ? (
        <View style={styles.clip}>
          {/* 위 변: 왼쪽 → 오른쪽 */}
          <View style={styles.hStripTop}>
            <Animated.View style={[styles.hComet, topStyle]}>
              <LinearGradient
                colors={BORDER_BEAM.colors}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 오른쪽 변: 위 → 아래 */}
          <View style={styles.vStripRight}>
            <Animated.View style={[styles.vComet, rightStyle]}>
              <LinearGradient
                colors={BORDER_BEAM.colors}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 아래 변: 오른쪽 → 왼쪽 */}
          <View style={styles.hStripBottom}>
            <Animated.View style={[styles.hComet, bottomStyle]}>
              <LinearGradient
                colors={BORDER_BEAM.colors}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 왼쪽 변: 아래 → 위 */}
          <View style={styles.vStripLeft}>
            <Animated.View style={[styles.vComet, leftStyle]}>
              <LinearGradient
                colors={BORDER_BEAM.colors}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 가운데 가리기 — 테두리 고리(2px)만 남긴다. 내용은 이 컴포넌트 뒤(위)에 그려진다 */}
          <View style={styles.mask} />
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: {
      ...StyleSheet.absoluteFill,
    },
    ring: {
      ...StyleSheet.absoluteFill,
      borderRadius: R,
      borderWidth: RIM,
      borderColor: colors.limeLine,
    },
    clip: {
      ...StyleSheet.absoluteFill,
      borderRadius: R,
      overflow: 'hidden',
    },
    hStripTop: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: DEPTH,
      overflow: 'hidden',
    },
    hStripBottom: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: DEPTH,
      overflow: 'hidden',
    },
    vStripLeft: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      width: DEPTH,
      overflow: 'hidden',
    },
    vStripRight: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      right: 0,
      width: DEPTH,
      overflow: 'hidden',
    },
    hComet: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      width: COMET,
    },
    vComet: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: COMET,
    },
    mask: {
      position: 'absolute',
      top: RIM,
      bottom: RIM,
      left: RIM,
      right: RIM,
      borderRadius: R - RIM,
      backgroundColor: colors.surface,
    },
  }),
);
