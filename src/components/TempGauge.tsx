import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, type, themedStyles } from '@/theme/tokens';

const TICKS = [40, 55, 70, 85] as const;

/** 신뢰도 게이지 (0°~99.9°) — 40/55/70/85° 에 등급 문턱 표시 */
export function TempGauge({ temp, showScale = true }: { temp: number; showScale?: boolean }) {
  const pct = Math.min(100, Math.max(0, temp));
  return (
    <View style={styles.wrap}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
        {TICKS.map((t) => (
          <View key={t} style={[styles.tick, { left: `${t}%` }]} />
        ))}
      </View>
      {showScale ? (
        <View style={styles.scale}>
          {TICKS.map((t) => (
            <Text key={t} style={[styles.scaleText, { left: `${t}%` }]}>
              {t}°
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
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.surface3,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 6,
    backgroundColor: colors.lime,
  },
  tick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    backgroundColor: 'rgba(14,15,16,0.55)',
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
