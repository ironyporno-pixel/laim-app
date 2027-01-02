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

import { LightGlassFill } from './LightGlass';
import { ProcessGlow } from './ProcessGlow';
import { ProcessGrid } from './ProcessGrid';
import { PressableScale } from './PressableScale';
import { processIcon } from './ProcessIcon';
import { PROCESS_FILTERS } from '@/data/seed';
import type { ProcessFilter } from '@/domain/types';
import { PROCESS_BAR_METRICS, processPanelHeight } from '@/domain/processBar';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, getThemeSkin, isLightSkin, useThemedStyles, useThemeVersion } from '@/theme/tokens';

/** 한 줄 유리 캡슐 바 — 높이 60 · 한 칸 64 · 세로 구분선 1 */
const CAP_H = 60;
const ITEM_W = 64;
const DIV_W = 1;
const STEP = ITEM_W + DIV_W;
/** 왼쪽 고정 `전체` 칸 너비 — 가로 스크롤해도 화면 밖으로 사라지지 않는다 */
const ALL_W = 66;
/** 캡슐 왼쪽 벽에 붙지 않게 숨 쉴 여백 — 둥근 곡률 안쪽에 자연스럽게 들어온다 */
const ALL_INSET = 10;
/** 선택 표시 — 테두리 상자 없이 칸 뒤에서 퍼지는 동그란 라임 빛 (지름 54) */
const GLOW = 54;
const GLOW_TOP = (CAP_H - 2 - GLOW) / 2;
/** 스크롤 내용 좌우 여백 2 + 칸 안에서 빛을 가운데 맞추는 (ITEM_W - GLOW) / 2 */
const GLOW_INSET = 2 + (ITEM_W - GLOW) / 2;
/** 전체 칸 안에서 빛을 가운데 맞추는 (ALL_W - GLOW) / 2 */
const ALL_GLOW_INSET = (ALL_W - GLOW) / 2;
/** 칸 아이콘·글씨 — 전체 포함 모든 칸 10 · 아이콘 18 · 화살표 11 (펼침이면 ×) */
const ICON = 18;
const ARROW = 11;
/** 스크롤 영역에 그리는 공정 — 맨 앞 `전체` 는 왼쪽 고정 칸에 따로 그린다 */
const REST_FILTERS = PROCESS_FILTERS.filter((p) => p !== '전체');
/** 펼침 높이·opacity 220ms / 접힘 160ms (ease-out / ease-in) */
const PANEL_MS = 220;
const PANEL_CLOSE_MS = 160;
/** 펼침 격자 아래 가운데 닫기 × 자리 — marginTop 16 + 버튼 34 */
const CLOSE_EXTRA = PROCESS_BAR_METRICS.closeMarginTop + PROCESS_BAR_METRICS.closeBtnH;
/** 캡슐 아래로 이어서 내려오는 공정 격자 한 덩어리 — 24개 공정만 4열 6행 (2027-01-01 통화: '전체' 첫 칸은 뺀다) */
const EXPAND_H = processPanelHeight() + CLOSE_EXTRA;

interface ProcessBarProps {
  value: ProcessFilter;
  onChange: (p: ProcessFilter) => void;
  /** 펼침 상태 — 화면(jobs.tsx)이 소유한다. 바깥을 누르면 닫히는 배경을 화면 쪽에 그리기 위해서 */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}

