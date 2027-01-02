import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { LIGHT_CARD_STYLE, LightGlassFill } from './LightGlass';
import { GLASS } from '@/theme/spatial';
import { getThemeSkin, useThemeVersion } from '@/theme/tokens';

/**
 * 공간형 AI OS — 떠 있는 다크 에메랄드 반투명 유리 카드 (2026-12-28 6탭 디자인 패키지)
 * · 어두운 반투명 바탕(rgba(10,18,13,0.60) ~ 0.68) + 얇은 유리 광택(LinearGradient)
 * · 1px 라임 림 헤어라인 테두리(rgba(200,255,62,0.16)) + 상단 가장자리 라임 림 글로우
 * · glow 를 켜면 테두리가 라임으로 밝아지고 라임빛 그림자가 카드 아래로 은은하게 퍼진다 (커맨드 바 · 강조 카드용)
 *
 * 2027-01-02 라이트(white-lime) C안 — 진짜 유리 질감:
 * · `LightGlassFill` 이 iOS 26+ 에서는 expo-glass-effect GlassView(blur) 위에,
 *   미지원 환경에서는 같은 값의 반투명 흰 그라데이션(0.58→0.42→0.45)으로 유리 바탕을 그린다.
 * · 1px 흰 테두리(.72) + 위 1px 하이라이트 띠 + 위쪽 60% 광택 + 대각 스페큘러 + 쿨톤 그림자(rgba(60,80,100,.10)).
 * · 다크 스킨(black-lime · laser)은 기존 글라스 코드를 한 글자도 바꾸지 않는다.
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
  // 2027-01-02 — 라이트 테마(white-lime): 진짜 유리(GlassView) + 낮은 흰 불투명도 + 흰 스페큘러 림
  useThemeVersion();
  const light = getThemeSkin() === 'white-lime';

  if (light) {
    return (
      <View
        style={[
          styles.card,
          styles.cardLight,
          { borderRadius: radius },
          glow && styles.glowLight,
          style,
        ]}>
        <LightGlassFill radius={radius} glow={glow} />
        {children}
      </View>
    );
  }

  return (
    <View
      style={[
        styles.card,
        { borderRadius: radius },
        glow && styles.glow,
        style,
      ]}>
      {/* 유리 결 — 위에서 아래로 스치는 밝은 광택 */}
      <LinearGradient
        colors={GLASS.sheen}
        locations={[0, 0.42, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* 상단 1px 림 글로우 — 가운데가 밝고 양끝으로 사라진다 */}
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
  /* 2027-01-02 라이트 C안 — 바탕은 LightGlassFill(진짜 유리/폴백)이 그린다.
     여기서는 1px 흰 테두리 + 쿨톤 그림자만. overflow 를 풀어 그림자가 카드 밖으로 퍼지게 한다 */
  cardLight: {
    backgroundColor: 'transparent',
    overflow: 'visible',
    ...LIGHT_CARD_STYLE,
  },
  glowLight: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.86)',
    boxShadow: '0px 10px 28px rgba(60,80,100,0.13), 0px 2px 6px rgba(60,80,100,0.06)',
  },
});

export default GlassCard;
