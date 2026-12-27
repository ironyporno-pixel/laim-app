import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import { ActivityIndicator, Modal, PanResponder, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { SplatViewerModal } from '@/components/SplatViewerModal';
import { WalkGuideOverlay } from '@/components/WalkGuideOverlay';
import type { RoomPlanSummary } from '@/domain/roomplan';
import {
  SPLAT_WAKE_ETA_MAX_SEC,
  SPLAT_WAKE_ETA_MIN_SEC,
  TORCH_BLINK_INTERVAL_MS,
  WALK_MAX_FRAMES,
  WALK_MIN_FRAMES,
  WALK_PRESETS,
  WALK_QUALITY_KEYS,
  buildViewerDims,
  clampWalkZoom,
  effectiveZoomForRelative,
  formatEffectiveZoom,
  formatElapsed,
  formatWalkDistance,
  nextTorchMode,
  planeClassesSummary,
  splatErrorText,
  splatStatusText,
  splatWakeProgress,
  splatWakeTimedOut,
  splatWakeTimeoutText,
  splatWakingText,
  splatWakingTitle,
  torchModeLabel,
  wakeElapsedSec,
  walkCaptureSummary,
  walkCoverageSummary,
  walkFrameCapVisible,
  walkHintText,
  zoomForSliderFraction,
  zoomSliderFraction,
  type SplatJobStatus,
  type SplatQuality,
  type SplatServerStatus,
  type TorchMode,
  type ViewerDim,
  type WalkLensId,
  type WalkScanSnapshot,
} from '@/domain/walkScan';
import {
  SplatClientError,
  fetchSplatJob,
  fetchSplatJobsInfo,
  fetchSplatServer,
  uploadWalkFrames,
  wakeSplatServer,
} from '@/utils/splatApi';
import {
  attachJobToLastWalkScan,
  clearLastWalkScan,
  loadLastWalkScan,
  saveLastWalkScan,
} from '@/utils/walkScanStorage';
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
 *  2) [스캔 끝내기] → 모은 프레임을 laim.co.kr/api/splat/jobs 로 올려 SaladCloud GPU 3D 복원 시작
 *     · [3D로 만들기] 를 누르면 3D 서버(GPU)가 꺼져 있을 때 자동으로 켠다(보통 4~7분) → 준비되면 다시 누르지 않아도
 *       알아서 업로드하고, 복원이 끝나면 서버가 결과를 영구 보관한 뒤 알아서 꺼진다 (빌드 22 OTA · 2026-12-26)
 *     · 모은 프레임은 기기에 저장돼 앱을 닫았다 열어도 이어서 3D를 만들거나 진행 중인 잡을 이어서 본다
 *  3) 상태 폴링 → 완성되면 SplatViewerModal(WebView · WebGL2 가우시안 뷰어)로 "걸어 들어가듯" 보여 준다
 *
 *  ⚠️ 이 파일은 네이티브 모듈이 없는 빌드(빌드 20 이하)에서 OTA 로 내려가도 크래시하지 않는다.
 *     (getWalkCaptureView() 가 null 이면 "새 빌드에서 열려요" 안내만 보여 준다)
 */

type Phase =
  | 'camera'
  | 'capturing'
  | 'stopping'
  | 'confirm'
  | 'waking'
  | 'uploading'
  | 'processing'
  | 'viewer'
  | 'error';

const POLL_INTERVAL_MS = 3000;
const POLL_MAX_MS = 25 * 60 * 1000;
/** 3D 서버(GPU) 기동 대기 폴링 간격 */
const WAKE_POLL_INTERVAL_MS = 4000;

/** 360° 가이드(노란 야간 투시) 색 — 오버레이·가이드 배지와 같은 노랑 */
const IR_YELLOW = '#FFE24A';
const IR_INK = '#1A1500';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/** 360° 가이드 hint 별 배지 아이콘 */
function guideHintIcon(hint: string | undefined, guideActive: boolean): IoniconName {
  if (guideActive) {
    switch (hint) {
      case 'turn_right':
        return 'arrow-redo-outline';
      case 'turn_left':
        return 'arrow-undo-outline';
      case 'hold_still':
        return 'locate-outline';
      case 'move_door':
        return 'log-out-outline';
      case 'move_stairs':
        return 'trending-up-outline';
      case 'move_next':
        return 'walk-outline';
    }
  }
  if (hint === 'limited' || hint === 'ar_paused') return 'warning-outline';
  return 'compass-outline';
}

