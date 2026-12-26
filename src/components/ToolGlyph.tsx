import React from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import type { ToolId } from '@/domain/toolsCatalog';
import { colors, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 도구 메뉴 박스 안의 '실물 모양' 아이콘 — 공구 가방에 연장이 꽂혀 있는 느낌
 *
 *  · 새 패키지(react-native-svg 등) 없이 이미 있는 @expo/vector-icons(MaterialCommunityIcons · Ionicons)와
 *    View 조각으로 도구별 실물 모양을 그린다.
 *  · 84×84 기준으로 그리고 size 로 전체를 확대·축소한다.
 *  · 색은 테마 토큰(라임·inset·ink3)만 써서 black-lime / white-lime / laser 스킨을 따라간다.
 */
export function ToolGlyph({ id, size = 84 }: { id: ToolId; size?: number }) {
  useThemeVersion();
  const k = size / 84;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={[glyphStyles.canvas, { transform: [{ scale: k }] }]}>{renderGlyph(id)}</View>
    </View>
  );
}

function renderGlyph(id: ToolId): React.ReactNode {
  switch (id) {
    case 'pay':
      return <PayGlyph />;
    case 'scan':
      return <ScanGlyph />;
    case 'ruler':
      return (
        <View style={glyphStyles.center}>
          <MaterialCommunityIcons name="tape-measure" size={62} color={colors.lime} />
        </View>
      );
    case 'level':
      return <LevelGlyph />;
    case 'stud':
      return <StudGlyph />;
    case 'mapping':
      return <MappingGlyph />;
    case 'docscan':
      return <DocScanGlyph />;
    case 'unit':
      return <UnitGlyph />;
    case 'stair':
      return (
        <View style={glyphStyles.center}>
          <MaterialCommunityIcons name="stairs" size={62} color={colors.lime} />
        </View>
      );
    case 'tile':
      return <TileGlyph />;
    case 'calc':
      return <CalcGlyph />;
    default:
      return null;
  }
}

/* 일당·정산 — 지폐 다발 */
function PayGlyph() {
  return (
    <View style={glyphStyles.center}>
      <MaterialCommunityIcons name="cash-multiple" size={58} color={colors.lime} />
      <Text style={glyphStyles.won}>₩</Text>
    </View>
  );
}

/* 3D 스캔 — 네 모서리 스캔 프레임 + 안쪽 큐브 + 훑는 선 */
function ScanGlyph() {
  return (
    <View style={glyphStyles.scanFrame}>
      <View style={[glyphStyles.corner, glyphStyles.cornerTL]} />
      <View style={[glyphStyles.corner, glyphStyles.cornerTR]} />
      <View style={[glyphStyles.corner, glyphStyles.cornerBL]} />
      <View style={[glyphStyles.corner, glyphStyles.cornerBR]} />
      <View style={glyphStyles.scanLine} />
      <View style={glyphStyles.scanCube}>
        <Ionicons name="cube-outline" size={36} color={colors.lime} />
      </View>
    </View>
  );
}

/* 카메라 레이저 레벨 — 십자 레이저 선 위에 놓인 수평계(기포관) */
function LevelGlyph() {
  return (
    <>
      <View style={glyphStyles.laserH} />
      <View style={glyphStyles.laserV} />
      <View style={glyphStyles.levelBody}>
        <View style={glyphStyles.levelVialEnd} />
        <View style={glyphStyles.levelVialEndR} />
        <View style={glyphStyles.levelVial}>
          <View style={glyphStyles.levelBubble} />
        </View>
      </View>
    </>
  );
}

/* 벽 속 각재 찾기 — 벽 단면(각재 두 개) 위를 훑는 센서 점 + 스캔 선 */
function StudGlyph() {
  return (
    <>
      <View style={glyphStyles.studSensorDot} />
      <View style={glyphStyles.studWall}>
        <View style={glyphStyles.studBeamLeft} />
        <View style={glyphStyles.studBeamRight} />
        <View style={glyphStyles.studScanLine} />
      </View>
    </>
  );
}

/* 프로젝터 매핑 — 프로젝터 본체 + 받침 */
function MappingGlyph() {
  return (
    <>
      <View style={glyphStyles.mapProjector}>
        <MaterialCommunityIcons name="projector" size={58} color={colors.lime} />
      </View>
      <View style={glyphStyles.mapStand} />
    </>
  );
}

