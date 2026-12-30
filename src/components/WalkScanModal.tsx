import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Image, Modal, PanResponder, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { WalkGuideOverlay } from '@/components/WalkGuideOverlay';
import {
  initialCoveragePromptState,
  judgeCoveragePrompt,
  type CoveragePrompt,
  type CoveragePromptState,
} from '@/domain/coverageGuide';
import type { RoomPlanSummary } from '@/domain/roomplan';
import {
  TORCH_BLINK_INTERVAL_MS,
  WALK_MAX_FRAMES,
  WALK_MIN_FRAMES,
  WALK_PRESETS,
  WALK_QUALITY_KEYS,
  WALK_SPLAT_NOTICE_BODY,
  WALK_SPLAT_NOTICE_TITLE,
  buildViewerDims,
  clampWalkZoom,
  effectiveZoomForRelative,
  formatEffectiveZoom,
  formatElapsed,
  formatFileSizeKb,
  formatWalkDistance,
  nextTorchMode,
  planeClassesSummary,
  summarizeWalkFrameFiles,
  torchModeLabel,
  walkCaptureBannerText,
  walkCaptureSummary,
  walkCaptureWarning,
  walkCoverageSummary,
  walkFrameCapVisible,
  walkSplatCardLines,
  walkSplatErrorCta,
  walkSplatIsActive,
  zoomForSliderFraction,
  zoomSliderFraction,
  type SplatQuality,
  type SplatServerStatus,
  type TorchMode,
  type ViewerDim,
  type WalkFrameFileInfo,
  type WalkLensId,
  type WalkScanSnapshot,
} from '@/domain/walkScan';
import { fetchSplatJobsInfo, fetchSplatServer } from '@/utils/splatApi';
import {
  clearLastWalkScan,
  inspectWalkFrames,
  loadLastWalkScan,
  saveLastWalkScan,
} from '@/utils/walkScanStorage';
import { useWalkSplat } from '@/store/WalkSplatStore';
import {
  getWalkCameraCapabilities,
  getWalkCaptureView,
  isArWorldTrackingSupported,
  isWalkNativeAvailable,
  isWalkTorchAvailable,
  setWalkTorch,
  type WalkCameraCapabilities,
  type WalkCaptureRef,
  type WalkGuideEvent,
  type WalkLensCapability,
  type WalkLensEvent,
  type WalkProgressEvent,
  type WalkStatusEvent,
} from '../../modules/laim-walk';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';

/**
 * WalkScanModal — 걸으며 3D 스캔 (빌드 21+ 네이티브 LaimWalk 모듈)
 *
 *  1) 카메라 프리뷰에서 [스캔 시작] → 걷는 동안 ARKit(LaimWalk) 이 프레임을 알아서 모은다
 *     (문·계단을 지나도 계속 — ARKit 이 안 되면 카메라 단독 캡처로 자동 폴백)
 *  2) [스캔 끝내기] → '모은 프레임' 확인 화면
 *  3) [3D로 만들기] → **화면을 막지 않는다** (빌드 23 OTA · 2026-12-27)
 *     · 백그라운드 매니저(WalkSplatStore)가 3D 서버 자동 켜기(4~7분) → 프레임 업로드 → 복원 상태 폴링을
 *       화면과 무관하게 이어서 돌린다. 모달은 안내 카드([확인])와 함께 바로 닫히고 라임을 계속 이용한다
 *     · 진행 상태·완성 결과는 ScanTool 아래쪽 '3D 스캔' 영역에 저장되고, 완성되면 앱 어디에 있어도 배너가 뜬다
 *     · 모달을 다시 열면 차단 로딩 화면 대신 '모은 프레임' 화면 위에 현재 진행 상태만 가볍게 보여 준다
 *
 *  ⚠️ 이 파일은 네이티브 모듈이 없는 빌드(빌드 20 이하)에서 OTA 로 내려가도 크래시하지 않는다.
 *     (getWalkCaptureView() 가 null 이면 "새 빌드에서 열려요" 안내만 보여 준다)
 */

// 빌드 23 OTA(2026-12-27): [3D로 만들기] 이후의 서버 켜기·업로드·복원 폴링은 전역 매니저(WalkSplatStore)가
// 화면과 무관하게 이어서 맡는다 — 모달은 카메라/확인/안내만 담당하고 전면 로딩 화면으로 막지 않는다.
type Phase = 'camera' | 'capturing' | 'stopping' | 'confirm';

/** 360° 가이드(노란 야간 투시) 색 — 오버레이·가이드 배지와 같은 노랑 */
const IR_YELLOW = '#FFE24A';
const IR_INK = '#1A1500';

type Props = {
  /** 열려 있을 때만 렌더한다(도구 탭에서 조건부 렌더) */
  onClose: () => void;
  /** 같은 현장의 RoomPlan 실측 요약 — 뷰어 '이름으로 묻기'에 붙여 준다 */
  roomSummary?: RoomPlanSummary | null;
  /** 뷰어의 '물량 계산기로' — 물량 계산기 탭으로 보내기 */
  onGoCalc?: () => void;
};

