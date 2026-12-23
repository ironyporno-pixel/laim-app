import React, { useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import { colors, themedStyles } from '@/theme/tokens';

interface Props {
  value: number;
  min?: number;
  max?: number;
  onChange: (km: number) => void;
}

/** 반경 슬라이더 — 누르거나 잡아당겨서 1km ~ 300km(전국)까지 조절 */
export function RadiusSlider({ value, min = 1, max = 300, onChange }: Props) {
  const widthRef = useRef(0);
  const startXRef = useRef(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const update = (x: number) => {
    const w = widthRef.current;
    if (w <= 0) return;
    const p = Math.min(1, Math.max(0, x / w));
    const raw = min + (max - min) * p;
    const km = raw < 30 ? Math.round(raw) : Math.round(raw / 5) * 5;
    onChangeRef.current(Math.min(max, Math.max(min, km)));
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          startXRef.current = e.nativeEvent.locationX;
          update(startXRef.current);
        },
        onPanResponderMove: (_e, g) => {
          update(startXRef.current + g.dx);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const pct = Math.min(1, Math.max(0, (value - min) / (max - min))) * 100;

  return (
    <View
      style={styles.hit}
      onLayout={(e) => {
        widthRef.current = e.nativeEvent.layout.width;
      }}
      {...responder.panHandlers}
      accessibilityRole="adjustable"
      accessibilityLabel="활동 반경"
      accessibilityValue={{ min, max, now: value }}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
      <View style={[styles.thumb, { left: `${pct}%` }]} />
    </View>
  );
}

const THUMB = 24;

const styles = themedStyles(() => StyleSheet.create({
  hit: {
    height: 40,
    justifyContent: 'center',
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surface3,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.lime,
  },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    marginLeft: -THUMB / 2,
    borderRadius: THUMB / 2,
    backgroundColor: colors.lime,
    borderWidth: 3,
    borderColor: colors.bg,
  },
}));
