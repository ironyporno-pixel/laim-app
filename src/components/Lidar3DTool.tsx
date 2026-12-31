import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OnDevice3dResultCard } from '@/components/OnDevice3dResultCard';
import { OnDevice3DViewerModal, type Viewer3dTarget } from '@/components/OnDevice3DViewerModal';
import { PressableScale } from '@/components/PressableScale';
import { Saved3dList } from '@/components/Saved3dList';
import { ToolGuideSheet, useToolGuide } from '@/components/ToolGuideSheet';
import { WalkScanModal } from '@/components/WalkScanModal';
import {
  WALK_MAX_FRAMES,
  WALK_MIN_FRAMES,
  WALK_ONDEVICE_3D_MAX_SECONDS,
  WALK_PRESETS,
  formatElapsed,
  formatOnDevice3dSeconds,
  onDevice3dSummary,
  walkCaptureBannerText,
  walkCaptureWarning,
  walkOnDevice3dErrorText,
} from '@/domain/walkScan';
import type { Saved3dScan } from '@/domain/lidar3dSaved';
import { deleteSaved3dScan, loadSaved3dScans } from '@/domain/lidar3dSavedStorage';
import {
  bakeWalkScan3D,
  getWalkCameraCapabilities,
  getWalkCaptureView,
  isOnDevice3dAvailable,
  isLidar3dDeviceSupported,
  isWalkNativeAvailable,
  type BakeWalkScan3DResult,
  type WalkCaptureRef,
  type WalkProgressEvent,
  type WalkStatusEvent,
  type WalkStopResult,
} from '../../modules/laim-walk';
import { useApp } from '@/store/AppStore';
import { colors, radius, sp } from '@/theme/tokens';

/**
 * Lidar3DTool — 「3D 라이다」 도구 (빌드 28 · 온디바이스 3D M3 · 빌드 30: 3D 뷰어·저장 목록)
 *
 *  · 걷기 스캔 카메라(ARKit 1× 표준 + LiDAR 메시 저장)로 방을 걸으며 프레임·메시를 모으고,
 *    [3D로 만들기] 를 누르면 **폰 안에서**(WalkOnDevice3D.swift · 서버 0원) LiDAR 메시 + 사진 텍스처 → 텍스처 USDZ 를 만든다.
 *  · 결과는 OnDevice3dResultCard — [3D로 보기](앱 안 SceneKit 뷰어 · AR 아님) · [AR로 보기](AR Quick Look) · [링크 공유].
 *  · 빌드 30: 「3D로 보기」 뷰어에서 [저장] → 「내 현장」(현장 노트 sites) 체크(또는 새 현장 이름) → 기기 문서 폴더
 *    `laim-3d-saved/` 에 USDZ 사본·썸네일·요약을 남기고, 이 화면 아래쪽 「저장된 3D」 목록에 쌓인다(다시 누르면 뷰어로).
 *  · GPU(SaladCloud) 업로드는 어디에서도 하지 않는다 (WALK_GPU_3D_ENABLED = false).
 *  · LiDAR 없는 기기: “이 기기는 사진 모드로 스캔돼요” 안내 + 기존 걷기 스캔(360° 로드뷰)으로 이어 준다.
 *  · 처음 안내·? 설명서는 도구 공통 ToolGuideSheet(useToolGuide) — 다른 도구와 같은 톤.
 */

type Phase = 'camera' | 'capturing' | 'stopping' | 'confirm' | 'baking' | 'done';

const CAPTURE_PRESET = WALK_PRESETS.standard;
/** topBar 높이 — 아이콘 버튼 42 + 위아래 여백 8×2 = 58. 결과 패널은 이 높이 + 여백(8) 아래에서 시작한다 */
const TOP_BAR_HEIGHT = 58;
const PANEL_TOP_GAP = 8;

