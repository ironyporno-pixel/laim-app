import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, {
  cancelAnimation,
  Easing as REasing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { ago } from './CommunityCard';
import { LiveMicStreamer } from './LiveMicStreamer';
import { PressableScale } from './PressableScale';
import { ApiClientError, apiHomeCommand, apiHomeTranscribe } from '@/api/client';
import { homeCallClock, isHomeVoicePickerLocked, type HomeCallState } from '@/domain/homeLiveCall';
import {
  HOME_LIVE_DEFAULT_VOICE_ID,
  HOME_LIVE_VOICE_OPTIONS,
  HOME_LIVE_VOICE_STORAGE_KEY,
  homeLiveVoiceOptionById,
  resolveHomeLiveVoiceId,
} from '@/domain/liveVoice';
import { sheetMaxHeightWithKeyboard } from '@/domain/keyboardLayout';
import { formatPay } from '@/domain/format';
import {
  describeHomeIntent,
  jobMatchesIntent,
  normalizeAiHomeIntent,
  parseHomeCommand,
  toJobDraft,
  toJobFilter,
  type HomeCommandIntent,
  type HomeCommandMatch,
  type HomeCommandTab,
  type HomeJobDraft,
  type HomeJobFilter,
} from '@/domain/homeCommand';
import { isToolId, type ToolId } from '@/domain/toolsCatalog';
import type { CommunityKind, CommunityPost, Job, SeekerPost } from '@/domain/types';
import {
  VOICE_FALLBACK_HALF_MS,
  VOICE_FALLBACK_MAX,
  VOICE_FALLBACK_MIN,
  VOICE_ORB_MAX_SCALE,
  VOICE_ORB_MIN_SCALE,
  VOICE_POLL_MS,
  hasMetering,
  normalizeMeteringDb,
  smoothVoiceLevel,
} from '@/domain/voiceMeter';
import { useHomeLiveCall } from '@/hooks/useHomeLiveCall';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { useApp } from '@/store/AppStore';
import { SPATIAL } from '@/theme/spatial';
import { colors, getThemeSkin, themedStyles, useThemeVersion } from '@/theme/tokens';

const COMMUNITY_LABEL: Record<CommunityKind, string> = {
  review: '현장톡',
  pay: '단가·일당',
  warn: '주의·미수금',
  sos: '현장 SOS',
  tip: '시공 노하우',
  market: '장터·나눔',
  promo: '팀·업체 홍보',
};

/** 대화에 남는 검색 결과 스냅샷 — 구인 · 구직 · 커뮤니티 */
type ChatHit = { jobs: Job[]; seekers: SeekerPost[]; posts: CommunityPost[] };

/** 대화(채팅) 영역 한 줄 — 사용자 말풍선 · AI 말풍선(통화 자막 · 검색/답변) */
type ChatItem = {
  id: number;
  role: 'user' | 'ai';
  text: string;
  /** 실시간 통화 자막으로 남은 말 */
  call?: boolean;
  /** 제출한 검색의 결과 스냅샷 */
  hits?: ChatHit;
};

/** 녹음 최대 길이 — 넘으면 자동으로 멈추고 받아쓴다 */
const MAX_RECORD_MS = 15_000;
/** 타이핑이 멈춘 뒤 AI 해석을 부를 때까지의 여유 (짧은 입력마다 호출하지 않게) */
const AI_DEBOUNCE_MS = 520;

const RED = '#FF5A50';

/**
 * AI 음성 검색 녹음 설정 — 이미 빌드 23 에 들어 있는 expo-audio metering(isMeteringEnabled)을 켠다.
 *  · 새 네이티브 모듈 아님 · app.json 수정 없음 → 무료 iOS OTA.
 *  · RecordingPresets 를 직접 바꾸지 않고 복사한 객체에 isMeteringEnabled: true 만 덧붙인다.
 *  · 화면 밖에서도 같은 객체여야 useAudioRecorder 가 매 렌더 새 옵션으로 보지 않는다.
 */
const VOICE_RECORDING_OPTIONS = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };

/* ── 목소리 반응 큰 유리 오브 (AI 검색 시트 히어로) — 시리급 연출 (2027-01-01) ──
 *  · 시트가 열리면 시트 최상단 히어로 자리에서 186pt 오브(기존 124pt 의 1.5배)가 아래에서 스르르 올라오며 탄성으로 커져 자리 잡는다.
 *  · 실시간 AI 통화 중에는 '듣고 있어요' 면 내 목소리 크기, '말하는 중' 이면 AI 목소리 크기에 맞춰 출렁인다(훅이 80ms 스무딩).
 *  · 키보드가 열리면 오브를 0.74배(약 138pt)로 살짝 줄이고, 키보드가 닫히면 다시 온전한 186pt 로 돌아온다.
 *  · 녹음 중에는 expo-audio metering(80ms 폴링)의 목소리 레벨에 맞춰 본체·물결·광원·halo 가 실시간으로 출렁인다.
 *  · 대기 중에는 은은하게 숨 쉬고(3.7초 주기 · 3.2~4.2초), 받아쓰기·AI 해석 중에는 차분한 생각 중 펄스(2.1초).
 *  · 닫을 때는 반대로 내려가며 작아진다(170ms) · 동작 줄이기(reduceMotion) 존중.
 *  · white-lime 에서는 밝은 오브 아트(-light)로 밝은 시트와 어울리게, 어두운 스킨은 기존 다크 오브 아트 그대로.
 */
const HERO_ORB_SIZE = 186;
const HERO_ORB_HALO = 296;
const HERO_ORB_WAVE_SCALE = 1.5;
const HERO_ORB_STAGE_H = 250;
/** 키보드가 열리면 오브를 부드럽게 살짝 줄인다 — 186pt → 약 138pt (0.74배). 입력줄·대화 영역이 화면 안에 남는다 */
const HERO_ORB_COMPACT_SCALE = 0.74;
const HERO_ORB_STAGE_COMPACT_H = 192;
/** 오브가 올라오며 커지는 스프링 — 살짝 튀어 오른 뒤 자리 잡는다 */
const HERO_ORB_SPRING = { damping: 15, stiffness: 150, mass: 0.85 };
/** 닫힘 — 반대로 내려가며 축소 (ms) */
const HERO_ORB_EXIT_MS = 170;
/** 대기 호흡 — 1.85초 × 2 = 3.7초 주기 (3.2~4.2초) */
const HERO_BREATH_HALF_MS = 1850;
const HERO_BREATH_MIN = 0.05;
const HERO_BREATH_MAX = 0.3;
/** 받아쓰기 · AI 해석 중 차분한 생각 펄스 — 1.05초 × 2 = 2.1초 주기 */
const HERO_THINK_HALF_MS = 1050;
const HERO_THINK_MIN = 0.12;
const HERO_THINK_MAX = 0.5;
const VOICE_ORB_SWING = VOICE_ORB_MAX_SCALE - VOICE_ORB_MIN_SCALE;
const VOICE_ORB_ART = {
  base: require('../../assets/orb/orb-liquid-dark.png'),
  glassBack: require('../../assets/orb/orb-glass-back-dark.png'),
  wave: require('../../assets/orb/orb-wave-front.png'),
  back: require('../../assets/orb/orb-wave-back.png'),
  glassFront: require('../../assets/orb/orb-glass-front-dark.png'),
  halo: require('../../assets/orb/orb-halo-dark.png'),
} as const;
/** white-lime 용 밝은 오브 아트 — OrbDockButton 과 같은 자산 */
const VOICE_ORB_ART_LIGHT = {
  base: require('../../assets/orb/orb-liquid-light.png'),
  glassBack: require('../../assets/orb/orb-glass-back-light.png'),
  wave: require('../../assets/orb/orb-wave-front-light.png'),
  back: require('../../assets/orb/orb-wave-back-light.png'),
  glassFront: require('../../assets/orb/orb-glass-front-light.png'),
  halo: require('../../assets/orb/orb-halo-light.png'),
} as const;

const AnimatedImage = Reanimated.createAnimatedComponent(Image);

