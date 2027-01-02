import React, { useEffect, useRef } from 'react';
import { Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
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
 *      orb-liquid-dark/light.png — 담백한 스모크 유리 몸통(안쪽 깊은 스모크)
 *      orb-glass-back(-light).png — 물결 '뒤' 유리 볼륨: 안쪽 아래 깊이 그늘 · 안쪽 벽 두께 · 위좌측 산란광
 *      orb-wave-front/back(-light).png — 앞·뒤 물결 레이어(투명)가 출렁이며 숨을 쉰다
 *      orb-wave-stream-front/back(-light).png — 물결의 표면 마루만 떼어 낸 '물줄기' 리본(× 변신용)
 *      orb-glass-front(-light).png — 물결 '앞' 굴절 베젤: 두께 있는 유리 벽 · 프레넬 림(상/하/좌/우 각도 반사)
 *                                    · 안쪽 베젤 반사선 · 아래 라임 굴절 초승달 · 상단 좌측 곡면 유리 광택
 *  · 2027-01-01 대표님 확정 — 유리구슬 → `×` 변신 모션 (물결 두 줄기가 맞물려 흐르는 전환):
 *      ① 평소 물결은 끝점에서 멈칫하지 않게 `Easing.inOut(Easing.sin)` + 서로 나누어떨어지지 않는
 *         비정수 주기(앞 2.6초 · 뒤 3.8초) + 미세한 위아래 호흡만 — 주기적 빛줄기 스캔 없음.
 *      ② hot 열림 — 단일 사인 곡선 대신 **탄성 스프링 + 엇박자**:
 *         · 첫 획(`morphA`, 앞 물줄기 → +45° × 획)이 `withSpring` 으로 먼저 감기고,
 *           두 번째 획(`morphB`, 뒤 물줄기 → −45° × 획)이 `withDelay(60ms)` 뒤 따라 감긴다.
 *         · 두 스프링 모두 살짝 넘쳤다(≈14% 오버슈트) 안착해 획 각도가 ±45° 를 살짝 지나 되돌아오는 여운.
 *         · 아래 액체 물결은 열릴 때 잦아들며 미세하게 가라앉고(`opacity` · `translateY` 2.4pt),
 *           닫힐 때 역순 엇박자 스프링(두 번째 획 먼저 → 60ms 뒤 첫 획)으로 다시 차오른다.
 *      ③ 구슬 본체 탄성 — 누르는 순간 가로로 살짝 퍼지고(1.055) 세로로 쫀득하게 눌렸다(0.90)가
 *         스프링으로 넘쳐(≈1.05) 안착하는 squash & stretch (`scaleX`/`scaleY`).
 *      ④ 닫힘 — `×` 두 획이 역순 엇박자로 풀리고, `×` 받침·선은 각 획을 따라 차례로 잦아든다.
 *  · 살아 있는 느낌 (2027-01-01 대표님 — Siri 구슬 화면 녹화 `tmp/rec_1345`):
 *      - 평소에도 유리 림·곡면 광원이 은은하게 숨을 쉰다 — 약 3.6초 주기로 opacity 0.72↔1.0 ·
 *        미세 scale 0.99↔1.015 (번쩍임·대각선 빛줄기 금지).
 *      - 누르거나 열고 닫을 때 물결이 살짝 크게 출렁인다 — 스프링이 0 을 지나며 ±로 감쇠 진동
 *        (앞뒤 물결 좌우 ±4pt · 회전 ±7°/∓5.5° · 위아래 살짝 튀어 오름).
 *      - 누르면 `expo-haptics` 로 한 번 쫄깃한 진동(열림 Medium · 닫힘 Light), try/catch 로 안전하게.
 *  · 새 네이티브 패키지 없이(Image + Reanimated + expo-haptics — 이미 빌드에 있음)만 쓴다 — 무료 OTA.
 *  · '동작 줄이기'(reduceMotion)면 물결·숨쉬기·출렁임을 멈추고 상태만 즉시 바꾼다.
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
      backdrop: '#EDF1F4',
      shadow: 'rgba(46,56,65,0.32)',
      // 2027-01-02 재설계 — 라이트에서 라임은 오브 액체에만. × 표식은 중성 잉크
      x: '#2E3841',
      xGlow: 'rgba(46,56,65,0.22)',
      xDisc: 'rgba(255,255,255,0.90)',
      xDiscBorder: 'rgba(46,56,65,0.20)',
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
    glassBack: require('../../assets/orb/orb-glass-back-dark.png'),
    wave: require('../../assets/orb/orb-wave-front.png'),
    back: require('../../assets/orb/orb-wave-back.png'),
    stream: require('../../assets/orb/orb-wave-stream-front.png'),
    streamBack: require('../../assets/orb/orb-wave-stream-back.png'),
    glassFront: require('../../assets/orb/orb-glass-front-dark.png'),
    halo: require('../../assets/orb/orb-halo-dark.png'),
  },
  light: {
    base: require('../../assets/orb/orb-liquid-light.png'),
    glassBack: require('../../assets/orb/orb-glass-back-light.png'),
    wave: require('../../assets/orb/orb-wave-front-light.png'),
    back: require('../../assets/orb/orb-wave-back-light.png'),
    stream: require('../../assets/orb/orb-wave-stream-front-light.png'),
    streamBack: require('../../assets/orb/orb-wave-stream-back-light.png'),
    glassFront: require('../../assets/orb/orb-glass-front-light.png'),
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
/** 열림·닫힘 때 물결이 잠시 가라앉는 미세 높이(pt) — opacity 와 함께 아래로 살짝 내려간다 */
const WAVE_SETTLE_Y = 2.4;

/**
 * × 변신 스프링 (2027-01-01 대표님 1번 — "그 오브에서 X로 변환되는 방식이나 이런 게 좀 사람 움직이는 느낌이 나야")
 *  · 두 획이 동시에 똑같이 도는 사인 곡선 대신, 스프링 + 60ms 엇박자.
 *  · damping 14 · stiffness 200 · mass 0.9 → 감쇠비 ≈ 0.52, 오버슈트 ≈ 14% (살짝 넘겼다 안착하는 여운).
 */
const STROKE_SPRING = { damping: 14, stiffness: 200, mass: 0.9 } as const;
/** 첫 획이 시작하고 두 번째 획이 따라붙는 시간(ms) — 열림은 A→B, 닫힘은 역순 B→A */
const STROKE_STAGGER_MS = 60;
/** 스프링 오버슈트를 각도·길이에 반영할 때의 상한 — ±45° 가 잠깐 ≈50° 까지 넘겼다 돌아온다 */
const STROKE_OVER_MAX = 1.18;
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
/** × 두 선 · 받침 원이 물줄기 위로 크로스페이드되는 구간 */
const X_BARS_IN_FROM = 0.62;
const X_BARS_IN_TO = 0.9;
const X_DISC_IN_FROM = 0.66;
/** × 두 선 — 두께 2 · 길이 20 */
const X_BAR_W = 20;
const X_BAR_H = 2;
/**
 * 구슬 본체 탄성 (2027-01-01 — "사람 움직이는 느낌")
 *  · 누르는 순간 가로로 살짝 퍼지고(1.055) 세로로 쫀득하게 눌렸다(0.90)가
 *    스프링으로 넘쳐(≈1.05) 안착하는 squash & stretch — 과하지 않게 80ms 눌림 + 한 번의 넘침.
 */
const PRESS_SQUISH_X = 1.055;
const PRESS_SQUISH_Y = 0.9;
const PRESS_MS = 80;
const PRESS_SPRING = { damping: 7.5, stiffness: 240, mass: 0.65 } as const;
/** × 로 변한 뒤에도 구슬 몸통(물결)을 얼마나 남길지 — 0이면 납작한 ×만 남는다 (04:48 "×도 유리 구슬처럼") */
const BODY_KEEP = 0.45;
/** hot 상태에서 유리 베젤·광택이 부드럽게 차분해지는 정도 — 구슬 몸통은 그대로, 빛만 살짝 가라앉는다 */
const GLASS_CALM = 0.84;
/**
 * 유리 림·곡면 광원의 숨쉬기 (2027-01-01 대표님 — Siri 구슬처럼 살아 있게)
 *  · 0.72 → 1.0 → 0.72 한 숨이 약 3.6초(3.2~4.2초) · scale 0.99 ↔ 1.015 — 아주 은은하게.
 */
const GLASS_BREATH_MS = 1800;
const GLASS_BREATH_CYCLE_MS = GLASS_BREATH_MS * 2;
const GLASS_BREATH_MIN = 0.72;
const GLASS_BREATH_SCALE = 0.025;
/** reduceMotion 정지 상태의 숨 값 — opacity 0.958 · scale 1.011 에서 멈춘다 */
const GLASS_BREATH_STILL = 0.85;
/**
 * 물결 출렁임(slosh) — 누르거나 hot 이 바뀔 때 잔잔한 호흡보다 살짝 크게 한 번 출렁이고 잦아든다.
 *  · 스프링(damping 6.5 · stiffness 170 · mass 0.8)이 0 을 지나 반대로 넘겼다 돌아오며 1~2회 감쇠 진동.
 */
const SLOSH_SPRING = { damping: 6.5, stiffness: 170, mass: 0.8 } as const;
const SLOSH_MS = 90;
const WAVE_SLOSH_ROT = 7;
const WAVE_SLOSH_BACK_ROT = 5.5;
const WAVE_SLOSH_X = 4;
const WAVE_SLOSH_Y = 3.2;
/** 닫힘 출렁임은 열림보다 조금 잔잔하게 (스르르 가라앉도록) */
const SLOSH_CLOSE = 0.62;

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
/** 위 끝을 풀어 둔 구간 보간 — 스프링 오버슈트가 scale·길이에 여운으로 남도록 (아래 끝만 0 으로 자른다) */
function rise(v: number, a: number, b: number): number {
  'worklet';
  const t = (v - a) / (b - a);
  return t < 0 ? 0 : t;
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
  const tone = toneFor(skin, themeVersion);
  const art = skin === 'white-lime' ? ORB_ART.light : ORB_ART.dark;

  // 호흡(글로우)·물결 두 겹·두 획 스프링·탭 눌림 — 모두 transform/opacity 만 움직인다
  const breath = useSharedValue(0.55);
  const waveA = useSharedValue(0);
  const waveB = useSharedValue(0);
  /** 첫 번째 획(앞 물줄기 +45°) 진행률 — 0 물결 · 1 × */
  const morphA = useSharedValue(0);
  /** 두 번째 획(뒤 물줄기 −45°) 진행률 — 열림 때 60ms 늦게 따라붙는다 */
  const morphB = useSharedValue(0);
  /** 구슬 본체 탄성 — 누르면 가로로 퍼지고(scaleX) 세로로 눌린다(scaleY) */
  const squishX = useSharedValue(1);
  const squishY = useSharedValue(1);
  /** 유리 림·곡면 광원의 숨쉬기 (0 → 1 → 0, 약 3.6초) */
  const glassBreath = useSharedValue(0.85);
  /** 물결 출렁임 — 0 에서 쫀득하게 부풀었다가 스프링으로 감쇠 진동하며 0 으로 잦아든다 */
  const slosh = useSharedValue(0);
  /** 직전 hot — 첫 마운트(null)는 hot=true 면 열림 스프링으로, hot=false 면 0→0(무동작)으로 흐른다.
   *  메뉴(Modal)가 새로 띄우는 OrbDockButton 은 hot=true 로 마운트되므로 × 변신이 그대로 보여야 한다. */
  const prevHot = useRef<boolean | null>(null);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(breath);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      cancelAnimation(glassBreath);
      cancelAnimation(slosh);
      breath.value = 0.85;
      waveA.value = 0.5;
      waveB.value = 0.5;
      glassBreath.value = GLASS_BREATH_STILL;
      slosh.value = 0;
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
    // 뒤 물결 — 반대 방향(좌우 반전)으로 3.8초 주기로 더 느리게 (앞과 겹치지 않는 박자)
    waveB.value = 0;
    waveB.value = withRepeat(withTiming(1, { duration: WAVE_BACK_MS, easing: Easing.inOut(Easing.sin) }), -1, true);
    // 유리 림·곡면 광원 숨쉬기 — 호흡(2.6초)과 다른 박자(3.6초)라 기계적으로 맞물리지 않는다
    glassBreath.value = 0;
    glassBreath.value = withRepeat(
      withSequence(
        withTiming(1, { duration: GLASS_BREATH_MS, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: GLASS_BREATH_MS, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      false,
    );
    return () => {
      cancelAnimation(breath);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      cancelAnimation(glassBreath);
    };
  }, [reduceMotion, breath, waveA, waveB, glassBreath, slosh]);

  /** 탭·열림 때 물결이 살짝 크게 출렁였다가 스프링으로 감쇠 진동하며 잦아든다 (reduceMotion 이면 안 움직인다) */
  const sloshWaves = (strength: number) => {
    if (reduceMotion) return;
    cancelAnimation(slosh);
    slosh.value = withSequence(
      withTiming(strength, { duration: SLOSH_MS, easing: Easing.out(Easing.quad) }),
      withSpring(0, SLOSH_SPRING),
    );
  };

  /** 누를 때 한 번 쫀득한 진동 — 열림(또는 닫힘 버튼) Medium · 닫힘 Light, 웹에서는 건너뛰고 실패해도 조용히 지나간다 */
  const tapHaptic = () => {
    if (Platform.OS === 'web') return;
    try {
      const style = hot ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium;
      Haptics.impactAsync(style).catch(() => {});
    } catch {
      // 진동을 지원하지 않는 기기에서도 오브는 그대로 동작한다
    }
  };

  // hot — 탄성 스프링 + 엇박자: 열림은 첫 획 먼저 → 60ms 뒤 두 번째 획, 닫힘은 역순으로 물결이 다시 차오른다
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(morphA);
      cancelAnimation(morphB);
      cancelAnimation(squishX);
      cancelAnimation(squishY);
      morphA.value = hot ? 1 : 0;
      morphB.value = hot ? 1 : 0;
      squishX.value = 1;
      squishY.value = 1;
      prevHot.current = hot;
      return;
    }
    const first = prevHot.current === null;
    const changed = prevHot.current !== hot;
    prevHot.current = hot;
    if (!changed) return;
    // 도크 오브의 첫 렌더(hot=false)는 가만히 — 메뉴 오브는 hot=true 로 새로 떠서 열림 스프링을 탄다
    if (first && !hot) return;
    if (hot) {
      morphA.value = withSpring(1, STROKE_SPRING);
      morphB.value = withDelay(STROKE_STAGGER_MS, withSpring(1, STROKE_SPRING));
      sloshWaves(1);
    } else {
      morphB.value = withSpring(0, STROKE_SPRING);
      morphA.value = withDelay(STROKE_STAGGER_MS, withSpring(0, STROKE_SPRING));
      sloshWaves(SLOSH_CLOSE);
    }
    return () => {
      cancelAnimation(morphA);
      cancelAnimation(morphB);
    };
  }, [hot, reduceMotion, morphA, morphB, squishX, squishY]);

  /** 탭 순간 구슬이 살짝 퍼지며 눌렸다(가로 1.055 · 세로 0.90) 스프링으로 탄성 있게 돌아온다 */
  const pressSquish = () => {
    if (reduceMotion) return;
    cancelAnimation(squishX);
    cancelAnimation(squishY);
    squishX.value = withSequence(
      withTiming(PRESS_SQUISH_X, { duration: PRESS_MS, easing: Easing.out(Easing.quad) }),
      withSpring(1, PRESS_SPRING),
    );
    squishY.value = withSequence(
      withTiming(PRESS_SQUISH_Y, { duration: PRESS_MS, easing: Easing.out(Easing.quad) }),
      withSpring(1, PRESS_SPRING),
    );
  };

  const orbScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: squishX.value }, { scaleY: squishY.value }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: (hot ? 1 : breath.value) as number,
    transform: [{ scale: hot ? 1.08 : 0.94 + breath.value * 0.10 }],
  }));
  // 유리 베젤 — 평소엔 은은하게 숨을 쉬고(opacity 0.72↔1.0 · scale 0.99↔1.015), × 로 변하면 빛만 살짝 차분해진다
  const glassStyle = useAnimatedStyle(() => {
    const b = glassBreath.value;
    const calm = ramp(clamp01(morphB.value), BODY_FADE_FROM, BODY_FADE_TO);
    return {
      opacity: mix(GLASS_BREATH_MIN, 1, b) * mix(1, GLASS_CALM, calm),
      transform: [{ scale: 0.99 + b * GLASS_BREATH_SCALE }],
    };
  });
  // 본체 물결 — 열릴 때 잦아들며 미세하게 가라앉고(translateY), 닫히면 스프링으로 다시 차오른다
  // 누르면 출렁임(slosh)이 좌우·회전·위아래로 살짝 크게 흔들렸다 스프링으로 잦아든다
  const waveFrontStyle = useAnimatedStyle(() => {
    const m = morphA.value;
    // × 상태에서도 구슬 몸통의 물결을 BODY_KEEP 만큼 남긴다 — 납작한 ×가 아니라 유리 구슬 안의 ×
    const bodyFade = 1 - (1 - BODY_KEEP) * ramp(m, BODY_FADE_FROM, BODY_FADE_TO);
    const settle = ramp(m, BODY_FADE_FROM, BODY_FADE_TO);
    const sl = slosh.value;
    return {
      opacity: bodyFade * mix(0.8, 1, waveA.value),
      transform: [
        { translateX: mix(-WAVE_FRONT_X, WAVE_FRONT_X, waveA.value) + sl * WAVE_SLOSH_X },
        { translateY: mix(WAVE_FRONT_Y, -WAVE_FRONT_Y, waveA.value) + WAVE_SETTLE_Y * settle + sl * WAVE_SLOSH_Y },
        { rotate: `${mix(-WAVE_FRONT_ROT, WAVE_FRONT_ROT, waveA.value) + 10 * Math.pow(settle, 1.3) + sl * WAVE_SLOSH_ROT}deg` },
      ],
    };
  });
  const waveBackStyle = useAnimatedStyle(() => {
    const m = morphB.value;
    const bodyFade = 1 - (1 - BODY_KEEP) * ramp(m, BODY_FADE_FROM, BODY_FADE_TO);
    const settle = ramp(m, BODY_FADE_FROM, BODY_FADE_TO);
    const sl = slosh.value;
    return {
      opacity: bodyFade * mix(0.8, 1, waveB.value),
      transform: [
        { translateX: mix(WAVE_BACK_X, -WAVE_BACK_X, waveB.value) - sl * WAVE_SLOSH_X },
        { translateY: mix(-WAVE_BACK_Y, WAVE_BACK_Y, waveB.value) + WAVE_SETTLE_Y * settle + sl * WAVE_SLOSH_Y },
        { scaleX: -1 },
        { rotate: `${mix(WAVE_BACK_ROT, -WAVE_BACK_ROT, waveB.value) - 10 * Math.pow(settle, 1.3) - sl * WAVE_SLOSH_BACK_ROT}deg` },
      ],
    };
  });
  // 앞 물줄기 — 첫 획. 물결 마루가 떨어져 나와 +45° 로 기울며 한가운데로 모이고 가늘어진다 (스프링 오버슈트 = 수학 여운)
  const frontStreamStyle = useAnimatedStyle(() => {
    const raw = morphA.value;
    const p = clamp01(raw);
    const pe = Math.max(0, Math.min(raw, STROKE_OVER_MAX));
    const amb = Math.pow(1 - p, 2.2);
    const rot = mix(-WAVE_FRONT_ROT, WAVE_FRONT_ROT, waveA.value) * amb + X_TILT * Math.pow(pe, 0.72);
    const sx = mix(1, X_RIB_SX, Math.pow(p, 1.05));
    const sy = mix(1, X_RIB_SY, Math.pow(p, 0.95));
    const rad = (rot * Math.PI) / 180;
    // 마루가 회전·축소 후에도 가운데를 지나도록 — p 와 함께 가운데로 모인다
    const corr = Math.pow(p, 1.2) * CREST_Y * sy;
    const tx = mix(-WAVE_FRONT_X, WAVE_FRONT_X, waveA.value) * amb + Math.sin(rad) * corr;
    const ty = mix(WAVE_FRONT_Y, -WAVE_FRONT_Y, waveA.value) * amb - Math.cos(rad) * corr;
    const opacity =
      ramp(p, STREAM_IN_FROM, STREAM_IN_TO) * (1 - ramp(p, STREAM_OUT_FROM, STREAM_OUT_TO)) * mix(0.84, 1, waveA.value);
    return {
      opacity,
      transform: [{ translateX: tx }, { translateY: ty }, { rotate: `${rot}deg` }, { scaleX: sx }, { scaleY: sy }],
    };
  });
  // 뒤 물줄기 — 두 번째 획. 첫 획보다 60ms 늦게 출발해 맞물려 흐르고, 반대(−45°)로 기울어 × 의 다른 획이 된다
  const backStreamStyle = useAnimatedStyle(() => {
    const raw = morphB.value;
    const p = clamp01(raw);
    const pe = Math.max(0, Math.min(raw, STROKE_OVER_MAX));
    const amb = Math.pow(1 - p, 2.2);
    const rot = mix(WAVE_BACK_ROT, -WAVE_BACK_ROT, waveB.value) * amb - X_TILT * Math.pow(pe, 0.72);
    const sx = mix(1, X_RIB_SX, Math.pow(p, 1.05));
    const sy = mix(1, X_RIB_SY, Math.pow(p, 0.95));
    const rad = (rot * Math.PI) / 180;
    const corr = Math.pow(p, 1.2) * CREST_Y * sy;
    const tx = mix(WAVE_BACK_X, -WAVE_BACK_X, waveB.value) * amb + Math.sin(rad) * corr;
    const ty = mix(-WAVE_BACK_Y, WAVE_BACK_Y, waveB.value) * amb - Math.cos(rad) * corr;
    const opacity =
      ramp(p, STREAM_IN_FROM, STREAM_IN_TO) * (1 - ramp(p, STREAM_OUT_FROM, STREAM_OUT_TO)) * mix(0.84, 1, waveB.value);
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
  // 가운데 × 받침 원 — 두 번째 획이 도착할 때 맞춰 늦게 떠오른다
  const xDiscStyle = useAnimatedStyle(() => {
    const m = clamp01(morphB.value);
    const barsIn = Math.min(rise(morphB.value, X_BARS_IN_FROM, X_BARS_IN_TO), STROKE_OVER_MAX);
    return {
      opacity: ramp(m, X_DISC_IN_FROM, 1),
      transform: [{ scale: mix(0.9, 1, barsIn) }],
    };
  });
  // × 두 선 — 각자 자기 획의 스프링을 따라 차례로 펴지며 안착한다 (±45° 고정)
  const xBarAStyle = useAnimatedStyle(() => {
    const raw = morphA.value;
    const barsIn = Math.min(rise(raw, X_BARS_IN_FROM, X_BARS_IN_TO), STROKE_OVER_MAX);
    return {
      opacity: ramp(clamp01(raw), X_BARS_IN_FROM, X_BARS_IN_TO),
      transform: [{ rotate: '45deg' }, { scaleX: mix(0.78, 1, barsIn) }],
    };
  });
  const xBarBStyle = useAnimatedStyle(() => {
    const raw = morphB.value;
    const barsIn = Math.min(rise(raw, X_BARS_IN_FROM, X_BARS_IN_TO), STROKE_OVER_MAX);
    return {
      opacity: ramp(clamp01(raw), X_BARS_IN_FROM, X_BARS_IN_TO),
      transform: [{ rotate: '-45deg' }, { scaleX: mix(0.78, 1, barsIn) }],
    };
  });
  const xGlowStyle = useAnimatedStyle(() => {
    const barsIn = ramp(clamp01(morphB.value), X_BARS_IN_FROM, X_BARS_IN_TO);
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
        onPressIn={() => {
          pressSquish();
          sloshWaves(1);
          tapHaptic();
        }}
        onPress={onPress}
        style={[styles.press, { backgroundColor: tone.backdrop, shadowColor: tone.shadow }]}
        accessibilityRole="button"
        accessibilityLabel={hot ? '빠른 실행 메뉴 닫기' : '빠른 실행 메뉴 열기'}
        accessibilityState={{ expanded: hot }}
        hitSlop={10}>
        {/* 담백한 스모크 유리 구슬 — 원형 클립 안에서 유리 베젤·물결이 겹치고, 누르면 두 획이 엇박자 스프링으로 × 가 된다 */}
        <Animated.View style={[styles.orb, { backgroundColor: tone.backdrop }, orbScaleStyle]}>
          <Image source={art.base} style={styles.base} resizeMode="cover" pointerEvents="none" />
          {/* 물결 뒤 유리 볼륨 — 안쪽 아래 깊이 그늘 · 안쪽 벽 두께 · 위좌측 산란광 */}
          <AnimatedImage source={art.glassBack} style={[styles.glass, glassStyle]} resizeMode="cover" pointerEvents="none" />
          {/* 뒤 물결 — 한 톤 깊은 반투명 라임 파도, 좌우 반전해 앞 물결과 반대 위상으로 흔들린다 */}
          <AnimatedImage source={art.back} style={[styles.wave, waveBackStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 앞 물결 — 맑고 밝은 반투명 클리어 라임 파도가 좌우로 크게 출렁이며 뒤 파도와 겹쳐 깊이감을 만든다 */}
          <AnimatedImage source={art.wave} style={[styles.wave, waveFrontStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 뒤 물줄기 — 물결 마루가 떨어져 나와 −45° 로 기울며 × 의 두 번째 획이 된다 (60ms 늦게 출발) */}
          <AnimatedImage source={art.streamBack} style={[styles.wave, backStreamStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 앞 물줄기 — +45° 로 기울며 뒤 물줄기와 한가운데에서 맞물려 × 가 된다 (첫 번째 획) */}
          <AnimatedImage source={art.stream} style={[styles.wave, frontStreamStyle]} resizeMode="stretch" pointerEvents="none" />
          {/* 물결 앞 유리 굴절 베젤 — 두께 있는 유리 벽 · 프레넬 림 · 안쪽 베젤 반사선 · 아래 굴절 · 위좌측 곡면 광택 */}
          <AnimatedImage source={art.glassFront} style={[styles.glass, glassStyle]} resizeMode="cover" pointerEvents="none" />
          {/* hot — 물줄기가 만든 × 위로 얇고 정밀한 라임 × 두 선이 자연스럽게 인계한다 */}
          <Animated.View pointerEvents="none" style={[styles.xGlow, xGlowStyle]}>
            <Image source={art.halo} style={styles.xGlowImg} resizeMode="contain" pointerEvents="none" />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[styles.xDisc, { backgroundColor: tone.xDisc, borderColor: tone.xDiscBorder }, xDiscStyle]}
          />
          <View testID="orb-close-x" pointerEvents="none" style={styles.xBars}>
            <Animated.View style={[styles.xBar, { backgroundColor: tone.x, shadowColor: tone.xGlow }, xBarAStyle]} />
            <Animated.View style={[styles.xBar, { backgroundColor: tone.x, shadowColor: tone.xGlow }, xBarBStyle]} />
          </View>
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
    /** 물결 앞·뒤 유리 베젤 PNG — 구슬과 같은 62pt 원 안에 꽉 채운다 */
    glass: {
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
    /** 가운데 × 받침 원 — 어두운 받침 위에서 얇은 두 선이 ±45° 로 교차한다 */
    xDisc: {
      position: 'absolute',
      left: (ORB_METRICS.size - 34) / 2,
      top: (ORB_METRICS.size - 34) / 2,
      width: 34,
      height: 34,
      borderRadius: 99,
      borderWidth: 1,
    },
    /** × 두 선의 그릇 — 각 선은 자기 획(morphA/morphB)을 따라 따로 나타난다 */
    xBars: {
      position: 'absolute',
      left: (ORB_METRICS.size - 34) / 2,
      top: (ORB_METRICS.size - 34) / 2,
      width: 34,
      height: 34,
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
