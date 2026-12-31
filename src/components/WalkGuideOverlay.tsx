import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  WALK_COVERAGE_SECTORS,
  WALK_COVERAGE_SECTOR_DEG,
  WALK_GUIDE_HFOV_DEG,
  guideSectorSpan,
  normalizeAngle,
} from '@/domain/walkScan';
import type { CoveragePrompt } from '@/domain/coverageGuide';
import type { WalkGuideEvent } from '../../modules/laim-walk';

/**
 * WalkGuideOverlay — 걷으며 3D 스캔의 360° 가이드 + AR 커버리지 안내 (빌드 23 OTA: 전체화면 노란 막 + 자유 걷기 모드)
 *
 *  · 카메라 화면 **전체**를 은은한 반투명 노란 막(야간 투시/필름 느낌)으로 덮는다.
 *  · 12방향 섹터(30°씩)를 지금 카메라가 보는 가로 시야각(≈64°) 안에 세로 띠로 매핑한다 —
 *    화면 가운데가 지금 보고 있는 방향(yaw), 오른쪽으로 돌면 띠가 왼쪽으로 흐른다.
 *  · 아직 안 찍은 방향 = 노란 막(가장자리로 갈수록 옅어지는 그라데이션 + 필름 스캔라인 + 경계 광선).
 *    다음에 채울 방향(targetSector)은 살짝 더 선명한 노란 힌트.
 *  · 찍어서 채운 방향(minFrames 이상) = 막이 위아래로 걷히며 투명해져 **원래 카메라 색**이 그대로 드러난다.
 *
 *  커버리지 가이드(2026-12-30, OTA): 판정은 `domain/coverageGuide` 가 하고 이 오버레이는 그린다 —
 *   · 화살표(왼쪽·오른쪽·앞) + 가운데 카드: "잠깐 멈추세요" → (자동 촬영) → "찍었어요 · 또 이동하세요"
 *   · 위쪽 알약: 남은 곳 N · 지금 층 구역 · 다 찍고 지나온 구역 수
 *
 *  onGuide 이벤트(10Hz) 값만 그린다 — 카메라·캡처는 네이티브가 한다.
 */

/** 노란 적외선 / 야간 투시 팔레트 (테마 스킨과 무관하게 카메라 위에서 항상 노랑) */
const IR = {
  yellow: '#FFE24A',
  bright: '#FFF6B0',
  ink: '#1A1500',
  done: '#C8FF3E',
};

const LIME = '#C8FF3E';
const INK = '#050608';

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
  /** 커버리지 가이드 판정 결과 (없으면 노란 막과 가운데 점만) */
  prompt?: CoveragePrompt | null;
};