function clamp01v(v: number): number {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function mixv(a: number, b: number, t: number): number {
  'worklet';
  return a + (b - a) * t;
}

/**
 * 목소리 반응 큰 유리 오브 — 녹음 중 말소리 크기(recState.metering, dBFS)에 맞춰 실시간으로 반응한다.
 *  · 구슬 본체가 부풀고(scale 1.00 → 1.18 · voiceMeter.VOICE_ORB_MAX_SCALE),
 *  · 안쪽 라임 물결·광원이 밝아지고(물결 opacity·광원 opacity/scale),
 *  · 바깥 라임 halo 가 숨 쉬듯 퍼지고(opacity·scale) 유리 림이 밝아진다.
 *  · dBFS 는 부모(HomeCommandSheet)에서 그대로 받아 여기서 smoothVoiceLevel 로 스무딩한 뒤
 *    withTiming 으로 UI 스레드에 넘긴다 — React 상태 업데이트를 늘리지 않는다.
 *  · 녹음 중이 아니면: 대기 = 은은한 호흡(3.7초) · 받아쓰기/AI 해석 = 차분한 생각 펄스(2.1초).
 *  · metering 이 undefined 인 기기·웹: 녹음 중 은은한 호흡 폴백.
 *  · '동작 줄이기'(reduceMotion): 애니메이션을 멈추고 정지 상태(scale 1.0)로 둔다.
 *  · 녹음이 끝나거나 시트가 닫히면(running=false) 목소리 레벨은 곧바로 0으로 되돌린다.
 */
function VoiceReactiveOrb({
  db,
  running,
  transcribing = false,
  thinking = false,
  closing = false,
  light = false,
  reduceMotion,
  callState = 'idle',
  callLevel = 0,
  callLevelLive = false,
  compact = false,
}: {
  /** expo-audio metering dBFS (없으면 undefined) */
  db?: number;
  running: boolean;
  /** 받아쓰기 중 — 차분한 생각 펄스 */
  transcribing?: boolean;
  /** AI 해석 중 — 차분한 생각 펄스 */
  thinking?: boolean;
  /** 닫힘 — 아래로 내려가며 작아진다 */
  closing?: boolean;
  /** white-lime — 밝은 오브 아트 */
  light?: boolean;
  reduceMotion: boolean;
  /** 실시간 AI 통화 상태 — listening 이면 내 목소리 · speaking 이면 AI 목소리 크기에 반응 */
  callState?: HomeCallState;
  /** 통화 레벨 0~1 (useHomeLiveCall 이 80ms 스무딩한 값) */
  callLevel?: number;
  /** 레벨이 실제 소리(마이크 · AI 출력)에서 오는지 — false 면 은은한 호흡 폴백 */
  callLevelLive?: boolean;
  /** 키보드가 열렸을 때 살짝 줄인다 (186pt → 약 138pt) */
  compact?: boolean;
}) {
  const art = light ? VOICE_ORB_ART_LIGHT : VOICE_ORB_ART;
  /** 목소리 레벨 0~1 (스무딩된 값) — 대기·생각 중에는 호흡/펄스로 오르내린다 */
  const lvl = useSharedValue(0);
  /** 앞·뒤 물결의 좌우 출렁임 위상 0~1 — OrbDockButton 과 같은 사인 왕복 */
  const waveA = useSharedValue(0.5);
  const waveB = useSharedValue(0.5);
  /** 등장 0→1 (아래에서 올라오며 커짐) · 닫힘 1→0 (내려가며 작아짐) */
  const enter = useSharedValue(reduceMotion ? 1 : 0);
  /** 키보드 열림 0→1 — 오브·무대를 부드럽게 살짝 줄인다 */
  const compactSv = useSharedValue(compact ? 1 : 0);
  const smoothRef = useRef(0);
  const hasMeter = hasMetering(db);
  /** 54pt 오브 기준 물결 이동량을 키운 히어로 오브에 맞게 키운다 */
  const waveK = HERO_ORB_SIZE / 54;
  /** 실시간 통화 중 — 듣는 중이거나 말하는 중이면 오브가 살아 움직인다 */
  const callActive = callState === 'listening' || callState === 'speaking';
  /** 물결·레벨이 활발하게 움직이는 조건 (받아쓰기 · 통화) */
  const active = running || callActive;

  // 열림 — 아래에서 스르르 올라오며 탄성으로 커져 자리 잡는다 / 닫힘 — 반대로 내려가며 축소
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(enter);
      enter.value = closing ? 0 : 1;
      return;
    }
    if (closing) {
      enter.value = withTiming(0, { duration: HERO_ORB_EXIT_MS, easing: REasing.in(REasing.cubic) });
      return;
    }
    enter.value = 0;
    enter.value = withSpring(1, HERO_ORB_SPRING);
  }, [closing, reduceMotion, enter]);

  // 키보드 열림·닫힘 — 오브·무대가 부드럽게 줄었다 돌아온다 (180ms)
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(compactSv);
      compactSv.value = compact ? 1 : 0;
      return;
    }
    compactSv.value = withTiming(compact ? 1 : 0, { duration: 180, easing: REasing.out(REasing.cubic) });
  }, [compact, reduceMotion, compactSv]);

  // 물결 출렁임 — 녹음·통화 중에는 활발하게, 대기·생각 중에는 느긋하게 흔들린다
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      waveA.value = 0.5;
      waveB.value = 0.5;
      return;
    }
    waveA.value = 0;
    waveA.value = withRepeat(withTiming(1, { duration: active ? 1150 : 2600, easing: REasing.inOut(REasing.sin) }), -1, true);
    waveB.value = 0;
    waveB.value = withRepeat(withTiming(1, { duration: active ? 1650 : 3700, easing: REasing.inOut(REasing.sin) }), -1, true);
    return () => {
      cancelAnimation(waveA);
      cancelAnimation(waveB);
    };
  }, [active, reduceMotion, waveA, waveB]);

  // 레벨 — 통화 중: 훅이 스무딩한 callLevel · 녹음 중: metering(80ms) 비대칭 스무딩 · 대기: 숨쉬기(3.7초) · 받아쓰기·AI 해석: 생각 펄스(2.1초)
  useEffect(() => {
    if (callActive) {
      cancelAnimation(lvl);
      if (reduceMotion) {
        lvl.value = 0;
        return;
      }
      if (callLevelLive) {
        lvl.value = withTiming(clamp01v(callLevel), { duration: VOICE_POLL_MS, easing: REasing.out(REasing.quad) });
        return;
      }
      // 마이크가 흐르지 않거나 소리 파형이 없을 때 — 은은한 호흡으로 살아 있게 둔다
      lvl.value = VOICE_FALLBACK_MIN;
      lvl.value = withRepeat(
        withSequence(
          withTiming(VOICE_FALLBACK_MAX, { duration: VOICE_FALLBACK_HALF_MS, easing: REasing.inOut(REasing.sin) }),
          withTiming(VOICE_FALLBACK_MIN, { duration: VOICE_FALLBACK_HALF_MS, easing: REasing.inOut(REasing.sin) }),
        ),
        -1,
        false,
      );
      return;
    }
    if (!running) {
      smoothRef.current = 0;
      cancelAnimation(lvl);
      if (reduceMotion) {
        lvl.value = 0;
        return;
      }
      const thinkingPulse = transcribing || thinking;
      const lo = thinkingPulse ? HERO_THINK_MIN : HERO_BREATH_MIN;
      const hi = thinkingPulse ? HERO_THINK_MAX : HERO_BREATH_MAX;
      const halfMs = thinkingPulse ? HERO_THINK_HALF_MS : HERO_BREATH_HALF_MS;
      lvl.value = lo;
      lvl.value = withRepeat(
        withSequence(
          withTiming(hi, { duration: halfMs, easing: REasing.inOut(REasing.sin) }),
          withTiming(lo, { duration: halfMs, easing: REasing.inOut(REasing.sin) }),
        ),
        -1,
        false,
      );
      return;
    }
    if (reduceMotion) {
      cancelAnimation(lvl);
      lvl.value = 0;
      return;
    }
    if (hasMeter) {
      smoothRef.current = smoothVoiceLevel(smoothRef.current, normalizeMeteringDb(db), VOICE_POLL_MS);
      lvl.value = withTiming(smoothRef.current, { duration: VOICE_POLL_MS, easing: REasing.out(REasing.quad) });
    } else {
      cancelAnimation(lvl);
      lvl.value = VOICE_FALLBACK_MIN;
      lvl.value = withRepeat(
        withSequence(
          withTiming(VOICE_FALLBACK_MAX, { duration: VOICE_FALLBACK_HALF_MS, easing: REasing.inOut(REasing.sin) }),
          withTiming(VOICE_FALLBACK_MIN, { duration: VOICE_FALLBACK_HALF_MS, easing: REasing.inOut(REasing.sin) }),
        ),
        -1,
        false,
      );
    }
  }, [callActive, callLevel, callLevelLive, running, transcribing, thinking, reduceMotion, hasMeter, db, lvl]);

  useEffect(
    () => () => {
      cancelAnimation(lvl);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      cancelAnimation(enter);
      cancelAnimation(compactSv);
    },
    [lvl, waveA, waveB, enter, compactSv],
  );

  // 히어로 등장·퇴장 — 아래(54pt)에서 올라와 0.56 → 1.0 으로 커진다 (스프링이 살짝 넘겼다 자리 잡음)
  // · 키보드가 열리면 무대 높이와 배율이 부드럽게 줄어 입력줄·대화 영역이 화면 안에 남는다
  const stageStyle = useAnimatedStyle(() => ({
    height: mixv(HERO_ORB_STAGE_H, HERO_ORB_STAGE_COMPACT_H, compactSv.value),
    opacity: clamp01v(enter.value * 1.6),
    transform: [
      { translateY: mixv(54, 0, enter.value) },
      { scale: mixv(0.56, 1, enter.value) * mixv(1, HERO_ORB_COMPACT_SCALE, compactSv.value) },
    ],
  }));
  // 구슬 본체 — 목소리 레벨에 따라 1.00 → 1.18 로 부푼다
  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ scale: VOICE_ORB_MIN_SCALE + VOICE_ORB_SWING * clamp01v(lvl.value) }],
  }));
  // 바깥 라임 halo — 레벨과 함께 퍼지며 밝아진다
  const haloStyle = useAnimatedStyle(() => {
    const l = clamp01v(lvl.value);
    return {
      opacity: mixv(0.16, 0.9, l),
      transform: [{ scale: mixv(0.82, 1.42, l) }],
    };
  });
  // 안쪽 라임 광원 — 레벨과 함께 밝아지고 퍼진다
  const glowStyle = useAnimatedStyle(() => {
    const l = clamp01v(lvl.value);
    return {
      opacity: mixv(0.18, 0.8, l),
      transform: [{ scale: mixv(0.72, 1.18, l) }],
    };
  });
  // 앞 물결 — 좌우로 출렁이며 레벨만큼 밝아진다
  const waveFrontStyle = useAnimatedStyle(() => {
    const l = clamp01v(lvl.value);
    const a = waveA.value;
    return {
      opacity: mixv(0.4, 1, l),
      transform: [
        { translateX: (a - 0.5) * 10 * waveK },
        { translateY: (0.5 - a) * 2.4 * waveK },
        { rotate: `${(a - 0.5) * 9 + l * 4}deg` },
      ],
    };
  });
  // 뒤 물결 — 반대 위상으로 출렁이며 살짝 어둡게
  const waveBackStyle = useAnimatedStyle(() => {
    const l = clamp01v(lvl.value);
    const b = waveB.value;
    return {
      opacity: mixv(0.34, 0.84, l),
      transform: [
        { translateX: (0.5 - b) * 9 * waveK },
        { translateY: (b - 0.5) * 2.2 * waveK },
        { scaleX: -1 },
        { rotate: `${(b - 0.5) * 8 - l * 4}deg` },
      ],
    };
  });
  // 유리 베젤 — 말소리가 클수록 맑게
  const glassStyle = useAnimatedStyle(() => ({
    opacity: mixv(0.78, 1, clamp01v(lvl.value)),
  }));
  // 라임 유리 림 — 레벨과 함께 선명해진다
  const rimStyle = useAnimatedStyle(() => {
    const l = clamp01v(lvl.value);
    return {
      opacity: mixv(0.3, 1, l),
      transform: [{ scale: 1 + l * 0.04 }],
    };
  });

  return (
    <Reanimated.View
      style={[styles.heroStage, stageStyle]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <View style={styles.orbStage}>
        <Reanimated.View style={[styles.orbHaloWrap, haloStyle]}>
          <Image source={art.halo} style={styles.orbHalo} resizeMode="contain" />
        </Reanimated.View>
        <Reanimated.View style={[styles.orbBody, orbStyle]}>
          {/* 담백한 스모크 유리 몸통 */}
          <Image source={art.base} style={styles.orbFill} resizeMode="cover" />
          {/* 물결 뒤 유리 볼륨 */}
          <AnimatedImage source={art.glassBack} style={[styles.orbFill, glassStyle]} resizeMode="cover" />
          {/* 안쪽 라임 광원 — 말소리 크기에 따라 밝아진다 */}
          <Reanimated.View style={[styles.orbGlowWrap, glowStyle]}>
            <Image source={art.halo} style={styles.orbGlowImg} resizeMode="contain" />
          </Reanimated.View>
          {/* 뒤·앞 물결 — 출렁이며 밝아진다 */}
          <AnimatedImage source={art.back} style={[styles.orbWave, waveBackStyle]} resizeMode="stretch" />
          <AnimatedImage source={art.wave} style={[styles.orbWave, waveFrontStyle]} resizeMode="stretch" />
          {/* 물결 앞 유리 굴절 베젤 */}
          <AnimatedImage source={art.glassFront} style={[styles.orbFill, glassStyle]} resizeMode="cover" />
          {/* 라임 유리 림 */}
          <Reanimated.View style={[styles.orbRim, rimStyle]} />
        </Reanimated.View>
      </View>
    </Reanimated.View>
  );
}

function mimeForUri(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.webm')) return 'audio/webm';
  return 'audio/mp4'; // iOS 녹음 프리셋(.m4a) · 기본
}

function intentIcon(intent: HomeCommandIntent): React.ComponentProps<typeof Ionicons>['name'] {
  switch (intent.action) {
    case 'open_tool':
      return 'construct-outline';
    case 'filter_jobs':
      return 'briefcase-outline';
    case 'draft_job':
      return 'create-outline';
    case 'open_tab':
      return 'grid-outline';
    case 'answer':
      return 'sparkles';
    default:
      return 'search-outline';
  }
}

