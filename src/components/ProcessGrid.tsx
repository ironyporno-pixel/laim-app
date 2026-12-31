import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';

import { PressableScale } from './PressableScale';
import { processIcon } from './ProcessIcon';
import { PROCESS_FILTERS } from '@/data/seed';
import type { ProcessFilter } from '@/domain/types';
import { colors, type, themedStyles } from '@/theme/tokens';

interface Props {
  /** 선택된 공정 목록 (단일 선택이면 1개, 다중 선택이면 여러 개) */
  selected: ProcessFilter[];
  onToggle: (p: ProcessFilter) => void;
  /** 맨 앞에 '전체' 칸을 포함할지 */
  includeAll?: boolean;
  /** 보여 줄 공정 목록을 직접 지정 (예: 프로필 주력 공정에서 설계·디자인 제외) */
  items?: ProcessFilter[];
  /** 칸 높이 (격자일 때) */
  height?: number;
  /** 격자 줄·칸 사이 간격 (기본 8) */
  gap?: number;
  /** 공정 아이콘 크기 (기본 22) */
  iconSize?: number;
  /** 아이콘과 이름 사이 간격 (기본 6) */
  iconGap?: number;
  /**
   * 'grid' — 4열 24칸 격자 (프로필·알림·필터 시트 등 기존 화면)
   * 'row' — 한 줄 가로 스크롤 칩 (글쓰기 화면: 구인 등록 · 구직 등록 · 커뮤니티 글쓰기 — 화면을 길게 차지하지 않게)
   */
  layout?: 'grid' | 'row';
}

const GAP = 8;

/** 공정 선택 — 4열 격자(기본) 또는 글쓰기 화면용 한 줄 가로 스크롤 칩 */
export function ProcessGrid({
  selected,
  onToggle,
  includeAll = false,
  items: itemsProp,
  height = 74,
  gap = GAP,
  iconSize = 22,
  iconGap = 6,
  layout = 'grid',
}: Props) {
  const { width: winW } = useWindowDimensions();
  const [gridW, setGridW] = useState(0);

  const items = itemsProp ?? (includeAll ? PROCESS_FILTERS : PROCESS_FILTERS.filter((p) => p !== '전체'));
  const measured = gridW > 0 ? gridW : Math.max(0, winW - 40);
  const cellW = (measured - GAP * 3) / 4;

  if (layout === 'row') {
    return <ProcessChipRow items={items} selected={selected} onToggle={onToggle} />;
  }

  return (
    <View style={[styles.grid, { rowGap: gap, columnGap: gap }]} onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
      {items.map((p) => {
        const on = selected.includes(p);
        return (
          <PressableScale
            key={p}
            onPress={() => onToggle(p)}
            haptic="selection"
            pressedScale={0.95}
            style={[styles.cell, { width: cellW, height, gap: iconGap }, on && styles.cellOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${p} 공정`}>
            <Ionicons name={processIcon(p)} size={iconSize} color={on ? colors.onLime : colors.limeInk} />
            <Text
              style={[styles.label, on && { color: colors.onLime }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}>
              {p}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/**
 * 글쓰기 화면용 한 줄 공정 선택 — 가로로 넘기며 고르고, 선택한 칩은 라임색으로 채워진다.
 * 들어올 때·선택이 바뀔 때 선택한 공정이 화면 가운데 보이도록 가로 스크롤을 맞춘다.
 */
function ProcessChipRow({
  items,
  selected,
  onToggle,
}: {
  items: ProcessFilter[];
  selected: ProcessFilter[];
  onToggle: (p: ProcessFilter) => void;
}) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const slots = useRef<Record<string, { x: number; w: number }>>({});
  const viewW = useRef(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  /** 선택한 첫 공정이 칩 줄 가운데 오도록 스크롤 (줄 폭·칩 배치가 아직 없으면 아무것도 안 함) */
  const alignToSelected = useCallback((animated: boolean) => {
    const first = selectedRef.current[0];
    if (!first || viewW.current <= 0) return;
    const slot = slots.current[first];
    if (!slot) return;
    const target = Math.max(0, slot.x - Math.max(0, (viewW.current - slot.w) / 2));
    scrollRef.current?.scrollTo({ x: target, animated });
  }, []);

  const selectedKey = selected.join('|');
  useEffect(() => {
    alignToSelected(true);
  }, [selectedKey, alignToSelected]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(e) => {
        viewW.current = e.nativeEvent.layout.width;
        alignToSelected(false);
      }}
      contentContainerStyle={styles.rowContent}
      keyboardShouldPersistTaps="handled">
      {items.map((p) => {
        const on = selected.includes(p);
        return (
          <PressableScale
            key={p}
            onPress={() => onToggle(p)}
            onLayout={(e) => {
              slots.current[p] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
              alignToSelected(false);
            }}
            haptic="selection"
            pressedScale={0.95}
            style={[styles.rowChip, on && styles.rowChipOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${p} 공정`}>
            <Ionicons name={processIcon(p)} size={18} color={on ? colors.onLime : colors.limeInk} />
            <Text style={[styles.rowLabel, on && styles.rowLabelOn]} numberOfLines={1}>
              {p}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  cellOn: {
    backgroundColor: colors.lime,
    borderColor: 'transparent',
  },
  label: {
    ...type.badge,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
    color: colors.limeInk,
  },
  /* ── 한 줄 가로 스크롤 칩 (글쓰기 화면) ── */
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
    paddingRight: 8,
  },
  rowChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 24,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  rowChipOn: {
    backgroundColor: colors.lime,
    borderColor: 'transparent',
  },
  rowLabel: {
    ...type.badge,
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.limeInk,
  },
  rowLabelOn: {
    color: colors.onLime,
  },
}));
