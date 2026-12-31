import React from 'react';
import { View } from 'react-native';

import { getThemeSkin } from '@/theme/tokens';

/**
 * 공정 선택 표시 — 테두리 상자 없이 고른 칸 뒤에서 퍼지는 **동그란 라임 빛**.
 * 2027-01-01 대표님: "테두리 상자 안 두고. 동그란 빛이 그냥 싹 퍼져 나오는 것처럼."
 *
 * · 가운데가 밝고 바깥으로 부드럽게 사라지는 동심원을 겹쳐 그린다 (그림자·네이티브 블러 없이 어느 화면에서도 같게).
 * · 어두운 스킨은 라임(#C8FF3E)을 아주 옅게 깔고, 화이트 라임은 밝은 바탕 위라 조금 진한 라임(#B6EE14)으로.
 * · 공정 바의 선택 칸 · 펼침 패널의 선택 칸 · 구인구직 세그먼트 · 정렬 칩이 모두 이 빛을 쓴다.
 */
export const PROCESS_GLOW = 54;

/** [지름 비율, 알파] — 큰 원부터 겹칠수록 가운데가 밝아진다 */
const RINGS_DARK: [number, number][] = [
  [1, 0.03],
  [0.86, 0.035],
  [0.72, 0.04],
  [0.58, 0.05],
  [0.44, 0.06],
  [0.3, 0.07],
];
const RINGS_LIGHT: [number, number][] = [
  [1, 0.06],
  [0.82, 0.07],
  [0.64, 0.08],
  [0.46, 0.1],
  [0.28, 0.12],
];

export function ProcessGlow({ size = PROCESS_GLOW }: { size?: number }) {
  const light = getThemeSkin() === 'white-lime';
  const rings = light ? RINGS_LIGHT : RINGS_DARK;
  const rgb = light ? '182,238,20' : '200,255,62';
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {rings.map(([k, a], i) => {
        const d = size * k;
        return (
          <View
            key={i}
            style={{
              position: 'absolute',
              left: (size - d) / 2,
              top: (size - d) / 2,
              width: d,
              height: d,
              borderRadius: d / 2,
              backgroundColor: `rgba(${rgb},${a})`,
            }}
          />
        );
      })}
    </View>
  );
}
