import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import type { Saved3dScan } from '@/domain/lidar3dSaved';
import { loadSaved3dScans } from '@/domain/lidar3dSavedStorage';
import {
  NEW_3D_EMPTY_TEXT,
  new3dEntry,
  new3dListHeading,
  new3dRecentItems,
  new3dWalkLine,
  type New3dItem,
} from '@/domain/new3d';
import { addLinkInStore, ignoreTourGapInStore, loadTours, removeLinkInStore } from '@/domain/tourStorage';
import type { Tour } from '@/domain/tourStore';
import type { WalkSavedScan } from '@/domain/walkScan';
import { loadLastWalkScan } from '@/utils/walkScanStorage';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { isArWorldTrackingSupported, isWalkNativeAvailable } from '../../modules/laim-walk';

/**
 * New3DTool — 「New 3D」 도구 화면 (2026-12-31 · 대표님 지시)
 *
 *  대표님 말(18:26~18:27): "이거는 New 3D 라고 해서 그냥 도구 하나 다시 만들고, 거기서부터 내가 보면서 수정할게.
 *   그 안에다가 찍는 거하고 이 로드뷰로 만드는 거하고 그 목록하고 그런 걸 다 집어넣어서 하나를 새로 만들자, 도구를."
 *
 *  한 화면에 세 가지를 모은다 — 기존 도구(3D 스캔 · 3D 라이다 · 360° 로드뷰) 화면을 거치지 않고 여기서 끝난다.
 *   ① 「찍기」   — 걷기 스캔 화면(WalkScanModal · AR 라임 커버리지)을 그대로 열어 찍는다.
 *   ② 「360° 로드뷰 만들기」 — 최근 걷기 스캔 한 번으로 자동 로드뷰(AutoRoadviewModal: 스티칭 · 지점 · 화살표).
 *   ③ 「만든 것」 목록 — 360° 로드뷰 투어와 저장된 3D 스캔. 누르면 뷰어(RoadviewTourViewer · 3D 뷰어)로 바로 열린다.
 *
 *  · 흐름: 찍기 → 결과 화면의 「360° 로드뷰로 만들기」 → 자동 로드뷰 → 뷰어 (모두 이 도구 안에서 이어진다)
 *  · 저장은 기존 저장소를 그대로 쓴다(새 저장소·새 테이블 없음) — domain/new3d.ts 머리말 참고.
 *  · 기존 도구 화면은 손대지 않는다(대표님이 직접 정리하신다). 여기서는 그 저장 목록을 읽기만 한다.
 *  · 화면은 단순하고 크게 — 큰 「찍기」 버튼 하나, 그 아래 로드뷰 버튼 하나, 그 아래 목록. 긴 설명 문구 없음.
 */

type WalkScanModule = typeof import('@/components/WalkScanModal');
type PointCaptureModule = typeof import('@/components/PointRoadviewCapture');
type ViewerModule = typeof import('@/components/RoadviewTourViewer');
type Viewer3dModule = typeof import('@/components/OnDevice3DViewerModal');
type Viewer3dTarget = import('@/components/OnDevice3DViewerModal').Viewer3dTarget;

/** 도구를 실제로 열 때만 지연 require — 네이티브 모듈·WebView 가 미리 로드되지 않게 (도구 라우트와 같은 방식) */
const lazyCache = new Map<string, unknown>();
function lazyRequire<T>(key: string, load: () => T): T | null {
  if (lazyCache.has(key)) return lazyCache.get(key) as T | null;
  try {
    const mod = load();
    lazyCache.set(key, mod);
    return mod;
  } catch {
    lazyCache.set(key, null);
    return null;
  }
}

function tick(kind: 'tick' | 'medium') {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'medium') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    else void Haptics.selectionAsync().catch(() => {});
  } catch {
    /* 무시 */
  }
}

