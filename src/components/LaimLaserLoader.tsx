import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { buildLaserScene } from '@/domain/laserScene';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { GLASS } from '@/theme/spatial';

/**
 * LaimLaserLoader — 저장된 로그인이 확인되는 동안(세션 복원·live 전환) 웰컴(둘러보기) 대신 보여 주는 로딩 화면
 *
 *  · 깊은 옵시디언(#050608) 바탕 + 바닥 투시 격자 + 입체 건축 와이어프레임(슬래브·홀·저층동·타워)
 *  · 위→아래로 수평 레이저 스캔 라인이 훑고 지나가며 와이어프레임을 라임(#C8FF3E)으로 그려 낸다
 *      → 한 바퀴 그리고 잠시 머문 뒤, 어두움 속으로 사라졌다가 다시 그리는 루프
 *  · 화면 아래에는 절제된 `라임` 워드마크 + 호흡하는 라임 점 + 얇은 진행 광선(불필요한 문구 없음)
 *  · 무거운 3D·SVG 라이브러리 없이 RN View + Animated 만 사용, '동작 줄이기'면 정지 장면만 보여 준다
 */

const NATIVE_DRIVER = Platform.OS !== 'web';

/** 스캔 한 바퀴(ms) — 위→아래 그리기 · 머묾 · 사라짐 */
const CYCLE_MS = 3600;
/** 진행률 0..1 안에서 스캔 라인이 바닥까지 닿는 지점 */
const SCAN_END = 0.86;
/** 다 그린 뒤 머무는 끝 지점 (그 뒤 1까지 어두워지며 사라진다) */
const HOLD_END = 0.93;

const TRAIL_H = 68;
const BEAM_H = 2;
const BEAM_W = 28;
const TRACK_W = 88;

const LIME_RGB = '200,255,62';