export interface HomeCommandSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 모집 중인 공고 전체 (동네 반경과 무관하게 검색) */
  jobs: Job[];
  seekers: SeekerPost[];
  posts: CommunityPost[];
  /** 최근 올라온 구인 — 2027-01-01 채팅 전용 개편으로 시트에서 더 이상 보여 주지 않는다 (부모 호환용으로만 받는다) */
  recentJobs?: Job[];
  onOpenJob: (jobId: string) => void;
  onOpenSeeker: () => void;
  onOpenCommunity: (kind?: CommunityKind) => void;
  onQuickTool: (toolId: ToolId) => void;
  onWriteJob: () => void;
  /** AI · 규칙의 filter_jobs — 구인구직 탭에 조건을 걸고 이동 */
  onApplyJobFilter: (filter: HomeJobFilter) => void;
  /** AI · 규칙의 draft_job — 구인 등록 화면에 초안을 미리 채워 연다 */
  onOpenDraftJob: (draft: HomeJobDraft) => void;
  /** AI · 규칙의 open_tab */
  onOpenTab: (tab: HomeCommandTab) => void;
  /** + 메뉴 시트에서 넘어온 말/검색 — 열리면 이 글로 규칙 · AI 해석을 이어서 보여 준다 */
  initialQuery?: string;
  /** + 메뉴 시트의 마이크에서 넘어오면 열리자마자 바로 녹음을 시작한다 */
  autoRecord?: boolean;
}

/* ── AI 검색 시트 색 — white-lime 은 밝은 유리 시트, black-lime·laser 는 기존 어두운 유리 그대로 (2027-01-01) ── */
type CommandTone = {
  scrim: string;
  sheetBg: string;
  sheetBorder: string;
  handle: string;
  inputBg: string;
  inputBorder: string;
  inputText: string;
  placeholder: string;
  inputRecBorder: string;
  inputRecBg: string;
  lime: string;
  limeSoft: string;
  limeDim: string;
  limeLine: string;
  limeFill: string;
  onLime: string;
  text: string;
  text2: string;
  text3: string;
  text4: string;
  divider: string;
  tileBg: string;
  tileBorder: string;
  chipBg: string;
  chipBorder: string;
  chipText: string;
  boxBg: string;
  boxBorder: string;
  cardLimeBg: string;
  cardLimeBorder: string;
  cardPlainBg: string;
  cardPlainBorder: string;
  noticeBg: string;
  noticeBorder: string;
  softLimeBg: string;
  softLimeBorder: string;
  propBadgeBg: string;
  propBorder: string;
  resultBorder: string;
  matchBorder: string;
  micBorder: string;
  errorBorder: string;
  danger: string;
  dangerDim: string;
  orbBody: string;
  orbRim: string;
  /* AI 비서 목소리 알약 · 고르기 패널 (2027-01-01) */
  voicePillBg: string;
  voicePillBorder: string;
  voicePillText: string;
  voicePanelBg: string;
  voicePanelBorder: string;
  voiceRowBg: string;
  voiceRowBorder: string;
  voiceRowActiveBg: string;
  voiceRowActiveBorder: string;
  voiceNumBg: string;
  voiceNumText: string;
  voiceTagBg: string;
  voiceTagText: string;
  voiceDesc: string;
};

function commandTone(): CommandTone {
  if (getThemeSkin() === 'white-lime') {
    return {
      scrim: colors.scrim,
      // 2027-01-01 — 186pt 오브·채팅 전용 개편: 0.97 반투명은 어두운 홈 글씨가 시트 안(오브 주변)으로 비쳐 보여 지저분했다 → 어두운 유리(#0A0F0C)처럼 불투명하게
      sheetBg: '#FDFAF4',
      sheetBorder: colors.line2,
      handle: 'rgba(60,48,28,0.20)',
      inputBg: colors.surface2,
      inputBorder: 'rgba(54,92,0,0.30)',
      inputText: colors.ink,
      placeholder: colors.ink4,
      inputRecBorder: 'rgba(179,38,30,0.55)',
      inputRecBg: 'rgba(179,38,30,0.07)',
      lime: colors.limeInk,
      limeSoft: colors.limeInk,
      limeDim: colors.limeDim,
      limeLine: colors.limeLine,
      limeFill: colors.lime,
      onLime: colors.onLime,
      text: colors.ink,
      text2: colors.ink2,
      text3: colors.ink3,
      text4: colors.ink4,
      divider: 'rgba(60,48,28,0.10)',
      tileBg: colors.surface2,
      tileBorder: colors.line2,
      chipBg: colors.surface3,
      chipBorder: colors.line2,
      chipText: colors.ink2,
      boxBg: colors.inset,
      boxBorder: colors.line2,
      cardLimeBg: colors.limeDim,
      cardLimeBorder: colors.limeLine,
      cardPlainBg: colors.surface2,
      cardPlainBorder: colors.line2,
      noticeBg: colors.surface2,
      noticeBorder: colors.line2,
      softLimeBg: 'rgba(170,215,30,0.16)',
      softLimeBorder: colors.limeLine,
      propBadgeBg: colors.limeDim,
      propBorder: colors.limeLine,
      resultBorder: 'rgba(54,92,0,0.24)',
      matchBorder: colors.line2,
      micBorder: 'rgba(54,92,0,0.34)',
      errorBorder: 'rgba(179,38,30,0.32)',
      danger: colors.danger,
      dangerDim: colors.dangerDim,
      orbBody: '#F3EEE1',
      orbRim: 'rgba(54,92,0,0.55)',
      voicePillBg: 'rgba(60,48,28,0.06)',
      voicePillBorder: 'rgba(60,48,28,0.16)',
      voicePillText: colors.ink2,
      voicePanelBg: '#FFFFFF',
      voicePanelBorder: colors.line2,
      voiceRowBg: 'rgba(60,48,28,0.035)',
      voiceRowBorder: 'rgba(60,48,28,0.08)',
      voiceRowActiveBg: colors.limeDim,
      voiceRowActiveBorder: colors.limeLine,
      voiceNumBg: 'rgba(60,48,28,0.08)',
      voiceNumText: colors.ink3,
      voiceTagBg: 'rgba(170,215,30,0.20)',
      voiceTagText: colors.limeInk,
      voiceDesc: colors.ink3,
    };
  }
  return {
    scrim: SPATIAL.scrim,
    sheetBg: '#0A0F0C',
    sheetBorder: 'rgba(200,255,62,0.16)',
    handle: 'rgba(255,255,255,0.18)',
    inputBg: 'rgba(255,255,255,0.055)',
    inputBorder: 'rgba(200,255,62,0.30)',
    inputText: SPATIAL.text,
    placeholder: 'rgba(255,255,255,0.42)',
    inputRecBorder: 'rgba(255,90,80,0.65)',
    inputRecBg: 'rgba(255,90,80,0.08)',
    lime: SPATIAL.lime,
    limeSoft: SPATIAL.limeSoft,
    limeDim: SPATIAL.limeDim,
    limeLine: SPATIAL.limeLine,
    limeFill: SPATIAL.lime,
    onLime: SPATIAL.onLime,
    text: SPATIAL.text,
    text2: SPATIAL.text2,
    text3: SPATIAL.text3,
    text4: SPATIAL.text4,
    divider: 'rgba(255,255,255,0.07)',
    tileBg: 'rgba(255,255,255,0.05)',
    tileBorder: 'rgba(255,255,255,0.09)',
    chipBg: 'rgba(255,255,255,0.07)',
    chipBorder: 'rgba(255,255,255,0.12)',
    chipText: SPATIAL.text2,
    boxBg: 'rgba(255,255,255,0.035)',
    boxBorder: 'rgba(255,255,255,0.08)',
    cardLimeBg: 'rgba(200,255,62,0.075)',
    cardLimeBorder: 'rgba(200,255,62,0.32)',
    cardPlainBg: 'rgba(255,255,255,0.05)',
    cardPlainBorder: 'rgba(255,255,255,0.12)',
    noticeBg: 'rgba(255,255,255,0.045)',
    noticeBorder: 'rgba(255,255,255,0.14)',
    softLimeBg: 'rgba(200,255,62,0.075)',
    softLimeBorder: 'rgba(200,255,62,0.26)',
    propBadgeBg: 'rgba(200,255,62,0.14)',
    propBorder: 'rgba(200,255,62,0.34)',
    resultBorder: 'rgba(200,255,62,0.22)',
    matchBorder: 'rgba(200,255,62,0.18)',
    micBorder: 'rgba(200,255,62,0.38)',
    errorBorder: 'rgba(255,138,122,0.4)',
    danger: SPATIAL.danger,
    dangerDim: SPATIAL.dangerDim,
    orbBody: '#0B140E',
    orbRim: 'rgba(200,255,62,0.85)',
    voicePillBg: 'rgba(255,255,255,0.06)',
    voicePillBorder: 'rgba(200,255,62,0.22)',
    voicePillText: SPATIAL.text,
    voicePanelBg: '#101A14',
    voicePanelBorder: 'rgba(200,255,62,0.26)',
    voiceRowBg: 'rgba(255,255,255,0.035)',
    voiceRowBorder: 'rgba(255,255,255,0.07)',
    voiceRowActiveBg: 'rgba(200,255,62,0.12)',
    voiceRowActiveBorder: 'rgba(200,255,62,0.50)',
    voiceNumBg: 'rgba(255,255,255,0.08)',
    voiceNumText: SPATIAL.text2,
    voiceTagBg: 'rgba(200,255,62,0.14)',
    voiceTagText: SPATIAL.lime,
    voiceDesc: SPATIAL.text2,
  };
}

/**
 * 홈 커맨드 시트 — '무엇이든 말하거나 검색...' 커맨드 바를 누르면 아래에서 올라오는 어두운 유리 시트
 *
 *  2단계 — 하이브리드 AI 검색 · 음성 커맨드
 *   · 단순 검색 · 빠른 명령: 앱 안 규칙 파서(domain/homeCommand.ts)가 0원·즉시 처리
 *     (3D 스캔 · 레이저 레벨 · AR 줄자 · 물량 계산 · 일당 · 공고 쓰기 · "송파 도배 급구" · "내일 목수 공고 올려줘")
 *   · 복잡한 자연어: laim-web POST /api/home/command (Gemini 3.5 Flash Lite) → 실행 제안 카드
 *     · 429 · 503 · 타임아웃 · 네트워크 오류면 멈추지 않고 기존 글자 검색 결과 + 안내 문구로 폴백
 *   · 음성 입력: 입력창 마이크 버튼 → expo-audio 녹음(빌드 23 내장 모듈, 새 네이티브 모듈 없음)
 *     → POST /api/home/transcribe (Workers AI Whisper → Gemini 폴백) → 받아쓴 말을 똑같이 해석
 *   · 아래에는 기존 글자 검색 결과(구인 · 구직 · 커뮤니티)를 그대로 유지한다.
 */
/**
 * AI 검색 시트의 바깥 껍데기 — 닫을 때 오브가 반대로 내려가며 작아지는 모션(170ms)을 먼저 보여 준 뒤
 * 부모의 onClose 로 실제 시트를 내린다. 보이지 않으면 Modal 자체를 그리지 않는다(터치 차단 0%).
 */
export function HomeCommandSheet(props: HomeCommandSheetProps) {
  const { visible, onClose } = props;
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 닫힘 모션을 재생한 뒤 부모에게 닫기를 알린다 — 여러 번 눌러도 한 번만 */
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    closeTimerRef.current = setTimeout(() => {
      closingRef.current = false;
      setClosing(false);
      onClose();
    }, HERO_ORB_EXIT_MS);
  }, [onClose]);
  useEffect(() => {
    if (!visible) {
      closingRef.current = false;
      setClosing(false);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    }
  }, [visible]);
  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    },
    [],
  );
  if (!visible) return null;
  return <CommandSheetInner {...props} closing={closing} onClose={requestClose} />;
}

