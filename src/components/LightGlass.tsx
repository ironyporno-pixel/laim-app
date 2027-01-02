import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/**
 * 라이트(white-lime) 유리 질감 — 2027-01-02 대표님 확정 C안 (tmp/light-glass-type/notes.md 1장 수치)
 *
 *  · 진짜 유리: iOS 26+ 의 `expo-glass-effect` GlassView(UIVisualEffectView) 위에
 *      - 흰 틴트 rgba(255,255,255,.42~.58)
 *      - 1px 흰 테두리 rgba(255,255,255,.72)   ← 카드 쪽 스타일이 borderWidth 1 로 얹는다
 *      - 위 1px 하이라이트 띠(가운데만 밝고 양끝으로 사라짐) + 위쪽 60% 광택 + 대각 스페큘러
 *      - 아래 유리 두께 림
 *    을 얹는다. 띄우는 쿨톤 그림자(rgba(60,80,100,.10))는 카드 쪽 스타일이 맡는다.
 *  · 미지원 환경(웹 · iOS 26 미만 · 시뮬레이터 · 네이티브 모듈이 없는 빌드 · 테스트)에서는
 *    같은 값의 반투명 흰 그라데이션(0.58 → 0.42 → 0.45) + 같은 하이라이트로 자동 폴백한다.
 *    → 웹/구형 iOS 가 절대 깨지지 않는다. (GlassView import·호출은 전부 try/catch 안에서만 한다)
 *  · 다크 스킨(black-lime · laser)은 이 모듈을 쓰지 않는다 — 호출하는 쪽이 라이트일 때만 그린다.
 */

/** notes.md 1장 — glass.css 실측값 그대로 */
export const LIGHT_GLASS = {
  /** 흰 불투명도(위→아래) */
  top: 'rgba(255,255,255,0.58)',
  mid: 'rgba(255,255,255,0.42)',
  bot: 'rgba(255,255,255,0.45)',
  /** 알약·탭바용 진한 유리 (위→아래) */
  pillTop: 'rgba(255,255,255,0.66)',
  pillBot: 'rgba(255,255,255,0.50)',
  /** 1px 흰 테두리 */
  border: 'rgba(255,255,255,0.72)',
  pillBorder: 'rgba(255,255,255,0.80)',
  /** 네이티브 GlassView 틴트 */
  nativeTint: 'rgba(255,255,255,0.42)',
  nativeTintStrong: 'rgba(255,255,255,0.56)',
  /** 띄우는 쿨톤 그림자 색 (opacity 는 스타일에서 .10/.05) */
  shadow: '#3C5064',
} as const;

type NativeGlassComponent = React.ComponentType<{
  glassEffectStyle?: string;
  tintColor?: string;
  colorScheme?: string;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'none' | 'auto' | 'box-none' | 'box-only';
}>;

let glassChecked = false;
let glassComponent: NativeGlassComponent | null = null;

/**
 * iOS 26+ 에서만 네이티브 유리(GlassView)를 쓴다.
 * · `isGlassEffectAPIAvailable()`(iOS 26 베타 크래시 방지) 과 `isLiquidGlassAvailable()` 을 둘 다 확인한다.
 * · 네이티브 모듈이 없는 빌드(구 OTA 바이너리)에서는 requireNativeModule 이 throw → 잡아서 폴백.
 * · 웹에서는 Platform.OS !== 'ios' 라 아예 호출하지 않는다.
 */
function nativeGlass(): NativeGlassComponent | null {
  if (glassChecked) return glassComponent;
  glassChecked = true;
  try {
    if (Platform.OS === 'ios') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('expo-glass-effect');
      const apiOk = typeof mod?.isGlassEffectAPIAvailable === 'function' ? !!mod.isGlassEffectAPIAvailable() : false;
      const liquidOk = typeof mod?.isLiquidGlassAvailable === 'function' ? !!mod.isLiquidGlassAvailable() : false;
      if (apiOk && liquidOk && mod?.GlassView) glassComponent = mod.GlassView as NativeGlassComponent;
    }
  } catch {
    glassComponent = null;
  }
  return glassComponent;
}

/** 지금 이 화면이 네이티브 유리로 그려지는지 (검증 · 스크린샷 확인용) */
export function lightGlassKind(): 'native' | 'fallback' {
  return nativeGlass() ? 'native' : 'fallback';
}

/** 위쪽 60% 광택 + 대각 스페큘러 + 상단 1px 하이라이트 띠 + 아래 유리 두께 림 */
function GlassHighlights({ pill }: { pill?: boolean }) {
  return (
    <>
      {pill ? null : (
        <>
          {/* 위쪽 60% 높이의 아주 얕은 광택 */}
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.34)', 'rgba(255,255,255,0.11)', 'rgba(255,255,255,0)']}
            locations={[0, 0.3, 0.6]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          {/* 대각 스페큘러 (114deg) */}
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.40)', 'rgba(255,255,255,0.07)', 'rgba(255,255,255,0)']}
            locations={[0.04, 0.19, 0.33, 0.48]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </>
      )}
      {/* 상단 1px 하이라이트 띠 — 가운데만 밝고 양끝으로 사라진다 */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.98)', 'rgba(255,255,255,0.98)', 'rgba(255,255,255,0)']}
        locations={[0, 0.18, 0.82, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={pill ? styles.bandPill : styles.band}
      />
      {/* 아래 유리 두께 림 */}
      <View pointerEvents="none" style={styles.bottomRim} />
    </>
  );
}

/**
 * 카드·알약 안쪽에 절대 채움으로 까는 유리 바탕.
 * 부모가 `borderWidth: 1` + `borderColor: LIGHT_GLASS.border`(또는 pillBorder) + 쿨 그림자 + borderRadius 를 갖는다.
 */
export function LightGlassFill({
  radius = 24,
  pill = false,
  glow = false,
  style,
}: {
  radius?: number;
  /** 알약·탭바용 진한 유리(.66→.50) — 광택 두 겹 없이 하이라이트 띠만 */
  pill?: boolean;
  /** 강조 카드 — 틴트를 조금 더 밝게 */
  glow?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const Native = nativeGlass();
  return (
    <View
      testID={Native ? 'light-glass-native' : 'light-glass-fallback'}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }, style]}>
      {Native ? (
        <Native
          glassEffectStyle="regular"
          colorScheme="light"
          tintColor={glow ? LIGHT_GLASS.nativeTintStrong : LIGHT_GLASS.nativeTint}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
      ) : (
        <LinearGradient
          colors={pill ? [LIGHT_GLASS.pillTop, LIGHT_GLASS.pillBot] : [LIGHT_GLASS.top, LIGHT_GLASS.mid, LIGHT_GLASS.bot]}
          locations={pill ? [0, 1] : [0, 0.46, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      <GlassHighlights pill={pill} />
    </View>
  );
}

/** 라이트 유리 카드의 바깥 스타일 조각 — 1px 흰 테두리 + 쿨톤 그림자 */
export const LIGHT_CARD_STYLE = {
  borderWidth: 1,
  borderColor: LIGHT_GLASS.border,
  // CSS 목업과 같은 쿨톤 그림자 — boxShadow 는 RN 0.76+ · RN Web 모두 같은 CSS 로 그린다
  boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)',
} as const;

const styles = StyleSheet.create({
  band: {
    position: 'absolute',
    top: 0,
    left: '20%',
    width: '60%',
    height: 1,
  },
  bandPill: {
    position: 'absolute',
    top: 0,
    left: '14%',
    width: '72%',
    height: 1,
  },
  bottomRim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.32)',
  },
});

export default LightGlassFill;
