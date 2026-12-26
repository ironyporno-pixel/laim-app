import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { SplatViewerModal } from '@/components/SplatViewerModal';
import type { RoomPlanSummary } from '@/domain/roomplan';
import {
  WALK_MIN_FRAMES,
  WALK_PRESETS,
  WALK_QUALITY_KEYS,
  buildViewerDims,
  formatElapsed,
  formatWalkDistance,
  splatErrorText,
  splatStatusText,
  walkHintText,
  type SplatJobStatus,
  type SplatQuality,
  type ViewerDim,
} from '@/domain/walkScan';
import { SplatClientError, fetchSplatJob, fetchSplatReady, uploadWalkFrames } from '@/utils/splatApi';
import {
  getWalkCaptureView,
  isArWorldTrackingSupported,
  isWalkNativeAvailable,
  type WalkCaptureRef,
  type WalkProgressEvent,
  type WalkStatusEvent,
  type WalkStopResult,
} from '../../modules/laim-walk';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';

/**
 * WalkScanModal — 걸으며 3D 스캔 (빌드 21+ 네이티브 LaimWalk 모듈)
 *
 *  1) 카메라 프리뷰에서 [스캔 시작] → 걷는 동안 ARKit(LaimWalk) 이 프레임을 알아서 모은다
 *     (문·계단을 지나도 계속 — ARKit 이 안 되면 카메라 단독 캡처로 자동 폴백)
 *  2) [스캔 끝내기] → 모은 프레임을 laim.co.kr/api/splat/jobs 로 올려 Modal GPU 3D 복원 시작
 *  3) 상태 폴링 → 완성되면 SplatViewerModal(WebView · WebGL2 가우시안 뷰어)로 "걸어 들어가듯" 보여 준다
 *
 *  ⚠️ 이 파일은 네이티브 모듈이 없는 빌드(빌드 20 이하)에서 OTA 로 내려가도 크래시하지 않는다.
 *     (getWalkCaptureView() 가 null 이면 "새 빌드에서 열려요" 안내만 보여 준다)
 */

type Phase = 'camera' | 'capturing' | 'stopping' | 'confirm' | 'uploading' | 'processing' | 'viewer' | 'error';

