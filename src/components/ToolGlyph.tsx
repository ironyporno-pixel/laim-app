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
    case 'lidar3d':
      return <Lidar3DGlyph />;
    case 'new-3d':
      return <New3DGlyph />;
    case 'ruler':
      return (
        <View style={glyphStyles.center}>
          <MaterialCommunityIcons name="tape-measure" size={54} color={colors.limeInk} />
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
    case 'tour':
      return <TourGlyph />;
    case 'noise':
      return <NoiseGlyph />;
    case 'sun':
      return <SunGlyph />;
    case 'pipemap':
      return <PipeMapGlyph />;
    case 'defect':
      return <DefectGlyph />;
    case 'receipt':
      return <ReceiptGlyph />;
    case 'bolt':
      return <BoltGlyph />;
    case 'counter':
      return <CounterGlyph />;
    case 'bubble':
      return <BubbleGlyph />;
    case 'magnet':
      return <MagnetGlyph />;
    case 'geofence':
      return <GeofenceGlyph />;
    case 'unit':
      return <UnitGlyph />;
    case 'stair':
      return (
        <View style={glyphStyles.center}>
          <MaterialCommunityIcons name="stairs" size={52} color={colors.limeInk} />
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

/* 배관·전선 지도 — 배관(pipe) 아이콘 + 물(파랑)·전선(노랑) 표시 점 */
function PipeMapGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="pipe" size={54} color={colors.limeInk} />
      </View>
      <View style={[glyphStyles.pipeDot, glyphStyles.pipeDotWater]} />
      <View style={[glyphStyles.pipeDot, glyphStyles.pipeDotElec]} />
    </>
  );
}

/* 하자 검수 — 체크 클립보드 + 번호 배지 */
function DefectGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="clipboard-check-outline" size={54} color={colors.limeInk} />
      </View>
      <View style={glyphStyles.noBadge}>
        <Text style={glyphStyles.noBadgeText}>1</Text>
      </View>
    </>
  );
}

/* 영수증 지출 — 영수증 아이콘 + ₩ */
function ReceiptGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="receipt-text-outline" size={54} color={colors.limeInk} />
      </View>
      <Text style={glyphStyles.wonTag}>₩</Text>
    </>
  );
}

/* 볼트 규격 체커 — 렌치 + M4 표기 */
function BoltGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="wrench-outline" size={52} color={colors.limeInk} />
      </View>
      <Text style={glyphStyles.boltTag}>M4</Text>
    </>
  );
}

/* 자재 카운터 — 누르는 손가락 + 점 3개 + 숫자 */
function CounterGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="gesture-tap" size={48} color={colors.limeInk} />
      </View>
      <View style={glyphStyles.countDots}>
        <View style={[glyphStyles.countDot, glyphStyles.countDotA]} />
        <View style={[glyphStyles.countDot, glyphStyles.countDotB]} />
        <View style={[glyphStyles.countDot, glyphStyles.countDotC]} />
      </View>
    </>
  );
}

/* 2축 물방울 수평계 — 원형 다이얼 + 십자선 + 가운데 기포 */
function BubbleGlyph() {
  return (
    <View style={glyphStyles.bubbleDial}>
      <View style={glyphStyles.bubbleCrossH} />
      <View style={glyphStyles.bubbleCrossV} />
      <View style={glyphStyles.bubbleDot} />
    </View>
  );
}

/* 금속 탐지기 — 자석 아이콘 + μT 표기 */
function MagnetGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="magnet-on" size={54} color={colors.limeInk} />
      </View>
      <Text style={glyphStyles.magnetTag}>μT</Text>
    </>
  );
}

/* 출퇴근 알림 — 현장 핀 + 반경(map-marker-radius) + 작은 알림 종 배지 */
function GeofenceGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="map-marker-radius" size={54} color={colors.limeInk} />
      </View>
      <View style={glyphStyles.geofenceBell}>
        <Ionicons name="notifications" size={14} color={colors.onLime} />
      </View>
    </>
  );
}

