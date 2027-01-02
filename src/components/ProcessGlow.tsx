import React from 'react';
import { View } from 'react-native';

import { isLightSkin, useThemeVersion } from '@/theme/tokens';

/**
 * 공정 선택 표시 — 테두리 상자 없이 고른 칸 뒤에서 퍼지는 **동그란 라임 빛**.
 * 2027-01-01 대표님: "테두리 상자 안 두고. 동그란 빛이 그냥 싹 퍼져 나오는 것처럼."
 *
 * · 가운데가 밝고 바깥으로 부드럽게 사라지는 동심원을 겹쳐 그린다 (그림자·네이티브 블러 없이 어느 화면에서도 같게).
 * · 어두운 스킨은 짙은 라임(#A0FF00 계열)을 아주 옅게 깔고, 화이트 라임은 밝은 바탕 위라 진한 라임(#78CD00 계열)으로.
 * · 2027-01-01 12:30 대표님: "뒤에 라임 빛이 도는 거 … 조금 더 밝게", "조금 더 색깔이 진해야 될 것 같고"
 *   → 링 알파를 올려 밝게(다크 중심 누적 ≈ 0.38, 화이트 ≈ 0.50) · 색은 창백한 라임에서 짙고 또렷한 라임으로.
 * · 공정 바의 선택 칸 · 펼침 패널의 선택 칸 · 구인구직 세그먼트 · 정렬 칩이 모두 이 빛을 쓴다.
 */
export const PROCESS_GLOW = 54;

/** [지름 비율, 알파] — 큰 원부터 겹칠수록 가운데가 밝아진다 (알파는 링당 0.20 미만 — 과한 네온 금지) */
const RINGS_DARK: [number, number][] = [
  [1, 0.06],
  [0.86, 0.065],
  [0.72, 0.07],
  [0.58, 0.08],
  [0.44, 0.09],
  [0.3, 0.1],
];
const RINGS_LIGHT: [number, number][] = [
  [1, 0.05],
  [0.82, 0.06],
  [0.64, 0.07],
  [0.46, 0.08],
  [0.28, 0.09],
];

export function ProcessGlow({ size = PROCESS_GLOW }: { size?: number }) {
  const themeVersion = useThemeVersion();
  const light = isLightSkin(themeVersion);
  const rings = light ? RINGS_LIGHT : RINGS_DARK;
  /** 짙고 또렷한 라임 — 어두운 스킨은 형광 초록빛 라임, 화이트 스킨은 밝은 바탕 위라 한 톤 깊은 라임 */
  // 2027-01-02 재설계 — 라이트는 라임 대신 중성 잉크빛(차콜) 아주 옅은 빛. 라임은 배경 오로라에만
  const rgb = light ? '46,56,65' : '160,255,0';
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
