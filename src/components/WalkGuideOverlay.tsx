import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import {
  WALK_COVERAGE_SECTORS,
  WALK_COVERAGE_SECTOR_DEG,
  WALK_GUIDE_HFOV_DEG,
  guideSectorSpan,
  normalizeAngle,
} from '@/domain/walkScan';
import type { WalkGuideEvent } from '../../modules/laim-walk';

/**
 * WalkGuideOverlay — 걷으며 3D 스캔의 360° 가이드 오버레이 (빌드 23 OTA: 전체화면 노란 막 + 자유 걷기 모드)
 *
 *  · 카메라 화면 **전체**를 은은한 반투명 노란 막(야간 투시/필름 느낌)으로 덮는다.
 *  · 12방향 섹터(30°씩)를 지금 카메라가 보는 가로 시야각(≈64°) 안에 세로 띠로 매핑한다 —
 *    화면 가운데가 지금 보고 있는 방향(yaw), 오른쪽으로 돌면 띠가 왼쪽으로 흐른다.
 *  · 아직 안 찍은 방향 = 노란 막(가장자리로 갈수록 옅어지는 그라데이션 + 필름 스캔라인 + 경계 광선).
 *    다음에 채울 방향(targetSector)은 살짝 더 선명한 노란 힌트.
 *  · 찍어서 채운 방향(minFrames 이상) = 막이 위아래로 걷히며 투명해져 **원래 카메라 색**이 그대로 드러난다.
 *    360° 를 다 채우면(cellComplete) 모든 막이 0이 되어 깨끗한 카메라 화면만 남는다.
 *
 *  자유 걷기 모드(2026-12-27): 숙제 느낌 UI 를 걷어냈다 —
 *   · 깜빡이는 좌/우 회전 화살표 · 이동 화살표 없음
 *   · `남은 방향 N / 12` · `이 구역 360° 완료` 카운터 알약 없음
 *   · hold_still 때 커지는 조준점 없음 (시야를 가리지 않는 아주 작은 점 하나만)
 *  노란 막이 찍은 방향마다 걷혀 카메라 색이 드러나는 핵심 시각 효과만 남긴다.
 *
 *  onGuide 이벤트(10Hz) 값만 그린다 — 카메라·캡처는 네이티브가 한다.
 *  위치·투명도·스케일 애니메이션은 모두 useNativeDriver — 10Hz 이벤트 사이를 UI 스레드에서 채운다.
 */

/** 노란 적외선 / 야간 투시 팔레트 (테마 스킨과 무관하게 카메라 위에서 항상 노랑) */
const IR = {
  yellow: '#FFE24A',
  bright: '#FFF6B0',
  ink: '#1A1500',
  done: '#C8FF3E',
};

/** 화면 밖이어도 이만큼 가까우면 미리 그린다 (띠가 화면 가장자리로 매끄럽게 들어오도록) */
const EDGE_MARGIN = 0.22;

/** 안 찍은 방향의 노란 막 — 좌우 경계로 갈수록 옅어지는 그라데이션 (가운데 알파 ≈ 0.26) */
const VEIL_COLORS = ['rgba(255,214,64,0)', 'rgba(255,214,64,0.26)', 'rgba(255,214,64,0.26)', 'rgba(255,214,64,0)'] as const;
/** 다음 목표 방향 힌트 — 기본 막 위에 살짝 더 밝은 노랑 (+0.15) */
const TARGET_COLORS = ['rgba(255,236,110,0)', 'rgba(255,236,110,0.15)', 'rgba(255,236,110,0.15)', 'rgba(255,236,110,0)'] as const;
const VEIL_STOPS = [0, 0.1, 0.9, 1] as const;

/** 필름 스캔라인 — 세로 화면을 가로로 가로지르는 미세한 결 (화면 높이 비율) */
const SCAN_LINE_TOPS = [0.06, 0.14, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.94];

type Props = {
  guide: WalkGuideEvent;
};

