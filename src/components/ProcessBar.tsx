import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { ProcessGrid } from './ProcessGrid';
import { PressableScale } from './PressableScale';
import { processIcon } from './ProcessIcon';
import { PROCESS_FILTERS } from '@/data/seed';
import type { ProcessFilter } from '@/domain/types';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

const TILE_W = 66;
const TILE_H = 68;
const TILE_GAP = 7;
const INDICATOR_SPRING = { damping: 18, stiffness: 240, mass: 0.72 };

interface ProcessBarProps {
  value: ProcessFilter;
  onChange: (p: ProcessFilter) => void;
}

/**
 * 홈 공정 바 — 1줄 가로 스크롤(전체 + 16개 공정) + 오른쪽 끝 고정 '▾' 화살표 버튼.
 * 화살표를 누르면 아래로 전체 공정 격자가 펼쳐지고(더 보기 느낌), 하나 고르면 접힌다.
 */
export function ProcessBar({ value, onChange }: ProcessBarProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [expanded, setExpanded] = useState(false);
  const selectedIdx = Math.max(0, PROCESS_FILTERS.indexOf(value));
  const indicatorX = useSharedValue(selectedIdx * (TILE_W + TILE_GAP));
  const placedRef = useRef(false);

  useEffect(() => {
    const x = selectedIdx * (TILE_W + TILE_GAP);
    if (placedRef.current) {
      indicatorX.value = withSpring(x, INDICATOR_SPRING);
    } else {
      placedRef.current = true;
      indicatorX.value = x;
    }
  }, [indicatorX, selectedIdx]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
  }));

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
    <View>
      <View style={styles.row}>
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}>
          {/* 선택 표시 — 고른 공정 타일 뒤에서 라임 블록이 스르륵 미끄러진다 */}
          <Animated.View
            pointerEvents="none"
            testID="process-indicator"
            style={[styles.indicator, indicatorStyle]}
          />
          {PROCESS_FILTERS.map((p) => {
            const on = value === p;
            return (
              <PressableScale
                key={p}
                onPress={() => onChange(p)}
                haptic="selection"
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
          onPress={() => setExpanded((e) => !e)}
          haptic="selection"
          style={[styles.moreBtn, !allMode && styles.moreBtnOn, expanded && styles.moreBtnOpen]}
          accessibilityRole="button"
          accessibilityLabel={expanded ? '공정 접기' : '공정 더 보기'}
          accessibilityState={{ expanded }}>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={!allMode || expanded ? colors.limeInk : colors.ink2}
          />
        </PressableScale>
      </View>

      {expanded ? (
        <Animated.View entering={FadeInDownSafe} style={styles.panel} testID="process-more-panel">
          <ProcessGrid
            selected={[value]}
            includeAll
            onToggle={(p) => {
              onChange(p);
              setExpanded(false);
            }}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

const FadeInDownSafe = FadeInDown.duration(180);

const styles = themedStyles(() => StyleSheet.create({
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
    borderColor: colors.line,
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
  tileLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.ink2,
  },
  moreBtn: {
    width: 40,
    height: TILE_H,
    borderRadius: 15,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreBtnOn: {
    backgroundColor: colors.limeDim,
    borderColor: colors.limeLine,
  },
  moreBtnOpen: {
    backgroundColor: colors.lime,
    borderColor: colors.limeInk,
  },
  panel: {
    marginTop: 10,
    padding: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  sheetFoot: {
    ...type.small,
    textAlign: 'center',
    color: colors.ink4,
    marginTop: 2,
  },
}));