/* New 3D — 도는 화살표가 감싼 3D 육면체 + NEW 표 */
function New3DGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="rotate-3d" size={54} color={colors.limeInk} />
      </View>
      <View style={glyphStyles.new3dBadge}>
        <Text style={glyphStyles.new3dBadgeText}>NEW</Text>
      </View>
    </>
  );
}

/* 3D 라이다 — 라이다 스캔 큐브(점 격자) + 작은 LiDAR 표기 */
function Lidar3DGlyph() {
  return (
    <>
      <View style={glyphStyles.center}>
        <MaterialCommunityIcons name="cube-scan" size={52} color={colors.limeInk} />
      </View>
      <Text style={glyphStyles.lidarTag}>LiDAR</Text>
    </>
  );
}

/* 소음 측정기 — 마이크 + 올라가는 레벨 막대 4개 + dB */
function NoiseGlyph() {
  return (
    <>
      <View style={glyphStyles.noiseMic}>
        <MaterialCommunityIcons name="microphone" size={38} color={colors.limeInk} />
      </View>
      <View style={glyphStyles.noiseBars}>
        <View style={[glyphStyles.noiseBar, { height: 9 }]} />
        <View style={[glyphStyles.noiseBar, { height: 17 }]} />
        <View style={[glyphStyles.noiseBar, { height: 27 }]} />
        <View style={[glyphStyles.noiseBar, { height: 15 }]} />
      </View>
      <Text style={glyphStyles.noiseDb}>dB</Text>
    </>
  );
}

/* 채광·방위·높이 — 나침반 다이얼(바늘·N 눈금) + 햇빛 배지 */
function SunGlyph() {
  return (
    <>
      <View style={glyphStyles.sunDial}>
        <View style={glyphStyles.sunTickTop} />
        <View style={glyphStyles.sunNeedle} />
        <View style={glyphStyles.sunHub} />
      </View>
      <View style={glyphStyles.sunBadge}>
        <MaterialCommunityIcons name="white-balance-sunny" size={17} color={colors.limeInk} />
      </View>
      <Text style={glyphStyles.sunN}>N</Text>
    </>
  );
}

/* 360° 로드뷰 — 둥근 파노라마 띠 + 걸어가는 화살표 */
function TourGlyph() {
  return (
    <View style={glyphStyles.center}>
      <MaterialCommunityIcons name="panorama-wide-angle" size={58} color={colors.limeInk} />
      <View style={glyphStyles.tourArrow}>
        <Ionicons name="arrow-forward" size={13} color={colors.onLime} />
      </View>
      <Text style={glyphStyles.tour360}>360°</Text>
    </View>
  );
}