function WalkGuideOverlayImpl({ guide }: Props) {
  const { width, height } = useWindowDimensions();

  const sectors = guide.sectors ?? [];
  const minFrames = guide.minFrames > 0 ? guide.minFrames : 2;
  const total = guide.total > 0 ? guide.total : WALK_COVERAGE_SECTORS;
  const complete = !!guide.cellComplete;
  const yaw = normalizeAngle(guide.yaw);

  /** 30° 섹터 하나가 화면 가로에서 차지하는 폭 (가로 시야각 64° 기준 화면 폭의 약 47%) */
  const bandWidth = (width * WALK_COVERAGE_SECTOR_DEG) / WALK_GUIDE_HFOV_DEG;

  // 지금 시야각에 걸치거나 곧 들어올 섹터만 — 보통 3~4개
  const spans = useMemo(() => {
    const list: { sector: number; x: number; filled: boolean; isTarget: boolean }[] = [];
    for (let i = 0; i < total; i += 1) {
      const span = guideSectorSpan(i, yaw);
      if (span.right <= -EDGE_MARGIN || span.left >= 1 + EDGE_MARGIN) continue;
      list.push({
        sector: span.sector,
        x: span.left * width,
        filled: (Number(sectors[span.sector]) || 0) >= minFrames,
        isTarget: !complete && span.sector === guide.targetSector,
      });
    }
    return list;
  }, [yaw, width, total, minFrames, sectors, complete, guide.targetSector]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* 전체화면 노란 막 — 안 찍은 방향은 덮고, 찍은 방향은 걷혀서 카메라 색이 그대로 보인다 */}
      <View style={StyleSheet.absoluteFill}>
        {spans.map((s) => (
          <VeilBand key={s.sector} x={s.x} width={bandWidth} height={height} filled={s.filled} isTarget={s.isTarget} />
        ))}
      </View>

      {/* 아주 작은 가운데 점 — 시야를 가리지 않는 조용한 기준점 (커짐·링·화살표·카운터 없음) */}
      <View style={styles.dotWrap}>
        <View style={styles.dot} />
      </View>
    </View>
  );
}

/**
 * 방향 띠 하나 — 화면을 세로로 꽉 채우는 반투명 노란 막.
 *  · yaw 가 바뀌면(10Hz) 120ms 동안 translateX 를 이어 줘서 띠가 부드럽게 흐른다.
 *  · 채워진 방향은 위아래로 걷히며(scaleY↓) 투명해진다 → 그 자리는 원래 카메라 화면.
 *  · 다음 목표 방향은 살짝 더 밝은 노랑 레이어가 겹친다.
 */
const VeilBand = memo(function VeilBand({
  x,
  width,
  height,
  filled,
  isTarget,
}: {
  x: number;
  width: number;
  height: number;
  filled: boolean;
  isTarget: boolean;
}) {
  const tx = useRef(new Animated.Value(x)).current;
  const veil = useRef(new Animated.Value(filled ? 0 : 1)).current;
  const hot = useRef(new Animated.Value(isTarget ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(tx, { toValue: x, duration: 120, easing: Easing.linear, useNativeDriver: true }).start();
  }, [x, tx]);

  useEffect(() => {
    Animated.timing(veil, {
      toValue: filled ? 0 : 1,
      duration: filled ? 620 : 200,
      easing: filled ? Easing.out(Easing.cubic) : Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [filled, veil]);

  useEffect(() => {
    Animated.timing(hot, { toValue: isTarget ? 1 : 0, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [isTarget, hot]);

  const scaleY = veil.interpolate({ inputRange: [0, 1], outputRange: [0.02, 1] });

  return (
    <Animated.View
      style={[styles.band, { width, height, opacity: veil, transform: [{ translateX: tx }, { scaleY }] }]}>
      {/* 기본 노란 막 — 좌우 경계로 갈수록 옅어지는 그라데이션 */}
      <LinearGradient
        colors={VEIL_COLORS}
        locations={VEIL_STOPS}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
      {/* 목표 방향 힌트 — 추가로 살짝 더 밝은 노랑 */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: hot }]}>
        <LinearGradient
          colors={TARGET_COLORS}
          locations={VEIL_STOPS}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      {/* 필름 스캔라인 — 가로로 미세한 결 */}
      {SCAN_LINE_TOPS.map((t) => (
        <View key={t} style={[styles.scanline, { top: `${t * 100}%` }]} />
      ))}
      {/* 경계 광선 — 이 방향 띠의 왼쪽 경계 */}
      <View style={styles.edgeLight} />
    </Animated.View>
  );
});

function sameGuide(a: Props, b: Props): boolean {
  const g1 = a.guide;
  const g2 = b.guide;
  if (g1 === g2) return true;
  if (
    g1.yaw !== g2.yaw ||
    g1.targetSector !== g2.targetSector ||
    g1.cellComplete !== g2.cellComplete ||
    g1.filled !== g2.filled ||
    g1.minFrames !== g2.minFrames ||
    g1.total !== g2.total
  ) {
    return false;
  }
  const s1 = g1.sectors ?? [];
  const s2 = g2.sectors ?? [];
  if (s1.length !== s2.length) return false;
  for (let i = 0; i < s1.length; i += 1) {
    if (s1[i] !== s2[i]) return false;
  }
  return true;
}

const styles = StyleSheet.create({
  band: { position: 'absolute', left: 0, top: 0 },
  scanline: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(26,21,0,0.1)' },
  edgeLight: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: 'rgba(255,246,176,0.5)',
    shadowColor: IR.yellow,
    shadowOpacity: 0.7,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 0 },
  },

  dotWrap: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,246,176,0.55)' },
});

export const WalkGuideOverlay = memo(WalkGuideOverlayImpl, sameGuide);
export default WalkGuideOverlay;
