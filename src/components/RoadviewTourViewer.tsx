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
 *  · 화살표를 누르면 살짝 확대되며 페이드로 다음 지점으로 이동한다.
 */

const ZOOM_STEPS = [1, 1.35, 1.8];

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

  const scrollRef = useRef<ScrollViewInstance>(null);
  const offsetRef = useRef(0);
  const geometryRef = useRef({ contentW: 1, originX: 0, imageW: 1 });
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fade = useRef(new Animated.Value(1)).current;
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
    setNotice(null);
    fade.setValue(1);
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
    },
    [],
  );

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2200);
  }, []);

  // 지점이 바뀌면 비율·스크롤을 새로 잡는다
  useEffect(() => {
    setRatio(current && current.width && current.height ? current.width / current.height : 0);
    offsetRef.current = 0;
  }, [current?.id]);

  if (!visible || !live || !current) return null;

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
  const originX = loop ? imageW : contentW / 2;
  const initOffset = Math.max(0, originX - stageW / 2);
  geometryRef.current = { contentW, originX, imageW };

  const currentYaw = () => {
    const g = geometryRef.current;
    return normalizeYaw(((offsetRef.current + stageW / 2 - g.originX) / g.imageW) * 360);
  };

  const recenter = (x: number) => {
    if (!loop) return;
    if (x < imageW * 0.5) scrollRef.current?.scrollTo({ x: x + imageW, animated: false });
    else if (x > imageW * 1.5) scrollRef.current?.scrollTo({ x: x - imageW, animated: false });
  };

  const jumpToSpot = (nextId: string) => {
    if (!nextId || nextId === current.id) return;
    HAPTIC_TICK();
    setConnectOpen(false);
    Animated.parallel([
      Animated.timing(fade, { toValue: 0, duration: 150, useNativeDriver: true }),
      Animated.timing(jumpScale, { toValue: 1.12, duration: 150, useNativeDriver: true }),
    ]).start(() => {
      offsetRef.current = 0;
      setSpotId(nextId);
      setZoomIdx(0);
      jumpScale.setValue(0.96);
      Animated.parallel([
        Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.timing(jumpScale, { toValue: 1, duration: 240, useNativeDriver: true }),
      ]).start();
    });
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
          onPress={() => jumpToSpot(link.toSpotId)}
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
          <Animated.View style={[styles.stageInner, { opacity: fade, transform: [{ scale: jumpScale }] }]}>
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
                    transition={120}
                    onLoad={(e) => {
                      const w = e.source?.width ?? 0;
                      const h = e.source?.height ?? 0;
                      if (w > 0 && h > 0) setRatio(w / h);
                    }}
                  />
                ))}
                {hotspotNodes}
              </View>
            </ScrollView>
          </Animated.View>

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
            {notice ? (
              <View style={styles.notice}>
                <Ionicons name="checkmark-circle" size={15} color={colors.lime} />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}
            {shownGap ? (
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
                  <PressableScale
                    onPress={() => void ignoreGap(shownGap.id)}
                    style={styles.gapClose}
                    haptic="light"
                    accessibilityLabel="닫기 — 다시 안 띄우기"
                  >
                    <Ionicons name="close" size={16} color="#FFFFFF" />
                  </PressableScale>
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
            ) : null}
          </SafeAreaView>

          {/* 아래쪽: 지점 칩 · 줌 · 화살표 놓기 */}
          <SafeAreaView edges={['bottom']} style={styles.bottomOverlay} pointerEvents="box-none">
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
                    onPress={() => jumpToSpot(s.id)}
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

            <Text style={styles.hint}>
              {current.links.length > 0
                ? loop
                  ? '좌우로 밀어 둘러보고, 화살표를 누르면 그 지점으로 걸어갑니다'
                  : '화살표를 누르면 그 지점으로 이동합니다'
                : '「화살표 놓기」로 지금 보는 방향에 다음 지점을 연결하세요'}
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
});