/* 일당·정산 — 지폐 다발 */
function PayGlyph() {
  return (
    <View style={glyphStyles.center}>
      <MaterialCommunityIcons name="cash-multiple" size={52} color={colors.limeInk} />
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
        <Ionicons name="cube-outline" size={28} color={colors.limeInk} />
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

/* 프로젝터 매핑 — 프로젝터 본체 + 받침 (전체 도구 아이콘 크기 기준) */
function MappingGlyph() {
  return (
    <>
      <View style={glyphStyles.mapProjector}>
        <MaterialCommunityIcons name="projector" size={54} color={colors.limeInk} />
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
        <MaterialCommunityIcons name="ruler-square" size={52} color={colors.limeInk} />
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
        {[0, 1, 2].map((row) => (
          <View key={`row-${row}`} style={[glyphStyles.calcRow, { top: 21 + row * 9 }]}>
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

    // 배관·전선 지도
    pipeDot: { position: 'absolute', width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.bg },
    pipeDotWater: { right: 8, top: 10, backgroundColor: '#3BA7FF' },
    pipeDotElec: { left: 8, bottom: 12, backgroundColor: '#FFC93C' },

    // 하자 검수 — 번호 배지
    noBadge: {
      position: 'absolute',
      right: 8,
      top: 8,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    noBadgeText: { fontSize: 13, lineHeight: 16, fontWeight: '900', color: colors.onLime },

    // 영수증 지출
    wonTag: {
      position: 'absolute',
      right: 8,
      bottom: 8,
      fontSize: 18,
      lineHeight: 22,
      fontWeight: '900',
      color: colors.limeInk,
    },

    // 볼트 규격 체커
    boltTag: {
      position: 'absolute',
      right: 5,
      bottom: 6,
      fontSize: 12,
      lineHeight: 15,
      fontWeight: '900',
      letterSpacing: 0.2,
      color: colors.limeInk,
    },

    // 자재 카운터 — 점 3개
    countDots: { position: 'absolute', right: 5, bottom: 8, flexDirection: 'row', gap: 2 },
    countDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.limeInk },
    countDotA: { opacity: 0.55 },
    countDotB: { opacity: 0.8 },
    countDotC: {},

    // 2축 물방울 수평계
    bubbleDial: {
      position: 'absolute',
      left: 17,
      top: 17,
      width: 50,
      height: 50,
      borderRadius: 25,
      borderWidth: 2.5,
      borderColor: colors.limeInk,
      backgroundColor: colors.inset,
    },
    bubbleCrossH: { position: 'absolute', left: 6, right: 6, top: 22.5, height: 1.5, backgroundColor: colors.limeInk, opacity: 0.45 },
    bubbleCrossV: { position: 'absolute', top: 6, bottom: 6, left: 22.5, width: 1.5, backgroundColor: colors.limeInk, opacity: 0.45 },
    bubbleDot: {
      position: 'absolute',
      left: 17,
      top: 17,
      width: 16,
      height: 16,
      borderRadius: 8,
      backgroundColor: colors.limeInk,
      borderWidth: 2,
      borderColor: colors.bg,
    },

    // 금속 탐지기
    magnetTag: {
      position: 'absolute',
      right: 5,
      bottom: 8,
      fontSize: 11.5,
      lineHeight: 14,
      fontWeight: '900',
      color: colors.limeInk,
    },

    // 소음 측정기 — 마이크(왼쪽) + 레벨 막대(오른쪽) + dB
    noiseMic: { position: 'absolute', left: 6, top: 16, width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
    noiseBars: {
      position: 'absolute',
      right: 8,
      bottom: 26,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 4,
    },
    noiseBar: { width: 5, borderRadius: 2.5, backgroundColor: colors.limeInk },
    noiseDb: {
      position: 'absolute',
      right: 8,
      bottom: 6,
      fontSize: 12,
      lineHeight: 15,
      fontWeight: '900',
      letterSpacing: 0.3,
      color: colors.limeInk,
    },

    // 채광·방위·높이 — 나침반 다이얼 + 햇빛 배지
    sunDial: {
      position: 'absolute',
      left: 16,
      top: 18,
      width: 52,
      height: 52,
      borderRadius: 26,
      borderWidth: 2.5,
      borderColor: colors.limeInk,
      backgroundColor: colors.inset,
    },
    sunTickTop: {
      position: 'absolute',
      left: 22,
      top: 3,
      width: 4,
      height: 7,
      borderRadius: 2,
      backgroundColor: colors.limeInk,
    },
    sunNeedle: {
      position: 'absolute',
      left: 24,
      top: 10,
      width: 4,
      height: 32,
      borderRadius: 2,
      backgroundColor: colors.limeInk,
      transform: [{ rotate: '32deg' }],
    },
    sunHub: {
      position: 'absolute',
      left: 19,
      top: 19,
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: colors.bg,
      borderWidth: 2.5,
      borderColor: colors.limeInk,
    },
    sunBadge: {
      position: 'absolute',
      right: 5,
      top: 5,
      width: 27,
      height: 27,
      borderRadius: 13.5,
      backgroundColor: colors.bg,
      borderWidth: 1.5,
      borderColor: colors.limeLine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sunN: {
      position: 'absolute',
      left: 6,
      top: 6,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '900',
      color: colors.limeInk,
    },

    // New 3D — 오른쪽 위 NEW 표
    new3dBadge: {
      position: 'absolute',
      right: 2,
      top: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 8,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    new3dBadgeText: { fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.4, color: colors.onLime },

    // 360° 로드뷰
    tourArrow: {
      position: 'absolute',
      right: 16,
      top: 16,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tour360: {
      position: 'absolute',
      left: 14,
      bottom: 14,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '900',
      letterSpacing: 0.3,
      color: colors.limeInk,
    },

    // 일당·정산
    won: {
      position: 'absolute',
      right: 16,
      bottom: 16,
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '900',
      color: colors.limeInk,
    },

    // 3D 스캔 (52×52, 중앙)
    scanFrame: { position: 'absolute', left: 16, top: 16, width: 52, height: 52 },
    corner: { position: 'absolute', width: 14, height: 14, borderColor: colors.limeInk },
    cornerTL: { left: 0, top: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 5 },
    cornerTR: { right: 0, top: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 5 },
    cornerBL: { left: 0, bottom: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 5 },
    cornerBR: { right: 0, bottom: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 5 },
    scanLine: {
      position: 'absolute',
      left: 3,
      right: 3,
      top: 25,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.limeInk,
      opacity: 0.5,
    },
    scanCube: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },

    // 카메라 레이저 레벨 (프로젝터 매핑과 동일한 ~54px 중앙 비율)
    laserH: {
      position: 'absolute',
      left: 12,
      right: 12,
      top: 41,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.limeInk,
      opacity: 0.35,
    },
    laserV: {
      position: 'absolute',
      top: 17,
      bottom: 17,
      left: 41,
      width: 2,
      borderRadius: 1,
      backgroundColor: colors.limeInk,
      opacity: 0.35,
    },
    levelBody: {
      position: 'absolute',
      left: 15,
      top: 30,
      width: 54,
      height: 24,
      borderRadius: 7,
      borderWidth: 2.5,
      borderColor: colors.limeInk,
      backgroundColor: colors.inset,
    },
    levelVialEnd: {
      position: 'absolute',
      left: 4,
      top: 6,
      width: 5,
      height: 8,
      borderRadius: 2.5,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeInk,
    },
    levelVialEndR: {
      position: 'absolute',
      right: 4,
      top: 6,
      width: 5,
      height: 8,
      borderRadius: 2.5,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeInk,
    },
    levelVial: {
      position: 'absolute',
      left: 16,
      top: 5,
      width: 17,
      height: 10,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: colors.limeInk,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    levelBubble: { width: 9, height: 4, borderRadius: 2, backgroundColor: colors.limeInk },

    // 벽 속 각재 찾기 (50×44 벽 + 센서 점)
    studSensorDot: {
      position: 'absolute',
      left: 38,
      top: 13,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.limeInk,
    },
    studWall: {
      position: 'absolute',
      left: 17,
      top: 25,
      width: 50,
      height: 44,
      borderRadius: 7,
      borderWidth: 2.5,
      borderColor: colors.ink3,
      backgroundColor: colors.inset,
    },
    studBeamLeft: {
      position: 'absolute',
      left: 7,
      top: 6,
      width: 8,
      height: 28,
      borderRadius: 2,
      backgroundColor: colors.limeDim,
      borderWidth: 1.5,
      borderColor: colors.limeInk,
    },
    studBeamRight: {
      position: 'absolute',
      left: 27,
      top: 6,
      width: 8,
      height: 28,
      borderRadius: 2,
      backgroundColor: colors.limeDim,
      borderWidth: 1.5,
      borderColor: colors.limeInk,
    },
    studScanLine: {
      position: 'absolute',
      left: 2,
      right: 2,
      top: 18,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.limeInk,
    },

    // 프로젝터 매핑 (기준 크기)
    mapProjector: { position: 'absolute', left: 0, top: 8, width: 84, height: 52, alignItems: 'center', justifyContent: 'center' },
    mapStand: {
      position: 'absolute',
      left: 26,
      top: 61,
      width: 32,
      height: 3.5,
      borderRadius: 2,
      backgroundColor: colors.limeInk,
      opacity: 0.55,
    },

    // 문서 스캔 (52×60, 중앙 — 프로젝터 매핑 ~54px 기준에 맞춘 크기)
    docSheet: {
      position: 'absolute',
      left: 21,
      top: 18,
      width: 42,
      height: 48,
      borderRadius: 6,
      borderWidth: 2.5,
      borderColor: colors.limeInk,
      backgroundColor: colors.inset,
    },
    docLine: {
      position: 'absolute',
      left: 7,
      height: 3,
      borderRadius: 1.5,
      backgroundColor: colors.limeInk,
      opacity: 0.8,
    },
    docLineA: { top: 7, width: 22 },
    docLineB: { top: 14, width: 16 },
    docLineC: { top: 21, width: 19 },
    docWon: {
      position: 'absolute',
      right: 4,
      bottom: 2,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '900',
      color: colors.limeInk,
    },
    docScanLine: {
      position: 'absolute',
      left: 5,
      right: 5,
      top: 27,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.limeInk,
      opacity: 0.55,
    },
    docCorner: { position: 'absolute', width: 12, height: 12, borderColor: colors.limeInk },
    lidarTag: {
      position: 'absolute',
      bottom: 4,
      alignSelf: 'center',
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '900',
      letterSpacing: 0.4,
      color: colors.limeInk,
    },
    docCornerTL: { left: 16, top: 12, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 4 },
    docCornerBR: { right: 16, bottom: 12, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 4 },

    // 출퇴근 알림 — 핀 오른쪽 위 알림 종 배지
    geofenceBell: {
      position: 'absolute',
      top: 8,
      right: 10,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },

    // 평·헤베·루베
    areaMark: {
      position: 'absolute',
      right: 15,
      top: 15,
      fontSize: 14,
      lineHeight: 17,
      fontWeight: '900',
      color: colors.limeInk,
    },

    // 타일 분할 (48×48, 중앙)
    tileBox: { position: 'absolute', left: 18, top: 18, width: 48, height: 48 },
    tile: {
      position: 'absolute',
      width: 21,
      height: 21,
      borderRadius: 3.5,
      borderWidth: 2,
      borderColor: colors.limeInk,
      backgroundColor: colors.limeDim,
    },
    tileA: { left: 0, top: 0 },
    tileB: { left: 26, top: 0 },
    tileC: { left: 0, top: 26 },
    tileD: { left: 26, top: 26, width: 10 },
    tileCut: {
      position: 'absolute',
      width: 7,
      height: 21,
      borderRadius: 2.5,
      borderWidth: 1.5,
      borderColor: colors.limeInk,
      backgroundColor: colors.inset,
      opacity: 0.85,
    },
    tileE: { left: 40, top: 26 },

    // 물량 계산 (38×54, 중앙)
    calcBody: {
      position: 'absolute',
      left: 23,
      top: 15,
      width: 38,
      height: 54,
      borderRadius: 8,
      borderWidth: 2.5,
      borderColor: colors.limeInk,
      backgroundColor: colors.inset,
    },
    calcDisplay: {
      position: 'absolute',
      left: 5,
      top: 5,
      width: 23,
      height: 10,
      borderRadius: 2.5,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeInk,
    },
    calcRow: { position: 'absolute', left: 5, flexDirection: 'row', gap: 4 },
    calcDot: { width: 5, height: 5, borderRadius: 1.5, backgroundColor: colors.limeInk },
  }),
);
