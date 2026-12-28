import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TEMP_TICKS, gaugePercent } from '@/domain/levels';
import { colors, type, themedStyles } from '@/theme/tokens';

/** 기포 반지름만큼 양끝을 비워 막대 밖으로 잘리지 않게 한다 */
const BUBBLE_MIN = 3;
const BUBBLE_MAX = 97;

/**
 * 신뢰도 게이지 — 당근 온도 같은 동그란 온도계 대신 '수평계(수준기)' 모양의 바.
 * 초록 액체가 차오르고, 기포가 현재 값 위치에 떠 있다.
 *
 * 막대는 0~100 이 아니라 실제 신뢰도 구간(GAUGE_MIN 35 ~ GAUGE_MAX 85)을 펼쳐 보여 준다.
 * 채움·기포·눈금 선·눈금 숫자가 모두 gaugePercent() 하나로 계산되므로 눈금 38·55·68·80 과
 * 기포 위치가 정확히 같은 비율 위에 놓인다 (36.5 는 38 눈금 왼쪽).
 */
export function TempGauge({ temp, showScale = true }: { temp: number; showScale?: boolean }) {
  const pct = gaugePercent(temp);
  const bubbleLeft = Math.min(BUBBLE_MAX, Math.max(BUBBLE_MIN, pct));
  return (
    <View style={styles.wrap}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
        {TEMP_TICKS.map((t) => (
          <View key={t} style={[styles.tick, { left: `${gaugePercent(t)}%` }]} />
        ))}
        <View style={styles.vial}>
          <View style={styles.bubbleLine} />
          <View style={[styles.bubble, { left: `${bubbleLeft}%` }]} />
        </View>
      </View>
      {showScale ? (
        <View style={styles.scale}>
          {TEMP_TICKS.map((t) => (
            <Text key={t} style={[styles.scaleText, { left: `${gaugePercent(t)}%` }]}>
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
  /** 기포 14px — 36.5 의 기포(중심 3%)와 38 눈금(6%) 사이가 떨어져 보이도록 조금 줄였다 */
  bubble: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    marginLeft: -7,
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
