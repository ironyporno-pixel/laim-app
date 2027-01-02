import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TEMP_TICKS, gaugePercent } from '@/domain/levels';
import { colors, isLightSkin, type, themedStyles, useThemeVersion } from '@/theme/tokens';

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
  // 2027-01-02 C안 — 라이트에서는 눈금 숫자(38·55·68·80)를 덜어 낸다 (다크는 그대로)
  const light = isLightSkin(useThemeVersion());
  const pct = gaugePercent(temp);
  const bubbleLeft = Math.min(BUBBLE_MAX, Math.max(BUBBLE_MIN, pct));
  return (
    <View style={styles.wrap}>
      <View style={[styles.track, light && styles.trackL]}>
        <View style={[styles.fill, light && styles.fillL, { width: `${pct}%` }]} />
        {TEMP_TICKS.map((t) => (
          <View key={t} style={[styles.tick, light && styles.tickL, { left: `${gaugePercent(t)}%` }]} />
        ))}
        <View style={styles.vial}>
          <View style={[styles.bubbleLine, light && styles.bubbleLineL]} />
          <View style={[styles.bubble, light && styles.bubbleL, { left: `${bubbleLeft}%` }]} />
        </View>
      </View>
      {showScale && !light ? (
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

const styles = themedStyles(() => {
  return StyleSheet.create({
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
  /* 2027-01-02 C안 — 라이트: 수평계 트랙 24 · 차콜 채움(#28313A) · 흰 손잡이 24px 테두리 #2B343C */
  trackL: {
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(43,52,60,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(43,52,60,0.07)',
  },
  fillL: {
    backgroundColor: '#28313A',
    opacity: 1,
  },
  tickL: {
    top: 7,
    bottom: 7,
    width: 1.5,
    marginLeft: -0.75,
    backgroundColor: 'rgba(43,52,60,0.20)',
  },
  bubbleLineL: {
    backgroundColor: 'transparent',
  },
  bubbleL: {
    width: 24,
    height: 24,
    borderRadius: 12,
    marginLeft: -12,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#2B343C',
    shadowColor: '#2B343C',
    shadowOpacity: 0.22,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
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
  });
});
