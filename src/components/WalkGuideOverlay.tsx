import React, { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { WALK_COVERAGE_SECTOR_DEG, WALK_COVERAGE_SECTORS } from '@/domain/walkScan';
import type { WalkGuideEvent } from '../../modules/laim-walk';

/**
 * WalkGuideOverlay — 걷으며 3D 스캔의 360° 가이드 오버레이 (빌드 23)
 *
 *  · 노란색 적외선 / 야간 투시경 스타일 — 화면 가운데 링을 12방향 섹터(30°씩)로 나눈다.
 *  · 아직 안 찍은 섹터 = 노란 야간 투시 막(스캔라인) / 찍어서 채운 섹터 = 노란색이 지워져 투명(그냥 카메라 화면).
 *    그래서 한 바퀴 다 돌면 링의 노란색이 점점 사라져 0이 된다.
 *  · 링은 세계 고정 — 지금 보고 있는 방향(위쪽 흰 표식)이 항상 링의 꼭대기.
 *    다음에 돌 방향(또는 다 찍었을 때 옮겨 갈 칸 방향)에 깜빡이는 노란 화살표가 뜬다.
 *  · 가운데 조준점은 '여기서 머무르세요'(hold_still)일 때 커진다.
 *
 *  이 컴포넌트는 onGuide 이벤트(10Hz)의 값만 그린다 — 카메라·캡처는 네이티브가 한다.
 */

/** 노란 적외선 / 야간 투시 팔레트 (테마 스킨과 무관하게 카메라 위에서 항상 노랑) */
const IR = {
  yellow: '#FFE24A',
  bright: '#FFF6B0',
  fill: 'rgba(255,226,74,0.28)',
  fillTarget: 'rgba(255,226,74,0.58)',
  ink: '#1A1500',
  done: '#C8FF3E',
};

function normalizeDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

type Props = {
  guide: WalkGuideEvent;
};

export function WalkGuideOverlay({ guide }: Props) {
  const { width, height } = useWindowDimensions();
  const size = Math.round(Math.min(width * 0.86, height * 0.44, 340));
  const thickness = Math.max(22, Math.round(size * 0.085));
  const top = Math.round(height * 0.5 - size / 2);
  const left = Math.round((width - size) / 2);

  const sectors = guide.sectors ?? [];
  const minFrames = guide.minFrames > 0 ? guide.minFrames : 2;
  const total = guide.total > 0 ? guide.total : WALK_COVERAGE_SECTORS;
  const complete = !!guide.cellComplete;

  // 다음 방향 화살표 깜빡임
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.25, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const holding = guide.hint === 'hold_still';
  const showArrow = !!guide.hasArrow && Number.isFinite(guide.arrowDeg);
  const arrowDeg = Number.isFinite(guide.arrowDeg) ? guide.arrowDeg : 0;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.ringBox, { top, left, width: size, height: size }]}>
        {/* 세계 고정 링 — 지금 보는 방향이 위로 오도록 -yaw 만큼 돌린다 */}
        <View style={[styles.rotator, { width: size, height: size, transform: [{ rotate: `${-normalizeDeg(guide.yaw)}deg` }] }]}>
          {Array.from({ length: total }).map((_, i) => {
            const count = Number(sectors[i]) || 0;
            const filled = count >= minFrames;
            const isTarget = !complete && i === guide.targetSector;
            return <SectorWedge key={i} index={i} size={size} thickness={thickness} filled={filled} isTarget={isTarget} />;
          })}
        </View>

        {/* 지금 보는 방향 — 링 꼭대기의 흰 눈금 */}
        <View style={styles.nowMark} />

        {/* 다음에 돌 방향(또는 다 찍은 뒤 옮겨 갈 방향) — 링 위 깜빡이는 노란 화살표 */}
        {showArrow ? (
          <Animated.View
            style={[
              styles.arrowWrap,
              { width: size, height: size, opacity: pulse, transform: [{ rotate: `${arrowDeg}deg` }] },
            ]}>
            <View style={styles.arrowHead} />
          </Animated.View>
        ) : null}

        {/* 가운데 조준점 — 머무르라는 중이면 커진다 */}
        <View style={styles.reticleWrap}>
          <View style={[styles.reticleRing, holding && styles.reticleRingHot]} />
          <View style={[styles.reticleDot, holding && styles.reticleDotHot]} />
        </View>
      </View>

      {/* 남은 방향 수 */}
      <View style={[styles.counterPill, { top: top + size + 10 }]}>
        <View style={[styles.counterDot, complete && styles.counterDotDone]} />
        <Text style={[styles.counterText, complete && styles.counterTextDone]}>
          {complete ? '이 구역 360° 완료' : `남은 방향 ${Math.max(0, total - (guide.filled || 0))} / ${total}`}
        </Text>
      </View>
    </View>
  );
}