export function LaimLaserLoader() {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  const scene = useMemo(() => (dims ? buildLaserScene(dims.w, dims.h) : null), [dims]);

  const progress = useRef(new Animated.Value(0)).current;
  const dotOpacity = useRef(new Animated.Value(1)).current;
  const beamProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) return;
    const scanLoop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: CYCLE_MS,
        easing: Easing.linear,
        useNativeDriver: NATIVE_DRIVER,
      }),
    );
    const dotLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(dotOpacity, {
          toValue: 0.35,
          duration: 800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
        Animated.timing(dotOpacity, {
          toValue: 1,
          duration: 800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
    );
    const beamLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(240),
        Animated.timing(beamProgress, {
          toValue: 1,
          duration: 1300,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
    );
    scanLoop.start();
    dotLoop.start();
    beamLoop.start();
    return () => {
      scanLoop.stop();
      dotLoop.stop();
      beamLoop.stop();
      progress.stopAnimation();
      progress.setValue(0);
      dotOpacity.stopAnimation();
      dotOpacity.setValue(1);
      beamProgress.stopAnimation();
      beamProgress.setValue(0);
    };
  }, [reduceMotion, progress, dotOpacity, beamProgress]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    const h = Math.round(e.nativeEvent.layout.height);
    if (w > 0 && h > 0 && (!dims || dims.w !== w || dims.h !== h)) setDims({ w, h });
  };

  const sceneHeight = scene?.height ?? 0;

  /* 스캔 타임라인 — 진행률 하나로 마스크·레이저·페이드를 함께 움직인다 (네이티브 드라이버) */
  const scanY = progress.interpolate({
    inputRange: [0, SCAN_END, 1],
    outputRange: [0, sceneHeight, sceneHeight],
    extrapolate: 'clamp',
  });
  const sceneOpacity = progress.interpolate({
    inputRange: [0, 0.04, HOLD_END, 1],
    outputRange: [0, 1, 1, 0],
    extrapolate: 'clamp',
  });
  const scanOpacity = progress.interpolate({
    inputRange: [0, 0.03, SCAN_END - 0.015, SCAN_END + 0.015, 1],
    outputRange: [0, 1, 1, 0, 0],
    extrapolate: 'clamp',
  });
  const beamX = beamProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [-BEAM_W, TRACK_W],
  });

  return (
    <View style={styles.root} onLayout={onLayout}>
      {scene ? (
        <>
          {/* 장면 레이어 — 격자·와이어프레임·스캔 라인 */}
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: reduceMotion ? 1 : sceneOpacity }]}>
              {/* 은은한 라임 안개 — 건축 볼륨 뒤 공기감 */}
              <LinearGradient
                colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.055)', 'rgba(200,255,62,0)']}
                locations={[0, 0.55, 1]}
                style={[styles.ambient, { top: sceneHeight * 0.18, height: sceneHeight * 0.42 }]}
              />

              {scene.segs.map((s, i) => {
                const dx = s.x2 - s.x1;
                const dy = s.y2 - s.y1;
                const len = Math.hypot(dx, dy);
                const cx = (s.x1 + s.x2) / 2;
                const cy = (s.y1 + s.y2) / 2;
                return (
                  <View
                    key={i}
                    style={[
                      styles.seg,
                      {
                        left: cx - len / 2,
                        top: cy - s.width / 2,
                        width: len,
                        height: s.width,
                        borderRadius: s.width / 2,
                        backgroundColor: `rgba(${LIME_RGB},${s.alpha})`,
                        transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
                      },
                      s.glow && styles.segGlow,
                    ]}
                  />
                );
              })}

              {scene.nodes.map((n, i) => (
                <View
                  key={`n-${i}`}
                  style={[
                    styles.node,
                    { left: n.x - 2, top: n.y - 2, backgroundColor: `rgba(214,255,110,${n.alpha})` },
                  ]}
                />
              ))}

              {/* 스캔 라인 아래쪽을 가려 '그려지는' 효과 — 진행률만큼 아래로 내려간다 */}
              {!reduceMotion ? (
                <Animated.View
                  style={[
                    styles.mask,
                    { height: sceneHeight + 160, transform: [{ translateY: scanY }] },
                  ]}
                />
              ) : null}
            </Animated.View>

            {/* 수평 레이저 스캔 라인 (+ 위쪽으로 사라지는 잔광) */}
            {!reduceMotion ? (
              <Animated.View
                style={[styles.scanBand, { opacity: scanOpacity, transform: [{ translateY: scanY }] }]}
              >
                <LinearGradient
                  colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.05)', 'rgba(200,255,62,0.24)']}
                  locations={[0, 0.55, 1]}
                  style={styles.scanTrail}
                />
                <View style={styles.scanLine} />
              </Animated.View>
            ) : (
              <View style={[styles.scanBand, { top: sceneHeight * 0.46 - (TRAIL_H + BEAM_H), opacity: 0.85 }]}>
                <LinearGradient
                  colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.05)', 'rgba(200,255,62,0.24)']}
                  locations={[0, 0.55, 1]}
                  style={styles.scanTrail}
                />
                <View style={styles.scanLine} />
              </View>
            )}

            {/* 아래쪽은 어둠으로 잠그기 — 워드마크 가독성 */}
            <LinearGradient
              colors={['rgba(5,6,8,0)', 'rgba(5,6,8,0.9)', '#050608']}
              locations={[0, 0.52, 1]}
              style={styles.bottomFade}
            />
          </View>

          {/* 하단 — 절제된 워드마크 + 호흡하는 점 + 얇은 진행 광선 */}
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) + 44 }]}>
            <View style={styles.wordRow}>
              <Text style={styles.word} accessibilityRole="header">
                라임
              </Text>
              <Animated.View style={[styles.wordDot, { opacity: reduceMotion ? 1 : dotOpacity }]} />
            </View>
            <View style={styles.beamTrack}>
              {reduceMotion ? (
                <View style={[styles.beam, { left: (TRACK_W - BEAM_W) / 2 }]} />
              ) : (
                <Animated.View style={[styles.beam, { transform: [{ translateX: beamX }] }]} />
              )}
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: GLASS.bg,
    overflow: 'hidden',
  },
  ambient: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  seg: {
    position: 'absolute',
  },
  segGlow: {
    shadowColor: GLASS.lime,
    shadowOpacity: 0.85,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 0 },
  },
  node: {
    position: 'absolute',
    width: 4,
    height: 4,
    borderRadius: 2,
    shadowColor: GLASS.lime,
    shadowOpacity: 0.9,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 0 },
  },
  mask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: GLASS.bg,
  },
  scanBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -(TRAIL_H + BEAM_H),
    height: TRAIL_H + BEAM_H,
  },
  scanTrail: {
    width: '100%',
    height: TRAIL_H,
  },
  scanLine: {
    width: '100%',
    height: BEAM_H,
    backgroundColor: '#D8FF7E',
    shadowColor: GLASS.lime,
    shadowOpacity: 1,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 0 },
  },
  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '32%',
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
  },
  wordRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  word: {
    fontSize: 25,
    lineHeight: 31,
    fontWeight: '900',
    letterSpacing: -0.7,
    color: GLASS.text,
  },
  wordDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginLeft: 5,
    marginBottom: 5,
    backgroundColor: GLASS.lime,
    shadowColor: GLASS.lime,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  beamTrack: {
    marginTop: 14,
    width: TRACK_W,
    height: BEAM_H,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.10)',
    overflow: 'hidden',
  },
  beam: {
    position: 'absolute',
    top: 0,
    width: BEAM_W,
    height: BEAM_H,
    borderRadius: 1,
    backgroundColor: GLASS.lime,
  },
});
