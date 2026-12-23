import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, type, themedStyles } from '@/theme/tokens';

const TICKS = [40, 55, 70, 85] as const;

/**
 * 신뢰도 게이지 — 당근 온도 같은 동그란 온도계 대신 '수평계(수준기)' 모양의 바.
 * 초록 액체가 차오르고, 기포가 현재 값 위치에 떠 있다.
 */
export function TempGauge({ temp, showScale = true }: { temp: number; showScale?: boolean }) {
  const pct = Math.min(100, Math.max(0, temp));
  const bubbleLeft = Math.min(94, Math.max(6, pct));
  return (
    <View style={styles.wrap}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
        {TICKS.map((t) => (
          <View key={t} style={[styles.tick, { left: `${t}%` }]} />
        ))}
        <View style={styles.vial}>
          <View style={styles.bubbleLine}>
            <View style={styles.bubbleTick} />
          </View>
          <View style={[styles.bubble, { left: `${bubbleLeft}%` }]} />
        </View>
      </View>
      {showScale ? (
        <View style={styles.scale}>
          {TICKS.map((t) => (
            <Text key={t} style={[styles.scaleText, { left: `${t}%` }]}>
              {t}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  wrap: { alignSelf: 'stretch' },
  track: {
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surface3,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: colors.lime,
    opacity: 0.55,
  },
  tick: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    width: 2,
    marginLeft: -1,
    backgroundColor: 'rgba(14,15,16,0.18)',
  },
  vial: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  bubbleLine: {
    height: 1,
    backgroundColor: 'rgba(14,15,16,0.25)',
  },
  bubbleTick: {
    position: 'absolute',
    left: '50%',
    top: -4,
    width: 2,
    height: 9,
    marginLeft: -1,
    backgroundColor: 'rgba(14,15,16,0.45)',
  },
  bubble: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    marginLeft: -9,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.lime,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  scale: {
    height: 18,
    marginTop: 4,
  },
  scaleText: {
    ...type.small,
    position: 'absolute',
    width: 34,
    marginLeft: -17,
    textAlign: 'center',
    fontSize: 11,
    color: colors.ink4,
  },
}));
