/**
 * 라임 현장 도구 · 매핑 (매드매퍼 프로젝터 자동 보정 · 2대 엣지 블렌딩 · 가운데 정렬 코치)
 *
 * 순수 RN + 이미 설치된 패키지(expo-image-picker · expo-file-system · expo-image · AsyncStorage)만 쓴다.
 * 새 네이티브 모듈은 없다 → OTA 로 바로 동작한다.
 *
 *  · 맨 위 「현장 상황 파악」 — 프로젝터 대수 · 벽면 형태 · 현재 상태를 고르면 먼저 볼 서브 탭과
 *    1단계부터 따라 하는 순서를 바로 안내한다 (계산은 src/domain/projectionMapping.ts).
 *  · ① 보정 · 4점 — 사진 위 4개 핀(TL·TR·BR·BL) 터치 드래그 → 정규화/픽셀 좌표 → SVG 마스크 · Quad JSON · OSC 스크립트.
 *  · ② 엣지 블렌딩 — 해상도 · 배치 · 겹침% · 감마 · 커브 → 캔버스/Input Rect · 밝기 곡선 미니 그래프.
 *  · ③ 가운데 정렬 — 고정 A·조정 B 다이어그램 + 증상별 진단 카드 6종 + 5단계 인터랙티브 체크리스트.
 *  · ④ 패턴 · 가이드 — 4모서리 마커 + 중앙 십자선 패턴 전체화면 미리보기 + 현장 사용 순서 3단계.
 *  · 🤖 AI 카메라 진단 · 음성 코치 — 사진을 한 장 찍거나 앨범에서 고르면 라임 서버(Gemini Vision)가
 *     매드매퍼 보정 상태를 진단해 한국어 음성(expo-speech)으로 읽어 준다.
 *  · 🎥 실시간 AI 코칭 — 셔터 없이 카메라를 계속 비추면 4~6초마다 프레임을 잡아 자동으로 진단·음성 코칭.
 *     세션 횟수 제한 없이 「나오기」·「일시정지」 또는 거의 맞을 때(aligned)까지 이어 가고,
 *     API·네트워크 응답이 3번 연속 실패하면 잠시 멈춘다.
 *  · 📞 AI와 말하며 맞추기 (Live) — Gemini Live 로 카메라 영상과 목소리를 실시간으로 주고받는 양방향 통화 코칭.
 *     토큰(POST /api/mapping/live-token) · 카메라 프레임 · 실시간 PCM 마이크(expo-audio AudioStream) ·
 *     AI 음성 재생은 src/components/GeminiLiveCoachModal.tsx · src/domain/geminiLive.ts 에 있다.
 *     expo-audio 네이티브 모듈이 없는 빌드(20 이전)·웹에서는 이 버튼을 누르면 기존 「실시간 AI 코칭」으로 폴백한다.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Speech from 'expo-speech';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import {
  ALIGNMENT_STEPS,
  ALIGNMENT_SYMPTOMS,
  BLEND_CURVES,
  BLEND_GAMMA_MAX,
  BLEND_GAMMA_MIN,
  BLEND_OVERLAP_MAX,
  BLEND_OVERLAP_MIN,
  CORNER_KEYS,
  DIAGNOSE_STATUS_LABELS,
  LIVE_COACH_AFTER_SPEECH_MS,
  LIVE_COACH_ALIGNED_MESSAGE,
  LIVE_COACH_ERROR_PAUSE_MESSAGE,
  LIVE_COACH_ERROR_RETRY_MS,
  LIVE_COACH_FRAME_MAX_SIDE,
  LIVE_COACH_FRAME_QUALITY,
  LIVE_COACH_MIN_INTERVAL_MS,
  LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS,
  MappingDiagnoseError,
  CORNER_LABELS,
  CORNER_NAMES_KO,
  DEFAULT_BLEND_SETTINGS,
  DEFAULT_VOICE_SETTINGS,
  EMPTY_SITUATION,
  OUTPUT_RESOLUTIONS,
  SITUATION_OPTIONS,
  VOICE_PITCH_OPTIONS,
  VOICE_PREVIEW_TEXT,
  VOICE_RATE_OPTIONS,
  arrangementLabel,
  appendAnswerNote,
  blendSideLabel,
  buildBlendShareText,
  buildDiagnoseContext,
  buildMappingJsonText,
  buildMaskSvg,
  buildOscScript,
  buildSituationPlan,
  buildSpeechOptions,
  calculateEdgeBlend,
  clamp,
  clamp01,
  createDefaultQuad,
  diagnoseMappingPhoto,
  estimateSpeechMs,
  formatBlendRect,
  hasDiagnoseExtras,
  liveCoachNextDelayMs,
  liveCoachStepAfterResult,
  pickKoreanVoices,
  quadHealth,
  quadToPixels,
  resolutionByKey,
  shouldPauseLiveCoachForErrors,
  sanitizeVoiceSettings,
  voiceQualityLabel,
  voiceSettingsSummary,
  type AlignmentSymptom,
  type BlendArrangement,
  type BlendCurveKey,
  type BlendProjector,
  type BlendSettings,
  type CornerKey,
  type DiagnoseResult,
  type DiagnoseStatus,
  type EdgeBlendResult,
  type KoreanVoice,
  type MappingSituation,
  type MappingSubTabKey,
  type MappingVoiceSettings,
  type OutputResKey,
  type Pt,
  type Quad,
} from '@/domain/projectionMapping';
import type { GeminiLiveCoachProps } from '@/components/GeminiLiveCoachModal';
import { LIVE_NO_AUDIO_MODULE_MESSAGE } from '@/domain/geminiLive';
import { compressPhotoForDiagnose } from '@/utils/mappingPhoto';
import { pickScanImages } from '@/utils/scanPhotoPicker';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';

/**
 * 📞 Gemini Live 통화 코치 모달은 expo-audio 네이티브 모듈(빌드 20+)이 있을 때만 불러온다.
 *  · 빌드 20+ : expo-audio 58 의 useAudioStream(실시간 PCM) · createAudioPlayer 로 양방향 통화
 *  · 빌드 19 이하 · 웹 : expo-audio 가 없으므로 require 가 실패 → null → 기존 「실시간 AI 코칭」으로 폴백
 *  (정적 import 하면 그 빌드에서 앱 시작과 동시에 크래시하므로 반드시 try/catch 안에서 require 한다)
 *  ※ 이 함수는 매핑 탭 진입 시(렌더·useMemo)가 아니라 「📞 AI와 말하며 맞추기 (Live)」 버튼을 누른
 *    startLiveCall() 안에서만 부른다. 진입 시 로드하면 useAudioStream 이 네이티브 AudioStream 을
 *    만들면서 즉시 충돌한다(2026-12-26 fec9565 회귀).
 */
function loadLiveCoachModal(): React.ComponentType<GeminiLiveCoachProps> | null {
  if (Platform.OS === 'web') return null;
  try {
    const audio = require('expo-audio') as {
      useAudioStream?: unknown;
      createAudioPlayer?: unknown;
      AudioModule?: { AudioStream?: unknown } | null;
    } | null;
    if (!audio || typeof audio.useAudioStream !== 'function' || typeof audio.createAudioPlayer !== 'function') return null;
    // JS 내보내기(함수)만 있고 이 빌드의 네이티브 AudioStream 클래스가 없으면 useAudioStream 이 마운트 즉시 던진다
    if (typeof audio.AudioModule?.AudioStream !== 'function') return null;
    const mod = require('@/components/GeminiLiveCoachModal') as typeof import('@/components/GeminiLiveCoachModal');
    return mod?.GeminiLiveCoachModal ?? null;
  } catch {
    return null;
  }
}

/**
 * 📞 Gemini Live 통화 모달이 렌더·생명주기에서 예외(예: 네이티브 AudioStream 초기화 실패)를 내도
 * 매핑 도구 전체가 크래시하지 않게 감싸는 에러 경계 — 실패하면 모달을 내리고 기존 실시간 AI 코칭으로 폴백한다.
 */
class LiveCoachBoundary extends React.Component<{ onError: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    try {
      this.props.onError();
    } catch {
      // 무시
    }
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const MAPPING_STORE_KEY = 'laim:mapping:v1';
const MAPPING_FILES_DIR = 'laim-mapping';
const PIN_HIT = 44;
const MAX_PHOTO_H = 400;
const DIAG_PAD = 12;
const MAX_SAVED_STEPS = ALIGNMENT_STEPS.length;

const SUB_TABS: {
  key: MappingSubTabKey;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}[] = [
  { key: 'fix', label: '① 보정 · 4점', icon: 'scan-outline' },
  { key: 'blend', label: '② 엣지 블렌딩', icon: 'contrast-outline' },
  { key: 'coach', label: '③ 가운데 정렬', icon: 'move-outline' },
  { key: 'guide', label: '④ 패턴 · 가이드', icon: 'grid-outline' },
];

const QUAD_EDGES: [CornerKey, CornerKey][] = [
  ['tl', 'tr'],
  ['tr', 'br'],
  ['br', 'bl'],
  ['bl', 'tl'],
];

type PhotoInfo = { uri: string; width: number; height: number };

type StoredMapping = {
  outKey: OutputResKey;
  arrangement: BlendArrangement;
  overlapPercent: number;
  gamma: number;
  curve: BlendCurveKey;
  steps: string[];
  situation: MappingSituation;
  /** 자동 음성 안내 (기본 ON) */
  voiceOn: boolean;
  /** 한국어 목소리 · 속도 · 높낮이 (기본: 기기 기본 목소리 · 0.98 · 1.0) */
  voice: MappingVoiceSettings;
};

function defaultStored(): StoredMapping {
  return {
    outKey: '1080p',
    arrangement: DEFAULT_BLEND_SETTINGS.arrangement,
    overlapPercent: DEFAULT_BLEND_SETTINGS.overlapPercent,
    gamma: DEFAULT_BLEND_SETTINGS.gamma,
    curve: DEFAULT_BLEND_SETTINGS.curve,
    steps: [],
    situation: EMPTY_SITUATION,
    voiceOn: true,
    voice: { ...DEFAULT_VOICE_SETTINGS },
  };
}

function parseStored(raw: string | null): StoredMapping {
  const base = defaultStored();
  if (!raw) return base;
  try {
    const o = JSON.parse(raw) as Partial<StoredMapping> & { situation?: Partial<MappingSituation> };
    const outKey: OutputResKey = OUTPUT_RESOLUTIONS.some((r) => r.key === o.outKey)
      ? (o.outKey as OutputResKey)
      : base.outKey;
    const arrangement: BlendArrangement = o.arrangement === 'vertical' ? 'vertical' : 'horizontal';
    const curve: BlendCurveKey = o.curve === 'smoothstep' || o.curve === 'cosine' ? o.curve : 'linear';
    const overlapPercent = clamp(Number(o.overlapPercent ?? base.overlapPercent), BLEND_OVERLAP_MIN, BLEND_OVERLAP_MAX);
    const gamma = clamp(Number(o.gamma ?? base.gamma), BLEND_GAMMA_MIN, BLEND_GAMMA_MAX);
    const steps = Array.isArray(o.steps)
      ? o.steps.filter((s): s is string => typeof s === 'string' && ALIGNMENT_STEPS.some((st) => st.id === s))
      : [];
    const pj = o.situation?.projectors;
    const wl = o.situation?.wall;
    const st = o.situation?.state;
    const situation: MappingSituation = {
      projectors: pj === 'one' || pj === 'two-h' || pj === 'two-v' ? pj : null,
      wall: wl === 'flat' || wl === 'corner' || wl === 'curved' ? wl : null,
      state: st === 'fresh' || st === 'center' || st === 'brightness' ? st : null,
    };
    return {
      outKey,
      arrangement,
      overlapPercent,
      gamma,
      curve,
      steps,
      situation,
      voiceOn: o.voiceOn !== false,
      voice: sanitizeVoiceSettings(o.voice),
    };
  } catch {
    return base;
  }
}

function tapHaptic() {
  if (Platform.OS !== 'web') {
    Haptics.selectionAsync().catch(() => {});
  }
}

function webClipboard(): { writeText?: (t: string) => Promise<void> } | null {
  const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } } }).navigator;
  return nav?.clipboard ?? null;
}

/** 기기 문서 폴더(laim-mapping/)에 파일을 쓰고 공유 시트로 보낸다. 실패하면 텍스트 공유로 넘어간다 */
async function saveAndShareFile(
  fileName: string,
  text: string,
  title: string,
): Promise<'file' | 'text' | 'clipboard' | 'fail'> {
  if (Platform.OS !== 'web') {
    try {
      const dir = new Directory(Paths.document, MAPPING_FILES_DIR);
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const file = new File(dir, fileName);
      if (!file.exists) file.create({ intermediates: true, overwrite: true });
      await file.write(text);
      await Share.share({ url: file.uri, title });
      return 'file';
    } catch {
      // 파일 저장·공유 실패 → 텍스트 공유로
    }
  }
  return shareText(text, title);
}

async function shareText(text: string, title: string): Promise<'text' | 'clipboard' | 'fail'> {
  if (Platform.OS === 'web') {
    const clip = webClipboard();
    if (clip?.writeText) {
      try {
        await clip.writeText(text);
        return 'clipboard';
      } catch {
        return 'fail';
      }
    }
    return 'fail';
  }
  try {
    await Share.share({ message: text, title });
    return 'text';
  } catch {
    return 'fail';
  }
}

/** AI 진단 상태 배지 색 — aligned 초록(라임) · needs_adjust 앰버(gold) · retake 주황(danger) */
function diagnoseStatusTone(status: DiagnoseStatus): {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  fg: string;
  bg: string;
  border: string;
} {
  if (status === 'aligned') {
    return {
      label: DIAGNOSE_STATUS_LABELS.aligned,
      icon: 'checkmark-circle',
      fg: colors.limeInk,
      bg: colors.limeDim,
      border: colors.limeLine,
    };
  }
  if (status === 'retake') {
    return {
      label: DIAGNOSE_STATUS_LABELS.retake,
      icon: 'camera-reverse-outline',
      fg: colors.danger,
      bg: colors.dangerDim,
      border: colors.danger,
    };
  }
  return {
    label: DIAGNOSE_STATUS_LABELS.needs_adjust,
    icon: 'construct-outline',
    fg: colors.gold,
    bg: colors.inset,
    border: colors.gold,
  };
}

