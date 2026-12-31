import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView as RNWebView } from 'react-native-webview';

import { PressableScale } from '@/components/PressableScale';
import {
  POINT_CAPTURE_STEPS,
  POINT_FRAME_MAX_EDGE,
  POINT_FRAME_QUALITY,
  POINT_MOVE_HINT,
  POINT_NEXT_SPOT_MAX_M,
  POINT_NEXT_SPOT_MIN_M,
  POINT_PANO_HEIGHT,
  POINT_PANO_QUALITY,
  POINT_PANO_WIDTH,
  POINT_RING_COUNT,
  POINT_RINGS,
  buildPointStitchJob,
  parsePointPath,
  planPointRoadview,
  pointProgressLabel,
  pointTurnHint,
  type PointLinkPlan,
  type PointSpotPlan,
} from '@/domain/roadviewPoint';
import {
  addLinkInStore,
  addSpotToStore,
  createTourInStore,
  loadTours,
} from '@/domain/tourStorage';
import { countLinks, formatTourName, type Tour } from '@/domain/tourStore';
import { cleanupRoadviewTempFiles, readRoadviewPathJson, walkPathJsonUri } from '@/utils/roadviewStitch';
import { uploadTourShare } from '@/utils/tourShareApi';
import {
  getPointCaptureView,
  isPointCaptureAvailable,
  stitchRoadviewPanorama,
  type PointCaptureRef,
  type PointGuideEvent,
  type PointStatusEvent,
} from '../../modules/laim-walk';

const WebView = RNWebView as unknown as React.ComponentType<any>;

const LIME = '#C8FF3E';
const ON_LIME = '#0E0F10';

type Phase = 'intro' | 'capturing' | 'between' | 'stopping' | 'stitching' | 'saving' | 'done' | 'error';
type ShareState = { state: 'idle' | 'busy' | 'done' | 'error'; note?: string; url?: string };

type Props = {
  visible: boolean;
  onClose: () => void;
  /** 투어를 저장했을 때 — 부모가 목록을 새로 고친다 */
  onCreated?: (tourId: string) => void;
  /** 「로드뷰 열기」 — 부모가 모달을 닫고 뷰어를 연다 */
  onOpenTour: (tourId: string) => void;
};

function haptic(kind: 'tick' | 'medium' | 'success' | 'warn') {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'success') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    else if (kind === 'warn') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    else if (kind === 'medium') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    else void Haptics.selectionAsync().catch(() => {});
  } catch {
    /* 무시 */
  }
}

/**
 * PointRoadviewCapture — 「지점 360° 로드뷰」 촬영 (빌드 35 · 네이티브 3링 가이드 + 온디바이스 스티칭)
 *
 *  ① 한 자리에 서서 「이 자리 찍기」 → 가운데(0°) · 위(+47°) · 아래(−50°) 세 바퀴를 천천히 오른쪽으로.
 *     목표 방향(36° 마다)에서 폰이 잠깐 멈추면 네이티브가 알아서 찍는다(링당 10장 = 30장).
 *  ② 세 바퀴를 찍으면 「1.5~2m 옮겨 서서 다음 지점」 — 위치·높이는 ARKit 자세로 폰이 기억한다.
 *  ③ 「촬영 끝내기」 → 폰 안에서 지점마다 equirect 4096×2048 파노라마 스티칭(공유용 2048×1024 도 저장)
 *     → 위치·높이만으로 자동 화살표(2.4m 안 · 높이 차 0.6m 이상은 계단) → 투어 저장.
 *  ④ 「로드뷰 열기」 로 바로 걸어 다니거나 「공유 링크 만들기」(laim.co.kr/s/<토큰>)로 손님에게 보낸다.
 */