export function WalkScanModal({ onClose, roomSummary }: Props) {
  useThemeVersion();
  useKeepAwake();
  const CaptureView = useMemo(() => getWalkCaptureView(), []);
  const viewRef = useRef<WalkCaptureRef>(null);

  // 앱 전역 백그라운드 3D 생성 매니저 — 모달이 닫혀도 서버 켜기·업로드·폴링을 이어서 돌린다
  const { job, recentDone, startJob, retryJob, dismissJob, setWalkModalOpen, openViewer } = useWalkSplat();
  const jobLiveRef = useRef(job);
  jobLiveRef.current = job;

  // 이 모달이 열려 있는 동안은 완료 배너를 띄우지 않고 모달 안에서 안내한다
  useEffect(() => {
    setWalkModalOpen(true);
    return () => setWalkModalOpen(false);
  }, [setWalkModalOpen]);

  const [phase, setPhase] = useState<Phase>('camera');
  const [quality, setQuality] = useState<SplatQuality>('standard');
  const [status, setStatus] = useState<WalkStatusEvent | null>(null);
  const [progress, setProgress] = useState<WalkProgressEvent | null>(null);
  const [stopResult, setStopResult] = useState<WalkScanSnapshot | null>(null);
  const [splatReady, setSplatReady] = useState<boolean | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  // 3D 서버 상태 · 마지막 스캔 이어하기
  const [serverStatus, setServerStatus] = useState<SplatServerStatus | null>(null);
  const [restoring, setRestoring] = useState(true);
  /** '지난 스캔 확인 중' 커버는 확인이 오래 걸릴 때만 보여 준다 — 빠르면 깜빡임 없이 바로 넘어가게 */
  const [restoreCover, setRestoreCover] = useState(false);
  const [resumeNote, setResumeNote] = useState<string | null>(null);
  // '모은 프레임' 확인 화면 — 상세 데이터 펼침(기본은 접힘)
  const [detailsOpen, setDetailsOpen] = useState(false);
  // 파일 목록 — 기본은 5장 미리보기, '전체 보기'를 누르면 전체 목록
  const [filesExpanded, setFilesExpanded] = useState(false);
  // [3D로 만들기] 직후 한 번 뜨는 안내 카드 — [확인] 을 누르면 안내와 모달을 함께 닫는다
  const [noticeOpen, setNoticeOpen] = useState(false);
  // 진행 카드의 경과 시간을 1초마다 다시 그린다
  const [clock, setClock] = useState(() => Date.now());

  // 빌드 22: 후면 렌즈(0.5×·1×·2×…)와 수동 줌 — 이 기기의 렌즈 목록은 네이티브가 알려 준다
  const [caps, setCaps] = useState<WalkCameraCapabilities>(() => getWalkCameraCapabilities());
  const [lens, setLens] = useState<WalkLensId>('wide');
  const [zoom, setZoom] = useState(1);
  const [lensEvent, setLensEvent] = useState<WalkLensEvent | null>(null);
  // LiDAR 메시(ARMeshAnchor → mesh.json)도 저장 — LiDAR 지원 기기(아이폰 프로)에서만 보인다
  const [meshCapture, setMeshCapture] = useState(true);
  // 빌드 22: 손전등(후면 카메라 토치) — 끔 → 켬 → 깜빡임 → 끔 (AVCaptureDevice.torchMode)
  const [torchMode, setTorchMode] = useState<TorchMode>('off');
  const torchAvailable = useMemo(() => isWalkTorchAvailable(), []);
  // 빌드 23: 360° 가이드 — 노란 야간 투시 오버레이·방향 안내 (끄면 화면은 깨끗한 카메라, 캡처는 그대로)
  const [guideOn, setGuideOn] = useState(true);
  const [guide, setGuide] = useState<WalkGuideEvent | null>(null);
  // 2026-12-30 · AR 커버리지 가이드 — 덜 찍힌 곳으로 '잠깐 멈추세요' → 자동 촬영 → '또 이동하세요'
  const [prompt, setPrompt] = useState<CoveragePrompt | null>(null);
  const promptStateRef = useRef<CoveragePromptState>(initialCoveragePromptState());
  const guideLiveRef = useRef<WalkGuideEvent | null>(null);
  const countLiveRef = useRef(0);
  const guideActiveRef = useRef(false);
  const lastHapticKeyRef = useRef('');
  const refreshPrompt = useCallback(() => {
    const g = guideLiveRef.current;
    if (!g || !guideActiveRef.current) return;
    const res = judgeCoveragePrompt(g, countLiveRef.current, Date.now(), promptStateRef.current);
    promptStateRef.current = res.state;
    setPrompt((prev) =>
      prev && res.prompt && prev.key === res.prompt.key && prev.remaining === res.prompt.remaining && prev.zonesDone === res.prompt.zonesDone && prev.zoneLabel === res.prompt.zoneLabel
        ? prev
        : res.prompt,
    );
  }, []);

  const arSupported = useMemo(() => isArWorldTrackingSupported(), []);
  const nativeAvailable = useMemo(() => isWalkNativeAvailable(), []);
  const preset = WALK_PRESETS[quality];
  const dims = useMemo<ViewerDim[]>(() => buildViewerDims(roomSummary), [roomSummary]);
  const activeJob = job && walkSplatIsActive(job.phase) ? job : null;
  const jobFailed = !!job && job.phase === 'error';
  // 확인 화면의 '파일 목록' — 업로드 전 점검(inspectWalkFrames)과 같은 확인 결과를 그대로 보여 준다
  const frameFiles = useMemo<WalkFrameFileInfo[]>(() => {
    if (phase !== 'confirm' || !stopResult) return [];
    return inspectWalkFrames(stopResult.frames);
  }, [phase, stopResult, job?.phase, job?.id]);
  const frameFilesSummary = useMemo(() => summarizeWalkFrameFiles(frameFiles), [frameFiles]);

  const activeLensCap = useMemo<WalkLensCapability | null>(() => {
    const found = caps.lenses.find((l) => l.id === lens);
    if (found) return found;
    return caps.lenses.find((l) => l.id === 'wide') ?? caps.lenses[0] ?? null;
  }, [caps, lens]);
  const zoomMin = activeLensCap?.minZoom ?? 1;
  const zoomMax = activeLensCap?.maxZoom ?? 1;
  const lensOptical = activeLensCap?.opticalFactor ?? 1;
  const liveEffectiveZoom =
    lensEvent && lensEvent.lens === lens && Math.abs(lensEvent.zoom - zoom) < 0.02
      ? lensEvent.effectiveZoom
      : effectiveZoomForRelative(zoom, lensOptical);
  const canZoom = caps.lenses.length > 0 && zoomMax - zoomMin > 0.001;
  const canPickLens = caps.lenses.length > 1;
  const arPausedNote = !!lensEvent && lensEvent.arPaused && lensEvent.engine !== 'ar' && lensEvent.lens === lens;
  const hasUltraWide = caps.lenses.some((l) => l.id === 'ultraWide');

  // 서버 준비 여부 + 마지막 스캔 이어하기 미리 확인
  //  · SPLAT_API_TOKEN 이 아직 없으면 503 대신 configured:false
  //  · 기기에 남아 있는 마지막 프레임이 있으면 확인 화면으로 — 백그라운드에서 3D를 만드는 중이어도
  //    차단 로딩 화면 대신 확인 화면 위에 진행 상태만 가볍게 보여 주고 닫기·다시 찍기를 고를 수 있다
  useEffect(() => {
    let alive = true;
    // 마지막 스캔 확인이 500ms 넘게 걸릴 때만 커버를 띄운다 (짧으면 플래시 없이 바로 넘어간다)
    const coverTimer = setTimeout(() => {
      if (alive) setRestoreCover(true);
    }, 500);
    (async () => {
      const info = await fetchSplatJobsInfo();
      if (!alive) return;
      if (info) {
        setSplatReady(info.configured);
        if (info.configured) {
          const st = await fetchSplatServer();
          if (alive && st) setServerStatus(st);
        }
      }
      const saved = await loadLastWalkScan();
      if (!alive) return;
      if (saved) {
        setStopResult(saved.scan);
        setQuality(saved.quality);
        if (saved.scan.lens) setLens(saved.scan.lens);
        const liveJob = jobLiveRef.current;
        if (liveJob && walkSplatIsActive(liveJob.phase)) {
          setResumeNote('3D를 백그라운드에서 만들고 있어요');
        } else {
          setResumeNote('지난번 스캔본 · 이어서 3D 제작 가능');
        }
        setPhase('confirm');
      }
      clearTimeout(coverTimer);
      setRestoreCover(false);
      setRestoring(false);
    })();
    return () => {
      alive = false;
      clearTimeout(coverTimer);
    };
  }, []);

  // 진행 중인 3D 가 있을 때 진행 카드의 경과 시간을 1초마다 다시 그린다
  const activeJobKey = activeJob ? `${activeJob.id}:${activeJob.phase}` : null;
  useEffect(() => {
    if (!activeJobKey) return;
    setClock(Date.now());
    const int = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(int);
  }, [activeJobKey]);

  // 손전등 — 끔은 끄기, 켬은 켜기, 깜빡임은 일정 간격(350ms)으로 켜고 끄기를 반복한다
  useEffect(() => {
    if (!torchAvailable) return;
    if (torchMode === 'off') {
      setWalkTorch(false);
      return;
    }
    if (torchMode === 'on') {
      setWalkTorch(true);
      return;
    }
    let lit = true;
    setWalkTorch(true);
    const timer = setInterval(() => {
      lit = !lit;
      setWalkTorch(lit);
    }, TORCH_BLINK_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      setWalkTorch(false);
    };
  }, [torchMode, torchAvailable]);

  // 이 화면이 사라지면(모달 닫힘) 손전등은 꺼 둔다
  useEffect(() => {
    return () => {
      if (torchAvailable) setWalkTorch(false);
    };
  }, [torchAvailable]);

  // '모은 프레임' 상세 데이터 펼침은 다른 단계로 가면 접는다
  useEffect(() => {
    if (phase !== 'confirm') setDetailsOpen(false);
  }, [phase]);

  const onNativeStatus = useCallback((e: { nativeEvent: WalkStatusEvent }) => {
    setStatus(e.nativeEvent);
  }, []);

  const onNativeWalk = useCallback(
    (e: { nativeEvent: WalkProgressEvent }) => {
      const ev = e.nativeEvent;
      countLiveRef.current = Math.max(0, Number(ev.count) || 0);
      setProgress(ev);
      refreshPrompt();
    },
    [refreshPrompt],
  );

  // 네이티브가 알려 주는 렌즈·배율·엔진 상태 (핀치로 바뀐 값도 여기로 올라온다)
  const onNativeLens = useCallback((e: { nativeEvent: WalkLensEvent }) => {
    const ev = e.nativeEvent;
    setLensEvent(ev);
    if (Array.isArray(ev.lenses) && ev.lenses.length > 0) {
      setCaps((prev) => (prev.lenses.length === ev.lenses.length ? prev : { ...prev, lenses: ev.lenses }));
    }
    if (ev.lens) setLens(ev.lens);
    if (typeof ev.zoom === 'number') setZoom(ev.zoom);
  }, []);

  // 360° 가이드 (10Hz) — 방위·남은 방향·섹터 커버리지
  const onNativeGuide = useCallback(
    (e: { nativeEvent: WalkGuideEvent }) => {
      guideLiveRef.current = e.nativeEvent;
      setGuide(e.nativeEvent);
      refreshPrompt();
    },
    [refreshPrompt],
  );

  // 렌즈 칩 — 누르면 그 렌즈의 기본 배율(1.0×)로 맞춘다. 같은 칩을 다시 누르면 초기화(1× 면 AR 추적 복귀)
  const selectLens = useCallback((id: WalkLensId) => {
    setLens(id);
    setZoom(1);
  }, []);

  const changeZoom = useCallback(
    (rel: number) => {
      setZoom((prev) => {
        const next = clampWalkZoom(rel, zoomMin, zoomMax);
        return Math.abs(next - prev) < 0.0005 ? prev : next;
      });
    },
    [zoomMin, zoomMax],
  );

  const startScan = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref) {
      setErrorText('카메라가 아직 준비되지 않았어요. 잠시 후 다시 눌러 주세요.');
      return;
    }
    try {
      const res = await ref.startWalk(
        WALK_MAX_FRAMES,
        preset.intervalMs,
        preset.minMoveMeters,
        preset.maxEdge,
        preset.jpegQuality,
      );
      if (!res?.ok) {
        setErrorText('카메라가 아직 준비되지 않았어요. 잠시 후 다시 눌러 주세요.');
        return;
      }
      setProgress({
        state: 'started',
        count: 0,
        maxFrames: WALK_MAX_FRAMES,
        distance: 0,
        elapsed: 0,
        speed: 0,
        hint: 'ok',
        tracking: 'unknown',
        mode: res.mode ?? 'ar',
      });
      setErrorText(null);
      setGuide(null);
      guideLiveRef.current = null;
      countLiveRef.current = 0;
      promptStateRef.current = initialCoveragePromptState();
      lastHapticKeyRef.current = '';
      setPrompt(null);
      setPhase('capturing');
    } catch {
      setErrorText('스캔을 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }, [preset]);

  const finishScan = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref) return;
    setPhase('stopping');
    setTorchMode('off');
    setGuide(null);
    setPrompt(null);
    guideLiveRef.current = null;
    try {
      const res = await ref.stopWalk();
      setStopResult(res);
      setResumeNote(null);
      // 모은 프레임을 기기에 기록 — 앱을 닫았다 열어도 다시 3D를 만들거나 진행 중인 잡을 이어 본다
      void saveLastWalkScan(res, quality, null);
      setPhase('confirm');
    } catch {
      setErrorText('스캔을 마무리하지 못했어요. 다시 시도해 주세요.');
      setPhase('camera');
    }
  }, [quality]);

  // 안전 상한(WALK_MAX_FRAMES, 1000장)에 닿았을 때만 알아서 마무리 — 평소에는 [스캔 끝내기]로 직접 끝낸다
  useEffect(() => {
    if (phase === 'capturing' && progress?.state === 'full') {
      finishScan();
    }
  }, [phase, progress?.state, finishScan]);

  const retake = useCallback(() => {
    setTorchMode('off');
    void clearLastWalkScan();
    setStopResult(null);
    setProgress(null);
    setErrorText(null);
    setStatus(null);
    setResumeNote(null);
    setGuide(null);
    setPrompt(null);
    guideLiveRef.current = null;
    countLiveRef.current = 0;
    promptStateRef.current = initialCoveragePromptState();
    lastHapticKeyRef.current = '';
    setNoticeOpen(false);
    setPhase('camera');
  }, []);

  // 커버리지 안내는 200ms 마다 한 번 더 판정한다 — '찍었어요' 표시·계단 안내가 시간이 지나면 스스로 걷힌다
  useEffect(() => {
    if (phase !== 'capturing' || !guideOn) return;
    const timer = setInterval(refreshPrompt, 200);
    return () => clearInterval(timer);
  }, [phase, guideOn, refreshPrompt]);

  // 안내가 바뀔 때만 짧은 햅틱 — 소리는 없다
  useEffect(() => {
    if (!prompt) {
      lastHapticKeyRef.current = '';
      return;
    }
    if (lastHapticKeyRef.current === prompt.key) return;
    lastHapticKeyRef.current = prompt.key;
    if (prompt.kind === 'pause') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    else if (prompt.kind === 'captured') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (prompt.kind === 'stairs') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [prompt]);

  /** [3D로 만들기] — 화면을 막지 않고 백그라운드로 시작한 뒤, 안내 카드를 한 번 띄운다 */
  const makeSplat = useCallback(() => {
    if (!stopResult || stopResult.frames.length < WALK_MIN_FRAMES) return;
    if (activeJob) {
      // 이미 백그라운드에서 만들고 있는 3D 가 있다 — 안내만 하고 모달을 닫는다
      onClose();
      return;
    }
    setErrorText(null);
    setResumeNote(null);
    const started = startJob(stopResult, quality, dims);
    if (!started) {
      setErrorText('3D로 만들 프레임이 부족해요. 조금 더 걸어서 다시 찍어 주세요.');
      return;
    }
    setNoticeOpen(true);
  }, [stopResult, activeJob, onClose, startJob, quality, dims]);

  /** 안내 카드 [확인] — 안내와 3D 스캔 모달을 함께 닫고 바로 라임을 계속 이용한다 */
  const acknowledgeNotice = useCallback(() => {
    setNoticeOpen(false);
    onClose();
  }, [onClose]);

  /** 방금 완성된 3D 보기 — 모달을 닫고 전역 뷰어를 연다 */
  const viewRecentDone = useCallback(() => {
    if (!recentDone) return;
    onClose();
    openViewer(recentDone.jobId, recentDone.dims);
  }, [recentDone, onClose, openViewer]);

  /* ── 네이티브 모듈이 없는 빌드(빌드 20 이하) ── */
  if (!nativeAvailable || !CaptureView) {
    return (
      <Modal visible animationType="fade" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onClose}>
        <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
          <View style={styles.fallbackBox}>
            <Ionicons name="cube-outline" size={32} color={colors.limeInk} />
            <Text style={styles.fallbackTitle}>걸으며 3D 스캔</Text>
            <Text style={styles.fallbackText}>
              이 기능은 라임 앱 새 빌드(빌드 21)에서 열려요. 새 빌드를 설치하면 시작 버튼 한 번으로 공간을 걸어 다니며
              프레임을 모으고 3D로 볼 수 있어요.
            </Text>
            <PressableScale onPress={onClose} style={styles.primaryBtn} haptic="light">
              <Text style={styles.primaryBtnText}>닫기</Text>
            </PressableScale>
          </View>
        </SafeAreaView>
      </Modal>
    );
  }

  const showCamera = phase === 'camera' || phase === 'capturing' || phase === 'stopping';
  const count = stopResult?.count ?? 0;
  const frameCount = progress?.count ?? 0;
  const frameCap = progress?.maxFrames ?? WALK_MAX_FRAMES;
  const showFrameCap = walkFrameCapVisible(frameCount, frameCap);
  const tooFew = count < WALK_MIN_FRAMES;
  const serverAwake = serverStatus?.state === 'ready';
  // 360° 가이드가 지금 이 화면에서 유효한지 (가이드 켜짐 + 스캔 중 + 지금 엔진과 같은 모드의 guide 이벤트)
  //  · 1× AR 모드: guide.ar && AR 엔진
  //  · 0.5× 초광각·줌(카메라 엔진, 빌드 27+): guide.motion(자이로 방향 커버리지) && 카메라 엔진
  const engineName = lensEvent?.engine ?? null;
  const guideActive =
    guideOn &&
    phase === 'capturing' &&
    !!guide &&
    ((guide.ar && (engineName ? engineName === 'ar' : progress?.mode === 'ar')) ||
      (guide.motion === true && (engineName ? engineName === 'camera' : progress?.mode === 'camera')));
  guideActiveRef.current = guideActive;
  // 자유 걷기 모드: 회전·이동 지시는 띄우지 않고 평온한 한 줄만 — 트래킹 경고(limited · ar_paused · motion_limited)일 때만 주의 문구
  const captureHint = guideActive && guide ? guide.hint : progress?.hint;
  const captureWarning = walkCaptureWarning(captureHint);
  const captureBanner = walkCaptureBannerText(captureHint, guideActive && guide?.motion === true);

  // '모은 프레임' 확인 화면 데이터 — 360° 커버리지 진행률 · 실제로 저장된 항목 칩 · 이어하기 배지 · 서버 상태 한 줄
  const cov = stopResult?.coverage;
  const covVisited = cov ? Math.max(0, Number(cov.cellsVisited) || 0) : 0;
  const covComplete = cov ? Math.max(0, Number(cov.cellsComplete) || 0) : 0;
  const covFilled = cov ? Math.max(0, Number(cov.sectorsFilled) || 0) : 0;
  const covTotal = cov ? Math.max(0, Number(cov.sectorsTotal) || 0) : 0;
  const covPct = covTotal > 0 ? Math.max(0, Math.min(100, Math.round((covFilled / covTotal) * 100))) : 0;
  const showCoverageCard = covVisited > 0 && covTotal > 0;
  const savedChips: string[] = [];
  if (stopResult?.worldMap) savedChips.push('공간지도');
  if (stopResult?.mesh) savedChips.push('LiDAR 메시');
  if (stopResult?.planes && (stopResult.planeCount ?? 0) > 0) savedChips.push(`평면 ${stopResult.planeCount}개`);
  const resumeBadge = activeJob ? '3D를 백그라운드에서 만들고 있어요' : jobFailed && resumeNote ? '지난번 스캔본' : resumeNote;
  const jobLines = job && (activeJob || jobFailed) ? walkSplatCardLines(job, clock) : null;
  // 실패했을 때 하단 메인 버튼 하나가 할 일 — 사진이 사라졌으면 [다시 찍기], 그 밖에는 [다시 시도]
  const errCta = jobFailed && job ? walkSplatErrorCta(job) : 'none';
  const primaryCta: 'active' | 'retry' | 'retake' | 'make' = activeJob
    ? 'active'
    : errCta === 'retry'
      ? 'retry'
      : errCta === 'retake'
        ? 'retake'
        : 'make';
  const primaryLabel =
    primaryCta === 'active'
      ? '3D 모델 만드는 중이에요'
      : primaryCta === 'retry'
        ? '다시 시도'
        : primaryCta === 'retake'
          ? '다시 찍기'
          : '3D로 만들기';
  const primaryIcon =
    primaryCta === 'active'
      ? 'hourglass-outline'
      : primaryCta === 'retry'
        ? 'refresh'
        : primaryCta === 'retake'
          ? 'camera-outline'
          : 'cube-outline';
  const primaryDisabled = primaryCta === 'active' || (primaryCta === 'make' && (tooFew || splatReady === false));
  const onPrimaryPress = () => {
    if (primaryCta === 'retry') {
      void retryJob();
      return;
    }
    if (primaryCta === 'retake') {
      retake();
      return;
    }
    if (primaryCta === 'make') makeSplat();
  };
  // 진행 중인 3D 가 있으면 서버 상태 한 줄은 숨긴다 (진행 카드가 대신 알려 준다)
  let serverBadge: { text: string; dot: string } | null = null;
  if (activeJob) {
    serverBadge = null;
  } else if (jobFailed) {
    // 에러 상태에서 서버가 ready 라고 "바로 3D로 만들 수 있어요" 라고 모순되게 띄우지 않는다
    if (errCta === 'retry') {
      serverBadge = serverAwake
        ? { text: '3D 서버는 준비돼 있어요 · [다시 시도]를 누르면 이어서 만들어요', dot: colors.lime }
        : { text: '다시 시도하면 3D 서버를 자동으로 켜서 이어서 만들어요', dot: colors.gold };
    } else {
      serverBadge = null;
    }
  } else if (splatReady === false) {
    serverBadge = { text: '3D 복원 서버 준비 중 · 프레임은 기기에 저장돼 있어요', dot: colors.gold };
  } else if (splatReady === true && serverStatus && serverAwake) {
    serverBadge = { text: '3D 서버 준비됨 · 바로 3D로 만들 수 있어요', dot: colors.lime };
  } else if (splatReady === true && serverStatus && !serverAwake) {
    serverBadge =
      serverStatus.state === 'starting'
        ? { text: '3D 서버 켜는 중 · 누르면 자동 시작', dot: colors.lime }
        : serverStatus.autoPower
          ? { text: '3D 서버 꺼져 있음 · 누르면 자동 시작 (보통 4~7분)', dot: colors.lime }
          : { text: '3D 서버 꺼져 있음 · 잠시 후 다시 시도해 주세요', dot: colors.gold };
  }

  // 오른쪽 세로 렌즈 칩 (0.5× · 1× · 2× — 이 기기에 있는 렌즈만)
  const lensRail =
    showCamera && canPickLens ? (
      <View style={styles.lensRail} pointerEvents="box-none">
        {caps.lenses.map((l) => {
          const on = l.id === lens;
          return (
            <PressableScale
              key={l.id}
              onPress={() => selectLens(l.id)}
              style={[styles.lensChip, on && styles.lensChipOn]}
              haptic="selection"
            >
              <Text style={[styles.lensChipText, on && styles.lensChipTextOn]}>{l.chipLabel}</Text>
            </PressableScale>
          );
        })}
      </View>
    ) : null;

  // 아래 배율 막대 (핀치와 같은 배율을 손으로도 조절)
  const zoomBar =
    showCamera && canZoom ? (
      <WalkZoomBar
        zoom={zoom}
        minZoom={zoomMin}
        maxZoom={zoomMax}
        effectiveZoom={liveEffectiveZoom}
        onZoom={changeZoom}
        disabled={phase === 'stopping'}
      />
    ) : null;

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <StatusBar style="light" />
        <CaptureView
          ref={viewRef}
          mode="walk"
          lens={lens}
          zoom={zoom}
          mesh={meshCapture}
          active={showCamera}
          onStatus={onNativeStatus}
          onWalk={onNativeWalk}
          onLens={onNativeLens}
          onGuide={onNativeGuide}
          style={StyleSheet.absoluteFill}
        />

        {/* 빌드 23: 360° 가이드 — 화면 전체를 덮는 노란 야간 투시 막 (미채운 방향만 노랗게, 채운 방향은 막이 걷혀 카메라가 그대로) */}
        {guideActive && guide ? <WalkGuideOverlay guide={guide} prompt={prompt} /> : null}

        {/* 초광각·줌(AR 추적 일시 중지) 안내 — 스캔 중에는 아래 힌트 배너가 대신 알린다 */}
        {phase === 'camera' && arPausedNote ? (
          <View style={styles.arPausedWrap} pointerEvents="none">
            <View style={styles.arPausedBox}>
              <Ionicons name="warning-outline" size={13} color={colors.gold} />
              <Text style={styles.arPausedText}>AR 추적 없이 프레임만 모아요 · 0.5× 초광각은 방향 가이드와 함께 (1× 를 누르면 복귀)</Text>
            </View>
          </View>
        ) : null}

        {lensRail}

        {/* 상단 헤더 */}
        <SafeAreaView style={styles.topWrap} edges={['top']} pointerEvents="box-none">
          <View style={styles.topBar}>
            <PressableScale onPress={onClose} style={styles.iconBtn} haptic="light">
              <Ionicons name="close" size={22} color="#fff" />
            </PressableScale>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>
                걸으며 3D 스캔
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                걸어 다니면 카메라가 프레임을 알아서 모아요
              </Text>
            </View>
            {showCamera ? (
              <PressableScale
                onPress={() => setGuideOn((v) => !v)}
                style={[styles.guideBtn, guideOn && styles.guideBtnOn]}
                haptic="selection"
                accessibilityRole="button"
                accessibilityLabel={`360도 가이드 — ${guideOn ? '켜짐' : '꺼짐'}`}>
                <Ionicons
                  name={guideOn ? 'eye-outline' : 'eye-off-outline'}
                  size={15}
                  color={guideOn ? IR_INK : '#FFFFFF'}
                />
                <Text style={[styles.guideBtnText, guideOn && styles.guideBtnTextOn]}>가이드</Text>
              </PressableScale>
            ) : null}
            {torchAvailable ? (
              <PressableScale
                onPress={() => setTorchMode((m) => nextTorchMode(m))}
                style={[styles.torchBtn, torchMode !== 'off' && styles.torchBtnOn]}
                haptic="selection"
                accessibilityRole="button"
                accessibilityLabel={`손전등 — ${torchModeLabel(torchMode)}`}>
                <Ionicons
                  name={torchMode === 'off' ? 'flashlight-outline' : 'flashlight'}
                  size={15}
                  color={torchMode !== 'off' ? colors.onLime : '#fff'}
                />
                <Text style={[styles.torchBtnText, torchMode !== 'off' && styles.torchBtnTextOn]}>
                  {torchModeLabel(torchMode)}
                </Text>
              </PressableScale>
            ) : null}
          </View>
        </SafeAreaView>

        {/* 1) 시작 전 */}
        {phase === 'camera' ? (
          <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
            {zoomBar}
            <View style={styles.sheet}>
              {!arSupported ? (
                <Text style={styles.note}>
                  이 기기는 AR 추적 대신 카메라로만 프레임을 모아요. (3D 품질은 조금 낮을 수 있어요)
                </Text>
              ) : null}
              <Text style={styles.sheetTitle}>시작 지점에 서서 [스캔 시작]</Text>
              <Text style={styles.sheetText}>
                현관이나 시작 지점에서 시작해 문을 지나 계단까지 천천히 걸어 다니세요. 노란 막이 덮인 곳으로 가 화면을 비추면
                ‘잠깐 멈추세요’가 뜨고 그 방향을 알아서 찍어요. 다 찍은 방향은 막이 걷혀 카메라 화면이 그대로 보여요.
                지하부터 위층까지 이어 걸어도 장수 상한 없이 계속 모아요 — 다 찍으면 [스캔 끝내기]를 누르면 돼요.
              </Text>
              {hasUltraWide ? (
                <Text style={styles.lensHint}>
                  오른쪽 0.5× 를 누르면 초광각으로 더 넓게 담겨요. 두 손가락 핀치나 배율 막대로 줌을 조절해요. 1× 표준은 AR
                  추적(위치·공간 지도)과 함께, 0.5× 초광각은 AR 추적 없이 방향(360° 회전) 가이드와 함께 프레임을 모아요.
                </Text>
              ) : caps.lenses.length > 0 ? (
                <Text style={styles.lensHint}>
                  두 손가락 핀치나 배율 막대로 줌을 조절해요. 1× 표준은 AR 추적과 함께, 줌을 바꾸면 AR 추적 없이 방향 가이드와
                  함께 프레임을 모아요.
                </Text>
              ) : null}
              <Text style={styles.label}>화질 (모으는 간격 · 해상도)</Text>
              <View style={styles.chipRow}>
                {WALK_QUALITY_KEYS.map((k) => {
                  const on = quality === k;
                  return (
                    <PressableScale
                      key={k}
                      onPress={() => setQuality(k)}
                      style={[styles.chip, on && styles.chipOn]}
                      haptic="selection"
                    >
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{WALK_PRESETS[k].label}</Text>
                      <Text style={styles.chipSub}>{WALK_PRESETS[k].desc}</Text>
                    </PressableScale>
                  );
                })}
              </View>
              {caps.lidarMeshSupported ? (
                <PressableScale
                  onPress={() => setMeshCapture((v) => !v)}
                  style={[styles.meshToggle, meshCapture && styles.meshToggleOn]}
                  haptic="selection"
                >
                  <Ionicons
                    name={meshCapture ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={meshCapture ? colors.limeInk : 'rgba(255,255,255,0.7)'}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.meshToggleTitle}>LiDAR 메시도 함께 저장</Text>
                    <Text style={styles.meshToggleSub}>
                      아이폰 프로 LiDAR — AR 위치와 같은 좌표의 벽·바닥 3D 메시(mesh.json)
                    </Text>
                  </View>
                </PressableScale>
              ) : null}
              {status?.state === 'denied' || status?.state === 'failed' ? (
                <Text style={styles.errorInline}>{status.message ?? '카메라를 열지 못했어요.'}</Text>
              ) : null}
              {errorText ? <Text style={styles.errorInline}>{errorText}</Text> : null}
              <PressableScale onPress={startScan} style={styles.primaryBtn} haptic="medium">
                <Ionicons name="walk-outline" size={19} color={colors.onLime} />
                <Text style={styles.primaryBtnText}>스캔 시작</Text>
              </PressableScale>
            </View>
          </SafeAreaView>
        ) : null}

        {/* 2) 걷는 중 — 자유 걷기 모드: 찍힌 장수와 평온한 한 줄 안내만 (지시·화살표·카운터 없음) */}
        {phase === 'capturing' ? (
          <>
            <SafeAreaView style={styles.captureTop} edges={['top']} pointerEvents="box-none">
              <View style={styles.captureTopRow}>
                <View style={styles.countPill}>
                  <Text style={styles.countPillText}>
                    {frameCount}장
                    {showFrameCap ? ` / ${frameCap}` : ''}
                  </Text>
                </View>
              </View>
              <View style={[styles.hintBanner, captureWarning && styles.hintBannerWarn]}>
                <Ionicons
                  name={captureWarning ? 'warning-outline' : 'walk-outline'}
                  size={16}
                  color={captureWarning ? colors.gold : colors.limeInk}
                />
                <Text style={styles.hintText}>{captureBanner}</Text>
              </View>
            </SafeAreaView>
            <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
              {zoomBar}
              <PressableScale onPress={finishScan} style={styles.stopBtn} haptic="medium">
                <Ionicons name="stop-circle-outline" size={20} color={colors.onLime} />
                <Text style={styles.primaryBtnText}>스캔 끝내기</Text>
              </PressableScale>
            </SafeAreaView>
          </>
        ) : null}

        {/* 3) 모은 프레임 확인 — 요약 카드 · 360° 커버리지 · 저장 항목 칩 · 접힘 상세 */}
        {phase === 'confirm' && stopResult ? (
          <View style={styles.confirmRoot}>
            <SafeAreaView style={styles.confirmSafe} edges={['top', 'bottom']}>
              {/* 헤더 — 가운데 제목, 오른쪽 닫기 X */}
              <View style={styles.confirmHeader}>
                <View style={styles.confirmHeaderSide} />
                <Text style={styles.confirmTitle}>모은 프레임</Text>
                <PressableScale
                  onPress={onClose}
                  style={styles.confirmClose}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel="닫기"
                >
                  <Ionicons name="close" size={26} color="#FFFFFF" />
                </PressableScale>
              </View>

              <ScrollView style={styles.confirmScroll} contentContainerStyle={styles.confirmBody} showsVerticalScrollIndicator={false}>
                {/* 이어하기 배지 — 한 줄 알약 */}
                {resumeBadge ? (
                  <View style={styles.confirmBadge}>
                    <Ionicons name="time-outline" size={15} color={colors.limeInk} />
                    <Text style={styles.confirmBadgeText} numberOfLines={1}>
                      {resumeBadge}
                    </Text>
                  </View>
                ) : null}

                {/* 백그라운드 3D 생성 진행 상태 — 차단 로딩 화면 대신 여기서 가볍게 보여 준다 */}
                {activeJob && jobLines ? (
                  <View style={styles.jobCard}>
                    <View style={styles.jobCardHead}>
                      <ActivityIndicator size="small" color={colors.limeInk} />
                      <Text style={styles.jobCardTitle} numberOfLines={2}>
                        {jobLines.label}
                      </Text>
                    </View>
                    <Text style={styles.jobCardSub}>{jobLines.detail}</Text>
                    {jobLines.progress !== null ? (
                      <View style={styles.confirmBarTrack}>
                        <View
                          style={[
                            styles.confirmBarFill,
                            { width: `${Math.max(4, Math.round(jobLines.progress * 100))}%` },
                          ]}
                        />
                      </View>
                    ) : null}
                    <Text style={styles.jobCardNote}>
                      완성되면 저장된 3D 스캔 목록에 자동으로 저장돼요. 이 화면을 닫아도 계속 만들어요.
                    </Text>
                  </View>
                ) : null}

                {/* 실패 안내 — 얇고 가벼운 두 줄 (원인 + 닫기). 하단 라임 버튼 하나만 남긴다 */}
                {jobFailed && jobLines ? (
                  <View style={styles.errNotice}>
                    <Ionicons name="alert-circle-outline" size={17} color={colors.danger} style={{ marginTop: 1 }} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.errNoticeTitle} numberOfLines={1}>
                        {jobLines.label}
                      </Text>
                      <Text style={styles.errNoticeDetail}>{jobLines.detail}</Text>
                    </View>
                    <PressableScale
                      onPress={dismissJob}
                      style={styles.errNoticeClose}
                      haptic="light"
                      accessibilityRole="button"
                      accessibilityLabel="오류 안내 닫기"
                    >
                      <Text style={styles.errNoticeCloseText}>닫기</Text>
                    </PressableScale>
                  </View>
                ) : null}

                {/* 방금 완성된 3D — 모달이 열려 있어 완료 배너 대신 여기서 안내 */}
                {recentDone && !activeJob ? (
                  <View style={styles.jobCard}>
                    <View style={styles.jobCardHead}>
                      <Ionicons name="checkmark-circle" size={18} color={colors.limeInk} />
                      <Text style={styles.jobCardTitle}>3D 스캔이 완성됐어요</Text>
                    </View>
                    <Text style={styles.jobCardSub}>아래 3D 스캔 목록에 저장됐어요.</Text>
                    <PressableScale onPress={viewRecentDone} style={styles.jobActionBtn} haptic="medium">
                      <Ionicons name="walk-outline" size={15} color={colors.onLime} />
                      <Text style={styles.jobActionText}>3D로 보기</Text>
                    </PressableScale>
                  </View>
                ) : null}

                {/* 핵심 수치 3개 */}
                <View style={styles.confirmStats}>
                  <View style={styles.confirmStat}>
                    <Text style={styles.confirmStatVal}>{count}장</Text>
                    <Text style={styles.confirmStatLabel}>프레임</Text>
                  </View>
                  <View style={styles.confirmStat}>
                    <Text style={styles.confirmStatVal}>{formatElapsed(stopResult.elapsed)}</Text>
                    <Text style={styles.confirmStatLabel}>걸은 시간</Text>
                  </View>
                  <View style={styles.confirmStat}>
                    <Text style={styles.confirmStatVal}>{formatWalkDistance(stopResult.distance)}</Text>
                    <Text style={styles.confirmStatLabel}>걸은 거리</Text>
                  </View>
                </View>

                {/* 파일 목록 — 업로드 전에 확인한 기기의 프레임 파일 (있음/없음 · 크기) */}
                {frameFiles.length > 0 ? (
                  <View style={styles.fileCard}>
                    <View style={styles.fileCardHead}>
                      <Text style={styles.fileCardTitle}>파일 목록 ({frameFiles.length}개)</Text>
                      <Text style={[styles.fileCardSummary, frameFilesSummary.missing > 0 && { color: colors.danger }]}>
                        {frameFilesSummary.text}
                      </Text>
                    </View>

                    {/* 미리보기 스트립 — 기본은 앞 5장만 */}
                    <View style={styles.fileStrip}>
                      {frameFiles.slice(0, 5).map((f) => (
                        <View key={f.uri} style={styles.fileThumbCell}>
                          {f.exists ? (
                            <Image source={{ uri: f.uri }} style={styles.fileThumbImg} resizeMode="cover" />
                          ) : (
                            <View style={[styles.fileThumbImg, styles.fileThumbMissing]}>
                              <Ionicons name="image-outline" size={16} color="rgba(255,255,255,0.45)" />
                              <Text style={styles.fileThumbMissingText}>파일 없음</Text>
                            </View>
                          )}
                          <Text style={styles.fileThumbName} numberOfLines={1}>
                            {f.name}
                          </Text>
                        </View>
                      ))}
                      {frameFiles.length > 5 ? (
                        <View style={[styles.fileThumbCell, styles.fileMoreCell]}>
                          <Text style={styles.fileMoreText}>+{frameFiles.length - 5}</Text>
                        </View>
                      ) : null}
                    </View>

                    <PressableScale
                      onPress={() => setFilesExpanded((v) => !v)}
                      style={styles.fileToggle}
                      haptic="light"
                      accessibilityRole="button"
                      accessibilityState={{ expanded: filesExpanded }}
                    >
                      <Text style={styles.fileToggleText}>
                        {filesExpanded ? '접기' : `전체 보기 (${frameFiles.length}개)`}
                      </Text>
                      <Ionicons
                        name={filesExpanded ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color="rgba(255,255,255,0.62)"
                      />
                    </PressableScale>

                    {filesExpanded ? (
                      <View style={styles.fileList}>
                        {frameFiles.map((f) => (
                          <View key={f.uri} style={styles.fileRow}>
                            {f.exists ? (
                              <Image source={{ uri: f.uri }} style={styles.fileRowThumb} resizeMode="cover" />
                            ) : (
                              <View style={[styles.fileRowThumb, styles.fileThumbMissing]}>
                                <Ionicons name="image-outline" size={14} color="rgba(255,255,255,0.45)" />
                              </View>
                            )}
                            <Text
                              style={[styles.fileRowName, !f.exists && { color: 'rgba(255,255,255,0.42)' }]}
                              numberOfLines={1}
                            >
                              {f.name}
                            </Text>
                            {f.exists ? (
                              <Text style={styles.fileRowMeta}>
                                {formatFileSizeKb(f.bytes) ? `${formatFileSizeKb(f.bytes)} · ` : ''}있음 ✓
                              </Text>
                            ) : (
                              <Text style={[styles.fileRowMeta, { color: colors.danger }]}>파일 없음</Text>
                            )}
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* 360° 커버리지 진행 바 카드 — 커버리지 데이터가 있을 때만 */}
                {showCoverageCard ? (
                  <View style={styles.confirmCard}>
                    <View style={styles.confirmCardHead}>
                      <Text style={styles.confirmCardTitle}>360° 커버리지</Text>
                      <Text style={styles.confirmCardPct}>{covPct}%</Text>
                    </View>
                    <View style={styles.confirmBarTrack}>
                      <View style={[styles.confirmBarFill, { width: `${Math.max(3, covPct)}%` }]} />
                    </View>
                    <Text style={styles.confirmCardSub}>
                      구역 {covComplete}/{covVisited} · 방향 {covFilled}/{covTotal}
                    </Text>
                  </View>
                ) : null}

                {/* 실제로 저장된 항목만 체크 칩으로 */}
                {savedChips.length > 0 ? (
                  <View style={styles.savedChipRow}>
                    {savedChips.map((chip) => (
                      <View key={chip} style={styles.savedChip}>
                        <Text style={styles.savedChipText}>{chip}</Text>
                        <Ionicons name="checkmark" size={15} color={colors.limeInk} />
                      </View>
                    ))}
                  </View>
                ) : null}

                {/* 상세 데이터 보기 — 탭할 때만 펼친다 */}
                <PressableScale
                  onPress={() => setDetailsOpen((v) => !v)}
                  style={styles.detailsToggle}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: detailsOpen }}
                >
                  <Text style={styles.detailsToggleText}>상세 데이터 보기</Text>
                  <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={16} color="rgba(255,255,255,0.62)" />
                </PressableScale>

                {detailsOpen ? (
                  <View style={styles.confirmDetails}>
                    <Text style={styles.detailText}>
                      {walkCaptureSummary({
                        mode: stopResult.mode,
                        lens: stopResult.lens,
                        zoom: stopResult.zoom,
                        opticalFactor:
                          activeLensCap && activeLensCap.id === stopResult.lens ? activeLensCap.opticalFactor : undefined,
                        arFrames: stopResult.arFrames,
                        cameraFrames: stopResult.cameraFrames,
                        worldMap: stopResult.worldMap,
                      })}
                    </Text>
                    {stopResult.coverage && walkCoverageSummary(stopResult.coverage) ? (
                      <Text style={styles.detailText}>360° 가이드 — {walkCoverageSummary(stopResult.coverage)}</Text>
                    ) : null}
                    {stopResult.mesh ? (
                      <Text style={styles.detailText}>LiDAR 메시(mesh.json)도 AR 위치와 같은 좌표로 저장했어요.</Text>
                    ) : null}
                    {stopResult.planes && (stopResult.planeCount ?? 0) > 0 ? (
                      <Text style={styles.detailText}>
                        AR 평면 {stopResult.planeCount}개
                        {stopResult.planeClasses ? `(${planeClassesSummary(stopResult.planeClasses)})` : ''}도 저장했어요 — 벽·바닥·천장
                        면 나누기에 써요.
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {tooFew ? (
                  <View style={styles.warnBox}>
                    <Ionicons name="alert-circle-outline" size={17} color={colors.gold} />
                    <Text style={styles.warnText}>
                      프레임이 {WALK_MIN_FRAMES}장보다 적어요. 공간 전체가 나오도록 조금 더 길게 걸어 주세요.
                    </Text>
                  </View>
                ) : null}

                {errorText ? <Text style={styles.confirmError}>{errorText}</Text> : null}
              </ScrollView>

              {/* 하단 — 서버 상태 한 줄 · 풀폭 [3D로 만들기] · 다시 찍기 / 닫기 */}
              <View style={styles.confirmFooter}>
                {serverBadge ? (
                  <View style={styles.serverBadge}>
                    <View style={[styles.serverDot, { backgroundColor: serverBadge.dot }]} />
                    <Text style={styles.serverBadgeText}>{serverBadge.text}</Text>
                  </View>
                ) : null}
                <PressableScale
                  onPress={onPrimaryPress}
                  style={[styles.confirmPrimary, primaryDisabled && styles.primaryBtnOff]}
                  haptic="medium"
                  disabled={primaryDisabled}
                  accessibilityRole="button"
                  accessibilityLabel={primaryLabel}
                >
                  <Ionicons name={primaryIcon} size={21} color={colors.onLime} />
                  <Text style={styles.confirmPrimaryText}>{primaryLabel}</Text>
                </PressableScale>
                <View style={styles.btnRow}>
                  <PressableScale onPress={retake} style={styles.confirmGhost} haptic="light">
                    <Text style={styles.confirmGhostText}>다시 찍기</Text>
                  </PressableScale>
                  <PressableScale onPress={onClose} style={styles.confirmGhost} haptic="light">
                    <Text style={styles.confirmGhostText}>닫기</Text>
                  </PressableScale>
                </View>
              </View>
            </SafeAreaView>
          </View>
        ) : null}
        {/* 마지막 스캔 확인 중 — 확인이 500ms 넘게 걸릴 때만 뜬다 */}
        {restoring && restoreCover ? (
          <View style={styles.cover}>
            <SafeAreaView style={styles.coverInner} edges={['top', 'bottom']}>
              <ActivityIndicator color={colors.limeInk} />
              <Text style={styles.processText}>지난 스캔을 확인하고 있어요…</Text>
            </SafeAreaView>
          </View>
        ) : null}

        {/* [3D로 만들기] 직후 한 번 뜨는 안내 — [확인] 을 누르면 안내와 모달을 함께 닫고 라임을 계속 이용한다 */}
        {noticeOpen ? (
          <View style={styles.noticeBackdrop}>
            <View style={styles.noticeCard}>
              <View style={styles.noticeIcon}>
                <Ionicons name="cube-outline" size={26} color={colors.limeInk} />
              </View>
              <Text style={styles.noticeTitle}>{WALK_SPLAT_NOTICE_TITLE}</Text>
              <Text style={styles.noticeBody}>{WALK_SPLAT_NOTICE_BODY}</Text>
              <PressableScale
                onPress={acknowledgeNotice}
                style={styles.noticeBtn}
                haptic="medium"
                accessibilityRole="button"
                accessibilityLabel="확인하고 계속 이용하기"
              >
                <Text style={styles.noticeBtnText}>확인</Text>
              </PressableScale>
            </View>
          </View>
        ) : null}

      </View>
    </Modal>
  );
}

export default WalkScanModal;

/**
 * WalkZoomBar — 초광각·줌 배율 막대 (빌드 22)
 *  · 트랙을 끌면(또는 누르면) 그 위치의 상대 배율을 콜백으로 보낸다. − / + 는 0.1× 씩.
 *  · 표시는 wide 기준 실제 배율(0.5× · 1.0× · 1.5× …) — minZoom·maxZoom 은 렌즈 상대 배율이다.
 *  · 카메라 미리보기 위에서는 두 손가락 핀치(UIPinchGestureRecognizer)도 같은 값을 바꾼다.
 */
function WalkZoomBar({
  zoom,
  minZoom,
  maxZoom,
  effectiveZoom,
  onZoom,
  disabled,
}: {
  zoom: number;
  minZoom: number;
  maxZoom: number;
  effectiveZoom: number;
  onZoom: (relative: number) => void;
  disabled?: boolean;
}) {
  const widthRef = useRef(0);
  const lastMoveRef = useRef(0);

  // PanResponder 는 한 번만 만들고 최신 값은 ref 로 읽는다
  const liveRef = useRef({ zoom, minZoom, maxZoom, disabled: !!disabled, onZoom });
  liveRef.current = { zoom, minZoom, maxZoom, disabled: !!disabled, onZoom };

  const emitFraction = useCallback((fraction: number) => {
    const { minZoom: lo, maxZoom: hi, onZoom: cb } = liveRef.current;
    cb(zoomForSliderFraction(fraction, lo, hi));
  }, []);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !liveRef.current.disabled,
        onMoveShouldSetPanResponder: () => !liveRef.current.disabled,
        onPanResponderTerminationRequest: () => true,
        onPanResponderGrant: (evt) => {
          lastMoveRef.current = Date.now();
          const w = widthRef.current;
          if (w <= 0) return;
          emitFraction(Math.max(0, Math.min(1, evt.nativeEvent.locationX / w)));
        },
        onPanResponderMove: (evt) => {
          const w = widthRef.current;
          if (w <= 0) return;
          const now = Date.now();
          if (now - lastMoveRef.current < 33) return;
          lastMoveRef.current = now;
          emitFraction(Math.max(0, Math.min(1, evt.nativeEvent.locationX / w)));
        },
      }),
    [emitFraction],
  );

  const frac = zoomSliderFraction(zoom, minZoom, maxZoom);
  const canDown = zoom > minZoom + 0.001;
  const canUp = zoom < maxZoom - 0.001;

  return (
    <View style={styles.zoomBar}>
      <PressableScale
        onPress={() => onZoom(clampWalkZoom(zoom - 0.1, minZoom, maxZoom))}
        style={[styles.zoomStepBtn, !canDown && styles.zoomStepOff]}
        haptic="selection"
        disabled={!canDown}
      >
        <Ionicons name="remove" size={17} color="#fff" />
      </PressableScale>
      <View
        style={styles.zoomTrack}
        onLayout={(e) => {
          widthRef.current = e.nativeEvent.layout.width;
        }}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={[styles.zoomFill, { width: `${Math.round(frac * 100)}%` }]} />
        <View pointerEvents="none" style={[styles.zoomThumb, { left: `${frac * 100}%` }]} />
      </View>
      <PressableScale
        onPress={() => onZoom(clampWalkZoom(zoom + 0.1, minZoom, maxZoom))}
        style={[styles.zoomStepBtn, !canUp && styles.zoomStepOff]}
        haptic="selection"
        disabled={!canUp}
      >
        <Ionicons name="add" size={17} color="#fff" />
      </PressableScale>
      <Text style={styles.zoomValue}>{formatEffectiveZoom(effectiveZoom)}</Text>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    topWrap: { position: 'absolute', left: 0, right: 0, top: 0 },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      paddingHorizontal: sp.md,
      paddingTop: sp.sm,
      paddingBottom: sp.sm,
    },
    iconBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(14,15,16,0.72)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    title: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
    subtitle: { fontSize: 12.5, fontWeight: '600', color: 'rgba(255,255,255,0.78)', marginTop: 1 },
    bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    sheet: {
      marginHorizontal: sp.md,
      marginBottom: sp.sm,
      padding: sp.lg,
      borderRadius: radius.xl,
      backgroundColor: 'rgba(14,15,16,0.88)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
      gap: 8,
    },
    sheetTitle: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
    sheetText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: 'rgba(255,255,255,0.82)' },
    note: { fontSize: 12.5, lineHeight: 18, fontWeight: '700', color: colors.gold },
    label: { fontSize: 12.5, fontWeight: '700', color: 'rgba(255,255,255,0.65)', marginTop: 4 },
    chipRow: { flexDirection: 'row', gap: 6 },
    chip: {
      flex: 1,
      minHeight: 54,
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.07)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    chipOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    chipText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
    chipTextOn: { color: colors.limeInk },
    chipSub: { fontSize: 11, fontWeight: '600', color: 'rgba(255,255,255,0.66)', marginTop: 2 },
    errorInline: { fontSize: 13, fontWeight: '700', color: colors.danger, lineHeight: 18 },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 52,
      marginTop: 6,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    primaryBtnOff: { opacity: 0.4 },
    primaryBtnText: { fontSize: 16.5, fontWeight: '800', color: colors.onLime },
    stopBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 54,
      marginHorizontal: sp.md,
      marginBottom: sp.sm,
      borderRadius: radius.lg,
      backgroundColor: colors.lime,
    },
    captureTop: { position: 'absolute', left: 0, right: 0, top: 62 },
    statRow: { flexDirection: 'row', gap: 8, paddingHorizontal: sp.md },
    statPill: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: 'rgba(14,15,16,0.78)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    statVal: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
    statOf: { fontSize: 12.5, fontWeight: '700', color: 'rgba(255,255,255,0.62)' },
    statLabel: { fontSize: 11.5, fontWeight: '600', color: 'rgba(255,255,255,0.66)', marginTop: 1 },
    hintBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      marginHorizontal: sp.md,
      marginTop: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.md,
      backgroundColor: 'rgba(14,15,16,0.84)',
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    hintText: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: '700', color: '#FFFFFF' },
    hintBannerWarn: { borderColor: 'rgba(242,227,166,0.55)' },
    // 자유 걷기 모드: 캡처 중 상단 — 찍힌 장수 알약 + 가이드 토글
    captureTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: sp.md },
    countPill: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.78)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    countPillText: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
    guideToggleChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 36,
      paddingHorizontal: 11,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.74)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    guideToggleChipOn: { backgroundColor: IR_YELLOW, borderColor: IR_YELLOW },
    guideToggleText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
    guideToggleTextOn: { color: IR_INK },
    cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(14,15,16,0.96)' },
    coverInner: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: sp.lg,
      gap: 12,
    },
    // ── 백그라운드 3D 생성 진행 카드 (확인 화면 상단) ──
    jobCard: {
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: radius.xl,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    jobCardErr: { backgroundColor: colors.dangerDim, borderColor: colors.danger },
    jobCardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    jobCardTitle: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
    jobCardSub: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: 'rgba(255,255,255,0.82)' },
    jobCardNote: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: 'rgba(255,255,255,0.62)' },
    // 실패 안내 — 얇고 가벼운 두 줄 (빨간 카드 안 라임 [다시 시도] 중복 제거 · 하단 버튼 하나만)
    errNotice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 14,
      backgroundColor: colors.dangerDim,
      borderWidth: 1,
      borderColor: 'rgba(255,128,114,0.5)',
    },
    errNoticeTitle: { fontSize: 14.5, fontWeight: '800', color: colors.danger },
    errNoticeDetail: { fontSize: 12.5, lineHeight: 17.5, fontWeight: '600', color: 'rgba(255,255,255,0.82)', marginTop: 2 },
    errNoticeClose: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.surface3,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    errNoticeCloseText: { fontSize: 12.5, fontWeight: '800', color: colors.ink2 },
    // 파일 목록 (업로드 전 기기 확인 결과)
    fileCard: {
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 16,
      backgroundColor: '#1B1D20',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.08)',
      gap: 10,
    },
    fileCardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    fileCardTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
    fileCardSummary: { flex: 1, textAlign: 'right', fontSize: 12.5, fontWeight: '700', color: colors.limeInk },
    fileStrip: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    fileThumbCell: { width: 56, alignItems: 'center', gap: 4 },
    fileThumbImg: {
      width: 56,
      height: 56,
      borderRadius: 12,
      backgroundColor: '#23262A',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.10)',
    },
    fileThumbMissing: { alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: '#24272B' },
    fileThumbMissingText: { fontSize: 8.5, fontWeight: '700', color: 'rgba(255,255,255,0.45)' },
    fileThumbName: { fontSize: 9.5, fontWeight: '600', color: 'rgba(255,255,255,0.55)' },
    fileMoreCell: { justifyContent: 'center' },
    fileMoreText: { fontSize: 15, fontWeight: '800', color: colors.limeInk },
    fileToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      gap: 4,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    fileToggleText: { fontSize: 14, fontWeight: '700', color: 'rgba(255,255,255,0.62)' },
    fileList: { gap: 6, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)', paddingTop: 10 },
    fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    fileRowThumb: {
      width: 34,
      height: 34,
      borderRadius: 8,
      backgroundColor: '#23262A',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.08)',
    },
    fileRowName: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.86)' },
    fileRowMeta: { fontSize: 12, fontWeight: '700', color: 'rgba(255,255,255,0.62)' },
    jobActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: 12,
      backgroundColor: colors.lime,
    },
    jobActionText: { fontSize: 15, fontWeight: '800', color: colors.onLime },

    // ── [3D로 만들기] 직후 안내 카드 (한 번 뜨고 [확인] 으로 닫힘) ──
    noticeBackdrop: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      backgroundColor: 'rgba(0,0,0,0.74)',
    },
    noticeCard: {
      alignSelf: 'stretch',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 22,
      paddingTop: 24,
      paddingBottom: 20,
      borderRadius: 24,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.12)',
    },
    noticeIcon: {
      width: 54,
      height: 54,
      borderRadius: 27,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    noticeTitle: { fontSize: 21, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
    noticeBody: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: 'rgba(255,255,255,0.82)', textAlign: 'center' },
    noticeBtn: {
      alignSelf: 'stretch',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 54,
      marginTop: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    noticeBtnText: { fontSize: 18, fontWeight: '800', color: colors.onLime },

    // ── '모은 프레임' 확인 화면 (디자인 시안 2026-12-27) ──
    confirmRoot: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg },
    confirmSafe: { flex: 1 },
    confirmHeader: {
      height: 52,
      marginTop: 4,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 8,
    },
    confirmHeaderSide: { width: 44, height: 44 },
    confirmTitle: { flex: 1, textAlign: 'center', fontSize: 26, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.2 },
    confirmClose: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    confirmScroll: { flex: 1 },
    confirmBody: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18, gap: 14, alignItems: 'stretch' },
    confirmBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    confirmBadgeText: { fontSize: 14.5, fontWeight: '700', color: colors.limeInk, letterSpacing: 0.1 },
    confirmStats: { flexDirection: 'row', gap: 10 },
    confirmStat: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 14,
      borderRadius: 16,
      backgroundColor: '#1B1D20',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.08)',
    },
    confirmStatVal: { fontSize: 26, fontWeight: '800', color: colors.limeInk },
    confirmStatLabel: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.62)', marginTop: 2 },
    confirmCard: {
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderRadius: 16,
      backgroundColor: '#1B1D20',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.08)',
    },
    confirmCardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    confirmCardTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
    confirmCardPct: { fontSize: 19, fontWeight: '800', color: colors.limeInk },
    confirmBarTrack: {
      height: 8,
      borderRadius: 4,
      backgroundColor: 'rgba(255,255,255,0.12)',
      overflow: 'hidden',
      marginTop: 12,
      marginBottom: 10,
    },
    confirmBarFill: { height: 8, borderRadius: 4, backgroundColor: colors.lime },
    confirmCardSub: { fontSize: 14, fontWeight: '600', color: 'rgba(255,255,255,0.62)' },
    savedChipRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
    savedChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: colors.surface3,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    savedChipText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
    detailsToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      gap: 4,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    detailsToggleText: { fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.62)' },
    confirmDetails: {
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 14,
      backgroundColor: 'rgba(255,255,255,0.04)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.08)',
    },
    detailText: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: 'rgba(255,255,255,0.72)' },
    confirmError: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.danger, textAlign: 'center' },
    confirmFooter: {
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 8,
      gap: 10,
      borderTopWidth: 1,
      borderTopColor: 'rgba(255,255,255,0.08)',
      backgroundColor: '#111214',
    },
    serverBadge: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 2 },
    serverDot: { width: 8, height: 8, borderRadius: 4 },
    serverBadgeText: { fontSize: 13.5, fontWeight: '600', color: 'rgba(255,255,255,0.72)', textAlign: 'center' },
    confirmPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      alignSelf: 'stretch',
      width: '100%',
      minHeight: 56,
      paddingHorizontal: 20,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    confirmPrimaryText: { fontSize: 19, fontWeight: '800', color: colors.onLime },
    confirmGhost: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    confirmGhostText: { fontSize: 16.5, fontWeight: '800', color: colors.ink },
    warnBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.md,
      backgroundColor: 'rgba(242,227,166,0.12)',
      borderWidth: 1,
      borderColor: 'rgba(242,227,166,0.4)',
    },
    warnText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.gold },
    btnRow: { flexDirection: 'row', gap: 8, alignSelf: 'stretch' },
    ghostBtn: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 50,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.07)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    ghostBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
    processCard: {
      alignSelf: 'stretch',
      alignItems: 'center',
      gap: 10,
      padding: sp.lg,
      borderRadius: radius.xl,
      backgroundColor: 'rgba(24,26,28,0.94)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.12)',
    },
    processTitle: { fontSize: 20, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
    processText: { fontSize: 14.5, lineHeight: 20, fontWeight: '600', color: 'rgba(255,255,255,0.82)', textAlign: 'center' },
    processNote: { fontSize: 12.5, lineHeight: 18, fontWeight: '600', color: 'rgba(255,255,255,0.6)', textAlign: 'center' },
    progressBar: {
      alignSelf: 'stretch',
      height: 8,
      borderRadius: 4,
      backgroundColor: 'rgba(255,255,255,0.12)',
      overflow: 'hidden',
    },
    progressFill: { height: 8, borderRadius: 4, backgroundColor: colors.lime },
    fallbackBox: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: sp.lg,
      gap: 12,
    },
    fallbackTitle: { ...type.cardTitle, fontSize: 22, color: colors.ink, textAlign: 'center' },
    fallbackText: { ...type.body, color: colors.ink2, textAlign: 'center', lineHeight: 22 },

    // 빌드 22: 렌즈 칩 · 배율 막대 · AR 일시 중지 안내
    lensRail: { position: 'absolute', right: sp.md, top: '33%', alignItems: 'center', gap: 8 },
    lensChip: {
      minWidth: 54,
      height: 44,
      paddingHorizontal: 10,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(14,15,16,0.74)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    lensChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    lensChipText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
    lensChipTextOn: { color: colors.onLime },
    arPausedWrap: { position: 'absolute', left: 0, right: 0, top: 120, alignItems: 'center' },
    arPausedBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.86)',
      borderWidth: 1,
      borderColor: 'rgba(242,227,166,0.4)',
    },
    arPausedText: { fontSize: 12.5, fontWeight: '700', color: colors.gold },
    lensHint: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: 'rgba(255,255,255,0.66)' },
    meshToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.05)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    meshToggleOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    meshToggleTitle: { fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },
    meshToggleSub: { fontSize: 11, fontWeight: '600', color: 'rgba(255,255,255,0.66)', marginTop: 1 },
    zoomBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: sp.md,
      marginBottom: 6,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.82)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    zoomStepBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.08)',
    },
    zoomStepOff: { opacity: 0.35 },
    zoomTrack: { flex: 1, height: 34, justifyContent: 'center', marginHorizontal: 6 },
    zoomFill: { position: 'absolute', left: 0, top: 15, height: 4, borderRadius: 2, backgroundColor: colors.lime },
    zoomThumb: {
      position: 'absolute',
      top: 7,
      width: 20,
      height: 20,
      marginLeft: -10,
      borderRadius: 10,
      backgroundColor: colors.lime,
      borderWidth: 2,
      borderColor: '#0E0F10',
    },
    zoomValue: { minWidth: 48, textAlign: 'right', fontSize: 14, fontWeight: '800', color: colors.limeInk },

    // 빌드 22: 손전등 버튼 (끔 → 켬 → 깜빡임)
    torchBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 40,
      paddingHorizontal: 11,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.74)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    torchBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    torchBtnText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
    torchBtnTextOn: { color: colors.onLime },

    // 빌드 23: 360° 가이드 on/off 토글 (노란 야간 투시)
    guideBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 40,
      paddingHorizontal: 11,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.74)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    guideBtnOn: { backgroundColor: IR_YELLOW, borderColor: IR_YELLOW },
    guideBtnText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
    guideBtnTextOn: { color: IR_INK },
  }),
);