export function Lidar3DTool({ onClose }: { onClose: () => void }) {
  useKeepAwake();
  const router = useRouter();
  const guide = useToolGuide('lidar3d');
  const { notify } = useApp();
  const { height: winH } = useWindowDimensions();
  const CaptureView = useMemo(() => getWalkCaptureView(), []);
  const viewRef = useRef<WalkCaptureRef>(null);

  const nativeAvailable = useMemo(() => isWalkNativeAvailable(), []);
  const lidarSupported = useMemo(() => isLidar3dDeviceSupported(), []);
  const onDeviceAvailable = useMemo(() => isOnDevice3dAvailable(), []);
  const caps = useMemo(() => getWalkCameraCapabilities(), []);

  const [phase, setPhase] = useState<Phase>('camera');
  const [photoMode, setPhotoMode] = useState(false);
  const [status, setStatus] = useState<WalkStatusEvent | null>(null);
  const [progress, setProgress] = useState<WalkProgressEvent | null>(null);
  const [stopResult, setStopResult] = useState<WalkStopResult | null>(null);
  const [bakeResult, setBakeResult] = useState<BakeWalkScan3DResult | null>(null);
  const [bakeError, setBakeError] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [bakeElapsedMs, setBakeElapsedMs] = useState(0);
  const bakeStartRef = useRef(0);

  /* ── 빌드 30: 저장된 3D 목록(기기 로컬) · 앱 안 3D 뷰어 ── */
  const [savedScans, setSavedScans] = useState<Saved3dScan[]>([]);
  const [viewerTarget, setViewerTarget] = useState<Viewer3dTarget | null>(null);
  /** 방금 만든 결과를 저장했는지 — 결과 카드에 '저장됨' 안내 */
  const [savedFreshId, setSavedFreshId] = useState<string | null>(null);

  const refreshSaved = useCallback(async () => {
    setSavedScans(await loadSaved3dScans());
  }, []);

  useEffect(() => {
    void refreshSaved();
  }, [refreshSaved]);

  const openFreshViewer = useCallback(() => {
    if (!bakeResult?.usdz) return;
    setViewerTarget({
      usdz: bakeResult.usdz,
      fresh: {
        summary: onDevice3dSummary(bakeResult),
        sizeM: bakeResult.sizeM ?? null,
        startPose: bakeResult.startPose ?? null,
        triangles: bakeResult.triangles ?? null,
        vertices: bakeResult.vertices ?? null,
        frames: bakeResult.frames ?? null,
        durationMs: bakeResult.durationMs ?? null,
        bytes: bakeResult.bytes ?? null,
      },
    });
  }, [bakeResult]);

  const openSavedViewer = useCallback((item: Saved3dScan) => {
    setViewerTarget({ usdz: item.usdzUri, saved: item });
  }, []);

  const confirmDeleteSaved = useCallback(
    (item: Saved3dScan) => {
      Alert.alert('저장된 3D를 지울까요?', `「${item.name}」을 이 기기에서 지워요. 현장 노트에 연결한 것도 같이 풀려요.`, [
        { text: '취소', style: 'cancel' },
        {
          text: '지우기',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              await deleteSaved3dScan(item.id);
              notify('저장된 3D를 지웠어요');
              await refreshSaved();
            })();
          },
        },
      ]);
    },
    [notify, refreshSaved],
  );

  const handleViewerSaved = useCallback(
    (item: Saved3dScan) => {
      setSavedFreshId(item.id);
      setViewerTarget((prev) => (prev ? { ...prev, saved: item } : prev));
      void refreshSaved();
    },
    [refreshSaved],
  );

  const handleViewerUpdated = useCallback(
    (item: Saved3dScan) => {
      setViewerTarget((prev) => (prev ? { ...prev, saved: item } : prev));
      void refreshSaved();
    },
    [refreshSaved],
  );

  const showCamera = phase === 'camera' || phase === 'capturing' || phase === 'stopping';

  // 3D 만드는 동안 경과 시간을 0.2초마다 다시 그린다
  useEffect(() => {
    if (phase !== 'baking') return;
    const int = setInterval(() => setBakeElapsedMs(Date.now() - bakeStartRef.current), 200);
    return () => clearInterval(int);
  }, [phase]);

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
        WALK_MAX_FRAMES,
        CAPTURE_PRESET.intervalMs,
        CAPTURE_PRESET.minMoveMeters,
        CAPTURE_PRESET.maxEdge,
        CAPTURE_PRESET.jpegQuality,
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
      setBakeResult(null);
      setBakeError(null);
      setPhase('capturing');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch {
      setErrorText('스캔을 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }, []);

  const finishScan = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref) return;
    setPhase('stopping');
    try {
      const res = await ref.stopWalk();
      setStopResult(res);
      setBakeError(null);
      setBakeResult(null);
      setPhase('confirm');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      setErrorText('스캔을 마무리하지 못했어요. 다시 시도해 주세요.');
      setPhase('camera');
    }
  }, []);

  // 안전 상한(WALK_MAX_FRAMES)에 닿으면 알아서 끝낸다
  useEffect(() => {
    if (phase === 'capturing' && progress?.state === 'full') void finishScan();
  }, [phase, progress?.state, finishScan]);

  const retake = useCallback(() => {
    setStopResult(null);
    setProgress(null);
    setBakeResult(null);
    setBakeError(null);
    setErrorText(null);
    setStatus(null);
    setProgress(null);
    setSavedFreshId(null);
    setPhase('camera');
  }, []);

  /** [3D로 만들기] — 폰 안에서 LiDAR 메시 + 사진 텍스처 → 텍스처 USDZ (서버 0원) */
  const bake = useCallback(async () => {
    if (!stopResult) return;
    if (stopResult.frames.length < WALK_MIN_FRAMES) {
      setErrorText('프레임이 부족해요. 공간 전체가 나오도록 조금 더 길게 걸어 주세요.');
      return;
    }
    setErrorText(null);
    setBakeError(null);
    setBakeResult(null);
    bakeStartRef.current = Date.now();
    setBakeElapsedMs(0);
    setPhase('baking');
    try {
      const res = await bakeWalkScan3D(stopResult.dir, WALK_ONDEVICE_3D_MAX_SECONDS);
      if (res.ok && res.usdz) {
        setBakeResult(res);
        setSavedFreshId(null);
        setPhase('done');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        setBakeError(walkOnDevice3dErrorText(res.reason));
        setPhase('confirm');
      }
    } catch {
      setBakeError(walkOnDevice3dErrorText('failed'));
      setPhase('confirm');
    }
  }, [stopResult]);

  const closeAll = useCallback(() => {
    onClose();
  }, [onClose]);

  // 걷기 스캔(사진 모드 · 360° 로드뷰)을 마친 뒤 → 360° 로드뷰 도구에서 자동 로드뷰를 바로 연다
  const openAutoRoadview = useCallback(() => {
    setPhotoMode(false);
    router.replace({ pathname: '/tool/[id]', params: { id: 'tour', auto: '1' } } as never);
  }, [router]);

  /* ── 도구 공통 가이드 시트 (처음 안내 · ? 설명서) ── */
  const guideSheets = (
    <>
      {guide.firstOpen ? <ToolGuideSheet tool="lidar3d" mode="first" onClose={guide.confirmFirst} /> : null}
      {guide.manualOpen ? <ToolGuideSheet tool="lidar3d" mode="manual" onClose={guide.closeManual} /> : null}
    </>
  );

  if (!nativeAvailable || !CaptureView) {
    return (
      <View style={styles.root}>
        <StatusBar style="light" />
        <SafeAreaView style={styles.centerBox} edges={['top', 'bottom']}>
          <Ionicons name="cube-outline" size={34} color={colors.lime} />
          <Text style={styles.bigTitle}>3D 라이다</Text>
          <Text style={styles.bodyText}>이 도구는 라임 앱 새 빌드(28)에서 열려요. 새 빌드를 설치하면 폰 안에서 바로 3D를 만들어요.</Text>
          <PressableScale onPress={closeAll} style={styles.limeBtn} haptic="medium">
            <Text style={styles.limeBtnText}>닫기</Text>
          </PressableScale>
        </SafeAreaView>
      </View>
    );
  }

  /* ── 빌드 28 이전 바이너리(온디바이스 3D 네이티브 함수 없음) — 사진 모드(걷기 스캔)로 안내 ── */
  if (!onDeviceAvailable) {
    if (photoMode) {
      return <WalkScanModal onClose={() => setPhotoMode(false)} onMakeRoadview={openAutoRoadview} />;
    }
    return (
      <View style={styles.root}>
        <StatusBar style="light" />
        <SafeAreaView style={styles.centerBox} edges={['top', 'bottom']}>
          <View style={styles.bigIcon}>
            <Ionicons name="cube-outline" size={34} color={colors.lime} />
          </View>
          <Text style={styles.bigTitle}>3D 라이다</Text>
          <Text style={styles.bodyText}>
            폰 안에서 3D로 만드는 기능은 새 빌드(28)에서 열려요. 지금은 360° 로드뷰로 스캔하거나 3D 스캔 도구를 쓸 수
            있어요.
          </Text>
          <PressableScale onPress={() => setPhotoMode(true)} style={styles.limeBtn} haptic="medium">
            <Ionicons name="walk-outline" size={18} color={colors.onLime} />
            <Text style={styles.limeBtnText}>360° 로드뷰로 스캔하기</Text>
          </PressableScale>
          <PressableScale onPress={closeAll} style={styles.ghostBtn} haptic="light">
            <Text style={styles.ghostBtnText}>닫기</Text>
          </PressableScale>
        </SafeAreaView>
      </View>
    );
  }

  /* ── LiDAR 없는 기기 — “이 기기는 사진 모드로 스캔돼요” + 기존 걷기 스캔(360° 로드뷰) 대안 ── */
  if (!lidarSupported) {
    if (photoMode) {
      return <WalkScanModal onClose={() => setPhotoMode(false)} onMakeRoadview={openAutoRoadview} />;
    }
    return (
      <View style={styles.root}>
        <StatusBar style="light" />
        <SafeAreaView style={styles.centerBox} edges={['top', 'bottom']}>
          <View style={styles.bigIcon}>
            <Ionicons name="scan-outline" size={34} color={colors.lime} />
          </View>
          <Text style={styles.bigTitle}>이 기기는 사진 모드로 스캔돼요</Text>
          <Text style={styles.bodyText}>
            폰 안에서 3D로 만드는 「3D 라이다」는 LiDAR가 있는 아이폰 프로에서 열려요. 이 기기에서는 사진으로 360° 로드뷰를
            만들거나, 3D 스캔 도구에서 2D 평면도·치수로 정리할 수 있어요.
          </Text>
          <PressableScale onPress={() => setPhotoMode(true)} style={styles.limeBtn} haptic="medium">
            <Ionicons name="walk-outline" size={18} color={colors.onLime} />
            <Text style={styles.limeBtnText}>360° 로드뷰로 스캔하기</Text>
          </PressableScale>
          <PressableScale onPress={closeAll} style={styles.ghostBtn} haptic="light">
            <Text style={styles.ghostBtnText}>닫기</Text>
          </PressableScale>
          {guideSheets}
        </SafeAreaView>
      </View>
    );
  }

  const count = stopResult?.count ?? 0;
  const frameCount = progress?.count ?? 0;
  const tooFew = count < WALK_MIN_FRAMES;
  const captureHint = progress?.hint;
  const captureWarning = walkCaptureWarning(captureHint);
  const captureBanner = walkCaptureBannerText(captureHint);
  const meshSaved = !!stopResult?.mesh;
  const arFrames = stopResult?.arFrames ?? 0;
  const canBake = !tooFew && onDeviceAvailable && meshSaved && arFrames > 0;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {showCamera ? (
        <CaptureView
          ref={viewRef}
          mode="walk"
          lens="wide"
          zoom={1}
          mesh={true}
          active={showCamera}
          onStatus={onNativeStatus}
          onWalk={onNativeWalk}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {/* 상단 헤더 */}
      <SafeAreaView style={styles.topWrap} edges={['top']} pointerEvents="box-none">
        <View style={styles.topBar}>
          <PressableScale onPress={closeAll} style={styles.iconBtn} haptic="light" accessibilityLabel="닫기">
            <Ionicons name="close" size={22} color="#fff" />
          </PressableScale>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>
              3D 라이다
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              폰 안에서 3D로 만들어요 · 서버 요금 0원
            </Text>
          </View>
          <PressableScale onPress={guide.openManual} style={styles.iconBtn} haptic="light" accessibilityLabel="설명서">
            <Ionicons name="help-circle-outline" size={23} color="#fff" />
          </PressableScale>
        </View>
      </SafeAreaView>

      {/* 1) 시작 전 — 아래쪽에 저장된 3D 목록을 같이 보여 준다 (빌드 30) */}
      {phase === 'camera' ? (
        <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
          <View style={[styles.sheet, { maxHeight: Math.max(260, Math.round(winH * 0.62)) }]}>
            <ScrollView
              contentContainerStyle={styles.sheetScroll}
              showsVerticalScrollIndicator={false}
              bounces={false}>
              <Text style={styles.sheetTitle}>시작 지점에 서서 [스캔 시작]</Text>
              <Text style={styles.sheetText}>
                천천히 걸으며 벽·바닥을 화면에 비춰 주세요. 1× 표준 렌즈로 AR 위치와 LiDAR 메시를 함께 모으고, 모은 사진을 메시에
                입혀 폰 안에서 바로 3D(USDZ)로 만들어요. 요금은 없어요.
              </Text>
              {caps.lidarMeshSupported ? null : (
                <Text style={styles.warnText}>이 기기에서는 LiDAR 메시를 저장할 수 없어 3D가 만들어지지 않아요.</Text>
              )}
              {status?.state === 'denied' || status?.state === 'failed' ? (
                <Text style={styles.warnText}>{status.message ?? '카메라를 열지 못했어요.'}</Text>
              ) : null}
              {errorText ? <Text style={styles.warnText}>{errorText}</Text> : null}
              <PressableScale onPress={startScan} style={styles.limeBtn} haptic="medium" accessibilityRole="button" accessibilityLabel="스캔 시작">
                <Ionicons name="walk-outline" size={19} color={colors.onLime} />
                <Text style={styles.limeBtnText}>스캔 시작</Text>
              </PressableScale>
              <Saved3dList items={savedScans} onOpen={openSavedViewer} onDelete={confirmDeleteSaved} />
            </ScrollView>
          </View>
        </SafeAreaView>
      ) : null}

      {/* 2) 걷는 중 */}
      {phase === 'capturing' ? (
        <>
          <SafeAreaView style={styles.captureTop} edges={['top']} pointerEvents="box-none">
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{frameCount}장</Text>
            </View>
            <View style={[styles.hintBanner, captureWarning && styles.hintBannerWarn]}>
              <Ionicons
                name={captureWarning ? 'warning-outline' : 'walk-outline'}
                size={16}
                color={colors.onLime}
              />
              <Text style={styles.hintText}>{captureBanner}</Text>
            </View>
          </SafeAreaView>
          <SafeAreaView style={styles.bottomWrap} edges={['bottom']} pointerEvents="box-none">
            <PressableScale onPress={finishScan} style={styles.stopBtn} haptic="medium" accessibilityRole="button" accessibilityLabel="스캔 끝내기">
              <Ionicons name="stop-circle-outline" size={20} color={colors.onLime} />
              <Text style={styles.limeBtnText}>스캔 끝내기</Text>
            </PressableScale>
          </SafeAreaView>
        </>
      ) : null}

      {/* 3) 모은 프레임 확인 · 4) 만드는 중 · 5) 완성 */}
      {phase === 'confirm' || phase === 'baking' || phase === 'done' ? (
        <SafeAreaView style={styles.panelRoot} edges={['top', 'bottom']} pointerEvents="box-none">
          <ScrollView style={styles.panelScroll} contentContainerStyle={styles.panelBody} showsVerticalScrollIndicator={false}>
            {stopResult ? (
              <>
                <View style={styles.statsRow}>
                  <View style={styles.statBox}>
                    <Text style={styles.statVal}>{count}장</Text>
                    <Text style={styles.statLabel}>프레임</Text>
                  </View>
                  <View style={styles.statBox}>
                    <Text style={styles.statVal}>{formatElapsed(stopResult.elapsed)}</Text>
                    <Text style={styles.statLabel}>걸은 시간</Text>
                  </View>
                  <View style={styles.statBox}>
                    <Text style={styles.statVal}>{arFrames}장</Text>
                    <Text style={styles.statLabel}>AR 위치 있음</Text>
                  </View>
                </View>

                <View style={styles.chipRow}>
                  <View style={[styles.chip, meshSaved && styles.chipOn]}>
                    <Ionicons name={meshSaved ? 'checkmark' : 'alert-circle-outline'} size={13} color={meshSaved ? colors.onLime : colors.gold} />
                    <Text style={[styles.chipText, meshSaved && styles.chipTextOn]}>{meshSaved ? 'LiDAR 메시 저장됨' : 'LiDAR 메시 없음'}</Text>
                  </View>
                  <View style={[styles.chip, arFrames > 0 && styles.chipOn]}>
                    <Ionicons name={arFrames > 0 ? 'checkmark' : 'alert-circle-outline'} size={13} color={arFrames > 0 ? colors.onLime : colors.gold} />
                    <Text style={[styles.chipText, arFrames > 0 && styles.chipTextOn]}>
                      {arFrames > 0 ? '카메라 위치 저장됨' : '카메라 위치 없음'}
                    </Text>
                  </View>
                </View>

                {!meshSaved ? (
                  <Text style={styles.warnText}>
                    1× 표준 렌즈로 LiDAR 메시가 저장되어야 3D로 만들 수 있어요. 다시 찍어 주세요.
                  </Text>
                ) : null}
                {arFrames === 0 ? (
                  <Text style={styles.warnText}>AR 위치가 있는 프레임이 없어요. 1× 표준 렌즈로 다시 찍어 주세요.</Text>
                ) : null}
                {tooFew ? (
                  <Text style={styles.warnText}>프레임이 {WALK_MIN_FRAMES}장보다 적어요. 조금 더 길게 걸어 주세요.</Text>
                ) : null}
                {!onDeviceAvailable ? (
                  <Text style={styles.warnText}>{walkOnDevice3dErrorText('unsupported')}</Text>
                ) : null}
                {errorText ? <Text style={styles.warnText}>{errorText}</Text> : null}
                {bakeError ? (
                  <View style={styles.errBox}>
                    <Ionicons name="alert-circle-outline" size={17} color="#FF8A8A" />
                    <Text style={styles.errText}>{bakeError}</Text>
                  </View>
                ) : null}
              </>
            ) : null}

            {phase === 'baking' ? (
              <View style={styles.bakingBox}>
                <ActivityIndicator size="large" color={colors.lime} />
                <Text style={styles.bakingTitle}>폰 안에서 3D를 만드는 중…</Text>
                <Text style={styles.bakingSub}>
                  {formatOnDevice3dSeconds(bakeElapsedMs)} / 최대 {WALK_ONDEVICE_3D_MAX_SECONDS}초 · 서버에 올리지 않아요 (요금 0원)
                </Text>
              </View>
            ) : null}

            {phase === 'done' && bakeResult?.usdz ? (
              <OnDevice3dResultCard
                usdz={bakeResult.usdz}
                summary={onDevice3dSummary(bakeResult)}
                name="3D 라이다 스캔"
                onRetake={retake}
                onOpen3d={openFreshViewer}
                saved={!!savedFreshId}
              />
            ) : null}

            {/* 빌드 30: 저장된 3D 목록 — 항목을 누르면 「3D로 보기」 뷰어로 다시 연다 */}
            <Saved3dList
              items={savedScans}
              onOpen={openSavedViewer}
              onDelete={confirmDeleteSaved}
              showEmpty={phase === 'done'}
            />
          </ScrollView>

          {phase !== 'done' ? (
            <View style={styles.footer}>
              <PressableScale
                onPress={bake}
                style={[styles.limeBtn, (phase === 'baking' || !canBake) && styles.btnOff]}
                haptic="medium"
                disabled={phase === 'baking' || !canBake}
                accessibilityRole="button"
                accessibilityLabel={bakeError ? '다시 시도' : '3D로 만들기'}
              >
                {phase === 'baking' ? (
                  <ActivityIndicator size="small" color={colors.onLime} />
                ) : (
                  <Ionicons name={bakeError ? 'refresh' : 'cube-outline'} size={20} color={colors.onLime} />
                )}
                <Text style={styles.limeBtnText}>
                  {phase === 'baking' ? '3D 만드는 중…' : bakeError ? '다시 시도' : '3D로 만들기'}
                </Text>
              </PressableScale>
              <View style={styles.footRow}>
                <PressableScale onPress={retake} style={styles.ghostBtn} haptic="light" disabled={phase === 'baking'}>
                  <Text style={styles.ghostBtnText}>다시 찍기</Text>
                </PressableScale>
                <PressableScale onPress={closeAll} style={styles.ghostBtn} haptic="light" disabled={phase === 'baking'}>
                  <Text style={styles.ghostBtnText}>닫기</Text>
                </PressableScale>
              </View>
            </View>
          ) : null}
        </SafeAreaView>
      ) : null}

      {guideSheets}

      {/* 빌드 30: 앱 안 3D 뷰어 (AR 없이 손으로 돌려 보기 · 저장 · 현장 연결) */}
      <OnDevice3DViewerModal
        target={viewerTarget}
        onClose={() => setViewerTarget(null)}
        onSaved={handleViewerSaved}
        onUpdated={handleViewerUpdated}
        onDeleted={() => void refreshSaved()}
      />
    </View>
  );
}