/**
 * 섹터 하나 — 링 바깥쪽에 놓인 30° 짜리 막.
 * 채워지면 노란색을 지워 투명하게(페이드 아웃) — 그 자리는 그냥 카메라 화면이 보인다.
 */
const SectorWedge = memo(function SectorWedge({
  index,
  size,
  thickness,
  filled,
  isTarget,
}: {
  index: number;
  size: number;
  thickness: number;
  filled: boolean;
  isTarget: boolean;
}) {
  const opacity = useRef(new Animated.Value(filled ? 0 : 1)).current;
  useEffect(() => {
    Animated.timing(opacity, {
      toValue: filled ? 0 : 1,
      duration: filled ? 420 : 160,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [filled, opacity]);

  const radius = (size - thickness) / 2;
  const chord = 2 * radius * Math.sin(((WALK_COVERAGE_SECTOR_DEG * Math.PI) / 180) / 2);
  const barW = Math.max(12, Math.round(chord) - 4);

  return (
    <Animated.View
      style={[
        styles.wedgeWrap,
        { width: size, height: size, opacity, transform: [{ rotate: `${index * WALK_COVERAGE_SECTOR_DEG}deg` }] },
      ]}>
      <View
        style={[
          styles.wedge,
          {
            width: barW,
            height: thickness,
            left: Math.round((size - barW) / 2),
            borderRadius: Math.max(5, Math.round(thickness * 0.26)),
            backgroundColor: isTarget ? IR.fillTarget : IR.fill,
            borderColor: isTarget ? IR.bright : IR.yellow,
          },
        ]}>
        <View style={[styles.scanline, { top: '24%' }]} />
        <View style={[styles.scanline, { top: '50%' }]} />
        <View style={[styles.scanline, { top: '76%' }]} />
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  ringBox: { position: 'absolute' },
  rotator: { position: 'absolute', left: 0, top: 0 },
  wedgeWrap: { position: 'absolute', left: 0, top: 0 },
  wedge: {
    position: 'absolute',
    top: 0,
    borderWidth: 1.5,
    overflow: 'hidden',
    shadowColor: IR.yellow,
    shadowOpacity: 0.65,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  scanline: { position: 'absolute', left: 4, right: 4, height: 1.5, borderRadius: 1, backgroundColor: 'rgba(26,21,0,0.5)' },

  nowMark: {
    position: 'absolute',
    left: '50%',
    top: -14,
    marginLeft: -2,
    width: 4,
    height: 18,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    shadowColor: IR.yellow,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },

  arrowWrap: { position: 'absolute', left: 0, top: 0 },
  arrowHead: {
    position: 'absolute',
    left: '50%',
    top: -24,
    marginLeft: -11,
    width: 0,
    height: 0,
    borderLeftWidth: 11,
    borderRightWidth: 11,
    borderTopWidth: 18,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: IR.yellow,
    shadowColor: IR.yellow,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },

  reticleWrap: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  reticleRing: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: 'rgba(255,226,74,0.5)',
  },
  reticleRingHot: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2.5,
    borderColor: IR.yellow,
    backgroundColor: 'rgba(255,226,74,0.14)',
  },
  reticleDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,226,74,0.9)' },
  reticleDotHot: { backgroundColor: IR.bright },

  counterPill: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  counterDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: IR.yellow },
  counterDotDone: { backgroundColor: IR.done },
  counterText: {
    fontSize: 13,
    fontWeight: '800',
    color: IR.yellow,
    letterSpacing: 0.2,
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowRadius: 4,
  },
  counterTextDone: { color: IR.done },
});

export default WalkGuideOverlay;
