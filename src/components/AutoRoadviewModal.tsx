import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';

import { PressableScale } from '@/components/PressableScale';
import {
  ROADVIEW_STITCH_TIMEOUT_MS,
  clusterWalkSpots,
  findRoadviewGaps,
  parseWalkPath,
  planRoadview,
  roadviewPanoSize,
  type RoadviewLinkPlan,
  type RoadviewGap,
  type RoadviewSpotPlan,
} from '@/domain/roadview';
import {
  addLinkInStore,
  addSpotToStore,
  createTourInStore,
  loadTours,
  setTourGapsInStore,
} from '@/domain/tourStorage';
import { countLinks, formatTourName, sortedSpots, type Tour, type TourGap } from '@/domain/tourStore';
import { loadLastWalkScan } from '@/utils/walkScanStorage';
import {
  cleanupRoadviewTempFiles,
  parseRoadviewDataUrl,
  prepareRoadviewSpotHtml,
  readRoadviewPathJson,
  walkPathJsonUri,
  writeRoadviewPanoFile,
} from '@/utils/roadviewStitch';
import { uploadTourShare } from '@/utils/tourShareApi';

// react-native-webview 의 플랫폼별 props 타입 충돌을 피하려고 넓은 타입으로 받는다
const WebView = RNWebView as unknown as React.ComponentType<any>;

const LIME = '#C8FF3E';
const ON_LIME = '#0E0F10';

type Phase = 'loading' | 'stitching' | 'saving' | 'done' | 'error';
type ShareState = { state: 'idle' | 'busy' | 'done' | 'error'; note?: string; url?: string };

type Props = {
  /** 열려 있을 때만 렌더한다 */
  visible: boolean;
  onClose: () => void;
  /** 투어를 저장했을 때 — 부모가 목록 새로고침·선택을 한다 (모달은 열어 둔 채) */
  onCreated: (tourId: string) => void;
  /** 「투어 보기」 — 부모가 모달을 닫고 뷰어를 연다 */
  onOpenTour: (tourId: string) => void;
};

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

/**
 * AutoRoadviewModal — 걷기 스캔 한 번으로 「자동 로드뷰」 투어 만들기
 *
 *  · 최근 걷기 스캔(기기 저장 `laim:walk:last:v1`)의 frames/ + path.json 을 읽는다
 *  · 2m 칸마다 지점을 묶고(clusterWalkSpots) → 칸마다 360°×180° 파노라마를 WebView 캔버스로 이어 붙인다
 *    (프레임의 4×4 자세 전체로 투영 — 위로 든 프레임은 천장 쪽에 들어간다)
 *  · 걸어간 방향대로 자동 화살표(planRoadview)를 놓고 투어로 저장한다 → 투어 보기 / 공유 링크 만들기
 *  · 새 네이티브 모듈 없음 — JS·OTA 로 동작
 */