/* 문서 스캔 — 테두리를 맞춰 편 종이 + 글줄 + 훑는 스캔 선 + 금액(₩) */
function DocScanGlyph() {
  return (
    <>
      <View style={glyphStyles.docSheet}>
        <View style={[glyphStyles.docLine, glyphStyles.docLineA]} />
        <View style={[glyphStyles.docLine, glyphStyles.docLineB]} />
        <View style={[glyphStyles.docLine, glyphStyles.docLineC]} />
        <Text style={glyphStyles.docWon}>₩</Text>
      </View>
      <View style={glyphStyles.docScanLine} />
      <View style={[glyphStyles.docCorner, glyphStyles.docCornerTL]} />
      <View style={[glyphStyles.docCorner, glyphStyles.docCornerBR]} />
    </>
  );
}

/* 평·헤베·루베 — 직각자(L자) + ㎡ */
function UnitGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="ruler-square" size={60} color={colors.lime} />
      </View>
      <Text style={glyphStyles.areaMark}>㎡</Text>
    </>
  );
}

/* 타일 분할 — 타일 네 장 + 잘린 마지막 조각 */
function TileGlyph() {
  return (
    <View style={glyphStyles.tileBox}>
      <View style={[glyphStyles.tile, glyphStyles.tileA]} />
      <View style={[glyphStyles.tile, glyphStyles.tileB]} />
      <View style={[glyphStyles.tile, glyphStyles.tileC]} />
      <View style={[glyphStyles.tile, glyphStyles.tileD]} />
      <View style={[glyphStyles.tileCut, glyphStyles.tileE]} />
    </View>
  );
}

/* 물량 계산 — 계산기(표시창 + 숫자 키) */
function CalcGlyph() {
  return (
    <>
      <View style={glyphStyles.calcBody}>
        <View style={glyphStyles.calcDisplay} />
        {[0, 1, 2, 3].map((row) => (
          <View key={`row-${row}`} style={[glyphStyles.calcRow, { top: 26 + row * 10 }]}>
            <View style={glyphStyles.calcDot} />
            <View style={glyphStyles.calcDot} />
            <View style={glyphStyles.calcDot} />
          </View>
        ))}
      </View>
    </>
  );
}