const POLL_INTERVAL_MS = 3000;
const POLL_MAX_MS = 25 * 60 * 1000;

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
  const [stopResult, setStopResult] = useState<WalkStopResult | null>(null);
  const [splatReady, setSplatReady] = useState<boolean | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<SplatJobStatus | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const arSupported = useMemo(() => isArWorldTrackingSupported(), []);
  const nativeAvailable = useMemo(() => isWalkNativeAvailable(), []);
  const preset = WALK_PRESETS[quality];
  const dims = useMemo<ViewerDim[]>(() => buildViewerDims(roomSummary), [roomSummary]);

  // 서버 준비 여부 미리 확인 (SPLAT_API_TOKEN 이 아직 없으면 503 대신 configured:false)
  useEffect(() => {
    let alive = true;
    fetchSplatReady().then((ok) => {
      if (alive) setSplatReady(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  const onNativeStatus = useCallback((e: { nativeEvent: WalkStatusEvent }) => {
    setStatus(e.nativeEvent);
  }, []);

  const onNativeWalk = useCallback((e: { nativeEvent: WalkProgressEvent }) => {
    setProgress(e.nativeEvent);
  }, []);

  const startScan = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref) {
      setErrorText('카메라가 아직 준비되지 않았어요. 잠시 후 다시 눌러 주세요.');
      return;
    }
    try {
      const res = await ref.startWalk(
        preset.maxFrames,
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
        maxFrames: preset.maxFrames,
        distance: 0,
        elapsed: 0,
        speed: 0,
        hint: 'ok',
        tracking: 'unknown',
        mode: res.mode ?? 'ar',
      });
      setErrorText(null);
      setPhase('capturing');
    } catch {
      setErrorText('스캔을 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }, [preset]);

  const finishScan = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref) return;
    setPhase('stopping');
    try {
      const res = await ref.stopWalk();
      setStopResult(res);
      setPhase('confirm');
    } catch {
      setErrorText('스캔을 마무리하지 못했어요. 다시 시도해 주세요.');
      setPhase('error');
    }
  }, []);

  // 프레임이 가득 차면 알아서 마무리
  useEffect(() => {
    if (phase === 'capturing' && progress?.state === 'full') {
      finishScan();
    }
  }, [phase, progress?.state, finishScan]);

  const retake = useCallback(() => {
    setStopResult(null);
    setJobId(null);
    setJob(null);
    setProgress(null);
    setErrorText(null);
    setStatus(null);
    setPhase('camera');
  }, []);

  const makeSplat = useCallback(async () => {
    if (!stopResult || stopResult.count < WALK_MIN_FRAMES) return;
    setErrorText(null);
    setPhase('uploading');
    try {
      const id = await uploadWalkFrames(stopResult.frames, quality);
      setJobId(id);
      setJob(null);
      setPhase('processing');
    } catch (err) {
      const msg = err instanceof SplatClientError ? err.message : splatErrorText(0, 'unknown');
      setErrorText(msg);
      setPhase('error');
    }
  }, [stopResult, quality]);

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
        // 잡이 사라졌으면(404) 바로 멈추고, 일시적 네트워크 오류는 계속 확인한다
        if (err instanceof SplatClientError && (err.status === 404 || err.code === 'not_found')) {
          setErrorText(err.message);
          setPhase('error');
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
  }, [phase, jobId]);

  /* ── 뷰어 ── */
  if (phase === 'viewer' && jobId) {
    return (
      <SplatViewerModal
        visible
        jobId={jobId}
        dims={dims}
        onClose={onClose}
        onRetake={retake}
        onGoCalc={
          onGoCalc
            ? () => {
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
  const tooFew = count < WALK_MIN_FRAMES;
  const busy = phase === 'uploading' || phase === 'processing' || phase === 'stopping';

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <StatusBar style="light" />
        <CaptureView
          ref={viewRef}
          active={showCamera}
          mode="walk"
          onStatus={onNativeStatus}
          onWalk={onNativeWalk}
          style={StyleSheet.absoluteFill}
        />

        {/* 상단 헤더 */}
        <SafeAreaView style={styles.topWrap} edges={['top']} pointerEvents="box-none">
          <View style={styles.topBar}>
            <PressableScale onPress={onClose} style={styles.iconBtn} haptic="light">
              <Ionicons name="close" size={22} color="#fff" />
            </PressableScale>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>걸으며 3D 스캔</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                걸어 다니면 카메라가 프레임을 알아서 모아요
              </Text>
            </View>
          </View>
        </SafeAreaView>

        {/* 1) 시작 전 */}
        {phase === 'camera' ? (
          <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
            <View style={styles.sheet}>
              {!arSupported ? (
                <Text style={styles.note}>
                  이 기기는 AR 추적 대신 카메라로만 프레임을 모아요. (3D 품질은 조금 낮을 수 있어요)
                </Text>
              ) : null}
              <Text style={styles.sheetTitle}>시작 지점에 서서 [스캔 시작]</Text>
              <Text style={styles.sheetText}>
                현관이나 시작 지점에서 시작해 문을 지나 계단까지 천천히 걸어 다니세요. 멈출 필요 없이 걷는 동안
                프레임이 자동으로 모여요.
              </Text>
              <Text style={styles.label}>화질 (모으는 프레임 수)</Text>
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
                    {progress?.count ?? 0}
                    <Text style={styles.statOf}> / {preset.maxFrames}</Text>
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
              <View style={styles.hintBanner}>
                <Ionicons
                  name={progress?.hint === 'limited' ? 'warning-outline' : 'compass-outline'}
                  size={17}
                  color={colors.limeInk}
                />
                <Text style={styles.hintText}>{walkHintText(progress?.hint)}</Text>
              </View>
            </SafeAreaView>
            <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
              <PressableScale onPress={finishScan} style={styles.stopBtn} haptic="medium">
                <Ionicons name="stop-circle-outline" size={20} color={colors.onLime} />
                <Text style={styles.primaryBtnText}>스캔 끝내기</Text>
              </PressableScale>
            </SafeAreaView>
          </>
        ) : null}

        {/* 3) 모은 프레임 확인 */}
        {phase === 'confirm' && stopResult ? (
          <View style={styles.cover}>
            <SafeAreaView style={styles.coverInner} edges={['top', 'bottom']}>
              <Text style={styles.coverTitle}>모은 프레임</Text>
              <View style={styles.coverStats}>
                <View style={styles.coverStat}>
                  <Text style={styles.coverVal}>{count}장</Text>
                  <Text style={styles.coverLabel}>프레임</Text>
                </View>
                <View style={styles.coverStat}>
                  <Text style={styles.coverVal}>{formatElapsed(stopResult.elapsed)}</Text>
                  <Text style={styles.coverLabel}>걸은 시간</Text>
                </View>
                <View style={styles.coverStat}>
                  <Text style={styles.coverVal}>{formatWalkDistance(stopResult.distance)}</Text>
                  <Text style={styles.coverLabel}>걸은 거리</Text>
                </View>
              </View>
              <Text style={styles.coverSub}>
                {stopResult.mode === 'ar'
                  ? 'AR 카메라로 카메라 위치와 함께 모았어요.'
                  : '카메라 모드로 모았어요 (기기에서 AR 추적을 못 쓸 때).'}
                {stopResult.worldMap ? ' · 공간 지도(ARWorldMap)도 저장했어요.' : ''}
              </Text>

              {tooFew ? (
                <View style={styles.warnBox}>
                  <Ionicons name="alert-circle-outline" size={17} color={colors.gold} />
                  <Text style={styles.warnText}>
                    프레임이 {WALK_MIN_FRAMES}장보다 적어요. 공간 전체가 나오도록 조금 더 길게 걸어 주세요.
                  </Text>
                </View>
              ) : null}

              {splatReady === false ? (
                <View style={styles.warnBox}>
                  <Ionicons name="cloud-offline-outline" size={17} color={colors.gold} />
                  <Text style={styles.warnText}>
                    3D 복원 서버가 아직 준비 중이에요. 모은 프레임은 이 기기에 저장돼 있고, 서버가 켜지면 그때 다시 찍어
                     올릴 수 있어요.
                  </Text>
                </View>
              ) : null}

              {errorText ? <Text style={styles.errorInline}>{errorText}</Text> : null}

              <PressableScale
                onPress={makeSplat}
                style={[styles.primaryBtn, (tooFew || splatReady === false) && styles.primaryBtnOff]}
                haptic="medium"
                disabled={tooFew || splatReady === false}
              >
                <Ionicons name="cube-outline" size={19} color={colors.onLime} />
                <Text style={styles.primaryBtnText}>3D로 만들기</Text>
              </PressableScale>
              <View style={styles.btnRow}>
                <PressableScale onPress={retake} style={styles.ghostBtn} haptic="light">
                  <Text style={styles.ghostBtnText}>다시 찍기</Text>
                </PressableScale>
                <PressableScale onPress={onClose} style={styles.ghostBtn} haptic="light">
                  <Text style={styles.ghostBtnText}>닫기</Text>
                </PressableScale>
              </View>
            </SafeAreaView>
          </View>
        ) : null}

        {/* 4) 업로드 · 변환 · 오류 */}
        {(phase === 'uploading' || phase === 'processing' || phase === 'error') && busy !== undefined ? (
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
                        <PressableScale onPress={() => setPhase('confirm')} style={styles.ghostBtn} haptic="light">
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
                      닫으면 결과를 이어서 볼 수 없으니 잠시만 기다려 주세요.
                    </Text>
                  </>
                )}
              </View>
            </SafeAreaView>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export default WalkScanModal;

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
    cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(14,15,16,0.96)' },
    coverInner: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: sp.lg,
      gap: 12,
    },
    coverTitle: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
    coverStats: { flexDirection: 'row', gap: 8, alignSelf: 'stretch' },
    coverStat: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.06)',
    },
    coverVal: { fontSize: 20, fontWeight: '800', color: colors.limeInk },
    coverLabel: { fontSize: 11.5, fontWeight: '600', color: 'rgba(255,255,255,0.62)', marginTop: 1 },
    coverSub: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: 'rgba(255,255,255,0.78)', textAlign: 'center' },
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
  }),
);
