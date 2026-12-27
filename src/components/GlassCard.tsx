import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { SPATIAL } from '@/theme/spatial';

/**
 * 공간형 AI OS 홈 — 떠 있는 반투명 유리 카드
 * · 어두운 반투명 바탕 + 얇은 하이라이트 선 + 위에서 아래로 스치는 유리 광택(LinearGradient)
 * · glow 를 켜면 라임빛 그림자가 카드 아래로 은은하게 퍼진다 (커맨드 바 · 강조 카드용)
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
      <LinearGradient
        colors={['rgba(255,255,255,0.075)', 'rgba(255,255,255,0.016)', 'rgba(255,255,255,0)']}
        locations={[0, 0.42, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: SPATIAL.panel,
    borderWidth: 1,
    borderColor: SPATIAL.border,
    overflow: 'hidden',
  },
  glow: {
    shadowColor: SPATIAL.lime,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});

export default GlassCard;