function CommandSheetInner({
  visible,
  onClose,
  closing = false,
  jobs,
  seekers,
  posts,
  onOpenJob,
  onOpenSeeker,
  onOpenCommunity,
  onQuickTool,
  onWriteJob,
  onApplyJobFilter,
  onOpenDraftJob,
  onOpenTab,
  initialQuery,
  autoRecord = false,
}: HomeCommandSheetProps & { closing?: boolean }) {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  /** iOS 키보드 높이 — 키보드가 뜨면 시트 높이를 "화면 − 키보드 − 세이프 에어리어" 안으로 제한한다 */
  const [kbHeight, setKbHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const onFrame = (e: { endCoordinates?: { height?: number } }) => setKbHeight(Math.max(0, e.endCoordinates?.height ?? 0));
    const showSub = Keyboard.addListener('keyboardWillChangeFrame', onFrame);
    const hideSub = Keyboard.addListener('keyboardWillHide', () => setKbHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);
  // 스킨이 바뀌면 시트 색·오브 아트도 바로 다시 그린다
  useThemeVersion();
  const light = getThemeSkin() === 'white-lime';
  const tone = commandTone();
  const [query, setQuery] = useState('');
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  /* ── 대화(채팅) 기록 — 통화 자막 · 제출한 검색/답변 ── */
  const app = useApp();
  const [chatItems, setChatItems] = useState<ChatItem[]>([]);
  const chatSeqRef = useRef(0);
  const chatScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const meName = app.state.me?.name;
  const meDong = app.state.me?.dong;
  const callContext = useMemo(() => ({ userName: meName, dong: meDong }), [meName, meDong]);
  const handleCallExchange = useCallback((turn: { user: string; ai: string }) => {
    setChatItems((prev) => {
      const next = [...prev];
      if (turn.user) next.push({ id: ++chatSeqRef.current, role: 'user', text: turn.user, call: true });
      if (turn.ai) next.push({ id: ++chatSeqRef.current, role: 'ai', text: turn.ai, call: true });
      return next.slice(-14);
    });
  }, []);
  /* ── AI 비서 목소리 — 5종 중 선택 · AsyncStorage(laim:home:live-voice:v1)에 기억 · 기본 '맑은 상담원'(ko-kr-csagent-9) ── */
  const [voiceId, setVoiceId] = useState<string>(HOME_LIVE_DEFAULT_VOICE_ID);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const voiceOption = homeLiveVoiceOptionById(voiceId);
  // 저장해 둔 목소리 불러오기 — 없거나 못 읽으면 기본 '맑은 상담원'
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(HOME_LIVE_VOICE_STORAGE_KEY)
      .then((stored) => {
        if (alive && stored !== null) setVoiceId(resolveHomeLiveVoiceId(stored));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  /** AI 비서 실시간 음성 통화 — 전화 버튼으로 시작, 시트가 닫히면(언마운트) 자동 정리 */
  const call = useHomeLiveCall({ voice: voiceId, context: callContext, onExchange: handleCallExchange });
  /** 통화 상태가 idle 이 아니면 목소리를 바꿀 수 없다 — 고른 목소리는 다음 통화부터 연결된다 */
  const voiceLocked = isHomeVoicePickerLocked(call.state);
  useEffect(() => {
    if (voiceLocked) setVoiceMenuOpen(false);
  }, [voiceLocked]);
  /** 목소리 고르기 — 바로 저장하고 패널을 닫는다 (다음 통화에 이 목소리로 연결) */
  const selectVoice = useCallback((id: string) => {
    const next = resolveHomeLiveVoiceId(id);
    setVoiceId(next);
    setVoiceMenuOpen(false);
    AsyncStorage.setItem(HOME_LIVE_VOICE_STORAGE_KEY, next).catch(() => {});
  }, []);

  /* ── 음성 입력 상태 ── */
  const reduceMotion = useReduceMotion();
  // isMeteringEnabled: true 로 녹음해 목소리 크기(dBFS)를 80ms 마다 읽는다 (60~100ms — 부드럽고 반응성 좋게)
  const recorder = useAudioRecorder(VOICE_RECORDING_OPTIONS);
  const recState = useAudioRecorderState(recorder, VOICE_POLL_MS);
  const isRecording = recState.isRecording;
  const recSec = Math.floor((recState.durationMillis ?? 0) / 1000);
  const [transcribing, setTranscribing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const stoppingRef = useRef(false);
  const pulse = useRef(new Animated.Value(1)).current;

  /* ── AI 해석 상태 (이 텍스트에 대한 결과만 보여 준다) ── */
  const [aiResult, setAiResult] = useState<{ text: string; intent: HomeCommandIntent } | null>(null);
  const [aiError, setAiError] = useState<{ text: string; message: string } | null>(null);
  const [aiLoadingFor, setAiLoadingFor] = useState<string | null>(null);
  const aiReqRef = useRef(0);
  /** 음성으로 들어온 규칙 명령은 카드만 띄우지 않고 바로 실행한다 */
  const voiceAutoRef = useRef(false);

  const trimmed = query.trim();
  const ruleIntent = useMemo(() => (trimmed ? parseHomeCommand(trimmed) : null), [trimmed]);

  // 최신 핸들러를 ref 로 — AI effect 가 부모 리렌더 때문에 다시 돌지 않게
  const runIntentRef = useRef<(intent: HomeCommandIntent) => void>(() => {});

  // 열 때마다 새 검색 — 닫으면 검색어·음성·AI 상태를 모두 비운다
  useEffect(() => {
    if (!visible) {
      if (recorder.isRecording) {
        recorder.stop().catch(() => {});
        setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
      setQuery('');
      setNotice(null);
      setTranscribing(false);
      setAiResult(null);
      setAiError(null);
      setAiLoadingFor(null);
      voiceAutoRef.current = false;
      aiReqRef.current += 1;
    } else {
      // + 메뉴 시트에서 넘어온 말이 있으면 그대로 이어서 해석한다
      const start = (initialQuery ?? '').trim();
      if (start) setQuery(start);
      // 열자마자 키보드를 띄우지 않는다 — 186pt 히어로 오브를 온전히 보여 주고,
      // 입력칸을 눌러야 키보드가 올라와 오브가 살짝 줄어든다(compact)
    }
  }, [visible]);

  // 녹음 중 빨간 점 펄스
  useEffect(() => {
    if (!isRecording) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.3, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isRecording, pulse]);

  // 규칙으로 처리되지 않는 자연어만 AI 해석 (짧은 입력 · 규칙 명중 시 호출 안 함)
  useEffect(() => {
    aiReqRef.current += 1;
    const reqId = aiReqRef.current;
    if (!visible || !trimmed || ruleIntent || trimmed.length < 2) {
      setAiLoadingFor((cur) => (cur === trimmed ? null : cur));
      return;
    }
    setAiLoadingFor(trimmed);
    const timer = setTimeout(async () => {
      try {
        const res = await apiHomeCommand(trimmed);
        if (aiReqRef.current !== reqId) return;
        const intent = normalizeAiHomeIntent(res, trimmed);
        if (intent) setAiResult({ text: trimmed, intent });
        else setAiError({ text: trimmed, message: 'AI가 뜻을 잘 알아듣지 못했어요.' });
      } catch (err) {
        if (aiReqRef.current !== reqId) return;
        const message =
          err instanceof ApiClientError && err.message
            ? err.message
            : 'AI 해석에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
        setAiError({ text: trimmed, message });
      } finally {
        if (aiReqRef.current === reqId) setAiLoadingFor((cur) => (cur === trimmed ? null : cur));
      }
    }, AI_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [visible, trimmed, ruleIntent]);

  // 음성으로 들어와 규칙이 잡은 명령은 잠깐(카드 확인용) 뒤 바로 실행
  useEffect(() => {
    if (!visible || !ruleIntent || !voiceAutoRef.current) return;
    voiceAutoRef.current = false;
    if (ruleIntent.action === 'search' || ruleIntent.action === 'answer') return;
    const t = setTimeout(() => runIntentRef.current(ruleIntent), 380);
    return () => clearTimeout(t);
  }, [visible, ruleIntent]);

  const showMatch: HomeCommandMatch | null = ruleIntent
    ? { intent: ruleIntent, source: 'rule' }
    : aiResult && aiResult.text === trimmed
      ? { intent: aiResult.intent, source: 'ai' }
      : null;
  const aiLoading = !ruleIntent && trimmed.length >= 2 && aiLoadingFor === trimmed;
  const aiErrorText = !ruleIntent && aiError && aiError.text === trimmed ? aiError.message : null;

  const stopAndTranscribe = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    try {
      await recorder.stop();
    } catch {
      /* 이미 멈췄을 수 있음 */
    }
    try {
      await setAudioModeAsync({ allowsRecording: false });
    } catch {
      /* 무시 */
    }
    const uri = recorder.uri;
    if (!uri) {
      setNotice('녹음을 저장하지 못했어요. 다시 한 번 말해 주세요.');
      stoppingRef.current = false;
      return;
    }
    setTranscribing(true);
    setNotice(null);
    try {
      const base64 = await new File(uri).base64();
      const res = await apiHomeTranscribe(base64, mimeForUri(uri));
      const text = (res.transcript ?? '').trim();
      if (!text) {
        setNotice('잘 안 들렸어요. 다시 한 번 말해 주세요.');
        return;
      }
      voiceAutoRef.current = true;
      setAiError(null);
      setQuery(text);
      setNotice(`"${text}" 듣고 처리할게요`);
    } catch (err) {
      const message =
        err instanceof ApiClientError && err.message
          ? err.message
          : '음을 글로 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.';
      setNotice(message);
    } finally {
      setTranscribing(false);
      stoppingRef.current = false;
    }
  }, [recorder]);

  // 15초가 넘으면 자동으로 멈추고 받아쓴다
  useEffect(() => {
    if (isRecording && (recState.durationMillis ?? 0) >= MAX_RECORD_MS) {
      void stopAndTranscribe();
    }
  }, [isRecording, recState.durationMillis, stopAndTranscribe]);

  // + 메뉴 시트의 마이크에서 넘어오면 시트가 올라온 뒤 바로 녹음을 시작한다 (기존 음성 받아쓰기 흐름 그대로)
  const autoRecHandledRef = useRef(false);
  const startRecordingRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!visible) {
      autoRecHandledRef.current = false;
      return;
    }
    if (!autoRecord || autoRecHandledRef.current) return;
    autoRecHandledRef.current = true;
    const t = setTimeout(() => {
      void startRecordingRef.current();
    }, 420);
    return () => clearTimeout(t);
  }, [visible, autoRecord]);

  const startRecording = useCallback(async () => {
    if (transcribing || stoppingRef.current) return;
    if (Platform.OS === 'web') {
      setNotice('음성 입력은 라임 앱(아이폰)에서 쓸 수 있어요.');
      return;
    }
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setNotice('마이크 권한이 필요해요. 설정에서 라임의 마이크를 허용해 주세요.');
        return;
      }
      Keyboard.dismiss();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setNotice(null);
      setAiError(null);
    } catch {
      setNotice('녹음을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    }
  }, [recorder, transcribing]);

  startRecordingRef.current = startRecording;

  const onMicPress = () => {
    if (transcribing || stoppingRef.current) return;
    if (isRecording) void stopAndTranscribe();
    else void startRecording();
  };

  const onChangeQuery = (text: string) => {
    voiceAutoRef.current = false;
    setNotice(null);
    setAiError(null);
    setQuery(text);
  };

  runIntentRef.current = (intent: HomeCommandIntent) => {
    if (intent.action === 'answer') return;
    if (intent.action === 'search') {
      if (intent.query) onChangeQuery(intent.query);
      return;
    }
    if (intent.action === 'open_tool') {
      if (intent.toolId && isToolId(intent.toolId)) {
        onClose();
        onQuickTool(intent.toolId);
      }
      return;
    }
    if (intent.action === 'filter_jobs') {
      onClose();
      onApplyJobFilter(toJobFilter(intent));
      return;
    }
    if (intent.action === 'draft_job') {
      onClose();
      onOpenDraftJob(toJobDraft(intent));
      return;
    }
    if (intent.action === 'open_tab') {
      onClose();
      onOpenTab(intent.tab ?? 'home');
    }
  };

  const runIntent = (intent: HomeCommandIntent) => runIntentRef.current(intent);

  // AI 가 search 로 바꿔 준 검색어가 있으면 그 말로 글자 검색한다
  const searchText =
    showMatch?.intent.action === 'search' && showMatch.intent.query ? showMatch.intent.query : trimmed;
  const q = searchText.toLowerCase();

  const jobHits = useMemo(() => {
    if (!q) return [];
    return jobs
      .filter((j) => `${j.title} ${j.site} ${j.dong} ${j.process} ${j.role} ${j.contractor}`.toLowerCase().includes(q))
      .slice(0, 5);
  }, [jobs, q]);

  const seekerHits = useMemo(() => {
    if (!q) return [];
    return seekers
      .filter((p) => `${p.title} ${p.name} ${p.dong} ${p.process} ${p.role} ${p.body}`.toLowerCase().includes(q))
      .slice(0, 4);
  }, [seekers, q]);

  const postHits = useMemo(() => {
    if (!q) return [];
    return posts
      .filter((p) => `${p.title} ${p.author} ${p.body}`.toLowerCase().includes(q))
      .slice(0, 4);
  }, [posts, q]);

  const hasHits = jobHits.length + seekerHits.length + postHits.length > 0;

  // filter_jobs 제안 — 지금 올라온 공고 중 조건에 맞는 것을 카드 안에 바로 보여 준다
  const filterMatches = useMemo(() => {
    if (!showMatch || showMatch.intent.action !== 'filter_jobs') return { count: 0, items: [] as Job[] };
    const all = jobs.filter((j) => jobMatchesIntent(j, showMatch.intent));
    return { count: all.length, items: all.slice(0, 4) };
  }, [jobs, showMatch]);

  const card = showMatch ? describeHomeIntent(showMatch.intent) : null;
  const isRecordingUi = isRecording && !transcribing;

  const sheetMaxW = Math.min(winW, 560);
  /**
   * 시트 높이 — 2027-01-02 대표님 지시: 화면의 약 50%로 보이던 시트를 **약 70%**로 넓힌다(화면 높이 × 0.70 · 안전영역 고려).
   *  · 키보드가 없을 때는 고정 높이(70%)로 열어 대화 영역이 남는 자리를 채운다 — 내용이 적어도 시트가 70% 로 뜬다.
   *  · 키보드가 뜨면 예전처럼 그만큼 줄인 최대 높이(내용만큼) — 히어로 오브·입력줄이 화면 밖으로 밀리지 않게.
   */
  const sheetMaxH =
    kbHeight > 0
      ? sheetMaxHeightWithKeyboard({ winH, kbHeight, topInset: insets.top, gap: 8 })
      : Math.min(Math.round(winH * 0.86), winH - insets.top - 8);
  const sheetFixedH = kbHeight > 0 ? 0 : Math.min(Math.round(winH * 0.7), winH - insets.top - 8);

  const pushChat = (item: Omit<ChatItem, 'id'>) => {
    setChatItems((prev) => [...prev, { ...item, id: ++chatSeqRef.current }].slice(-14));
  };

  /** 키보드 검색/전송 — 실행 명령이면 바로 실행하고, 답변·검색이면 대화에 남기고 입력칸을 비운다 */
  const submitQuery = () => {
    if (!trimmed || call.live || transcribing) return;
    if (showMatch && showMatch.intent.action !== 'answer' && showMatch.intent.action !== 'search') {
      runIntent(showMatch.intent);
      return;
    }
    if (showMatch && showMatch.intent.action === 'answer' && card) {
      pushChat({ role: 'user', text: trimmed });
      pushChat({ role: 'ai', text: card.detail });
      onChangeQuery('');
      setAiResult(null);
      Keyboard.dismiss();
      return;
    }
    // 검색 — 지금 보이는 결과를 대화에 남기고 입력칸을 비운다
    pushChat({ role: 'user', text: trimmed });
    pushChat({
      role: 'ai',
      text: hasHits ? `'${searchText}' 검색 결과예요.` : `'${searchText}' 에 맞는 글이 없어요. 다른 검색어로 찾아보세요.`,
      hits: hasHits ? { jobs: jobHits, seekers: seekerHits, posts: postHits } : undefined,
    });
    onChangeQuery('');
    setAiResult(null);
    setAiError(null);
    Keyboard.dismiss();
  };

  /** 전화 버튼 — 받아쓰기 중이면 멈추고 키보드를 내린 뒤 AI 비서와 실시간 통화를 연다 */
  const onCallPress = () => {
    if (call.live || transcribing) return;
    if (isRecordingUi) {
      recorder.stop().catch(() => {});
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    }
    Keyboard.dismiss();
    setNotice(null);
    setQuery('');
    setAiResult(null);
    setAiError(null);
    call.start();
  };

  const openMatchedJob = (jobId: string) => {
    onClose();
    onOpenJob(jobId);
  };

  /** 대화에 남긴 검색 결과 줄 (구인 · 구직 · 커뮤니티) */
  const renderHitRows = (hit: ChatHit) => (
    <View style={styles.hitList}>
      {hit.jobs.map((j) => (
        <PressableScale
          key={`chat-job-${j.id}`}
          onPress={() => openMatchedJob(j.id)}
          style={styles.resultRow}
          accessibilityRole="button"
          accessibilityLabel={`구인 ${j.title}`}>
          <View style={styles.resultIcon}>
            <Ionicons name="briefcase-outline" size={16} color={tone.lime} />
          </View>
          <View style={styles.resultBody}>
            <Text style={styles.resultTitle} numberOfLines={1}>
              {j.title}
            </Text>
            <Text style={styles.resultMeta} numberOfLines={1}>
              {j.dong} · {formatPay(j.payType, j.payAmount)}
            </Text>
          </View>
          <View style={styles.kindJob}>
            <Text style={styles.kindJobText}>구인</Text>
          </View>
        </PressableScale>
      ))}
      {hit.seekers.map((p) => (
        <PressableScale
          key={`chat-seeker-${p.id}`}
          onPress={() => {
            onClose();
            onOpenSeeker();
          }}
          style={styles.resultRow}
          accessibilityRole="button"
          accessibilityLabel={`구직 ${p.title}`}>
          <View style={styles.resultIcon}>
            <Ionicons name="person-outline" size={16} color={tone.lime} />
          </View>
          <View style={styles.resultBody}>
            <Text style={styles.resultTitle} numberOfLines={1}>
              {p.title}
            </Text>
            <Text style={styles.resultMeta} numberOfLines={1}>
              {p.dong} · {p.process} · {p.role}
            </Text>
          </View>
          <View style={styles.kindSeeker}>
            <Text style={styles.kindSeekerText}>구직</Text>
          </View>
        </PressableScale>
      ))}
      {hit.posts.map((p) => (
        <PressableScale
          key={`chat-post-${p.id}`}
          onPress={() => {
            onClose();
            onOpenCommunity(p.kind);
          }}
          style={styles.resultRow}
          accessibilityRole="button"
          accessibilityLabel={`${COMMUNITY_LABEL[p.kind]} ${p.title}`}>
          <View style={styles.resultIcon}>
            <Ionicons name="chatbubble-ellipses-outline" size={16} color={tone.lime} />
          </View>
          <View style={styles.resultBody}>
            <Text style={styles.resultTitle} numberOfLines={1}>
              {p.title}
            </Text>
            <Text style={styles.resultMeta} numberOfLines={1}>
              {p.author} · {ago(p.createdAt)}
            </Text>
          </View>
          <View style={styles.kindSeeker}>
            <Text style={styles.kindSeekerText}>{COMMUNITY_LABEL[p.kind]}</Text>
          </View>
        </PressableScale>
      ))}
    </View>
  );

  // 2027-01-01 긴급 수정 — 보이지 않을 때는 Modal 자체를 그리지 않는다.
  // (iOS 에서 투명 Modal 이 남아 뒤 화면의 터치·스크롤을 가로채는 일을 원천 차단)
  if (!visible) return null;

  /** 대화가 비어 있을 때만 보여 주는 짧은 안내 — 통화 중에는 자막 자리가 되니 숨긴다 */
  const showEmptyChat =
    !trimmed && !call.live && chatItems.length === 0 && !call.userCaption && !call.aiCaption && !isRecordingUi && !transcribing;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {/* 실시간 마이크 스트림 — 통화 중이고 마이크 권한이 있을 때만 마운트된다 (화면은 그리지 않는다) */}
      {call.micMounted ? (
        <LiveMicStreamer
          ref={call.micRef}
          active={call.micActive}
          onBuffer={call.onMicBuffer}
          onStreamingChange={call.onMicStreamingChange}
          onError={call.onMicError}
        />
      ) : null}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="검색 시트 닫기" />
        <View style={[styles.sheetWrap, { maxWidth: sheetMaxW }]}>
          <View style={[styles.sheet, { maxHeight: sheetMaxH }, sheetFixedH > 0 && { height: sheetFixedH }]}>
          <View style={[styles.sheetInner, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]}>
            {/* 헤더 — 가운데 손잡이 · 왼쪽 AI 비서 목소리 알약 · 오른쪽 닫기 */}
            <View style={styles.headRow}>
              <View style={styles.handle} />
              <PressableScale
                testID="voice-pill"
                onPress={() => setVoiceMenuOpen((open) => !open)}
                disabled={voiceLocked}
                hitSlop={10}
                haptic="light"
                pressedScale={0.95}
                style={[
                  styles.voicePill,
                  voiceMenuOpen && styles.voicePillOpen,
                  voiceLocked && styles.voicePillLocked,
                ]}
                accessibilityRole="button"
                accessibilityState={{ disabled: voiceLocked, expanded: voiceMenuOpen }}
                aria-expanded={voiceMenuOpen}
                accessibilityLabel={
                  voiceLocked
                    ? `통화 중에는 목소리를 바꿀 수 없어요 (${voiceOption.shortName})`
                    : `AI 비서 목소리 고르기 — 지금 ${voiceOption.shortName}`
                }>
                <Ionicons
                  name={voiceLocked ? 'lock-closed' : 'headset-outline'}
                  size={13}
                  color={voiceLocked ? tone.text3 : tone.lime}
                />
                <Text style={styles.voicePillText} numberOfLines={1}>
                  {voiceOption.shortName}
                </Text>
                {voiceLocked ? null : (
                  <Ionicons
                    name={voiceMenuOpen ? 'chevron-up' : 'chevron-down'}
                    size={12}
                    color={tone.text3}
                  />
                )}
              </PressableScale>
              <PressableScale
                onPress={onClose}
                hitSlop={12}
                haptic="light"
                style={styles.headClose}
                accessibilityRole="button"
                accessibilityLabel="닫기">
                <Ionicons name="close" size={20} color={tone.text2} />
              </PressableScale>
            </View>

            {/* 히어로 — 186pt 큰 유리 오브가 아래에서 올라와 자리 잡는다 */}
            <VoiceReactiveOrb
              db={recState.metering}
              running={isRecordingUi}
              transcribing={transcribing}
              thinking={aiLoading || call.state === 'connecting'}
              closing={closing}
              light={light}
              reduceMotion={reduceMotion}
              callState={call.state}
              callLevel={call.level}
              callLevelLive={call.levelLive}
              compact={kbHeight > 0}
            />

            {/* 통화 상태 알약 — 오브 바로 아래 (연결 중… / 듣고 있어요 / 말하는 중 + 경과 시간) */}
            {call.live ? (
              <View style={styles.callPill} accessibilityLiveRegion="polite">
                <View style={[styles.callDot, call.state === 'speaking' && styles.callDotSpeaking]} />
                <Text style={styles.callPillText}>{call.statusLabel}</Text>
                <Text style={styles.callPillTime}>{homeCallClock(call.elapsedSec * 1000)}</Text>
              </View>
            ) : null}

            {/* 대화 영역 — 통화 자막 · 제출한 검색/답변 · 지금 입력 중인 말의 해석 */}
            <ScrollView
              ref={chatScrollRef}
              style={[styles.scroll, sheetFixedH > 0 && styles.scrollGrow]}
              contentContainerStyle={styles.scrollBody}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              onContentSizeChange={() => {
                try {
                  chatScrollRef.current?.scrollToEnd({ animated: true });
                } catch {
                  // 스크롤 전에 언마운트될 수 있음
                }
              }}>
              {chatItems.map((item) => (
                <View key={item.id} style={styles.chatBlock}>
                  <View style={[styles.bubbleRow, item.role === 'user' ? styles.bubbleRowUser : styles.bubbleRowAi]}>
                    <View style={[styles.bubble, item.role === 'user' ? styles.bubbleUser : styles.bubbleAi]}>
                      {item.role === 'ai' ? (
                        <Ionicons name="sparkles" size={12} color={tone.lime} style={styles.bubbleSpark} />
                      ) : null}
                      <Text style={item.role === 'user' ? styles.bubbleUserText : styles.bubbleAiText}>{item.text}</Text>
                    </View>
                  </View>
                  {item.hits ? renderHitRows(item.hits) : null}
                </View>
              ))}

              {/* 통화 중 살아 있는 자막 */}
              {call.userCaption ? (
                <View style={[styles.bubbleRow, styles.bubbleRowUser]}>
                  <View style={[styles.bubble, styles.bubbleUser]}>
                    <Text style={styles.bubbleUserText}>{call.userCaption}</Text>
                  </View>
                </View>
              ) : null}
              {call.aiCaption ? (
                <View style={[styles.bubbleRow, styles.bubbleRowAi]}>
                  <View style={[styles.bubble, styles.bubbleAi]}>
                    <Ionicons name="sparkles" size={12} color={tone.lime} style={styles.bubbleSpark} />
                    <Text style={styles.bubbleAiText}>{call.aiCaption}</Text>
                  </View>
                </View>
              ) : null}

              {/* 지금 입력 중인 말 — 사용자 말풍선 + AI 해석/검색 결과 */}
              {trimmed && !call.live ? (
                <>
                  <View style={[styles.bubbleRow, styles.bubbleRowUser]}>
                    <View style={[styles.bubble, styles.bubbleUser]}>
                      <Text style={styles.bubbleUserText}>{trimmed}</Text>
                    </View>
                  </View>

                  {/* AI 해석 중 */}
                  {aiLoading ? (
                    <View style={styles.aiRow}>
                      <ActivityIndicator size="small" color={tone.lime} />
                      <Text style={styles.aiRowText}>AI가 뜻을 살펴보는 중…</Text>
                    </View>
                  ) : null}

                  {/* AI · 규칙이 잡은 실행 제안 카드 */}
                  {showMatch && card ? (
                    showMatch.intent.action === 'answer' ? (
                      <View style={styles.answerCard}>
                        <View style={styles.propHead}>
                          <View style={styles.propBadge}>
                            <Ionicons name="sparkles" size={11} color={tone.lime} />
                            <Text style={styles.propBadgeText}>{showMatch.source === 'ai' ? 'AI 답변' : '안내'}</Text>
                          </View>
                        </View>
                        <Text style={styles.answerText}>{card.detail}</Text>
                      </View>
                    ) : (
                      <View style={styles.proposalCard}>
                        <View style={styles.propHead}>
                          <View style={styles.propIcon}>
                            <Ionicons name={intentIcon(showMatch.intent)} size={16} color={tone.lime} />
                          </View>
                          <View style={styles.propHeadText}>
                            <View style={styles.propBadge}>
                              <Ionicons
                                name={showMatch.source === 'ai' ? 'sparkles' : 'flash-outline'}
                                size={11}
                                color={tone.lime}
                              />
                              <Text style={styles.propBadgeText}>
                                {showMatch.source === 'ai' ? 'AI 제안' : '바로 실행'}
                              </Text>
                            </View>
                            <Text style={styles.propTitle} numberOfLines={2}>
                              {card.title}
                            </Text>
                            {card.detail ? (
                              <Text style={styles.propDetail} numberOfLines={2}>
                                {card.detail}
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        {card.cta ? (
                          <PressableScale
                            onPress={() => runIntent(showMatch.intent)}
                            haptic="medium"
                            pressedScale={0.98}
                            style={styles.propBtn}
                            accessibilityRole="button"
                            accessibilityLabel={card.cta}>
                            <Text style={styles.propBtnText}>{card.cta}</Text>
                            <Ionicons name="arrow-forward" size={16} color={tone.onLime} />
                          </PressableScale>
                        ) : null}

                        {showMatch.intent.action === 'filter_jobs' ? (
                          <View style={styles.matchBox}>
                            <Text style={styles.matchHead}>
                              지금 올라온 맞춤 구인 {filterMatches.count}건
                              {filterMatches.count > filterMatches.items.length
                                ? ` · 가까운 ${filterMatches.items.length}건 먼저`
                                : ''}
                            </Text>
                            {filterMatches.items.length === 0 ? (
                              <Text style={styles.matchEmpty}>
                                지금 조건에 맞는 공고가 없어요. 구인구직에서 필터를 풀거나 반경을 넓혀 보세요.
                              </Text>
                            ) : (
                              filterMatches.items.map((j) => (
                                <PressableScale
                                  key={`match-${j.id}`}
                                  onPress={() => openMatchedJob(j.id)}
                                  style={styles.matchRow}
                                  accessibilityRole="button"
                                  accessibilityLabel={`구인 ${j.title}`}>
                                  <View style={styles.resultIcon}>
                                    <Ionicons name="briefcase-outline" size={16} color={tone.lime} />
                                  </View>
                                  <View style={styles.resultBody}>
                                    <Text style={styles.resultTitle} numberOfLines={1}>
                                      {j.title}
                                    </Text>
                                    <Text style={styles.resultMeta} numberOfLines={1}>
                                      {j.dong} · {j.process} · {j.urgent ? '급구 · ' : ''}
                                      {formatPay(j.payType, j.payAmount)}
                                    </Text>
                                  </View>
                                  <Ionicons name="chevron-forward" size={15} color={tone.text4} />
                                </PressableScale>
                              ))
                            )}
                          </View>
                        ) : null}
                      </View>
                    )
                  ) : null}

                  {/* AI 실패 → 기존 글자 검색 결과로 조용히 폴백 */}
                  {aiErrorText ? (
                    <View style={styles.errorRow}>
                      <Ionicons name="alert-circle-outline" size={15} color={tone.danger} />
                      <Text style={styles.errorText}>
                        AI 해석은 지금 어려워요 — 아래 글자 검색 결과를 보여 드려요. ({aiErrorText})
                      </Text>
                    </View>
                  ) : null}

                  {(/* 검색 결과 — 아직 뜻을 모르는 글자 검색이거나, 검색 의도일 때만. 실행 카드(도구 열기·구인 필터 등)가 떴을 때는 숨긴다 */
                  !showMatch || showMatch.intent.action === 'search') ? (
                    <>
                      <Text style={styles.sectionLabel}>검색 결과</Text>
                      {!hasHits ? (
                        <View style={styles.emptyBox}>
                          <Ionicons name="search-outline" size={20} color={tone.text4} />
                          <Text style={styles.emptyTitle}>'{searchText}' 에 맞는 글이 없어요</Text>
                          <Text style={styles.emptySub}>다른 검색어를 입력해 보세요.</Text>
                        </View>
                      ) : null}

                      {jobHits.map((j) => (
                        <PressableScale
                          key={`job-${j.id}`}
                          onPress={() => openMatchedJob(j.id)}
                          style={styles.resultRow}
                          accessibilityRole="button"
                          accessibilityLabel={`구인 ${j.title}`}>
                          <View style={styles.resultIcon}>
                            <Ionicons name="briefcase-outline" size={16} color={tone.lime} />
                          </View>
                          <View style={styles.resultBody}>
                            <Text style={styles.resultTitle} numberOfLines={1}>
                              {j.title}
                            </Text>
                            <Text style={styles.resultMeta} numberOfLines={1}>
                              {j.dong} · {formatPay(j.payType, j.payAmount)}
                            </Text>
                          </View>
                          <View style={styles.kindJob}>
                            <Text style={styles.kindJobText}>구인</Text>
                          </View>
                        </PressableScale>
                      ))}

                      {seekerHits.map((p) => (
                        <PressableScale
                          key={`seeker-${p.id}`}
                          onPress={() => {
                            onClose();
                            onOpenSeeker();
                          }}
                          style={styles.resultRow}
                          accessibilityRole="button"
                          accessibilityLabel={`구직 ${p.title}`}>
                          <View style={styles.resultIcon}>
                            <Ionicons name="person-outline" size={16} color={tone.lime} />
                          </View>
                          <View style={styles.resultBody}>
                            <Text style={styles.resultTitle} numberOfLines={1}>
                              {p.title}
                            </Text>
                            <Text style={styles.resultMeta} numberOfLines={1}>
                              {p.dong} · {p.process} · {p.role}
                            </Text>
                          </View>
                          <View style={styles.kindSeeker}>
                            <Text style={styles.kindSeekerText}>구직</Text>
                          </View>
                        </PressableScale>
                      ))}

                      {postHits.map((p) => (
                        <PressableScale
                          key={`post-${p.id}`}
                          onPress={() => {
                            onClose();
                            onOpenCommunity(p.kind);
                          }}
                          style={styles.resultRow}
                          accessibilityRole="button"
                          accessibilityLabel={`${COMMUNITY_LABEL[p.kind]} ${p.title}`}>
                          <View style={styles.resultIcon}>
                            <Ionicons name="chatbubble-ellipses-outline" size={16} color={tone.lime} />
                          </View>
                          <View style={styles.resultBody}>
                            <Text style={styles.resultTitle} numberOfLines={1}>
                              {p.title}
                            </Text>
                            <Text style={styles.resultMeta} numberOfLines={1}>
                              {p.author} · {ago(p.createdAt)}
                            </Text>
                          </View>
                          <View style={styles.kindSeeker}>
                            <Text style={styles.kindSeekerText}>{COMMUNITY_LABEL[p.kind]}</Text>
                          </View>
                        </PressableScale>
                      ))}
                    </>
                  ) : null}
                </>
              ) : null}

              {showEmptyChat ? (
                <View style={styles.emptyChat}>
                  <Text style={styles.emptyChatText}>
                    무엇이든 말하거나 검색해 보세요.{'\n'}전화 버튼을 누르면 AI 비서와 통화할 수 있어요.
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            {/* 녹음 중 · 받아쓰는 중 · 안내(권한/오류/음성 결과) */}
            {isRecordingUi && !call.live ? (
              <View style={styles.recBar}>
                <View style={styles.recInfo}>
                  <View style={styles.recTitleRow}>
                    <Animated.View style={[styles.recDot, { opacity: pulse }]} />
                    <Text style={styles.recText}>듣고 있어요…</Text>
                  </View>
                  <Text style={styles.recSub}>다시 누르면 멈춰요</Text>
                </View>
                <Text style={styles.recTime}>
                  {Math.floor(recSec / 60)}:{String(recSec % 60).padStart(2, '0')}
                </Text>
              </View>
            ) : transcribing && !call.live ? (
              <View style={styles.voiceBar}>
                <ActivityIndicator size="small" color={tone.lime} />
                <Text style={styles.voiceBarText}>음을 글로 바꾸는 중…</Text>
              </View>
            ) : notice && !call.live ? (
              <View style={styles.noticeRow}>
                <Ionicons name="information-circle-outline" size={15} color={tone.limeSoft} />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}

            {/* 통화 실패 안내 — 전화 버튼을 다시 누르면 새로 연결한다 */}
            {!call.live && call.state === 'error' && call.errorText ? (
              <View style={styles.callErrorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={tone.danger} />
                <Text style={styles.callErrorText}>{call.errorText}</Text>
              </View>
            ) : null}

            {/* 검색 · 음성 입력 */}
            {call.live ? (
              <View style={styles.callBar}>
                <PressableScale
                  onPress={call.toggleMute}
                  hitSlop={8}
                  haptic="medium"
                  pressedScale={0.92}
                  style={[styles.callRound, call.muted && styles.callRoundMuted]}
                  accessibilityRole="button"
                  accessibilityLabel={call.muted ? '마이크 음소거 해제' : '마이크 음소거'}>
                  <Ionicons name={call.muted ? 'mic-off' : 'mic'} size={22} color={call.muted ? '#FFFFFF' : tone.lime} />
                </PressableScale>
                <View style={styles.callBarMid}>
                  <Text style={styles.callBarText} numberOfLines={1}>
                    {call.statusHint}
                  </Text>
                </View>
                <PressableScale
                  onPress={call.hangup}
                  hitSlop={8}
                  haptic="medium"
                  pressedScale={0.92}
                  style={styles.hangupBtn}
                  accessibilityRole="button"
                  accessibilityLabel="통화 종료">
                  <Ionicons name="call" size={24} color="#FFFFFF" style={styles.hangupIcon} />
                </PressableScale>
              </View>
            ) : (
              <View style={[styles.inputRow, isRecordingUi && styles.inputRowRec]}>
                {/* 2027-01-02 대표님 지시 — 입력줄 왼쪽 반짝이(sparkles) 아이콘 제거(제미나이 로고처럼 보임).
                    다른 아이콘은 넣지 않고 왼쪽 패딩만 맞춘다. 답변 말풍선의 bubbleSpark 는 그대로 둔다. */}
                <TextInput
                  ref={inputRef}
                  value={query}
                  onChangeText={onChangeQuery}
                  onSubmitEditing={submitQuery}
                  placeholder="무엇이든 말하거나 검색..."
                  placeholderTextColor={tone.placeholder}
                  style={styles.input}
                  returnKeyType="search"
                  autoCorrect={false}
                  autoCapitalize="none"
                  editable={!isRecordingUi && !transcribing}
                  selectionColor={tone.lime}
                  accessibilityLabel="검색어 입력"
                />
                {query.length > 0 && !isRecordingUi && !transcribing ? (
                  <PressableScale
                    onPress={() => {
                      onChangeQuery('');
                      setAiResult(null);
                    }}
                    hitSlop={10}
                    haptic="selection"
                    style={styles.inputBtn}
                    accessibilityRole="button"
                    accessibilityLabel="검색어 지우기">
                    <Ionicons name="close-circle" size={19} color={tone.text3} />
                  </PressableScale>
                ) : null}

                {/* 마이크 — 녹음 중에는 빨간 펄스 + 정지 버튼 */}
                <View style={styles.micWrap}>
                  {isRecordingUi ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[styles.micHalo, { opacity: pulse, transform: [{ scale: pulse }] }]}
                    />
                  ) : null}
                  <PressableScale
                    onPress={onMicPress}
                    disabled={transcribing}
                    hitSlop={8}
                    haptic="medium"
                    pressedScale={0.9}
                    style={[styles.micBtn, isRecordingUi && styles.micBtnRec]}
                    accessibilityRole="button"
                    accessibilityLabel={isRecordingUi ? '녹음 멈추기' : '음성으로 말하기'}>
                    {transcribing ? (
                      <ActivityIndicator size="small" color={tone.lime} />
                    ) : (
                      <Ionicons
                        name={isRecordingUi ? 'stop' : 'mic'}
                        size={isRecordingUi ? 18 : 19}
                        color={isRecordingUi ? '#FFFFFF' : tone.lime}
                      />
                    )}
                  </PressableScale>
                </View>

                {/* 전화 — 라임 원형 버튼 · 누르면 AI 비서와 실시간 음성 통화 */}
                <PressableScale
                  onPress={onCallPress}
                  disabled={transcribing}
                  hitSlop={8}
                  haptic="medium"
                  pressedScale={0.9}
                  style={styles.callBtn}
                  accessibilityRole="button"
                  accessibilityLabel="AI 비서와 실시간 통화">
                  <Ionicons name="call" size={19} color={tone.onLime} />
                </PressableScale>
              </View>
            )}
          </View>

            {/* AI 비서 목소리 고르기 — 알약 아래로 뜨는 유리 패널 (통화 중에는 잠겨 열리지 않는다) */}
            {voiceMenuOpen && !voiceLocked ? (
              <View style={styles.voiceLayer} pointerEvents="box-none">
                <Pressable
                  style={styles.voiceBackdrop}
                  onPress={() => setVoiceMenuOpen(false)}
                  accessibilityLabel="목소리 목록 닫기"
                />
                <View style={styles.voicePanel} testID="voice-panel">
                  <View style={styles.voicePanelHead}>
                    <Text style={styles.voicePanelTitle}>AI 비서 목소리</Text>
                    <Text style={styles.voicePanelHint}>
                      고르면 다음 통화부터 이 목소리로 연결돼요
                    </Text>
                  </View>
                  <View style={styles.voicePanelList}>
                    {HOME_LIVE_VOICE_OPTIONS.map((opt, idx) => {
                      const active = opt.id === voiceOption.id;
                      return (
                        <PressableScale
                          key={opt.id}
                          testID={`voice-option-${opt.id}`}
                          onPress={() => selectVoice(opt.id)}
                          haptic="light"
                          pressedScale={0.98}
                          style={[styles.voiceRow, active && styles.voiceRowActive]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          aria-selected={active}
                          accessibilityLabel={`${idx + 1}번 ${opt.shortName} — ${opt.name}. ${opt.description}`}>
                          <View style={[styles.voiceNum, active && styles.voiceNumActive]}>
                            <Text style={[styles.voiceNumText, active && styles.voiceNumTextActive]}>
                              {idx + 1}
                            </Text>
                          </View>
                          <View style={styles.voiceRowBody}>
                            <View style={styles.voiceRowTitleLine}>
                              <Text style={styles.voiceRowName}>{opt.shortName}</Text>
                              {opt.isDefault ? (
                                <View style={styles.voiceTag}>
                                  <Text style={styles.voiceTagText}>기본</Text>
                                </View>
                              ) : null}
                            </View>
                            <Text style={styles.voiceRowDesc}>{opt.description}</Text>
                          </View>
                          {active ? (
                            <Ionicons name="checkmark-circle" size={21} color={tone.lime} />
                          ) : null}
                        </PressableScale>
                      );
                    })}
                  </View>
                </View>
              </View>
            ) : null}

          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = themedStyles(() => {
  const t = commandTone();
  return StyleSheet.create({
    flex: { flex: 1, justifyContent: 'flex-end' },
    backdrop: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: t.scrim,
    },
    sheetWrap: {
      width: '100%',
      alignSelf: 'center',
    },
    sheet: {
      backgroundColor: t.sheetBg,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      borderWidth: 1,
      borderBottomWidth: 0,
      borderColor: t.sheetBorder,
    },
    /* 내용 여백은 안쪽 View 가 진다 — 목소리 패널 레이어(absolute)가 시트 테두리 기준으로 꽉 차게 덮도록 시트 자체엔 padding 을 두지 않는다 */
    sheetInner: {
      paddingHorizontal: 18,
      paddingTop: 8,
    },
    headRow: {
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    handle: {
      alignSelf: 'center',
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: t.handle,
      marginBottom: 2,
    },
    headClose: {
      position: 'absolute',
      right: -6,
      top: -6,
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
    },

    /* AI 비서 목소리 알약 · 고르기 패널 (2027-01-01) */
    voicePill: {
      position: 'absolute',
      left: 0,
      top: -2,
      maxWidth: 190,
      height: 28,
      paddingHorizontal: 10,
      borderRadius: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: t.voicePillBg,
      borderWidth: 1,
      borderColor: t.voicePillBorder,
    },
    voicePillOpen: {
      backgroundColor: t.voiceRowActiveBg,
      borderColor: t.voiceRowActiveBorder,
    },
    voicePillLocked: {
      opacity: 0.55,
    },
    voicePillText: {
      fontSize: 13,
      lineHeight: 17,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: t.voicePillText,
    },
    voiceLayer: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 30,
      elevation: 30,
      paddingHorizontal: 18,
      paddingTop: 40,
    },
    voiceBackdrop: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
    voicePanel: {
      borderRadius: 22,
      paddingHorizontal: 10,
      paddingTop: 10,
      paddingBottom: 8,
      backgroundColor: t.voicePanelBg,
      borderWidth: 1,
      borderColor: t.voicePanelBorder,
      shadowColor: '#000000',
      shadowOpacity: 0.22,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: 12 },
    },
    voicePanelHead: {
      paddingHorizontal: 4,
      marginBottom: 7,
      gap: 2,
    },
    voicePanelTitle: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: t.text,
    },
    voicePanelHint: {
      fontSize: 11.5,
      lineHeight: 15,
      fontWeight: '600',
      color: t.voiceDesc,
    },
    voicePanelList: { gap: 4 },
    voiceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      paddingVertical: 6,
      paddingHorizontal: 9,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: 'transparent',
      backgroundColor: t.voiceRowBg,
    },
    voiceRowActive: {
      backgroundColor: t.voiceRowActiveBg,
      borderColor: t.voiceRowActiveBorder,
    },
    voiceNum: {
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.voiceNumBg,
    },
    voiceNumActive: { backgroundColor: t.limeFill },
    voiceNumText: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '800',
      color: t.voiceNumText,
    },
    voiceNumTextActive: { color: t.onLime },
    voiceRowBody: { flex: 1, minWidth: 0 },
    voiceRowTitleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    voiceRowName: {
      fontSize: 14.5,
      lineHeight: 19,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: t.text,
    },
    voiceTag: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 7,
      backgroundColor: t.voiceTagBg,
    },
    voiceTagText: {
      fontSize: 10,
      lineHeight: 12,
      fontWeight: '800',
      letterSpacing: 0.2,
      color: t.voiceTagText,
    },
    voiceRowDesc: {
      marginTop: 2,
      fontSize: 11.5,
      lineHeight: 15,
      fontWeight: '500',
      color: t.voiceDesc,
    },

    /* 통화 상태 알약 · 통화 조작줄 · 대화 말풍선 */
    callPill: {
      alignSelf: 'center',
      marginTop: 2,
      marginBottom: 8,
      height: 34,
      paddingHorizontal: 14,
      borderRadius: 17,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      backgroundColor: t.softLimeBg,
      borderWidth: 1,
      borderColor: t.softLimeBorder,
    },
    callDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: t.lime,
    },
    callDotSpeaking: {
      backgroundColor: t.text2,
    },
    callPillText: {
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '800',
      color: t.limeSoft,
    },
    callPillTime: {
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '900',
      color: t.lime,
      fontVariant: ['tabular-nums'],
    },
    chatBlock: {},
    bubbleRow: {
      flexDirection: 'row',
      marginTop: 8,
    },
    bubbleRowUser: {
      justifyContent: 'flex-end',
    },
    bubbleRowAi: {
      justifyContent: 'flex-start',
    },
    bubble: {
      maxWidth: '86%',
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 18,
    },
    bubbleUser: {
      backgroundColor: t.limeDim,
      borderWidth: 1,
      borderColor: t.limeLine,
      borderBottomRightRadius: 6,
    },
    bubbleAi: {
      backgroundColor: t.cardPlainBg,
      borderWidth: 1,
      borderColor: t.cardPlainBorder,
      borderBottomLeftRadius: 6,
    },
    bubbleSpark: {
      marginTop: 3,
    },
    bubbleUserText: {
      flexShrink: 1,
      fontSize: 15,
      lineHeight: 21,
      fontWeight: '700',
      color: t.text,
    },
    bubbleAiText: {
      flexShrink: 1,
      fontSize: 14.5,
      lineHeight: 21,
      fontWeight: '600',
      color: t.text,
    },
    hitList: {
      marginTop: 2,
    },
    emptyChat: {
      alignItems: 'center',
      paddingVertical: 30,
      paddingHorizontal: 18,
    },
    emptyChatText: {
      fontSize: 13,
      lineHeight: 19,
      fontWeight: '600',
      color: t.text3,
      textAlign: 'center',
    },
    callErrorRow: {
      marginBottom: 10,
      minHeight: 38,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      backgroundColor: t.dangerDim,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.errorBorder,
    },
    callErrorText: {
      flex: 1,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '600',
      color: t.text2,
    },
    callBar: {
      height: 60,
      borderRadius: 30,
      paddingHorizontal: 6,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      backgroundColor: t.inputBg,
      borderWidth: 1,
      borderColor: t.inputBorder,
    },
    callRound: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.limeDim,
      borderWidth: 1,
      borderColor: t.micBorder,
    },
    callRoundMuted: {
      backgroundColor: RED,
      borderColor: '#FF9A90',
    },
    callBarMid: {
      flex: 1,
      minWidth: 0,
      alignItems: 'center',
    },
    callBarText: {
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '700',
      color: t.text2,
      textAlign: 'center',
    },
    hangupBtn: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: RED,
    },
    hangupIcon: {
      transform: [{ rotate: '135deg' }],
    },
    callBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.limeFill,
      borderWidth: 1,
      borderColor: t.limeLine,
    },
    /* 히어로 — 큰 유리 오브 (아래에서 올라와 자리 잡는 등장 모션은 VoiceReactiveOrb 안) */
    heroStage: {
      height: HERO_ORB_STAGE_H,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orbStage: {
      width: HERO_ORB_SIZE + 8,
      height: HERO_ORB_SIZE + 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orbHaloWrap: {
      position: 'absolute',
      width: HERO_ORB_HALO,
      height: HERO_ORB_HALO,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orbHalo: {
      width: HERO_ORB_HALO,
      height: HERO_ORB_HALO,
    },
    orbBody: {
      width: HERO_ORB_SIZE,
      height: HERO_ORB_SIZE,
      borderRadius: HERO_ORB_SIZE / 2,
      overflow: 'hidden',
      backgroundColor: t.orbBody,
    },
    orbFill: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: HERO_ORB_SIZE,
      height: HERO_ORB_SIZE,
    },
    orbWave: {
      position: 'absolute',
      left: -(HERO_ORB_SIZE * (HERO_ORB_WAVE_SCALE - 1)) / 2,
      top: -(HERO_ORB_SIZE * (HERO_ORB_WAVE_SCALE - 1)) / 2,
      width: HERO_ORB_SIZE * HERO_ORB_WAVE_SCALE,
      height: HERO_ORB_SIZE * HERO_ORB_WAVE_SCALE,
    },
    orbGlowWrap: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: HERO_ORB_SIZE,
      height: HERO_ORB_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orbGlowImg: {
      width: HERO_ORB_SIZE * 1.15,
      height: HERO_ORB_SIZE * 1.15,
    },
    orbRim: {
      position: 'absolute',
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      borderRadius: HERO_ORB_SIZE / 2,
      borderWidth: 1.5,
      borderColor: t.orbRim,
    },
    inputRow: {
      height: 52,
      borderRadius: 26,
      paddingLeft: 17,
      paddingRight: 5,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: t.inputBg,
      borderWidth: 1,
      borderColor: t.inputBorder,
    },
    inputRowRec: {
      borderColor: t.inputRecBorder,
      backgroundColor: t.inputRecBg,
    },
    input: {
      flex: 1,
      minWidth: 0,
      fontSize: 16,
      lineHeight: 21,
      fontWeight: '600',
      color: t.inputText,
      paddingVertical: 0,
    },
    inputBtn: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    micWrap: {
      width: 38,
      height: 38,
      alignItems: 'center',
      justifyContent: 'center',
    },
    micBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.limeDim,
      borderWidth: 1,
      borderColor: t.micBorder,
    },
    micBtnRec: {
      backgroundColor: RED,
      borderColor: '#FF9A90',
    },
    micHalo: {
      position: 'absolute',
      width: 40,
      height: 40,
      borderRadius: 20,
      borderWidth: 2,
      borderColor: 'rgba(255,90,80,0.75)',
    },
    recBar: {
      marginTop: 8,
      minHeight: 40,
      borderRadius: 16,
      paddingLeft: 14,
      paddingRight: 14,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.softLimeBg,
      borderWidth: 1,
      borderColor: t.softLimeBorder,
    },
    recInfo: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
    recTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    recDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: RED,
    },
    recText: {
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '800',
      color: t.limeSoft,
    },
    recSub: {
      fontSize: 11.5,
      lineHeight: 15,
      fontWeight: '600',
      color: t.text3,
    },
    recTime: {
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '900',
      color: t.lime,
      fontVariant: ['tabular-nums'],
    },
    voiceBar: {
      marginTop: 8,
      height: 36,
      borderRadius: 18,
      paddingHorizontal: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.softLimeBg,
      borderWidth: 1,
      borderColor: t.softLimeBorder,
    },
    voiceBarText: {
      fontSize: 13,
      lineHeight: 17,
      fontWeight: '700',
      color: t.limeSoft,
    },
    noticeRow: {
      marginTop: 8,
      minHeight: 36,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      backgroundColor: t.noticeBg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.noticeBorder,
    },
    noticeText: {
      flex: 1,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '600',
      color: t.text2,
    },
    scroll: { marginTop: 4, flexShrink: 1 },
    /** 키보드 없이 70% 고정 높이일 때 — 남는 세로 자리를 대화 영역이 채워 입력줄이 시트 맨 아래에 붙는다 */
    scrollGrow: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
    scrollBody: { paddingBottom: 10 },
    sectionLabel: {
      marginTop: 16,
      marginBottom: 10,
      fontSize: 12.5,
      lineHeight: 16,
      fontWeight: '800',
      letterSpacing: 0.6,
      color: t.limeSoft,
    },

    /* AI 상태 */
    aiRow: {
      marginTop: 12,
      height: 44,
      borderRadius: 16,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      backgroundColor: t.softLimeBg,
      borderWidth: 1,
      borderColor: t.softLimeBorder,
    },
    aiRowText: {
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '700',
      color: t.limeSoft,
    },
    errorRow: {
      marginTop: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 14,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 7,
      backgroundColor: t.dangerDim,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.errorBorder,
    },
    errorText: {
      flex: 1,
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: '600',
      color: t.text2,
    },

    /* 실행 제안 카드 */
    proposalCard: {
      marginTop: 12,
      borderRadius: 22,
      padding: 14,
      backgroundColor: t.cardLimeBg,
      borderWidth: 1,
      borderColor: t.cardLimeBorder,
    },
    answerCard: {
      marginTop: 12,
      borderRadius: 22,
      padding: 14,
      backgroundColor: t.cardPlainBg,
      borderWidth: 1,
      borderColor: t.cardPlainBorder,
    },
    answerText: {
      marginTop: 8,
      fontSize: 15,
      lineHeight: 21,
      fontWeight: '600',
      color: t.text,
    },
    propHead: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 11,
    },
    propIcon: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.limeDim,
      borderWidth: 1,
      borderColor: t.propBorder,
    },
    propHeadText: { flex: 1, minWidth: 0 },
    propBadge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 10,
      backgroundColor: t.propBadgeBg,
    },
    propBadgeText: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '800',
      letterSpacing: 0.3,
      color: t.lime,
    },
    propTitle: {
      marginTop: 7,
      fontSize: 18.5,
      lineHeight: 24,
      fontWeight: '900',
      letterSpacing: -0.4,
      color: t.text,
    },
    propDetail: {
      marginTop: 3,
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
      color: t.text2,
    },
    propBtn: {
      marginTop: 12,
      height: 46,
      borderRadius: 23,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: t.limeFill,
    },
    propBtnText: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '900',
      letterSpacing: -0.2,
      color: t.onLime,
    },
    matchBox: {
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.matchBorder,
    },
    matchHead: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '800',
      letterSpacing: 0.2,
      color: t.limeSoft,
      marginBottom: 2,
    },
    matchEmpty: {
      marginTop: 6,
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: '600',
      color: t.text3,
    },
    matchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 9,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.divider,
    },

    resultRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      paddingVertical: 11,
      paddingHorizontal: 4,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.divider,
    },
    resultIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.limeDim,
      borderWidth: 1,
      borderColor: t.resultBorder,
    },
    resultBody: { flex: 1, minWidth: 0 },
    resultTitle: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      color: t.text,
      letterSpacing: -0.2,
    },
    resultMeta: {
      marginTop: 2,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '500',
      color: t.text3,
    },
    kindJob: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: t.limeFill,
    },
    kindJobText: { fontSize: 11.5, lineHeight: 14, fontWeight: '900', color: t.onLime },
    kindSeeker: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: t.chipBg,
      borderWidth: 1,
      borderColor: t.chipBorder,
    },
    kindSeekerText: { fontSize: 11.5, lineHeight: 14, fontWeight: '800', color: t.chipText },
    emptyBox: {
      alignItems: 'center',
      paddingVertical: 22,
      paddingHorizontal: 16,
      borderRadius: 18,
      backgroundColor: t.boxBg,
      borderWidth: 1,
      borderColor: t.boxBorder,
      borderStyle: 'dashed',
      gap: 6,
    },
    emptyTitle: {
      fontSize: 14.5,
      lineHeight: 20,
      fontWeight: '800',
      color: t.text2,
      textAlign: 'center',
    },
    emptySub: {
      fontSize: 12.5,
      lineHeight: 18,
      fontWeight: '500',
      color: t.text3,
      textAlign: 'center',
    },
  });
});

export default HomeCommandSheet;
