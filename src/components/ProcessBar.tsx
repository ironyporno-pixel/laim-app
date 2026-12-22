import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { ProcessGrid } from './ProcessGrid';
import { PressableScale } from './PressableScale';
import { processIcon } from './ProcessIcon';
import { PROCESS_FILTERS } from '@/data/seed';
import type { ProcessFilter } from '@/domain/types';
import { colors, radius, type } from '@/theme/tokens';

const TILE_W = 66;
const TILE_GAP = 7;

interface ProcessBarProps {
  value: ProcessFilter;
  onChange: (p: ProcessFilter) => void;
  onOpenAll: () => void;
}

/**
 * 홈 공정 바 — 1줄 가로 스크롤(전체 + 16개 공정) + 오른쪽 끝 고정 '전체보기 ▾'
 * 선택한 공정이 뒤쪽(예: 청소·양중)이어도 버튼이 선택 공정명으로 바뀌어 현재 필터를 놓치지 않는다.
 */
export function ProcessBar({ value, onChange, onOpenAll }: ProcessBarProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    const idx = PROCESS_FILTERS.indexOf(value);
    if (idx <= 0) {
      scrollRef.current?.scrollTo({ x: 0, animated: true });
      return;
    }
    scrollRef.current?.scrollTo({
      x: Math.max(0, idx * (TILE_W + TILE_GAP) - TILE_W * 1.2),
      animated: true,
    });
  }, [value]);

  const allMode = value === '전체';

  return (
    <View style={styles.row}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}>
        {PROCESS_FILTERS.map((p) => {
          const on = value === p;
          return (
            <PressableScale
              key={p}
              onPress={() => onChange(p)}
              style={[styles.tile, on && styles.tileOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${p} 공정`}>
              <Ionicons name={processIcon(p)} size={22} color={on ? colors.onLime : colors.ink2} />
              <Text
                style={[styles.tileLabel, on && { color: colors.onLime }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}>
                {p}
              </Text>
            </PressableScale>
          );
        })}
      </ScrollView>

      <PressableScale
        onPress={onOpenAll}
        style={[styles.allBtn, !allMode && styles.allBtnOn]}
        accessibilityRole="button"
        accessibilityLabel="공정 전체보기"
        accessibilityState={{ selected: !allMode }}>
        <Ionicons
          name={allMode ? 'grid-outline' : processIcon(value)}
          size={18}
          color={allMode ? colors.ink2 : colors.lime}
        />
        <View style={styles.allLabelRow}>
          <Text
            style={[styles.allText, !allMode && { color: colors.lime }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}>
            {allMode ? '전체보기' : value}
          </Text>
          <Ionicons name="chevron-down" size={12} color={allMode ? colors.ink3 : colors.lime} />
        </View>
      </PressableScale>
    </View>
  );
}

interface ProcessGridSheetProps {
  visible: boolean;
  onClose: () => void;
  value: ProcessFilter;
  onSelect: (p: ProcessFilter) => void;
}

/** '전체보기 ▾' — 4열 격자로 전체 + 16개 공정을 한눈에 (BottomSheet 재사용) */
export function ProcessGridSheet({ visible, onClose, value, onSelect }: ProcessGridSheetProps) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="공정 전체보기"
      subtitle="16개 공정을 한눈에 보고 골라요 · 바로 필터돼요">
      <ProcessGrid
        selected={[value]}
        includeAll
        onToggle={(p) => {
          onSelect(p);
          onClose();
        }}
      />
      <Text style={styles.sheetFoot}>선택한 공정만 홈 피드에 보여요 · 언제든 다시 바꿀 수 있어요</Text>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: TILE_GAP,
    paddingRight: 2,
  },
  tile: {
    width: TILE_W,
    height: 68,
    borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 2,
  },
  tileOn: {
    backgroundColor: colors.lime,
    borderColor: colors.lime,
  },
  tileLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.ink2,
  },
  allBtn: {
    width: 84,
    height: 68,
    borderRadius: 15,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 4,
  },
  allBtnOn: {
    backgroundColor: colors.limeDim,
    borderColor: colors.limeLine,
  },
  allLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  allText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.ink2,
    flexShrink: 1,
  },
  sheetFoot: {
    ...type.small,
    textAlign: 'center',
    color: colors.ink4,
    marginTop: 2,
  },
});
