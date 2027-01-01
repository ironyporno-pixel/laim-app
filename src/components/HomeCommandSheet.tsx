import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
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
  withTiming,
} from 'react-native-reanimated';

import { ago } from './CommunityCard';
import { PressableScale } from './PressableScale';
import { ApiClientError, apiHomeCommand, apiHomeTranscribe } from '@/api/client';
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
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { SPATIAL, payManShort } from '@/theme/spatial';

type QuickId = 'scan' | 'level' | 'ruler' | 'calc';

const QUICK_ACTIONS: { id: QuickId | 'write'; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { id: 'scan', label: '3D 스캔', icon: 'cube-outline' },
  { id: 'level', label: '레이저 레벨', icon: 'git-commit-outline' },
  { id: 'ruler', label: 'AR 줄자', icon: 'resize-outline' },
  { id: 'calc', label: '물량 계산', icon: 'calculator-outline' },
  { id: 'write', label: '공고 쓰기', icon: 'create-outline' },
];

const COMMUNITY_LABEL: Record<CommunityKind, string> = {
  review: '현장톡',
  pay: '단가·일당',
  warn: '주의·미수금',
  sos: '현장 SOS',
  tip: '시공 노하우',
  market: '장터·나눔',
  promo: '팀·업체 홍보',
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

/* ── 목소리 반응 미니 유리 오브 (시트 안 녹음 중) ── */
const VOICE_ORB_SIZE = 54;
const VOICE_ORB_HALO = 96;
const VOICE_ORB_WAVE_SCALE = 1.5;
const VOICE_ORB_SWING = VOICE_ORB_MAX_SCALE - VOICE_ORB_MIN_SCALE;
/** 시트는 항상 어두운 스모크 유리 — OrbDockButton 의 다크 오브 PNG 를 그대로 재사용한다 */
const VOICE_ORB_ART = {
  base: require('../../assets/orb/orb-liquid-dark.png'),
  glassBack: require('../../assets/orb/orb-glass-back-dark.png'),
  wave: require('../../assets/orb/orb-wave-front.png'),
  back: require('../../assets/orb/orb-wave-back.png'),
  glassFront: require('../../assets/orb/orb-glass-front-dark.png'),
  halo: require('../../assets/orb/orb-halo-dark.png'),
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
 * 목소리 반응 미니 유리 오브 — 녹음 중 말소리 크기(recState.metering, dBFS)에 맞춰 실시간으로 반응한다.
 *  · 구슬 본체가 부풀고(scale 1.00 → 1.18 · voiceMeter.VOICE_ORB_MAX_SCALE),
 *  · 안쪽 라임 물결·광원이 밝아지고(물결 opacity·광원 opacity/scale),
 *  · 바깥 라임 halo 가 숨 쉬듯 퍼지고(opacity·scale) 유리 림이 밝아진다.
 *  · dBFS 는 부모(HomeCommandSheet)에서 그대로 받아 여기서 smoothVoiceLevel 로 스무딩한 뒤
 *    withTiming 으로 UI 스레드에 넘긴다 — React 상태 업데이트를 늘리지 않는다.
 *  · metering 이 undefined 인 기기·웹: 은은한 호흡(0.14 ↔ 0.42 · 1.1초) 폴백.
 *  · '동작 줄이기'(reduceMotion): 애니메이션을 멈추고 정지 상태(scale 1.0)로 둔다.
 *  · 녹음이 끝나거나 시트가 닫히면(running=false) 레벨을 곧바로 0으로 되돌린다.
 */
function VoiceReactiveOrb({
  db,
  running,
  reduceMotion,
}: {
  /** expo-audio metering dBFS (없으면 undefined) */
  db?: number;
  running: boolean;
  reduceMotion: boolean;
}) {
  /** 목소리 레벨 0~1 (스무딩된 값) */
  const lvl = useSharedValue(0);
  /** 앞·뒤 물결의 좌우 출렁임 위상 0~1 — OrbDockButton 과 같은 사인 왕복 */
  const waveA = useSharedValue(0.5);
  const waveB = useSharedValue(0.5);
  const smoothRef = useRef(0);
  const hasMeter = hasMetering(db);

  // 물결 출렁임 — 녹음 중이고 동작 줄이기가 아니면 앞 1.15초 · 뒤 1.65초 주기로 은은하게 흔들린다
  useEffect(() => {
    if (!running || reduceMotion) {
      cancelAnimation(waveA);
      cancelAnimation(waveB);
      waveA.value = 0.5;
      waveB.value = 0.5;
      return;
    }
    waveA.value = 0;
    waveA.value = withRepeat(withTiming(1, { duration: 1150, easing: REasing.inOut(REasing.sin) }), -1, true);
    waveB.value = 0;
    waveB.value = withRepeat(withTiming(1, { duration: 1650, easing: REasing.inOut(REasing.sin) }), -1, true);
    return () => {
      cancelAnimation(waveA);
      cancelAnimation(waveB);
    };
  }, [running, reduceMotion, waveA, waveB]);

  // 레벨 — metering 이 오면(80ms 폴링) 비대칭 스무딩 후 withTiming, 없으면 은은한 호흡 폴백
  useEffect(() => {
    if (!running) {
      smoothRef.current = 0;
      cancelAnimation(lvl);
      lvl.value = reduceMotion ? 0 : withTiming(0, { duration: 160, easing: REasing.out(REasing.quad) });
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
  }, [running, reduceMotion, hasMeter, db, lvl]);

  useEffect(
    () => () => {
      cancelAnimation(lvl);
      cancelAnimation(waveA);
      cancelAnimation(waveB);
    },
    [lvl, waveA, waveB],
  );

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
        { translateX: (a - 0.5) * 10 },
        { translateY: (0.5 - a) * 2.4 },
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
        { translateX: (0.5 - b) * 9 },
        { translateY: (b - 0.5) * 2.2 },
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
    <View
      style={styles.orbStage}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Reanimated.View style={[styles.orbHaloWrap, haloStyle]}>
        <Image source={VOICE_ORB_ART.halo} style={styles.orbHalo} resizeMode="contain" />
      </Reanimated.View>
      <Reanimated.View style={[styles.orbBody, orbStyle]}>
        {/* 담백한 스모크 유리 몸통 */}
        <Image source={VOICE_ORB_ART.base} style={styles.orbFill} resizeMode="cover" />
        {/* 물결 뒤 유리 볼륨 */}
        <AnimatedImage source={VOICE_ORB_ART.glassBack} style={[styles.orbFill, glassStyle]} resizeMode="cover" />
        {/* 안쪽 라임 광원 — 말소리 크기에 따라 밝아진다 */}
        <Reanimated.View style={[styles.orbGlowWrap, glowStyle]}>
          <Image source={VOICE_ORB_ART.halo} style={styles.orbGlowImg} resizeMode="contain" />
        </Reanimated.View>
        {/* 뒤·앞 물결 — 출렁이며 밝아진다 */}
        <AnimatedImage source={VOICE_ORB_ART.back} style={[styles.orbWave, waveBackStyle]} resizeMode="stretch" />
        <AnimatedImage source={VOICE_ORB_ART.wave} style={[styles.orbWave, waveFrontStyle]} resizeMode="stretch" />
        {/* 물결 앞 유리 굴절 베젤 */}
        <AnimatedImage source={VOICE_ORB_ART.glassFront} style={[styles.orbFill, glassStyle]} resizeMode="cover" />
        {/* 라임 유리 림 */}
        <Reanimated.View style={[styles.orbRim, rimStyle]} />
      </Reanimated.View>
    </View>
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
  /** 최근 올라온 구인 — 검색어가 없을 때 '요즘 올라온 구인'에 보여 줄 목록 */
  recentJobs: Job[];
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
export function HomeCommandSheet({
  visible,
  onClose,
  jobs,
  seekers,
  posts,
  recentJobs,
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
}: HomeCommandSheetProps) {
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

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
      // 이미 말을 제출했거나 바로 녹음을 시작할 거면 키보드를 띄우지 않는다
      if (!start && !autoRecord) {
        const t = setTimeout(() => inputRef.current?.focus(), 120);
        return () => clearTimeout(t);
      }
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
  const innerW = sheetMaxW - 36;
  const tileW = Math.floor((innerW - 20) / 3);

  const pressQuick = (id: QuickId | 'write') => {
    onClose();
    if (id === 'write') onWriteJob();
    else onQuickTool(id);
  };

  const openMatchedJob = (jobId: string) => {
    onClose();
    onOpenJob(jobId);
  };

  // 2027-01-01 긴급 수정 — 보이지 않을 때는 Modal 자체를 그리지 않는다.
  // (iOS 에서 투명 Modal 이 남아 뒤 화면의 터치·스크롤을 가로채는 일을 원천 차단)
  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="검색 시트 닫기" />
        <View style={[styles.sheetWrap, { maxWidth: sheetMaxW }]}>
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]}>
            <View style={styles.handle} />

            {/* 검색 · 음성 입력 */}
            <View style={[styles.inputRow, isRecordingUi && styles.inputRowRec]}>
              <Ionicons name="sparkles" size={18} color={SPATIAL.lime} />
              <TextInput
                ref={inputRef}
                value={query}
                onChangeText={onChangeQuery}
                onSubmitEditing={() => {
                  if (showMatch && showMatch.intent.action !== 'answer' && showMatch.intent.action !== 'search') {
                    runIntent(showMatch.intent);
                  }
                }}
                placeholder="무엇이든 말하거나 검색..."
                placeholderTextColor="rgba(255,255,255,0.42)"
                style={styles.input}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                editable={!isRecordingUi && !transcribing}
                selectionColor={SPATIAL.lime}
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
                  <Ionicons name="close-circle" size={19} color={SPATIAL.text3} />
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
                    <ActivityIndicator size="small" color={SPATIAL.lime} />
                  ) : (
                    <Ionicons
                      name={isRecordingUi ? 'stop' : 'mic'}
                      size={isRecordingUi ? 18 : 19}
                      color={isRecordingUi ? '#FFFFFF' : SPATIAL.lime}
                    />
                  )}
                </PressableScale>
              </View>

              <PressableScale
                onPress={onClose}
                hitSlop={10}
                haptic="light"
                style={styles.inputBtn}
                accessibilityRole="button"
                accessibilityLabel="닫기">
                <Ionicons name="close" size={20} color={SPATIAL.text2} />
              </PressableScale>
            </View>

            {/* 녹음 중 · 받아쓰는 중 · 안내(권한/오류/음성 결과) */}
            {isRecordingUi ? (
              <View style={styles.recBar}>
                {/* 목소리 볼륨(expo-audio metering)에 맞춰 부풀고 밝아지는 미니 유리 오브 */}
                <VoiceReactiveOrb db={recState.metering} running={isRecordingUi} reduceMotion={reduceMotion} />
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
            ) : transcribing ? (
              <View style={styles.voiceBar}>
                <ActivityIndicator size="small" color={SPATIAL.lime} />
                <Text style={styles.voiceBarText}>음을 글로 바꾸는 중…</Text>
              </View>
            ) : notice ? (
              <View style={styles.noticeRow}>
                <Ionicons name="information-circle-outline" size={15} color={SPATIAL.limeSoft} />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : !trimmed ? (
              <Text style={styles.hint}>
                ‘3D 스캔’ · ‘송파 도배 급구’ · ‘내일 목수 공고 올려줘’ 처럼 말하거나 입력해 보세요.
              </Text>
            ) : null}

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollBody}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              {trimmed ? (
                <>
                  {/* AI 해석 중 */}
                  {aiLoading ? (
                    <View style={styles.aiRow}>
                      <ActivityIndicator size="small" color={SPATIAL.lime} />
                      <Text style={styles.aiRowText}>AI가 뜻을 살펴보는 중…</Text>
                    </View>
                  ) : null}

                  {/* AI · 규칙이 잡은 실행 제안 카드 */}
                  {showMatch && card ? (
                    showMatch.intent.action === 'answer' ? (
                      <View style={styles.answerCard}>
                        <View style={styles.propHead}>
                          <View style={styles.propBadge}>
                            <Ionicons name="sparkles" size={11} color={SPATIAL.lime} />
                            <Text style={styles.propBadgeText}>{showMatch.source === 'ai' ? 'AI 답변' : '안내'}</Text>
                          </View>
                        </View>
                        <Text style={styles.answerText}>{card.detail}</Text>
                      </View>
                    ) : (
                      <View style={styles.proposalCard}>
                        <View style={styles.propHead}>
                          <View style={styles.propIcon}>
                            <Ionicons name={intentIcon(showMatch.intent)} size={16} color={SPATIAL.lime} />
                          </View>
                          <View style={styles.propHeadText}>
                            <View style={styles.propBadge}>
                              <Ionicons
                                name={showMatch.source === 'ai' ? 'sparkles' : 'flash-outline'}
                                size={11}
                                color={SPATIAL.lime}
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
                            <Ionicons name="arrow-forward" size={16} color={SPATIAL.onLime} />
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
                                    <Ionicons name="briefcase-outline" size={16} color={SPATIAL.lime} />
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
                                  <Ionicons name="chevron-forward" size={15} color={SPATIAL.text4} />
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
                      <Ionicons name="alert-circle-outline" size={15} color={SPATIAL.danger} />
                      <Text style={styles.errorText}>
                        AI 해석은 지금 어려워요 — 아래 글자 검색 결과를 보여 드려요. ({aiErrorText})
                      </Text>
                    </View>
                  ) : null}

                  <Text style={styles.sectionLabel}>검색 결과</Text>
                  {!hasHits ? (
                    <View style={styles.emptyBox}>
                      <Ionicons name="search-outline" size={22} color={SPATIAL.text4} />
                      <Text style={styles.emptyTitle}>'{searchText}' 에 맞는 글이 없어요</Text>
                      <Text style={styles.emptySub}>다른 검색어를 입력하거나 아래 빠른 실행을 눌러 보세요.</Text>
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
                        <Ionicons name="briefcase-outline" size={16} color={SPATIAL.lime} />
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
                        <Ionicons name="person-outline" size={16} color={SPATIAL.lime} />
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
                        <Ionicons name="chatbubble-ellipses-outline" size={16} color={SPATIAL.lime} />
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

              <Text style={styles.sectionLabel}>빠른 실행</Text>
              <View style={styles.tileWrap}>
                {QUICK_ACTIONS.map((a) => (
                  <PressableScale
                    key={a.id}
                    onPress={() => pressQuick(a.id)}
                    haptic="light"
                    style={[styles.tile, { width: tileW }]}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}>
                    <View style={styles.tileIcon}>
                      <Ionicons name={a.icon} size={19} color={SPATIAL.lime} />
                    </View>
                    <Text style={styles.tileLabel} numberOfLines={1}>
                      {a.label}
                    </Text>
                  </PressableScale>
                ))}
              </View>

              {!trimmed && recentJobs.length > 0 ? (
                <>
                  <Text style={styles.sectionLabel}>요즘 올라온 구인</Text>
                  {recentJobs.map((j) => (
                    <PressableScale
                      key={`recent-${j.id}`}
                      onPress={() => openMatchedJob(j.id)}
                      style={styles.resultRow}
                      accessibilityRole="button"
                      accessibilityLabel={`구인 ${j.title}`}>
                      <View style={styles.resultIcon}>
                        <Ionicons name="briefcase-outline" size={16} color={SPATIAL.lime} />
                      </View>
                      <View style={styles.resultBody}>
                        <Text style={styles.resultTitle} numberOfLines={1}>
                          {j.title}
                        </Text>
                        <Text style={styles.resultMeta} numberOfLines={1}>
                          {j.dong} · {j.process}
                        </Text>
                      </View>
                      <Text style={styles.payText}>{payManShort(j.payAmount)}</Text>
                    </PressableScale>
                  ))}
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: SPATIAL.scrim,
  },
  sheetWrap: {
    width: '100%',
    alignSelf: 'center',
  },
  sheet: {
    maxHeight: '86%',
    backgroundColor: '#0A0F0C',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(200,255,62,0.16)',
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginBottom: 12,
  },
  inputRow: {
    height: 52,
    borderRadius: 26,
    paddingLeft: 14,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  inputRowRec: {
    borderColor: 'rgba(255,90,80,0.65)',
    backgroundColor: 'rgba(255,90,80,0.08)',
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: SPATIAL.text,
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
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.38)',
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
  hint: {
    marginTop: 9,
    marginHorizontal: 4,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: SPATIAL.text3,
  },
  recBar: {
    marginTop: 8,
    minHeight: 66,
    borderRadius: 24,
    paddingLeft: 8,
    paddingRight: 14,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(200,255,62,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.26)',
  },
  recInfo: { flex: 1, minWidth: 0 },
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
    color: SPATIAL.limeSoft,
  },
  recSub: {
    marginTop: 3,
    marginLeft: 15,
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    color: SPATIAL.text3,
  },
  recTime: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '900',
    color: SPATIAL.lime,
    fontVariant: ['tabular-nums'],
  },
  /* 목소리 반응 미니 유리 오브 */
  orbStage: {
    width: VOICE_ORB_SIZE + 8,
    height: VOICE_ORB_SIZE + 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbHaloWrap: {
    position: 'absolute',
    width: VOICE_ORB_HALO,
    height: VOICE_ORB_HALO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbHalo: {
    width: VOICE_ORB_HALO,
    height: VOICE_ORB_HALO,
  },
  orbBody: {
    width: VOICE_ORB_SIZE,
    height: VOICE_ORB_SIZE,
    borderRadius: VOICE_ORB_SIZE / 2,
    overflow: 'hidden',
    backgroundColor: '#0B140E',
  },
  orbFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: VOICE_ORB_SIZE,
    height: VOICE_ORB_SIZE,
  },
  orbWave: {
    position: 'absolute',
    left: -(VOICE_ORB_SIZE * (VOICE_ORB_WAVE_SCALE - 1)) / 2,
    top: -(VOICE_ORB_SIZE * (VOICE_ORB_WAVE_SCALE - 1)) / 2,
    width: VOICE_ORB_SIZE * VOICE_ORB_WAVE_SCALE,
    height: VOICE_ORB_SIZE * VOICE_ORB_WAVE_SCALE,
  },
  orbGlowWrap: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: VOICE_ORB_SIZE,
    height: VOICE_ORB_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbGlowImg: {
    width: VOICE_ORB_SIZE * 1.15,
    height: VOICE_ORB_SIZE * 1.15,
  },
  orbRim: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    borderRadius: VOICE_ORB_SIZE / 2,
    borderWidth: 1.5,
    borderColor: 'rgba(200,255,62,0.85)',
  },
  voiceBar: {
    marginTop: 8,
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(200,255,62,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.24)',
  },
  voiceBarText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
    color: SPATIAL.limeSoft,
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
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  noticeText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: SPATIAL.text2,
  },
  scroll: { marginTop: 4 },
  scrollBody: { paddingBottom: 10 },
  sectionLabel: {
    marginTop: 16,
    marginBottom: 10,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: SPATIAL.limeSoft,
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
    backgroundColor: 'rgba(200,255,62,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.22)',
  },
  aiRowText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    color: SPATIAL.limeSoft,
  },
  errorRow: {
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: SPATIAL.dangerDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,138,122,0.4)',
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: SPATIAL.text2,
  },

  /* 실행 제안 카드 */
  proposalCard: {
    marginTop: 12,
    borderRadius: 22,
    padding: 14,
    backgroundColor: 'rgba(200,255,62,0.075)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.32)',
  },
  answerCard: {
    marginTop: 12,
    borderRadius: 22,
    padding: 14,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  answerText: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: SPATIAL.text,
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
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.34)',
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
    backgroundColor: 'rgba(200,255,62,0.14)',
  },
  propBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
    color: SPATIAL.lime,
  },
  propTitle: {
    marginTop: 7,
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '900',
    letterSpacing: -0.4,
    color: SPATIAL.text,
  },
  propDetail: {
    marginTop: 3,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: SPATIAL.text2,
  },
  propBtn: {
    marginTop: 12,
    height: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: SPATIAL.lime,
  },
  propBtnText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '900',
    letterSpacing: -0.2,
    color: SPATIAL.onLime,
  },
  matchBox: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(200,255,62,0.18)',
  },
  matchHead: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
    color: SPATIAL.limeSoft,
    marginBottom: 2,
  },
  matchEmpty: {
    marginTop: 6,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: SPATIAL.text3,
  },
  matchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },

  tileWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    paddingVertical: 13,
    paddingHorizontal: 6,
    borderRadius: 18,
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: SPATIAL.limeLine,
  },
  tileLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: SPATIAL.text,
    letterSpacing: -0.1,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  resultIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.22)',
  },
  resultBody: { flex: 1, minWidth: 0 },
  resultTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: SPATIAL.text,
    letterSpacing: -0.2,
  },
  resultMeta: {
    marginTop: 2,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: SPATIAL.text3,
  },
  kindJob: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: SPATIAL.lime,
  },
  kindJobText: { fontSize: 11.5, lineHeight: 14, fontWeight: '900', color: SPATIAL.onLime },
  kindSeeker: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  kindSeekerText: { fontSize: 11.5, lineHeight: 14, fontWeight: '800', color: SPATIAL.text2 },
  payText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '900',
    color: SPATIAL.lime,
    letterSpacing: -0.2,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 22,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderStyle: 'dashed',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '800',
    color: SPATIAL.text2,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
    color: SPATIAL.text3,
    textAlign: 'center',
  },
});

export default HomeCommandSheet;