/**
 * 공정 필터 — 한 줄 유리 캡슐 바 + 캡슐 아래로 이어서 내려오는 4×6 공정 격자
 * (2027-01-01 대표님 통화 지시 반영)
 *
 * · **`전체 ⌄` 는 캡슐 왼쪽에 고정** — 가로로 넘겨도 화면 밖으로 사라지지 않는다 (`IMG_5401`).
 *   다만 왼쪽 벽에 붙지 않게 안쪽 여백(10)을 두고, 오른쪽 1px 세로 구분선으로 나머지 공정과 나눈다.
 * · 나머지 공정만 오른쪽 스크롤 영역에서 가로로 넘긴다. 칸 글씨는 전체 포함 모두 10, 아이콘은 차분한 톤.
 * · **선택 표시는 테두리 상자가 아니라 칸 뒤에서 퍼지는 동그란 라임 빛** — 그 위에 고른 칸의
 *   아이콘·글씨가 흰색으로 선명하게 바뀐다. 고른 공정 칸 뒤에서 빛이 `withTiming` 220ms 로 따라가고,
 *   비선택 칸은 라임을 빼고 차분한 톤이다 (2027-01-01 "라임이 너무 많이 들어가면 보기 싫다").
 * · `전체 ⌄` 를 누르면 캡슐 **아래로 같은 유리 바탕이 이어서 내려오며** 4×6 공정 격자가 높이·opacity 로 펼쳐진다
 *   (별도 박스·헤더 없음 — 01:26 "기존에 있던 그게 밑으로 내려오면서").
 * · **펼치면 가로 칩 줄은 접혀 사라지고 격자 하나만 보인다** (2027-01-01 04:33 "펼쳐지면 가로줄은 보일 필요도 없어, 하나만 보이면 되지 않아?").
 *   가로 줄은 같은 `expand` 값으로 높이 58→0·opacity 1→0 (펼침 220ms / 접힘 160ms) 로 접히고, 펼친 동안 터치·접근성에서 빠진다.
 *   가로 줄과 함께 오른쪽 끝 페이드(검정 사각 박스)도 사라진다.
 * · 접는 방법: 격자 아래 가운데의 조용한 원형 `×` 버튼, 바깥(어두운 배경) 탭, 격자에서 하나 고르면 접힌다.
 * · 펼친 격자·공정 바의 비선택 칸은 **아이콘이 라임(colors.limeInk) · 글씨는 흰색(colors.ink)**, 고른 칸만 동그란 빛 + 흰 아이콘·글씨.
 *   (2027-01-01 12:30 대표님 — 연한 라임 대신 '라임 아이콘 + 흰 글씨'로. 닫기 × 아이콘도 라임.)
 * · 격자 칸에는 테두리가 없고, 고른 칸만 같은 규칙(동그란 빛 + 흰 아이콘·글씨)으로 강조된다.
 * · '동작 줄이기'(reduceMotion)면 빛 이동·펼침·접힘 모두 애니메이션 없이 즉시 바뀐다.
 */
