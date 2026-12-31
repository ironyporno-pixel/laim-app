import React, { useEffect } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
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

import { orbBottomOffset, orbSize, ORB_METRICS } from '@/domain/orbDock';
import { getThemeSkin, useThemedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 하단 도크 가운데 '솟아오른 오브' (2026-12-31 대표님 확정 — `IMG_5392`)
 *
 *  · 도크 윗선 위로 17pt 솟아 있고(ORB_METRICS.rise), 지름 62pt — 도크 정중앙(화면 정중앙)에
 *    수학적으로 딱 맞게 선다: 래퍼가 left:0·right:0 + alignItems:'center' 라서 어떤 화면 폭에서도
 *    orbCenterX === dockCenterX === screenCenterX (16px 왼쪽 쏠림 버그 제거 — 예전 left:'50%'+marginLeft).
 *  · 입체 액체 물결 유리 구슬: Python 정밀 셰이더로 그린 투명 PNG(assets/orb/, 384×384)를 겹친다.
 *      orb-liquid-dark/light.png — 유리 몸통 · 교차하는 물결 두 겹 · 위 창 반사 · 하단 라임 림
 *      orb-wave-front(-light).png — 앞 물결 레이어(투명)가 좌우로 천천히 출렁이며 숨을 쉰다
 *  · 새 네이티브 패키지 없이(Image + Reanimated)만 쓴다 — 무료 OTA.
 *  · '동작 줄이기'(reduceMotion)면 물결·숨쉬기를 멈추고 정지 화면으로 둔다.
 */

type Tone = {
  backdrop: string;
  shadow: string;
};

/** 스킨 버전을 함께 받아 호출한다 — React Compiler 가 인자 없는 호출을 캐시해도 스킨이 바뀌면 다시 계산되도록 */
function toneFor(skin: string, _themeVersion: number): Tone {
  void _themeVersion;
  if (skin === 'white-lime') {
    return { backdrop: '#EEF6D6', shadow: 'rgba(52,84,0,0.45)' };
  }
  if (skin === 'laser') {
    return { backdrop: '#090C08', shadow: '#000000' };
  }
  return { backdrop: '#0B140E', shadow: '#000000' };
}

/** 스킨별 입체 액체 구슬 PNG — 검은 유리(블랙·레이저) / 미색 유리(화이트 라임) */
const ORB_ART = {
  dark: {
    base: require('../../assets/orb/orb-liquid-dark.png'),
    wave: require('../../assets/orb/orb-wave-front.png'),
    halo: require('../../assets/orb/orb-halo-dark.png'),
  },
  light: {
    base: require('../../assets/orb/orb-liquid-light.png'),
    wave: require('../../assets/orb/orb-wave-front-light.png'),
    halo: require('../../assets/orb/orb-halo-light.png'),
  },
} as const;

/** 앞 물결 레이어는 구슬보다 1.5배 크게 그려 ±5pt 출렁여도 가장자리가 비지 않는다 */
const WAVE_SCALE = 1.5;
const WAVE_OVER = 0.25;

const AnimatedImage = Animated.createAnimatedComponent(Image);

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
  const skin = getThemeSkin();
  const tone = toneFor(skin, themeVersion);
  const art = skin === 'white-lime' ? ORB_ART.light : ORB_ART.dark;

  // 스크롤 축소 — 오브는 62→48 로 줄고, 도크가 낮아진 만큼 함께 내려온다
  const wrapDeltaY =
    orbBottomOffset(bottomSpace, false) +
    (ORB_METRICS.size - ORB_METRICS.miniSize) / 2 -
    orbBottomOffset(bottomSpace, true);
  const sizeRatio = orbSize(true) / orbSize(false);

  // 호흡(글로우)·물결 두 겹 — 모두 transform/opacity 만 움직인다
  const breath = useSharedValue(0.7);
  const waveA = useSharedValue(0.5);
  const waveB = useSharedValue(0.5);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(breath);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      breath.value = 0.85;
      waveA.value = 0.5;
      waveB.value = 0.5;
      return;
    }
    breath.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.5, { duration: 2400, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      false,
    );
    // 앞 물결 — 3.4초에 한 번 좌우로 천천히 밀려오고 물러난다
    waveA.value = withRepeat(withTiming(1, { duration: 3400, easing: Easing.inOut(Easing.sin) }), -1, true);
    // 뒤 물결 — 반대 위상(좌우 반전)으로 5.1초 주기로 느리게
    waveB.value = withRepeat(withTiming(1, { duration: 5100, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => {
      cancelAnimation(breath);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
    };
  }, [reduceMotion, breath, waveA, waveB]);

  const wrapStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(compactSv.value, [0, 1], [0, wrapDeltaY]) },
      { scale: interpolate(compactSv.value, [0, 1], [1, sizeRatio]) },
    ],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: (hot ? 1 : breath.value) as number,
    transform: [{ scale: hot ? 1.08 : 0.94 + breath.value * 0.10 }],
  }));
  const waveFrontStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(waveA.value, [0, 1], [-5, 5]) },
      { translateY: interpolate(waveA.value, [0, 1], [1.4, -1.4]) },
      { rotate: `${interpolate(waveA.value, [0, 1], [-1.8, 1.8])}deg` },
    ],
  }));
  const waveBackStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(waveB.value, [0, 1], [-4, 4]) },
      { translateY: interpolate(waveB.value, [0, 1], [1.0, -1.0]) },
      { scaleX: -1 },
      { rotate: `${interpolate(waveB.value, [0, 1], [1.2, -1.2])}deg` },
    ],
  }));

  const bottom = orbBottomOffset(bottomSpace, false);

  return (
    <Animated.View style={[styles.wrap, { bottom }, wrapStyle]} pointerEvents="box-none">
      {/* 오브 둘레 호흡 글로우 — 방사형 그라디언트 PNG라 가장자리로 alpha 0 까지 부드럽게 사라진다 (원판 경계 없음) */}
      <Animated.View pointerEvents="none" style={[styles.haloWrap, haloStyle]}>
        <Image source={art.halo} style={styles.halo} resizeMode="contain" pointerEvents="none" />
      </Animated.View>
      <Pressable
        testID="orb-dock-button"
        onPress={onPress}
        style={[styles.press, { backgroundColor: tone.backdrop, shadowColor: tone.shadow }]}
        accessibilityRole="button"
        accessibilityLabel={hot ? '빠른 실행 메뉴 닫기' : '빠른 실행 메뉴 열기'}
        accessibilityState={{ expanded: hot }}
        hitSlop={10}>
        {/* 입체 액체 물결 유리 구슬 — 원형 클립 안에서 PNG 두 겹이 출렁인다 */}
        <View style={[styles.orb, { backgroundColor: tone.backdrop }]}>
          <Image source={art.base} style={styles.base} resizeMode="cover" pointerEvents="none" />
          {/* 뒤 물결 — 좌우 반전해 앞 물결과 반대 위상으로 흔들린다 */}
          <AnimatedImage source={art.wave} style={[styles.wave, styles.waveBack, waveBackStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 앞 물결 — 밝은 표면선과 반투명 액체가 좌우로 출렁인다 */}
          <AnimatedImage source={art.wave} style={[styles.wave, waveFrontStyle]} resizeMode="stretch" pointerEvents="none" />
        </View>
      </Pressable>
    </Animated.View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    /** 도크와 같은 래퍼 안에서 화면 꽉 차게 좌우를 잡고 가운데 정렬 — left:'50%' 쏠림 없음 */
    wrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      zIndex: 20,
    },
    haloWrap: {
      position: 'absolute',
      top: (ORB_METRICS.size - ORB_METRICS.haloSize) / 2,
      alignSelf: 'center',
      width: ORB_METRICS.haloSize,
      height: ORB_METRICS.haloSize,
    },
    halo: {
      width: ORB_METRICS.haloSize,
      height: ORB_METRICS.haloSize,
    },
    /** 그림자는 클립 바깥(Pressable)에 — 안쪽 orb 는 원형으로 잘라 PNG 를 담는다 */
    press: {
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
      borderRadius: ORB_METRICS.size / 2,
      shadowOpacity: 0.5,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 9,
    },
    orb: {
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
      borderRadius: ORB_METRICS.size / 2,
      overflow: 'hidden',
    },
    base: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
    },
    /** 앞·뒤 물결 레이어 — 구슬보다 1.5배 큰 정사각형을 가운데 맞춰 겹친다 */
    wave: {
      position: 'absolute',
      left: -(ORB_METRICS.size * WAVE_OVER),
      top: -(ORB_METRICS.size * WAVE_OVER),
      width: ORB_METRICS.size * WAVE_SCALE,
      height: ORB_METRICS.size * WAVE_SCALE,
    },
    waveBack: {
      opacity: 0.62,
    },
  });
