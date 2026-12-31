import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { orbBottomOffset, orbRise, orbSize, ORB_METRICS } from '@/domain/orbDock';
import { colors, getThemeSkin, useThemedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 하단 도크 가운데 '솟아오른 오브' (2026-12-31 대표님 확정 — `IMG_5392`)
 *
 *  · 도크 윗선 위로 12pt 솟아 있고(OV_METRICS.rise), 안에 라임 물결 두 줄이 천천히 흔들리며 숨을 쉰다.
 *  · 도크 뒤(같은 래퍼)에 절대 위치로 그린다 — 도크 알약 바깥으로 솟은 부분까지 터치가 닿게 하기 위해서다.
 *  · 스크롤로 도크가 줄면(compact) 오브도 58 → 48 로 줄어 6pt 만 솟는다.
 *  · 새 네이티브 패키지 없이(View + expo-linear-gradient + reanimated)만 쓴다 — 무료 OTA.
 *  · '동작 줄이기'(reduceMotion)면 물결·숨쉬기를 멈추고 정지 화면으로 둔다.
 */

type Tone = {
  body: [string, string, string];
  liquid: [string, string, string];
  wave: string;
  wave2: string;
  border: string;
  glare: string;
  halo: string;
};

/** 스킨 버전을 함께 받아 호출한다 — React Compiler 가 인자 없는 호출을 캐시해도 스킨이 바뀌면 다시 계산되도록 */
function toneFor(skin: string, _themeVersion: number): Tone {
  void _themeVersion;
  if (skin === 'white-lime') {
    return {
      body: ['#FBFFE9', '#EEF6D6', '#DCEFAD'],
      liquid: ['rgba(182,238,20,0)', 'rgba(182,238,20,0.45)', 'rgba(176,232,16,0.82)'],
      wave: 'rgba(78,140,0,0.72)',
      wave2: 'rgba(124,181,26,0.5)',
      border: 'rgba(54,92,0,0.34)',
      glare: 'rgba(255,255,255,0.95)',
      halo: 'rgba(182,238,20,0.20)',
    };
  }
  if (skin === 'laser') {
    return {
      body: ['#141A12', '#090C09', '#0C1408'],
      liquid: ['rgba(200,255,62,0)', 'rgba(185,255,30,0.30)', 'rgba(200,255,62,0.72)'],
      wave: 'rgba(200,255,62,0.66)',
      wave2: 'rgba(217,255,106,0.42)',
      border: 'rgba(200,255,62,0.36)',
      glare: 'rgba(255,255,255,0.8)',
      halo: 'rgba(200,255,62,0.12)',
    };
  }
  return {
    body: ['#16241B', '#0A130D', '#0B180C'],
    liquid: ['rgba(200,255,62,0)', 'rgba(168,230,48,0.4)', 'rgba(200,255,62,0.8)'],
    wave: 'rgba(200,255,62,0.62)',
    wave2: 'rgba(216,255,106,0.4)',
    border: 'rgba(200,255,62,0.36)',
    glare: 'rgba(255,255,255,0.8)',
    halo: 'rgba(200,255,62,0.12)',
  };
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function OrbDockButton({
  compactSv,
  bottomSpace,
  reduceMotion,
  hot,
  onPress,
}: {
  /** 도크 축소 진행률(0 펴짐 · 1 축소) — 도크와 같은 값을 함께 쓴다 */
  compactSv: SharedValue<number>;
  /** 도크가 화면 바닥에서 떠 있는 거리 — dockBottomSpace(insets.bottom) */
  bottomSpace: number;
  reduceMotion: boolean;
  /** 퀵 액션 메뉴가 열려 있으면 오브가 밝아진다 */
  hot: boolean;
  onPress: () => void;
}) {
  const themeVersion = useThemeVersion();
  const styles = useThemedStyles(makeStyles);
  // 스킨 버전을 인자로 넘겨 계산한다 — React Compiler 메모와 무관하게 스킨이 바뀌면 다시 칠한다
  const tone = toneFor(getThemeSkin(), themeVersion);

  // 스크롤 축소 — 오브는 58→48 로 줄고, 도크가 12pt 낮아진 만큼 함께 내려온다
  const dockDelta = orbBottomOffset(bottomSpace, true) - orbBottomOffset(bottomSpace, false);
  const sizeRatio = orbSize(true) / orbSize(false);

  // 호흡(글로우)·물결 두 줄 — 모두 transform/opacity 만 움직인다
  const breath = useSharedValue(0.7);
  const wave1 = useSharedValue(0);
  const wave2 = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(breath);
      cancelAnimation(wave1);
      cancelAnimation(wave2);
      breath.value = 0.85;
      wave1.value = 0;
      wave2.value = 0;
      return;
    }
    breath.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2300, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.55, { duration: 2300, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      false,
    );
    wave1.value = withRepeat(withTiming(1, { duration: 3600, easing: Easing.inOut(Easing.sin) }), -1, true);
    wave2.value = withRepeat(withTiming(1, { duration: 5200, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => {
      cancelAnimation(breath);
      cancelAnimation(wave1);
      cancelAnimation(wave2);
    };
  }, [reduceMotion, breath, wave1, wave2]);

  const wrapStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(compactSv.value, [0, 1], [0, dockDelta]) },
      { scale: interpolate(compactSv.value, [0, 1], [1, sizeRatio]) },
    ],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: (hot ? 1 : breath.value) as number,
    transform: [{ scale: hot ? 1.06 : 0.94 + breath.value * 0.1 }],
  }));
  const wave1Style = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(wave1.value, [0, 1], [-11, 9]) }],
  }));
  const wave2Style = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(wave2.value, [0, 1], [10, -12]) }],
  }));

  const bottom = orbBottomOffset(bottomSpace, false);

  return (
    <Animated.View style={[styles.wrap, { bottom }, wrapStyle]} pointerEvents="box-none">
      {/* 오브 둘레 호흡 글로우 */}
      <Animated.View pointerEvents="none" style={[styles.halo, { backgroundColor: tone.halo }, haloStyle]} />
      <Pressable
        testID="orb-dock-button"
        onPress={onPress}
        style={styles.press}
        accessibilityRole="button"
        accessibilityLabel={hot ? '빠른 실행 메뉴 닫기' : '빠른 실행 메뉴 열기'}
        accessibilityState={{ expanded: hot }}
        hitSlop={10}>
        {/* 구슬 몸통 — 위에서 아래로 어두운 에메랄드, 바닥은 라임 액체가 찬다 */}
        <View style={[styles.orb, { borderColor: tone.border }]}>
          <LinearGradient
            colors={tone.body}
            locations={[0, 0.58, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={tone.liquid}
            locations={[0, 0.5, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.liquid}
            pointerEvents="none"
          />
          {/* 라임 물결 두 줄 — 타원 테두리의 윗 호가 액체 표면처럼 보인다 */}
          <Animated.View pointerEvents="none" style={[styles.wave, { borderColor: tone.wave }, wave1Style]} />
          <Animated.View pointerEvents="none" style={[styles.wave2, { borderColor: tone.wave2 }, wave2Style]} />
          {/* 왼쪽 위 하이라이트 */}
          <View pointerEvents="none" style={[styles.glare, { backgroundColor: tone.glare }]} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: '50%',
      marginLeft: -ORB_METRICS.size / 2,
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
      zIndex: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    halo: {
      position: 'absolute',
      left: (ORB_METRICS.size - ORB_METRICS.haloSize) / 2,
      top: (ORB_METRICS.size - ORB_METRICS.haloSize) / 2,
      width: ORB_METRICS.haloSize,
      height: ORB_METRICS.haloSize,
      borderRadius: ORB_METRICS.haloSize / 2,
      shadowColor: colors.lime,
      shadowOpacity: 0.7,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 0 },
      elevation: 10,
    },
    press: {
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
      borderRadius: ORB_METRICS.size / 2,
    },
    orb: {
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
      borderRadius: ORB_METRICS.size / 2,
      borderWidth: 1,
      overflow: 'hidden',
      backgroundColor: '#0b140e',
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 3 },
      elevation: 8,
    },
    liquid: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: '52%',
    },
    /** 물결 호 — 오브보다 넓은 타원의 윗 호만 보이도록 왼쪽으로 밀어 둔다 */
    wave: {
      position: 'absolute',
      width: 108,
      height: 40,
      borderRadius: 54,
      borderWidth: 1.6,
      borderColor: colors.lime,
      left: -26,
      top: 22,
    },
    wave2: {
      position: 'absolute',
      width: 116,
      height: 44,
      borderRadius: 58,
      borderWidth: 1.2,
      borderColor: colors.lime,
      left: -30,
      top: 29,
    },
    glare: {
      position: 'absolute',
      left: 13,
      top: 9,
      width: 16,
      height: 8,
      borderRadius: 8,
      transform: [{ rotate: '-24deg' }],
    },
  });