export function PointRoadviewCapture({ visible, onClose, onCreated, onOpenTour }: Props) {
  useKeepAwake();
  const CaptureView = useMemo(() => getPointCaptureView(), []);
  const nativeAvailable = useMemo(() => isPointCaptureAvailable(), []);

  const [phase, setPhase] = useState<Phase>('intro');
  const [guide, setGuide] = useState<PointGuideEvent | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [pointsDone, setPointsDone] = useState(0);
  const [flash, setFlash] = useState(0);
  const [stitchNote, setStitchNote] = useState('');
  const [tour, setTour] = useState<Tour | null>(null);
  const [spotCount, setSpotCount] = useState(0);
  const [linkCount, setLinkCount] = useState(0);
  const [share, setShare] = useState<ShareState>({ state: 'idle' });
  const [webUrl, setWebUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const viewRef = useRef<PointCaptureRef>(null);
  const dirRef = useRef<string | null>(null);
  const startingRef = useRef(false);
  const phaseRef = useRef<Phase>('intro');
  phaseRef.current = phase;

  const clearState = useCallback(() => {
    dirRef.current = null;
    startingRef.current = false;
    setPhase('intro');
    setGuide(null);
    setCameraReady(false);
    setErrorText(null);
    setPointsDone(0);
    setFlash(0);
    setStitchNote('');
    setTour(null);
    setSpotCount(0);
    setLinkCount(0);
    setShare({ state: 'idle' });
    setWebUrl(null);
    setCopied(false);
  }, []);

  useEffect(() => {
    if (visible) clearState();
  }, [visible, clearState]);

  const fail = useCallback((msg: string) => {
    setErrorText(msg);
    setPhase('error');
    haptic('warn');
  }, []);

  /* ───────── 네이티브 이벤트 ───────── */

  const onPointStatus = useCallback((event: { nativeEvent: PointStatusEvent }) => {
    const s = event.nativeEvent;
    if (!s || typeof s !== 'object') return;
    if (s.state === 'running') {
      setCameraReady(true);
      return;
    }
    if (s.state === 'denied' || s.state === 'unsupported' || s.state === 'failed') {
      if (phaseRef.current !== 'stopping' && phaseRef.current !== 'stitching' && phaseRef.current !== 'saving') {
        fail(s.state === 'denied' ? '카메라 권한이 필요해요. 설정에서 카메라를 허용해 주세요.' : '이 기기에서는 360° 지점 촬영을 할 수 없어요.');
      }
      return;
    }
    if (s.state === 'frame') {
      haptic('tick');
      setFlash((n) => (n + 1) % 1000);
      return;
    }
    if (s.state === 'point_done') {
      haptic('success');
      setPointsDone(typeof s.points === 'number' ? s.points : (n) => n + 1);
      setPhase((cur) => (cur === 'capturing' ? 'between' : cur));
      return;
    }
  }, [fail]);

  const onPoint = useCallback((event: { nativeEvent: PointGuideEvent }) => {
    const g = event.nativeEvent;
    if (!g || typeof g !== 'object') return;
    setGuide(g);
  }, []);

  /* ───────── 촬영 시작 · 지점 시작 ───────── */

  const startPoint = useCallback(async () => {
    const ref = viewRef.current;
    if (!ref || startingRef.current) return;
    startingRef.current = true;
    try {
      if (!dirRef.current) {
        const res = await ref.startSession(POINT_FRAME_MAX_EDGE, POINT_FRAME_QUALITY);
        if (!res?.ok || !res.dir) {
          fail('카메라가 아직 준비되지 않았어요. 잠시 후 다시 눌러 주세요.');
          return;
        }
        dirRef.current = res.dir;
      }
      const began = await ref.beginPoint();
      if (!began?.ok) {
        fail('촬영을 시작하지 못했어요. 다시 시도해 주세요.');
        return;
      }
      haptic('medium');
      setGuide(null);
      setPhase('capturing');
    } catch {
      fail('촬영을 시작하지 못했어요. 다시 시도해 주세요.');
    } finally {
      startingRef.current = false;
    }
  }, [fail]);

  const shoot = useCallback(async () => {
    try {
      await viewRef.current?.captureNow();
    } catch {
      /* 무시 — 자동 셔터가 곧 찍는다 */
    }
  }, []);

  const finishThisPoint = useCallback(async () => {
    try {
      const res = await viewRef.current?.finishPoint();
      if (res && !res.ok) return;
    } catch {
      /* 아래에서 phase 를 본다 */
    }
  }, []);

  const redoPoint = useCallback(async () => {
    try {
      await viewRef.current?.redoPoint();
      setPhase('capturing');
      setGuide(null);
      await startPoint();
    } catch {
      fail('다시 찍기를 시작하지 못했어요. 다시 시도해 주세요.');
    }
  }, [fail, startPoint]);

  /* ───────── 촬영 끝내기 → 스티칭 → 투어 저장 ───────── */

  const finishAndBuild = useCallback(async () => {
    const ref = viewRef.current;
    const dir = dirRef.current;
    if (!ref || !dir) {
      fail('찍은 지점이 없어요. 먼저 한 지점을 찍어 주세요.');
      return;
    }
    setPhase('stopping');
    try {
      const stopped = await ref.stopSession();
      if (!stopped?.ok || !stopped.dir) {
        fail('촬영을 마무리하지 못했어요. 다시 시도해 주세요.');
        return;
      }
      const json = await readRoadviewPathJson(walkPathJsonUri(stopped.dir));
      const parsed = parsePointPath(json);
      if (!parsed.poses.length) {
        fail('찍은 사진의 위치 정보를 읽지 못했어요. 다시 시도해 주세요.');
        return;
      }
      const plan = planPointRoadview(parsed.poses);
      if (!plan.spots.length) {
        fail('지점으로 만들 만큼 사진이 모이지 않았어요. 한 자리에서 세 바퀴를 다 돌아 주세요.');
        return;
      }
      setSpotCount(plan.spots.length);
      setLinkCount(plan.links.length);
      setPhase('stitching');
      setStitchNote(`0 / ${plan.spots.length} 지점`);
      const job = buildPointStitchJob(plan.spots, { width: POINT_PANO_WIDTH, height: POINT_PANO_HEIGHT, quality: POINT_PANO_QUALITY });
      const stitched = await stitchRoadviewPanorama(stopped.dir, JSON.stringify(job));
      if (!stitched.ok || !Array.isArray(stitched.spots)) {
        fail(
          stitched.reason === 'unsupported'
            ? '파노라마 스티칭은 라임 앱 새 빌드(35)에서 열려요.'
            : '파노라마를 만들지 못했어요. 다시 시도해 주세요.',
        );
        return;
      }
      const doneSpots = stitched.spots.filter((s) => s.ok && s.pano);
      if (!doneSpots.length) {
        fail('파노라마를 만들지 못했어요. 다시 시도해 주세요.');
        return;
      }
      setStitchNote(`${doneSpots.length} / ${plan.spots.length} 지점 완료`);
      await saveTour(plan.spots, plan.links, doneSpots, stopped.dir);
    } catch {
      fail('파노라마를 만들지 못했어요. 다시 시도해 주세요.');
    }
  }, [fail]);

  const saveTour = useCallback(
    async (
      spots: PointSpotPlan[],
      links: PointLinkPlan[],
      doneSpots: { seq: number; pano?: string; share?: string; width?: number; height?: number }[],
      dir: string,
    ) => {
      setPhase('saving');
      try {
        const panoBySeq = new Map(doneSpots.map((s) => [s.seq, s]));
        let list = await loadTours();
        const created = await createTourInStore(list, {
          name: `지점 로드뷰 ${formatTourName(new Date()).replace('현장 투어 ', '')}`,
        });
        list = created.list;
        const tourId = created.tour.id;
        const spotIdBySeq = new Map<number, string>();
        for (const spot of spots) {
          const res = panoBySeq.get(spot.seq);
          if (!res || !res.pano) continue;
          const added = await addSpotToStore(
            list,
            tourId,
            { uri: res.pano, width: res.width ?? POINT_PANO_WIDTH, height: res.height ?? POINT_PANO_HEIGHT },
            {
              name: spot.name,
              floor: spot.floor,
              photoType: 'equirect',
              wx: spot.cx,
              wy: spot.cy,
              wz: spot.cz,
              shareUri: res.share,
            },
          );
          list = added.list;
          if (added.spot) spotIdBySeq.set(spot.seq, added.spot.id);
        }
        for (const link of links) {
          const from = spotIdBySeq.get(link.from);
          const to = spotIdBySeq.get(link.to);
          if (!from || !to) continue;
          const res = await addLinkInStore(list, tourId, from, {
            toSpotId: to,
            yawDeg: link.yawDeg,
            label: link.label,
            kind: link.kind,
          });
          list = res.list;
        }
        const finalTour = list.find((t) => t.id === tourId) ?? null;
        if (!finalTour || finalTour.spots.length === 0) {
          fail('투어로 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        cleanupRoadviewTempFiles();
        void dir;
        setTour(finalTour);
        setSpotCount(finalTour.spots.length);
        setLinkCount(countLinks(finalTour));
        setPhase('done');
        haptic('success');
        onCreated?.(finalTour.id);
      } catch {
        fail('투어로 저장하지 못했어요. 다시 시도해 주세요.');
      }
    },
    [fail, onCreated],
  );

  /* ───────── 공유 링크 ───────── */

  const shareLink = useCallback(async () => {
    if (!tour || share.state === 'busy') return;
    haptic('medium');
    setShare({ state: 'busy', note: '올리는 중…' });
    try {
      const res = await uploadTourShare(tour, {
        onProgress: (done, total) =>
          setShare((cur) => (cur.state === 'busy' ? { state: 'busy', note: `올리는 중 ${done} / ${total}` } : cur)),
      });
      setShare({ state: 'done', url: res.url });
      haptic('success');
    } catch (err) {
      const m = err instanceof Error && err.message ? err.message : '공유 링크를 만들지 못했어요.';
      setShare({ state: 'error', note: m });
      haptic('warn');
    }
  }, [share.state, tour]);

  const copyLink = useCallback(async () => {
    if (!share.url) return;
    try {
      await Clipboard.setStringAsync(share.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* 무시 */
    }
  }, [share.url]);

  if (!visible) return null;

  const g = guide;
  const ringIdx = g ? Math.min(POINT_RING_COUNT - 1, Math.max(0, g.ring)) : 0;
  const ringFrames = g ? Math.max(0, Math.min(g.ringTotal, g.ringFrames)) : 0;
  const capturing = phase === 'capturing';
  const between = phase === 'between';
  const moving = g && g.distance > 0 ? g.distance : 0;
  const moveEnough = moving >= POINT_NEXT_SPOT_MIN_M;

  /* 촬영 중 화면 가운데 크게 보여 줄 것 */
  let bigText = '준비';
  let bigSub = '';
  if (g) {
    if (g.state === 'pitch') {
      const d = Math.round(g.pitchDeltaDeg);
      bigText = d > 0 ? `↑ 위로 ${d}°` : `↓ 아래로 ${Math.abs(d)}°`;
      bigSub = `폰을 ${g.pitchDeltaDeg > 0 ? '위' : '아래'}로 기울여 주세요`;
    } else if (g.state === 'limited') {
      bigText = '추적 잠깐 멈춤';
      bigSub = '잠시 기다렸다가 다시 돌아 주세요';
    } else if (g.hasTarget) {
      bigText = pointTurnHint(g.targetDeltaDeg);
      bigSub = g.state === 'hold' ? '잠깐 멈추면 찍혀요' : '천천히, 1바퀴에 15~20초';
    } else {
      bigText = '세 바퀴 완료';
      bigSub = '이 지점을 다 찍었어요';
    }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <StatusBar style="light" />
      <View style={styles.root}>
        {CaptureView && nativeAvailable ? (
          <CaptureView
            ref={viewRef}
            active={visible && phase !== 'done' && phase !== 'error'}
            onPoint={onPoint}
            onPointStatus={onPointStatus}
            style={StyleSheet.absoluteFill}
          />
        ) : null}

        <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
          {/* 위: 제목 · 닫기 */}
          <View style={styles.topBar}>
            <View style={styles.titleWrap}>
              <Text style={styles.titleTag}>지점 360° 로드뷰</Text>
              <Text style={styles.titleSub} numberOfLines={1}>
                {phase === 'done'
                  ? '완성'
                  : between
                    ? `지점 ${Math.max(1, pointsDone)} 찍음`
                    : capturing
                      ? pointProgressLabel(ringIdx, ringFrames)
                      : '찍은 지점이 연결됩니다'}
              </Text>
            </View>
            <PressableScale onPress={onClose} style={styles.closeBtn} haptic="light" accessibilityLabel="닫기">
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </PressableScale>
          </View>

          {/* 안내 없음(구 빌드 · 웹) */}
          {!nativeAvailable || !CaptureView ? (
            <View style={styles.center}>
              <View style={styles.card}>
                <Ionicons name="phone-portrait-outline" size={36} color={LIME} />
                <Text style={styles.cardTitle}>지점 360° 촬영은 라임 앱 새 빌드에서 열려요</Text>
                <Text style={styles.sub}>TestFlight 빌드 35 이상에서 한 자리씩 세 바퀴 돌며 찍으면 360° 파노라마로 이어집니다.</Text>
                <PressableScale onPress={onClose} style={styles.primaryBtn} haptic="light">
                  <Text style={styles.primaryText}>닫기</Text>
                </PressableScale>
              </View>
            </View>
          ) : null}

          {/* 시작 안내 */}
          {nativeAvailable && phase === 'intro' ? (
            <ScrollView contentContainerStyle={styles.introScroll} showsVerticalScrollIndicator={false}>
              <View style={styles.card}>
                <Text style={styles.eyebrow}>한 자리 = 세 바퀴 · 45~70초</Text>
                <Text style={styles.cardTitle}>「이 자리 찍기」를 누르고 천천히 오른쪽으로</Text>
                {POINT_CAPTURE_STEPS.map((step, i) => (
                  <View key={step} style={styles.stepRow}>
                    <View style={styles.stepDot}>
                      <Text style={styles.stepDotText}>{i + 1}</Text>
                    </View>
                    <Text style={styles.stepText}>{step}</Text>
                  </View>
                ))}
                <PressableScale
                  onPress={() => void startPoint()}
                  style={[styles.primaryBtn, !cameraReady && styles.btnDim]}
                  haptic="medium"
                  disabled={!cameraReady}
                  accessibilityRole="button"
                  accessibilityLabel="이 자리 찍기"
                >
                  <Ionicons name="camera-outline" size={20} color={ON_LIME} />
                  <Text style={styles.primaryText}>{cameraReady ? '이 자리 찍기' : '카메라 준비 중…'}</Text>
                </PressableScale>
              </View>
            </ScrollView>
          ) : null}

          {/* 촬영 중 안내 */}
          {capturing ? (
            <View style={styles.captureLayer} pointerEvents="box-none">
              <View style={styles.ringRow} pointerEvents="none">
                {POINT_RINGS.map((r, i) => {
                  const on = i === ringIdx;
                  const done = i < ringIdx;
                  return (
                    <View key={r.id} style={[styles.ringPill, on && styles.ringPillOn, done && styles.ringPillDone]}>
                      {done ? (
                        <Ionicons name="checkmark" size={14} color={ON_LIME} />
                      ) : (
                        <Text style={[styles.ringPillText, on && styles.ringPillTextOn]}>{r.label}</Text>
                      )}
                    </View>
                  );
                })}
              </View>

              <View style={styles.bigWrap} pointerEvents="none">
                <Text style={styles.bigText}>{bigText}</Text>
                {bigSub ? <Text style={styles.bigSub}>{bigSub}</Text> : null}
                <View style={styles.segRow}>
                  {Array.from({ length: g?.ringTotal ?? 10 }).map((_, i) => (
                    <View key={i} style={[styles.seg, i < ringFrames && styles.segOn]} />
                  ))}
                </View>
              </View>

              <View style={styles.bottomArea}>
                {g?.hint ? (
                  <View style={styles.hintPill} pointerEvents="none">
                    <Text style={styles.hintPillText} numberOfLines={2}>
                      {g.hint}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.shutterRow}>
                  <PressableScale
                    onPress={() => void finishThisPoint()}
                    style={styles.smallGhost}
                    haptic="light"
                    accessibilityLabel="이 지점 마치기"
                  >
                    <Text style={styles.smallGhostText}>이 지점 마침</Text>
                  </PressableScale>
                  <PressableScale
                    onPress={() => void shoot()}
                    style={styles.shutter}
                    haptic="medium"
                    pressedScale={0.92}
                    accessibilityRole="button"
                    accessibilityLabel="한 장 더 찍기"
                  >
                    <Ionicons name="camera" size={34} color={ON_LIME} />
                  </PressableScale>
                  <View style={styles.smallGhostOff} pointerEvents="none">
                    <Text style={styles.smallGhostText}>{flash > 0 ? '찍음' : ''}</Text>
                  </View>
                </View>
                <Text style={styles.tinyWhite}>멈춰 있을 때만 찍혀요 · 손으로 찍으려면 가운데 버튼</Text>
              </View>
            </View>
          ) : null}

          {/* 지점 사이 (한 지점 완료) */}
          {between ? (
            <View style={styles.betweenLayer}>
              <View style={styles.card}>
                <Ionicons name="checkmark-circle" size={38} color={LIME} />
                <Text style={styles.cardTitle}>지점 {Math.max(1, pointsDone)}을(를) 다 찍었어요</Text>
                <Text style={styles.sub}>{POINT_MOVE_HINT}</Text>
                <View style={styles.moveBox}>
                  <Text style={styles.moveValue}>{moving.toFixed(1)}m</Text>
                  <Text style={[styles.moveState, moveEnough && styles.moveStateOn]}>
                    {moveEnough ? '좋아요 — 여기서 다음 지점을 찍어요' : `조금 더 이동 (${POINT_NEXT_SPOT_MIN_M}~${POINT_NEXT_SPOT_MAX_M}m)`}
                  </Text>
                </View>
                <Text style={styles.tiny}>계단은 걷지 말고 3~4개마다 서서 찍어 주세요 · 높이가 0.6m 이상 다르면 자동으로 계단 ↑↓로 이어져요</Text>
                <PressableScale onPress={() => void startPoint()} style={styles.primaryBtn} haptic="medium">
                  <Ionicons name="camera-outline" size={20} color={ON_LIME} />
                  <Text style={styles.primaryText}>이 자리 찍기</Text>
                </PressableScale>
                <View style={styles.btnRow}>
                  <PressableScale onPress={() => void redoPoint()} style={styles.ghostBtn} haptic="light">
                    <Ionicons name="refresh-outline" size={16} color="#D9DDE1" />
                    <Text style={styles.ghostText}>방금 지점 다시 찍기</Text>
                  </PressableScale>
                  <PressableScale onPress={() => void finishAndBuild()} style={styles.ghostBtn} haptic="medium">
                    <Ionicons name="checkmark-done-outline" size={16} color="#D9DDE1" />
                    <Text style={styles.ghostText}>촬영 끝내기</Text>
                  </PressableScale>
                </View>
              </View>
            </View>
          ) : null}

          {/* 스티칭·저장 중 */}
          {phase === 'stopping' || phase === 'stitching' || phase === 'saving' ? (
            <View style={styles.betweenLayer}>
              <View style={styles.card}>
                <ActivityIndicator color={LIME} />
                <Text style={styles.cardTitle}>
                  {phase === 'stopping' ? '촬영을 마무리하는 중…' : phase === 'stitching' ? '360° 파노라마를 만드는 중…' : '로드뷰로 저장하는 중…'}
                </Text>
                {stitchNote ? <Text style={styles.note}>{stitchNote}</Text> : null}
                <Text style={styles.tiny}>
                  폰 안에서 지점마다 이어 붙여요 · 4096×2048 (공유용 2048×1024) · 서버로 보내지 않아요
                </Text>
              </View>
            </View>
          ) : null}

          {/* 오류 */}
          {phase === 'error' ? (
            <View style={styles.center}>
              <View style={styles.card}>
                <Ionicons name="alert-circle-outline" size={40} color="#FF8072" />
                <Text style={styles.cardTitle}>로드뷰를 만들지 못했어요</Text>
                <Text style={styles.sub}>{errorText ?? '다시 시도해 주세요.'}</Text>
                <View style={styles.btnRow}>
                  <PressableScale onPress={() => clearState()} style={styles.ghostBtn} haptic="light">
                    <Text style={styles.ghostText}>처음부터</Text>
                  </PressableScale>
                  <PressableScale onPress={onClose} style={styles.primaryBtn} haptic="light">
                    <Text style={styles.primaryText}>닫기</Text>
                  </PressableScale>
                </View>
              </View>
            </View>
          ) : null}

          {/* 완성 */}
          {phase === 'done' && tour ? (
            <ScrollView contentContainerStyle={styles.doneScroll} showsVerticalScrollIndicator={false}>
              <View style={styles.card}>
                <Ionicons name="checkmark-circle" size={38} color={LIME} />
                <Text style={styles.cardTitle}>360° 로드뷰를 만들었어요</Text>
                <Text style={styles.sub}>
                  {tour.name} · 지점 {spotCount}곳 · 화살표 {linkCount}개 (위치·높이로 자동)
                </Text>
                <PressableScale onPress={() => onOpenTour(tour.id)} style={styles.primaryBtn} haptic="medium">
                  <Ionicons name="walk-outline" size={18} color={ON_LIME} />
                  <Text style={styles.primaryText}>로드뷰 열기</Text>
                </PressableScale>
              </View>

              <View style={styles.card}>
                <Text style={styles.eyebrow}>현장 밖에서 보기</Text>
                <Text style={styles.cardTitle}>공유 링크 만들기</Text>
                <Text style={styles.sub}>손님은 링크를 열어 끌어서 둘러보고 화살표를 눌러 걸어 다녀요.</Text>
                {share.state !== 'done' ? (
                  <PressableScale
                    onPress={() => void shareLink()}
                    style={[styles.primaryBtn, share.state === 'busy' && { opacity: 0.7 }]}
                    haptic="medium"
                    disabled={share.state === 'busy'}
                  >
                    {share.state === 'busy' ? (
                      <ActivityIndicator size="small" color={ON_LIME} />
                    ) : (
                      <Ionicons name="link-outline" size={18} color={ON_LIME} />
                    )}
                    <Text style={styles.primaryText}>{share.state === 'busy' ? share.note || '올리는 중…' : '공유 링크 만들기'}</Text>
                  </PressableScale>
                ) : null}
                {share.state === 'error' && share.note ? <Text style={styles.errText}>{share.note}</Text> : null}
                {share.state === 'done' && share.url ? (
                  <>
                    <View style={styles.linkBox}>
                      <Text style={styles.linkText} selectable>
                        {share.url}
                      </Text>
                    </View>
                    <View style={styles.btnRow}>
                      <PressableScale onPress={() => void copyLink()} style={styles.ghostBtn} haptic="light">
                        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color="#D9DDE1" />
                        <Text style={styles.ghostText}>{copied ? '복사됨' : '링크 복사'}</Text>
                      </PressableScale>
                      <PressableScale onPress={() => setWebUrl(share.url!)} style={styles.primaryBtn} haptic="medium">
                        <Ionicons name="open-outline" size={16} color={ON_LIME} />
                        <Text style={styles.primaryText}>360° 열어 보기</Text>
                      </PressableScale>
                    </View>
                  </>
                ) : null}
              </View>

              <PressableScale onPress={onClose} style={styles.ghostBtnWide} haptic="light">
                <Text style={styles.ghostText}>닫기</Text>
              </PressableScale>
            </ScrollView>
          ) : null}
        </SafeAreaView>

        {/* 링크를 앱 안 WebView 로 열기 */}
        {webUrl ? (
          <View style={styles.webOverlay}>
            <SafeAreaView edges={['top']} style={styles.webTop}>
              <PressableScale onPress={() => setWebUrl(null)} style={styles.closeBtn} haptic="light">
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </PressableScale>
              <Text style={styles.webTopText} numberOfLines={1}>
                360° 로드뷰
              </Text>
              <View style={{ width: 40 }} />
            </SafeAreaView>
            <WebView source={{ uri: webUrl }} originWhitelist={['*']} javaScriptEnabled style={styles.webFull} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050608' },
  safe: { flex: 1, justifyContent: 'space-between' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  titleWrap: { flex: 1, minWidth: 0 },
  titleTag: { color: LIME, fontSize: 12.5, fontWeight: '800', letterSpacing: 0.4 },
  titleSub: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginTop: 2 },
  closeBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  center: { flex: 1, justifyContent: 'center', padding: 16 },
  introScroll: { padding: 16, paddingBottom: 40 },
  doneScroll: { padding: 16, paddingBottom: 40, gap: 14 },
  card: {
    backgroundColor: 'rgba(14,15,16,0.88)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.28)',
    padding: 20,
    gap: 10,
    alignItems: 'center',
  },
  eyebrow: { color: LIME, fontSize: 12.5, fontWeight: '800', letterSpacing: 0.4 },
  cardTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  sub: { color: '#C9CED4', fontSize: 14.5, fontWeight: '600', textAlign: 'center', lineHeight: 21 },
  tiny: { color: '#8A949C', fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
  tinyWhite: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '700', textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 4 },
  note: { color: '#D9DDE1', fontSize: 13.5, fontWeight: '700' },
  errText: { color: '#FF8072', fontSize: 13.5, fontWeight: '700', textAlign: 'center' },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, alignSelf: 'stretch' },
  stepDot: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(200,255,62,0.16)', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepDotText: { color: LIME, fontSize: 12.5, fontWeight: '800' },
  stepText: { flex: 1, color: '#D9DDE1', fontSize: 14.5, fontWeight: '600', lineHeight: 21 },
  btnRow: { flexDirection: 'row', gap: 10, width: '100%' },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 54,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: LIME,
    width: '100%',
  },
  btnDim: { opacity: 0.55 },
  primaryText: { color: ON_LIME, fontSize: 16.5, fontWeight: '800' },
  ghostBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 50,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  ghostBtnWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  ghostText: { color: '#D9DDE1', fontSize: 14.5, fontWeight: '800' },
  /* 촬영 중 */
  captureLayer: { flex: 1, justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  ringRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 6 },
  ringPill: {
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  ringPillOn: { backgroundColor: LIME, borderColor: LIME },
  ringPillDone: { backgroundColor: 'rgba(200,255,62,0.3)', borderColor: 'rgba(200,255,62,0.7)' },
  ringPillText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  ringPillTextOn: { color: ON_LIME },
  bigWrap: { alignItems: 'center', gap: 8, paddingVertical: 12 },
  bigText: {
    color: '#FFFFFF',
    fontSize: 44,
    lineHeight: 52,
    fontWeight: '900',
    letterSpacing: -0.8,
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowRadius: 10,
  },
  bigSub: { color: '#E6EAEE', fontSize: 15.5, fontWeight: '800', textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 6 },
  segRow: { flexDirection: 'row', gap: 5, marginTop: 4 },
  seg: { width: 22, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.26)' },
  segOn: { backgroundColor: LIME },
  bottomArea: { alignItems: 'center', gap: 10 },
  hintPill: {
    maxWidth: '100%',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.5)',
  },
  hintPillText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22 },
  shutter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: LIME,
    borderWidth: 4,
    borderColor: 'rgba(255,255,255,0.92)',
  },
  smallGhost: {
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.26)',
  },
  smallGhostOff: { minWidth: 96, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  smallGhostText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  /* 지점 사이 */
  betweenLayer: { flex: 1, justifyContent: 'center', padding: 16 },
  moveBox: { alignItems: 'center', gap: 2, paddingVertical: 6, paddingHorizontal: 18, borderRadius: 16, backgroundColor: 'rgba(200,255,62,0.1)', borderWidth: 1, borderColor: 'rgba(200,255,62,0.35)' },
  moveValue: { color: LIME, fontSize: 30, fontWeight: '900', letterSpacing: -0.5 },
  moveState: { color: '#D9DDE1', fontSize: 13.5, fontWeight: '700' },
  moveStateOn: { color: LIME },
  linkBox: { width: '100%', padding: 12, borderRadius: 14, backgroundColor: 'rgba(200,255,62,0.08)', borderWidth: 1, borderColor: 'rgba(200,255,62,0.35)' },
  linkText: { color: LIME, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  webOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#050608' },
  webTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#050608' },
  webTopText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  webFull: { flex: 1, backgroundColor: '#050608' },
});