type Props = {
  /** 열려 있을 때만 렌더한다(도구 탭에서 조건부 렌더) */
  onClose: () => void;
  /** 같은 현장의 RoomPlan 실측 요약 — 뷰어 '이름으로 묻기'에 붙여 준다 */
  roomSummary?: RoomPlanSummary | null;
  /** 뷰어의 '물량 계산기로' — 물량 계산기 탭으로 보내기 */
  onGoCalc?: () => void;
};

export function WalkScanModal({ onClose, roomSummary, onGoCalc }: Props) {
  useThemeVersion();
  useKeepAwake();
  const CaptureView = useMemo(() => getWalkCaptureView(), []);
  const viewRef = useRef<WalkCaptureRef>(null);

  const [phase, setPhase] = useState<Phase>('camera');
  const [quality, setQuality] = useState<SplatQuality>('standard');
  const [status, setStatus] = useState<WalkStatusEvent | null>(null);
  const [progress, setProgress] = useState<WalkProgressEvent | null>(null);
  const [stopResult, setStopResult] = useState<WalkScanSnapshot | null>(null);
  const [splatReady, setSplatReady] = useState<boolean | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<SplatJobStatus | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  // 3D 서버 자동 켜기(빌드 22 OTA) — 서버 상태 · 기동 대기 경과/예상 · 마지막 스캔 이어하기
  const [serverStatus, setServerStatus] = useState<SplatServerStatus | null>(null);
  const [wakeStartedAt, setWakeStartedAt] = useState<number | null>(null);
  const [wakeElapsed, setWakeElapsed] = useState(0);
  const [wakeEta, setWakeEta] = useState({ min: SPLAT_WAKE_ETA_MIN_SEC, max: SPLAT_WAKE_ETA_MAX_SEC });
  const [restoring, setRestoring] = useState(true);
  const [resumeNote, setResumeNote] = useState<string | null>(null);
  // '모은 프레임' 확인 화면 — 상세 데이터 펼침(기본은 접힘)
  const [detailsOpen, setDetailsOpen] = useState(false);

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

  const arSupported = useMemo(() => isArWorldTrackingSupported(), []);
  const nativeAvailable = useMemo(() => isWalkNativeAvailable(), []);
  const preset = WALK_PRESETS[quality];
  const dims = useMemo<ViewerDim[]>(() => buildViewerDims(roomSummary), [roomSummary]);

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
  //  · 기기에 남아 있는 마지막 프레임이 있으면 확인 화면으로, 진행 중인 잡이 있으면 그 잡을 이어서 본다
  useEffect(() => {
    let alive = true;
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
        if (saved.jobId) {
          setResumeNote('지난번에 요청한 3D를 이어서 확인하고 있어요.');
          setJobId(saved.jobId);
          setJob(null);
          setPhase('processing');
        } else {
          setResumeNote('지난번에 모은 프레임이에요 — 이어서 3D로 만들 수 있어요.');
          setPhase('confirm');
        }
      }
      setRestoring(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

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

  const onNativeWalk = useCallback((e: { nativeEvent: WalkProgressEvent }) => {
    setProgress(e.nativeEvent);
  }, []);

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
  const onNativeGuide = useCallback((e: { nativeEvent: WalkGuideEvent }) => {
    setGuide(e.nativeEvent);
  }, []);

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
    try {
      const res = await ref.stopWalk();
      setStopResult(res);
      setResumeNote(null);
      // 모은 프레임을 기기에 기록 — 앱을 닫았다 열어도 다시 3D를 만들거나 진행 중인 잡을 이어 본다
      void saveLastWalkScan(res, quality, null);
      setPhase('confirm');
    } catch {
      setErrorText('스캔을 마무리하지 못했어요. 다시 시도해 주세요.');
      setPhase('error');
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
    setJobId(null);
    setJob(null);
    setProgress(null);
    setErrorText(null);
    setStatus(null);
    setWakeStartedAt(null);
    setWakeElapsed(0);
    setResumeNote(null);
    setGuide(null);
    setPhase('camera');
  }, []);

  /** 뷰어 닫기 — 본 뒤에는 저장해 둔 '마지막 스캔' 을 지워 다음에 열면 카메라부터 시작한다 */
  const closeFromViewer = useCallback(() => {
    void clearLastWalkScan();
    onClose();
  }, [onClose]);

  /** 잠시 닫아 두기 — 저장해 둔 마지막 스캔은 남겨 두어 다시 열면 이어서 할 수 있다 */
  const closeLater = useCallback(() => {
    onClose();
  }, [onClose]);

  /** 확인 화면으로 — 진행 중인 잡 연결을 풀고 모은 프레임으로 다시 만들 수 있게 */
  const backToConfirm = useCallback(() => {
    if (stopResult && stopResult.frames.length >= WALK_MIN_FRAMES) {
      void saveLastWalkScan(stopResult, quality, null);
    }
    setJobId(null);
    setJob(null);
    setPhase('confirm');
  }, [stopResult, quality]);

  /** 프레임을 GPU 로 올려 3D 복원 시작 (준비된 서버에서만 — 기동 대기 effect 가 ready 일 때 부른다) */
  const startUpload = useCallback(async () => {
    if (!stopResult || stopResult.frames.length < WALK_MIN_FRAMES) return;
    setErrorText(null);
    setPhase('uploading');
    try {
      const id = await uploadWalkFrames(stopResult.frames, quality);
      setJobId(id);
      setJob(null);
      setPhase('processing');
      void attachJobToLastWalkScan(id);
    } catch (err) {
      if (err instanceof SplatClientError && err.code === 'splat_waking') {
        // 그 사이 서버가 다시 잠들었을 수 있다 — 기동 대기로 돌아가 다시 폴링
        setWakeStartedAt(Date.now());
        setPhase('waking');
        return;
      }
      setErrorText(err instanceof SplatClientError ? err.message : splatErrorText(0, 'unknown'));
      setPhase('error');
    }
  }, [stopResult, quality]);

  /** [3D로 만들기] — 서버가 꺼져 있으면 자동으로 켜는 대기 화면으로 들어간다 */
  const makeSplat = useCallback(() => {
    if (!stopResult || stopResult.frames.length < WALK_MIN_FRAMES) return;
    setErrorText(null);
    setResumeNote(null);
    setWakeElapsed(0);
    setWakeStartedAt(Date.now());
    setPhase('waking');
  }, [stopResult]);

  // 3D 서버 자동 켜기 — wake 로 켜고(보통 4~7분) 준비(ready)되면 다시 누르지 않아도 알아서 업로드한다
  useEffect(() => {
    if (phase !== 'waking' || !stopResult) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let didWake = false;
    let lastWakeAt = 0;
    const startedAt = wakeStartedAt ?? Date.now();

    const tick = async () => {
      const now = Date.now();
      if (splatWakeTimedOut(Math.floor((now - startedAt) / 1000))) {
        if (alive) {
          setErrorText(splatWakeTimeoutText());
          setPhase('error');
        }
        return;
      }
      try {
        let st: SplatServerStatus | null = null;
        if (!didWake || now - lastWakeAt > 30000) {
          // 처음 한 번, 그리고 꺼진 채로 보이면 30초마다 다시 켜기 요청
          didWake = true;
          lastWakeAt = now;
          st = await wakeSplatServer();
        } else {
          st = await fetchSplatServer();
        }
        if (!alive) return;
        if (st) {
          setServerStatus(st);
          setWakeEta({
            min: st.etaMinSec > 0 ? st.etaMinSec : SPLAT_WAKE_ETA_MIN_SEC,
            max: st.etaMaxSec > 0 ? st.etaMaxSec : SPLAT_WAKE_ETA_MAX_SEC,
          });
          if (st.state === 'ready') {
            void startUpload();
            return;
          }
          if (st.state === 'failed') {
            setErrorText(splatErrorText(0, 'splat_wake_failed'));
            setPhase('error');
            return;
          }
          if (st.state === 'unavailable') {
            setErrorText(splatErrorText(0, 'splat_power_unavailable'));
            setPhase('error');
            return;
          }
          if (st.state === 'stopped') lastWakeAt = 0; // start 가 반영되지 않았다 — 다음 tick 에 다시 wake
        }
      } catch (err) {
        if (!alive) return;
        if (
          err instanceof SplatClientError &&
          (err.code === 'splat_power_unavailable' ||
            err.code === 'splat_wake_failed' ||
            err.code === 'splat_not_configured')
        ) {
          setErrorText(err.message);
          setPhase('error');
          return;
        }
        // 일시적 네트워크 오류 — 다음 폴링에서 다시 확인
      }
      if (alive) timer = setTimeout(tick, WAKE_POLL_INTERVAL_MS);
    };

    tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [phase, stopResult, wakeStartedAt, startUpload]);

  // 기동 대기 경과 시간 (1초마다)
  useEffect(() => {
    if (phase !== 'waking') return;
    const read = () => setWakeElapsed(wakeElapsedSec(wakeStartedAt, serverStatus?.elapsedSec ?? null, Date.now()));
    read();
    const int = setInterval(read, 1000);
    return () => clearInterval(int);
  }, [phase, wakeStartedAt, serverStatus?.elapsedSec]);

  // 3D 복원 상태 폴링
  useEffect(() => {
    if (phase !== 'processing' || !jobId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const startedAt = Date.now();

    const tick = async () => {
      try {
        const st = await fetchSplatJob(jobId);
        if (!alive) return;
        setJob(st);
        if (st.status === 'done') {
          setPhase('viewer');
          return;
        }
        if (st.status === 'failed') {
          setErrorText('3D 공간을 만들지 못했어요. 흔들림이 크거나 겹치는 부분이 적으면 실패할 수 있어요. 천천히 다시 찍어 보세요.');
          setPhase('error');
          return;
        }
      } catch (err) {
        if (!alive) return;
        // 잡이 사라졌으면(404) — 모은 프레임이 남아 있으면 확인 화면으로 돌려 다시 만들 수 있게
        if (err instanceof SplatClientError && (err.status === 404 || err.code === 'not_found')) {
          if (stopResult && stopResult.frames.length >= WALK_MIN_FRAMES) {
            setJobId(null);
            setJob(null);
            setResumeNote('지난번 요청을 찾지 못했어요 — 모은 프레임으로 다시 만들 수 있어요.');
            setErrorText(err.message);
            setPhase('confirm');
          } else {
            setErrorText(err.message);
            setPhase('error');
          }
          return;
        }
      }
      if (Date.now() - startedAt > POLL_MAX_MS) {
        if (alive) {
          setErrorText('3D 변환 시간이 너무 길어 확인을 멈췄어요. 잠시 후 다시 시도해 주세요.');
          setPhase('error');
        }
        return;
      }
      if (alive) timer = setTimeout(tick, POLL_INTERVAL_MS);
    };

    tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [phase, jobId, stopResult]);

  /* ── 뷰어 ── */
  if (phase === 'viewer' && jobId) {
    return (
      <SplatViewerModal
        visible
        jobId={jobId}
        dims={dims}
        onClose={closeFromViewer}
        onRetake={retake}
        onGoCalc={
          onGoCalc
            ? () => {
                void clearLastWalkScan();
                onClose();
                onGoCalc();
              }
            : undefined
        }
      />
    );
  }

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
  const busy = phase === 'uploading' || phase === 'processing' || phase === 'stopping';
  // 360° 가이드가 지금 이 화면에서 유효한지 (AR 추적이 돌고 + 가이드 켜짐 + 스캔 중 + 방위 옴)
  const guideActive = guideOn && phase === 'capturing' && !!guide && guide.ar && progress?.mode === 'ar';
  const guideInfo = guideActive && guide ? { turnDeg: guide.turnDeg, moveDeg: guide.moveDeg } : null;
  const bannerHint = guideActive && guide ? guide.hint : progress?.hint;
  const bannerText = walkHintText(bannerHint, guideInfo);
  const bannerIcon = guideHintIcon(guideActive ? guide?.hint : progress?.hint, guideActive);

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
  const resumeBadge = resumeNote
    ? resumeNote.includes('찾지 못했')
      ? '지난번 요청 없음 · 이어서 3D 제작 가능'
      : '지난번 스캔본 · 이어서 3D 제작 가능'
    : null;
  let serverBadge: { text: string; dot: string } | null = null;
  if (splatReady === false) {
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
        {guideActive && guide ? <WalkGuideOverlay guide={guide} /> : null}

        {/* 초광각·줌(AR 추적 일시 중지) 안내 — 스캔 중에는 아래 힌트 배너가 대신 알린다 */}
        {phase === 'camera' && arPausedNote ? (
          <View style={styles.arPausedWrap} pointerEvents="none">
            <View style={styles.arPausedBox}>
              <Ionicons name="warning-outline" size={13} color={colors.gold} />
              <Text style={styles.arPausedText}>AR 추적 일시 중지 · 프레임만 모아요 (1× 를 누르면 복귀)</Text>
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
                현관이나 시작 지점에서 시작해 문을 지나 계단까지 천천히 걸어 다니세요. 서서 한 바퀴 돌아도 방향마다
                프레임이 모여요. 노란 가이드 막이 아직 안 찍은 방향을 덮고 있고, 다 찍은 방향은 막이 걷혀 카메라 화면이 그대로 보여요.
                지하부터 위층까지 이어 걸어도 장수 상한 없이 계속 모아요 — 다 찍으면 [스캔 끝내기]를 누르면 돼요.
              </Text>
              {hasUltraWide ? (
                <Text style={styles.lensHint}>
                  오른쪽 0.5× 를 누르면 초광각으로 더 넓게 담겨요. 두 손가락 핀치나 배율 막대로 줌을 조절해요. 1× 표준은 AR
                  추적(위치·공간 지도)과 함께, 0.5×·2×·줌은 AR 추적 없이 프레임만 모아요.
                </Text>
              ) : caps.lenses.length > 0 ? (
                <Text style={styles.lensHint}>
                  두 손가락 핀치나 배율 막대로 줌을 조절해요. 1× 표준은 AR 추적과 함께, 줌을 바꾸면 AR 추적 없이 프레임만
                  모아요.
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

        {/* 2) 걷는 중 */}
        {phase === 'capturing' ? (
          <>
            <SafeAreaView style={styles.captureTop} edges={['top']} pointerEvents="box-none">
              <View style={styles.statRow}>
                <View style={styles.statPill}>
                  <Text style={styles.statVal}>
                    {frameCount}
                    {showFrameCap ? <Text style={styles.statOf}> / {frameCap}</Text> : null}
                  </Text>
                  <Text style={styles.statLabel}>프레임</Text>
                </View>
                <View style={styles.statPill}>
                  <Text style={styles.statVal}>{formatElapsed(progress?.elapsed ?? 0)}</Text>
                  <Text style={styles.statLabel}>시간</Text>
                </View>
                <View style={styles.statPill}>
                  <Text style={styles.statVal}>{formatWalkDistance(progress?.distance ?? 0)}</Text>
                  <Text style={styles.statLabel}>걸은 거리</Text>
                </View>
              </View>
              {guideOn ? (
                <View style={[styles.hintBanner, guideActive && styles.hintBannerGuide]}>
                  <Ionicons name={bannerIcon} size={17} color={guideActive ? IR_YELLOW : colors.limeInk} />
                  <Text style={styles.hintText}>{bannerText}</Text>
                </View>
              ) : null}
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
                  onPress={makeSplat}
                  style={[styles.confirmPrimary, (tooFew || splatReady === false) && styles.primaryBtnOff]}
                  haptic="medium"
                  disabled={tooFew || splatReady === false}
                >
                  <Ionicons name="cube-outline" size={21} color={colors.onLime} />
                  <Text style={styles.confirmPrimaryText}>3D로 만들기</Text>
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
        {/* 4) 서버 기동 · 업로드 · 변환 · 오류 */}
        {phase === 'waking' || phase === 'uploading' || phase === 'processing' || phase === 'error' ? (
          <View style={styles.cover}>
            <SafeAreaView style={styles.coverInner} edges={['top', 'bottom']}>
              <View style={styles.processCard}>
                {phase === 'error' ? (
                  <>
                    <Ionicons name="alert-circle-outline" size={30} color={colors.danger} />
                    <Text style={styles.processTitle}>3D 공간을 만들지 못했어요</Text>
                    <Text style={styles.processText}>{errorText ?? '잠시 후 다시 시도해 주세요.'}</Text>
                    <View style={styles.btnRow}>
                      {stopResult && count >= WALK_MIN_FRAMES ? (
                        <PressableScale onPress={backToConfirm} style={styles.ghostBtn} haptic="light">
                          <Text style={styles.ghostBtnText}>돌아가기</Text>
                        </PressableScale>
                      ) : null}
                      <PressableScale onPress={retake} style={styles.ghostBtn} haptic="light">
                        <Text style={styles.ghostBtnText}>다시 찍기</Text>
                      </PressableScale>
                      <PressableScale onPress={onClose} style={styles.ghostBtn} haptic="light">
                        <Text style={styles.ghostBtnText}>닫기</Text>
                      </PressableScale>
                    </View>
                  </>
                ) : phase === 'waking' ? (
                  <>
                    <ActivityIndicator color={colors.limeInk} />
                    <Text style={styles.processTitle}>{splatWakingTitle(wakeElapsed, wakeEta.max)}</Text>
                    <Text style={styles.processText}>{splatWakingText(wakeElapsed, wakeEta.min, wakeEta.max)}</Text>
                    <View style={styles.progressBar}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${Math.max(4, Math.round(splatWakeProgress(wakeElapsed, wakeEta.max) * 100))}%` },
                        ]}
                      />
                    </View>
                    <Text style={styles.processNote}>
                      처음 켤 때는 할당·이미지 준비로 보통 4~7분 걸려요. 준비되면 다시 누르지 않아도 사진을 알아서 올려
                      3D로 만들어요. 이 화면을 닫아도 모은 프레임은 기기에 남아 있어 다시 열면 이어서 할 수 있어요.
                    </Text>
                    <PressableScale onPress={closeLater} style={styles.ghostBtn} haptic="light">
                      <Text style={styles.ghostBtnText}>잠시 닫기 (나중에 이어하기)</Text>
                    </PressableScale>
                  </>
                ) : phase === 'uploading' ? (
                  <>
                    <ActivityIndicator color={colors.limeInk} />
                    <Text style={styles.processTitle}>사진 올리는 중…</Text>
                    <Text style={styles.processText}>
                      {stopResult?.count ?? 0}장을 3D 복원 서버로 보내고 있어요. 잠시만 기다려 주세요.
                    </Text>
                  </>
                ) : (
                  <>
                    <ActivityIndicator color={colors.limeInk} />
                    <Text style={styles.processTitle}>3D 공간으로 만드는 중…</Text>
                    <Text style={styles.processText}>{job ? splatStatusText(job) : '차례를 기다리는 중…'}</Text>
                    <View style={styles.progressBar}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${Math.max(4, Math.round((job?.progress ?? 0) * 100))}%` },
                        ]}
                      />
                    </View>
                    <Text style={styles.processNote}>
                      걸으며 찍은 사진으로 카메라 위치와 3D를 계산해요. 보통 2~4분, 길게는 10분까지 걸려요. 이 화면을
                      닫아도 괜찮아요 — 다시 열면 이어서 볼 수 있어요.
                    </Text>
                    <PressableScale onPress={closeLater} style={styles.ghostBtn} haptic="light">
                      <Text style={styles.ghostBtnText}>잠시 닫기 (나중에 이어하기)</Text>
                    </PressableScale>
                  </>
                )}
              </View>
            </SafeAreaView>
          </View>
        ) : null}

        {/* 마지막 스캔 확인 중 */}
        {restoring ? (
          <View style={styles.cover}>
            <SafeAreaView style={styles.coverInner} edges={['top', 'bottom']}>
              <ActivityIndicator color={colors.limeInk} />
              <Text style={styles.processText}>지난 스캔을 확인하고 있어요…</Text>
            </SafeAreaView>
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
    root: { flex: 1, backgroundColor: '#0E0F10' },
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
    hintBannerGuide: { borderColor: 'rgba(255,226,74,0.55)', backgroundColor: 'rgba(14,15,16,0.88)' },
    cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(14,15,16,0.96)' },
    coverInner: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: sp.lg,
      gap: 12,
    },
    // ── '모은 프레임' 확인 화면 (디자인 시안 2026-12-27) ──
    confirmRoot: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#111214' },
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
      backgroundColor: '#1B1D20',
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
      borderRadius: 14,
      backgroundColor: colors.lime,
    },
    confirmPrimaryText: { fontSize: 19, fontWeight: '800', color: colors.onLime },
    confirmGhost: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      paddingHorizontal: 12,
      borderRadius: 14,
      backgroundColor: '#15171A',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    confirmGhostText: { fontSize: 16.5, fontWeight: '800', color: '#FFFFFF' },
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
