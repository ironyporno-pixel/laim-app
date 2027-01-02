import React, { useEffect, useMemo } from 'react';
import { Image, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useReduceMotion } from '@/hooks/useReduceMotion';
import { isLightSkin, useThemeVersion } from '@/theme/tokens';

/**
 * 라이트(white-lime) 전용 — 화면 뒤에서 아주 느리게 흐르는 은은한 파스텔 오로라 (2027-01-02 대표님 확정)
 *
 *  · 어두운 스킨(black-lime · laser)에서는 아무것도 그리지 않는다(null) — 다크 스킨은 손대지 않는다.
 *  · 새 패키지 없음: 미리 블러 없이 만든 부드러운 방사형 파스텔(PNG, assets/aurora/)을
 *    Reanimated 네이티브 드라이버로 translateX/Y · scale 만 아주 느리게(24~38초 한 바퀴) 왕복시킨다.
 *    (그라데이션·블러를 매 프레임 다시 칠하지 않으므로 프레임 드랍 부담이 없다)
 *  · 색은 화면 '뒤'에만 — 카드·버튼·글씨에는 라임을 쓰지 않는다. 파스텔은 아주 옅어서
 *    위에 놓이는 차콜 글씨(#2E3841)의 대비는 그대로 유지된다.
 *  · '동작 줄이기'(useReduceMotion)면 정지 상태(중간 위치)로 그대로 그린다.
 *  · 부모 화면 루트에 `backgroundColor: colors.screen`(white-lime 은 transparent)와 함께 절대 채움으로 넣는다.
 */

type Blob = {
  src: number;
  /** 화면 너비에 대한 지름 비율 */
  size: number;
  /** 기준 위치 (화면 비율 0~1) */
  x: number;
  y: number;
  /** 왕복 이동 폭 (화면 비율) */
  dx: number;
  dy: number;
  /** 한 번 왕복(편도) 시간 ms — 20~40초 주기 */
  dur: number;
  /** 기준 배율 */
  scale: number;
  /** 이동 끝에서의 배율 */
  scaleTo: number;
  /** 불투명도 */
  opacity: number;
};

// 2027-01-02 C안 — 오로라 중심 알파를 notes.md 1장 실측값으로 낮췄다.
// 라임은 .72 → .40 ("배경에 라임이 살짝 있다고 생각하고, 웬만하면 라임 잘 안 쓰고" — 강도 높이지 말 것).
const BLOBS: Blob[] = [
  // 왼쪽 위 — 연한 라임 (가장 큰 흐름) · .40
  { src: require('../../assets/aurora/aurora-lime.png'), size: 1.28, x: 0.06, y: 0.10, dx: 0.16, dy: 0.07, dur: 27000, scale: 0.96, scaleTo: 1.06, opacity: 0.40 },
  // 오른쪽 위 — 민트 · .56
  { src: require('../../assets/aurora/aurora-mint.png'), size: 1.22, x: 0.96, y: 0.20, dx: -0.14, dy: 0.08, dur: 33000, scale: 1.02, scaleTo: 0.94, opacity: 0.56 },
  // 아래 왼쪽 — 아이보리 (따뜻한 빛) · .58
  { src: require('../../assets/aurora/aurora-ivory.png'), size: 1.30, x: 0.16, y: 0.86, dx: 0.12, dy: -0.07, dur: 30000, scale: 0.98, scaleTo: 1.07, opacity: 0.58 },
  // 아래 오른쪽 — 하늘 · .56
  { src: require('../../assets/aurora/aurora-sky.png'), size: 1.18, x: 0.92, y: 0.78, dx: -0.12, dy: -0.06, dur: 37000, scale: 1.04, scaleTo: 0.95, opacity: 0.56 },
  // 가운데 아래 — 아주 옅은 복숭아 (온기 한 점) · .44
  { src: require('../../assets/aurora/aurora-peach.png'), size: 0.95, x: 0.52, y: 0.52, dx: 0.10, dy: 0.06, dur: 24000, scale: 0.95, scaleTo: 1.05, opacity: 0.44 },
];

const AnimatedImage = Animated.createAnimatedComponent(Image);

function AuroraBlob({
  blob,
  winW,
  winH,
  reduceMotion,
}: {
  blob: Blob;
  winW: number;
  winH: number;
  reduceMotion: boolean;
}) {
  /** 0 → 1 → 0 왕복 진행률 */
  const t = useSharedValue(0.5);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(t);
      t.value = 0.5;
      return;
    }
    t.value = 0;
    t.value = withRepeat(withTiming(1, { duration: blob.dur, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(t);
  }, [reduceMotion, blob.dur, t]);

  const d = Math.max(winW, 320) * blob.size;
  const baseLeft = winW * blob.x - d / 2;
  const baseTop = winH * blob.y - d / 2;

  const style = useAnimatedStyle(() => {
    const p = t.value * 2 - 1; // -1 ~ 1
    return {
      transform: [
        { translateX: p * winW * blob.dx },
        { translateY: p * winH * blob.dy },
        { scale: blob.scale + (blob.scaleTo - blob.scale) * t.value },
      ],
    };
  });

  return (
    <AnimatedImage
      source={blob.src}
      resizeMode="contain"
      pointerEvents="none"
      style={[
        styles.blob,
        { left: baseLeft, top: baseTop, width: d, height: d, opacity: blob.opacity },
        style,
      ]}
    />
  );
}

export function AuroraBackground({ style }: { style?: StyleProp<ViewStyle> }) {
  const themeVersion = useThemeVersion();
  const light = isLightSkin(themeVersion);
  const reduceMotion = useReduceMotion();
  const { width: winW, height: winH } = useWindowDimensions();
  const blobs = useMemo(() => BLOBS, []);

  if (!light) return null;
  return (
    <View testID="aurora-background" pointerEvents="none" style={[styles.root, style]}>
      {blobs.map((blob, i) => (
        <AuroraBlob key={i} blob={blob} winW={winW} winH={winH} reduceMotion={reduceMotion} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
    // 라이트 바탕 — 오로라가 없는 곳은 은은한 쿨 화이트
    backgroundColor: '#F1F3F5',
  },
  blob: {
    position: 'absolute',
  },
});

export default AuroraBackground;
