import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';

import { layoutFloorPlan, type FloorPlanModel, type PlanScreenSegment } from '@/domain/roomplan';
import { colors, radius, themedStyles, type, useThemeVersion } from '@/theme/tokens';

type Props = {
  plan: FloorPlanModel;
  /** 방 가운데 표시할 면적 문구 (예: "17.0평") */
  areaText?: string;
  /** 도면 상자 높이(px) */
  height?: number;
};

const DEFAULT_HEIGHT = 272;
const PADDING = 36;

/**
 * 3D 스캔한 방의 2D 평면도.
 * 별도 드로잉 라이브러리 없이 RN View 를 절대 위치 + rotate 로 배치한다.
 * 배치 계산(축척·회전·라벨 자리)은 src/domain/roomplan.ts 의 layoutFloorPlan(순수 함수)이 맡는다.
 */
export function RoomPlanDiagram({ plan, areaText, height = DEFAULT_HEIGHT }: Props) {
  useThemeVersion();
  const [boxW, setBoxW] = useState(0);

  const layout = useMemo(() => {
    if (!(boxW > 0)) return null;
    return layoutFloorPlan(plan, { width: boxW, height, padding: PADDING, areaText: areaText || '' });
  }, [plan, boxW, height, areaText]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== boxW) setBoxW(w);
  };

  const hasDoor = plan.openings.some((o) => o.kind === 'door');
  const hasWindow = plan.openings.some((o) => o.kind === 'window');
  const hasOpening = plan.openings.some((o) => o.kind === 'opening');

  return (
    <View>
      <View style={[styles.stage, { height }]} onLayout={onLayout}>
        {layout ? (
          <View style={{ width: layout.width, height: layout.height }}>
            {layout.walls.map((w) => (
              <View
                key={`w-${w.index}`}
                style={[
                  styles.wall,
                  {
                    left: w.left,
                    top: w.top,
                    width: w.widthPx,
                    height: w.heightPx,
                    transform: [{ rotate: `${w.angleDeg}deg` }],
                  },
                ]}
              />
            ))}

            {layout.openings.map((o) => (
              <OpeningBar key={`${o.kind}-${o.index}`} seg={o} />
            ))}

            {layout.walls.map((w) =>
              w.labelHidden ? null : (
                <Text
                  key={`dim-${w.index}`}
                  numberOfLines={1}
                  style={[styles.dimText, { left: w.labelLeft, top: w.labelTop }]}
                >
                  {w.dimText}
                </Text>
              ),
            )}

            {layout.areaLabel ? (
              <Text style={[styles.areaText, { left: layout.areaLabel.left, top: layout.areaLabel.top }]}>
                {layout.areaLabel.text}
              </Text>
            ) : null}
          </View>
        ) : (
          <Text style={styles.emptyText}>평면도를 그리는 중…</Text>
        )}
      </View>

      <View style={styles.legend}>
        <LegendDot color={colors.ink} label="벽" />
        {hasDoor ? <LegendDot color={colors.limeInk} label="문" /> : null}
        {hasWindow ? <LegendDot color={colors.gold} label="창문" /> : null}
        {hasOpening ? <LegendDot color={colors.ink3} label="개구부" /> : null}
        <Text style={styles.legendNote}>숫자는 벽 가로 길이(mm)</Text>
      </View>
    </View>
  );
}

/** 문·창문·개구부 — 벽 선을 바탕색으로 잘라 내고 그 위에 종류별 색 막대를 얹는다 */
function OpeningBar({ seg }: { seg: PlanScreenSegment }) {
  const color = seg.kind === 'door' ? colors.limeInk : seg.kind === 'window' ? colors.gold : colors.ink3;
  const barH = seg.kind === 'window' ? 3.5 : 4;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.openingCut,
        {
          left: seg.left,
          top: seg.top,
          width: seg.widthPx,
          height: seg.heightPx,
          transform: [{ rotate: `${seg.angleDeg}deg` }],
        },
      ]}
    >
      <View style={[styles.openingBar, { backgroundColor: color, height: barH }]} />
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    stage: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    wall: {
      position: 'absolute',
      backgroundColor: colors.ink,
      borderRadius: 2,
    },
    openingCut: {
      position: 'absolute',
      backgroundColor: colors.inset,
      alignItems: 'stretch',
      justifyContent: 'center',
    },
    openingBar: {
      width: '100%',
      borderRadius: 2,
    },
    dimText: {
      position: 'absolute',
      width: 44,
      textAlign: 'center',
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '700',
      color: colors.ink2,
    },
    areaText: {
      position: 'absolute',
      width: 68,
      height: 20,
      textAlign: 'center',
      fontSize: 16,
      lineHeight: 18,
      fontWeight: '800',
      color: colors.limeInk,
      backgroundColor: colors.inset,
      borderRadius: 6,
      paddingVertical: 1,
      zIndex: 10,
      elevation: 10,
    },
    emptyText: {
      ...type.small,
      color: colors.ink3,
    },
    legend: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 10,
      marginTop: 6,
      paddingHorizontal: 2,
    },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    legendDot: { width: 10, height: 4, borderRadius: 2 },
    legendLabel: { ...type.small, fontSize: 11, color: colors.ink2, fontWeight: '700' },
    legendNote: { ...type.small, fontSize: 11, color: colors.ink3, marginLeft: 'auto' },
  }),
);
