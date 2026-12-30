import React, { useCallback, useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { BEAM_COLORS, BEAM_INPUTS, BORDER_BEAM, beamCornerU, beamOffsets } from '@/domain/borderBeam';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, radius, themedStyles } from '@/theme/tokens';

/** 카드 1px 테두리 안쪽에 그려지는 라임 고리 반지름 (18 - 1 = 17) — 고리·빛줄기 모두 이 둥근 사각형을 따른다 */
const R = radius.lg - BORDER_BEAM.cardBorderPx;
/** 고리 두께 = 빛줄기 띠 두께 (2px) */
const RIM = BORDER_BEAM.rimPx;
/** 빛줄기 길이 (꼬리 포함 260px) */
const COMET = BORDER_BEAM.cometPx;
/** 모서리 원호 상자 한 변 (반지름 × 2 = 34) */
const ARC = R * 2;
/** 모서리 원호 조각 wrapper 한 변 — 고리 모서리 사각형에서 띠 두께만큼 안쪽([RIM, R]²)만 덮어 띠와 겹치지 않는다 */
const CORNER = R - RIM;

/**
 * 급구 카드 전용 보더 빔 — 라임 고리(2px) 위를 밝은 라임 빛줄기 하나가 한 바퀴(6.5초) 돈다.
 *
 * · 카드 안에 첫 자식으로(절대 배치) 넣는다 → 내용 글씨는 그 위에 그려진다.
 * · 빛줄기는 라임 고리 두께(2px)와 같은 띠 네 변 + 모서리 원호 조각에서만 그려진다.
 *   가운데를 덮는 mask 가 없으므로(카드 바탕이 비쳐도 문제없게) 빛은 고리 밖으로 절대 새지 않는다.
 * · 네 변 띠와 네 모서리 원호가 shared value p 하나를 같이 읽어 한 바퀴를 잇는다.
 * · 빛은 라임 고리를 살짝 밝히는 정도(최대 55% 알파, 밝은 라임)로 은은하게, 꼬리는 길게 번진다.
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

  // 모서리 원호 조각 — 모서리 꼭짓점의 빛줄기 색(같은 그라데이션)을 그대로 받는다
  const cornerTlStyle = useAnimatedStyle(
    () => ({ borderColor: interpolateColor(beamCornerU(p.value, w, h, 0, COMET), BEAM_INPUTS, BEAM_COLORS) }),
    [w, h],
  );
  const cornerTrStyle = useAnimatedStyle(
    () => ({ borderColor: interpolateColor(beamCornerU(p.value, w, h, 1, COMET), BEAM_INPUTS, BEAM_COLORS) }),
    [w, h],
  );
  const cornerBrStyle = useAnimatedStyle(
    () => ({ borderColor: interpolateColor(beamCornerU(p.value, w, h, 2, COMET), BEAM_INPUTS, BEAM_COLORS) }),
    [w, h],
  );
  const cornerBlStyle = useAnimatedStyle(
    () => ({ borderColor: interpolateColor(beamCornerU(p.value, w, h, 3, COMET), BEAM_INPUTS, BEAM_COLORS) }),
    [w, h],
  );

  return (
    <View pointerEvents="none" style={styles.root} onLayout={onLayout}>
      {/* 라임 액센트 고리 — 빛줄기가 지나가지 않을 때도 급구 카드의 기본 테두리 */}
      <View style={styles.ring} />
      {animate ? (
        <View style={styles.clip}>
          {/* 위 변: 왼쪽 → 오른쪽 (꼬리 왼쪽, 머리 오른쪽) */}
          <View style={styles.stripTop}>
            <Animated.View style={[styles.hComet, topStyle]}>
              <LinearGradient
                colors={BEAM_COLORS}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 오른쪽 변: 위 → 아래 (꼬리 위, 머리 아래) */}
          <View style={styles.stripRight}>
            <Animated.View style={[styles.vComet, rightStyle]}>
              <LinearGradient
                colors={BEAM_COLORS}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 아래 변: 오른쪽 → 왼쪽 — 진행 방향이 반대라 그라데이션도 뒤집는다 (머리 왼쪽) */}
          <View style={styles.stripBottom}>
            <Animated.View style={[styles.hComet, bottomStyle]}>
              <LinearGradient
                colors={BEAM_COLORS}
                start={{ x: 1, y: 0.5 }}
                end={{ x: 0, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 왼쪽 변: 아래 → 위 — 진행 방향이 반대라 그라데이션도 뒤집는다 (머리 위쪽) */}
          <View style={styles.stripLeft}>
            <Animated.View style={[styles.vComet, leftStyle]}>
              <LinearGradient
                colors={BEAM_COLORS}
                start={{ x: 0.5, y: 1 }}
                end={{ x: 0.5, y: 0 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* 모서리 원호 조각 — 2px 띠가 모서리에서 둥글게 잘리는 구간을 같은 빛으로 이어 준다 */}
          <View style={styles.cornerTl}>
            <Animated.View style={[styles.arc, styles.arcTl, cornerTlStyle]} />
          </View>
          <View style={styles.cornerTr}>
            <Animated.View style={[styles.arc, styles.arcTr, cornerTrStyle]} />
          </View>
          <View style={styles.cornerBr}>
            <Animated.View style={[styles.arc, styles.arcBr, cornerBrStyle]} />
          </View>
          <View style={styles.cornerBl}>
            <Animated.View style={[styles.arc, styles.arcBl, cornerBlStyle]} />
          </View>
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
    /** 네 변 빛줄기 띠 — 고리 두께(2px)와 같은 두께. overflow hidden 으로 둥근 모서리에서 잘린다 */
    stripTop: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: RIM,
      overflow: 'hidden',
    },
    stripBottom: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: RIM,
      overflow: 'hidden',
    },
    stripLeft: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      width: RIM,
      overflow: 'hidden',
    },
    stripRight: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      right: 0,
      width: RIM,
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
    /** 모서리 원호 조각 wrapper — 고리 모서리 사각형 안쪽([RIM, R]²)만 잘라 보여 준다 */
    cornerTl: {
      position: 'absolute',
      top: RIM,
      left: RIM,
      width: CORNER,
      height: CORNER,
      overflow: 'hidden',
    },
    cornerTr: {
      position: 'absolute',
      top: RIM,
      right: RIM,
      width: CORNER,
      height: CORNER,
      overflow: 'hidden',
    },
    cornerBr: {
      position: 'absolute',
      bottom: RIM,
      right: RIM,
      width: CORNER,
      height: CORNER,
      overflow: 'hidden',
    },
    cornerBl: {
      position: 'absolute',
      bottom: RIM,
      left: RIM,
      width: CORNER,
      height: CORNER,
      overflow: 'hidden',
    },
    /** 안쪽 원호 상자 — 고리와 같은 중심·반지름(R)의 원 테두리(두께 RIM). wrapper 가 사분원만 남긴다 */
    arc: {
      position: 'absolute',
      width: ARC,
      height: ARC,
      borderRadius: R,
      borderWidth: RIM,
      borderColor: 'transparent',
    },
    arcTl: { top: -RIM, left: -RIM },
    arcTr: { top: -RIM, right: -RIM },
    arcBr: { bottom: -RIM, right: -RIM },
    arcBl: { bottom: -RIM, left: -RIM },
  }),
);
