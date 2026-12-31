import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { ProcessGrid } from './ProcessGrid';
import { PressableScale } from './PressableScale';
import { processIcon } from './ProcessIcon';
import { PROCESS_FILTERS } from '@/data/seed';
import type { ProcessFilter } from '@/domain/types';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, getThemeSkin, radius, useThemedStyles, useThemeVersion } from '@/theme/tokens';

/** 한 줄 유리 캡슐 바 — 높이 60 · 한 칸 64 · 세로 구분선 1 · 선택 글로우 58×46 */
const CAP_H = 60;
const ITEM_W = 64;
const DIV_W = 1;
const STEP = ITEM_W + DIV_W;
const IND_W = 58;
const IND_H = 46;
/** 스크롤 내용 좌우 여백 2 + 칸 안에서 글로우를 가운데 맞추는 3 */
const IND_INSET = 2 + (ITEM_W - IND_W) / 2;
/** 왼쪽 고정 `전체 ⌄` 칸 너비 — 가로 스크롤해도 화면 밖으로 사라지지 않는다 */
const ALL_W = 66;
/** 스크롤 영역에 그리는 공정 — 맨 앞 `전체` 는 왼쪽 고정 칸에 따로 그린다 */
const REST_FILTERS = PROCESS_FILTERS.filter((p) => p !== '전체');
/** 전체 ⌄ 화살표 회전 200ms · 패널 펼침 220ms / 접힘 160ms (ease-out) */
const ARROW_MS = 200;
const PANEL_MS = 220;
const PANEL_CLOSE_MS = 160;

interface ProcessBarProps {
  value: ProcessFilter;
  onChange: (p: ProcessFilter) => void;
  /** 펼침 패널(공정 선택)이 열리고 닫힐 때 알려 준다 — 열려 있는 동안 우하단 + 등록 버튼을 숨기는 데 쓴다 */
  onExpandedChange?: (expanded: boolean) => void;
}

/**
 * 공정 필터 — 한 줄 유리 캡슐 바 (2026-12-31 대표님 확정 — `EAE2BE0B` 참고 디자인)
 *
 * · 네모 타일 24개 대신 **하나의 둥근 유리 캡슐** 안에 `전체 ⌄ | 목공 | 전기 | 타일 | 도배 | …` 를
 *   1px 세로 구분선으로 나눠 담고, 가로로 넘기며 고른다 (공정 24개 전부 그대로).
 * · **`전체 ⌄` 는 캡슐 왼쪽에 고정**(오른쪽 1px 세로 구분선) — 나머지 공정만 오른쪽 스크롤 영역에서
 *   가로로 넘긴다. 도배를 골라 스크롤이 밀려도 `전체 ⌄` 는 화면 왼쪽에 그대로 남아 있다 (2026-12-31 실기기 `IMG_5401`).
 * · 고른 공정 칸 뒤에서 **라임 글로우 캡슐**(은은한 라임 바탕 + 하단 라임 언더라인 + 번짐)이
 *   `withTiming` 220ms 로 부드럽게 따라간다. 캡슐 바닥에는 얇은 라임 림 글로우.
 * · 맨 앞 `전체 ⌄` 를 누르면 화살표가 0°↔180° (200ms ease-out) 돌고, 아래 `공정 선택` 패널이
 *   opacity + translateY + scale 로 220ms 동안 스르르 펼쳐지고 160ms 동안 접힌다.
 * · '동작 줄이기'(reduceMotion)면 회전·펼침·글로우 이동 모두 애니메이션 없이 즉시 바뀐다.
 */
