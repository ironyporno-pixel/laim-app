import React, { useEffect } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { orbBottomOffset, ORB_METRICS } from '@/domain/orbDock';
import { getThemeSkin, useThemedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 하단 도크 가운데 '솟아오른 오브' (2026-12-31 대표님 확정 — `IMG_5392` · 1번 물결 유리 구슬)
 *
 *  · 도크 윗선 위로 17pt 솟아 있고(ORB_METRICS.rise), 지름 62pt — 도크 정중앙(화면 정중앙)에
 *    수학적으로 딱 맞게 선다: 래퍼가 left:0·right:0 + alignItems:'center' 라서 어떤 화면 폭에서도
 *    orbCenterX === dockCenterX === screenCenterX (16px 왼쪽 쏠림 버그 제거 — 예전 left:'50%'+marginLeft).
 *  · 1번 물결 유리 구슬: Python 정밀 셰이더로 그린 투명 PNG(assets/orb/, 384×384)를 겹친다.
 *      orb-liquid-dark/light.png — 담백한 스모크 유리 몸통(얇은 림 + 안쪽 깊은 스모크, 상단 흰 반사 제거)
 *      orb-wave-front(-light).png · orb-wave-back(-light).png — 앞·뒤 물결 레이어(투명)가 출렁이며 숨을 쉰다
 *      orb-wave-stream-front/back(-light).png — 물결의 표면 마루만 떼어 낸 '물줄기' 리본(× 변신용)
 *  · 2027-01-01 대표님 확정 — 유리구슬 → `×` 변신 모션 (물결 두 줄기가 맞물려 흐르는 전환):
 *      ① 평소 물결은 끝점에서 멈칫하지 않게 `Easing.inOut(Easing.sin)` + 서로 나누어떨어지지 않는
 *         비정수 주기(앞 3.7초 · 뒤 5.3초) + 미세한 위아래 호흡만 — 주기적 빛줄기 스캔 없음.
 *      ② hot 열림 (420ms · 사인 이징): 탭 순간 구슬이 살짝 눌렸다(0.92) 스프링으로 돌아오고 →
 *         열림 순간 유리 위를 얇은 빛줄기 하나가 한 번 스친다(260ms · −32→70 · 주기 스캔 아님) →
 *         아래 액체 물결이 잦아들며, 두 물결의 표면 마루가 물줄기(앞 라임 · 뒤 깊은 라임)로 떨어져 나와
 *         서로 반대 방향(±45°)으로 부드럽게 기울며 한가운데로 모이고 가늘어진다 → 두 물줄기가 교차해 × 획이
 *         되고(뒤 물줄기는 6% 늦게 출발해 맞물려 흐른다) → 형태가 완성되면 얇고 정밀한 라임 `×`
 *         두 선(두께 2 · 길이 20)이 크로스페이드로 자연스럽게 인계한다. (과한 scale · 번짝임 없음)
 *      ③ 닫힘 (340ms) — `×` 가 먼저 잦아들고, 두 물줄기가 역순으로 풀리며 물결로 다시 차오른다.
 *  · 새 네이티브 패키지 없이(Image + Reanimated + expo-linear-gradient)만 쓴다 — 무료 OTA.
 *  · '동작 줄이기'(reduceMotion)면 물결·숨쉬기를 멈추고 상태만 즉시 바꾼다.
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

/** 스킨별 입체 액체 구슬 PNG — 검은 스모크 유리(블랙·레이저) / 밝은 유리(화이트 라임) */
const ORB_ART = {
  dark: {
    base: require('../../assets/orb/orb-liquid-dark.png'),
    wave: require('../../assets/orb/orb-wave-front.png'),
    back: require('../../assets/orb/orb-wave-back.png'),
    stream: require('../../assets/orb/orb-wave-stream-front.png'),
    streamBack: require('../../assets/orb/orb-wave-stream-back.png'),
    halo: require('../../assets/orb/orb-halo-dark.png'),
  },
  light: {
    base: require('../../assets/orb/orb-liquid-light.png'),
    wave: require('../../assets/orb/orb-wave-front-light.png'),
    back: require('../../assets/orb/orb-wave-back-light.png'),
    stream: require('../../assets/orb/orb-wave-stream-front-light.png'),
    streamBack: require('../../assets/orb/orb-wave-stream-back-light.png'),
    halo: require('../../assets/orb/orb-halo-light.png'),
  },
} as const;

/** 앞·뒤 물결 레이어는 구슬보다 1.5배 크게 그려 ±12pt 출렁여도 가장자리가 비지 않는다 */
const WAVE_SCALE = 1.5;
const WAVE_OVER = 0.25;

/** 물결 모션 — 앞 2.6초 · 뒤 3.8초 (나누어떨어지지 않는 비정수 주기)로 출렁인다 · 주기 빛줄기 스캔 없음
 *  2027-01-01 12:30 대표님: "지금보다는 이게 물결 반응하는 느낌이 났으면" — 3.7/5.3초도 1.5/2.3초도 아닌 중간(2.6/3.8초) */
const WAVE_FRONT_MS = 2600;
const WAVE_BACK_MS = 3800;

/** 물결 이동 폭 (pt) — 62pt 구슬에서 출렁임이 또렷하도록 앞 좌우 ±13 · 위아래 ±3 · 회전 ±3.2°, 뒤 ±12 · ±2.8 · ±2.6° */
const WAVE_FRONT_X = 13;
const WAVE_FRONT_Y = 3;
const WAVE_FRONT_ROT = 3.2;
const WAVE_BACK_X = 12;
const WAVE_BACK_Y = 2.8;
const WAVE_BACK_ROT = 2.6;

/** hot 물결 → × 변신 — 탭 눌림(0.92) · 열림 420ms · 닫힘 340ms (모두 사인 계열 이징) */
const PRESS_SQUISH = 0.92;
const MORPH_MS = 420;
const MORPH_CLOSE_MS = 340;
/** 물줄기가 서로 반대 방향으로 기울어 × 두 획이 되는 각도 */
const X_TILT = 45;
/** 물줄기 최종 배율 — 93pt 레이어가 약 23pt 길이의 얇은 물줄기로 가늘어진다 */
const X_RIB_SX = 0.25;
const X_RIB_SY = 0.135;
/** 물결 마루(가운데 x)가 93pt 물결 레이어 중심에서 아래로 떨어진 거리(pt) — 가운데로 모이는 보정 */
const CREST_Y = 6.4;
/** 본체 물결이 잦아드는 구간 (morph 0→1) */
const BODY_FADE_FROM = 0.04;
const BODY_FADE_TO = 0.42;
/** 물줄기 등장 · 인계 구간 */
const STREAM_IN_FROM = 0.04;
const STREAM_IN_TO = 0.26;
const STREAM_OUT_FROM = 0.7;
const STREAM_OUT_TO = 0.92;
/** 뒤 물줄이는 앞 물줄이보다 조금 늦게 출발해 맞물려 흐른다 */
const BACK_STREAM_DELAY = 0.06;
/** × 두 선 · 받침 원이 물줄기 위로 크로스페이드되는 구간 */
const X_BARS_IN_FROM = 0.62;
const X_BARS_IN_TO = 0.9;
const X_DISC_IN_FROM = 0.66;
/** 열림 때 한 번 스치는 빛줄기 (평소 주기 스캔은 없음) — 260ms · 왼쪽 밖 → 오른쪽 밖 */
const FLASH_MS = 260;
const FLASH_FROM = -32;
const FLASH_TO = 70;
/** × 두 선 — 두께 2 · 길이 20 */
const X_BAR_W = 20;
const X_BAR_H = 2;
/**
 * 유리 구슬의 흰 하이라이트 (2027-01-01 04:47 대표님 "구슬처럼 보여야지" — IMG_5418 의 흰 빛은 '아주 조금')
 *  · 가장자리 위·왼쪽 얇은 흰 림 1pt만 남긴다. 2027-01-01 12:30 대표님: 물결 위에 막대처럼 걸린 흰 직선이
 *    이상해 보인다 → 직선 두 개는 빼고, 하이라이트 알파 상향은 이 가장자리 림에만 적용(0.30→0.54 · 0.14→0.30).
 *  · 01-01 00:50 에 뺀 '흰 반사 덩어리'·'주기적 빛줄기 스캔'은 다시 넣지 않는다 — 정지한 얇은 선만.
 */
const ORB_GLINT = { rim: 0.54, rim2: 0.3 } as const;
/**
 * 구슬 입체감 (2027-01-01 12:30 대표님 "그거 좀 구슬 모양 나오게 하고") —
 *  · 위에서 아래로 사그라지는 상단 돔 광택(gloss) + 아래쪽 둥근 그늘(shade)을 원형 클립 안에 입힌다.
 *  · 직선 막대 없이 둥근 구슬임을 보여 주는 그라데이션만 (PNG 에셋 변경 없음).
 */
const ORB_SPHERE = { gloss: 0.3, glossMid: 0.08, shade: 0.32, glossLight: 0.85, glossMidLight: 0.18, shadeLight: 0.16 } as const;
/** × 로 변한 뒤에도 구슬 몸통(물결)을 얼마나 남길지 — 0이면 납작한 ×만 남는다 (04:48 "×도 유리 구슬처럼") */
const BODY_KEEP = 0.45;

const AnimatedImage = Animated.createAnimatedComponent(Image);

/** worklet 안에서도 쓰는 0~1 클램프·구간 보간·선형 혼합 */
function clamp01(v: number): number {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function ramp(v: number, a: number, b: number): number {
  'worklet';
  return clamp01((v - a) / (b - a));
}
function mix(a: number, b: number, t: number): number {
  'worklet';
  return a + (b - a) * t;
}

export function OrbDockButton({
  bottomSpace,
  reduceMotion,
  hot,
  onPress,
}: {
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
  const light = skin === 'white-lime';
  const tone = toneFor(skin, themeVersion);
  const art = skin === 'white-lime' ? ORB_ART.light : ORB_ART.dark;

  // 호흡(글로우)·물결 두 겹·물줄기 모핑·열림 빛줄기·탭 눌림 — 모두 transform/opacity 만 움직인다
  const breath = useSharedValue(0.55);
  const waveA = useSharedValue(0);
  const waveB = useSharedValue(0);
  /** 물결 → × 변신 진행률 (0 물결 · 1 ×) */
  const morph = useSharedValue(0);
  /** 열림 때 유리 위를 한 번 스치는 빛줄기 (0 시작 전 · 1 끝) */
  const flash = useSharedValue(0);
  /** 탭 순간 구슬 눌림 (1 보통 · 0.92 눌림) */
  const squish = useSharedValue(1);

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
    return () => {
      cancelAnimation(breath);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
    };
  }, [reduceMotion, breath, waveA, waveB]);

  // hot — 두 물줄기가 ±45° 로 기울며 × 가 되고, 닫으면 역순으로 물결이 다시 차오른다
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(morph);
      cancelAnimation(flash);
      morph.value = hot ? 1 : 0;
      flash.value = 0;
      return;
    }
    if (hot) {
      morph.value = withTiming(1, { duration: MORPH_MS, easing: Easing.inOut(Easing.sin) });
      cancelAnimation(flash);
      flash.value = 0;
      flash.value = withTiming(1, { duration: FLASH_MS, easing: Easing.out(Easing.cubic) });
    } else {
      morph.value = withTiming(0, { duration: MORPH_CLOSE_MS, easing: Easing.out(Easing.sin) });
      cancelAnimation(flash);
      flash.value = 0;
    }
    return () => {
      cancelAnimation(morph);
      cancelAnimation(flash);
    };
  }, [hot, reduceMotion, morph, flash]);

  /** 탭 순간 구슬이 살짝 눌렸다(0.92) 스프링으로 탄성 있게 돌아온다 */
  const pressSquish = () => {
    if (reduceMotion) return;
    cancelAnimation(squish);
    squish.value = withSequence(
      withTiming(PRESS_SQUISH, { duration: 80, easing: Easing.out(Easing.quad) }),
      withSpring(1, { damping: 10, stiffness: 220, mass: 0.6 }),
    );
  };

  const orbScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: squish.value }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: (hot ? 1 : breath.value) as number,
    transform: [{ scale: hot ? 1.08 : 0.94 + breath.value * 0.10 }],
  }));
  // 본체 물결 — morph 가 커지면 아래 액체가 잦아들며 살짝 기울어 물줄기에게 자리를 내준다
  const waveFrontStyle = useAnimatedStyle(() => {
    const m = morph.value;
    // × 상태에서도 구슬 몸통의 물결을 BODY_KEEP 만큼 남긴다 — 납작한 ×가 아니라 유리 구슬 안의 ×
    const bodyFade = 1 - (1 - BODY_KEEP) * ramp(m, BODY_FADE_FROM, BODY_FADE_TO);
    return {
      opacity: bodyFade * mix(0.8, 1, waveA.value),
      transform: [
        { translateX: mix(-WAVE_FRONT_X, WAVE_FRONT_X, waveA.value) },
        { translateY: mix(WAVE_FRONT_Y, -WAVE_FRONT_Y, waveA.value) },
        { rotate: `${mix(-WAVE_FRONT_ROT, WAVE_FRONT_ROT, waveA.value) + 10 * Math.pow(ramp(m, 0, BODY_FADE_TO), 1.3)}deg` },
      ],
    };
  });
  const waveBackStyle = useAnimatedStyle(() => {
    const m = morph.value;
    const bodyFade = 1 - (1 - BODY_KEEP) * ramp(m, BODY_FADE_FROM, BODY_FADE_TO);
    return {
      opacity: bodyFade * mix(0.8, 1, waveB.value),
      transform: [
        { translateX: mix(WAVE_BACK_X, -WAVE_BACK_X, waveB.value) },
        { translateY: mix(-WAVE_BACK_Y, WAVE_BACK_Y, waveB.value) },
        { scaleX: -1 },
        { rotate: `${mix(WAVE_BACK_ROT, -WAVE_BACK_ROT, waveB.value) - 10 * Math.pow(ramp(m, 0, BODY_FADE_TO), 1.3)}deg` },
      ],
    };
  });
  // 앞 물줄기 — 물결 마루가 떨어져 나와 +45° 로 기울며 한가운데로 모이고 가늘어진다
  const frontStreamStyle = useAnimatedStyle(() => {
    const m = morph.value;
    const p = clamp01(m);
    const amb = Math.pow(1 - p, 2.2);
    const rot = mix(-WAVE_FRONT_ROT, WAVE_FRONT_ROT, waveA.value) * amb + X_TILT * Math.pow(p, 0.72);
    const sx = mix(1, X_RIB_SX, Math.pow(p, 1.05));
    const sy = mix(1, X_RIB_SY, Math.pow(p, 0.95));
    const rad = (rot * Math.PI) / 180;
    // 마루가 회전·축소 후에도 가운데를 지나도록 — p 와 함께 가운데로 모인다
    const corr = Math.pow(p, 1.2) * CREST_Y * sy;
    const tx = mix(-WAVE_FRONT_X, WAVE_FRONT_X, waveA.value) * amb + Math.sin(rad) * corr;
    const ty = mix(WAVE_FRONT_Y, -WAVE_FRONT_Y, waveA.value) * amb - Math.cos(rad) * corr;
    const opacity =
      ramp(m, STREAM_IN_FROM, STREAM_IN_TO) * (1 - ramp(m, STREAM_OUT_FROM, STREAM_OUT_TO)) * mix(0.84, 1, waveA.value);
    return {
      opacity,
      transform: [{ translateX: tx }, { translateY: ty }, { rotate: `${rot}deg` }, { scaleX: sx }, { scaleY: sy }],
    };
  });
  // 뒤 물줄기 — 6% 늦게 출발해 앞 물줄기와 맞물려 흐르고, 반대(-45°)로 기울어 × 의 다른 획이 된다
  const backStreamStyle = useAnimatedStyle(() => {
    const m = morph.value;
    const p = ramp(m, BACK_STREAM_DELAY, 1);
    const amb = Math.pow(1 - p, 2.2);
    const rot = mix(WAVE_BACK_ROT, -WAVE_BACK_ROT, waveB.value) * amb - X_TILT * Math.pow(p, 0.72);
    const sx = mix(1, X_RIB_SX, Math.pow(p, 1.05));
    const sy = mix(1, X_RIB_SY, Math.pow(p, 0.95));
    const rad = (rot * Math.PI) / 180;
    const corr = Math.pow(p, 1.2) * CREST_Y * sy;
    const tx = mix(WAVE_BACK_X, -WAVE_BACK_X, waveB.value) * amb + Math.sin(rad) * corr;
    const ty = mix(-WAVE_BACK_Y, WAVE_BACK_Y, waveB.value) * amb - Math.cos(rad) * corr;
    const opacity =
      ramp(m, STREAM_IN_FROM, STREAM_IN_TO) * (1 - ramp(m, STREAM_OUT_FROM, STREAM_OUT_TO)) * mix(0.84, 1, waveB.value);
    return {
      opacity,
      transform: [
        { translateX: tx },
        { translateY: ty },
        { rotate: `${rot}deg` },
        { scaleX: -sx },
        { scaleY: sy },
      ],
    };
  });
  // 열림 때 한 번 스치는 얇은 빛줄기 하이라이트 (260ms · 주기 스캔 없음)
  const flashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(flash.value, [0, 0.2, 0.7, 1], [0, 1, 0.75, 0]),
    transform: [{ translateX: interpolate(flash.value, [0, 1], [FLASH_FROM, FLASH_TO]) }],
  }));
  // 가운데 × — 물줄기가 만든 형태 위로 얇은 두 선이 크로스페이드로 인계한다 (±45° 고정)
  const xWrapStyle = useAnimatedStyle(() => {
    const m = morph.value;
    const barsIn = ramp(m, X_BARS_IN_FROM, X_BARS_IN_TO);
    return {
      opacity: ramp(m, X_DISC_IN_FROM, 1),
      transform: [{ scale: mix(0.9, 1, barsIn) }],
    };
  });
  const xBarAStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: '45deg' }, { scaleX: mix(0.8, 1, ramp(morph.value, X_BARS_IN_FROM, X_BARS_IN_TO)) }],
  }));
  const xBarBStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: '-45deg' }, { scaleX: mix(0.8, 1, ramp(morph.value, X_BARS_IN_FROM, X_BARS_IN_TO)) }],
  }));
  const xGlowStyle = useAnimatedStyle(() => {
    const barsIn = ramp(morph.value, X_BARS_IN_FROM, X_BARS_IN_TO);
    return {
      opacity: barsIn * 0.5,
      transform: [{ scale: mix(0.55, 1, barsIn) }],
    };
  });

  const bottom = orbBottomOffset(bottomSpace, false);

  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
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
        {/* 담백한 스모크 유리 구슬 — 원형 클립 안에서 PNG 두 겹이 출렁이고, 누르면 물줄기 두 개가 × 로 맞물린다 */}
        <Animated.View style={[styles.orb, { backgroundColor: tone.backdrop }, orbScaleStyle]}>
          <Image source={art.base} style={styles.base} resizeMode="cover" pointerEvents="none" />
          {/* 뒤 물결 — 한 톤 깊은 반투명 라임 파도, 좌우 반전해 앞 물결과 반대 위상으로 흔들린다 */}
          <AnimatedImage source={art.back} style={[styles.wave, waveBackStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 앞 물결 — 맑고 밝은 반투명 클리어 라임 파도가 좌우로 크게 출렁이며 뒤 파도와 겹쳐 깊이감을 만든다 */}
          <AnimatedImage source={art.wave} style={[styles.wave, waveFrontStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 뒤 물줄기 — 물결 마루가 떨어져 나와 −45° 로 기울며 × 의 한 획이 된다 */}
          <AnimatedImage source={art.streamBack} style={[styles.wave, backStreamStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 앞 물줄기 — +45° 로 기울며 뒤 물줄기와 한가운데에서 맞물려 × 가 된다 */}
          <AnimatedImage source={art.stream} style={[styles.wave, frontStreamStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 구슬 입체감 — 상단 돔 광택(위→아래로 사그라짐) + 아래쪽 둥근 그늘 (물결 위 직선 막대 없음) */}
          <LinearGradient
            pointerEvents="none"
            colors={
              light
                ? [`rgba(255,255,255,${ORB_SPHERE.glossLight})`, `rgba(255,255,255,${ORB_SPHERE.glossMidLight})`, 'rgba(255,255,255,0)']
                : [`rgba(255,255,255,${ORB_SPHERE.gloss})`, `rgba(255,255,255,${ORB_SPHERE.glossMid})`, 'rgba(255,255,255,0)']
            }
            locations={[0, 0.34, 0.64]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            pointerEvents="none"
            colors={
              light
                ? ['rgba(74,92,0,0)', `rgba(74,92,0,${ORB_SPHERE.shadeLight})`]
                : ['rgba(0,0,0,0)', `rgba(0,0,0,${ORB_SPHERE.shade})`]
            }
            locations={[0.52, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          {/* 가장자리 위·왼쪽 얇은 흰 림 — 유리 구슬 테두리 빛 (정지 · × 상태에서도 그대로) */}
          <View pointerEvents="none" style={styles.glintRim} />
          {/* 열림 때 한 번 스치는 빛줄기 — 18° 기운 얇은 띠가 왼쪽에서 오른쪽으로 지나간다 (주기 스캔 없음) */}
          <View pointerEvents="none" style={styles.flashTilt}>
            <Animated.View style={[styles.flashSweep, flashStyle]}>
              <LinearGradient
                colors={['rgba(255,255,255,0)', 'rgba(240,255,205,0.42)', 'rgba(255,255,255,0)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
          {/* hot — 물줄기가 만든 × 위로 얇고 정밀한 라임 × 두 선이 자연스럽게 인계한다 */}
          <Animated.View pointerEvents="none" style={[styles.xGlow, xGlowStyle]}>
            <Image source={art.halo} style={styles.xGlowImg} resizeMode="contain" pointerEvents="none" />
          </Animated.View>
          <Animated.View testID="orb-close-x" pointerEvents="none" style={[styles.xWrap, xWrapStyle, { backgroundColor: tone.xDisc, borderColor: tone.xDiscBorder }]}>
            <Animated.View style={[styles.xBar, { backgroundColor: tone.x, shadowColor: tone.xGlow }, xBarAStyle]} />
            <Animated.View style={[styles.xBar, { backgroundColor: tone.x, shadowColor: tone.xGlow }, xBarBStyle]} />
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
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
    /** 앞·뒤 물결·물줄기 레이어 — 구슬보다 1.5배 큰 정사각형을 가운데 맞춰 겹친다 */
    wave: {
      position: 'absolute',
      left: -(ORB_METRICS.size * WAVE_OVER),
      top: -(ORB_METRICS.size * WAVE_OVER),
      width: ORB_METRICS.size * WAVE_SCALE,
      height: ORB_METRICS.size * WAVE_SCALE,
    },
    /** 가장자리 위·왼쪽에 가늘게 걸린 흰 림 (정지 — 2027-01-01 12:30 알파 상향) */
    glintRim: {
      position: 'absolute',
      left: 1.5,
      top: 1.5,
      width: ORB_METRICS.size - 3,
      height: ORB_METRICS.size - 3,
      borderRadius: (ORB_METRICS.size - 3) / 2,
      borderWidth: 1,
      borderColor: 'transparent',
      borderTopColor: `rgba(255,255,255,${ORB_GLINT.rim})`,
      borderLeftColor: `rgba(255,255,255,${ORB_GLINT.rim2})`,
    },
    /** 열림 빛줄기 — 18° 기운 얇은 띠가 가로로 한 번 지나간다 */
    flashTilt: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: ORB_METRICS.size,
      height: ORB_METRICS.size,
      transform: [{ rotate: '18deg' }],
    },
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