const glyphStyles = themedStyles(() =>
  StyleSheet.create({
    canvas: { width: 84, height: 84 },
    center: { width: 84, height: 84, alignItems: 'center', justifyContent: 'center' },

    // 일당·정산
    won: {
      position: 'absolute',
      right: 12,
      bottom: 12,
      fontSize: 19,
      lineHeight: 22,
      fontWeight: '900',
      color: colors.lime,
    },

    // 3D 스캔
    scanFrame: { position: 'absolute', left: 10, top: 8, width: 64, height: 68 },
    corner: { position: 'absolute', width: 20, height: 20, borderColor: colors.lime },
    cornerTL: { left: 0, top: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 7 },
    cornerTR: { right: 0, top: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 7 },
    cornerBL: { left: 0, bottom: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 7 },
    cornerBR: { right: 0, bottom: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 7 },
    scanLine: {
      position: 'absolute',
      left: 3,
      right: 3,
      top: 32,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.lime,
      opacity: 0.5,
    },
    scanCube: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },

    // 카메라 레이저 레벨
    laserH: {
      position: 'absolute',
      left: 2,
      right: 2,
      top: 40,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.lime,
      opacity: 0.4,
    },
    laserV: {
      position: 'absolute',
      top: 2,
      bottom: 2,
      left: 41,
      width: 2,
      borderRadius: 1,
      backgroundColor: colors.lime,
      opacity: 0.4,
    },
    levelBody: {
      position: 'absolute',
      left: 8,
      top: 25,
      width: 68,
      height: 32,
      borderRadius: 9,
      borderWidth: 3,
      borderColor: colors.lime,
      backgroundColor: colors.inset,
    },
    levelVialEnd: {
      position: 'absolute',
      left: 5,
      top: 8,
      width: 6,
      height: 10,
      borderRadius: 3,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.lime,
    },
    levelVialEndR: {
      position: 'absolute',
      right: 5,
      top: 8,
      width: 6,
      height: 10,
      borderRadius: 3,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.lime,
    },
    levelVial: {
      position: 'absolute',
      left: 21,
      top: 7,
      width: 20,
      height: 12,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: colors.lime,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    levelBubble: { width: 11, height: 5, borderRadius: 3, backgroundColor: colors.lime },

    // 벽 속 각재 찾기
    studSensorDot: {
      position: 'absolute',
      left: 37,
      top: 3,
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.lime,
    },
    studWall: {
      position: 'absolute',
      left: 8,
      top: 15,
      width: 68,
      height: 60,
      borderRadius: 8,
      borderWidth: 2.5,
      borderColor: colors.ink3,
      backgroundColor: colors.inset,
    },
    studBeamLeft: {
      position: 'absolute',
      left: 9,
      top: 8,
      width: 9,
      height: 39,
      borderRadius: 2,
      backgroundColor: colors.limeDim,
      borderWidth: 1.5,
      borderColor: colors.lime,
    },
    studBeamRight: {
      position: 'absolute',
      left: 36,
      top: 8,
      width: 9,
      height: 39,
      borderRadius: 2,
      backgroundColor: colors.limeDim,
      borderWidth: 1.5,
      borderColor: colors.lime,
    },
    studScanLine: {
      position: 'absolute',
      left: 2,
      right: 2,
      top: 25,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.lime,
    },

    // 프로젝터 매핑
    mapProjector: { position: 'absolute', left: 0, top: 2, width: 84, height: 60, alignItems: 'center', justifyContent: 'center' },
    mapStand: {
      position: 'absolute',
      left: 22,
      top: 64,
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.lime,
      opacity: 0.55,
    },

    // 문서 스캔
    docSheet: {
      position: 'absolute',
      left: 15,
      top: 8,
      width: 54,
      height: 68,
      borderRadius: 7,
      borderWidth: 3,
      borderColor: colors.lime,
      backgroundColor: colors.inset,
    },
    docLine: {
      position: 'absolute',
      left: 8,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.lime,
      opacity: 0.8,
    },
    docLineA: { top: 10, width: 30 },
    docLineB: { top: 21, width: 22 },
    docLineC: { top: 32, width: 26 },
    docWon: {
      position: 'absolute',
      right: 5,
      bottom: 3,
      fontSize: 18,
      lineHeight: 22,
      fontWeight: '900',
      color: colors.lime,
    },
    docScanLine: {
      position: 'absolute',
      left: 8,
      right: 8,
      top: 40,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.lime,
      opacity: 0.55,
    },
    docCorner: { position: 'absolute', width: 14, height: 14, borderColor: colors.lime },
    docCornerTL: { left: 4, top: 2, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 5 },
    docCornerBR: { right: 4, bottom: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 5 },

    // 평·헤베·루베
    areaMark: {
      position: 'absolute',
      right: 6,
      top: 6,
      fontSize: 17,
      lineHeight: 20,
      fontWeight: '900',
      color: colors.lime,
    },

    // 타일 분할
    tileBox: { position: 'absolute', left: 10, top: 10, width: 64, height: 64 },
    tile: {
      position: 'absolute',
      width: 29,
      height: 29,
      borderRadius: 4,
      borderWidth: 2.5,
      borderColor: colors.lime,
      backgroundColor: colors.limeDim,
    },
    tileA: { left: 0, top: 0 },
    tileB: { left: 35, top: 0 },
    tileC: { left: 0, top: 35 },
    tileD: { left: 35, top: 35, width: 14 },
    tileCut: {
      position: 'absolute',
      width: 10,
      height: 29,
      borderRadius: 3,
      borderWidth: 2,
      borderColor: colors.lime,
      backgroundColor: colors.inset,
      opacity: 0.8,
    },
    tileE: { left: 54, top: 35 },

    // 물량 계산
    calcBody: {
      position: 'absolute',
      left: 19,
      top: 5,
      width: 46,
      height: 74,
      borderRadius: 10,
      borderWidth: 3,
      borderColor: colors.lime,
      backgroundColor: colors.inset,
    },
    calcDisplay: {
      position: 'absolute',
      left: 6,
      top: 7,
      width: 28,
      height: 13,
      borderRadius: 3,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.lime,
    },
    calcRow: { position: 'absolute', left: 5, flexDirection: 'row', gap: 4 },
    calcDot: { width: 7, height: 7, borderRadius: 2, backgroundColor: colors.lime },
  }),
);
