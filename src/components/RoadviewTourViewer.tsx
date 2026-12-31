import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import {
  Animated,
  Modal,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import {
  activeTourGaps,
  isLoopPhotoType,
  normalizeYaw,
  sortedSpots,
  yawFraction,
  type Tour,
  type TourGap,
  type TourLink,
  type TourSpot,
} from '@/domain/tourStore';

/**
 * 360° 로드뷰 투어 뷰어 — 전체화면 몰입
 *
 *  · 순수 React Native(expo-image + 가로 ScrollView)로만 그린다 — WebView·GPU·서버 없음, 크래시 0.
 *  · 360° 사진(equirect·pano)은 사진을 가로로 3장 이어 붙여 끝없이 돌려 본다.
 *  · 일반 사진은 화면에 맞춰 보여 주고, 화살표는 같은 방식으로 사진 위에 놓인다.
 *  · 화살표(yawDeg)는 사진의 정면(가운데)이 0° 기준 — 보고 있는 방향(화면 가운데)의 각도로
 *    「+ 화살표 놓기」를 누르면 그 자리에 다음 지점으로 가는 화살표가 생긴다.
 *  · 화살표를 누르면 이전 화면을 그대로 덮은 채 새 파노라마가 로드되면 짧게 크로스페이드로 이동한다
 *    (검은 화면 없음). 화살표로 이어진 지점·앞뒤 지점 파노라마는 미리 불러 두고 미리 디코드한다.
 */

const ZOOM_STEPS = [1, 1.35, 1.8];
/** 지점 이동 중 이전 화면을 그대로 덮는 고스트 스냅숏 */
type GhostSnap = {
  uri: string;
  /** 직전 스크롤 위치(px, 가로) */
  offset: number;
  imageW: number;
  imageH: number;
  contentW: number;
  imgLeft0: number;
  imageTop: number;
  copies: number;
};

/** 안내를 한 줄 칩에 넣을 짧은 이름 — 상세 카드 제목(title)은 길어도 칩은 접히지 않게 */
function gapChipLabel(g: TourGap): string {
  if (g.title === '360°가 덜 찬 지점') return '360° 덜 참';
  if (g.title === '프레임이 부족한 지점') return '프레임 부족';
  if (g.title === '시작 쪽 안 찍힌 구간' || g.title === '마무리 쪽 안 찍힌 구간') return '안 찍힌 구간';
  return g.title;
}

const HAPTIC_TICK = () => {
  if (Platform.OS !== 'web') {
    try {
      Haptics.selectionAsync().catch(() => {});
    } catch {
      /* 무시 */
    }
  }
};

type Props = {
  visible: boolean;
  tour: Tour | null;
  initialSpotId?: string | null;
  onClose: () => void;
  onAddLink: (
    tourId: string,
    fromSpotId: string,
    toSpotId: string,
    yawDeg: number,
    bidirectional: boolean,
  ) => Promise<Tour | null>;
  onRemoveLink: (tourId: string, spotId: string, linkId: string) => Promise<Tour | null>;
  /** 안 찍힌 곳을 「여기는 안 찍어요」로 닫는다 — 투어에 저장되어 다시 뜨지 않는다 */
  onIgnoreGap?: (tourId: string, gapId: string) => Promise<Tour | null>;
  /** 「다시 찍으러 가기」 — 걷기 스캔 화면으로 보낸다 */
  onReshoot?: (tourId: string) => void;
};

export function RoadviewTourViewer({
  visible,
  tour,
  initialSpotId,
  onClose,
  onAddLink,
  onRemoveLink,
  onIgnoreGap,
  onReshoot,
}: Props) {
  const [live, setLive] = useState<Tour | null>(tour);
  const [spotId, setSpotId] = useState<string | null>(null);
  const [zoomIdx, setZoomIdx] = useState(0);
  const [connectOpen, setConnectOpen] = useState(false);
  const [bidirectional, setBidirectional] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [win, setWin] = useState({ width: 390, height: 700 });
  const [ratio, setRatio] = useState(0);
  /** 안 찍힌 곳 안내 — 기본은 한 줄 칩, 누르면 상세 카드로 펼친다 */
  const [gapOpen, setGapOpen] = useState(false);
  /** 지점 이동 중 새 파노라마가 로드될 때까지 이전 화면을 덮는 고스트 */
  const [ghost, setGhost] = useState<GhostSnap | null>(null);
  /** 도착했을 때 바라볼 방향(도) — 걸어간 방향을 그대로 본 채 도착한다 (지점마다 같은 월드 방위) */
  const [arrivalYaw, setArrivalYaw] = useState(0);
  /** 「지도 · 자동 연결」 시트 */
  const [mapOpen, setMapOpen] = useState(false);

  const scrollRef = useRef<ScrollViewInstance>(null);
  const offsetRef = useRef(0);
  const geometryRef = useRef({ contentW: 1, originX: 0, imageW: 1 });
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ghostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 고스트가 아직 떠 있는지(새 파노라마 로드 전) — onLoad 가 오면 크로스페이드로 걷는다 */
  const pendingReveal = useRef(false);
  const ghostOpacity = useRef(new Animated.Value(1)).current;
  const jumpScale = useRef(new Animated.Value(1)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setLive(tour);
  }, [tour]);

  const spots = useMemo(() => (live ? sortedSpots(live) : []), [live]);
  const current: TourSpot | null = useMemo(() => {
    if (!spots.length) return null;
    return spots.find((s) => s.id === spotId) ?? spots[0];
  }, [spots, spotId]);
  // 안 찍힌 곳 — 닫지 않은 것만. 지금 지점과 가까운 것을 먼저 보여 준다
  const activeGaps = useMemo(() => (live ? activeTourGaps(live) : []), [live]);
  const shownGap: TourGap | null = useMemo(() => {
    if (!activeGaps.length) return null;
    return activeGaps.find((g) => g.nearSpotId === current?.id) ?? activeGaps[0];
  }, [activeGaps, current?.id]);

  // 뷰어를 열 때 시작 지점 정하기
  useEffect(() => {
    if (!visible || !tour) return;
    const first = initialSpotId ?? tour.spots[0]?.id ?? null;
    setSpotId((cur) => (cur && tour.spots.some((s) => s.id === cur) ? cur : first));
    setZoomIdx(0);
    setConnectOpen(false);
    setGapOpen(false);
    setMapOpen(false);
    setArrivalYaw(0);
    setNotice(null);
    setGhost(null);
    pendingReveal.current = false;
    if (ghostTimer.current) {
      clearTimeout(ghostTimer.current);
      ghostTimer.current = null;
    }
    ghostOpacity.setValue(1);
    jumpScale.setValue(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, tour?.id]);

  // 화살표 깜빡임 (살짝 커졌다 작아지며 눈에 띄게)
  useEffect(() => {
    if (!visible) return;
    const loopAnim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    loopAnim.start();
    return () => loopAnim.stop();
  }, [visible, pulse]);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (ghostTimer.current) clearTimeout(ghostTimer.current);
    },
    [],
  );

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2200);
  }, []);

  /** 새 파노라마가 로드되면(또는 오래 걸리면) 고스트를 짧게 걷어 낸다 — 지점 이동 중 검은 화면 방지 */
  const revealGhost = useCallback(() => {
    if (ghostTimer.current) {
      clearTimeout(ghostTimer.current);
      ghostTimer.current = null;
    }
    if (!pendingReveal.current) return;
    pendingReveal.current = false;
    Animated.timing(ghostOpacity, { toValue: 0, duration: 420, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setGhost(null);
    });
  }, [ghostOpacity]);

  // 지점이 바뀌면 비율·스크롤을 새로 잡고, 펼쳐 둔 안내 카드는 접는다
  useEffect(() => {
    setRatio(current && current.width && current.height ? current.width / current.height : 0);
    offsetRef.current = 0;
    setGapOpen(false);
  }, [current?.id]);

  // 미리 불러올 이웃 지점 — 화살표로 이어진 지점(먼저 디코드) + 앞뒤 칩 지점(캐시만)
  const neighborKey = useMemo(() => {
    if (!visible || !live || !current) return '';
    const idx = spots.findIndex((s) => s.id === current.id);
    const linked = new Set<string>();
    for (const l of current.links) linked.add(l.toSpotId);
    linked.delete(current.id);
    const cache = new Set<string>(linked);
    if (idx > 0) cache.add(spots[idx - 1].id);
    if (idx >= 0 && idx + 1 < spots.length) cache.add(spots[idx + 1].id);
    cache.delete(current.id);
    const decode = spots.filter((s) => linked.has(s.id) && s.photoUri).map((s) => s.photoUri).slice(0, 3);
    const all = spots.filter((s) => cache.has(s.id) && s.photoUri).map((s) => s.photoUri);
    return JSON.stringify({ decode, all });
  }, [visible, live, current, spots]);

  useEffect(() => {
    if (!neighborKey) return;
    let all: string[] = [];
    try {
      all = (JSON.parse(neighborKey) as { all: string[] }).all;
    } catch {
      return;
    }
    if (!all.length) return;
    try {
      const p = Image.prefetch(all, 'memory-disk');
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* 미리 불러오기 실패는 무시 — 이동할 때 그때 불러온다 */
    }
  }, [neighborKey]);

  if (!visible || !live || !current) return null;

  let preloadUris: string[] = [];
  if (neighborKey) {
    try {
      preloadUris = (JSON.parse(neighborKey) as { decode: string[] }).decode;
    } catch {
      preloadUris = [];
    }
  }

  const loop = isLoopPhotoType(current.photoType);
  const stageW = Math.max(1, win.width);
  const stageH = Math.max(1, win.height);

  // 사진 비율(w/h) — 불러오기 전에는 저장해 둔 값, 그것도 없으면 360°는 2:1, 일반은 4:3
  const effRatio = ratio || (current.width && current.height ? current.width / current.height : 0) || (loop ? 2 : 1.33);
  const zoom = ZOOM_STEPS[zoomIdx] ?? 1;

  let imageH: number;
  let imageW: number;
  if (loop) {
    imageH = stageH;
    imageW = Math.max(1, Math.round(stageH * effRatio * zoom));
  } else {
    // 일반 사진: 화면 안에 다 들어오게 맞추고, 확대하면 가로로 밀어 볼 수 있다
    const fitW = Math.min(stageW, stageH * effRatio);
    const fitH = fitW / effRatio;
    imageW = Math.max(1, Math.round(fitW * zoom));
    imageH = Math.max(1, Math.round(fitH * zoom));
  }
  const copies = loop ? 3 : 1;
  const contentW = loop ? imageW * 3 : Math.max(stageW, imageW);
  const imgLeft0 = loop ? 0 : Math.round((contentW - imageW) / 2);
  // 지점 이동으로 들어오면 걸어간 방향(arrivalYaw)이 화면 가운데 오게, 처음/칩 이동은 정면(0°)이 오게 연다
  const initOffset = Math.max(
    0,
    Math.min(
      Math.max(0, contentW - stageW),
      imgLeft0 + yawFraction(arrivalYaw) * imageW - stageW / 2,
    ),
  );
  geometryRef.current = { contentW, originX: imgLeft0, imageW };

  const currentYaw = () => {
    const g = geometryRef.current;
    return normalizeYaw(((offsetRef.current + stageW / 2 - g.originX) / g.imageW) * 360);
  };

  const recenter = (x: number) => {
    if (!loop) return;
    if (x < imageW * 0.5) scrollRef.current?.scrollTo({ x: x + imageW, animated: false });
    else if (x > imageW * 1.5) scrollRef.current?.scrollTo({ x: x - imageW, animated: false });
  };

  /** 화살표로 이동 — arrivalDeg 는 도착한 뒤 바라볼 방향(걸어간 방향). 칩 이동은 null(정면 0°) */
  const jumpToSpot = (nextId: string, arrivalDeg: number | null = null) => {
    if (!nextId || nextId === current.id) return;
    HAPTIC_TICK();
    setConnectOpen(false);
    setMapOpen(false);
    if (ghostTimer.current) {
      clearTimeout(ghostTimer.current);
      ghostTimer.current = null;
    }
    // 지금 보이는 화면을 그대로 덮는 고스트로 남긴다 — 새 파노라마가 로드되면 350~500ms 크로스페이드로 걷힌다
    if (!pendingReveal.current) {
      setGhost({
        uri: current.photoUri,
        offset: offsetRef.current,
        imageW,
        imageH,
        contentW,
        imgLeft0,
        imageTop: Math.round((stageH - imageH) / 2),
        copies,
      });
      ghostOpacity.setValue(1);
    }
    pendingReveal.current = true;
    // 로드가 아주 늦어도 검은 화면에 갇히지 않게 — 이 시간이 지나면 고스트를 걷는다
    ghostTimer.current = setTimeout(() => revealGhost(), 2500);
    setArrivalYaw(normalizeYaw(arrivalDeg ?? 0));
    offsetRef.current = 0;
    setSpotId(nextId);
    setZoomIdx(0);
    jumpScale.setValue(0.985);
    Animated.timing(jumpScale, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  };

  const addLinkTo = async (toSpotId: string) => {
    if (busy || !live) return;
    setBusy(true);
    try {
      const yaw = currentYaw();
      const updated = await onAddLink(live.id, current.id, toSpotId, yaw, bidirectional);
      if (updated) {
        setLive(updated);
        setConnectOpen(false);
        showNotice('화살표를 놓았어요');
      }
    } finally {
      setBusy(false);
    }
  };

  const removeLinkById = async (linkId: string) => {
    if (busy || !live) return;
    setBusy(true);
    try {
      const updated = await onRemoveLink(live.id, current.id, linkId);
      if (updated) {
        setLive(updated);
        showNotice('화살표를 지웠어요');
      }
    } finally {
      setBusy(false);
    }
  };

  /** 안 찍힌 곳 닫기 — 한 번 닫으면 투어를 다시 열어도 안 뜨다 */
  const ignoreGap = async (gapId: string) => {
    if (busy || !live || !onIgnoreGap) return;
    setBusy(true);
    try {
      const updated = await onIgnoreGap(live.id, gapId);
      if (updated) {
        setLive(updated);
        showNotice('이 구간은 다시 안내하지 않아요');
      }
    } finally {
      setBusy(false);
    }
  };

  const otherSpots = spots.filter((s) => s.id !== current.id);
  const floors = Array.from(new Set(spots.map((s) => s.floor).filter((f) => !!f)));
  const autoWalk = spots.reduce((n, s) => n + s.links.filter((l) => !l.kind || l.kind === 'walk').length, 0);
  const autoStairs = spots.reduce((n, s) => n + s.links.filter((l) => l.kind === 'stairs_up' || l.kind === 'stairs_down').length, 0);
  const spotIndexNow = Math.max(0, spots.findIndex((s) => s.id === current.id));
  const hasMap = spots.some((s) => typeof s.wx === 'number' && typeof s.wz === 'number');
  const existingTargets = new Set(current.links.map((l) => l.toSpotId));
  const pulseScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const pulseOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });
  const imageTop = loop ? 0 : Math.round((stageH - imageH) / 2);
  const hotspotTop = imageTop + Math.round(imageH * (loop ? 0.6 : 0.55));

  const renderHotspot = (link: TourLink, copy: number, key: string) => {
    const x = imgLeft0 + copy * imageW + yawFraction(link.yawDeg) * imageW;
    const stair = link.kind === 'stairs_up' || link.kind === 'stairs_down';
    return (
      <Animated.View
        key={key}
        pointerEvents="box-none"
        style={[
          styles.hotspotWrap,
          { left: x - 68, top: hotspotTop, opacity: pulseOpacity, transform: [{ scale: pulseScale }] },
        ]}
      >
        <PressableScale
          onPress={() => jumpToSpot(link.toSpotId, link.yawDeg)}
          style={styles.hotspot}
          haptic="medium"
          pressedScale={0.9}
          accessibilityRole="button"
          accessibilityLabel={`${link.label || '다음 지점'}로 이동`}
        >
          {stair ? (
            <MaterialCommunityIcons name={link.kind === 'stairs_up' ? 'stairs-up' : 'stairs-down'} size={30} color={colors.onLime} />
          ) : (
            <Ionicons name="arrow-up" size={28} color={colors.onLime} />
          )}
        </PressableScale>
        <View style={styles.hotspotLabel}>
          <Text style={styles.hotspotLabelText} numberOfLines={1}>
            {link.label || '이동'}
          </Text>
        </View>
      </Animated.View>
    );
  };

  const hotspotNodes: React.ReactNode[] = [];
  for (let c = 0; c < copies; c += 1) {
    for (const link of current.links) {
      if (!spots.some((s) => s.id === link.toSpotId)) continue;
      hotspotNodes.push(renderHotspot(link, c, `${link.id}-${c}`));
    }
  }

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
      <StatusBar hidden />
      <View style={styles.root}>
        <View
          style={styles.stage}
          onLayout={(e) => setWin({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        >
          <Animated.View style={[styles.stageInner, { transform: [{ scale: jumpScale }] }]}>
            <ScrollView
              key={`${current.id}-${zoomIdx}-${effRatio.toFixed(2)}`}
              ref={scrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              bounces={loop}
              contentOffset={{ x: initOffset, y: 0 }}
              scrollEnabled={loop || imageW > stageW}
              onScroll={(e) => {
                offsetRef.current = e.nativeEvent.contentOffset.x;
              }}
              onMomentumScrollEnd={(e) => recenter(e.nativeEvent.contentOffset.x)}
              onScrollEndDrag={(e) => recenter(e.nativeEvent.contentOffset.x)}
              scrollEventThrottle={16}
              style={{ width: stageW, height: stageH }}
              contentContainerStyle={{ width: contentW, height: stageH }}
            >
              <View style={{ width: contentW, height: stageH }}>
                {Array.from({ length: copies }).map((_, c) => (
                  <Image
                    key={`img-${c}`}
                    source={{ uri: current.photoUri }}
                    style={[styles.photo, { left: imgLeft0 + c * imageW, width: imageW, height: imageH, top: Math.round((stageH - imageH) / 2) }]}
                    contentFit="fill"
                    cachePolicy="memory-disk"
                    transition={120}
                    onLoad={(e) => {
                      const w = e.source?.width ?? 0;
                      const h = e.source?.height ?? 0;
                      if (w > 0 && h > 0) setRatio(w / h);
                      if (c === 0) revealGhost();
                    }}
                    onError={() => {
                      if (c === 0) revealGhost();
                    }}
                  />
                ))}
                {hotspotNodes}
              </View>
            </ScrollView>
          </Animated.View>

          {/* 지점 이동 중 — 새 파노라마가 로드될 때까지 이전 화면을 그대로 덮어 검은 화면을 없앤다 */}
          {ghost ? (
            <Animated.View pointerEvents="none" style={[styles.ghostLayer, { opacity: ghostOpacity }]}>
              {Array.from({ length: ghost.copies }).map((_, c) => (
                <Image
                  key={`ghost-${c}`}
                  source={{ uri: ghost.uri }}
                  style={[
                    styles.photo,
                    {
                      left: ghost.imgLeft0 + c * ghost.imageW - ghost.offset,
                      top: ghost.imageTop,
                      width: ghost.imageW,
                      height: ghost.imageH,
                    },
                  ]}
                  contentFit="fill"
                  cachePolicy="memory-disk"
                  transition={0}
                />
              ))}
            </Animated.View>
          ) : null}

          {/* 다음 지점 파노라마 미리 디코드 — 화살표로 이어진 지점(투명 레이어) */}
          {preloadUris.length > 0 ? (
            <View pointerEvents="none" style={styles.preloadLayer}>
              {preloadUris.map((uri) => (
                <Image
                  key={`preload-${uri}`}
                  source={{ uri }}
                  style={{ width: stageW, height: stageH }}
                  contentFit="fill"
                  cachePolicy="memory-disk"
                  transition={0}
                />
              ))}
            </View>
          ) : null}

          {/* 위쪽: 현재 지점 · 나오기 */}
          <SafeAreaView edges={['top']} style={styles.topOverlay} pointerEvents="box-none">
            <View style={styles.topBar}>
              <View style={styles.spotBadge}>
                {current.floor ? (
                  <View style={styles.floorPill}>
                    <Text style={styles.floorPillText}>{current.floor}</Text>
                  </View>
                ) : null}
                <Text style={styles.spotBadgeText} numberOfLines={1}>
                  {current.name}
                </Text>
              </View>
              <PressableScale onPress={onClose} style={styles.exitBtn} haptic="light" accessibilityLabel="투어 나오기">
                <Ionicons name="close" size={18} color="#FFFFFF" />
                <Text style={styles.exitText}>나오기</Text>
              </PressableScale>
            </View>
            <View style={styles.subRow} pointerEvents="box-none">
              <Text style={styles.subText} numberOfLines={1}>
                지점 {spotIndexNow + 1} / {spots.length} · 켜진 화살표 {current.links.length}개 ({autoWalk + autoStairs > 0 ? '위치로 자동' : '직접'})
              </Text>
              <PressableScale
                onPress={() => {
                  HAPTIC_TICK();
                  setConnectOpen(false);
                  setMapOpen((v) => !v);
                }}
                style={[styles.mapBtn, mapOpen && styles.mapBtnOn]}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel="지도 · 자동 연결"
              >
                <Ionicons name="map-outline" size={14} color={mapOpen ? colors.onLime : '#FFFFFF'} />
                <Text style={[styles.mapBtnText, mapOpen && styles.mapBtnTextOn]}>지도 · 자동 연결</Text>
              </PressableScale>
            </View>
            {notice ? (
              <View style={styles.notice}>
                <Ionicons name="checkmark-circle" size={15} color={colors.lime} />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}
            {shownGap ? (
              gapOpen ? (
                <View style={styles.gapCard}>
                  <View style={styles.gapHead}>
                    <Ionicons name="alert-circle-outline" size={18} color={colors.lime} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.gapTitle} numberOfLines={1}>
                        {shownGap.floor ? `${shownGap.floor} · ` : ''}
                        {shownGap.title}
                      </Text>
                      <Text style={styles.gapHint}>{shownGap.hint}</Text>
                    </View>
                    <View style={styles.gapHeadBtns}>
                      <PressableScale
                        onPress={() => {
                          HAPTIC_TICK();
                          setGapOpen(false);
                        }}
                        style={styles.gapClose}
                        haptic="light"
                        accessibilityLabel="안내 접기"
                      >
                        <Ionicons name="chevron-up" size={16} color="#FFFFFF" />
                      </PressableScale>
                      <PressableScale
                        onPress={() => void ignoreGap(shownGap.id)}
                        style={styles.gapClose}
                        haptic="light"
                        accessibilityLabel="닫기 — 다시 안 띄우기"
                      >
                        <Ionicons name="close" size={16} color="#FFFFFF" />
                      </PressableScale>
                    </View>
                  </View>
                  <View style={styles.gapBtnRow}>
                    <PressableScale
                      onPress={() => void ignoreGap(shownGap.id)}
                      style={[styles.gapGhost, busy && { opacity: 0.6 }]}
                      haptic="light"
                      disabled={busy}
                    >
                      <Ionicons name="eye-off-outline" size={14} color="#D9DDE1" />
                      <Text style={styles.gapGhostText}>여기는 안 찍어요</Text>
                    </PressableScale>
                    {onReshoot ? (
                      <PressableScale onPress={() => onReshoot(live.id)} style={styles.gapLime} haptic="medium">
                        <Ionicons name="walk-outline" size={15} color={colors.onLime} />
                        <Text style={styles.gapLimeText}>다시 찍으러 가기</Text>
                      </PressableScale>
                    ) : null}
                  </View>
                  {activeGaps.length > 1 ? (
                    <Text style={styles.gapMore}>안 찍힌 곳이 더 있어요 · {activeGaps.length}곳</Text>
                  ) : null}
                </View>
              ) : (
                <View style={styles.gapChipRow}>
                  <PressableScale
                    onPress={() => {
                      HAPTIC_TICK();
                      setGapOpen(true);
                    }}
                    style={styles.gapChip}
                    haptic="light"
                    accessibilityRole="button"
                    accessibilityLabel={`${shownGap.title} 안내 펼치기`}
                  >
                    <Ionicons name="alert-circle-outline" size={15} color={colors.lime} />
                    <Text style={styles.gapChipText} numberOfLines={1}>
                      {shownGap.floor ? `${shownGap.floor} · ` : ''}
                      {gapChipLabel(shownGap)}
                      {activeGaps.length > 1 ? ` · ${activeGaps.length}곳` : ''}
                    </Text>
                    <Ionicons name="chevron-down" size={14} color="#B8BEC5" />
                  </PressableScale>
                </View>
              )
            ) : null}
          </SafeAreaView>

          {/* 아래쪽: 지점 칩 · 줌 · 화살표 놓기 */}
          <SafeAreaView edges={['bottom']} style={styles.bottomOverlay} pointerEvents="box-none">
            {mapOpen ? (
              <View style={styles.sheet}>
                <View style={styles.sheetHead}>
                  <Text style={styles.sheetTitle}>지점 지도 · 화살표 자동 연결</Text>
                  <PressableScale onPress={() => setMapOpen(false)} style={styles.sheetClose} haptic="light" accessibilityLabel="지도 닫기">
                    <Ionicons name="close" size={16} color="#FFFFFF" />
                  </PressableScale>
                </View>
                <Text style={styles.mapLead}>
                  촬영 때 폰이 기록한 위치·높이(ARKit 자세)로 2.4m 안 이웃 지점을 자동으로 잇고, 높이가 0.6m 이상 다르면{' '}
                  <Text style={styles.mapLeadOn}>계단 ↑/↓</Text>로 판단해요. 화살표를 손으로 그리지 않아요.
                </Text>
                {hasMap ? (
                  (() => {
                    const MAP_W = Math.max(240, stageW - 60);
                    const MAP_H = 250;
                    const pts = spots
                      .filter((sp) => typeof sp.wx === 'number' && typeof sp.wz === 'number')
                      .map((sp) => ({ sp, x: sp.wx as number, z: sp.wz as number }));
                    const xs = pts.map((q) => q.x);
                    const zs = pts.map((q) => q.z);
                    const minX = Math.min(...xs);
                    const maxX = Math.max(...xs);
                    const minZ = Math.min(...zs);
                    const maxZ = Math.max(...zs);
                    const pad = 34;
                    const spanX = Math.max(0.5, maxX - minX);
                    const spanZ = Math.max(0.5, maxZ - minZ);
                    const sc = Math.min((MAP_W - pad * 2) / spanX, (MAP_H - pad * 2) / spanZ);
                    const ox = (MAP_W - spanX * sc) / 2;
                    const oz = (MAP_H - spanZ * sc) / 2;
                    const P = (q: { x: number; z: number }) => ({
                      x: ox + (q.x - minX) * sc,
                      y: oz + (q.z - minZ) * sc, // 월드 −Z(정면)가 위
                    });
                    const posById = new Map<string, { x: number; y: number }>();
                    for (const q of pts) posById.set(q.sp.id, P(q));
                    const segs: React.ReactNode[] = [];
                    const drawn = new Set<string>();
                    for (const q of pts) {
                      for (const l of q.sp.links) {
                        const a = posById.get(q.sp.id);
                        const b = posById.get(l.toSpotId);
                        if (!a || !b) continue;
                        const key = q.sp.id < l.toSpotId ? `${q.sp.id}|${l.toSpotId}` : `${l.toSpotId}|${q.sp.id}`;
                        if (drawn.has(key)) continue;
                        drawn.add(key);
                        const dx = b.x - a.x;
                        const dy = b.y - a.y;
                        const len = Math.hypot(dx, dy);
                        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
                        const stair = l.kind === 'stairs_up' || l.kind === 'stairs_down';
                        const mx = (a.x + b.x) / 2;
                        const my = (a.y + b.y) / 2;
                        if (!stair) {
                          segs.push(
                            <View
                              key={`seg-${key}`}
                              pointerEvents="none"
                              style={[styles.mapLine, { left: mx - len / 2, top: my - 1, width: len, transform: [{ rotate: `${ang}deg` }] }]}
                            />,
                          );
                        } else {
                          const dots = Math.max(3, Math.round(len / 12));
                          for (let k = 0; k < dots; k += 1) {
                            const t = (k + 0.5) / dots;
                            segs.push(
                              <View
                                key={`dot-${key}-${k}`}
                                pointerEvents="none"
                                style={[styles.mapDot, { left: a.x + dx * t - 2.5, top: a.y + dy * t - 2.5 }]}
                              />,
                            );
                          }
                        }
                      }
                    }
                    return (
                      <View style={[styles.mapBox, { width: MAP_W, height: MAP_H }]}>
                        {segs}
                        {pts.map((q) => {
                          const p = posById.get(q.sp.id)!;
                          const on = q.sp.id === current.id;
                          return (
                            <PressableScale
                              key={`node-${q.sp.id}`}
                              onPress={() => jumpToSpot(q.sp.id, null)}
                              style={[styles.mapNode, on && styles.mapNodeOn, { left: p.x - 16, top: p.y - 16 }]}
                              haptic="light"
                              accessibilityLabel={`${q.sp.name} 로 이동`}
                            >
                              <Text style={[styles.mapNodeText, on && styles.mapNodeTextOn]}>{q.sp.order + 1}</Text>
                            </PressableScale>
                          );
                        })}
                      </View>
                    );
                  })()
                ) : (
                  <Text style={styles.sheetHint}>이 투어에는 지점 위치가 없어 지도를 그릴 수 없어요.</Text>
                )}
                <View style={styles.mapLegendRow}>
                  <View style={styles.mapLegendLine} />
                  <Text style={styles.mapLegendText}>걷기 화살표 {autoWalk}개</Text>
                  <View style={styles.mapLegendDots}>
                    <View style={styles.mapDot} />
                    <View style={styles.mapDot} />
                    <View style={styles.mapDot} />
                  </View>
                  <Text style={styles.mapLegendText}>계단 {autoStairs}개 (높이 차 ≥ 0.6m)</Text>
                </View>
                {floors.length > 1 ? (
                  <View style={styles.mapFloorRow}>
                    {floors.map((f) => {
                      const first = spots.find((sp) => sp.floor === f);
                      const on = current.floor === f;
                      return (
                        <PressableScale
                          key={`mapfloor-${f}`}
                          onPress={() => first && jumpToSpot(first.id, null)}
                          style={[styles.floorChip, on && styles.floorChipOn]}
                          haptic="light"
                        >
                          <Text style={[styles.floorChipText, on && styles.floorChipTextOn]}>{f}</Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}

            {connectOpen ? (
              <View style={styles.sheet}>
                <View style={styles.sheetHead}>
                  <Text style={styles.sheetTitle}>지금 보는 방향에 화살표 놓기</Text>
                  <PressableScale onPress={() => setConnectOpen(false)} style={styles.sheetClose} haptic="light">
                    <Ionicons name="close" size={16} color="#FFFFFF" />
                  </PressableScale>
                </View>
                {otherSpots.length === 0 ? (
                  <Text style={styles.sheetHint}>다른 지점을 먼저 찍어 주세요.</Text>
                ) : (
                  <View style={styles.sheetChipRow}>
                    {otherSpots.map((s) => {
                      const exists = existingTargets.has(s.id);
                      return (
                        <PressableScale
                          key={s.id}
                          onPress={() => void addLinkTo(s.id)}
                          style={[styles.sheetChip, exists && styles.sheetChipOn]}
                          haptic="light"
                          disabled={busy}
                        >
                          <Text style={styles.sheetChipText} numberOfLines={1}>
                            {s.floor ? `${s.floor} · ` : ''}
                            {s.name}
                          </Text>
                          <Ionicons name={exists ? 'refresh' : 'arrow-forward'} size={14} color={colors.lime} />
                        </PressableScale>
                      );
                    })}
                  </View>
                )}
                <PressableScale
                  onPress={() => {
                    HAPTIC_TICK();
                    setBidirectional((v) => !v);
                  }}
                  style={styles.toggleRow}
                  haptic="none"
                >
                  <Ionicons
                    name={bidirectional ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={bidirectional ? colors.lime : '#B8BEC5'}
                  />
                  <Text style={styles.toggleText}>반대쪽 지점에도 돌아오는 화살표 만들기</Text>
                </PressableScale>
                {current.links.length > 0 ? (
                  <View style={styles.linkList}>
                    {current.links.map((l) => (
                      <PressableScale
                        key={l.id}
                        onPress={() => void removeLinkById(l.id)}
                        style={styles.linkItem}
                        haptic="light"
                      >
                        <Text style={styles.linkItemText} numberOfLines={1}>
                          {l.label || '이동'} · {Math.round(l.yawDeg)}°
                        </Text>
                        <Ionicons name="trash-outline" size={14} color="#FF8072" />
                      </PressableScale>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {floors.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.floorRow}
                style={styles.chipScroll}
              >
                {floors.map((f) => {
                  const on = current.floor === f;
                  return (
                    <PressableScale
                      key={`floor-${f}`}
                      onPress={() => {
                        const first = spots.find((sp) => sp.floor === f);
                        if (first) jumpToSpot(first.id, null);
                      }}
                      style={[styles.floorChip, on && styles.floorChipOn]}
                      haptic="light"
                      accessibilityRole="button"
                      accessibilityLabel={`${f} 보기`}
                    >
                      <Text style={[styles.floorChipText, on && styles.floorChipTextOn]}>{f}</Text>
                    </PressableScale>
                  );
                })}
              </ScrollView>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
              style={styles.chipScroll}
            >
              {spots.map((s) => {
                const on = s.id === current.id;
                return (
                  <PressableScale
                    key={s.id}
                    onPress={() => jumpToSpot(s.id, null)}
                    style={[styles.chip, on && styles.chipOn]}
                    haptic="light"
                  >
                    {s.floor ? <Text style={[styles.chipFloor, on && styles.chipTextOn]}>{s.floor}</Text> : null}
                    <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
                      {s.name}
                    </Text>
                  </PressableScale>
                );
              })}
            </ScrollView>

            <View style={styles.controlRow}>
              <PressableScale
                onPress={() => {
                  HAPTIC_TICK();
                  setZoomIdx((i) => Math.max(0, i - 1));
                }}
                style={[styles.roundBtn, zoomIdx === 0 && styles.roundBtnOff]}
                haptic="light"
                accessibilityLabel="축소"
              >
                <Ionicons name="remove" size={20} color="#FFFFFF" />
              </PressableScale>
              <Text style={styles.zoomText}>{zoom.toFixed(1)}×</Text>
              <PressableScale
                onPress={() => {
                  HAPTIC_TICK();
                  setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1));
                }}
                style={[styles.roundBtn, zoomIdx === ZOOM_STEPS.length - 1 && styles.roundBtnOff]}
                haptic="light"
                accessibilityLabel="확대"
              >
                <Ionicons name="add" size={20} color="#FFFFFF" />
              </PressableScale>

              {connectOpen ? (
                <PressableScale
                  onPress={() => {
                    HAPTIC_TICK();
                    setConnectOpen(false);
                  }}
                  style={[styles.connectBtn, styles.connectBtnOn]}
                  haptic="light"
                >
                  <Ionicons name="add-circle-outline" size={18} color="#0E0F10" />
                  <Text style={[styles.connectText, styles.connectTextOn]}>화살표 놓기</Text>
                </PressableScale>
              ) : (
                <PressableScale
                  onPress={() => {
                    HAPTIC_TICK();
                    setConnectOpen(true);
                  }}
                  style={styles.connectBtn}
                  haptic="light"
                >
                  <Ionicons name="add-circle-outline" size={18} color={colors.lime} />
                  <Text style={styles.connectText}>화살표 놓기</Text>
                </PressableScale>
              )}
            </View>

            <Text style={styles.hint} numberOfLines={1}>
              {current.links.length > 0
                ? loop
                  ? '좌우로 둘러보고 화살표로 이동해요'
                  : '화살표를 누르면 그 지점으로 이동합니다'
                : '「화살표 놓기」로 다음 지점을 이어 주세요'}
            </Text>
          </SafeAreaView>
        </View>
      </View>
    </Modal>
  );
}

const colors = {
  lime: '#C8FF3E',
  onLime: '#0E0F10',
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  stage: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  stageInner: { flex: 1 },
  photo: { position: 'absolute' },
  ghostLayer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' },
  preloadLayer: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  hotspotWrap: { position: 'absolute', width: 136, alignItems: 'center' },
  hotspot: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(200,255,62,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.9)',
    shadowColor: '#C8FF3E',
    shadowOpacity: 0.9,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  hotspotLabel: {
    marginTop: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.6)',
    maxWidth: 136,
  },
  hotspotLabelText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  topOverlay: { position: 'absolute', top: 0, left: 0, right: 0 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  spotBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '64%',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.45)',
  },
  floorPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: colors.lime,
  },
  floorPillText: { color: colors.onLime, fontSize: 11, fontWeight: '800' },
  spotBadgeText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', flexShrink: 1 },
  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  exitText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.55)',
  },
  noticeText: { color: colors.lime, fontSize: 13, fontWeight: '800' },
  gapChipRow: { flexDirection: 'row', paddingHorizontal: 14, marginTop: 8 },
  gapChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.45)',
    maxWidth: '100%',
  },
  gapChipText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800', flexShrink: 1 },
  gapHeadBtns: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gapCard: {
    marginHorizontal: 14,
    marginTop: 8,
    padding: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(14,15,16,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.45)',
    gap: 8,
  },
  gapHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  gapTitle: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  gapHint: { color: '#D9DDE1', fontSize: 13, fontWeight: '600', lineHeight: 18, marginTop: 2 },
  gapClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  gapBtnRow: { flexDirection: 'row', gap: 8 },
  gapGhost: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  gapGhostText: { color: '#D9DDE1', fontSize: 13.5, fontWeight: '800' },
  gapLime: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: colors.lime,
  },
  gapLimeText: { color: colors.onLime, fontSize: 13.5, fontWeight: '800' },
  gapMore: { color: '#B8BEC5', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  bottomOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: 6 },
  sheet: {
    marginHorizontal: 14,
    marginBottom: 10,
    padding: 14,
    borderRadius: 20,
    backgroundColor: 'rgba(14,15,16,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.4)',
    gap: 10,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sheetTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', flex: 1 },
  sheetClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  sheetHint: { color: '#B8BEC5', fontSize: 13 },
  sheetChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sheetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    maxWidth: '100%',
  },
  sheetChipOn: { borderColor: 'rgba(200,255,62,0.6)', backgroundColor: 'rgba(200,255,62,0.12)' },
  sheetChipText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  toggleText: { color: '#D9DDE1', fontSize: 13, fontWeight: '600', flex: 1 },
  linkList: { gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.16)', paddingTop: 8 },
  linkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  linkItemText: { color: '#D9DDE1', fontSize: 13, fontWeight: '700', flex: 1 },
  chipScroll: { flexGrow: 0 },
  chipRow: { gap: 8, paddingHorizontal: 14, paddingBottom: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  chipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
  chipFloor: { color: '#B8BEC5', fontSize: 11.5, fontWeight: '800' },
  chipText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  chipTextOn: { color: colors.onLime },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 4,
  },
  roundBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  roundBtnOff: { opacity: 0.4 },
  zoomText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', minWidth: 44, textAlign: 'center' },
  connectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.55)',
  },
  connectBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
  connectText: { color: colors.lime, fontSize: 14, fontWeight: '800' },
  connectTextOn: { color: colors.onLime },
  hint: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 24,
    paddingTop: 6,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    marginTop: 6,
  },
  subText: { flex: 1, color: 'rgba(255,255,255,0.86)', fontSize: 12.5, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 4 },
  mapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.26)',
  },
  mapBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
  mapBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  mapBtnTextOn: { color: colors.onLime },
  mapLead: { color: '#C9CED4', fontSize: 13, fontWeight: '600', lineHeight: 19 },
  mapLeadOn: { color: colors.lime, fontWeight: '800' },
  mapBox: {
    alignSelf: 'center',
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  mapLine: { position: 'absolute', height: 2, backgroundColor: 'rgba(255,255,255,0.62)' },
  mapDot: { position: 'absolute', width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(200,255,62,0.9)' },
  mapNode: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14,15,16,0.92)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.7)',
  },
  mapNodeOn: { backgroundColor: colors.lime, borderColor: '#FFFFFF' },
  mapNodeText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  mapNodeTextOn: { color: colors.onLime },
  mapLegendRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  mapLegendLine: { width: 22, height: 2, backgroundColor: 'rgba(255,255,255,0.62)' },
  mapLegendDots: { flexDirection: 'row', gap: 3, marginLeft: 6 },
  mapLegendText: { color: '#B8BEC5', fontSize: 12, fontWeight: '700' },
  mapFloorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  floorRow: { gap: 8, paddingHorizontal: 14, paddingBottom: 6 },
  floorChip: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  floorChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
  floorChipText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
  floorChipTextOn: { color: colors.onLime },
});