export function New3DTool() {
  useThemeVersion();
  const [tours, setTours] = useState<Tour[]>([]);
  const toursRef = useRef<Tour[]>([]);
  const [scans, setScans] = useState<Saved3dScan[]>([]);
  const [lastWalk, setLastWalk] = useState<WalkSavedScan | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** 걷기 스캔 화면(걷기 3D 찍기) — 열려 있을 때만 렌더 */
  const [walkOpen, setWalkOpen] = useState(false);
  /** 지점 360° 로드뷰 촬영(빌드 35 · 3링 가이드 + 온디바이스 스티칭 + 자동 화살표) */
  const [pointOpen, setPointOpen] = useState(false);
  /** 360° 로드뷰 뷰어 */
  const [viewer, setViewer] = useState<{ tourId: string; spotId: string | null } | null>(null);
  /** 3D 뷰어 */
  const [viewer3d, setViewer3d] = useState<Viewer3dTarget | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback((text: string, ms = 2600) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), ms);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  /** 기존 저장소를 그대로 읽어 화면을 새로 고친다 (찍기·만들기·돌아오기 뒤에 부른다) */
  const refresh = useCallback(async () => {
    const [list, saved, walk] = await Promise.all([loadTours(), loadSaved3dScans(), loadLastWalkScan()]);
    toursRef.current = list;
    setTours(list);
    setScans(saved);
    setLastWalk(walk);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const entry = useMemo(
    () =>
      new3dEntry({
        platform: Platform.OS,
        walkNative: isWalkNativeAvailable(),
        arSupported: isArWorldTrackingSupported(),
      }),
    [],
  );
  const walkLine = useMemo(() => new3dWalkLine(lastWalk), [lastWalk]);
  const items = useMemo(() => new3dRecentItems({ tours, scans }), [tours, scans]);

  /* ───────── 찍기 ───────── */

  const openWalkScan = useCallback(() => {
    tick('medium');
    if (!entry.canScan) {
      showNotice(entry.notice ?? '이 기기에서는 찍을 수 없어요');
      return;
    }
    setWalkOpen(true);
  }, [entry, showNotice]);

  /* ───────── 360° 로드뷰 찍기 (지점 360° · 세 바퀴 → 자동 화살표) ───────── */

  const openPointCapture = useCallback(() => {
    tick('medium');
    if (!entry.canScan) {
      showNotice(entry.notice ?? '이 기기에서는 찍을 수 없어요');
      return;
    }
    setPointOpen(true);
  }, [entry, showNotice]);

  const handlePointCreated = useCallback(async () => {
    await refresh();
  }, [refresh]);

  const handlePointOpenTour = useCallback((tourId: string) => {
    setPointOpen(false);
    void refresh();
    setViewer({ tourId, spotId: null });
  }, [refresh]);

  /* ───────── 목록 열기 ───────── */

  const openItem = useCallback(
    (item: New3dItem) => {
      tick('tick');
      if (item.kind === 'tour') {
        setViewer({ tourId: item.id, spotId: null });
        return;
      }
      const found = scans.find((s) => s.id === item.id);
      if (!found) {
        showNotice('3D 파일을 찾지 못했어요');
        return;
      }
      setViewer3d({ usdz: found.usdzUri, saved: found });
    },
    [scans, showNotice],
  );

  /* ───────── 뷰어 안에서 화살표·안 찍힌 곳 ───────── */

  const applyTours = (list: Tour[]) => {
    toursRef.current = list;
    setTours(list);
  };

  const handleAddLink = useCallback(
    async (tourId: string, fromSpotId: string, toSpotId: string, yawDeg: number, bidirectional: boolean) => {
      const res = await addLinkInStore(toursRef.current, tourId, fromSpotId, { toSpotId, yawDeg, bidirectional });
      if (!res.added || !res.tour) return null;
      applyTours(res.list);
      return res.tour;
    },
    [],
  );

  const handleRemoveLink = useCallback(async (tourId: string, spotId: string, linkId: string) => {
    const res = await removeLinkInStore(toursRef.current, tourId, spotId, linkId);
    if (!res.removed || !res.tour) return null;
    applyTours(res.list);
    return res.tour;
  }, []);

  const handleIgnoreGap = useCallback(async (tourId: string, gapId: string) => {
    const res = await ignoreTourGapInStore(toursRef.current, tourId, gapId);
    if (!res.tour) return null;
    applyTours(res.list);
    return res.tour;
  }, []);

  /** 「다시 찍으러 가기」 — 이 도구 안에서 바로 지점 360° 촬영을 다시 연다 */
  const handleReshoot = useCallback(() => {
    tick('tick');
    setViewer(null);
    setPointOpen(true);
  }, []);

  /* ───────── 지연 로드한 화면들 ───────── */

  const WalkScan = walkOpen ? lazyRequire<WalkScanModule>('walkscan', () => require('@/components/WalkScanModal') as WalkScanModule)?.WalkScanModal : null;
  const PointCapture = pointOpen
    ? lazyRequire<PointCaptureModule>('pointcapture', () => require('@/components/PointRoadviewCapture') as PointCaptureModule)?.PointRoadviewCapture
    : null;
  const viewerTour = viewer ? tours.find((t) => t.id === viewer.tourId) ?? null : null;
  const RoadviewViewer = viewerTour
    ? lazyRequire<ViewerModule>('roadviewviewer', () => require('@/components/RoadviewTourViewer') as ViewerModule)?.RoadviewTourViewer
    : null;
  const Viewer3d = viewer3d
    ? lazyRequire<Viewer3dModule>('viewer3d', () => require('@/components/OnDevice3DViewerModal') as Viewer3dModule)?.OnDevice3DViewerModal
    : null;

  return (
    <View style={styles.root}>
      {notice ? (
        <View style={styles.notice}>
          <Ionicons name="checkmark-circle" size={16} color={colors.limeInk} />
          <Text style={styles.noticeText} numberOfLines={2}>
            {notice}
          </Text>
        </View>
      ) : null}

      {entry.notice ? (
        <View style={styles.notice}>
          <Ionicons name="information-circle-outline" size={16} color={colors.limeInk} />
          <Text style={styles.noticeText} numberOfLines={2}>
            {entry.notice}
          </Text>
        </View>
      ) : null}

      {/* ① 360° 로드뷰 찍기 — 이 도구의 주 버튼 (빌드 35: 한 자리씩 세 바퀴 → 파노라마·화살표 자동) */}
      <PressableScale
        onPress={openPointCapture}
        style={styles.scanBtn}
        haptic="medium"
        accessibilityRole="button"
        accessibilityLabel="360° 로드뷰 찍기">
        <Ionicons name="camera-outline" size={28} color={colors.onLime} />
        <View style={styles.btnTextWrap}>
          <Text style={styles.scanTitle}>360° 로드뷰 찍기</Text>
          <Text style={styles.scanSub} numberOfLines={1}>
            한 자리씩 세 바퀴 · 화살표 자동
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={22} color={colors.onLime} />
      </PressableScale>

      {/* ② 걷기 3D 찍기 — 최근 걷기 스캔(AR 커버리지)으로 3D 스캔 */}
      <PressableScale
        onPress={openWalkScan}
        style={styles.roadBtn}
        haptic="medium"
        accessibilityRole="button"
        accessibilityLabel="걷기 3D 찍기">
        <View style={styles.roadIcon}>
          <Ionicons name="walk-outline" size={20} color={colors.limeInk} />
        </View>
        <View style={styles.btnTextWrap}>
          <Text style={styles.roadTitle} numberOfLines={1}>
            걷기 3D 찍기
          </Text>
          <Text style={styles.roadMeta} numberOfLines={1}>
            {walkLine.ready ? `${walkLine.title} · ${walkLine.meta}` : '걸으며 찍어 3D 스캔까지'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.ink3} />
      </PressableScale>

      {/* ③ 만든 것 목록 — 로드뷰(투어) + 저장된 3D */}
      <View style={styles.listHead}>
        <Text style={styles.listTitle}>{new3dListHeading(items.length)}</Text>
      </View>

      {items.length === 0 ? (
        <Text style={styles.empty}>{NEW_3D_EMPTY_TEXT}</Text>
      ) : (
        items.map((item) => (
          <PressableScale
            key={item.key}
            onPress={() => openItem(item)}
            style={styles.row}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel={`${item.title} 열기`}>
            <View style={styles.rowIcon}>
              <Ionicons name={item.kind === 'tour' ? 'compass-outline' : 'cube-outline'} size={20} color={colors.limeInk} />
            </View>
            <View style={styles.btnTextWrap}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {item.title}
              </Text>
              {item.meta ? (
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {item.meta}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
          </PressableScale>
        ))
      )}

      {/* 걷기 스캔(찍기) — AR 라임 커버리지가 있는 그 화면 */}
      {walkOpen && WalkScan ? (
        <WalkScan
          onClose={() => {
            setWalkOpen(false);
            void refresh();
          }}
          onMakeRoadview={() => {
            setWalkOpen(false);
            setPointOpen(true);
          }}
          roomSummary={null}
        />
      ) : null}

      {/* 지점 360° 로드뷰 촬영 — 3링 가이드 · 자동 셔터 · 온디바이스 스티칭 · 자동 화살표 */}
      {pointOpen && PointCapture ? (
        <PointCapture
          visible
          onClose={() => {
            setPointOpen(false);
            void refresh();
          }}
          onCreated={(tourId) => {
            void handlePointCreated();
            void tourId;
          }}
          onOpenTour={handlePointOpenTour}
        />
      ) : null}

      {/* 360° 로드뷰 뷰어 */}
      {viewerTour && RoadviewViewer ? (
        <RoadviewViewer
          visible
          tour={viewerTour}
          initialSpotId={viewer?.spotId ?? null}
          onClose={() => {
            tick('tick');
            setViewer(null);
          }}
          onAddLink={handleAddLink}
          onRemoveLink={handleRemoveLink}
          onIgnoreGap={handleIgnoreGap}
          onReshoot={handleReshoot}
        />
      ) : null}

      {/* 3D 뷰어 — 저장된 3D 스캔 */}
      {viewer3d && Viewer3d ? (
        <Viewer3d
          target={viewer3d}
          onClose={() => setViewer3d(null)}
          onSaved={() => void refresh()}
          onUpdated={() => void refresh()}
          onDeleted={() => void refresh()}
        />
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { gap: sp.md },
    /** 주 버튼 — 이 화면에서 가장 크게 (높이 92) */
    scanBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.md,
      minHeight: 92,
      paddingHorizontal: sp.lg,
      borderRadius: radius.xl,
      backgroundColor: colors.lime,
    },
    btnTextWrap: { flex: 1, minWidth: 0, gap: 3 },
    scanTitle: { fontSize: 24, lineHeight: 30, fontWeight: '900', letterSpacing: -0.4, color: colors.onLime },
    scanSub: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: colors.onLime },
    /** 로드뷰 버튼 — 카드 한 장 */
    roadBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.md,
      minHeight: 76,
      paddingHorizontal: sp.lg,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    roadIcon: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roadTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: colors.ink },
    roadMeta: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.ink3 },
    /** 로드뷰 버튼만 '최근 걷기 스캔 없음'일 때 흐리게 — 찍기(주 버튼)는 늘 또렷하게 둔다 */
    btnOff: { opacity: 0.55 },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: sp.md,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    noticeText: { flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 19, fontWeight: '700', color: colors.limeInk },
    listHead: { flexDirection: 'row', alignItems: 'center', marginTop: sp.sm },
    listTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.ink },
    empty: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.ink3 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.md,
      minHeight: 68,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    rowIcon: {
      width: 38,
      height: 38,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowTitle: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: colors.ink },
    rowMeta: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: colors.ink3 },
  }),
);

export default New3DTool;