export function ProcessBar({ value, onChange, onExpandedChange }: ProcessBarProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReduceMotion();
  // 스킨이 바뀌면 캡슐·글로우·페이드를 새 팔레트로 다시 그린다 (useThemedStyles 가 스킨 버전에 묶는다)
  const styles = useThemedStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
  /** 접히는 애니메이션이 끝날 때까지 패널을 붙잡아 두는 상태 */
  const [panelMounted, setPanelMounted] = useState(false);
  const [allPicked, setAllPicked] = useState(false);
  const [contentW, setContentW] = useState(0);
  const [scrollX, setScrollX] = useState(0);
  const [layoutW, setLayoutW] = useState(0);

  const selectedIdx = Math.max(0, PROCESS_FILTERS.indexOf(value) - 1);
  const indicatorX = useSharedValue(IND_INSET + selectedIdx * STEP);
  const arrow = useSharedValue(0);
  const panel = useSharedValue(0);
  const placedRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 처음에는 '전체'를 눌러 고르기 전까지 어떤 칸도 선택 글로우가 켜지지 않는다
  const allOn = value === '전체' && allPicked;
  const anyOn = value !== '전체';

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  /** 펼침 패널을 열거나 닫는다 — 화살표 회전(200ms) + 패널 펼침/접힘(220/160ms) */
  const changeExpanded = (next: boolean) => {
    setExpanded(next);
    onExpandedChange?.(next);
    if (next) {
      clearCloseTimer();
      setPanelMounted(true);
      if (reduceMotion) {
        cancelAnimation(panel);
        cancelAnimation(arrow);
        panel.value = 1;
        arrow.value = 1;
        return;
      }
      panel.value = 0;
      panel.value = withTiming(1, { duration: PANEL_MS, easing: Easing.out(Easing.cubic) });
      arrow.value = withTiming(1, { duration: ARROW_MS, easing: Easing.out(Easing.cubic) });
      return;
    }
    if (reduceMotion) {
      cancelAnimation(panel);
      cancelAnimation(arrow);
      panel.value = 0;
      arrow.value = 0;
      setPanelMounted(false);
      return;
    }
    arrow.value = withTiming(0, { duration: ARROW_MS, easing: Easing.out(Easing.cubic) });
    panel.value = withTiming(0, { duration: PANEL_CLOSE_MS, easing: Easing.in(Easing.cubic) });
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setPanelMounted(false);
    }, PANEL_CLOSE_MS + 20);
  };

  // 화면을 벗어날 때 펼침 상태가 남지 않게 알린다 (구인↔구직 전환 등)
  useEffect(
    () => () => {
      clearCloseTimer();
      onExpandedChange?.(false);
    },
    [onExpandedChange],
  );

  // 선택한 공정 칸으로 라임 글로우가 부드럽게 따라간다 (withTiming 220ms ease-out)
  useEffect(() => {
    const x = IND_INSET + selectedIdx * STEP;
    if (!placedRef.current || reduceMotion) {
      placedRef.current = true;
      cancelAnimation(indicatorX);
      indicatorX.value = x;
    } else {
      indicatorX.value = withTiming(x, { duration: 220, easing: Easing.out(Easing.cubic) });
    }
  }, [indicatorX, selectedIdx, reduceMotion]);

  useEffect(() => {
    if (value !== '전체') setAllPicked(false);
  }, [value]);

  // 펼침 상태에서 닫히면(보드 변경 등) 화살표·패널 값도 맞춘다
  useEffect(() => {
    if (!expanded && !panelMounted) return;
    if (reduceMotion) {
      arrow.value = expanded ? 1 : 0;
      panel.value = expanded ? 1 : 0;
    }
  }, [expanded, panelMounted, reduceMotion, arrow, panel]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
    opacity: anyOn ? 1 : 0,
  }));
  const arrowStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${interpolate(arrow.value, [0, 1], [0, 180])}deg` }],
  }));
  const panelStyle = useAnimatedStyle(() => ({
    opacity: panel.value,
    transform: [
      { translateY: interpolate(panel.value, [0, 1], [-14, 0]) },
      { scale: interpolate(panel.value, [0, 1], [0.97, 1]) },
    ],
  }));

  // 접힌 상태에서 고른 공정이 화면 안에 보이도록 가로 스크롤을 맞춘다
  useEffect(() => {
    if (expanded) return;
    const idx = PROCESS_FILTERS.indexOf(value);
    if (idx <= 0) {
      scrollRef.current?.scrollTo({ x: 0, animated: !reduceMotion });
      return;
    }
    // 스크롤 영역에서는 `전체` 가 빠져 있어 한 칸씩 당겨진다
    scrollRef.current?.scrollTo({
      x: Math.max(0, (idx - 1) * STEP - ITEM_W * 1.5),
      animated: !reduceMotion,
    });
  }, [value, expanded, reduceMotion]);

  const showFade = contentW > layoutW + 4 && scrollX + layoutW < contentW - 8;

  const pick = (p: ProcessFilter) => {
    onChange(p);
    if (expanded || panelMounted) changeExpanded(false);
  };

  return (
    <View style={styles.root}>
      {/* ── 한 줄 유리 캡슐 바 ── */}
      <View style={styles.capsule}>
        {/* 유리 결(위→아래 은은한 광택) */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.09)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0)']}
          locations={[0, 0.45, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {/* 바닥 라임 림 글로우 — 가운데가 밝고 양끝으로 사라지는 얇은 선 */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(200,255,62,0)', colors.limeLine, 'rgba(200,255,62,0)']}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.capsuleRim}
        />
        {/* ── 왼쪽 고정 `전체 ⌄` — 가로 스크롤해도 화면 밖으로 사라지지 않는다 ── */}
        <View style={styles.allCell}>
          {allOn || expanded ? (
            <View pointerEvents="none" style={styles.allGlow}>
              <View style={styles.indicatorBar} />
            </View>
          ) : null}
          <PressableScale
            onPress={() => {
              setAllPicked(true);
              onChange('전체');
              changeExpanded(!expanded);
            }}
            haptic="selection"
            testID="process-all"
            style={styles.allBtn}
            accessibilityRole="button"
            accessibilityState={{ selected: allOn, expanded }}
            accessibilityLabel="전체 공정 보기">
            <Ionicons name={processIcon('전체')} size={20} color={colors.limeInk} />
            <View style={styles.itemLabelRow}>
              <Text style={styles.itemLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                전체
              </Text>
              <Animated.View style={arrowStyle}>
                <Ionicons name="chevron-down" size={11} color={colors.ink3} />
              </Animated.View>
            </View>
          </PressableScale>
        </View>
        <View pointerEvents="none" style={styles.allDivider} />
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          onLayout={(e) => setLayoutW(e.nativeEvent.layout.width)}
          onContentSizeChange={(w) => setContentW(w)}
          onScroll={(e) => setScrollX(e.nativeEvent.contentOffset.x)}
          scrollEventThrottle={16}>
          {/* 선택 글로우 — 고른 공정 칸 뒤에서 라임 빛이 스르륵 따라온다 */}
          <Animated.View pointerEvents="none" testID="process-indicator" style={[styles.indicator, indicatorStyle]}>
            <View style={styles.indicatorBar} />
          </Animated.View>
          {REST_FILTERS.map((p, i) => {
            const on = value === p;
            return (
              <React.Fragment key={p}>
                {i > 0 ? <View pointerEvents="none" style={styles.divider} /> : null}
                <PressableScale
                  onPress={() => pick(p)}
                  haptic="selection"
                  style={styles.item}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, expanded: undefined }}
                  accessibilityLabel={`${p} 공정`}>
                  <Ionicons name={processIcon(p)} size={20} color={colors.limeInk} />
                  <View style={styles.itemLabelRow}>
                    <Text style={styles.itemLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {p}
                    </Text>
                  </View>
                </PressableScale>
              </React.Fragment>
            );
          })}
        </ScrollView>
        {showFade ? <EdgeFade /> : null}
      </View>

      {/* ── 펼침 패널 — 스르르 펼쳐지고 접힌다 (opacity + translateY + scale) ── */}
      {panelMounted ? (
        <Animated.View style={[styles.panel, panelStyle]} testID="process-more-panel">
          <View style={styles.panelHead}>
            <Text style={styles.panelTitle}>공정 선택</Text>
            <View style={{ flex: 1 }} />
            <PressableScale
              onPress={() => {
                setAllPicked(true);
                onChange('전체');
                changeExpanded(false);
              }}
              haptic="selection"
              style={[styles.panelAll, value === '전체' && styles.panelAllOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: value === '전체' }}
              accessibilityLabel="전체 공정 선택">
              <Ionicons name="grid-outline" size={14} color={colors.limeInk} />
              <Text style={[styles.panelAllText, value === '전체' && { color: colors.limeInk }]}>전체</Text>
            </PressableScale>
            <PressableScale
              onPress={() => changeExpanded(false)}
              haptic="selection"
              style={styles.panelClose}
              accessibilityRole="button"
              accessibilityLabel="공정 선택 닫기">
              <Text style={styles.panelCloseText}>닫기</Text>
              <Ionicons name="chevron-up" size={15} color={colors.ink2} />
            </PressableScale>
          </View>
          <ProcessGrid selected={[value]} onToggle={(p) => pick(p)} />
        </Animated.View>
      ) : null}
    </View>
  );
}

/** 스킨별 배경색 — themeVersion 을 인자로 받아 React Compiler 가 캐시해도 스킨이 바뀌면 다시 계산된다 */
function bgForSkin(skin: string, _themeVersion: number): string {
  void _themeVersion;
  return skin === 'white-lime' ? '#F1EADB' : '#050608';
}

/** 캡슐 오른쪽 끝 페이드 — 스킨이 바뀌어도 최신 배경색으로 다시 그린다 (오른쪽으로 갈수록 배경색) */
function EdgeFade() {
  const version = useThemeVersion();
  const styles = useThemedStyles(makeStyles);
  const bg = bgForSkin(getThemeSkin(), version);
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[hexToRgba(bg, 0), bg]}
      start={{ x: 0, y: 0.5 }}
      end={{ x: 1, y: 0.5 }}
      style={styles.fade}
    />
  );
}

/** '#RRGGBB' → 'rgba(r,g,b,a)' — 그라데이션 투명 끝을 배경색과 맞출 때 쓴다 */
function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

const makeStyles = () =>
  StyleSheet.create({
  root: { marginTop: 14 },
  /** 하나로 이어진 둥근 유리 캡슐 — 네모 타일 5~6칸이 이 안에 들어 있다 */
  capsule: {
    height: CAP_H,
    borderRadius: CAP_H / 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    overflow: 'hidden',
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
  },
  /** 왼쪽 고정 `전체` 칸 — 가로 스크롤 영역 밖에 따로 선다 */
  allCell: {
    width: ALL_W,
    height: CAP_H - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allBtn: {
    width: ALL_W - 8,
    height: CAP_H - 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  /** `전체` 를 눌렀거나 펼침 패널이 열렸을 때의 라임 글로우 — 스크롤 영역의 선택 글로우와 같은 모양 */
  allGlow: {
    position: 'absolute',
    left: 3,
    right: 3,
    top: (CAP_H - 2 - IND_H) / 2,
    height: IND_H,
    borderRadius: 17,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
    alignItems: 'center',
    justifyContent: 'flex-end',
    shadowColor: colors.lime,
    shadowOpacity: 0.55,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  /** 고정 `전체` 칸과 스크롤 공정들 사이 1px 세로 구분선 */
  allDivider: {
    width: DIV_W,
    height: 24,
    backgroundColor: colors.line2,
  },
  capsuleRim: {
    position: 'absolute',
    left: 22,
    right: 22,
    bottom: 0,
    height: 1.5,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    paddingHorizontal: 2,
  },
  fade: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 40,
  },
  /** 선택 칸 뒤 라임 글로우 — 둥근 캡슐 + 하단 라임 언더라인 + 라임 번짐 */
  indicator: {
    position: 'absolute',
    left: 0,
    top: (CAP_H - IND_H) / 2,
    width: IND_W,
    height: IND_H,
    borderRadius: 17,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
    alignItems: 'center',
    justifyContent: 'flex-end',
    shadowColor: colors.lime,
    shadowOpacity: 0.55,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  indicatorBar: {
    width: 16,
    height: 2.5,
    borderRadius: 1.5,
    marginBottom: 4,
    backgroundColor: colors.limeInk,
  },
  divider: {
    width: DIV_W,
    height: 24,
    backgroundColor: colors.line2,
  },
  item: {
    width: ITEM_W,
    height: CAP_H - 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 2,
  },
  itemLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  itemLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.ink,
  },
  panel: {
    marginTop: 10,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  panelTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  panelAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  panelAllOn: {
    backgroundColor: colors.limeDim,
    borderColor: colors.limeLine,
  },
  panelAllText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    color: colors.ink2,
  },
  panelClose: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  panelCloseText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    color: colors.ink2,
  },
});