export function ProcessBar({ value, onChange, expanded, onExpandedChange }: ProcessBarProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reduceMotion = useReduceMotion();
  // 스킨이 바뀌면 캡슐·빛을 새 팔레트로 다시 그린다 (useThemedStyles 가 스킨 버전에 묶는다)
  const styles = useThemedStyles(makeStyles);
  const light = isLightSkin(useThemeVersion());
  /** 접히는 애니메이션이 끝날 때까지 펼침 격자를 붙잡아 두는 상태 */
  const [panelMounted, setPanelMounted] = useState(expanded);
  const [allPicked, setAllPicked] = useState(false);
  const [contentW, setContentW] = useState(0);
  const [scrollX, setScrollX] = useState(0);
  const [layoutW, setLayoutW] = useState(0);

  const selectedIdx = Math.max(0, PROCESS_FILTERS.indexOf(value) - 1);
  const indicatorX = useSharedValue(GLOW_INSET + selectedIdx * STEP);
  const expand = useSharedValue(expanded ? 1 : 0);
  const placedRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 처음에는 '전체'를 눌러 고르기 전까지 어떤 칸도 빛나지 않는다
  const allOn = value === '전체' && allPicked;
  const anyOn = value !== '전체';
  /** 전체 칸 강조 — 전체를 골랐거나 펼침 패널이 열려 있을 때 */
  const allActive = allOn || expanded;

  /** 펼침 격자를 펼치거나 접는다 — 높이·opacity 220ms / 160ms */
  useEffect(() => {
    if (expanded) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setPanelMounted(true);
      if (reduceMotion) {
        cancelAnimation(expand);
        expand.value = 1;
        return;
      }
      expand.value = withTiming(1, { duration: PANEL_MS, easing: Easing.out(Easing.cubic) });
      return;
    }
    if (!panelMounted) return;
    if (reduceMotion) {
      cancelAnimation(expand);
      expand.value = 0;
      setPanelMounted(false);
      return;
    }
    expand.value = withTiming(0, { duration: PANEL_CLOSE_MS, easing: Easing.in(Easing.cubic) });
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setPanelMounted(false);
    }, PANEL_CLOSE_MS + 20);
  }, [expanded, panelMounted, reduceMotion, expand]);

  // 화면을 벗어날 때 타이머를 정리한다
  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    },
    [],
  );

  // 고른 공정 칸 뒤로 동그란 빛이 부드럽게 따라간다 (withTiming 220ms ease-out)
  useEffect(() => {
    const x = GLOW_INSET + selectedIdx * STEP;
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

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
    opacity: anyOn ? 1 : 0,
  }));
  const expandStyle = useAnimatedStyle(() => ({
    height: interpolate(expand.value, [0, 1], [0, EXPAND_H]),
    opacity: expand.value,
  }));
  /** 펼치면 가로 칩 줄이 접힌다 — 높이 58→0, 글씨는 먼저 사라지고(opacity 1→0) 남은 유리만 오므라든다 */
  const rowStyle = useAnimatedStyle(() => ({
    height: interpolate(expand.value, [0, 1], [CAP_H - 2, 0]),
    opacity: interpolate(expand.value, [0, 0.35], [1, 0], 'clamp'),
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

  /** 공정 하나를 고르면 바로 접힌다 */
  const pick = (p: ProcessFilter) => {
    if (p === '전체') setAllPicked(true);
    onChange(p);
    if (expanded) onExpandedChange(false);
  };

  /** `전체 ⌄` — 전체로 고르고 펼침/접힘을 오간다 (펼침이면 화살표가 ×) */
  const pressAll = () => {
    setAllPicked(true);
    onChange('전체');
    onExpandedChange(!expanded);
  };

  return (
    <View style={styles.root}>
      {/* ── 유리 캡슐 — 접히면 한 줄, 펼치면 같은 유리 바탕이 아래로 이어서 내려온다 ── */}
      <View style={[styles.capsule, styles.capsuleGlass]}>
        {/* 2027-01-02 C안 — 라이트는 진짜 유리(LightGlassFill: GlassView 또는 같은 값의 그라데이션 폴백) */}
        {light ? <LightGlassFill pill radius={CAP_H / 2} /> : null}
        {/* 유리 결(위→아래 은은한 광택) — 다크 스킨 */}
        {light ? null : (
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.015)', 'rgba(255,255,255,0)']}
            locations={[0, 0.45, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        )}
        {/* 바닥 라임 림 헤어라인 — 가운데가 밝고 양끝으로 사라지는 1px 선 (다크 스킨) */}
        {light ? null : (
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(200,255,62,0)', colors.limeLine, 'rgba(200,255,62,0)']}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.capsuleRim}
          />
        )}

        {/* ── 한 줄 — 왼쪽 고정 `전체 ⌄` + 가로 스크롤 공정 (펼치면 접혀서 격자만 남는다) ── */}
        <Animated.View
          style={[styles.barRow, rowStyle]}
          pointerEvents={expanded ? 'none' : 'auto'}
          accessibilityElementsHidden={expanded}
          importantForAccessibility={expanded ? 'no-hide-descendants' : 'auto'}>
          <View style={styles.barRowInner}>
          <View style={styles.allCell}>
            {allActive ? (
              <View pointerEvents="none" style={styles.allGlow}>
                <ProcessGlow />
              </View>
            ) : null}
            <PressableScale
              onPress={pressAll}
              haptic="selection"
              testID="process-all"
              style={styles.allBtn}
              accessibilityRole="button"
              accessibilityState={{ selected: allOn, expanded }}
              accessibilityLabel={expanded ? '공정 선택 닫기' : '전체 공정 보기'}>
              <Ionicons
                name={processIcon('전체')}
                size={ICON}
                color={allActive ? colors.ink : colors.limeInk}
              />
              <View style={styles.itemLabelRow}>
                <Text style={[styles.itemLabel, allActive && styles.itemLabelOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  전체
                </Text>
                <Ionicons
                  name={expanded ? 'close' : 'chevron-down'}
                  size={expanded ? ARROW + 1 : ARROW}
                  color={allActive ? colors.ink : colors.limeInk}
                />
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
            {/* 선택 표시 — 고른 공정 칸 뒤에서 동그란 라임 빛이 스르륵 따라온다 (테두리 상자 없음) */}
            <Animated.View pointerEvents="none" testID="process-indicator" style={[styles.glowWrap, indicatorStyle]}>
              <ProcessGlow />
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
                    <Ionicons name={processIcon(p)} size={ICON} color={on ? colors.ink : colors.limeInk} />
                    <View style={styles.itemLabelRow}>
                      <Text style={[styles.itemLabel, on && styles.itemLabelOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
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
        </Animated.View>

        {/* ── 펼침 — 별도 박스·헤더 없이 같은 유리 바탕이 아래로 이어지며 4×6 격자가 내려온다 ── */}
        {panelMounted ? (
          <Animated.View style={[styles.expandClip, expandStyle]} testID="process-more-panel">
            <View style={styles.expandInner}>
              <ProcessGrid
                variant="bar"
                selected={[value]}
                onToggle={(p) => pick(p)}
                height={PROCESS_BAR_METRICS.gridCellH}
                gap={PROCESS_BAR_METRICS.gridGap}
                iconSize={PROCESS_BAR_METRICS.gridIcon}
                iconGap={PROCESS_BAR_METRICS.gridIconGap}
              />
              {/* 닫기 × — 격자 아래 가운데, 조용한 유리 원 (새 헤더·박스를 만들지 않는다) */}
              <PressableScale
                onPress={() => onExpandedChange(false)}
                haptic="selection"
                testID="process-close"
                style={styles.panelClose}
                accessibilityRole="button"
                accessibilityLabel="공정 선택 닫기">
                <Ionicons name="close" size={16} color={colors.limeInk} />
              </PressableScale>
            </View>
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

/** 스킨별 배경색 — themeVersion 을 인자로 받아 React Compiler 가 캐시해도 스킨이 바뀌면 다시 계산된다 */
function bgForSkin(skin: string, _themeVersion: number): string {
  void _themeVersion;
  return skin === 'white-lime' ? '#F1F3F5' : '#050608';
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

const makeStyles = () => {
  const light = getThemeSkin() === 'white-lime';
  /** 깨끗한 글래스 톤 — 어두운 스킨은 짙은 다크 글래스, 화이트 라임은 밝고 정갈한 프로스티드 글래스 */
  // 2027-01-02 C안 — 라이트 캡슐은 흰 유리(바탕은 LightGlassFill) + 1px 흰 테두리(.72) + 쿨 그림자
  const glass = light
    ? {
        capsuleBg: 'transparent',
        capsuleBorder: 'rgba(255,255,255,0.72)',
      }
    : {
        capsuleBg: 'rgba(9,15,12,0.80)',
        capsuleBorder: 'rgba(200,255,62,0.20)',
      };

  return StyleSheet.create({
    /** 화면에 깔린 펼침 배경(zIndex 5)보다 위에 서서 공정 바·격자가 계속 눌리게 */
    root: { marginTop: 14, zIndex: 10 },
    /** 하나로 이어진 둥근 유리 캡슐 — 펼치면 이 바탕이 그대로 아래로 길어진다 */
    capsule: {
      borderRadius: CAP_H / 2,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line2,
      overflow: 'hidden',
      position: 'relative',
      ...(light
        ? { boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)' as const }
        : null),
    },
    capsuleGlass: {
      backgroundColor: glass.capsuleBg,
      borderColor: glass.capsuleBorder,
    },
    /** 한 줄 — 높이(60 − 테두리 2)는 rowStyle 이 expand 값으로 58→0 접는다 (overflow hidden 으로 잘라 낸다) */
    barRow: {
      height: CAP_H - 2,
      overflow: 'hidden',
    },
    /** 전체 칸·스크롤 칸·구분선이 이 안에 나란히 선다 */
    barRowInner: {
      height: CAP_H - 2,
      flexDirection: 'row',
      alignItems: 'center',
      position: 'relative',
    },
    /** 왼쪽 고정 `전체 ⌄` 칸 — 왼쪽 벽에 붙지 않게 안쪽 여백(ALL_INSET)만큼 들어와 선다 */
    allCell: {
      width: ALL_W,
      height: CAP_H - 2,
      marginLeft: ALL_INSET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    allBtn: {
      width: ALL_W - 8,
      height: CAP_H - 4,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    /** 전체 칸 뒤에서 퍼지는 동그란 라임 빛 */
    allGlow: {
      position: 'absolute',
      left: ALL_GLOW_INSET,
      top: GLOW_TOP,
      width: GLOW,
      height: GLOW,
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
      height: 1,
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
    /** 선택 칸 뒤에서 따라다니는 동그란 라임 빛 */
    glowWrap: {
      position: 'absolute',
      left: 0,
      top: GLOW_TOP,
      width: GLOW,
      height: GLOW,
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
      gap: 2,
      paddingHorizontal: 2,
    },
    itemLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1,
    },
    /** 전체 포함 모든 칸 글씨 10 — 비선택은 흰 글씨(colors.ink), 고른 칸은 더 굵게(800) 켜진다 */
    itemLabel: {
      fontSize: 10,
      lineHeight: 14,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: colors.ink,
    },
    itemLabelOn: {
      color: colors.ink,
      fontWeight: '800',
    },
    /** 펼침 격자 아래 가운데 닫기 × — 조용한 유리 원 (지름 34) */
    panelClose: {
      alignSelf: 'center',
      width: PROCESS_BAR_METRICS.closeBtnH,
      height: PROCESS_BAR_METRICS.closeBtnH,
      borderRadius: PROCESS_BAR_METRICS.closeBtnH / 2,
      marginTop: PROCESS_BAR_METRICS.closeMarginTop,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    /** 펼침 격자 — 높이를 접었다 펴는 클립 */
    expandClip: {
      overflow: 'hidden',
    },
    expandInner: {
      paddingHorizontal: PROCESS_BAR_METRICS.panelPadX,
      paddingTop: PROCESS_BAR_METRICS.panelPadTop,
      paddingBottom: PROCESS_BAR_METRICS.panelPadBottom,
    },
  });
};
