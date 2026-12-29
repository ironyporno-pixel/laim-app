import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeInDown,
  FadeOutUp,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { ProcessGrid } from './ProcessGrid';
import { PressableScale } from './PressableScale';
import { processIcon } from './ProcessIcon';
import { PROCESS_FILTERS } from '@/data/seed';
import type { ProcessFilter } from '@/domain/types';
import { colors, radius, themedStyles } from '@/theme/tokens';

const TILE_W = 66;
const TILE_H = 68;
const TILE_GAP = 7;
const INDICATOR_SPRING = { damping: 18, stiffness: 240, mass: 0.72 };

interface ProcessBarProps {
  value: ProcessFilter;
  onChange: (p: ProcessFilter) => void;
  /** 펼침 패널(공정 선택)이 열리고 닫힐 때 알려 준다 — 열려 있는 동안 우하단 + 등록 버튼을 숨기는 데 쓴다 */
  onExpandedChange?: (expanded: boolean) => void;
}

/**
 * 홈 공정 바 — 1줄 가로 스크롤(전체 + 공정 24개).
 * · 오른쪽에 아직 넘길 공정이 있으면 끝을 부드럽게 흐리게(그라데이션) 보여 준다
 * · 맨 앞 '전체' 타일을 누르면 위 가로 줄을 접고 '공정 선택' 패널(닫기 헤더 + 4열 6줄 = 24개)을 펼친다
 * · 하나 고르거나 '전체'·'닫기'를 누르면 접힌다
 */
export function ProcessBar({ value, onChange, onExpandedChange }: ProcessBarProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [expanded, setExpanded] = useState(false);
  const [allPicked, setAllPicked] = useState(false);
  const [layoutW, setLayoutW] = useState(0);
  const [contentW, setContentW] = useState(0);
  const [scrollX, setScrollX] = useState(0);
  const selectedIdx = Math.max(0, PROCESS_FILTERS.indexOf(value));
  const indicatorX = useSharedValue(selectedIdx * (TILE_W + TILE_GAP));
  const placedRef = useRef(false);

  const changeExpanded = (next: boolean) => {
    setExpanded(next);
    onExpandedChange?.(next);
  };

  // 화면을 벗어날 때 펼침 상태가 남지 않게 알린다 (구인↔구직 전환 등)
  useEffect(() => () => onExpandedChange?.(false), [onExpandedChange]);

  useEffect(() => {
    const x = selectedIdx * (TILE_W + TILE_GAP);
    if (placedRef.current) {
      indicatorX.value = withSpring(x, INDICATOR_SPRING);
    } else {
      placedRef.current = true;
      indicatorX.value = x;
    }
  }, [indicatorX, selectedIdx]);

  // 처음에는 '전체'를 눌러 고르기 전까지 어떤 타일도 체크되지 않는다
  const allOn = value === '전체' && allPicked;
  const anyOn = value !== '전체';

  useEffect(() => {
    if (value !== '전체') setAllPicked(false);
  }, [value]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
    opacity: anyOn || allOn ? 1 : 0,
  }));

  useEffect(() => {
    if (expanded) return;
    const idx = PROCESS_FILTERS.indexOf(value);
    if (idx <= 0) {
      scrollRef.current?.scrollTo({ x: 0, animated: true });
      return;
    }
    scrollRef.current?.scrollTo({
      x: Math.max(0, idx * (TILE_W + TILE_GAP) - TILE_W * 1.2),
      animated: true,
    });
  }, [value, expanded]);

  const showFade = contentW > layoutW + 4 && scrollX + layoutW < contentW - 6;

  // 펼친 상태 — 위 가로 줄 대신 '공정 선택' 헤더 + 공정 24개 4열(6줄 꽉 참) 그리드
  if (expanded) {
    const allSelected = value === '전체';
    return (
      <Animated.View
        entering={FadeInDown.duration(220)}
        exiting={FadeOutUp.duration(140)}
        style={styles.panel}
        testID="process-more-panel">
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
            style={[styles.panelAll, allSelected && styles.panelAllOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: allSelected }}
            accessibilityLabel="전체 공정 보기">
            <Ionicons name="grid-outline" size={14} color={allSelected ? colors.onLime : colors.limeInk} />
            <Text style={[styles.panelAllText, allSelected && { color: colors.onLime }]}>전체</Text>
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
        <ProcessGrid
          selected={[value]}
          onToggle={(p) => {
            onChange(p);
            changeExpanded(false);
          }}
        />
      </Animated.View>
    );
  }

  return (
    <View style={styles.scrollWrap}>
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
        {/* 선택 표시 — 고른 공정 타일 뒤에서 라임 블록이 스르륵 미끌러진다 */}
        <Animated.View
          pointerEvents="none"
          testID="process-indicator"
          style={[styles.indicator, indicatorStyle]}
        />
        {PROCESS_FILTERS.map((p) => {
          const isAll = p === '전체';
          const on = isAll ? allOn : value === p;
          return (
            <PressableScale
              key={p}
              onPress={() => {
                if (isAll) {
                  setAllPicked(true);
                  onChange('전체');
                  changeExpanded(true);
                } else {
                  onChange(p);
                }
              }}
              haptic="selection"
              style={[styles.tile, on && styles.tileOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on, expanded: isAll ? expanded : undefined }}
              accessibilityLabel={isAll ? '전체 공정 보기' : `${p} 공정`}>
              <Ionicons name={processIcon(p)} size={22} color={on ? colors.onLime : colors.limeInk} />
              <View style={styles.tileLabelRow}>
                <Text
                  style={[styles.tileLabel, on && { color: colors.onLime }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}>
                  {p}
                </Text>
                {isAll ? (
                  <Ionicons
                    name="chevron-down"
                    size={11}
                    color={on ? colors.onLime : colors.ink3}
                  />
                ) : null}
              </View>
            </PressableScale>
          );
        })}
      </ScrollView>

      {showFade ? (
        <LinearGradient
          pointerEvents="none"
          colors={[hexToRgba(colors.bg, 0), colors.bg]}
          style={styles.fade}
        />
      ) : null}
    </View>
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

const styles = themedStyles(() => StyleSheet.create({
  scrollWrap: {
    position: 'relative',
    marginTop: 14,
    /** 내용 높이(TILE_H)에 기대지 않고 높이를 보장해 iOS 레이아웃에서 줄이 접히지 않게 */
    minHeight: TILE_H,
  },
  scroll: {
    flexGrow: 1,
  },
  fade: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 46,
    borderTopRightRadius: 15,
    borderBottomRightRadius: 15,
  },
  scrollContent: {
    gap: TILE_GAP,
    paddingRight: 2,
    position: 'relative',
  },
  indicator: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: TILE_W,
    height: TILE_H,
    borderRadius: 15,
    backgroundColor: colors.lime,
  },
  tile: {
    width: TILE_W,
    height: TILE_H,
    borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 2,
  },
  tileOn: {
    // 선택 타일에 미끄러진 라임 인디케이터가 뒤에 깔리므로 타일 자체 배경은 비운다
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  tileLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  tileLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.limeInk,
  },
  panel: {
    marginTop: 14,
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
    backgroundColor: colors.lime,
    borderColor: 'transparent',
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
}));
