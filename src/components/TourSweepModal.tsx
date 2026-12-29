import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { Accelerometer } from 'expo-sensors';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';

import { PressableScale } from '@/components/PressableScale';
import { LEVEL_SENSOR_INTERVAL_MS, levelFromAccel, type LevelReading } from '@/domain/laserLevel';
import {
  SWEEP_HOLD_INTERVAL_MS,
  SWEEP_JPEG_QUALITY,
  SWEEP_MAX_EDGE,
  SWEEP_MAX_FRAMES,
  SWEEP_MIN_MOVE_METERS,
  SWEEP_STITCH_TIMEOUT_MS,
  advanceSweepTurn,
  emptySweepTurn,
  sweepTurnDeg,
  sweepTurnDone,
  sweepTurnHint,
  sweepTurnProgress,
  type SweepRawPose,
  type SweepTurnState,
} from '@/domain/tourSweep';
import {
  cleanupSweepTempFiles,
  deleteSweepTempFile,
  fallbackSweepPick,
  parseSweepDataUrl,
  prepareSweepJob,
  writeSweepPanoFile,
  type SweepStopLike,
} from '@/utils/sweepStitch';
import {
  getWalkCaptureView,
  isWalkNativeAvailable,
  type WalkCaptureRef,
  type WalkGuideEvent,
  type WalkProgressEvent,
  type WalkStatusEvent,
} from '../../modules/laim-walk';

// react-native-webview 의 플랫폼별 props 타입 충돌(never 로 좁혀짐)을 피하려고 넓은 타입으로 받는다
const WebView = RNWebView as unknown as React.ComponentType<any>;

/**
 * TourSweepModal — 360° 로드뷰 투어 「한 바퀴 돌며 찍기」
 *
 *  「촬영 시작」 한 번 → 제자리에서 한 바퀴 돌면(걷기 3D 스캔의 LaimWalk AR 캡처가 15° 마다 프레임을 모은다 ·
 *  빌드 23 바이너리에 이미 있음 · 새 네이티브 모듈 없음) → 멈추면 자동으로 프레임을 원통 투영으로 이어 붙여
 *  하나의 360° 파노라마 JPEG(3600×~544 · 가로 360° · 세로는 카메라 화각)로 저장한다.
 *
 *  · 회전각: onGuide.yaw(10Hz) 를 advanceSweepTurn 으로 누적 → 370° 에 닿으면 자동으로 촬영을 끝낸다
 *  · 이어 붙이기: WebView 안 <canvas> 스크립트(src/domain/tourSweep.ts SWEEP_STITCH_SCRIPT) —
 *    프레임을 방위·초점거리로 원통 투영하고 경계는 겹쳐 섞고 밝기를 맞춘다. GPU·서버·유료 API 없음.
 *  · 실패하면(프레임 부족 · 빈 곳 · 이어 붙이기 오류) 「한 장 사진으로 저장」으로 되돌린다 — 시작 방향에 가장 가까운 프레임 한 장.
 *  · AR 월드 트래킹이 없는 기기(시뮬레이터 등)에서는 360° 촬영을 안내하고 닫게 한다 (일반 사진 버튼은 그대로 있음).
 */

const LIME = '#C8FF3E';
const ON_LIME = '#0E0F10';

type Phase = 'ready' | 'turning' | 'stopping' | 'stitching' | 'error';

export type TourSweepPick = { uri: string; width?: number; height?: number };
export type TourSweepMeta = { sweep: boolean; frames: number };

type Props = {
  /** 지점 이름 — 제목에 보여 준다 */
  spotName: string;
  onClose: () => void;
  /** 결과 사진을 투어에 추가한다 (부모가 addSpotToStore 호출). 끝나면 모달은 닫힌다 */
  onDone: (pick: TourSweepPick, meta: TourSweepMeta) => Promise<void> | void;
};

const AR_UNAVAILABLE_TEXT =
  '이 기기에서는 360° 회전 촬영(AR 추적)을 쓸 수 없어요. 사진 한 장으로 찍어 주세요.';