export function AutoRoadviewModal({ visible, onClose, onCreated, onOpenTour }: Props) {
  useKeepAwake();
  const [phase, setPhase] = useState<Phase>('loading');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [spotTotal, setSpotTotal] = useState(0);
  const [spotNow, setSpotNow] = useState(0);
  const [spotLabel, setSpotLabel] = useState('');
  const [frameNote, setFrameNote] = useState('');
  const [tour, setTour] = useState<Tour | null>(null);
  const [webJob, setWebJob] = useState<{ key: number; html: string } | null>(null);
  const [share, setShare] = useState<ShareState>({ state: 'idle' });
  const [webUrl, setWebUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [gapCount, setGapCount] = useState(0);

  const planRef = useRef<{ spots: RoadviewSpotPlan[]; links: RoadviewLinkPlan[] } | null>(null);
  const gapsRef = useRef<RoadviewGap[]>([]);
  const frameUrisRef = useRef<string[]>([]);
  const resultsRef = useRef<Map<number, { uri: string; width: number; height: number }>>(new Map());
  const indexRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishedRef = useRef(false);
  const jobKeyRef = useRef(0);
  const startedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const fail = useCallback(
    (msg: string) => {
      clearTimer();
      finishedRef.current = true;
      setWebJob(null);
      setErrorText(msg);
      setPhase('error');
      haptic('warn');
    },
    [clearTimer],
  );

  /* ───────── 투어로 저장 ───────── */

  const saveTour = useCallback(
    async (plan: { spots: RoadviewSpotPlan[]; links: RoadviewLinkPlan[] }) => {
      setPhase('saving');
      try {
        let list = await loadTours();
        const created = await createTourInStore(list, { name: `걷기 로드뷰 ${formatTourName(new Date()).replace('현장 투어 ', '')}` });
        list = created.list;
        const tourId = created.tour.id;
        const spotIdBySeq = new Map<number, string>();
        for (const spot of plan.spots) {
          const res = resultsRef.current.get(spot.seq);
          if (!res) continue;
          const added = await addSpotToStore(
            list,
            tourId,
            { uri: res.uri, width: res.width, height: res.height },
            { name: spot.name, floor: spot.floor, photoType: 'equirect' },
          );
          list = added.list;
          if (added.spot) spotIdBySeq.set(spot.seq, added.spot.id);
        }
        for (const link of plan.links) {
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
        // 안 찍힌 곳(빈 구간) 안내 — 가까운 지점 id 로 이어 둔다 (사용자가 뷰어에서 닫으면 다시 안 뜬다)
        const mappedGaps: TourGap[] = gapsRef.current.map((g) => {
          const next: TourGap = { id: g.id, kind: g.kind, title: g.title, hint: g.hint };
          if (g.floor) next.floor = g.floor;
          if (typeof g.yawDeg === 'number') next.yawDeg = g.yawDeg;
          const nearSpotId = g.nearSeq !== null ? spotIdBySeq.get(g.nearSeq) : undefined;
          if (nearSpotId) next.nearSpotId = nearSpotId;
          return next;
        });
        if (mappedGaps.length > 0) {
          const gRes = await setTourGapsInStore(list, tourId, mappedGaps);
          list = gRes.list;
        }
        const finalTour = list.find((t) => t.id === tourId) ?? null;
        if (!finalTour || finalTour.spots.length === 0) {
          fail('투어로 저장하지 못했어요. 다시 시도해 주세요.');
          return;
        }
        cleanupRoadviewTempFiles();
        setTour(finalTour);
        setGapCount(finalTour.gaps?.length ?? 0);
        setWebJob(null);
        finishedRef.current = true;
        setPhase('done');
        haptic('success');
        onCreated(finalTour.id);
        // 걷기 스캔 결과 버튼 한 번 → 파노라마가 다 만들어지면 바로 로드뷰를 열어 준다
        if (openTimerRef.current) clearTimeout(openTimerRef.current);
        openTimerRef.current = setTimeout(() => onOpenTour(finalTour.id), 900);
      } catch {
        fail('투어로 저장하지 못했어요. 다시 시도해 주세요.');
      }
    },
    [fail, onCreated, onOpenTour],
  );

  /* ───────── 지점 하나 준비 → WebView 실행 ───────── */

  const startSpot = useCallback(
    async (index: number) => {
      const plan = planRef.current;
      if (!plan) return;
      if (index >= plan.spots.length) {
        await saveTour(plan);
        return;
      }
      indexRef.current = index;
      const spot = plan.spots[index];
      setSpotNow(index + 1);
      setSpotLabel(spot.name);
      setFrameNote('프레임 준비 중…');
      setPhase('stitching');
      const res = await prepareRoadviewSpotHtml(spot, frameUrisRef.current, roadviewPanoSize());
      if (!res.ok) {
        fail(`${spot.name}: ${res.message}`);
        return;
      }
      setFrameNote(`프레임 ${res.frameCount}장`);
      jobKeyRef.current += 1;
      setWebJob({ key: jobKeyRef.current, html: res.html });
      clearTimer();
      timerRef.current = setTimeout(() => {
        if (indexRef.current === index) fail(`${spot.name} 파노라마를 만드는 데 시간이 너무 오래 걸려요.`);
      }, ROADVIEW_STITCH_TIMEOUT_MS);
    },
    [clearTimer, fail, saveTour],
  );

  /* ───────── 처음 시작 ───────── */

  const start = useCallback(async () => {
    finishedRef.current = false;
    startedRef.current = true;
    resultsRef.current = new Map();
    indexRef.current = 0;
    setPhase('loading');
    setErrorText(null);
    setShare({ state: 'idle' });
    setTour(null);
    setGapCount(0);
    gapsRef.current = [];
    setSpotNow(0);
    setSpotTotal(0);
    setSpotLabel('');
    setFrameNote('');
    try {
      const saved = await loadLastWalkScan();
      if (!saved) {
        fail('최근 걷기 스캔이 없어요. 먼저 3D 스캔에서 걸으며 한 번 찍어 주세요.');
        return;
      }
      const pathUri = walkPathJsonUri(saved.scan.dir);
      const json = await readRoadviewPathJson(pathUri);
      const poses = parseWalkPath(json);
      if (poses.length === 0) {
        fail('걷기 스캔의 위치 정보를 읽지 못했어요. AR 추적이 되는 곳에서 다시 찍어 주세요.');
        return;
      }
      const clusters = clusterWalkSpots(poses);
      if (clusters.length === 0) {
        fail('지점으로 묶을 만큼 프레임이 모인 곳이 없어요. 한 자리에서 천천히 돌며 찍어 주세요.');
        return;
      }
      const plan = planRoadview(clusters);
      planRef.current = plan;
      // 안 찍힌 곳 — 짧게 안내하고 사용자가 닫을 수 있게 투어에 붙인다
      gapsRef.current = findRoadviewGaps(poses, clusters, plan);
      frameUrisRef.current = saved.scan.frames;
      setSpotTotal(plan.spots.length);
      await startSpot(0);
    } catch {
      fail('걷기 스캔을 불러오지 못했어요. 다시 시도해 주세요.');
    }
  }, [fail, startSpot]);

  useEffect(() => {
    if (visible) void start();
    return () => {
      clearTimer();
      if (openTimerRef.current) {
        clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /* ───────── WebView 결과 ───────── */

  const onWebMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: { type?: string; phase?: string; done?: number; total?: number; index?: number; dataUrl?: string; message?: string } | null = null;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'progress') {
        if (msg.phase === 'decode') setFrameNote(`프레임 준비 ${msg.done ?? 0}/${msg.total ?? 0}`);
        else if (msg.phase === 'render') setFrameNote(`투영 ${msg.done ?? 0}/${msg.total ?? 0}`);
        else if (msg.phase === 'encode') setFrameNote('파노라마 저장 중');
        return;
      }
      if (msg.type === 'error') {
        fail('파노라마를 이어 붙이지 못했어요. 다시 시도해 주세요.');
        return;
      }
      if (msg.type !== 'spot' || typeof msg.dataUrl !== 'string') return;
      const plan = planRef.current;
      const index = indexRef.current;
      const spot = plan?.spots[index];
      if (!plan || !spot) return;
      if (typeof msg.index === 'number' && msg.index !== spot.seq) return;
      clearTimer();
      const base64 = parseRoadviewDataUrl(msg.dataUrl);
      if (!base64) {
        fail('파노라마 이미지를 읽지 못했어요. 다시 시도해 주세요.');
        return;
      }
      setWebJob(null);
      void (async () => {
        try {
          const uri = await writeRoadviewPanoFile(base64, spot.seq);
          const size = roadviewPanoSize();
          resultsRef.current.set(spot.seq, { uri, width: size.width, height: size.height });
          haptic('tick');
          await startSpot(index + 1);
        } catch {
          fail('파노라마 파일을 저장하지 못했어요. 다시 시도해 주세요.');
        }
      })();
    },
    [clearTimer, fail, startSpot],
  );

  /* ───────── 공유 링크 ───────── */

  const shareLink = useCallback(async () => {
    if (!tour || share.state === 'busy') return;
    haptic('tick');
    setShare({ state: 'busy', note: '올리는 중…' });
    try {
      const res = await uploadTourShare(tour, {
        onProgress: (done, total) => setShare((cur) => (cur.state === 'busy' ? { state: 'busy', note: `올리는 중 ${done} / ${total}` } : cur)),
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

  const pct = spotTotal > 0 ? Math.round((Math.min(spotTotal, Math.max(0, spotNow - 1)) / spotTotal) * 100) : 0;

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <StatusBar style="light" />
      <View style={styles.root}>
        <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
          <View style={styles.topBar}>
            <Text style={styles.title}>자동 로드뷰</Text>
            <PressableScale onPress={onClose} style={styles.closeBtn} haptic="light" accessibilityLabel="닫기">
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </PressableScale>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {phase === 'loading' ? (
              <View style={styles.card}>
                <ActivityIndicator color={LIME} />
                <Text style={styles.cardTitle}>최근 걷기 스캔을 불러오는 중…</Text>
              </View>
            ) : null}

            {phase === 'stitching' || phase === 'saving' ? (
              <View style={styles.card}>
                <Text style={styles.eyebrow}>{phase === 'saving' ? '투어 저장 중' : `${spotNow} / ${spotTotal} 지점`}</Text>
                <Text style={styles.cardTitle}>{phase === 'saving' ? '투어로 저장하는 중…' : `${spotLabel} 360° 파노라마 만드는 중`}</Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.max(4, pct)}%` }]} />
                </View>
                {frameNote ? <Text style={styles.note}>{frameNote}</Text> : null}
                <Text style={styles.tiny}>걷기 스캔의 프레임을 자세대로 이어 붙여요. 잠시만 기다려 주세요.</Text>
              </View>
            ) : null}

            {phase === 'error' ? (
              <View style={styles.card}>
                <Ionicons name="alert-circle-outline" size={40} color="#FF8072" />
                <Text style={styles.cardTitle}>자동 로드뷰를 만들지 못했어요</Text>
                <Text style={styles.sub}>{errorText ?? '다시 시도해 주세요.'}</Text>
                <View style={styles.btnRow}>
                  <PressableScale onPress={() => void start()} style={styles.ghostBtn} haptic="light">
                    <Text style={styles.ghostText}>다시 시도</Text>
                  </PressableScale>
                  <PressableScale onPress={onClose} style={styles.primaryBtn} haptic="light">
                    <Text style={styles.primaryText}>닫기</Text>
                  </PressableScale>
                </View>
              </View>
            ) : null}

            {phase === 'done' && tour ? (
              <View style={{ gap: 14 }}>
                <View style={styles.card}>
                  <Ionicons name="checkmark-circle" size={34} color={LIME} />
                  <Text style={styles.cardTitle}>자동 로드뷰를 저장했어요</Text>
                  <Text style={styles.sub}>
                    {tour.name} · 지점 {tour.spots.length}곳 · 화살표 {countLinks(tour)}개
                    {gapCount > 0 ? ` · 안 찍힌 곳 ${gapCount}곳` : ''}
                  </Text>
                  <Text style={styles.tiny}>
                    {gapCount > 0
                      ? '안 찍힌 곳은 로드뷰에서 한 번 보여 주고, 「여기는 안 찍어요」를 누르면 다시 안내하지 않아요.'
                      : '지점 목록과 같은 폴더에 저장돼 있어요. 곧 로드뷰로 열어 드릴게요.'}
                  </Text>
                </View>

                <PressableScale onPress={() => onOpenTour(tour.id)} style={styles.primaryBtn} haptic="medium">
                  <Ionicons name="walk-outline" size={18} color={ON_LIME} />
                  <Text style={styles.primaryText}>투어 보기</Text>
                </PressableScale>

                <View style={styles.card}>
                  <Text style={styles.eyebrow}>현장 밖에서 보기</Text>
                  <Text style={styles.cardTitle}>공유 링크 만들기</Text>
                  <Text style={styles.sub}>위아래·좌우로 돌려 보고 화살표로 걸어 다니는 360° 링크를 만들어요.</Text>
                  {share.state !== 'done' ? (
                    <PressableScale
                      onPress={() => void shareLink()}
                      style={[styles.primaryBtn, share.state === 'busy' && { opacity: 0.7 }]}
                      haptic="medium"
                      disabled={share.state === 'busy'}
                    >
                      {share.state === 'busy' ? <ActivityIndicator size="small" color={ON_LIME} /> : <Ionicons name="link-outline" size={18} color={ON_LIME} />}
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
              </View>
            ) : null}
          </ScrollView>

          {/* 스티칭 스크립트가 도는 WebView — 결과는 onMessage 로 받는다 */}
          {webJob ? (
            <View style={styles.webWrap} pointerEvents="none">
              <WebView
                key={webJob.key}
                source={{ html: webJob.html }}
                originWhitelist={['*']}
                javaScriptEnabled
                domStorageEnabled={false}
                onMessage={onWebMessage}
                style={styles.web}
              />
            </View>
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
                자동 로드뷰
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
  safe: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  title: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  closeBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  body: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: '#121517',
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
  note: { color: '#D9DDE1', fontSize: 13.5, fontWeight: '700' },
  errText: { color: '#FF8072', fontSize: 13.5, fontWeight: '700', textAlign: 'center' },
  barTrack: { width: '100%', height: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 999, backgroundColor: LIME },
  btnRow: { flexDirection: 'row', gap: 10, width: '100%' },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: LIME,
  },
  primaryText: { color: ON_LIME, fontSize: 16, fontWeight: '800' },
  ghostBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  ghostText: { color: '#D9DDE1', fontSize: 15.5, fontWeight: '800' },
  linkBox: { width: '100%', padding: 12, borderRadius: 14, backgroundColor: 'rgba(200,255,62,0.08)', borderWidth: 1, borderColor: 'rgba(200,255,62,0.35)' },
  linkText: { color: LIME, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  webWrap: { position: 'absolute', width: 220, height: 140, bottom: 0, left: 0, opacity: 0.02 },
  web: { width: 220, height: 140, backgroundColor: 'transparent' },
  webOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#050608' },
  webTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#050608' },
  webTopText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  webFull: { flex: 1, backgroundColor: '#050608' },
});
