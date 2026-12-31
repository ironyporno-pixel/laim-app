import React, { useEffect } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { orbBottomOffset, orbSize, ORB_METRICS } from '@/domain/orbDock';
import { getThemeSkin, useThemedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 하단 도크 가운데 '솟아오른 오브' (2026-12-31 대표님 확정 — `IMG_5392` · 1번 물결 유리 구슬)
 *
 *  · 도크 윗선 위로 17pt 솟아 있고(ORB_METRICS.rise), 지름 62pt — 도크 정중앙(화면 정중앙)에
 *    수학적으로 딱 맞게 선다: 래퍼가 left:0·right:0 + alignItems:'center' 라서 어떤 화면 폭에서도
 *    orbCenterX === dockCenterX === screenCenterX (16px 왼쪽 쏠림 버그 제거 — 예전 left:'50%'+marginLeft).
 *  · 1번 물결 유리 구슬: Python 정밀 셰이더로 그린 투명 PNG(assets/orb/, 384×384)를 겹친다.
 *      orb-liquid-dark/light.png — 유리 몸통 · 교차하는 물결 두 겹 · 위 창 반사 · 하단 라임 림
 *      orb-wave-front(-light).png — 앞·뒤 물결 레이어(투명)가 좌우로 크게 출렁이며 숨을 쉰다
 *  · 2027-01-01 대표님 확정 — 유리구슬 → `×` 변신 모션 1번:
 *      ① 평소 물결은 끝점에서 멈칫하지 않게 `Easing.inOut(Easing.sin)` + 서로 나누어떨어지지 않는
 *         비정수 주기(앞 3.7초 · 뒤 5.3초) + 미세한 위아래 호흡 + 유리 반사(빛줄기)의 은은한 이동으로
 *         끊김 없이 진짜 액체처럼 흐른다.
 *      ② hot 열림 시퀀스 — 탭 순간 구슬이 살짝 눌렸다(0.92) 스프링으로 돌아오고 →
 *         안쪽 라임 물결이 바닥으로 차분히 가라앉으며 흐려지고(translateY +16 · opacity 0.18) →
 *         유리 위를 얇은 빛줄기 하이라이트가 한 번 스쳐 지나가고(260ms) →
 *         얇고 정밀한 라임 `×` 두 선(두께 2 · 길이 20)이 ±45° 로 교차하며 scaleX 0→1 로 그려진다.
 *      ③ 닫힘 — `×` 가 먼저 접히고(140ms) 물결이 스르르 다시 차오른다(딜레이 90ms + 240ms).
 *  · 새 네이티브 패키지 없이(Image + Reanimated + expo-linear-gradient)만 쓴다 — 무료 OTA.
 *  · '동작 줄이기'(reduceMotion)면 물결·빛줄기·숨쉬기를 멈추고 상태만 즉시 바꾼다.
 */

type Tone = {
  backdrop: string;
  shadow: string;
  /** × 닫기 표식 색 — 어두운 구슬엔 밝은 라임, 밝은 구슬엔 진한 라임 */
  x: string;
  xGlow: string;
  /** × 뒤 어두운 받침 원 — 잦아든 물결 위에서도 × 가 선명하게 뜬다 */
  xDisc: string;
  xDiscBorder: string;
};

/** 스킨 버전을 함께 받아 호출한다 — React Compiler 가 인자 없는 호출을 캐시해도 스킨이 바뀌면 다시 계산되도록 */
function toneFor(skin: string, _themeVersion: number): Tone {
  void _themeVersion;
  if (skin === 'white-lime') {
    return {
      backdrop: '#EEF6D6',
      shadow: 'rgba(52,84,0,0.45)',
      x: '#365C00',
      xGlow: 'rgba(120,170,0,0.55)',
      xDisc: 'rgba(255,252,240,0.82)',
      xDiscBorder: 'rgba(54,92,0,0.35)',
    };
  }
  if (skin === 'laser') {
    return {
      backdrop: '#090C08',
      shadow: '#000000',
      x: '#C8FF3E',
      xGlow: 'rgba(200,255,62,0.9)',
      xDisc: 'rgba(4,8,5,0.5)',
      xDiscBorder: 'rgba(200,255,62,0.42)',
    };
  }
  return {
    backdrop: '#0B140E',
    shadow: '#000000',
    x: '#C8FF3E',
    xGlow: 'rgba(200,255,62,0.9)',
    xDisc: 'rgba(4,8,5,0.5)',
    xDiscBorder: 'rgba(200,255,62,0.42)',
  };
}

/** 스킨별 입체 액체 구슬 PNG — 검은 크리스탈 유리(블랙·레이저) / 밝은 크리스탈 유리(화이트 라임) */
const ORB_ART = {
  dark: {
    base: require('../../assets/orb/orb-liquid-dark.png'),
    wave: require('../../assets/orb/orb-wave-front.png'),
    back: require('../../assets/orb/orb-wave-back.png'),
    halo: require('../../assets/orb/orb-halo-dark.png'),
  },
  light: {
    base: require('../../assets/orb/orb-liquid-light.png'),
    wave: require('../../assets/orb/orb-wave-front-light.png'),
    back: require('../../assets/orb/orb-wave-back-light.png'),
    halo: require('../../assets/orb/orb-halo-light.png'),
  },
} as const;

/** 앞·뒤 물결 레이어는 구슬보다 1.5배 크게 그려 ±12pt 출렁여도 가장자리가 비지 않는다 */
const WAVE_SCALE = 1.5;
const WAVE_OVER = 0.25;

/** 물결 모션 — 앞 3.7초 · 뒤 5.3초 (나누어떨어지지 않는 비정수 주기) · 유리 빛줄기 스캔 2.1초 + 쉼 2.4초 */
const WAVE_FRONT_MS = 3700;
const WAVE_BACK_MS = 5300;
const SHEEN_SWEEP_MS = 2100;
const SHEEN_REST_MS = 2400;

/** 물결 이동 폭 (pt) — 62pt 구슬에서 한눈에 보이도록 좌우 ±12pt · 위아래 ±2.5pt · 회전 ±2.8° */
const WAVE_FRONT_X = 12;
const WAVE_FRONT_Y = 2.5;
const WAVE_FRONT_ROT = 2.8;
const WAVE_BACK_X = 11;
const WAVE_BACK_Y = 2.2;
const WAVE_BACK_ROT = 2.2;
/** 유리 빛줄기 스캔 이동 범위 (구슬 왼쪽 밖 → 오른쪽 밖) */
const SHEEN_FROM = -34;
const SHEEN_TO = 78;

/** hot 열림 시퀀스 — 탭 눌림(0.92) · 물결 가라앉음(+16 · 0.18) · 빛줄기 한 번(260ms) · × 그려짐(220ms · ±45°) */
const PRESS_SQUISH = 0.92;
const MORPH_MS = 220;
const MORPH_CLOSE_MS = 140;
const WAVE_SINK_Y = 16;
const WAVE_SINK_OPACITY = 0.18;
const FLASH_MS = 260;
const FLASH_FROM = -32;
const FLASH_TO = 70;
/** × 두 선 — 두께 2 · 길이 20 */
const X_BAR_W = 20;
const X_BAR_H = 2;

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
  /** 퀵 액션 메뉴가 열려 있으면 오브가 밝아지고 가운데가 × 닫기 버튼으로 변신한다 */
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

  // 호흡(글로우)·물결 두 겹·유리 빛줄기·× 모핑·물결 가라앉기·빛줄기 섬광·탭 눌림 — 모두 transform/opacity 만 움직인다
  const breath = useSharedValue(0.55);
  const waveA = useSharedValue(0);
  const waveB = useSharedValue(0);
  const sheen = useSharedValue(0);
  /** × 표식 (0 물결 · 1 ×) */
  const morph = useSharedValue(0);
  /** 안쪽 물결이 바닥으로 가라앉은 정도 (0 차 있음 · 1 가라앉음) */
  const sink = useSharedValue(0);
  /** 열림 때 유리 위를 한 번 스치는 빛줄기 (0 시작 전 · 1 끝) */
  const flash = useSharedValue(0);
  /** 탭 순간 구슬 눌림 (1 보통 · 0.92 눌림) */
  const squish = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(breath);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      cancelAnimation(sheen);
      breath.value = 0.85;
      waveA.value = 0.5;
      waveB.value = 0.5;
      sheen.value = 0;
      return;
    }
    breath.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.5, { duration: 2600, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      false,
    );
    // 앞 물결 — 0→1 전체를 완만한 sin 가속으로 왕복해야 ±12pt 를 온전히 쓴다
    waveA.value = 0;
    waveA.value = withRepeat(withTiming(1, { duration: WAVE_FRONT_MS, easing: Easing.inOut(Easing.sin) }), -1, true);
    // 뒤 물결 — 반대 방향(좌우 반전)으로 5.3초 주기로 더 느리게 (앞과 겹치지 않는 박자)
    waveB.value = 0;
    waveB.value = withRepeat(withTiming(1, { duration: WAVE_BACK_MS, easing: Easing.inOut(Easing.sin) }), -1, true);
    // 유리 빛줄기 스캔 — 왼쪽 밖에서 오른쪽 밖으로 은은하게 쓸고, 밖에서 쉰다 (재시작이 보이지 않는다)
    sheen.value = 0;
    sheen.value = withRepeat(
      withSequence(
        withTiming(1, { duration: SHEEN_SWEEP_MS, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: SHEEN_REST_MS }),
      ),
      -1,
      false,
    );
    return () => {
      cancelAnimation(breath);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      cancelAnimation(sheen);
    };
  }, [reduceMotion, breath, waveA, waveB, sheen]);

  // hot — ① 물결이 가라앉으며 × 가 그려지고 빛줄기가 한 번 스친다 · 닫으면 × 가 먼저 접히고 물결이 스르르 차오른다
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(morph);
      cancelAnimation(sink);
      cancelAnimation(flash);
      morph.value = hot ? 1 : 0;
      sink.value = hot ? 1 : 0;
      flash.value = 0;
      return;
    }
    if (hot) {
      morph.value = withTiming(1, { duration: MORPH_MS, easing: Easing.out(Easing.cubic) });
      sink.value = withTiming(1, { duration: MORPH_MS + 60, easing: Easing.inOut(Easing.sin) });
      cancelAnimation(flash);
      flash.value = 0;
      flash.value = withTiming(1, { duration: FLASH_MS, easing: Easing.out(Easing.cubic) });
    } else {
      morph.value = withTiming(0, { duration: MORPH_CLOSE_MS, easing: Easing.in(Easing.cubic) });
      sink.value = withDelay(90, withTiming(0, { duration: 240, easing: Easing.out(Easing.sin) }));
      cancelAnimation(flash);
      flash.value = 0;
    }
    return () => {
      cancelAnimation(morph);
      cancelAnimation(sink);
      cancelAnimation(flash);
    };
  }, [hot, reduceMotion, morph, sink, flash]);

  /** 탭 순간 구슬이 살짝 눌렸다(0.92) 스프링으로 탄성 있게 돌아온다 */
  const pressSquish = () => {
    if (reduceMotion) return;
    cancelAnimation(squish);
    squish.value = withSequence(
      withTiming(PRESS_SQUISH, { duration: 80, easing: Easing.out(Easing.quad) }),
      withSpring(1, { damping: 10, stiffness: 220, mass: 0.6 }),
    );
  };

  const wrapStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(compactSv.value, [0, 1], [0, wrapDeltaY]) },
      { scale: interpolate(compactSv.value, [0, 1], [1, sizeRatio]) },
    ],
  }));
  const orbScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: squish.value }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: (hot ? 1 : breath.value) as number,
    transform: [{ scale: hot ? 1.08 : 0.94 + breath.value * 0.10 }],
  }));
  const waveFrontStyle = useAnimatedStyle(() => ({
    opacity:
      interpolate(sink.value, [0, 1], [1, WAVE_SINK_OPACITY]) * interpolate(waveA.value, [0, 1], [0.8, 1]),
    transform: [
      { translateX: interpolate(waveA.value, [0, 1], [-WAVE_FRONT_X, WAVE_FRONT_X]) },
      { translateY: interpolate(waveA.value, [0, 1], [WAVE_FRONT_Y, -WAVE_FRONT_Y]) + sink.value * WAVE_SINK_Y },
      { rotate: `${interpolate(waveA.value, [0, 1], [-WAVE_FRONT_ROT, WAVE_FRONT_ROT])}deg` },
    ],
  }));
  const waveBackStyle = useAnimatedStyle(() => ({
    opacity:
      interpolate(sink.value, [0, 1], [1, WAVE_SINK_OPACITY]) * interpolate(waveB.value, [0, 1], [0.8, 1]),
    transform: [
      { translateX: interpolate(waveB.value, [0, 1], [WAVE_BACK_X, -WAVE_BACK_X]) },
      { translateY: interpolate(waveB.value, [0, 1], [-WAVE_BACK_Y, WAVE_BACK_Y]) + sink.value * WAVE_SINK_Y },
      { scaleX: -1 },
      { rotate: `${interpolate(waveB.value, [0, 1], [WAVE_BACK_ROT, -WAVE_BACK_ROT])}deg` },
    ],
  }));
  // 유리 표면 빛줄기 — 왼쪽 밖에서 오른쪽 밖으로 쓸고 지나간다. hot 이면 잦아든다
  const sheenStyle = useAnimatedStyle(() => ({
    opacity: (1 - sink.value * 0.9) * interpolate(sheen.value, [0, 0.12, 0.86, 1], [0, 1, 1, 0]),
    transform: [{ translateX: interpolate(sheen.value, [0, 1], [SHEEN_FROM, SHEEN_TO]) }],
  }));
  // ③ 열림 때 한 번 스치는 얇은 빛줄기 하이라이트 (260ms)
  const flashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(flash.value, [0, 0.2, 0.7, 1], [0, 1, 0.75, 0]),
    transform: [{ translateX: interpolate(flash.value, [0, 1], [FLASH_FROM, FLASH_TO]) }],
  }));
  // ④ 가운데 × — 얇은 두 선이 ±45° 로 교차하며 scaleX 0→1 로 그려진다
  const xWrapStyle = useAnimatedStyle(() => ({
    opacity: morph.value,
    transform: [{ scale: interpolate(morph.value, [0, 1], [0.82, 1]) }],
  }));
  const xBarAStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${interpolate(morph.value, [0, 1], [0, 45])}deg` },
      { scaleX: interpolate(morph.value, [0, 1], [0, 1]) },
    ],
  }));
  const xBarBStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${interpolate(morph.value, [0, 1], [0, -45])}deg` },
      { scaleX: interpolate(morph.value, [0, 1], [0, 1]) },
    ],
  }));
  const xGlowStyle = useAnimatedStyle(() => ({
    opacity: morph.value * 0.5,
    transform: [{ scale: interpolate(morph.value, [0, 1], [0.55, 1]) }],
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
        onPress={() => {
          pressSquish();
          onPress();
        }}
        style={[styles.press, { backgroundColor: tone.backdrop, shadowColor: tone.shadow }]}
        accessibilityRole="button"
        accessibilityLabel={hot ? '빠른 실행 메뉴 닫기' : '빠른 실행 메뉴 열기'}
        accessibilityState={{ expanded: hot }}
        hitSlop={10}>
        {/* 입체 액체 물결 유리 구슬 — 원형 클립 안에서 PNG 두 겹이 출렁인다 (탭 순간 살짝 눌렸다 스프링으로 복귀) */}
        <Animated.View style={[styles.orb, { backgroundColor: tone.backdrop }, orbScaleStyle]}>
          <Image source={art.base} style={styles.base} resizeMode="cover" pointerEvents="none" />
          {/* 뒤 물결 — 깊고 반투명한 에메랄드 그린 파도, 좌우 반전해 앞 물결과 반대 위상으로 흔들린다 (대표님 확정 2번) */}
          <AnimatedImage source={art.back} style={[styles.wave, waveBackStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 앞 물결 — 맑고 밝은 반투명 연라임 파도가 좌우로 크게 출렁이며 뒤 파도와 겹쳐 깊이감을 만든다 */}
          <AnimatedImage source={art.wave} style={[styles.wave, waveFrontStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 유리 표면 빛줄기 스캔 — 18° 기울어 왼쪽→오른쪽으로 쓸고 지나간다 */}
          <View pointerEvents="none" style={styles.sheenTilt}>
            <Animated.View style={[styles.sheenSweep, sheenStyle]}>
              <LinearGradient
                colors={['rgba(255,255,255,0)', 'rgba(235,255,190,0.26)', 'rgba(255,255,255,0)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
            {/* 열림 때 한 번 스치는 얇은 빛줄기 하이라이트 */}
            <Animated.View style={[styles.flashSweep, flashStyle]}>
              <LinearGradient
                colors={['rgba(255,255,255,0)', 'rgba(240,255,205,0.42)', 'rgba(255,255,255,0)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* hot — 가라앉은 물결 위로 얇고 정밀한 라임 × 두 선이 ±45° 로 그려진다 */}
          <Animated.View pointerEvents="none" style={[styles.xGlow, xGlowStyle]}>
            <Image source={art.halo} style={styles.xGlowImg} resizeMode="contain" pointerEvents="none" />
          </Animated.View>
          <Animated.View testID="orb-close-x" pointerEvents="none" style={[styles.xWrap, xWrapStyle, { backgroundColor: tone.xDisc, borderColor: tone.xDiscBorder }]}>
            <Animated.View style={[styles.xBar, { backgroundColor: tone.x, shadowColor: tone.xGlow }, xBarAStyle]} />
            <Animated.View style={[styles.xBar, { backgroundColor: tone.x, shadowColor: tone.xGlow }, xBarBStyle]} />
          </Animated.View>
        </Animated.View>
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
    /** 유리 표면 빛줄기 — 18° 기운 얇은 띠가 가로로 지나간다 */
    sheenTilt: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
      transform: [{ rotate: '18deg' }],
    },
    sheenSweep: {
      position: 'absolute',
      top: -14,
      bottom: -14,
      left: 0,
      width: 18,
    },
    /** 열림 때 한 번 스치는 빛줄기 — 더 얇고 밝은 띠 */
    flashSweep: {
      position: 'absolute',
      top: -14,
      bottom: -14,
      left: 0,
      width: 11,
    },
    /** × 닫기 표식 뒤 라임 번짐 (방사형 halo PNG 를 작게) */
    xGlow: {
      position: 'absolute',
      left: (ORB_METRICS.size - 46) / 2,
      top: (ORB_METRICS.size - 46) / 2,
      width: 46,
      height: 46,
      alignItems: 'center',
      justifyContent: 'center',
    },
    xGlowImg: {
      width: 46,
      height: 46,
    },
    /** 가운데 × — 어두운 받침 원 위에서 얇은 두 선이 ±45° 로 교차한다 */
    xWrap: {
      position: 'absolute',
      left: (ORB_METRICS.size - 34) / 2,
      top: (ORB_METRICS.size - 34) / 2,
      width: 34,
      height: 34,
      borderRadius: 99,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    /** × 두 선 — 두께 2 · 길이 20 (얇고 정밀하게) */
    xBar: {
      position: 'absolute',
      width: X_BAR_W,
      height: X_BAR_H,
      borderRadius: 1,
      shadowOpacity: 0.6,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 0 },
      elevation: 5,
    },
  });