function haptic(kind: 'tick' | 'success' | 'warn') {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'success') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    else if (kind === 'warn') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    else void Haptics.selectionAsync().catch(() => {});
  } catch {
    /* 무시 */
  }
}

export function TourSweepModal({ spotName, onClose, onDone }: Props) {
  useKeepAwake();
  const CaptureView = useMemo(() => (isWalkNativeAvailable() ? getWalkCaptureView() : null), []);
  const captureRef = useRef<WalkCaptureRef>(null);

  const [phase, setPhaseState] = useState<Phase>('ready');
  const phaseRef = useRef<Phase>('ready');
  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const [mode, setMode] = useState<'ar' | 'camera' | null>(null);
  const modeRef = useRef<'ar' | 'camera' | null>(null);
  const applyMode = useCallback((m: 'ar' | 'camera' | null) => {
    modeRef.current = m;
    setMode(m);
  }, []);

  const [turn, setTurn] = useState<SweepTurnState>(emptySweepTurn);
  const turnRef = useRef<SweepTurnState>(emptySweepTurn());
  const [frameCount, setFrameCount] = useState(0);
  const [level, setLevel] = useState<LevelReading | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [poses, setPoses] = useState<SweepRawPose[]>([]);

  // 이어 붙이기 (WebView)
  const [html, setHtml] = useState<string | null>(null);
  const [jobDims, setJobDims] = useState<{ width: number; height: number; frames: number } | null>(null);
  const [stitchNote, setStitchNote] = useState<string | null>(null);
  const [webStarted, setWebStarted] = useState(false);

  const stopRequestedRef = useRef(false);
  const finishTurnRef = useRef<() => void>(() => {});
  const stopResultRef = useRef<SweepStopLike | null>(null);
  const posesRef = useRef<SweepRawPose[]>([]);
  const jobDimsRef = useRef<{ width: number; height: number; frames: number } | null>(null);
  const finishedRef = useRef(false);
  const savingRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDoneRef = useRef(onDone);
  const onCloseRef = useRef(onClose);
  onDoneRef.current = onDone;
  onCloseRef.current = onClose;

  const clearStitchTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  // 쓸데없이 남은 지난 스윕 임시 파일 정리 (문서 폴더 보관본은 그대로)
  useEffect(() => {
    cleanupSweepTempFiles();
  }, []);

  // 휴대폰 수평(기울기) 안내 — 프레임마다 수평이 흔들리면 이음매가 삐뚤어지므로 세워서 돌도록 돕는다
  useEffect(() => {
    if (phase !== 'ready' && phase !== 'turning') return;
    let alive = true;
    let sub: { remove: () => void } | null = null;
    try {
      Accelerometer.setUpdateInterval(LEVEL_SENSOR_INTERVAL_MS);
      sub = Accelerometer.addListener((s: { x: number; y: number; z: number }) => {
        if (!alive) return;
        setLevel(levelFromAccel({ x: s.x, y: s.y, z: s.z }, 'horizontal'));
      });
    } catch {
      /* 센서를 못 쓰면 수평 안내만 생략 */
    }
    return () => {
      alive = false;
      try {
        sub?.remove();
      } catch {
        /* 무시 */
      }
    };
  }, [phase]);

  /* ───────── 네이티브 이벤트 ───────── */

  const onNativeStatus = useCallback(
    (e: { nativeEvent: WalkStatusEvent }) => {
      const s = e.nativeEvent;
      if (!s) return;
      if (s.state === 'running') {
        applyMode(s.mode === 'camera' ? 'camera' : 'ar');
      } else if (s.state === 'fallback') {
        applyMode('camera');
      } else if (s.state === 'denied') {
        setErrorText(s.message || '카메라 권한이 필요해요. 설정에서 카메라를 허용해 주세요.');
        setPoses([]);
        setPhase('error');
      } else if (s.state === 'failed') {
        setErrorText('카메라를 열지 못했어요. 잠시 후 다시 시도해 주세요.');
        setPoses([]);
        setPhase('error');
      }
    },
    [applyMode, setPhase],
  );

  const onNativeWalk = useCallback(
    (e: { nativeEvent: WalkProgressEvent }) => {
      const p = e.nativeEvent;
      if (!p) return;
      if (typeof p.count === 'number') setFrameCount(p.count);
      if (p.state === 'full' && phaseRef.current === 'turning' && !stopRequestedRef.current) {
        stopRequestedRef.current = true;
        finishTurnRef.current();
      }
    },
    [],
  );

  const onNativeGuide = useCallback(
    (e: { nativeEvent: WalkGuideEvent }) => {
      const g = e.nativeEvent;
      if (!g || phaseRef.current !== 'turning') return;
      if (g.ar === false) return; // AR 추적이 꺼진 폴백(카메라 단독)에서는 방위가 없다
      const next = advanceSweepTurn(turnRef.current, Number(g.yaw));
      turnRef.current = next;
      setTurn(next);
      if (sweepTurnDone(next) && !stopRequestedRef.current) {
        stopRequestedRef.current = true;
        haptic('success');
        finishTurnRef.current();
      }
    },
    [],
  );

  /* ───────── 촬영 시작 · 끝 ───────── */

  const startTurn = useCallback(async () => {
    const ref = captureRef.current;
    if (!ref) {
      setErrorText('카메라가 아직 준비되지 않았어요. 잠시 후 다시 눌러 주세요.');
      return;
    }
    haptic('tick');
    setErrorText(null);
    setPoses([]);
    try {
      const res = await ref.startWalk(
        SWEEP_MAX_FRAMES,
        SWEEP_HOLD_INTERVAL_MS,
        SWEEP_MIN_MOVE_METERS,
        SWEEP_MAX_EDGE,
        SWEEP_JPEG_QUALITY,
      );
      if (!res?.ok) {
        setErrorText('카메라가 아직 준비되지 않았어요. 잠시 후 다시 눌러 주세요.');
        return;
      }
      if ((res.mode ?? modeRef.current) === 'camera') {
        // AR 추적이 없는 기기 — 방위를 알 수 없어 360° 로 이어 붙이지 못한다
        setErrorText(AR_UNAVAILABLE_TEXT);
        setPoses([]);
        setPhase('error');
        void ref.stopWalk().catch(() => {});
        return;
      }
      turnRef.current = emptySweepTurn();
      setTurn(turnRef.current);
      stopRequestedRef.current = false;
      stopResultRef.current = null;
      finishedRef.current = false;
      setFrameCount(0);
      setPhase('turning');
    } catch {
      setErrorText('촬영을 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }, [setPhase]);

  const enterError = useCallback(
    (message: string, nextPoses: SweepRawPose[] = []) => {
      clearStitchTimeout();
      posesRef.current = nextPoses;
      setPoses(nextPoses);
      setErrorText(message);
      setHtml(null);
      setPhase('error');
    },
    [clearStitchTimeout, setPhase],
  );

  const completeStitch = useCallback(
    async (dataUrl: string) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      clearStitchTimeout();
      const base64 = parseSweepDataUrl(dataUrl);
      const dims = jobDimsRef.current;
      if (!base64 || !dims) {
        enterError('이어 붙인 그림을 읽지 못했어요. 다시 한 번 돌아 주세요.', posesRef.current);
        return;
      }
      try {
        setStitchNote('파노라마 저장 중…');
        const uri = await writeSweepPanoFile(base64);
        await onDoneRef.current({ uri, width: dims.width, height: dims.height }, { sweep: true, frames: dims.frames });
        deleteSweepTempFile(uri); // 문서 폴더(laim-tours/)로 복사된 뒤라 캐시본은 지운다
        onCloseRef.current();
      } catch {
        enterError('파노라마를 저장하지 못했어요. 다시 한 번 돌아 주세요.', posesRef.current);
      }
    },
    [clearStitchTimeout, enterError],
  );

  const failStitch = useCallback(
    (message: string) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      enterError(message, posesRef.current);
    },
    [enterError],
  );

  const finishTurn = useCallback(async () => {
    const ref = captureRef.current;
    if (!ref) return;
    setPhase('stopping');
    let res: Awaited<ReturnType<WalkCaptureRef['stopWalk']>> | null = null;
    try {
      res = await ref.stopWalk();
    } catch {
      res = null;
    }
    if (!res || !res.ok) {
      setErrorText('촬영을 마무리하지 못했어요. 다시 시도해 주세요.');
      setPoses([]);
      setPhase('error');
      return;
    }
    const stop: SweepStopLike = {
      frames: Array.isArray(res.frames) ? res.frames : [],
      path: res.path || '',
      mode: res.mode,
      count: res.count,
      arFrames: res.arFrames,
    };
    stopResultRef.current = stop;
    if (stop.frames.length === 0) {
      setErrorText('모은 프레임이 없어요. 다시 한 번 천천히 돌아 주세요.');
      setPoses([]);
      setPhase('error');
      return;
    }
    setPhase('stitching');
    setStitchNote(null);
    setWebStarted(false);
    finishedRef.current = false;
    try {
      const job = await prepareSweepJob(stop);
      if (!job.ok) {
        enterError(job.message, job.poses);
        return;
      }
      posesRef.current = job.poses;
      setPoses(job.poses);
      jobDimsRef.current = { width: job.width, height: job.height, frames: job.frameCount };
      setJobDims(jobDimsRef.current);
      setHtml(job.html);
    } catch {
      enterError('프레임을 준비하지 못했어요. 다시 한 번 돌아 주세요.', []);
    }
  }, [enterError, setPhase]);

  // onNativeWalk · onNativeGuide 가 finishTurn 을 부를 수 있게 최신 함수를 ref 로 들고 있는다
  finishTurnRef.current = finishTurn;

  /* ───────── WebView(이어 붙이기) ───────── */

  useEffect(() => {
    if (!html) return;
    clearStitchTimeout();
    timeoutRef.current = setTimeout(() => {
      if (!finishedRef.current) failStitch('이어 붙이는 데 시간이 너무 오래 걸려요. 다시 한 번 돌아 주세요.');
    }, SWEEP_STITCH_TIMEOUT_MS);
    return clearStitchTimeout;
  }, [html, clearStitchTimeout, failStitch]);

  const onWebMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: { type?: string; phase?: string; done?: number; total?: number; dataUrl?: string; message?: string } | null = null;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'started') {
        setWebStarted(true);
        return;
      }
      if (msg.type === 'progress') {
        setWebStarted(true);
        if (msg.phase === 'decode') setStitchNote(`${msg.done ?? 0}/${msg.total ?? 0}장 준비`);
        else if (msg.phase === 'encode') setStitchNote('파노라마로 굽는 중…');
        return;
      }
      if (msg.type === 'done' && typeof msg.dataUrl === 'string') {
        void completeStitch(msg.dataUrl);
        return;
      }
      if (msg.type === 'error') {
        failStitch('이어 붙이지 못했어요. 다시 한 번 돌아 주세요.');
      }
    },
    [completeStitch, failStitch],
  );

  /* ───────── 실패 시 되돌림 · 다시 찍기 · 닫기 ───────── */

  const saveAsSingle = useCallback(async () => {
    if (savingRef.current) return;
    const stop = stopResultRef.current;
    if (!stop) return;
    const pick = fallbackSweepPick(stop, posesRef.current);
    if (!pick) {
      setErrorText('저장할 사진을 찾지 못했어요. 다시 한 번 돌아 주세요.');
      return;
    }
    savingRef.current = true;
    haptic('tick');
    try {
      await onDoneRef.current(pick, { sweep: false, frames: 1 });
      onCloseRef.current();
    } catch {
      setErrorText('사진을 저장하지 못했어요. 다시 한 번 돌아 주세요.');
    } finally {
      savingRef.current = false;
    }
  }, []);

  const retry = useCallback(() => {
    haptic('tick');
    clearStitchTimeout();
    stopRequestedRef.current = false;
    stopResultRef.current = null;
    posesRef.current = [];
    finishedRef.current = false;
    turnRef.current = emptySweepTurn();
    setTurn(turnRef.current);
    setFrameCount(0);
    setErrorText(null);
    setPoses([]);
    setHtml(null);
    setJobDims(null);
    jobDimsRef.current = null;
    setStitchNote(null);
    setWebStarted(false);
    setPhase('ready');
  }, [clearStitchTimeout, setPhase]);

  const cancel = useCallback(() => {
    haptic('tick');
    onCloseRef.current();
  }, []);

  /* ───────── 화면 ───────── */

  if (!CaptureView) {
    return (
      <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={cancel}>
        <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
          <View style={styles.fallbackBox}>
            <Ionicons name="compass-outline" size={32} color={LIME} />
            <Text style={styles.fallbackTitle}>360° 한 바퀴 촬영</Text>
            <Text style={styles.fallbackText}>
              이 기능은 라임 앱 새 빌드에 들어 있어요. 새 빌드를 설치하면 누르고 한 바퀴 도는 것만으로 360° 파노라마를 만들 수 있어요.
            </Text>
            <PressableScale onPress={cancel} style={styles.primaryBtn} haptic="light">
              <Text style={styles.primaryBtnText}>닫기</Text>
            </PressableScale>
          </View>
        </SafeAreaView>
      </Modal>
    );
  }

  const cameraOn = phase === 'ready' || phase === 'turning' || phase === 'stopping';
  const arMissing = mode === 'camera';
  const deg = sweepTurnDeg(turn);
  const frac = sweepTurnProgress(turn);
  const hint = sweepTurnHint(turn);
  const litSegments = Math.round(frac * 12);
  const canFallback = poses.length > 0 && !!stopResultRef.current;

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={cancel}>
      <View style={styles.root}>
        <StatusBar style="light" />
        <CaptureView
          ref={captureRef}
          mode="walk"
          lens="wide"
          zoom={1}
          mesh={false}
          active={cameraOn}
          onStatus={onNativeStatus}
          onWalk={onNativeWalk}
          onGuide={onNativeGuide}
          style={StyleSheet.absoluteFill}
        />

        {/* 위쪽: 제목 · 닫기 */}
        <SafeAreaView style={styles.topWrap} edges={['top']} pointerEvents="box-none">
          <View style={styles.topBar}>
            <PressableScale onPress={cancel} style={styles.iconBtn} haptic="light" accessibilityLabel="닫기">
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </PressableScale>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>
                360° 한 바퀴 촬영
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {spotName} 지점 · 누르고 한 바퀴 돌면 파노라마로 이어 붙여요
              </Text>
            </View>
          </View>
        </SafeAreaView>

        {/* ready: 안내 + 시작 버튼 */}
        {phase === 'ready' ? (
          <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
            <View style={styles.panel}>
              <View style={styles.panelHead}>
                <Ionicons name="sync-circle-outline" size={20} color={LIME} />
                <Text style={styles.panelTitle}>제자리에 서서 휴대폰을 세우고, 천천히 한 바퀴 돌아 주세요</Text>
              </View>
              <Text style={styles.panelLine}>· 「촬영 시작」을 누른 뒤 시작 방향에서 한 바퀴(360°) 도시면 알아서 멈춰요</Text>
              <Text style={styles.panelLine}>· 어느 쪽으로 돌아도 돼요 — 화면의 각도가 360° 가 되면 끝나요</Text>
              <Text style={styles.panelLine}>· 손에 든 채로 제자리에서 돌면 돼요 (걸어 다니지 않아도 돼요)</Text>
              <LevelHint level={level} />
              {arMissing ? <Text style={styles.warnText}>{AR_UNAVAILABLE_TEXT}</Text> : null}
              {errorText && phase === 'ready' ? <Text style={styles.warnText}>{errorText}</Text> : null}
              <PressableScale
                onPress={() => void startTurn()}
                style={[styles.primaryBtn, arMissing && styles.btnDim]}
                haptic="medium"
                disabled={arMissing}
                accessibilityLabel="360도 촬영 시작"
              >
                <Ionicons name="camera" size={20} color={ON_LIME} />
                <Text style={styles.primaryBtnText}>촬영 시작</Text>
              </PressableScale>
              <Text style={styles.panelFoot}>사진 한 장으로 찍으려면 위 닫기를 누르고 「찍기」를 쓰세요</Text>
            </View>
          </SafeAreaView>
        ) : null}

        {/* turning / stopping: 각도 게이지 */}
        {phase === 'turning' || phase === 'stopping' ? (
          <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
            <View style={styles.panel}>
              <View style={styles.degRow}>
                <Text style={styles.degText}>{Math.round(deg)}°</Text>
                <Text style={styles.degTotal}>/ 360°</Text>
                <View style={{ flex: 1 }} />
                <View style={styles.countChip}>
                  <Ionicons name="images-outline" size={13} color={LIME} />
                  <Text style={styles.countText}>프레임 {frameCount}장</Text>
                </View>
              </View>
              <View style={styles.segRow}>
                {Array.from({ length: 12 }).map((_, k) => (
                  <View key={k} style={[styles.seg, k < litSegments && styles.segOn]} />
                ))}
              </View>
              <Text style={styles.turnHint}>{hint}</Text>
              <LevelHint level={level} />
            </View>
          </SafeAreaView>
        ) : null}

        {/* stitching: 이어 붙이는 중 */}
        {phase === 'stitching' ? (
          <View style={styles.cover}>
            <ActivityIndicator size="large" color={LIME} />
            <Text style={styles.coverTitle}>360° 파노라마로 이어 붙이는 중…</Text>
            <Text style={styles.coverSub}>
              {jobDims ? `프레임 ${jobDims.frames}장을 한 장으로 잇고 있어요` : '프레임을 준비하고 있어요'}
            </Text>
            <Text style={styles.coverNote}>{stitchNote ?? (webStarted ? '조금만 기다려 주세요' : '잠시만요…')}</Text>
            {/* 이어 붙이기 스크립트가 도는 WebView — 결과는 onMessage 로 받는다 */}
            {html ? (
              <View style={styles.webWrap} pointerEvents="none">
                <WebView
                  source={{ html }}
                  originWhitelist={['*']}
                  javaScriptEnabled
                  domStorageEnabled={false}
                  onMessage={onWebMessage}
                  onError={() => failStitch('이어 붙이지 못했어요. 다시 한 번 돌아 주세요.')}
                  style={styles.web}
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {/* error: 실패 안내 + 되돌림 */}
        {phase === 'error' ? (
          <View style={styles.cover}>
            <Ionicons name="alert-circle-outline" size={40} color="#FF8072" />
            <Text style={styles.coverTitle}>360° 파노라마를 만들지 못했어요</Text>
            <Text style={styles.coverSub}>{errorText ?? '다시 한 번 시도해 주세요.'}</Text>
            <View style={styles.errorBtns}>
              {canFallback ? (
                <PressableScale onPress={() => void saveAsSingle()} style={styles.primaryBtn} haptic="medium">
                  <Ionicons name="image-outline" size={18} color={ON_LIME} />
                  <Text style={styles.primaryBtnText}>한 장 사진으로 저장</Text>
                </PressableScale>
              ) : null}
              <PressableScale onPress={retry} style={styles.ghostBtn} haptic="light">
                <Ionicons name="refresh" size={17} color="#FFFFFF" />
                <Text style={styles.ghostBtnText}>다시 찍기</Text>
              </PressableScale>
              <PressableScale onPress={cancel} style={styles.ghostBtn} haptic="light">
                <Text style={styles.ghostBtnText}>닫기</Text>
              </PressableScale>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

/** 휴대폰 수평 안내 — 공 하나가 가운데에 오면 프레임 수평이 고르다 */
function LevelHint({ level }: { level: LevelReading | null }) {
  const ok = !!level && level.valid && !level.flat && Math.abs(level.roll) <= 6 && Math.abs(level.pitch) <= 9;
  const rx = level && level.valid ? Math.max(-1, Math.min(1, level.roll / 25)) : 0;
  const ry = level && level.valid ? Math.max(-1, Math.min(1, level.pitch / 25)) : 0;
  return (
    <View style={styles.levelRow}>
      <View style={[styles.levelCircle, ok && styles.levelCircleOn]}>
        <View style={styles.levelCrossH} />
        <View style={styles.levelCrossV} />
        <View style={[styles.levelDot, ok && styles.levelDotOn, { transform: [{ translateX: rx * 13 }, { translateY: -ry * 13 }] }]} />
      </View>
      <Text style={[styles.levelText, ok && styles.levelTextOn]}>
        {ok ? '수평 좋아요 — 그대로 천천히 돌아 주세요' : '휴대폰을 세로로 세워 수평에 맞춰 주세요'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  topWrap: { position: 'absolute', top: 0, left: 0, right: 0 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 8 },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  title: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  subtitle: { color: 'rgba(255,255,255,0.78)', fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingBottom: 10 },
  panel: {
    padding: 16,
    borderRadius: 22,
    backgroundColor: 'rgba(14,15,16,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.4)',
    gap: 8,
  },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  panelTitle: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '800', flex: 1, lineHeight: 21 },
  panelLine: { color: '#D9DDE1', fontSize: 13, fontWeight: '600', lineHeight: 19 },
  panelFoot: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 2 },
  warnText: { color: '#FFB4A8', fontSize: 13, fontWeight: '700', lineHeight: 19 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 52,
    marginTop: 4,
    borderRadius: 16,
    backgroundColor: LIME,
    paddingHorizontal: 18,
  },
  primaryBtnText: { color: ON_LIME, fontSize: 16.5, fontWeight: '800' },
  btnDim: { opacity: 0.45 },
  degRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 5 },
  degText: { color: LIME, fontSize: 40, fontWeight: '900', lineHeight: 44 },
  degTotal: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '800', marginBottom: 6 },
  countChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(200,255,62,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.45)',
    marginBottom: 6,
  },
  countText: { color: LIME, fontSize: 12.5, fontWeight: '800' },
  segRow: { flexDirection: 'row', gap: 5 },
  seg: { flex: 1, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.16)' },
  segOn: { backgroundColor: LIME },
  turnHint: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', lineHeight: 21, marginTop: 2 },
  levelRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 2 },
  levelCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelCircleOn: { borderColor: LIME },
  levelCrossH: { position: 'absolute', width: 18, height: 1, backgroundColor: 'rgba(255,255,255,0.25)' },
  levelCrossV: { position: 'absolute', width: 1, height: 18, backgroundColor: 'rgba(255,255,255,0.25)' },
  levelDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: '#FF8072' },
  levelDotOn: { backgroundColor: LIME },
  levelText: { flex: 1, color: '#C9CED4', fontSize: 12.5, fontWeight: '700' },
  levelTextOn: { color: LIME },
  cover: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(8,9,10,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 10,
  },
  coverTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', textAlign: 'center', marginTop: 4 },
  coverSub: { color: '#C9CED4', fontSize: 14, fontWeight: '600', textAlign: 'center', lineHeight: 20 },
  coverNote: { color: LIME, fontSize: 13.5, fontWeight: '800' },
  errorBtns: { alignSelf: 'stretch', gap: 10, marginTop: 14 },
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    paddingHorizontal: 16,
  },
  ghostBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  webWrap: { position: 'absolute', width: 220, height: 140, bottom: 0, left: 0, opacity: 0.02 },
  web: { width: 220, height: 140, backgroundColor: 'transparent' },
  fallbackBox: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 12, backgroundColor: '#0E0F10' },
  fallbackTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '800' },
  fallbackText: { color: '#C9CED4', fontSize: 14, fontWeight: '600', textAlign: 'center', lineHeight: 21 },
});