function WalkGuideOverlayImpl({ guide, prompt }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const sectors = guide.sectors ?? [];
  const minFrames = guide.minFrames > 0 ? guide.minFrames : 2;
  const total = guide.total > 0 ? guide.total : WALK_COVERAGE_SECTORS;
  const complete = !!guide.cellComplete;
  const yaw = normalizeAngle(guide.yaw);
  // 빌드 33 · 표면 기준 커버리지 — LiDAR 메시가 있으면 12방향 노란 막 대신 표면 조각(벽·천장·바닥·계단) 기준으로 안내한다
  const surfaceMode = guide.surfaceMode === true;
  // 빌드 27: 초광각·줌 방향 가이드 — 네이티브가 알려 준 가로 시야각(도)으로 띠 폭을 맞춘다 (없으면 1× 기준 64°)
  const hfov = guide.hfov && Number.isFinite(guide.hfov) && guide.hfov > 1 ? guide.hfov : WALK_GUIDE_HFOV_DEG;

  /** 30° 섹터 하나가 화면 가로에서 차지하는 폭 (가로 시야각 기준 — 1× 64° 면 화면 폭의 약 47%, 초광각은 더 좀다) */
  const bandWidth = (width * WALK_COVERAGE_SECTOR_DEG) / hfov;

  // 지금 시야각에 걸치거나 곧 들어올 섹터만 — 보통 3~4개
  const spans = useMemo(() => {
    const list: { sector: number; x: number; filled: boolean; isTarget: boolean }[] = [];
    for (let i = 0; i < total; i += 1) {
      const span = guideSectorSpan(i, yaw, hfov);
      if (span.right <= -EDGE_MARGIN || span.left >= 1 + EDGE_MARGIN) continue;
      list.push({
        sector: span.sector,
        x: span.left * width,
        filled: (Number(sectors[span.sector]) || 0) >= minFrames,
        isTarget: !complete && span.sector === guide.targetSector,
      });
    }
    return list;
  }, [yaw, width, total, minFrames, sectors, complete, guide.targetSector, hfov]);

  // 화살표 펄스 — 한 방향으로 살짝 밀렸다 돌아온다 (UI 스레드)
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 520, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const remaining = prompt
    ? prompt.remaining
    : surfaceMode
      ? Math.max(0, Number(guide.surfacePending) || 0)
      : Math.max(0, total - (Number(guide.filled) || 0));
  const arrow = prompt?.arrow ?? null;
  const kind = prompt?.kind ?? null;
  const nudgeX = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 12] });
  const nudgeXNeg = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -12] });
  const nudgeY = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -12] });
  const nudgeYDown = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 10] });

  const arrowWrapStyle =
    arrow === 'left' || arrow === 'right'
      ? [styles.arrowSide, arrow === 'left' ? { left: 18 } : { right: 18 }]
      : styles.arrowTop;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* 전체화면 노란 막 — 안 찍은 방향은 덮고, 찍은 방향은 걷혀서 카메라 색이 그대로 보인다.
          빌드 33 표면 모드에서는 방향 막을 그리지 않는다 (초록 표면 모자이크 + 안내 카드가 기준을 보여 준다) */}
      {!surfaceMode ? (
        <View style={StyleSheet.absoluteFill}>
          {spans.map((s) => (
            <VeilBand key={s.sector} x={s.x} width={bandWidth} height={height} filled={s.filled} isTarget={s.isTarget} />
          ))}
        </View>
      ) : null}

      {/* 아주 작은 가운데 점 — 시야를 가리지 않는 조용한 기준점 */}
      <View style={styles.dotWrap}>
        <View style={styles.dot} />
      </View>

      {/* 남은 곳 · 층 구역 알약 */}
      <View style={[styles.pillWrap, { top: insets.top + 66 }]}>
        <View style={styles.pill}>
          <View style={[styles.pillDot, remaining === 0 && styles.pillDotDone]} />
          <Text style={styles.pillText}>
            {remaining > 0
              ? `${surfaceMode ? '아직 안 본 칸' : '남은 곳'} ${remaining}`
              : surfaceMode
                ? '다 찍었어요'
                : '이 구역 완료'}
            {prompt ? ` · ${prompt.zoneLabel}` : ''}
            {prompt && prompt.zonesDone > 0 ? ` · 구역 ${prompt.zonesDone} 완료` : ''}
          </Text>
        </View>
      </View>

      {/* 화살표 — 회전(좌/우) · 이동/위(앞·위로) */}
      {arrow ? (
        <View style={arrowWrapStyle}>
          <Animated.View
            style={{
              transform: [
                { translateX: arrow === 'left' ? nudgeXNeg : arrow === 'right' ? nudgeX : 0 },
                { translateY: arrow === 'up' ? nudgeY : arrow === 'down' ? nudgeYDown : 0 },
              ],
            }}>
            <View style={styles.arrowCircle}>
              <Ionicons
                name={
                  arrow === 'left'
                    ? 'chevron-back'
                    : arrow === 'right'
                      ? 'chevron-forward'
                      : arrow === 'up'
                        ? 'arrow-up'
                        : 'arrow-down'
                }
                size={36}
                color={LIME}
              />
            </View>
          </Animated.View>
        </View>
      ) : null}

      {/* 가운데 안내 카드 — 잠깐 멈추세요 → 찍었어요 → 다음 안내 */}
      {prompt ? (
        <View style={[styles.cardWrap, { top: height * 0.56 }]}>
          <View
            style={[
              styles.card,
              kind === 'captured' && styles.cardCaptured,
              kind === 'pause' && styles.cardPause,
              kind === 'warning' && styles.cardWarning,
              kind === 'done' && styles.cardDone,
            ]}>
            <Text
              style={[
                styles.title,
                kind === 'pause' && styles.titlePause,
                kind === 'captured' && styles.titleCaptured,
                kind === 'warning' && styles.titleWarning,
                (kind === 'turn' || kind === 'move' || kind === 'detail' || kind === 'stairs') && styles.titleSoft,
                kind === 'done' && styles.titleDone,
              ]}
              numberOfLines={2}>
              {prompt.title}
            </Text>
            {prompt.sub ? (
              <Text style={[styles.sub, kind === 'captured' && styles.subCaptured]} numberOfLines={2}>
                {prompt.sub}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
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
  const p1 = a.prompt ?? null;
  const p2 = b.prompt ?? null;
  if (p1?.key !== p2?.key || p1?.remaining !== p2?.remaining || p1?.zonesDone !== p2?.zonesDone || p1?.zoneLabel !== p2?.zoneLabel) {
    return false;
  }
  if (g1 === g2) return true;
  if (
    g1.yaw !== g2.yaw ||
    g1.targetSector !== g2.targetSector ||
    g1.cellComplete !== g2.cellComplete ||
    g1.filled !== g2.filled ||
    g1.minFrames !== g2.minFrames ||
    g1.total !== g2.total ||
    g1.hfov !== g2.hfov ||
    g1.surfaceMode !== g2.surfaceMode ||
    g1.surfacePending !== g2.surfacePending ||
    g1.surfaceTotal !== g2.surfaceTotal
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

  pillWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(5,6,8,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(200,255,62,0.45)',
  },
  pillDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: LIME, marginRight: 7 },
  pillDotDone: { backgroundColor: '#FFFFFF' },
  pillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', letterSpacing: -0.1 },

  arrowSide: { position: 'absolute', top: '42%' },
  arrowTop: { position: 'absolute', left: 0, right: 0, top: '33%', alignItems: 'center' },
  arrowCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5,6,8,0.62)',
    borderWidth: 1.5,
    borderColor: 'rgba(200,255,62,0.55)',
  },

  cardWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 22 },
  card: {
    minWidth: 200,
    maxWidth: 340,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 22,
    alignItems: 'center',
    backgroundColor: 'rgba(5,6,8,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  cardPause: {
    backgroundColor: 'rgba(5,6,8,0.86)',
    borderWidth: 2,
    borderColor: LIME,
    shadowColor: LIME,
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 0 },
  },
  cardCaptured: { backgroundColor: LIME, borderColor: LIME },
  cardWarning: { borderColor: 'rgba(242,227,166,0.7)' },
  // 초광각·줌 방향 모드 — 한 바퀴 다 찍었을 때 (라임 테두리 · 잠잠한 배경)
  cardDone: { borderColor: LIME, backgroundColor: 'rgba(5,6,8,0.82)' },

  title: { color: '#FFFFFF', fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, textAlign: 'center' },
  titlePause: { color: LIME, fontSize: 24, lineHeight: 30 },
  titleCaptured: { color: INK, fontSize: 22, lineHeight: 28 },
  titleWarning: { color: '#F2E3A6', fontSize: 18, lineHeight: 24 },
  titleSoft: { fontSize: 19, lineHeight: 25 },
  titleDone: { color: LIME, fontSize: 19, lineHeight: 25 },
  sub: { marginTop: 3, color: 'rgba(255,255,255,0.82)', fontSize: 12.5, fontWeight: '600', textAlign: 'center', lineHeight: 17 },
  subCaptured: { color: 'rgba(5,6,8,0.85)', fontWeight: '700', fontSize: 13.5 },
});

export const WalkGuideOverlay = memo(WalkGuideOverlayImpl, sameGuide);
export default WalkGuideOverlay;
