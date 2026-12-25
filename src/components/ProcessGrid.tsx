import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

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
  /** 칸 높이 */
  height?: number;
}

const GAP = 8;

/** 공정 4열 격자 — 홈 전체보기 시트 · 작업 등록 · 프로필에서 공용 */
export function ProcessGrid({ selected, onToggle, includeAll = false, items: itemsProp, height = 74 }: Props) {
  const { width: winW } = useWindowDimensions();
  const [gridW, setGridW] = useState(0);

  const items = itemsProp ?? (includeAll ? PROCESS_FILTERS : PROCESS_FILTERS.filter((p) => p !== '전체'));
  const measured = gridW > 0 ? gridW : Math.max(0, winW - 40);
  const cellW = (measured - GAP * 3) / 4;

  return (
    <View style={styles.grid} onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
      {items.map((p) => {
        const on = selected.includes(p);
        return (
          <PressableScale
            key={p}
            onPress={() => onToggle(p)}
            haptic="selection"
            pressedScale={0.95}
            style={[styles.cell, { width: cellW, height }, on && styles.cellOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${p} 공정`}>
            <Ionicons name={processIcon(p)} size={22} color={on ? colors.onLime : colors.limeInk} />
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

const styles = themedStyles(() => StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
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
}));
