import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  WALK_COVERAGE_SECTORS,
  WALK_COVERAGE_SECTOR_DEG,
  WALK_GUIDE_HFOV_DEG,
  guideSectorSpan,
  normalizeAngle,
} from '@/domain/walkScan';
import type { WalkGuideEvent } from '../../modules/laim-walk';

/**
 * WalkGuideOverlay — 걷으며 3D 스캔의 360° 가이드 오버레이 (빌드 23 OTA: 전체화면 노란 막)
 *
 *  · 카메라 화면 **전체**를 은은한 반투명 노란 막(야간 투시/필름 느낌)으로 덮는다.
 *  · 12방향 섹터(30°씩)를 지금 카메라가 보는 가로 시야각(≈64°) 안에 세로 띠로 매핑한다 —
 *    화면 가운데가 지금 보고 있는 방향(yaw), 오른쪽으로 돌면 띠가 왼쪽으로 흐른다.
 *  · 아직 안 찍은 방향 = 노란 막(가장자리로 갈수록 옅어지는 그라데이션 + 필름 스캔라인 + 경계 광선).
 *    다음 목표 방향(targetSector)은 살짝 더 선명한 노란 힌트.
 *  · 찍어서 채운 방향(minFrames 이상) = 막이 위아래로 걷히며 투명해져 **원래 카메라 색**이 그대로 드러난다.
 *    360° 를 다 채우면(cellComplete) 모든 막이 0이 되어 깨끗한 카메라 화면만 남는다.
 *  · 가운데 작은 조준점은 hold_still 일 때만 부드럽게 커지고, 좌/우 가장자리(또는 다 찍은 뒤 아래쪽)에
 *    다음에 돌/이동할 방향 화살표가 깜빡인다. 아래쪽에 남은 방향 카운터.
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
  const insets = useSafeAreaInsets();

  const sectors = guide.sectors ?? [];
  const minFrames = guide.minFrames > 0 ? guide.minFrames : 2;
  const total = guide.total > 0 ? guide.total : WALK_COVERAGE_SECTORS;
  const filledCount = Math.max(0, Number(guide.filled) || 0);
  const complete = !!guide.cellComplete;
  const yaw = normalizeAngle(guide.yaw);
  const holding = guide.hint === 'hold_still';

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

  // 다음 방향 화살표 깜빡임
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.3, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  // 가운데 조준점 — hold_still 이면 부드럽게 커진다
  const aim = useRef(new Animated.Value(holding ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(aim, {
      toValue: holding ? 1 : 0,
      duration: holding ? 220 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [holding, aim]);
  const ringScale = aim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] });
  const haloScale = aim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });
  const dotScale = aim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] });

  // 화살표 — 아직 덜 찼으면 좌/우 가장자리 회전 화살표, 다 찼으면 아래쪽 이동 화살표
  const showArrow = !!guide.hasArrow && Number.isFinite(guide.arrowDeg);
  const arrowDeg = Number.isFinite(guide.arrowDeg) ? guide.arrowDeg : 0;
  const moveMode = complete && showArrow;
  const turnArrow = !complete && showArrow && !holding && Math.abs(arrowDeg) >= 5;
  const arrowSide: 'left' | 'right' = arrowDeg >= 0 ? 'right' : 'left';
  const moveTilt = Math.max(-90, Math.min(90, arrowDeg));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* 전체화면 노란 막 — 안 찍은 방향은 덮고, 찍은 방향은 걷혀서 카메라 색이 그대로 보인다 */}
      <View style={StyleSheet.absoluteFill}>
        {spans.map((s) => (
          <VeilBand key={s.sector} x={s.x} width={bandWidth} height={height} filled={s.filled} isTarget={s.isTarget} />
        ))}
      </View>

      {/* 가운데 조준점 — hold_still 일 때만 부드럽게 확대 */}
      <View style={styles.reticleWrap}>
        <View style={styles.reticleBox}>
          <Animated.View style={[styles.reticleHalo, { opacity: aim, transform: [{ scale: haloScale }] }]} />
          <Animated.View style={[styles.reticleRing, { transform: [{ scale: ringScale }] }]} />
          <Animated.View style={[styles.reticleDot, { transform: [{ scale: dotScale }] }]} />
        </View>
      </View>

      {/* 다음에 돌 방향 — 화면 좌/우 가장자리의 깜빡이는 화살표 */}
      {turnArrow ? (
        <Animated.View
          style={[
            styles.arrowBubble,
            arrowSide === 'right' ? styles.arrowBubbleRight : styles.arrowBubbleLeft,
            { opacity: pulse },
          ]}>
          <View style={[styles.chevron, arrowSide === 'right' ? styles.chevronRight : styles.chevronLeft]} />
        </Animated.View>
      ) : null}

      {/* 360° 다 찬 구역 — 이동할 방향(위쪽 화살표를 moveDeg 만큼 기울임) */}
      {moveMode ? (
        <Animated.View style={[styles.moveArrowWrap, { bottom: insets.bottom + 172, opacity: pulse }]}>
          <View style={[styles.arrowBubble, styles.arrowBubbleStatic, { transform: [{ rotate: `${moveTilt}deg` }] }]}>
            <View style={[styles.chevron, styles.chevronUp]} />
          </View>
        </Animated.View>
      ) : null}

      {/* 남은 방향 카운터 */}
      <View style={[styles.counterWrap, { bottom: insets.bottom + 110 }]}>
        <View style={[styles.counterPill, complete && styles.counterPillDone]}>
          <View style={[styles.counterDot, complete && styles.counterDotDone]} />
          <Text style={[styles.counterText, complete && styles.counterTextDone]}>
            {complete ? '이 구역 360° 완료' : `남은 방향 ${Math.max(0, total - filledCount)} / ${total}`}
          </Text>
        </View>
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
    g1.hint !== g2.hint ||
    g1.cellComplete !== g2.cellComplete ||
    g1.hasArrow !== g2.hasArrow ||
    g1.arrowDeg !== g2.arrowDeg ||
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

  reticleWrap: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  reticleBox: { width: 56, height: 56 },
  reticleHalo: {
    position: 'absolute',
    left: 5,
    top: 5,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: IR.yellow,
    backgroundColor: 'rgba(255,226,74,0.14)',
  },
  reticleRing: {
    position: 'absolute',
    left: 17,
    top: 17,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: 'rgba(255,238,140,0.75)',
  },
  reticleDot: { position: 'absolute', left: 26, top: 26, width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,246,176,0.95)' },

  arrowBubble: {
    position: 'absolute',
    top: '50%',
    width: 46,
    height: 46,
    marginTop: -23,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14,15,16,0.55)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,226,74,0.7)',
    shadowColor: IR.yellow,
    shadowOpacity: 0.7,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  arrowBubbleLeft: { left: 18 },
  arrowBubbleRight: { right: 18 },
  arrowBubbleStatic: { position: 'relative', top: 0, marginTop: 0 },
  moveArrowWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },

  chevron: { width: 15, height: 15, borderColor: IR.bright },
  chevronRight: { borderTopWidth: 3.5, borderRightWidth: 3.5, transform: [{ rotate: '45deg' }], marginLeft: -4 },
  chevronLeft: { borderTopWidth: 3.5, borderLeftWidth: 3.5, transform: [{ rotate: '-45deg' }], marginRight: -4 },
  chevronUp: { borderTopWidth: 3.5, borderLeftWidth: 3.5, transform: [{ rotate: '45deg' }], marginTop: 4 },

  counterWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  counterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,226,74,0.45)',
  },
  counterPillDone: { borderColor: 'rgba(200,255,62,0.55)' },
  counterDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: IR.yellow },
  counterDotDone: { backgroundColor: IR.done },
  counterText: { fontSize: 13, fontWeight: '800', color: IR.yellow, letterSpacing: 0.2 },
  counterTextDone: { color: IR.done },
});

export const WalkGuideOverlay = memo(WalkGuideOverlayImpl, sameGuide);
export default WalkGuideOverlay;