export function MappingTool() {
  useThemeVersion();
  const insets = useSafeAreaInsets();

  const [sub, setSub] = useState<MappingSubTabKey>('fix');

  // ── 현장 상황 파악 ──
  const [situation, setSituation] = useState<MappingSituation>(EMPTY_SITUATION);

  // ── 엣지 블렌딩 설정 ──
  const [outKey, setOutKey] = useState<OutputResKey>('1080p');
  const [arrangement, setArrangement] = useState<BlendArrangement>('horizontal');
  const [overlapPercent, setOverlapPercent] = useState(DEFAULT_BLEND_SETTINGS.overlapPercent);
  const [gamma, setGamma] = useState(DEFAULT_BLEND_SETTINGS.gamma);
  const [curve, setCurve] = useState<BlendCurveKey>('linear');

  // ── 체크리스트 ──
  const [checkedSteps, setCheckedSteps] = useState<string[]>([]);

  // ── 사진 · 4점 핀 ──
  const [photo, setPhoto] = useState<PhotoInfo | null>(null);
  const [quad, setQuad] = useState<Quad>(() => createDefaultQuad());
  const [pinActive, setPinActive] = useState<CornerKey | null>(null);
  const [wrapW, setWrapW] = useState(0);

  // ── 가운데 정렬 코치 ──
  const [symptomId, setSymptomId] = useState<string | null>(null);

  // ── AI 카메라 진단 · 음성 코치 ──
  const [voiceOn, setVoiceOn] = useState(true);
  const [diagPlace, setDiagPlace] = useState<'situation' | 'fix' | 'coach' | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagResult, setDiagResult] = useState<DiagnoseResult | null>(null);
  const [diagSource, setDiagSource] = useState<'camera' | 'library' | null>(null);
  const diagBusyRef = useRef(false);
  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;

  // ── 한국어 목소리 설정 (기기 내장 expo-speech 목소리 · 속도 · 높낮이) ──
  const [voiceSettings, setVoiceSettings] = useState<MappingVoiceSettings>(() => ({ ...DEFAULT_VOICE_SETTINGS }));
  const voiceSettingsRef = useRef(voiceSettings);
  voiceSettingsRef.current = voiceSettings;
  const [koreanVoices, setKoreanVoices] = useState<KoreanVoice[]>([]);
  const koreanVoicesRef = useRef<KoreanVoice[]>([]);
  koreanVoicesRef.current = koreanVoices;
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  /** 사진 진단에 쓸 최근 사진 — 질문 답변 후 카메라 다시 안 찍고 바로 재진단한다 */
  const diagLastPhotoRef = useRef<{ uri: string; width: number; height: number; source: 'camera' | 'library' } | null>(null);
  /** 사진 진단에서 AI 질문에 답한 내용(접어 붙여 context.note 로 보냄) */
  const diagAnswerNoteRef = useRef<string | null>(null);

  // ── 실시간 카메라 코칭 ──
  const [camPerm, requestCamPerm] = useCameraPermissions();
  const [liveOpen, setLiveOpen] = useState(false);
  /**
   * 📞 AI와 말하며 맞추기 (Gemini Live 양방향 통화) 전용 모달.
   *  · 매핑 탭을 여는 순간에는 절대 require 하지 않는다(expo-audio · AudioStream 초기화 → 진입 즉시 충돌).
   *  · 「📞」 버튼을 눌렀을 때(startLiveCall) 비로소 지연 로드한 컴포넌트가 여기에 담긴다.
   */
  const [LiveCoachModal, setLiveCoachModal] = useState<React.ComponentType<GeminiLiveCoachProps> | null>(null);
  const [liveCallOpen, setLiveCallOpen] = useState(false);
  const [livePaused, setLivePaused] = useState(false);
  const [liveAlignedPause, setLiveAlignedPause] = useState(false);
  const [liveBusy, setLiveBusy] = useState(false);
  /** 이번 세션에서 AI 진단을 받은 횟차 — 횟수 제한이 아니라 진행 표시용 */
  const [liveRound, setLiveRound] = useState(0);
  const [liveErrorPaused, setLiveErrorPaused] = useState(false);
  const [liveResult, setLiveResult] = useState<DiagnoseResult | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  /** 하단 자막 카드를 접었는지 (카메라 시야를 가리지 않게) */
  const [liveCardCollapsed, setLiveCardCollapsed] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveSpeechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 실시간 코칭의 마지막 프레임 사진 — 질문 답변 후 즉시 재진단용 */
  const liveLastFrameRef = useRef<{ uri: string; width: number; height: number } | null>(null);
  /** 실시간 코칭에서 AI 질문에 답한 내용 */
  const liveAnswerNoteRef = useRef<string | null>(null);
  const liveStateRef = useRef({
    alive: 0,
    open: false,
    paused: false,
    busy: false,
    round: 0,
    errorStreak: 0,
    cameraReady: false,
  });

  // ── 패턴 전체화면 ──
  const [patternOpen, setPatternOpen] = useState(false);
  const { width: winW, height: winH } = useWindowDimensions();

  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRef = useRef(false);

  const showNotice = (text: string) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2600);
  };

  useEffect(() => {
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      if (liveSpeechTimerRef.current) clearTimeout(liveSpeechTimerRef.current);
      try {
        Speech.stop().catch(() => {});
      } catch {
        // 무시
      }
    };
  }, []);

  // 저장해 둔 설정 · 체크리스트 불러오기 (한 번)
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(MAPPING_STORE_KEY)
      .then((raw) => {
        if (!alive) return;
        const s = parseStored(raw);
        setOutKey(s.outKey);
        setArrangement(s.arrangement);
        setOverlapPercent(s.overlapPercent);
        setGamma(s.gamma);
        setCurve(s.curve);
        setCheckedSteps(s.steps);
        setSituation(s.situation);
        setVoiceOn(s.voiceOn);
        setVoiceSettings(s.voice);
        loadedRef.current = true;
      })
      .catch(() => {
        loadedRef.current = true;
      });
    return () => {
      alive = false;
    };
  }, []);

  // 바뀔 때마다 저장 (다른 도구 갔다 와도 체크리스트·세팅 유지)
  useEffect(() => {
    if (!loadedRef.current) return;
    const payload: StoredMapping = {
      outKey,
      arrangement,
      overlapPercent,
      gamma,
      curve,
      steps: checkedSteps,
      situation,
      voiceOn,
      voice: voiceSettings,
    };
    AsyncStorage.setItem(MAPPING_STORE_KEY, JSON.stringify(payload)).catch(() => {});
  }, [outKey, arrangement, overlapPercent, gamma, curve, checkedSteps, situation, voiceOn, voiceSettings]);

  // 기기의 한국어 목소리 목록 (expo-speech · 기기 내장 음성) — 한 번 불러온다
  useEffect(() => {
    let alive = true;
    try {
      Speech.getAvailableVoicesAsync()
        .then((list) => {
          if (alive) setKoreanVoices(pickKoreanVoices(list));
        })
        .catch(() => {});
    } catch {
      // 웹·일부 기기에서는 목록을 못 읽을 수 있다 → 기본 목소리로만 읽어 준다
    }
    return () => {
      alive = false;
    };
  }, []);

  const res = resolutionByKey(outKey);

  const blendSettings: BlendSettings = useMemo(
    () => ({
      arrangement,
      width: res.width,
      height: res.height,
      overlapPercent,
      gamma,
      curve,
      samples: 21,
    }),
    [arrangement, res.width, res.height, overlapPercent, gamma, curve],
  );
  const blend = useMemo(() => calculateEdgeBlend(blendSettings), [blendSettings]);

  const plan = useMemo(() => buildSituationPlan(situation), [situation]);
  const selectedSymptom: AlignmentSymptom | null = useMemo(
    () => ALIGNMENT_SYMPTOMS.find((s) => s.id === symptomId) ?? null,
    [symptomId],
  );

  const quadPx = useMemo(() => quadToPixels(quad, res.width, res.height), [quad, res.width, res.height]);
  const health = useMemo(() => quadHealth(quad), [quad]);

  const mappingInput = useMemo(
    () => ({
      quad,
      output: { width: res.width, height: res.height },
      photo: photo ? { width: photo.width, height: photo.height } : null,
      surfaceName: 'Quad 1',
    }),
    [quad, res.width, res.height, photo],
  );

  // ── 사진 캔버스 크기 (사진 비율 유지 · 최대 높이 제한) ──
  const aspect = photo ? photo.width / photo.height : 16 / 9;
  let canvasW = wrapW;
  let canvasH = wrapW / aspect;
  if (canvasH > MAX_PHOTO_H) {
    canvasH = MAX_PHOTO_H;
    canvasW = MAX_PHOTO_H * aspect;
  }

  // ── 패턴 전체화면 크기 (16:9, 화면 안에 맞춤) ──
  const patMaxH = Math.max(120, winH * 0.78);
  let patW = winW;
  let patH = (patW * 9) / 16;
  if (patH > patMaxH) {
    patH = patMaxH;
    patW = (patH * 16) / 9;
  }

  const pickSituation = (key: keyof MappingSituation, value: string) => {
    tapHaptic();
    const next = { ...situation, [key]: value } as MappingSituation;
    setSituation(next);
    const p = buildSituationPlan(next);
    if (p) setSub(p.tab);
  };

  const pickPhoto = async (source: 'camera' | 'library') => {
    tapHaptic();
    try {
      const picks = await pickScanImages(source, { multiple: false, selectionLimit: 1 });
      if (picks.length === 0) return;
      const p = picks[0];
      const w = p.width && p.width > 0 ? p.width : 16;
      const h = p.height && p.height > 0 ? p.height : 9;
      setPhoto({ uri: p.uri, width: w, height: h });
      setQuad(createDefaultQuad());
      setPinActive(null);
    } catch {
      // 권한 거부 · 취소 · 웹 미리보기
    }
  };

  const movePin = (key: CornerKey, next: Pt) => {
    setQuad((q) => ({ ...q, [key]: { x: clamp01(next.x), y: clamp01(next.y) } }));
  };

  const resetQuad = () => {
    tapHaptic();
    setQuad(createDefaultQuad());
  };

  const nudgeOverlap = (delta: number) => {
    tapHaptic();
    setOverlapPercent((p) => clamp(p + delta, BLEND_OVERLAP_MIN, BLEND_OVERLAP_MAX));
  };

  const nudgeGamma = (delta: number) => {
    tapHaptic();
    setGamma((g) => Math.round(clamp(g + delta, BLEND_GAMMA_MIN, BLEND_GAMMA_MAX) * 10) / 10);
  };

  const toggleStep = (id: string) => {
    tapHaptic();
    setCheckedSteps((list) => (list.includes(id) ? list.filter((it) => it !== id) : [...list, id].slice(0, MAX_SAVED_STEPS)));
  };

  // ── 음성 안내 (expo-speech · ko-KR · 저장된 목소리/속도/높낮이) ──
  const stopSpeech = () => {
    try {
      void Promise.resolve(Speech.stop()).catch(() => {});
    } catch {
      // 무시
    }
  };

  /** 저장된 목소리 설정이 이 기기에 없으면 기본 목소리로 안전하게 돌린다 */
  const usableVoiceSettings = (raw: MappingVoiceSettings): MappingVoiceSettings => {
    const s = sanitizeVoiceSettings(raw);
    const voices = koreanVoicesRef.current;
    if (s.voiceIdentifier && voices.length > 0 && !voices.some((v) => v.identifier === s.voiceIdentifier)) {
      s.voiceIdentifier = null;
    }
    return s;
  };

  const speakWith = (text: string, settings: MappingVoiceSettings, onDone?: () => void) => {
    const clean = (text ?? '').trim();
    if (!clean) {
      onDone?.();
      return;
    }
    try {
      void Promise.resolve(Speech.stop()).catch(() => {});
      Speech.speak(clean, buildSpeechOptions(usableVoiceSettings(settings), { onDone, onError: onDone }));
    } catch {
      onDone?.();
    }
  };

  /** 모든 1회 진단 · 실시간 코칭 · 정렬 완료 멘트가 이 함수를 쓴다 */
  const speak = (text: string, onDone?: () => void) => speakWith(text, voiceSettingsRef.current, onDone);

  const pickVoiceIdentifier = (identifier: string | null) => {
    tapHaptic();
    stopSpeech();
    setVoiceSettings((s) => sanitizeVoiceSettings({ ...s, voiceIdentifier: identifier }));
  };

  const pickVoiceRate = (rate: number) => {
    tapHaptic();
    stopSpeech();
    setVoiceSettings((s) => sanitizeVoiceSettings({ ...s, rate }));
  };

  const pickVoicePitch = (pitch: number) => {
    tapHaptic();
    stopSpeech();
    setVoiceSettings((s) => sanitizeVoiceSettings({ ...s, pitch }));
  };

  const openVoiceSheet = () => {
    tapHaptic();
    // 실시간 코칭 중에 목소리를 고르는 동안에는 자동 프레임을 멈춰 미리 듣기가 끊기지 않게 한다
    if (liveStateRef.current.open && !liveStateRef.current.paused) {
      livePause();
      setLivePaused(true);
      stopSpeech();
    }
    setVoiceSheetOpen(true);
  };

  const closeVoiceSheet = () => {
    tapHaptic();
    stopSpeech();
    setVoiceSheetOpen(false);
  };

  /** 「이 목소리로 들어보기」 — 미리 듣기 문장을 바로 읽어 준다 */
  const previewVoice = (override?: Partial<MappingVoiceSettings>) => {
    tapHaptic();
    const next = sanitizeVoiceSettings({ ...voiceSettingsRef.current, ...(override ?? {}) });
    speakWith(VOICE_PREVIEW_TEXT, next);
  };

  // ── AI 카메라 진단 (사진 1장 · 음성 코치) ──
  const buildAiContext = (baseNote: string, answerNote?: string | null) => {
    const stateSymptom =
      situation.state === 'center'
        ? '가운데 선·각도가 안 맞아 보여요'
        : situation.state === 'brightness'
          ? '가운데 겹침 구간 밝기가 이상해 보여요'
          : situation.state === 'fresh'
            ? '처음 세팅이라 전체를 맞춰야 해요'
            : undefined;
    const symptom = selectedSymptom?.title ?? stateSymptom;
    const note = [(answerNote ?? '').trim(), baseNote].filter(Boolean).join(' | ');
    return buildDiagnoseContext(situation, { overlapPercent, gamma }, { symptom, note });
  };

  /** 최근 사진(uri)으로 진단 — 새 사진은 물론, AI 질문에 답한 뒤 재진단할 때도 같은 사진을 재사용한다 */
  const runDiagnoseFromUri = async (p: {
    uri: string;
    width: number;
    height: number;
    source: 'camera' | 'library';
    place: 'situation' | 'fix' | 'coach';
    answerNote: string | null;
  }) => {
    diagBusyRef.current = true;
    setDiagPlace(p.place);
    setDiagLoading(true);
    setDiagError(null);
    setDiagResult(null);
    setDiagSource(p.source);
    try {
      const rawW = p.width > 0 ? p.width : 0;
      const rawH = p.height > 0 ? p.height : 0;
      const compressed = await compressPhotoForDiagnose(p.uri, rawW || null, rawH || null);
      const context = buildAiContext(
        p.source === 'camera' ? 'MadMapper 프로젝터 매핑 현장 — 방금 촬영한 사진' : 'MadMapper 프로젝터 매핑 현장 — 앨범 사진',
        p.answerNote,
      );
      const result = await diagnoseMappingPhoto({ imageBase64: compressed.dataUrl, mimeType: compressed.mimeType, context });
      setDiagResult(result);
      if (voiceOnRef.current) speak(result.speech);
    } catch (err) {
      const msg = err instanceof MappingDiagnoseError ? err.message : '사진을 진단하지 못했어요. 잠시 후 다시 시도해 주세요.';
      setDiagError(msg);
      setDiagResult(null);
    } finally {
      diagBusyRef.current = false;
      setDiagLoading(false);
    }
  };

  const runDiagnose = async (source: 'camera' | 'library', place: 'situation' | 'fix' | 'coach') => {
    if (diagBusyRef.current) return;
    tapHaptic();
    stopSpeech();
    try {
      const picks = await pickScanImages(source, { multiple: false, selectionLimit: 1 });
      if (picks.length === 0) return;
      const p = picks[0];
      const rawW = p.width && p.width > 0 ? p.width : 0;
      const rawH = p.height && p.height > 0 ? p.height : 0;
      const w = rawW > 0 ? rawW : 16;
      const h = rawH > 0 ? rawH : 9;
      setPhoto({ uri: p.uri, width: w, height: h });
      setQuad(createDefaultQuad());
      setPinActive(null);
      diagLastPhotoRef.current = { uri: p.uri, width: rawW, height: rawH, source };
      diagAnswerNoteRef.current = null;
      await runDiagnoseFromUri({ uri: p.uri, width: rawW, height: rawH, source, place, answerNote: null });
    } catch {
      // 권한 거부 · 취소 · 웹 미리보기
      diagBusyRef.current = false;
      setDiagLoading(false);
    }
  };

  /** 진단 카드의 AI 질문 선택지 탭 → 고른 답을 context.note 에 붙여 같은 사진으로 바로 재진단 */
  const answerDiagQuestion = async (option: string) => {
    if (diagBusyRef.current) return;
    const q = diagResult?.question;
    const last = diagLastPhotoRef.current;
    const place = diagPlace ?? 'fix';
    if (!q || !last) return;
    tapHaptic();
    stopSpeech();
    const nextNote = appendAnswerNote(diagAnswerNoteRef.current, q.text, option);
    diagAnswerNoteRef.current = nextNote;
    await runDiagnoseFromUri({ ...last, place, answerNote: nextNote });
  };

  const toggleVoice = () => {
    tapHaptic();
    const next = !voiceOn;
    if (!next) stopSpeech();
    setVoiceOn(next);
  };

  // ── 실시간 카메라 코칭 (셔터 없이 프레임 자동 진단 · 음성 코치) ──
  const liveClearTimers = () => {
    if (liveTimerRef.current) {
      clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (liveSpeechTimerRef.current) {
      clearTimeout(liveSpeechTimerRef.current);
      liveSpeechTimerRef.current = null;
    }
  };

  const livePause = (opts?: { aligned?: boolean }) => {
    liveClearTimers();
    const st = liveStateRef.current;
    st.paused = true;
    st.busy = false;
    setLivePaused(true);
    setLiveBusy(false);
    if (opts?.aligned) setLiveAlignedPause(true);
  };

  const liveScheduleNext = (delayMs: number) => {
    liveClearTimers();
    const st = liveStateRef.current;
    if (!st.open || st.paused) return;
    liveTimerRef.current = setTimeout(() => {
      liveTimerRef.current = null;
      void liveRunFrame();
    }, Math.max(0, delayMs));
  };

  /** 진단 결과 하나를 실시간 코칭 상태에 반영하고 다음 동작(계속 · 일시정지 · 질문 대기)을 정한다 */
  const applyLiveResult = (res: DiagnoseResult, session: number) => {
    const st = liveStateRef.current;
    st.busy = false;
    st.errorStreak = 0;
    setLiveBusy(false);
    setLiveError(null);
    setLiveErrorPaused(false);
    setLiveResult(res);
    if (session !== st.alive) return;
    st.round += 1;
    setLiveRound(st.round);
    const step = liveCoachStepAfterResult(res.status);
    if (step === 'pause_aligned') {
      livePause({ aligned: true });
      if (voiceOnRef.current) speak(LIVE_COACH_ALIGNED_MESSAGE);
      return;
    }
    if (res.question) {
      // AI가 사람에게 되묻는 질문 — 자동 루프를 멈추고 답변 칩을 기다린다 (음성으로도 질문을 읽어 준다)
      livePause();
      if (voiceOnRef.current) speak(res.speech);
      return;
    }
    if (voiceOnRef.current) {
      // 음성 재생이 끝나면(onDone) 1.5초 뒤 다음 프레임 · onDone 이 안 와도 예상 시간 뒤 재개
      speak(res.speech, () => {
        if (session !== liveStateRef.current.alive) return;
        liveScheduleNext(LIVE_COACH_AFTER_SPEECH_MS);
      });
      liveSpeechTimerRef.current = setTimeout(() => {
        if (session !== liveStateRef.current.alive) return;
        liveScheduleNext(0);
      }, liveCoachNextDelayMs(res.speech, true, voiceSettingsRef.current.rate));
    } else {
      liveScheduleNext(LIVE_COACH_MIN_INTERVAL_MS);
    }
  };

  const liveRunFrame = async () => {
    const st = liveStateRef.current;
    if (!st.open || st.paused || st.busy) return;
    const cam = cameraRef.current;
    if (!cam || !st.cameraReady) {
      liveScheduleNext(1200);
      return;
    }
    const session = st.alive;
    st.busy = true;
    setLiveBusy(true);
    try {
      const shot = await cam.takePictureAsync({
        quality: LIVE_COACH_FRAME_QUALITY,
        base64: true,
        skipProcessing: true,
        shutterSound: false,
      });
      if (session !== liveStateRef.current.alive || !liveStateRef.current.open || liveStateRef.current.paused) return;
      if (!shot?.uri) throw new Error('no_frame');
      // AI 질문에 답했을 때 카메라 다시 안 찍고 같은 프레임으로 재진단할 수 있게 기억
      liveLastFrameRef.current = { uri: shot.uri, width: shot.width ?? 0, height: shot.height ?? 0 };
      // 프레임 → 긴 변 1024px 이하 JPEG (EXIF 회전도 여기서 바로춤힌다)
      const compressed = await compressPhotoForDiagnose(shot.uri, shot.width, shot.height, {
        maxSide: LIVE_COACH_FRAME_MAX_SIDE,
        quality: LIVE_COACH_FRAME_QUALITY,
      });
      if (session !== liveStateRef.current.alive || !liveStateRef.current.open || liveStateRef.current.paused) return;
      const context = buildAiContext('실시간 카메라 코칭 — 셔터 없이 카메라로 비추는 프레임', liveAnswerNoteRef.current);
      const res = await diagnoseMappingPhoto({ imageBase64: compressed.dataUrl, mimeType: compressed.mimeType, context });
      if (session !== liveStateRef.current.alive || !liveStateRef.current.open) return;
      applyLiveResult(res, session);
    } catch (err) {
      if (session !== liveStateRef.current.alive) return;
      st.busy = false;
      setLiveBusy(false);
      st.errorStreak += 1;
      if (shouldPauseLiveCoachForErrors(st.errorStreak)) {
        // 무한 오류 루프 방지 — 연속 3번 실패하면 잠시 멈추고 안내한다
        livePause();
        setLiveErrorPaused(true);
        setLiveError(LIVE_COACH_ERROR_PAUSE_MESSAGE);
      } else {
        const msg = err instanceof MappingDiagnoseError ? err.message : '프레임을 읽지 못했어요. 잠시 후 다시 시도할게요.';
        setLiveError(msg);
        liveScheduleNext(LIVE_COACH_ERROR_RETRY_MS);
      }
    }
  };

  const onLiveCameraReady = () => {
    liveStateRef.current.cameraReady = true;
    const st = liveStateRef.current;
    if (st.open && !st.paused && !liveTimerRef.current && !st.busy) {
      liveScheduleNext(400);
    }
  };

  const startLiveCoach = async () => {
    tapHaptic();
    stopSpeech();
    try {
      if (!camPerm?.granted) {
        const perm = await requestCamPerm();
        if (!perm.granted) {
          showNotice('실시간 코칭에는 카메라 권한이 필요해요');
          return;
        }
      }
    } catch {
      showNotice('카메라 권한을 확인하지 못했어요');
      return;
    }
    liveClearTimers();
    const st = liveStateRef.current;
    st.alive += 1;
    st.open = true;
    st.paused = false;
    st.busy = false;
    st.round = 0;
    st.errorStreak = 0;
    st.cameraReady = false;
    liveAnswerNoteRef.current = null;
    liveLastFrameRef.current = null;
    setLiveRound(0);
    setLivePaused(false);
    setLiveAlignedPause(false);
    setLiveBusy(false);
    setLiveCardCollapsed(false);
    setLiveResult(null);
    setLiveError(null);
    setLiveErrorPaused(false);
    setVoiceSheetOpen(false);
    setLiveOpen(true);
  };

  /**
   * 📞 AI와 말하며 맞추기 (Gemini Live) — 카메라 영상 + 목소리를 실시간으로 주고받는 전체화면 통화 코치.
   *  · expo-audio 네이티브 모듈이 없는 빌드(20 이전)·웹에서는 안내 후 기존 「실시간 AI 코칭」으로 폴백한다.
   */
  const startLiveCall = async () => {
    tapHaptic();
    stopSpeech();
    // 여기서 처음으로 expo-audio / GeminiLiveCoachModal 을 require 한다 (매핑 탭 진입 시 로드 금지)
    const modal = loadLiveCoachModal();
    if (!modal) {
      showNotice(LIVE_NO_AUDIO_MODULE_MESSAGE);
      await startLiveCoach();
      return;
    }
    setLiveOpen(false);
    liveStateRef.current.open = false;
    liveClearTimers();
    setVoiceSheetOpen(false);
    // 함수형 컴포넌트를 그대로 넘기면 React 가 updater 로 호출하므로 반드시 () => modal 로 감싼다
    setLiveCoachModal(() => modal);
    setLiveCallOpen(true);
  };

  /** 📞 통화 모달 닫기 — 모달을 언마운트해 마이크·오디오 세션·WebSocket 이 모두 정리된다 */
  const closeLiveCall = () => {
    setLiveCallOpen(false);
  };

  /** 📞 통화 모달이 렌더에서 예외를 내도 앱이 죽지 않게 — 닫고 기존 실시간 AI 코칭으로 폴백 */
  const handleLiveCallError = () => {
    setLiveCallOpen(false);
    setLiveCoachModal(null);
    showNotice('AI 통화 코치를 열지 못해 실시간 AI 코칭으로 전환할게요');
    void startLiveCoach();
  };

  /** 실시간 코칭에서 AI 질문 선택지 탭 → 고른 답을 note 에 붙여 최근 프레임으로 바로 재진단 */
  const answerLiveQuestion = async (option: string) => {
    const q = liveResult?.question;
    if (!q) return;
    const st = liveStateRef.current;
    if (!st.open || st.busy) return;
    tapHaptic();
    // 자동 루프를 멈추고 바로 재진단 — 결과에 따라 다시 질문하거나 자동 코칭을 이어 간다
    liveClearTimers();
    st.paused = true;
    st.busy = true;
    setLivePaused(true);
    setLiveBusy(true);
    const session = st.alive;
    const nextNote = appendAnswerNote(liveAnswerNoteRef.current, q.text, option);
    liveAnswerNoteRef.current = nextNote;
    setLiveCardCollapsed(false);
    try {
      let frame = liveLastFrameRef.current;
      const cam = cameraRef.current;
      if (!frame && cam && st.cameraReady) {
        const shot = await cam.takePictureAsync({
          quality: LIVE_COACH_FRAME_QUALITY,
          base64: true,
          skipProcessing: true,
          shutterSound: false,
        });
        if (shot?.uri) {
          frame = { uri: shot.uri, width: shot.width ?? 0, height: shot.height ?? 0 };
          liveLastFrameRef.current = frame;
        }
      }
      if (!frame) throw new Error('no_frame');
      const compressed = await compressPhotoForDiagnose(frame.uri, frame.width, frame.height, {
        maxSide: LIVE_COACH_FRAME_MAX_SIDE,
        quality: LIVE_COACH_FRAME_QUALITY,
      });
      if (session !== liveStateRef.current.alive || !liveStateRef.current.open) return;
      const context = buildAiContext('실시간 카메라 코칭 — AI 질문에 답한 뒤 같은 장면 재진단', nextNote);
      const res = await diagnoseMappingPhoto({ imageBase64: compressed.dataUrl, mimeType: compressed.mimeType, context });
      if (session !== liveStateRef.current.alive || !liveStateRef.current.open) return;
      // 답을 보냈으니 일시정지 상태를 풀고 결과에 따라 계속/질문 대기
      st.paused = false;
      setLivePaused(false);
      setLiveAlignedPause(false);
      setLiveErrorPaused(false);
      applyLiveResult(res, session);
    } catch (err) {
      if (session !== liveStateRef.current.alive) return;
      st.busy = false;
      st.errorStreak += 1;
      setLiveBusy(false);
      if (shouldPauseLiveCoachForErrors(st.errorStreak)) {
        livePause();
        setLiveErrorPaused(true);
        setLiveError(LIVE_COACH_ERROR_PAUSE_MESSAGE);
      } else {
        const msg = err instanceof MappingDiagnoseError ? err.message : '답변을 보내지 못했어요. 잠시 후 다시 시도해 주세요.';
        setLiveError(msg);
      }
    }
  };

  const toggleLivePause = () => {
    tapHaptic();
    const st = liveStateRef.current;
    if (st.paused) {
      st.paused = false;
      st.errorStreak = 0;
      setLivePaused(false);
      setLiveAlignedPause(false);
      setLiveErrorPaused(false);
      setLiveError(null);
      liveScheduleNext(400);
    } else {
      livePause();
      stopSpeech();
    }
  };

  const closeLiveCoach = () => {
    tapHaptic();
    const st = liveStateRef.current;
    st.open = false;
    st.paused = false;
    st.busy = false;
    st.alive += 1;
    liveClearTimers();
    stopSpeech();
    setVoiceSheetOpen(false);
    setLiveOpen(false);
    setLivePaused(false);
    setLiveBusy(false);
  };

  const replayLiveSpeech = () => {
    tapHaptic();
    const text = liveResult?.speech ?? (liveAlignedPause ? LIVE_COACH_ALIGNED_MESSAGE : '');
    if (text) speak(text);
  };

  // ── 내보내기 ──
  const shareSvg = async () => {
    tapHaptic();
    const svg = buildMaskSvg(quad, res.width, res.height);
    const result = await saveAndShareFile('laim-mask.svg', svg, '라임 SVG 마스크');
    if (result === 'fail') showNotice('공유 시트를 열지 못했어요');
    else if (result === 'clipboard') showNotice('SVG를 클립보드에 복사했어요');
    else showNotice('SVG 마스크를 보냈어요');
  };

  const shareJson = async () => {
    tapHaptic();
    const text = buildMappingJsonText(mappingInput);
    const result = await saveAndShareFile('laim-quad.json', text, '라임 매핑 Quad 좌표 (JSON)');
    if (result === 'fail') showNotice('공유 시트를 열지 못했어요');
    else if (result === 'clipboard') showNotice('JSON을 클립보드에 복사했어요');
    else showNotice('Quad JSON을 보냈어요');
  };

  const shareOsc = async () => {
    tapHaptic();
    const text = buildOscScript(mappingInput);
    const result = await saveAndShareFile('laim-madmapper-osc.py', text, '라임 매핑 OSC 스크립트 (python-osc)');
    if (result === 'fail') showNotice('공유 시트를 열지 못했어요');
    else if (result === 'clipboard') showNotice('OSC 스크립트를 클립보드에 복사했어요');
    else showNotice('OSC 스크립트를 보냈어요');
  };

  const shareBlend = async () => {
    tapHaptic();
    const text = buildBlendShareText(blendSettings);
    const result = await shareText(text, '라임 매핑 엣지 블렌딩 세팅');
    if (result === 'fail') showNotice('공유 시트를 열지 못했어요');
    else if (result === 'clipboard') showNotice('세팅을 클립보드에 복사했어요');
    else showNotice('블렌딩 세팅을 보냈어요');
  };

  const checkedCount = ALIGNMENT_STEPS.filter((s) => checkedSteps.includes(s.id)).length;
  const activePlanTab = plan ? SUB_TABS.find((t) => t.key === plan.tab) : null;

  /* ────────── 실시간 전체화면 몰입 모드: 상태 배지 · 자막 카드 문구 ────────── */
  const liveAwaitingAnswer = livePaused && !!liveResult?.question && !liveBusy && !liveAlignedPause;
  const liveBadge: { label: string; color: string } = liveBusy
    ? { label: '분석 중', color: '#C8FF3E' }
    : liveAlignedPause || liveResult?.status === 'aligned'
      ? { label: '정렬 완료', color: '#4ADE80' }
      : liveAwaitingAnswer
        ? { label: '답변 대기', color: '#7DD3FC' }
        : livePaused
          ? { label: '일시정지', color: '#FFFFFF' }
          : liveResult?.status === 'retake'
            ? { label: '다시 찍기', color: '#FF8072' }
            : liveResult
              ? { label: '조정 필요', color: '#FFC24B' }
              : { label: '비추는 중', color: '#C8FF3E' };
  const liveRoundText = liveRound > 0 ? `연속 코칭 · ${liveRound}회차` : '연속 코칭';
  const liveSummaryLine = liveAlignedPause
    ? '정렬 완료'
    : liveErrorPaused
      ? LIVE_COACH_ERROR_PAUSE_MESSAGE
      : liveError && !liveResult
        ? '프레임을 읽지 못했어요'
        : liveResult?.summary ??
          (livePaused ? '일시정지했어요' : liveBusy ? 'AI가 화면을 살펴보고 있어요…' : '카메라를 프로젝터 화면에 비춰 주세요');
  const liveSpeechLine = liveAlignedPause
    ? LIVE_COACH_ALIGNED_MESSAGE
    : liveError
      ? liveError
      : liveResult?.speech ??
        (livePaused ? '일시정지했어요' : liveBusy ? '프레임을 살펴보고 있어요…' : '카메라를 프로젝터 화면에 비춰 주세요');
  const liveQuestion = liveResult?.question ?? null;

  /* ────────── 한국어 목소리 설정 시트 (진단 카드 · 실시간 모달 양쪽에서 쓴다) ────────── */
  const renderVoiceSheet = () => {
    if (!voiceSheetOpen) return null;
    const current = sanitizeVoiceSettings(voiceSettings);
    return (
      <View style={styles.voiceOverlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeVoiceSheet} accessibilityLabel="목소리 설정 닫기" />
        <View style={[styles.voiceSheet, { paddingBottom: Math.max(insets.bottom, 14) + 10 }]}>
          <View style={styles.voiceSheetHead}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="options-outline" size={16} color="#FFFFFF" />
              <Text style={styles.voiceSheetTitle}>목소리 설정</Text>
            </View>
            <PressableScale onPress={closeVoiceSheet} style={styles.voiceSheetClose} haptic="light">
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </PressableScale>
          </View>
          <ScrollView
            style={{ maxHeight: winH * 0.62 }}
            contentContainerStyle={{ gap: 12 }}
            showsVerticalScrollIndicator={false}
          >
            <View>
              <Text style={styles.voiceSheetLabel}>한국어 목소리</Text>
              <View style={styles.voiceChipWrap}>
                <PressableScale
                  onPress={() => pickVoiceIdentifier(null)}
                  style={[styles.voiceChip, current.voiceIdentifier === null && styles.voiceChipOn]}
                  haptic="light"
                >
                  <Text style={[styles.voiceChipText, current.voiceIdentifier === null && styles.voiceChipTextOn]}>
                    기본 (기기 자동)
                  </Text>
                </PressableScale>
                {koreanVoices.map((v) => {
                  const on = current.voiceIdentifier === v.identifier;
                  return (
                    <PressableScale
                      key={v.identifier}
                      onPress={() => pickVoiceIdentifier(v.identifier)}
                      style={[styles.voiceChip, on && styles.voiceChipOn]}
                      haptic="light"
                    >
                      <Text style={[styles.voiceChipText, on && styles.voiceChipTextOn]}>
                        {v.name} · {voiceQualityLabel(v.quality)}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
              {koreanVoices.length === 0 ? (
                <Text style={styles.voiceSheetNote}>
                  기기에서 한국어 목소리 목록을 불러오지 못했어요. 지금은 기본 한국어 목소리로 읽어 줘요.
                </Text>
              ) : (
                <Text style={styles.voiceSheetNote}>
                  더 좋은 목소리는 아이폰 설정 → 손쉬운 사용 → 콘텐츠 말하기 → 음성 → 한국어에서 음질을 내려받으세요.
                </Text>
              )}
            </View>

            <View>
              <Text style={styles.voiceSheetLabel}>말하기 속도</Text>
              <View style={styles.voiceChipWrap}>
                {VOICE_RATE_OPTIONS.map((o) => {
                  const on = Math.abs(current.rate - o.value) < 0.005;
                  return (
                    <PressableScale
                      key={o.value}
                      onPress={() => pickVoiceRate(o.value)}
                      style={[styles.voiceChip, on && styles.voiceChipOn]}
                      haptic="light"
                    >
                      <Text style={[styles.voiceChipText, on && styles.voiceChipTextOn]}>
                        {o.label} {o.value.toFixed(2)}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
            </View>

            <View>
              <Text style={styles.voiceSheetLabel}>목소리 높낮이</Text>
              <View style={styles.voiceChipWrap}>
                {VOICE_PITCH_OPTIONS.map((o) => {
                  const on = Math.abs(current.pitch - o.value) < 0.005;
                  return (
                    <PressableScale
                      key={o.value}
                      onPress={() => pickVoicePitch(o.value)}
                      style={[styles.voiceChip, on && styles.voiceChipOn]}
                      haptic="light"
                    >
                      <Text style={[styles.voiceChipText, on && styles.voiceChipTextOn]}>{o.label}</Text>
                    </PressableScale>
                  );
                })}
              </View>
            </View>

            <PressableScale onPress={() => previewVoice()} style={styles.voicePreviewBtn} haptic="medium">
              <Ionicons name="volume-high-outline" size={16} color={colors.onLime} />
              <Text style={styles.voicePreviewBtnText}>이 목소리로 들어보기</Text>
            </PressableScale>
            <Text style={styles.voicePreviewText}>“{VOICE_PREVIEW_TEXT}”</Text>
          </ScrollView>
        </View>
      </View>
    );
  };

  /* ─────────────────────────── AI 카메라 진단 버튼 · 결과 카드 ─────────────────────────── */

  const renderAiButtons = (place: 'situation' | 'fix' | 'coach') => (
    <View style={styles.aiBtnWrap}>
      <PressableScale
        onPress={() => void runDiagnose('camera', place)}
        style={[styles.aiPrimaryBtn, diagLoading && styles.aiBtnDisabled]}
        haptic="medium"
        disabled={diagLoading}
      >
        <Text style={styles.aiPrimaryBtnText}>📸 카메라 찍고 AI 진단 듣기</Text>
      </PressableScale>
      <PressableScale
        onPress={() => void runDiagnose('library', place)}
        style={[styles.aiSecondaryBtn, diagLoading && styles.aiBtnDisabled]}
        haptic="light"
        disabled={diagLoading}
      >
        <Ionicons name="images-outline" size={15} color={colors.limeInk} />
        <Text style={styles.aiSecondaryBtnText}>앨범 사진으로 AI 진단</Text>
      </PressableScale>
      <PressableScale onPress={() => void startLiveCoach()} style={[styles.aiLiveBtn, diagLoading && styles.aiBtnDisabled]} haptic="medium" disabled={diagLoading}>
        <Ionicons name="videocam-outline" size={17} color={colors.limeInk} />
        <Text style={styles.aiLiveBtnText}>🎥 실시간 AI 코칭 시작</Text>
      </PressableScale>
      <PressableScale
        onPress={() => void startLiveCall()}
        style={[styles.aiLiveBtn, styles.aiLiveCallBtn, diagLoading && styles.aiBtnDisabled]}
        haptic="medium"
        disabled={diagLoading}
      >
        <Ionicons name="call-outline" size={17} color={colors.onLime} />
        <Text style={styles.aiLiveCallBtnText}>📞 AI와 말하며 맞추기 (Live)</Text>
      </PressableScale>
    </View>
  );

  const renderAiOutput = (place: 'situation' | 'fix' | 'coach') => {
    if (diagPlace !== place) return null;
    if (diagLoading) {
      return (
        <View style={styles.aiLoadingBox}>
          <ActivityIndicator size="small" color={colors.limeInk} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.aiLoadingTitle}>사진을 분석하고 있어요… 약 3~5초</Text>
            <Text style={styles.aiLoadingSub}>AI가 어긋난 곳과 움직일 코너를 찾고 있어요.</Text>
          </View>
        </View>
      );
    }
    if (diagError) {
      return (
        <View style={styles.warnRow}>
          <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
          <Text style={styles.warnText}>{diagError}</Text>
        </View>
      );
    }
    if (!diagResult) return null;
    const tone = diagnoseStatusTone(diagResult.status);
    return (
      <View style={styles.aiResultBox}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>AI 진단 결과</Text>
          <View style={[styles.aiStatusBadge, { backgroundColor: tone.bg, borderColor: tone.border }]}>
            <Ionicons name={tone.icon} size={13} color={tone.fg} />
            <Text style={[styles.aiStatusText, { color: tone.fg }]}>{tone.label}</Text>
          </View>
        </View>
        <Text style={styles.aiSummary}>{diagResult.summary}</Text>

        <View style={styles.aiSpeechBox}>
          <View style={styles.aiSpeechHead}>
            <Ionicons name="volume-high-outline" size={15} color={colors.limeInk} />
            <Text style={styles.aiSpeechLabel}>AI 음성 멘트</Text>
          </View>
          <Text style={styles.aiSpeechText}>{diagResult.speech}</Text>

          {diagResult.question ? (
            <View style={styles.aiQuestionBox}>
              {diagResult.question.text ? (
                <View style={styles.aiQuestionHead}>
                  <Ionicons name="chatbubble-ellipses-outline" size={14} color={colors.limeInk} />
                  <Text style={styles.aiQuestionText}>{diagResult.question.text}</Text>
                </View>
              ) : null}
              {diagResult.question.options.length > 0 ? (
                <>
                  <Text style={styles.aiQuestionHint}>답을 고르면 같은 사진으로 바로 이어서 코칭해요</Text>
                  <View style={styles.aiQuestionOptions}>
                    {diagResult.question.options.map((opt) => (
                      <PressableScale
                        key={opt}
                        onPress={() => void answerDiagQuestion(opt)}
                        style={[styles.aiQuestionChip, diagLoading && styles.aiBtnDisabled]}
                        haptic="medium"
                        disabled={diagLoading}
                      >
                        <Text style={styles.aiQuestionChipText}>{opt}</Text>
                      </PressableScale>
                    ))}
                  </View>
                </>
              ) : null}
            </View>
          ) : null}

          <View style={styles.row2}>
            <PressableScale
              onPress={() => {
                tapHaptic();
                speak(diagResult.speech);
              }}
              style={[styles.halfBtn, styles.halfBtnPrimary]}
              haptic="light"
            >
              <Ionicons name="volume-medium-outline" size={15} color={colors.limeInk} />
              <Text style={styles.halfBtnTextPrimary}>🔊 다시 듣기</Text>
            </PressableScale>
            <PressableScale onPress={toggleVoice} style={[styles.halfBtn, voiceOn && styles.halfBtnPrimary]} haptic="light">
              <Ionicons
                name={voiceOn ? 'volume-high-outline' : 'volume-mute-outline'}
                size={15}
                color={voiceOn ? colors.limeInk : colors.ink2}
              />
              <Text style={voiceOn ? styles.halfBtnTextPrimary : styles.halfBtnText}>
                자동 음성 안내 {voiceOn ? 'ON' : 'OFF'}
              </Text>
            </PressableScale>
          </View>
          <PressableScale onPress={openVoiceSheet} style={styles.voiceSettingBtn} haptic="light">
            <Ionicons name="options-outline" size={15} color={colors.ink2} />
            <Text style={styles.voiceSettingBtnText} numberOfLines={1}>
              ⚙ 목소리 설정 · {voiceSettingsSummary(voiceSettings)}
            </Text>
            <Ionicons name="chevron-forward" size={14} color={colors.ink3} />
          </PressableScale>
        </View>

        {diagResult.steps.length > 0 ? (
          <>
            <Text style={styles.fieldLabel}>이렇게 움직여 보세요</Text>
            {diagResult.steps.map((st, i) => (
              <View key={`${st.target}-${i}`} style={styles.aiStepRow}>
                <View style={styles.aiStepNo}>
                  <Text style={styles.aiStepNoText}>{i + 1}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  {st.target ? (
                    <View style={styles.aiTargetPill}>
                      <Text style={styles.aiTargetText}>{st.target}</Text>
                    </View>
                  ) : null}
                  {st.action ? <Text style={styles.aiActionText}>{st.action}</Text> : null}
                  {st.reason ? <Text style={styles.aiReasonText}>{st.reason}</Text> : null}
                </View>
              </View>
            ))}
          </>
        ) : null}

        {diagResult.blendTip ? (
          <View style={styles.aiTipRow}>
            <Ionicons name="bulb-outline" size={14} color={colors.limeInk} />
            <Text style={styles.aiTipText}>{diagResult.blendTip}</Text>
          </View>
        ) : null}

        <DiagnoseExtrasSection result={diagResult} />

        <Text style={styles.aiMetaText}>
          {diagResult.model ? `모델 ${diagResult.model}` : 'AI 진단'}
          {typeof diagResult.latencyMs === 'number' ? ` · ${(diagResult.latencyMs / 1000).toFixed(1)}초` : ''}
          {diagSource ? ` · ${diagSource === 'camera' ? '카메라 촬영' : '앨범 사진'}` : ''}
        </Text>
      </View>
    );
  };

  /* ─────────────────────────── ① 보정 · 4점 ─────────────────────────── */

  const renderFix = () => (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>AI 카메라 진단 · 음성 코치</Text>
        <Text style={styles.cardSub}>
          찍은 사진을 AI가 보고 매드매퍼에서 어느 코너를 어떻게 움직일지 바로 말해 줘요. 사진은 4점 핀 보정에도 그대로 쓰여요.
        </Text>
        {renderAiButtons('fix')}
        {renderAiOutput('fix')}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>4모서리 보정 · 촬영</Text>
        <Text style={styles.cardSub}>
          프로젝터 화면을 폰으로 찍고 4개 핀을 실제 화면 모서리에 맞추세요. 정면에 가깝게, 네 모서리가 다 들어오게 찍는 게
          좋아요.
        </Text>

        <View style={styles.row2}>
          <PressableScale onPress={() => pickPhoto('camera')} style={[styles.halfBtn, styles.halfBtnPrimary]} haptic="light">
            <Ionicons name="camera-outline" size={16} color={colors.limeInk} />
            <Text style={styles.halfBtnTextPrimary}>카메라로 촬영</Text>
          </PressableScale>
          <PressableScale onPress={() => pickPhoto('library')} style={styles.halfBtn} haptic="light">
            <Ionicons name="images-outline" size={16} color={colors.ink2} />
            <Text style={styles.halfBtnText}>앨범에서 선택</Text>
          </PressableScale>
        </View>

        {photo ? (
          <>
            <View style={styles.canvasWrap} onLayout={(e) => setWrapW(e.nativeEvent.layout.width)}>
              {wrapW > 0 ? (
                <View style={[styles.photoBox, { width: canvasW, height: canvasH }]}>
                  <Image
                    source={{ uri: photo.uri }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    transition={120}
                  />
                  <View pointerEvents="none" style={styles.photoDim} />
                  {QUAD_EDGES.map(([a, b]) => (
                    <EdgeLine
                      key={`${a}-${b}`}
                      a={{ x: quad[a].x * canvasW, y: quad[a].y * canvasH }}
                      b={{ x: quad[b].x * canvasW, y: quad[b].y * canvasH }}
                      color={colors.lime}
                      width={2}
                    />
                  ))}
                  {CORNER_KEYS.map((k) => (
                    <CornerPin
                      key={k}
                      cornerKey={k}
                      corner={quad[k]}
                      canvasW={canvasW}
                      canvasH={canvasH}
                      active={pinActive === k}
                      onMove={movePin}
                      onActive={setPinActive}
                    />
                  ))}
                </View>
              ) : null}
            </View>
            <View style={styles.row2}>
              <PressableScale onPress={resetQuad} style={styles.halfBtn} haptic="light">
                <Ionicons name="refresh-outline" size={15} color={colors.ink2} />
                <Text style={styles.halfBtnText}>핀 초기화</Text>
              </PressableScale>
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  setPhoto(null);
                  setQuad(createDefaultQuad());
                }}
                style={styles.halfBtn}
                haptic="light"
              >
                <Ionicons name="trash-outline" size={15} color={colors.ink2} />
                <Text style={styles.halfBtnText}>사진 지우기</Text>
              </PressableScale>
            </View>
          </>
        ) : (
          <View style={styles.emptyPhoto}>
            <Ionicons name="scan-outline" size={26} color={colors.ink4} />
            <Text style={styles.emptyPhotoText}>
              아직 사진이 없어요. 카메라로 촬영하거나 앨범에서 불러와 주세요.
            </Text>
          </View>
        )}

        <Text style={styles.hintText}>
          핀을 끌어 사진 속 실제 화면 모서리에 맞추세요. 손가락으로 조금씩 밀면 미세 조정돼요. 찍은 사진은 앱을 다시 열면
          사라져요(핀 좌표·설정은 저장돼요).
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>마스크 · 좌표 내보내기</Text>
          <Text style={styles.countText}>{res.label}</Text>
        </View>

        <Text style={styles.fieldLabel}>출력 해상도 (마스크 · 좌표 기준)</Text>
        <View style={styles.chipRow}>
          {OUTPUT_RESOLUTIONS.map((r) => (
            <Chip key={r.key} label={r.label} active={outKey === r.key} onPress={() => setOutKey(r.key)} />
          ))}
        </View>

        {health.message ? (
          <View style={styles.warnRow}>
            <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
            <Text style={styles.warnText}>{health.message}</Text>
          </View>
        ) : null}

        <View style={styles.rectGrid}>
          {CORNER_KEYS.map((k) => {
            const px = quadPx[k];
            const n = quad[k];
            const photoX = photo ? Math.round(n.x * photo.width) : null;
            const photoY = photo ? Math.round(n.y * photo.height) : null;
            return (
              <View key={k} style={styles.rectCell}>
                <Text style={styles.rectCellTag}>
                  {CORNER_LABELS[k]} · {CORNER_NAMES_KO[k]}
                </Text>
                <Text style={styles.rectCellVal}>
                  {px.x}, {px.y}px
                </Text>
                <Text style={styles.rectCellNote}>
                  정규화 {n.x.toFixed(3)}, {n.y.toFixed(3)}
                </Text>
                {photoX !== null && photoY !== null ? (
                  <Text style={styles.rectCellNote}>
                    사진 px {photoX}, {photoY}
                  </Text>
                ) : null}
                <Text style={styles.rectCellNote}>
                  매드매퍼 {n.x.toFixed(3)}, {(1 - n.y).toFixed(3)} (y 위로)
                </Text>
              </View>
            );
          })}
        </View>

        <PressableScale onPress={shareSvg} style={[styles.primaryBtn, { marginTop: sp.md }]} haptic="medium">
          <Ionicons name="image-outline" size={16} color={colors.onLime} />
          <Text style={styles.primaryBtnText}>SVG 마스크 저장 · 공유</Text>
        </PressableScale>
        <View style={styles.row2}>
          <PressableScale onPress={shareJson} style={styles.halfBtn} haptic="light">
            <Ionicons name="code-slash-outline" size={15} color={colors.ink2} />
            <Text style={styles.halfBtnText}>Quad JSON</Text>
          </PressableScale>
          <PressableScale onPress={shareOsc} style={styles.halfBtn} haptic="light">
            <Ionicons name="terminal-outline" size={15} color={colors.ink2} />
            <Text style={styles.halfBtnText}>OSC 스크립트</Text>
          </PressableScale>
        </View>
        <Text style={styles.hintText}>
          SVG = 흰색이 투사 영역인 흑백 마스크 · JSON = 매드매퍼 Quad 좌표(정규화·px·y-up·OSC 주소) · OSC = python-osc 로
          핸들 좌표를 보내는 참고 스크립트예요. 카메라 AI 진단(📸)으로 찍으면 AI가 무엇을 얼마나 움직일지 음성으로 안내해요.
        </Text>
      </View>
    </>
  );

  /* ─────────────────────────── ② 엣지 블렌딩 ─────────────────────────── */

  const midSample = blend.samples[Math.floor((blend.samples.length - 1) / 2)];

  const renderBlend = () => (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>2대 프로젝터 엣지 블렌딩 계산기</Text>
        <Text style={styles.cardSub}>
          배치 · 겹침 폭 · 감마를 정하면 전체 캔버스, A/B Input Rect, 겹침 px, 밝기 곡선을 계산해요.
        </Text>

        <Text style={styles.fieldLabel}>배치</Text>
        <View style={styles.chipRow}>
          <Chip label="가로 (좌·우)" active={arrangement === 'horizontal'} onPress={() => setArrangement('horizontal')} />
          <Chip label="세로 (상·하)" active={arrangement === 'vertical'} onPress={() => setArrangement('vertical')} />
        </View>

        <Text style={styles.fieldLabel}>해상도 (프로젝터 1대)</Text>
        <View style={styles.chipRow}>
          {OUTPUT_RESOLUTIONS.map((r) => (
            <Chip key={r.key} label={r.label} active={outKey === r.key} onPress={() => setOutKey(r.key)} />
          ))}
        </View>

        <Text style={styles.fieldLabel}>겹침 폭 (Overlap 5~35%)</Text>
        <View style={styles.stepperRow}>
          <PressableScale onPress={() => nudgeOverlap(-5)} style={styles.stepBtn} haptic="light" accessibilityLabel="겹침 줄이기">
            <Ionicons name="remove" size={18} color={colors.ink2} />
          </PressableScale>
          <View style={styles.stepValBox}>
            <Text style={styles.stepVal}>{blend.overlapPercent}%</Text>
            <Text style={styles.stepValSub}>{blend.overlapPx}px</Text>
          </View>
          <PressableScale onPress={() => nudgeOverlap(5)} style={styles.stepBtn} haptic="light" accessibilityLabel="겹침 늘리기">
            <Ionicons name="add" size={18} color={colors.ink2} />
          </PressableScale>
        </View>
        <View style={styles.chipRow}>
          {[10, 15, 20, 25, 30].map((p) => (
            <Chip
              key={p}
              label={`${p}%`}
              active={blend.overlapPercent === p}
              onPress={() => setOverlapPercent(p)}
              compact
            />
          ))}
        </View>

        <Text style={styles.fieldLabel}>감마 (Gamma 1.0~3.0 · 기본 2.2)</Text>
        <View style={styles.stepperRow}>
          <PressableScale onPress={() => nudgeGamma(-0.1)} style={styles.stepBtn} haptic="light" accessibilityLabel="감마 낮추기">
            <Ionicons name="remove" size={18} color={colors.ink2} />
          </PressableScale>
          <View style={styles.stepValBox}>
            <Text style={styles.stepVal}>{blend.gamma.toFixed(1)}</Text>
            <Text style={styles.stepValSub}>Gamma</Text>
          </View>
          <PressableScale onPress={() => nudgeGamma(0.1)} style={styles.stepBtn} haptic="light" accessibilityLabel="감마 높이기">
            <Ionicons name="add" size={18} color={colors.ink2} />
          </PressableScale>
        </View>
        <View style={styles.chipRow}>
          {[1.8, 2.0, 2.2, 2.4, 2.6].map((g) => (
            <Chip
              key={g}
              label={g.toFixed(1)}
              active={Math.abs(blend.gamma - g) < 0.001}
              onPress={() => setGamma(g)}
              compact
            />
          ))}
        </View>

        <Text style={styles.fieldLabel}>페이드 커브</Text>
        <View style={styles.chipRow}>
          {BLEND_CURVES.map((c) => (
            <Chip key={c.key} label={c.label} active={curve === c.key} onPress={() => setCurve(c.key)} />
          ))}
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>계산 결과</Text>
          <Text style={styles.countText}>{arrangementLabel(blend.arrangement)}</Text>
        </View>

        <View style={styles.sumBox}>
          <SumCell val={`${blend.canvas.width}×${blend.canvas.height}`} label="전체 캔버스 px" />
          <View style={styles.sumDiv} />
          <SumCell val={`${blend.overlapPx}px`} label={`겹침 ${blend.overlapPercent}%`} />
          <View style={styles.sumDiv} />
          <SumCell val={blend.gamma.toFixed(1)} label="Gamma" />
        </View>

        <View style={styles.projRow}>
          <ProjectorRectCard p={blend.projectorA} caption={arrangement === 'horizontal' ? '왼쪽 · 기준' : '위 · 기준'} overlapPx={blend.overlapPx} />
          <ProjectorRectCard p={blend.projectorB} caption={arrangement === 'horizontal' ? '오른쪽 · 조정' : '아래 · 조정'} overlapPx={blend.overlapPx} />
        </View>

        <BlendCurveGraph result={blend} />

        <Text style={styles.hintText}>
          마스크 신호 = 커브^(1/Gamma). 프로젝터 감마(≈2.2)를 거치면 겹침 구간의 빛 밝기 합(A+B)이 1로 일정해져요. 가운데
          신호 A {midSample.aSignal.toFixed(3)} · B {midSample.bSignal.toFixed(3)} → 합산 밝기 {midSample.sum.toFixed(3)}.
        </Text>

        <PressableScale onPress={shareBlend} style={[styles.primaryBtn, { marginTop: sp.md }]} haptic="light">
          <Ionicons name="share-outline" size={16} color={colors.onLime} />
          <Text style={styles.primaryBtnText}>세팅 요약 공유</Text>
        </PressableScale>
        <Text style={styles.hintText}>
          매드매퍼: A·B Quad 를 함께 선택 → Soft Edge 체크 → Auto Setup → 겹침 쪽 Width 를 {blend.overlapPx}px, Power(Gamma) 를{' '}
          {blend.gamma.toFixed(1)} 에 맞추세요.
        </Text>
      </View>
    </>
  );

  /* ─────────────────────────── ③ 가운데 정렬 코치 ─────────────────────────── */

  const renderCoach = () => (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>AI 카메라 진단 · 음성 코치</Text>
        <Text style={styles.cardSub}>
          가운데가 어떻게 어긋났는지 사진 한 장 또는 실시간 카메라로 AI에게 물어보세요. A는 고정, B만 움직이게 알려 줘요.
        </Text>
        {renderAiButtons('coach')}
        {renderAiOutput('coach')}
      </View>

      <View style={styles.card}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>고정 A · 조정 B 다이어그램</Text>
          <Text style={styles.countText}>{arrangementLabel(arrangement)}</Text>
        </View>
        <Text style={styles.cardSub}>
          A(라임) 4점은 고정, B(골드)만 미세하게 밀어요. 아래 증상을 고르면 어느 코너를 어느 쪽으로 미는지 강조돼요.
        </Text>
        <ABCornerDiagram
          arrangement={arrangement}
          overlapPercent={blend.overlapPercent}
          overlapPx={blend.overlapPx}
          symptom={selectedSymptom}
        />
        <View style={styles.legendRow}>
          <LegendDot color={colors.limeInk} label="A · 고정 (기준)" />
          <LegendDot color={colors.gold} label="B · 조정 (이동)" />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>증상 빠른 선택</Text>
        <Text style={styles.cardSub}>
          지금 가운데가 어떻게 보이는지 누르면 — 어느 코너·설정을 밀지 바로 알려 줘요.
        </Text>

        {ALIGNMENT_SYMPTOMS.map((s) => {
          const on = symptomId === s.id;
          return (
            <View key={s.id} style={styles.symItem}>
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  setSymptomId(on ? null : s.id);
                }}
                style={styles.symHeadBtn}
                haptic="light"
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.symTitle, on && styles.symTitleOn]}>{s.title}</Text>
                  {!on ? (
                    <Text style={styles.symLooks} numberOfLines={2}>
                      {s.looks}
                    </Text>
                  ) : null}
                </View>
                <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={16} color={colors.ink3} />
              </PressableScale>

              {on ? (
                <View style={styles.symDetail}>
                  <Text style={styles.symLooks}>{s.looks}</Text>
                  <View style={styles.symWhereBox}>
                    <Ionicons name="locate-outline" size={14} color={colors.limeInk} />
                    <Text style={styles.symWhereText}>{s.where}</Text>
                  </View>
                  {s.gammaHint ? (
                    <View style={styles.gammaChip}>
                      <Text style={styles.gammaChipText}>{s.gammaHint}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.symCause}>원인 · {s.cause}</Text>
                  <Text style={styles.symStepHead}>매드매퍼 해결 순서</Text>
                  {s.steps.map((step, i) => (
                    <View key={i} style={styles.symStepRow}>
                      <View style={styles.symStepNo}>
                        <Text style={styles.symStepNoText}>{i + 1}</Text>
                      </View>
                      <Text style={styles.symStepText}>{step}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      <View style={styles.card}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>가운데 정렬 5단계</Text>
          <Text style={styles.countText}>
            {checkedCount} / {ALIGNMENT_STEPS.length} 완료
          </Text>
        </View>
        <Text style={styles.cardSub}>위에서부터 순서대로 탭해서 완료 체크하세요. 다른 도구 갔다 와도 유지돼요.</Text>

        {ALIGNMENT_STEPS.map((st) => {
          const on = checkedSteps.includes(st.id);
          return (
            <PressableScale
              key={st.id}
              onPress={() => toggleStep(st.id)}
              style={[styles.stepRow, on && styles.stepRowOn]}
              haptic="light"
            >
              <Ionicons
                name={on ? 'checkmark-circle' : 'ellipse-outline'}
                size={24}
                color={on ? colors.limeInk : colors.ink4}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.stepTitle, on && styles.stepTitleOn]}>
                  {st.no}. {st.title}
                </Text>
                <Text style={styles.stepDetail}>{st.detail}</Text>
                <Text style={styles.stepTip}>팁 · {st.tip}</Text>
              </View>
            </PressableScale>
          );
        })}

        {checkedCount > 0 ? (
          <PressableScale
            onPress={() => {
              tapHaptic();
              setCheckedSteps([]);
            }}
            style={styles.ghostBtn}
            haptic="light"
          >
            <Ionicons name="refresh-outline" size={14} color={colors.ink2} />
            <Text style={styles.ghostBtnText}>체크 모두 지우기</Text>
          </PressableScale>
        ) : null}
      </View>
    </>
  );

  /* ─────────────────────────── ④ 패턴 · 가이드 ─────────────────────────── */

  const renderGuide = () => (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>프로젝터 정렬 패턴</Text>
        <Text style={styles.cardSub}>
          4모서리 마커 + 중앙 십자선 + 3분할 격자 — 프로젝터 화면에 띄우고 폰으로 찍어 4점을 맞추세요.
        </Text>
        <PatternPreviewBox />
        <PressableScale
          onPress={() => {
            tapHaptic();
            setPatternOpen(true);
          }}
          style={[styles.primaryBtn, { marginTop: sp.md }]}
          haptic="medium"
        >
          <Ionicons name="expand-outline" size={17} color={colors.onLime} />
          <Text style={styles.primaryBtnText}>전체화면 패턴 띄우기</Text>
        </PressableScale>
        <Text style={styles.hintText}>
          2대면 A·B 화면에 각각 같은 패턴을 띄우고, 가운데 겹침 구간에서 격자와 십자선이 한 줄로 포개지게 맞춰요. 노트북
          등 출력 화면을 전체화면으로 띄워 프로젝터에 보내면 돼요.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>현장 사용 순서</Text>
        {[
          {
            no: 1,
            title: '패턴 쏘기',
            detail: '④ 패턴 · 가이드의 전체화면 패턴을 프로젝터(또는 매드매퍼) 화면에 띄워요.',
          },
          {
            no: 2,
            title: '폰으로 찍기 — AI가 바로 진단',
            detail:
              '① 보정 · 4점의 「📸 카메라 찍고 AI 진단 듣기」를 누르면 사진을 찍고 AI가 매드매퍼 보정 상태를 한국어 음성으로 알려 줘요. 셔터 없이 계속 비추며 듣고 싶으면 「🎥 실시간 AI 코칭 시작」을 누르세요.',
          },
          {
            no: 3,
            title: '4점 맞추고 좌표 · 마스크 보내기',
            detail:
              '사진 위 TL·TR·BR·BL 핀을 실제 화면 모서리에 맞춘 뒤 SVG 마스크 · Quad JSON · OSC 스크립트를 매드매퍼로 보내요.',
          },
        ].map((seq) => (
          <View key={seq.no} style={styles.seqRow}>
            <View style={styles.seqNo}>
              <Text style={styles.seqNoText}>{seq.no}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.seqTitle}>{seq.title}</Text>
              <Text style={styles.seqDetail}>{seq.detail}</Text>
            </View>
          </View>
        ))}
      </View>
    </>
  );

  return (
    <View style={{ gap: sp.md }}>
      {/* 맨 위 안내 + AI 활성 배지 */}
      <View style={styles.card}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>프로젝터 매핑</Text>
          <View style={styles.aiBadgeOn}>
            <Ionicons name="sparkles" size={11} color={colors.limeInk} />
            <Text style={styles.aiBadgeOnText}>AI 카메라 진단 · 음성 코치</Text>
          </View>
        </View>
        <Text style={styles.cardSub}>
          매드매퍼 프로젝터 보정 · 2대 엣지 블렌딩 · 가운데 정렬 코치. AI가 사진을 보고 무엇을 움직일지 한국어로 말해 줘요.
        </Text>
        <View style={styles.aiNote}>
          <Ionicons name="sparkles-outline" size={13} color={colors.limeInk} />
          <Text style={styles.aiNoteText}>
            📸 사진을 한 장 찍어 진단받거나, 🎥 실시간 AI 코칭을 켜면 셔터 없이 카메라로 비추는 동안 4~6초마다 자동으로
            진단하고 음성으로 알려 줘요. (인터넷 필요)
          </Text>
        </View>
      </View>

      {/* 현장 상황 파악 */}
      <View style={styles.card}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>현장 상황 파악</Text>
          <Text style={styles.countText}>{plan ? '맞춤 안내 준비됨' : '3개만 고르면 돼요'}</Text>
        </View>
        <Text style={styles.cardSub}>
          지금 현장에 맞게 고르면 — 먼저 볼 화면과 1단계부터 따라 할 순서를 바로 알려 줘요. 아래 버튼으로 바로 AI 진단도 받을 수 있어요.
        </Text>

        {renderAiButtons('situation')}
        {renderAiOutput('situation')}

        {SITUATION_OPTIONS.map((group) => (
          <View key={group.key}>
            <Text style={styles.fieldLabel}>{group.label}</Text>
            <View style={styles.chipRow}>
              {group.items.map((it) => (
                <Chip
                  key={it.value}
                  label={it.label}
                  active={situation[group.key] === it.value}
                  onPress={() => pickSituation(group.key, it.value)}
                />
              ))}
            </View>
          </View>
        ))}

        {plan && activePlanTab ? (
          <View style={styles.planBox}>
            <Text style={styles.planHead}>{plan.headline}</Text>
            <Text style={styles.planTab}>먼저 볼 화면 · {activePlanTab.label}</Text>
            {plan.steps.map((step, i) => (
              <View key={i} style={styles.planStepRow}>
                <View style={styles.planStepNo}>
                  <Text style={styles.planStepNoText}>{i + 1}</Text>
                </View>
                <Text style={styles.planStepText}>{step}</Text>
              </View>
            ))}
            {plan.warnings.map((w, i) => (
              <View key={`warn-${i}`} style={styles.warnRow}>
                <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
                <Text style={styles.warnText}>{w}</Text>
              </View>
            ))}
            <PressableScale onPress={() => { tapHaptic(); setSub(plan.tab); }} style={styles.planGoBtn} haptic="light">
              <Text style={styles.planGoText}>{activePlanTab.label} 화면 열기</Text>
              <Ionicons name="arrow-forward" size={14} color={colors.limeInk} />
            </PressableScale>
          </View>
        ) : null}
      </View>

      {/* 서브 탭 */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.subTabRow}>
        {SUB_TABS.map((t) => {
          const on = sub === t.key;
          return (
            <PressableScale
              key={t.key}
              onPress={() => {
                tapHaptic();
                setSub(t.key);
              }}
              style={[styles.subTab, on && styles.subTabOn]}
              haptic="light"
            >
              <Ionicons name={t.icon} size={14} color={on ? colors.onLime : colors.ink3} />
              <Text style={[styles.subTabLabel, on && styles.subTabLabelOn]}>{t.label}</Text>
            </PressableScale>
          );
        })}
      </ScrollView>

      {notice ? (
        <View style={styles.toast}>
          <Ionicons name="checkmark-circle" size={15} color={colors.limeInk} />
          <Text style={styles.toastText}>{notice}</Text>
        </View>
      ) : null}

      {sub === 'fix' && renderFix()}
      {sub === 'blend' && renderBlend()}
      {sub === 'coach' && renderCoach()}
      {sub === 'guide' && renderGuide()}

      {/* 전체화면 패턴 모달 */}
      <Modal
        visible={patternOpen}
        animationType="fade"
        onRequestClose={() => setPatternOpen(false)}
        presentationStyle="overFullScreen"
        statusBarTranslucent
      >
        <SafeAreaView style={styles.patternRoot} edges={['top', 'bottom']}>
          <View style={styles.patternHead}>
            <Text style={styles.patternHeadText}>프로젝터 정렬 패턴 · 4모서리 + 중앙 십자선</Text>
            <PressableScale onPress={() => setPatternOpen(false)} style={styles.patternClose} haptic="light">
              <Ionicons name="close" size={16} color="#FFFFFF" />
              <Text style={styles.patternCloseText}>닫기</Text>
            </PressableScale>
          </View>
          <View style={styles.patternStage}>
            <ProjectionPattern width={patW} height={patH} />
          </View>
          <Text style={styles.patternFoot}>
            ① 패턴 쏘기 → ② 폰으로 찍기 → ③ 4점 맞추고 좌표 · 마스크 보내기
          </Text>
        </SafeAreaView>
      </Modal>

      {/* 실시간 AI 코칭 모달 — 진짜 꽉 찬 전체화면 몰입 모드 (헤더 · 하단 탭 · 상태바 숨김) */}
      <Modal
        visible={liveOpen}
        animationType="fade"
        onRequestClose={closeLiveCoach}
        presentationStyle="fullScreen"
        statusBarTranslucent
        navigationBarTranslucent
      >
        <StatusBar hidden />
        <View style={styles.liveRoot}>
          {camPerm?.granted ? (
            <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" onCameraReady={onLiveCameraReady} />
          ) : null}

          {/* 화면 아무 곳이나 탭 → 하단 자막 카드 접기/펼치기 (✕ 나오기는 항상 보임) */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!voiceSheetOpen) setLiveCardCollapsed((v) => !v);
            }}
            accessibilityLabel="자막 카드 접기 또는 펼치기"
          />

          <View style={styles.liveOverlay} pointerEvents="box-none">
            {/* 좌측 상단: 아주 작은 상태 배지 · 우측 상단: ✕ 나오기 */}
            <View style={[styles.liveTopBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
              <View style={styles.liveTopPill} pointerEvents="none">
                <View style={[styles.liveDot, { backgroundColor: liveBadge.color }]} />
                <Text style={styles.liveTopText}>{liveBadge.label}</Text>
                <Text style={styles.liveTopRemain}>· {liveRoundText}</Text>
              </View>
              <PressableScale onPress={closeLiveCoach} style={styles.liveExitBtn} haptic="medium">
                <Ionicons name="close" size={17} color="#FFFFFF" />
                <Text style={styles.liveExitText}>나오기</Text>
              </PressableScale>
            </View>

            <View style={styles.liveStage} pointerEvents="none">
              <View style={styles.liveFrameGuide} />
            </View>

            {!liveCardCollapsed ? (
              <View
                style={[styles.liveBottomWrap, { paddingBottom: Math.max(insets.bottom, 10) + 4 }]}
                pointerEvents="box-none"
              >
                <View style={styles.liveBottom}>
                  <View style={styles.liveCardHead}>
                    <View style={styles.liveCardHeadLeft}>
                      <View style={[styles.liveDot, { backgroundColor: liveBadge.color }]} />
                      <Text style={styles.liveCardHeadText}>{liveBadge.label}</Text>
                    </View>
                    <PressableScale
                      onPress={() => {
                        tapHaptic();
                        setLiveCardCollapsed(true);
                      }}
                      style={styles.liveCardFoldBtn}
                      haptic="light"
                    >
                      <Ionicons name="chevron-down" size={16} color="rgba(255,255,255,0.85)" />
                    </PressableScale>
                  </View>

                  <Text style={styles.liveSummary} numberOfLines={1}>
                    {liveSummaryLine}
                  </Text>
                  <Text style={styles.liveSpeech} numberOfLines={2}>
                    {liveSpeechLine}
                  </Text>

                  {liveQuestion && (liveQuestion.text || liveQuestion.options.length > 0) ? (
                    <View style={styles.liveQuestionBox}>
                      {liveQuestion.text ? (
                        <Text style={styles.liveQuestionText} numberOfLines={2}>
                          ❓ {liveQuestion.text}
                        </Text>
                      ) : null}
                      {liveQuestion.options.length > 0 ? (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.liveQuestionChips}
                        >
                          {liveQuestion.options.map((opt) => (
                            <PressableScale
                              key={opt}
                              onPress={() => void answerLiveQuestion(opt)}
                              style={[styles.liveQuestionChip, liveBusy && styles.aiBtnDisabled]}
                              haptic="medium"
                              disabled={liveBusy}
                            >
                              <Text style={styles.liveQuestionChipText}>{opt}</Text>
                            </PressableScale>
                          ))}
                        </ScrollView>
                      ) : null}
                    </View>
                  ) : null}

                  <View style={styles.liveBtnRow}>
                    <PressableScale onPress={toggleLivePause} style={[styles.liveMiniBtn, styles.liveMiniBtnPrimary]} haptic="medium">
                      <Ionicons name={livePaused ? 'play' : 'pause'} size={15} color={colors.onLime} />
                      <Text style={styles.liveMiniBtnPrimaryText}>
                        {livePaused ? (liveErrorPaused ? '계속하기' : '계속') : '일시정지'}
                      </Text>
                    </PressableScale>
                    <PressableScale onPress={replayLiveSpeech} style={styles.liveMiniBtn} haptic="light">
                      <Ionicons name="volume-medium-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.liveMiniBtnText}>다시 듣기</Text>
                    </PressableScale>
                    <PressableScale onPress={openVoiceSheet} style={styles.liveMiniBtn} haptic="light">
                      <Ionicons name="options-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.liveMiniBtnText}>목소리</Text>
                    </PressableScale>
                  </View>
                </View>
              </View>
            ) : (
              <View
                style={[styles.liveBottomWrap, { paddingBottom: Math.max(insets.bottom, 10) + 4 }]}
                pointerEvents="box-none"
              >
                <PressableScale
                  onPress={() => {
                    tapHaptic();
                    setLiveCardCollapsed(false);
                  }}
                  style={styles.liveCollapsedPill}
                  haptic="light"
                >
                  <View style={[styles.liveDot, { backgroundColor: liveBadge.color }]} />
                  <Text style={styles.liveCollapsedText} numberOfLines={1}>
                    {liveQuestion ? '❓ 질문에 답하기' : liveSummaryLine}
                  </Text>
                  <Ionicons name="chevron-up" size={16} color="#FFFFFF" />
                </PressableScale>
              </View>
            )}
          </View>

          {renderVoiceSheet()}
        </View>
      </Modal>

      {/* 목소리 설정 시트 — 실시간 모달 밖(진단 결과 카드)에서 열 때 */}
      <Modal
        visible={voiceSheetOpen && !liveOpen}
        transparent
        animationType="fade"
        onRequestClose={closeVoiceSheet}
        statusBarTranslucent
        navigationBarTranslucent
      >
        {renderVoiceSheet()}
      </Modal>

      {/* 📞 AI와 말하며 맞추기 (Gemini Live 양방향 음성 + 카메라)
          · 「📞」 버튼을 눌러 liveCallOpen 이 되기 전에는 절대 마운트하지 않는다
            (visible=false 로 미리 마운트하면 useAudioStream 이 즉시 실행돼 매핑 탭 진입만으로 충돌한다) */}
      {liveCallOpen && LiveCoachModal ? (
        <LiveCoachBoundary onError={handleLiveCallError}>
          <LiveCoachModal
            visible={liveCallOpen}
            context={buildAiContext('실시간 양방향 음성 코칭 — 카메라 영상과 목소리를 실시간으로 보내며 대화', null)}
            onClose={closeLiveCall}
          />
        </LiveCoachBoundary>
      ) : null}
    </View>
  );
}

/* ─────────────────────────── 사진 위 4점 핀 ─────────────────────────── */

function CornerPin({
  cornerKey,
  corner,
  canvasW,
  canvasH,
  active,
  onMove,
  onActive,
}: {
  cornerKey: CornerKey;
  corner: Pt;
  canvasW: number;
  canvasH: number;
  active: boolean;
  onMove: (key: CornerKey, next: Pt) => void;
  onActive: (key: CornerKey | null) => void;
}) {
  const cornerRef = useRef(corner);
  cornerRef.current = corner;
  const sizeRef = useRef({ w: canvasW, h: canvasH });
  sizeRef.current = { w: canvasW, h: canvasH };
  const startRef = useRef<Pt>(corner);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onActiveRef = useRef(onActive);
  onActiveRef.current = onActive;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          startRef.current = { x: cornerRef.current.x, y: cornerRef.current.y };
          if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
          onActiveRef.current(cornerKey);
        },
        onPanResponderMove: (_e, g) => {
          const { w, h } = sizeRef.current;
          if (w <= 0 || h <= 0) return;
          onMoveRef.current(cornerKey, {
            x: clamp01(startRef.current.x + g.dx / w),
            y: clamp01(startRef.current.y + g.dy / h),
          });
        },
        onPanResponderRelease: () => onActiveRef.current(null),
        onPanResponderTerminate: () => onActiveRef.current(null),
      }),
    [cornerKey],
  );

  const x = corner.x * canvasW;
  const y = corner.y * canvasH;
  const labelBelow = cornerKey === 'tl' || cornerKey === 'tr';
  const labelRight = cornerKey === 'tl' || cornerKey === 'bl';

  return (
    <View
      {...responder.panHandlers}
      style={[styles.pinHit, { left: x - PIN_HIT / 2, top: y - PIN_HIT / 2 }]}
      accessibilityLabel={`${CORNER_LABELS[cornerKey]} 핀`}
    >
      <View style={[styles.pinRing, active && styles.pinRingActive]}>
        <View style={styles.pinDot} />
      </View>
      <View
        pointerEvents="none"
        style={[
          styles.pinTag,
          labelBelow ? { top: PIN_HIT - 4 } : { bottom: PIN_HIT - 4 },
          labelRight ? { left: PIN_HIT - 12 } : { right: PIN_HIT - 12 },
        ]}
      >
        <Text style={styles.pinTagText}>{CORNER_LABELS[cornerKey]}</Text>
      </View>
    </View>
  );
}

/* ─────────────────────────── 선분 (RN View 회전) ─────────────────────────── */

function EdgeLine({ a, b, color, width = 2 }: { a: Pt; b: Pt; color: string; width?: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return null;
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  const angle = Math.atan2(dy, dx);
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: midX - len / 2,
        top: midY - width / 2,
        width: len,
        height: width,
        borderRadius: width / 2,
        backgroundColor: color,
        transform: [{ rotate: `${angle}rad` }],
      }}
    />
  );
}

/* ─────────────────────────── 공용 작은 부품 ─────────────────────────── */

/** 선택 필드(컬러 매칭 · 프로젝터 설정 체크 · 미세조정) — 값이 있을 때만 보이는 접이식 섹션 */
function DiagnoseExtrasSection({ result }: { result: DiagnoseResult }) {
  const [open, setOpen] = useState(false);
  if (!hasDiagnoseExtras(result)) return null;
  const cc = result.colorCheck;
  const colorRows = cc
    ? [
        { key: 'brightness', label: '밝기', text: cc.brightness },
        { key: 'colorTemp', label: '색온도', text: cc.colorTemp },
        { key: 'rgbAdjust', label: 'RGB 조정', text: cc.rgbAdjust },
        { key: 'contrast', label: '대비', text: cc.contrast },
      ].filter((r) => !!r.text)
    : [];
  const ps = result.projectorSettings ?? [];
  return (
    <View style={styles.extrasBox}>
      <PressableScale
        onPress={() => {
          tapHaptic();
          setOpen((v) => !v);
        }}
        style={styles.extrasHead}
        haptic="light"
      >
        <Text style={styles.extrasTitle}>🎨 컬러 매칭 · 프로젝터 설정 체크 · 미세조정</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.ink3} />
      </PressableScale>
      {!open && result.fineTune ? (
        <Text style={styles.extrasPeek} numberOfLines={1}>
          미세조정 · {result.fineTune}
        </Text>
      ) : null}
      {open ? (
        <View style={{ gap: 10, marginTop: 8 }}>
          {colorRows.length > 0 ? (
            <View>
              <Text style={styles.extrasSubLabel}>컬러 매칭</Text>
              {colorRows.map((r) => (
                <View key={r.key} style={styles.extrasRow}>
                  <View style={styles.extrasPill}>
                    <Text style={styles.extrasPillText}>{r.label}</Text>
                  </View>
                  <Text style={[styles.extrasText, { flex: 1, minWidth: 0 }]}>{r.text}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {ps.length > 0 ? (
            <View>
              <Text style={styles.extrasSubLabel}>프로젝터 설정 체크</Text>
              {ps.map((p, i) => (
                <View key={`${p.item}-${i}`} style={styles.extrasRow}>
                  <Ionicons name="checkbox-outline" size={14} color={colors.limeInk} style={{ marginTop: 2 }} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    {p.item ? <Text style={styles.extrasItem}>{p.item}</Text> : null}
                    {p.check ? <Text style={[styles.extrasText, { flex: 1, minWidth: 0 }]}>{p.check}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          {result.fineTune ? (
            <View>
              <Text style={styles.extrasSubLabel}>미세조정</Text>
              <View style={styles.extrasFineBox}>
                <Text style={styles.extrasText}>{result.fineTune}</Text>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
  compact,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  compact?: boolean;
}) {
  return (
    <PressableScale
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      style={[styles.chip, compact && styles.chipCompact, active && styles.chipOn]}
      haptic="light"
    >
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </PressableScale>
  );
}

function SumCell({ val, label }: { val: string; label: string }) {
  return (
    <View style={styles.sumCell}>
      <Text style={styles.sumVal}>{val}</Text>
      <Text style={styles.sumLabel}>{label}</Text>
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function ProjectorRectCard({ p, caption, overlapPx }: { p: BlendProjector; caption: string; overlapPx: number }) {
  return (
    <View style={styles.projCard}>
      <Text style={styles.projHead}>
        프로젝터 {p.name} · {caption}
      </Text>
      <Text style={styles.projLabel}>Input Rect</Text>
      <Text style={styles.projVal}>x {p.inputRect.x} · y {p.inputRect.y}</Text>
      <Text style={styles.projVal}>
        w {p.inputRect.w} · h {p.inputRect.h}
      </Text>
      <Text style={styles.projNote}>
        Soft Edge {blendSideLabel(p.blendSide)} · {overlapPx}px
      </Text>
    </View>
  );
}

/* ─────────────────────────── 밝기 곡선 미니 그래프 (순수 RN View) ─────────────────────────── */

function BlendCurveGraph({ result }: { result: EdgeBlendResult }) {
  const [w, setW] = useState(0);
  const H = 140;
  const padL = 30;
  const padR = 8;
  const padT = 12;
  const padB = 22;
  const plotW = Math.max(1, w - padL - padR);
  const plotH = H - padT - padB;
  const px = (t: number) => padL + t * plotW;
  const py = (v: number) => padT + (1 - clamp01(v)) * plotH;

  const series: { key: string; color: string; values: number[] }[] = [
    { key: 'A', color: colors.limeInk, values: result.samples.map((s) => s.aSignal) },
    { key: 'B', color: colors.gold, values: result.samples.map((s) => s.bSignal) },
    { key: 'sum', color: colors.ink, values: result.samples.map((s) => s.sum) },
  ];

  return (
    <View style={styles.graphBox}>
      <View style={{ height: H }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 ? (
          <>
            <View pointerEvents="none" style={[styles.graphGrid, { left: padL, top: padT, width: plotW, height: 1 }]} />
            <View pointerEvents="none" style={[styles.graphGrid, { left: padL, top: padT + plotH, width: plotW, height: 1 }]} />
            <View
              pointerEvents="none"
              style={[styles.graphGrid, { left: padL + plotW / 2, top: padT, width: 1, height: plotH }]}
            />
            {series.map((s) =>
              s.values.slice(0, -1).map((v, i) => (
                <EdgeLine
                  key={`${s.key}-${i}`}
                  a={{ x: px(result.samples[i].t), y: py(v) }}
                  b={{ x: px(result.samples[i + 1].t), y: py(s.values[i + 1]) }}
                  color={s.color}
                  width={2}
                />
              )),
            )}
            <Text style={[styles.graphAxis, { left: 0, top: padT - 6 }]}>1.0</Text>
            <Text style={[styles.graphAxis, { left: 0, top: padT + plotH - 6 }]}>0</Text>
            <Text style={[styles.graphAxis, { left: padL, top: padT + plotH + 5 }]}>겹침 시작 · A 100%</Text>
            <Text style={[styles.graphAxis, { right: padR, top: padT + plotH + 5 }]}>겹침 끝 · B 100%</Text>
          </>
        ) : null}
      </View>
      <View style={styles.legendRow}>
        <LegendDot color={colors.limeInk} label="A 마스크 신호" />
        <LegendDot color={colors.gold} label="B 마스크 신호" />
        <LegendDot color={colors.ink} label="합산 빛 A+B" />
      </View>
    </View>
  );
}

/* ─────────────────────────── 고정 A · 조정 B 다이어그램 ─────────────────────────── */

function CornerMark({
  x,
  y,
  label,
  color,
  highlighted,
  labelDir,
  labelV,
}: {
  x: number;
  y: number;
  label: string;
  color: string;
  highlighted: boolean;
  labelDir: 'left' | 'right';
  labelV: 'up' | 'down';
}) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: 0, height: 0 }}>
      {highlighted ? <View style={[ds.hl, { borderColor: color }]} /> : null}
      <View style={[ds.dot, { backgroundColor: color }]} />
      <Text
        style={[
          ds.markLabel,
          { color },
          labelDir === 'left' ? { right: 9, textAlign: 'right' } : { left: 9, textAlign: 'left' },
          labelV === 'up' ? { bottom: 5 } : { top: 5 },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function ABCornerDiagram({
  arrangement,
  overlapPercent,
  overlapPx,
  symptom,
}: {
  arrangement: BlendArrangement;
  overlapPercent: number;
  overlapPx: number;
  symptom: AlignmentSymptom | null;
}) {
  const [w, setW] = useState(0);
  const horizontal = arrangement === 'horizontal';
  const H = horizontal ? 172 : 240;
  const innerW = Math.max(1, w - DIAG_PAD * 2);
  const innerH = H - DIAG_PAD * 2;
  const ov = clamp(overlapPercent, BLEND_OVERLAP_MIN, BLEND_OVERLAP_MAX) / 100;
  const total = 2 - ov;
  const afrac = 1 / total;
  const ovfrac = ov / total;

  let aRect = { x: 0, y: 0, w: 0, h: 0 };
  let bRect = { x: 0, y: 0, w: 0, h: 0 };
  let ovRect = { x: 0, y: 0, w: 0, h: 0 };
  if (horizontal) {
    const aW = innerW * afrac;
    const ovW = innerW * ovfrac;
    aRect = { x: DIAG_PAD, y: DIAG_PAD, w: aW, h: innerH };
    bRect = { x: DIAG_PAD + innerW - aW, y: DIAG_PAD, w: aW, h: innerH };
    ovRect = { x: DIAG_PAD + aW - ovW, y: DIAG_PAD, w: ovW, h: innerH };
  } else {
    const aH = innerH * afrac;
    const ovH = innerH * ovfrac;
    aRect = { x: DIAG_PAD, y: DIAG_PAD, w: innerW, h: aH };
    bRect = { x: DIAG_PAD, y: DIAG_PAD + innerH - aH, w: innerW, h: aH };
    ovRect = { x: DIAG_PAD, y: DIAG_PAD + aH - ovH, w: innerW, h: ovH };
  }

  const cornersOf = (r: { x: number; y: number; w: number; h: number }): Record<CornerKey, Pt> => ({
    tl: { x: r.x, y: r.y },
    tr: { x: r.x + r.w, y: r.y },
    br: { x: r.x + r.w, y: r.y + r.h },
    bl: { x: r.x, y: r.y + r.h },
  });
  const ca = cornersOf(aRect);
  const cb = cornersOf(bRect);

  const hlCorners: CornerKey[] = symptom && symptom.highlight === 'corners' ? symptom.targetCorners : [];
  const hlOverlap = symptom?.highlight === 'overlap';
  const hlMesh = symptom?.highlight === 'mesh';

  // B 의 3×3 메시 안쪽 제어점 5개 (가운데·위·아래·왼·오)
  const meshPts: { key: string; x: number; y: number; hot: boolean }[] = [
    { key: 't', x: bRect.x + bRect.w / 2, y: bRect.y + bRect.h / 4, hot: false },
    { key: 'l', x: bRect.x + bRect.w / 4, y: bRect.y + bRect.h / 2, hot: false },
    { key: 'c', x: bRect.x + bRect.w / 2, y: bRect.y + bRect.h / 2, hot: true },
    { key: 'r', x: bRect.x + (bRect.w * 3) / 4, y: bRect.y + bRect.h / 2, hot: false },
    { key: 'b', x: bRect.x + bRect.w / 2, y: bRect.y + (bRect.h * 3) / 4, hot: false },
  ];

  return (
    <View style={styles.diagBox} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <View style={{ width: '100%', height: H }}>
          <View pointerEvents="none" style={[ds.projA, { left: aRect.x, top: aRect.y, width: aRect.w, height: aRect.h }]} />
          <View pointerEvents="none" style={[ds.projB, { left: bRect.x, top: bRect.y, width: bRect.w, height: bRect.h }]} />
          <View
            pointerEvents="none"
            style={[
              ds.overlap,
              hlOverlap && ds.overlapHot,
              hlMesh && ds.overlapMesh,
              { left: ovRect.x, top: ovRect.y, width: ovRect.w, height: ovRect.h },
            ]}
          />

          <Text pointerEvents="none" style={[ds.projTag, { left: aRect.x + 7, top: aRect.y + 5, color: colors.limeInk }]}>
            A · 고정
          </Text>
          <Text
            pointerEvents="none"
            style={[ds.projTag, { left: bRect.x + bRect.w - 58, top: bRect.y + bRect.h - 20, color: colors.gold }]}
          >
            B · 조정
          </Text>

          <View
            pointerEvents="none"
            style={[
              ds.ovLabel,
              {
                left: ovRect.x + ovRect.w / 2 - 46,
                top: ovRect.y + ovRect.h / 2 - 13,
              },
            ]}
          >
            <Text style={ds.ovLabelText}>
              겹침 {overlapPercent}%{'\n'}
              {overlapPx}px
            </Text>
          </View>

          {hlMesh
            ? meshPts.map((m) => (
                <View
                  key={m.key}
                  pointerEvents="none"
                  style={[
                    m.hot ? ds.meshDotHot : ds.meshDot,
                    { left: m.x - (m.hot ? 7 : 4), top: m.y - (m.hot ? 7 : 4) },
                  ]}
                />
              ))
            : null}

          {CORNER_KEYS.map((k) => (
            <CornerMark
              key={`a-${k}`}
              x={ca[k].x}
              y={ca[k].y}
              label={CORNER_LABELS[k]}
              color={colors.limeInk}
              highlighted={false}
              labelDir={k === 'tl' || k === 'bl' ? 'right' : 'left'}
              labelV={k === 'tl' || k === 'tr' ? 'down' : 'up'}
            />
          ))}
          {CORNER_KEYS.map((k) => (
            <CornerMark
              key={`b-${k}`}
              x={cb[k].x}
              y={cb[k].y}
              label={`B ${CORNER_LABELS[k]}`}
              color={colors.gold}
              highlighted={hlCorners.includes(k)}
              labelDir={k === 'tl' || k === 'bl' ? 'right' : 'left'}
              labelV={k === 'tl' || k === 'tr' ? 'down' : 'up'}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/* ─────────────────────────── 프로젝터 정렬 패턴 ─────────────────────────── */

function ProjectionPattern({ width, height }: { width: number; height: number }) {
  const s = Math.min(width, height);
  const stroke = Math.max(1.5, s * 0.006);
  const thick = Math.max(2.5, s * 0.02);
  const margin = s * 0.055;
  const bracket = s * 0.16;
  const innerW = width - margin * 2;
  const innerH = height - margin * 2;
  const x0 = margin;
  const y0 = margin;
  const x1 = width - margin;
  const y1 = height - margin;
  const gridStroke = Math.max(1, stroke * 0.7);
  const centerBox = s * 0.11;

  const vLines = [0.25, 0.5, 0.75];
  const hLines = [0.25, 0.5, 0.75];

  return (
    <View style={{ width, height, backgroundColor: '#000000', overflow: 'hidden' }}>
      {/* 테두리 */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: x0,
          top: y0,
          width: innerW,
          height: innerH,
          borderWidth: stroke,
          borderColor: 'rgba(255,255,255,0.85)',
        }}
      />

      {/* 3분할 격자 */}
      {vLines.map((f) => {
        const center = f === 0.5;
        return (
          <View
            key={`v-${f}`}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: x0 + innerW * f - (center ? stroke : gridStroke) / 2,
              top: y0,
              width: center ? stroke : gridStroke,
              height: innerH,
              backgroundColor: center ? '#FFFFFF' : 'rgba(255,255,255,0.42)',
            }}
          />
        );
      })}
      {hLines.map((f) => {
        const center = f === 0.5;
        return (
          <View
            key={`h-${f}`}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: x0,
              top: y0 + innerH * f - (center ? stroke : gridStroke) / 2,
              width: innerW,
              height: center ? stroke : gridStroke,
              backgroundColor: center ? '#FFFFFF' : 'rgba(255,255,255,0.42)',
            }}
          />
        );
      })}

      {/* 중앙 십자 박스 */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: width / 2 - centerBox / 2,
          top: height / 2 - centerBox / 2,
          width: centerBox,
          height: centerBox,
          borderWidth: stroke * 1.5,
          borderColor: '#FFFFFF',
        }}
      />

      {/* 4모서리 L 마커 */}
      {/* TL */}
      <View pointerEvents="none" style={{ position: 'absolute', left: x0, top: y0, width: bracket, height: thick, backgroundColor: '#FFFFFF' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: x0, top: y0, width: thick, height: bracket, backgroundColor: '#FFFFFF' }} />
      {/* TR */}
      <View pointerEvents="none" style={{ position: 'absolute', left: x1 - bracket, top: y0, width: bracket, height: thick, backgroundColor: '#FFFFFF' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: x1 - thick, top: y0, width: thick, height: bracket, backgroundColor: '#FFFFFF' }} />
      {/* BL */}
      <View pointerEvents="none" style={{ position: 'absolute', left: x0, top: y1 - thick, width: bracket, height: thick, backgroundColor: '#FFFFFF' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: x0, top: y1 - bracket, width: thick, height: bracket, backgroundColor: '#FFFFFF' }} />
      {/* BR */}
      <View pointerEvents="none" style={{ position: 'absolute', left: x1 - bracket, top: y1 - thick, width: bracket, height: thick, backgroundColor: '#FFFFFF' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: x1 - thick, top: y1 - bracket, width: thick, height: bracket, backgroundColor: '#FFFFFF' }} />
    </View>
  );
}

function PatternPreviewBox() {
  const [w, setW] = useState(0);
  return (
    <View style={styles.patternPreviewWrap} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? <ProjectionPattern width={w} height={(w * 9) / 16} /> : null}
    </View>
  );
}

/* ─────────────────────────── 스타일 ─────────────────────────── */

const ds = themedStyles(() =>
  StyleSheet.create({
    projA: {
      position: 'absolute',
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: colors.limeLine,
      backgroundColor: colors.limeDim,
    },
    projB: {
      position: 'absolute',
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: colors.gold,
      backgroundColor: 'transparent',
    },
    overlap: {
      position: 'absolute',
      borderRadius: 4,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.limeLine,
      backgroundColor: 'transparent',
    },
    overlapHot: {
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: colors.danger,
      backgroundColor: colors.dangerDim,
    },
    overlapMesh: {
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: colors.gold,
    },
    projTag: {
      position: 'absolute',
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '800',
      color: colors.limeInk,
    },
    ovLabel: {
      position: 'absolute',
      width: 92,
      alignItems: 'center',
      paddingVertical: 2,
      borderRadius: radius.sm,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    ovLabelText: {
      fontSize: 9.5,
      lineHeight: 12.5,
      fontWeight: '800',
      color: colors.ink2,
      textAlign: 'center',
    },
    dot: {
      position: 'absolute',
      left: -4,
      top: -4,
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    hl: {
      position: 'absolute',
      left: -12,
      top: -12,
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 2,
    },
    markLabel: {
      position: 'absolute',
      width: 30,
      fontSize: 9.5,
      lineHeight: 12.5,
      fontWeight: '800',
    },
    meshDot: {
      position: 'absolute',
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.gold,
    },
    meshDotHot: {
      position: 'absolute',
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: colors.gold,
      borderWidth: 2,
      borderColor: colors.surface,
    },
  }),
);

const styles = themedStyles(() =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      padding: sp.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    cardTitle: { ...type.cardTitle },
    cardSub: { ...type.small, marginTop: 4, lineHeight: 18 },
    countText: { ...type.chip, color: colors.limeInk },

    aiBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    aiBadgeText: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.ink3 },
    aiBadgeOn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    aiBadgeOnText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.limeInk },
    aiNote: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: sp.md,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    aiNoteText: { flex: 1, ...type.small, fontSize: 11.5, lineHeight: 16, color: colors.ink2 },

    /* AI 카메라 진단 · 음성 코치 */
    aiBtnWrap: { gap: sp.sm, marginTop: sp.md },
    aiPrimaryBtn: {
      minHeight: 56,
      borderRadius: radius.lg,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    aiPrimaryBtnText: { fontSize: 16.5, fontWeight: '800', color: colors.onLime },
    aiBtnDisabled: { opacity: 0.5 },
    aiSecondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      paddingHorizontal: 10,
    },
    aiSecondaryBtnText: { ...type.small, fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
    aiLiveBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 50,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1.5,
      borderColor: colors.limeLine,
      paddingHorizontal: 10,
    },
    aiLiveBtnText: { fontSize: 14.5, fontWeight: '800', color: colors.limeInk },
    aiLiveCallBtn: { backgroundColor: colors.lime, borderColor: colors.lime },
    aiLiveCallBtnText: { fontSize: 14.5, fontWeight: '800', color: colors.onLime },

    aiLoadingBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: sp.sm,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    aiLoadingTitle: { ...type.bodyBold, fontSize: 14, color: colors.limeInk },
    aiLoadingSub: { ...type.small, fontSize: 11.5, marginTop: 2, lineHeight: 16 },

    aiResultBox: {
      marginTop: sp.md,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    aiStatusBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: radius.pill,
      borderWidth: 1,
    },
    aiStatusText: { fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
    aiSummary: { ...type.bodyBold, fontSize: 17, lineHeight: 23, color: colors.ink, marginTop: 8 },

    aiSpeechBox: {
      marginTop: sp.md,
      padding: sp.md,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    aiSpeechHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    aiSpeechLabel: { ...type.small, fontSize: 11.5, fontWeight: '800', color: colors.limeInk },
    aiSpeechText: { fontSize: 15, lineHeight: 22, fontWeight: '700', color: colors.ink, marginTop: 5 },

    aiStepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: sp.sm },
    aiStepNo: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    aiStepNoText: { fontSize: 12, fontWeight: '800', color: colors.onLime },
    aiTargetPill: {
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radius.sm,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    aiTargetText: { fontSize: 11.5, lineHeight: 15, fontWeight: '800', color: colors.limeInk },
    aiActionText: { ...type.bodyBold, fontSize: 14.5, lineHeight: 20, color: colors.ink },
    aiReasonText: { ...type.small, fontSize: 12, lineHeight: 17 },

    aiTipRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: sp.md,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    aiTipText: { flex: 1, ...type.small, fontSize: 12.5, lineHeight: 18, fontWeight: '600', color: colors.ink2 },
    aiMetaText: { ...type.small, fontSize: 10.5, lineHeight: 14, color: colors.ink3, marginTop: sp.sm },

    /* AI 질문 + 답변 선택지 (진단 결과 카드) */
    aiQuestionBox: {
      marginTop: sp.sm,
      padding: 10,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.limeLine,
      gap: 6,
    },
    aiQuestionHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
    aiQuestionText: { flex: 1, fontSize: 14.5, lineHeight: 20, fontWeight: '800', color: colors.ink },
    aiQuestionHint: { ...type.small, fontSize: 11.5, lineHeight: 15, color: colors.ink3, fontWeight: '600' },
    aiQuestionOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    aiQuestionChip: {
      minHeight: 40,
      justifyContent: 'center',
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    aiQuestionChipText: { fontSize: 13.5, fontWeight: '800', color: colors.limeInk },

    /* 목소리 설정 버튼 (진단 결과 카드) */
    voiceSettingBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 40,
      marginTop: sp.sm,
      paddingHorizontal: 10,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    voiceSettingBtnText: { flex: 1, ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },

    /* 접이식 선택 정보 섹션 (컬러 매칭 · 프로젝터 설정 체크 · 미세조정) */
    extrasBox: {
      marginTop: sp.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    extrasHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 30 },
    extrasTitle: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '800', color: colors.ink },
    extrasPeek: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3, marginTop: 4 },
    extrasSubLabel: { ...type.small, fontSize: 11.5, fontWeight: '800', color: colors.limeInk, marginBottom: 2 },
    extrasRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 5 },
    extrasPill: {
      minWidth: 50,
      alignItems: 'center',
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    extrasPillText: { fontSize: 11, fontWeight: '800', color: colors.limeInk },
    extrasItem: { fontSize: 13.5, lineHeight: 19, fontWeight: '800', color: colors.ink },
    extrasText: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
    extrasFineBox: {
      padding: 9,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },

    /* 실시간 AI 코칭 — 전체화면 몰입 모드 (카메라 위 오버레이 · 항상 어두운 배경 기준) */
    liveRoot: { flex: 1, backgroundColor: '#000000' },
    liveOverlay: { flex: 1 },
    liveTopBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingBottom: 8,
      gap: 8,
    },
    liveTopPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.5)',
    },
    liveDot: { width: 7, height: 7, borderRadius: 4 },
    liveTopText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
    liveTopRemain: { fontSize: 11.5, fontWeight: '700', color: 'rgba(255,255,255,0.72)' },
    liveExitBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      paddingLeft: 10,
      paddingRight: 14,
      minHeight: 44,
      minWidth: 44,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.58)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    liveExitText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
    liveStage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    liveFrameGuide: {
      width: '78%',
      aspectRatio: 16 / 9,
      borderRadius: radius.lg,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: 'rgba(255,255,255,0.38)',
    },
    liveBottomWrap: { paddingHorizontal: 12 },
    liveBottom: {
      paddingHorizontal: 12,
      paddingTop: 9,
      paddingBottom: 10,
      borderRadius: radius.xl,
      backgroundColor: 'rgba(14,15,16,0.7)',
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.35)',
      gap: 5,
    },
    liveCardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    liveCardHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    liveCardHeadText: { fontSize: 11.5, fontWeight: '800', color: 'rgba(255,255,255,0.85)' },
    liveCardFoldBtn: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      backgroundColor: 'rgba(255,255,255,0.10)',
    },
    liveSummary: { fontSize: 15.5, lineHeight: 20, fontWeight: '800', color: '#FFFFFF' },
    liveSpeech: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: '#D9DDE1' },
    liveQuestionBox: {
      marginTop: 3,
      padding: 9,
      borderRadius: radius.md,
      backgroundColor: 'rgba(200,255,62,0.12)',
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.4)',
      gap: 7,
    },
    liveQuestionText: { fontSize: 13.5, lineHeight: 19, fontWeight: '800', color: '#FFFFFF' },
    liveQuestionChips: { gap: 6, paddingRight: 4 },
    liveQuestionChip: {
      minHeight: 38,
      justifyContent: 'center',
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    liveQuestionChipText: { fontSize: 13, fontWeight: '800', color: colors.onLime },
    liveBtnRow: { flexDirection: 'row', gap: 6, marginTop: 3 },
    liveMiniBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      minHeight: 42,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(255,255,255,0.14)',
      paddingHorizontal: 6,
    },
    liveMiniBtnPrimary: { backgroundColor: colors.lime },
    liveMiniBtnPrimaryText: { fontSize: 13, fontWeight: '800', color: colors.onLime },
    liveMiniBtnText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
    liveCollapsedPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      alignSelf: 'center',
      maxWidth: '92%',
      paddingHorizontal: 14,
      minHeight: 42,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.72)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    liveCollapsedText: { flexShrink: 1, fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },

    /* 한국어 목소리 설정 시트 (진단 카드 · 실시간 모달 공용) */
    voiceOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0,0,0,0.55)',
      zIndex: 20,
      elevation: 20,
    },
    voiceSheet: {
      paddingHorizontal: 16,
      paddingTop: 14,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      backgroundColor: '#141517',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.10)',
    },
    voiceSheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
    voiceSheetTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
    voiceSheetClose: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      backgroundColor: 'rgba(255,255,255,0.10)',
    },
    voiceSheetLabel: { fontSize: 12.5, fontWeight: '800', color: colors.lime, marginBottom: 7 },
    voiceChipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    voiceChip: {
      minHeight: 40,
      justifyContent: 'center',
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(255,255,255,0.08)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    voiceChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    voiceChipText: { fontSize: 13, fontWeight: '700', color: '#E6E8EA' },
    voiceChipTextOn: { color: colors.onLime, fontWeight: '800' },
    voiceSheetNote: { fontSize: 11.5, lineHeight: 16, fontWeight: '600', color: 'rgba(255,255,255,0.55)', marginTop: 7 },
    voicePreviewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
      marginTop: 4,
    },
    voicePreviewBtnText: { fontSize: 14.5, fontWeight: '800', color: colors.onLime },
    voicePreviewText: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: 'rgba(255,255,255,0.7)' },

    fieldLabel: { ...type.small, fontWeight: '600', color: colors.ink3, marginTop: sp.md, marginBottom: 6 },

    row2: { flexDirection: 'row', gap: sp.sm, marginTop: sp.sm },
    halfBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 8,
    },
    halfBtnPrimary: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    halfBtnText: { ...type.small, fontSize: 13, fontWeight: '700', color: colors.ink2 },
    halfBtnTextPrimary: { ...type.small, fontSize: 13, fontWeight: '800', color: colors.limeInk },

    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
      paddingHorizontal: 12,
    },
    primaryBtnText: { fontSize: 15, fontWeight: '800', color: colors.onLime },

    ghostBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 40,
      marginTop: sp.md,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    ghostBtnText: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },

    chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    chip: {
      flex: 1,
      minWidth: 62,
      minHeight: 38,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    chipCompact: { flex: 0, minWidth: 52 },
    chipOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    chipText: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },
    chipTextOn: { color: colors.limeInk },

    sumBox: {
      marginTop: sp.md,
      paddingVertical: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
    },
    sumCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
    sumVal: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.limeInk },
    sumLabel: { ...type.small, marginTop: 2, textAlign: 'center' },
    sumDiv: { width: 1, height: 28, backgroundColor: colors.line },

    hintText: { ...type.small, color: colors.ink3, marginTop: sp.md, lineHeight: 18 },
    warnRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: sp.sm,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: radius.md,
      backgroundColor: colors.dangerDim,
    },
    warnText: { flex: 1, ...type.small, fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.danger },

    /* 현장 상황 파악 추천 */
    planBox: {
      marginTop: sp.md,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    planHead: { ...type.bodyBold, fontSize: 15, color: colors.limeInk },
    planTab: { ...type.small, fontSize: 11.5, fontWeight: '700', color: colors.ink3, marginTop: 3 },
    planStepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 9 },
    planStepNo: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    planStepNoText: { fontSize: 11.5, fontWeight: '800', color: colors.onLime },
    planStepText: { flex: 1, ...type.small, fontSize: 12.5, lineHeight: 18, fontWeight: '600', color: colors.ink2 },
    planGoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      minHeight: 42,
      marginTop: sp.md,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    planGoText: { ...type.small, fontSize: 13, fontWeight: '800', color: colors.limeInk },

    /* 서브 탭 */
    subTabRow: { gap: sp.sm, paddingVertical: 2 },
    subTab: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 13,
      minHeight: 38,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    subTabOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    subTabLabel: { ...type.chip, fontSize: 12.5, color: colors.ink3 },
    subTabLabelOn: { color: colors.onLime },

    toast: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    toastText: { ...type.small, fontSize: 12.5, fontWeight: '800', color: colors.limeInk },

    /* ① 보정 */
    canvasWrap: { marginTop: sp.md, alignItems: 'center' },
    photoBox: {
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: '#000000',
    },
    photoDim: {
      position: 'absolute',
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.24)',
    },
    pinHit: {
      position: 'absolute',
      width: PIN_HIT,
      height: PIN_HIT,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pinRing: {
      width: 26,
      height: 26,
      borderRadius: 13,
      borderWidth: 2,
      borderColor: '#FFFFFF',
      backgroundColor: 'rgba(200,255,62,0.28)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    pinRingActive: {
      width: 34,
      height: 34,
      borderRadius: 17,
      borderColor: colors.lime,
      backgroundColor: 'rgba(200,255,62,0.5)',
    },
    pinDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.lime },
    pinTag: {
      position: 'absolute',
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: radius.sm,
      backgroundColor: 'rgba(14,15,16,0.82)',
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.6)',
    },
    pinTagText: { fontSize: 10, lineHeight: 13, fontWeight: '800', color: '#FFFFFF' },

    emptyPhoto: {
      alignItems: 'center',
      gap: 7,
      marginTop: sp.md,
      paddingVertical: sp.xxl,
      paddingHorizontal: sp.lg,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.cardBorder2,
      backgroundColor: colors.inset,
    },
    emptyPhotoText: { ...type.small, textAlign: 'center', lineHeight: 18 },

    rectGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: sp.sm, marginTop: sp.md },
    rectCell: {
      flexGrow: 1,
      flexBasis: '46%',
      padding: 10,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    rectCellTag: { ...type.small, fontSize: 11, fontWeight: '800', color: colors.limeInk },
    rectCellVal: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.ink, marginTop: 2 },
    rectCellNote: { ...type.small, fontSize: 11, lineHeight: 15, marginTop: 2 },

    /* ② 엣지 블렌딩 */
    stepperRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm, marginBottom: 6 },
    stepBtn: {
      width: 46,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepValBox: {
      flex: 1,
      minHeight: 44,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8,
    },
    stepVal: { fontSize: 19, lineHeight: 24, fontWeight: '800', color: colors.limeInk },
    stepValSub: { ...type.small, fontWeight: '700', color: colors.ink3 },

    projRow: { flexDirection: 'row', gap: sp.sm, marginTop: sp.md },
    projCard: {
      flex: 1,
      padding: 10,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    projHead: { ...type.small, fontSize: 12, fontWeight: '800', color: colors.ink },
    projLabel: { ...type.small, fontSize: 10.5, fontWeight: '700', color: colors.ink3, marginTop: 6 },
    projVal: { ...type.small, fontSize: 12, lineHeight: 17, fontWeight: '700', color: colors.ink2 },
    projNote: { ...type.small, fontSize: 11, lineHeight: 15, color: colors.limeInk, fontWeight: '700', marginTop: 4 },

    graphBox: {
      marginTop: sp.md,
      padding: 10,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    graphGrid: { position: 'absolute', backgroundColor: colors.line2 },
    graphAxis: { position: 'absolute', fontSize: 9.5, lineHeight: 12, fontWeight: '700', color: colors.ink3 },
    legendRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: sp.sm },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    legendDot: { width: 9, height: 9, borderRadius: 5 },
    legendText: { ...type.small, fontSize: 11.5, fontWeight: '700', color: colors.ink2 },

    /* ③ 가운데 정렬 */
    diagBox: { marginTop: sp.md },

    symItem: {
      marginTop: sp.sm,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    symHeadBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      paddingHorizontal: sp.md,
      paddingVertical: 11,
      minHeight: 54,
    },
    symTitle: { ...type.bodyBold, fontSize: 14.5, color: colors.ink },
    symTitleOn: { color: colors.limeInk },
    symLooks: { ...type.small, fontSize: 12, lineHeight: 17, marginTop: 3 },
    symDetail: {
      paddingHorizontal: sp.md,
      paddingTop: 2,
      paddingBottom: sp.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
      gap: 8,
    },
    symWhereBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    symWhereText: { flex: 1, ...type.small, fontSize: 13, lineHeight: 18, fontWeight: '800', color: colors.limeInk },
    gammaChip: {
      alignSelf: 'flex-start',
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    gammaChipText: { ...type.small, fontSize: 11.5, fontWeight: '800', color: colors.ink2 },
    symCause: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3 },
    symStepHead: { ...type.small, fontSize: 11.5, fontWeight: '800', color: colors.ink3, marginTop: 2 },
    symStepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    symStepNo: {
      width: 19,
      height: 19,
      borderRadius: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    symStepNoText: { fontSize: 11, fontWeight: '800', color: colors.ink2 },
    symStepText: { flex: 1, ...type.small, fontSize: 12.5, lineHeight: 18, color: colors.ink2 },

    stepRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      marginTop: sp.sm,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    stepRowOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    stepTitle: { ...type.bodyBold, fontSize: 14.5, color: colors.ink },
    stepTitleOn: { color: colors.limeInk },
    stepDetail: { ...type.small, fontSize: 12, lineHeight: 17.5, marginTop: 3, color: colors.ink2 },
    stepTip: { ...type.small, fontSize: 11.5, lineHeight: 16, marginTop: 3, fontWeight: '700', color: colors.ink3 },

    /* ④ 패턴 */
    patternPreviewWrap: {
      width: '100%',
      aspectRatio: 16 / 9,
      marginTop: sp.md,
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: '#000000',
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    seqRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: sp.md },
    seqNo: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    seqNoText: { fontSize: 13, fontWeight: '800', color: colors.onLime },
    seqTitle: { ...type.bodyBold, fontSize: 14.5, color: colors.ink },
    seqDetail: { ...type.small, fontSize: 12.5, lineHeight: 18, marginTop: 2, color: colors.ink2 },

    /* 전체화면 패턴 */
    patternRoot: { flex: 1, backgroundColor: '#000000' },
    patternHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: sp.lg,
      paddingVertical: sp.sm,
      gap: sp.sm,
    },
    patternHeadText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
    patternClose: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 12,
      minHeight: 36,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(255,255,255,0.14)',
    },
    patternCloseText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
    patternStage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    patternFoot: {
      textAlign: 'center',
      fontSize: 12,
      fontWeight: '600',
      color: 'rgba(255,255,255,0.7)',
      paddingHorizontal: sp.lg,
      paddingBottom: sp.md,
    },
  }),
);

export default MappingTool;
