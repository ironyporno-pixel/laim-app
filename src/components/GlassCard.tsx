import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { GLASS } from '@/theme/spatial';

/**
 * 공간형 AI OS — 떠 있는 다크 에메랄드 반투명 유리 카드 (2026-12-28 6탭 디자인 패키지)
 * · 어두운 반투명 바탕(rgba(10,18,13,0.60) ~ 0.68) + 얇은 유리 광택(LinearGradient)
 * · 1px 라임 림 헤어라인 테두리(rgba(200,255,62,0.16)) + 상단 가장자리 라임 림 글로우
 * · glow 를 켜면 테두리가 라임으로 밝아지고 라임빛 그림자가 카드 아래로 은은하게 퍼진다 (커맨드 바 · 강조 카드용)
 */
export function GlassCard({
  children,
  style,
  glow = false,
  radius = 24,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  glow?: boolean;
  radius?: number;
}) {
  return (
    <View style={[styles.card, { borderRadius: radius }, glow && styles.glow, style]}>
      {/* 유리 결 — 위에서 아래로 스치는 밝은 광택 */}
      <LinearGradient
        colors={GLASS.sheen}
        locations={[0, 0.42, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* 상단 1px 라임 림 글로우 — 가운데가 밟고 양끝으로 사라진다 */}
      <LinearGradient
        colors={GLASS.rim}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.rim, { opacity: glow ? 1 : 0.62 }]}
        pointerEvents="none"
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.border,
    overflow: 'hidden',
  },
  rim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1.5,
  },
  glow: {
    backgroundColor: GLASS.cardStrong,
    borderColor: 'rgba(200,255,62,0.30)',
    shadowColor: GLASS.lime,
    shadowOpacity: 0.22,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});

export default GlassCard;