export default Lidar3DTool;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
    gap: 14,
    backgroundColor: '#0B0D0A',
  },
  bigIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(200,255,62,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigTitle: { fontSize: 21, lineHeight: 28, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  bodyText: { fontSize: 14.5, lineHeight: 21, fontWeight: '500', color: 'rgba(255,255,255,0.72)', textAlign: 'center' },
  topWrap: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: sp.md,
    paddingVertical: 8,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '800', color: '#FFFFFF' },
  subtitle: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: 'rgba(255,255,255,0.7)' },
  bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: sp.md, paddingBottom: 10 },
  sheet: {
    borderRadius: radius.xl,
    backgroundColor: 'rgba(12,14,10,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: 16,
  },
  sheetScroll: { gap: 10 },
  sheetTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: '#FFFFFF' },
  sheetText: { fontSize: 13.5, lineHeight: 20, fontWeight: '500', color: 'rgba(255,255,255,0.75)' },
  warnText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.gold },
  limeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 54,
    borderRadius: radius.lg,
    backgroundColor: colors.lime,
    paddingHorizontal: 14,
  },
  limeBtnText: { fontSize: 17.5, fontWeight: '800', color: colors.onLime },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 54,
    borderRadius: radius.lg,
    backgroundColor: colors.lime,
  },
  btnOff: { opacity: 0.45 },
  ghostBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 12,
  },
  ghostBtnText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  captureTop: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: sp.md, gap: 8 },
  countPill: {
    alignSelf: 'center',
    marginTop: 54,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  countPillText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  hintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(200,255,62,0.92)',
  },
  hintBannerWarn: { backgroundColor: 'rgba(255,196,72,0.94)' },
  hintText: { fontSize: 13.5, fontWeight: '800', color: '#12160A', flexShrink: 1 },
  panelRoot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    backgroundColor: 'rgba(8,10,7,0.97)',
    // edges=['top'] 가 안전영역(top inset)을 additive 로 더하므로, Dynamic Island 기기에서도
    // 헤더(topWrap: inset + 58) 아래에서 내용이 시작한다 (inset + 58 + 8)
    paddingTop: TOP_BAR_HEIGHT + PANEL_TOP_GAP,
  },
  panelScroll: { flex: 1 },
  panelBody: { paddingHorizontal: sp.md, paddingBottom: 16, gap: 12 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.07)',
    paddingVertical: 12,
    alignItems: 'center',
    gap: 2,
  },
  statVal: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
  statLabel: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.6)' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  chipOn: { backgroundColor: colors.lime },
  chipText: { fontSize: 12.5, fontWeight: '700', color: 'rgba(255,255,255,0.8)' },
  // 라임 배경 위 글자는 어두운 onLime — limeInk(검은 스킨에서 lime 과 같은 값)을 쓰면 글자가 안 보인다
  chipTextOn: { color: colors.onLime },
  errBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,90,90,0.10)',
    padding: 12,
  },
  errText: { flex: 1, fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: '#FF9E9E' },
  bakingBox: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 26,
    borderRadius: radius.xl,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  bakingTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  bakingSub: { fontSize: 12.5, lineHeight: 18, fontWeight: '600', color: 'rgba(255,255,255,0.65)', textAlign: 'center', paddingHorizontal: 16 },
  footer: { paddingHorizontal: sp.md, paddingTop: 8, paddingBottom: 10, gap: 10 },
  footRow: { flexDirection: 'row', gap: 8 },
});
