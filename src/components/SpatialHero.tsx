import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';

import { SPATIAL } from '@/theme/spatial';

/** 홈 첫 화면 히어로 — 깔끔한 아이소메트릭 3D 도면 와이어프레임 (투명 배경 PNG, 코드로 생성한 라인 아트) */
const HERO_IMAGE = require('@/assets/home/spatial-hero.png');
/** 와이어프레임 뒤에 깔리는 방사형 에메랄드-라임 대기 글로우 */
const GLOW_IMAGE = require('@/assets/home/spatial-glow.png');

/** 원본 에셋 비율 (1511 × 1142) */
const HERO_ASPECT = 1142 / 1511;

export interface SpatialDims {
  /** '17평' — 최근 스캔이 있으면 그 면적, 없으면 대표 그래픽 값 */
  pyeong: string;
  /** '3.4m' · '2.8m' · '2.1m' — 왼쪽 · 오른쪽 · 아래쪽 치수 태그 */
  widths: [string, string, string];
}

/** 모션(부유 · 호흡)은 네이티브 드라이버로 — 웹에서는 JS 드라이버 */
const NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * SpatialHero — 첫 화면 가운데 공중에 떠 있는 3D 아파트 와이어프레임
 * · 위아래로 아주 천천히 떠다니고(부유) 살짝 커졌다 작아지는 호흡 (약 5.2초 주기)
 * · 뒤쪽 글로우가 은은하게 밝아졌다 어두워진다
 * · 치수 태그(17평 · 3.4m · 2.1m · 2.8m)는 유리 칩으로 도면 가장자리에 겹쳐 놓는다
 */
export function SpatialHero({
  dims,
  motion,
  maxWidth = 600,
}: {
  dims: SpatialDims;
  motion: boolean;
  maxWidth?: number;
}) {
  const { width: winW } = useWindowDimensions();
  const w = Math.min(winW, maxWidth) - 4;
  const h = Math.round(w * HERO_ASPECT);

  const float = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!motion) {
      float.setValue(0);
      breathe.setValue(0);
      return;
    }
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, {
          toValue: 1,
          duration: 2600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: NATIVE_DRIVER,
        }),
        Animated.timing(float, {
          toValue: 0,
          duration: 2600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
    );
    const glowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration: 2200,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: 2200,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
    );
    floatLoop.start();
    glowLoop.start();
    return () => {
      floatLoop.stop();
      glowLoop.stop();
    };
  }, [motion, float, breathe]);

  const translateY = float.interpolate({ inputRange: [0, 1], outputRange: [0, -7] });
  const scale = float.interpolate({ inputRange: [0, 1], outputRange: [1, 1.018] });
  const glowOpacity = breathe.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });

  return (
    <View style={[styles.wrap, { width: w, height: h }]}>
      {/* 뒤쪽 대기 글로우 */}
      <Animated.View style={[styles.glowWrap, { opacity: glowOpacity }]} pointerEvents="none">
        <Image source={GLOW_IMAGE} style={styles.glowImage} contentFit="contain" transition={0} />
      </Animated.View>

      {/* 떠 있는 와이어프레임 */}
      <Animated.View style={{ width: w, height: h, transform: [{ translateY }, { scale }] }}>
        <Image source={HERO_IMAGE} style={styles.heroImage} contentFit="contain" transition={0} />
      </Animated.View>

      {/* 치수 태그 — 도면 가장자리에 살짝 걸친 유리 칩 */}
      <View style={[styles.tag, styles.tagPyeong]}>
        <Text style={styles.tagText}>{dims.pyeong}</Text>
      </View>
      <View style={[styles.tag, styles.tagLeft]}>
        <Text style={styles.tagText}>{dims.widths[0]}</Text>
      </View>
      <View style={[styles.tag, styles.tagRight]}>
        <Text style={styles.tagText}>{dims.widths[1]}</Text>
      </View>
      <View style={[styles.tag, styles.tagBottom]}>
        <Text style={styles.tagText}>{dims.widths[2]}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowWrap: {
    position: 'absolute',
    left: '-16%',
    right: '-16%',
    top: '-10%',
    bottom: '-14%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowImage: { width: '100%', height: '100%' },
  heroImage: { width: '100%', height: '100%' },
  tag: {
    position: 'absolute',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(11,16,13,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.24)',
  },
  tagText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '800',
    letterSpacing: 0.1,
    color: '#E2FFB4',
  },
  tagPyeong: { top: '11%', right: '11%' },
  tagLeft: { top: '47%', left: '1%' },
  tagRight: { top: '42%', right: '0%' },
  tagBottom: { bottom: '17%', left: '22%' },
});

export default SpatialHero;
