import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuroraBackground } from '@/components/AuroraBackground';
import { BrandFoot } from '@/components/BrandFoot';
import { PressableScale } from '@/components/PressableScale';
import { TabTopHeader, TAB_HEADER_BAR } from '@/components/TabTopHeader';
import { ToolGlyph } from '@/components/ToolGlyph';
import { formatScanDate, scanSpecPieces, type StoredScan } from '@/domain/scanStore';
import { toolBoxWidth } from '@/domain/layout';
import { tabFabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import { useLayout } from '@/hooks/useLayout';
import { toolMotion } from '@/domain/toolMotion';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { loadStoredScans } from '@/domain/scanStorage';
import {
  getTool,
  groupedToolRows,
  isToolId,
  toolRoutePath,
  type ToolId,
} from '@/domain/toolsCatalog';
import { colors, isLightSkin, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 현장 도구 메뉴 (/tools) — 공구 가방을 여는 화면
 *
 *  · 위 묶음: 카메라·센서 계기 (3D 스캔 · AR 줄자 · 카메라 레벨 · 각재 찾기 · 프로젝터 매핑)
 *  · 아래 묶음: 계산·기록 (일당·정산 · 평·헤베·루베 · 계단·경사 · 타일 분할 · 물량 계산)
 *  · 각 도구는 '실물 모양' 아이콘(ToolGlyph) + 짧은 이름만 있는 네모 박스. 누르면 바로 전체 화면으로 열린다.
 *  · 긴 설명·가이드는 각 도구 화면의 처음 안내 · ? 설명서로 옮겼다(도메인 데이터: domain/toolsCatalog.ts).
 *  · 누르는 순간(140ms) 박스가 라임빛(테두리+옅은 배경)으로 밝아지고 아이콘이 살짝 커지며 가벼운 진동이 울린다.
 *    수치는 domain/toolMotion.ts — '동작 줄이기'가 켜져 있으면 글로우 없이 진동·축소만 남긴다.
 */

const GRID_GAP = 12;
const BOX_ASPECT = 0.92;

function ToolBox({
  id,
  width,
  reduceMotion,
  onPress,
}: {
  id: ToolId;
  width: number;
  reduceMotion: boolean;
  onPress: () => void;
}) {
  const item = getTool(id);
  const boxThemeVersion = useThemeVersion();
  const lightBox = isLightSkin(boxThemeVersion);
  const motion = toolMotion(reduceMotion);
  /** 0 = 꺼짐, 1 = 라임 글로우 켜짐 */
  const glow = useRef(new Animated.Value(0)).current;

  const pressIn = () => {
    if (reduceMotion) return;
    Animated.timing(glow, {
      toValue: 1,
      duration: motion.pressInMs,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  const pressOut = () => {
    if (reduceMotion) return;
    Animated.timing(glow, {
      toValue: 0,
      duration: motion.pressOutMs,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  const glyphScale = glow.interpolate({
    inputRange: [0, 1],
    outputRange: [1, motion.pressGlyphScale],
  });

  return (
    <PressableScale
      onPress={onPress}
      onPressIn={pressIn}
      onPressOut={pressOut}
      style={[styles.box, { width, height: Math.round(width * BOX_ASPECT) }]}
      haptic="light"
      pressedScale={0.96}
      accessibilityRole="button"
      accessibilityLabel={item.title}
    >
      <LinearGradient
        colors={lightBox ? ['rgba(255,255,255,0)', 'rgba(255,255,255,0.95)', 'rgba(255,255,255,0)'] : ['rgba(200,255,62,0)', 'rgba(200,255,62,0.42)', 'rgba(200,255,62,0)']}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.boxRim}
        pointerEvents="none"
      />
      <Animated.View style={[styles.glyphWrap, { transform: [{ scale: glyphScale }] }]}>
        <ToolGlyph id={id} size={Math.min(92, Math.round(width * 0.52))} />
      </Animated.View>
      <Text style={styles.boxLabel} numberOfLines={1}>
        {item.label}
      </Text>
      <Animated.View pointerEvents="none" style={[styles.boxGlow, { opacity: glow }]} />
    </PressableScale>
  );
}

export default function ToolsScreen() {
  useThemeVersion();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const params = useLocalSearchParams<{ tool?: string; t?: string }>();
  const handledNavRef = useRef<string | null>(null);
  const [savedScans, setSavedScans] = useState<StoredScan[]>([]);
  const reduceMotion = useReduceMotion();

  // 휴대폰: 지금처럼 2열(최대 폭 560) · 접는 폰 펼침: 3열 · 태블릿: 4열 · 넓은 가로: 5열
  const boxW = toolBoxWidth(layout, GRID_GAP);
  const groups = groupedToolRows(layout.toolColumns);

  const openTool = (id: ToolId) => {
    const item = getTool(id);
    if (item.open === 'route') {
      // 벽 속 각재 찾기 — 전용 전체화면 라우트 (tools-stud-finder 브랜치의 src/app/stud-finder.tsx)
      router.push(toolRoutePath(id) as never);
      return;
    }
    router.push({ pathname: '/tool/[id]', params: { id } } as never);
  };

  // 홈 '이거 사용해 보세요' → /tools?tool=scan&t=… 로 들어오면 그 도구를 바로 연다
  useEffect(() => {
    if (!isToolId(params.tool) || !params.t) return;
    if (handledNavRef.current === params.t) return;
    handledNavRef.current = params.t;
    openTool(params.tool);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.tool, params.t]);

  // 저장된 3D 스캔은 아래에 최소한(최근 1건)만 — 전체 목록·수정·공유·사진은 3D 스캔 도구 안에 있다
  // (도구 화면에서 스캔하고 돌아오면 바로 갱신되도록 탭이 보일 때마다 다시 읽는다)
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadStoredScans()
        .then((list) => {
          if (alive) setSavedScans(list);
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, []),
  );

  const latestScan = savedScans[0] ?? null;

  return (
    <View style={[styles.root, layout.navWidth > 0 && { paddingLeft: layout.navWidth }]}>
      <AuroraBackground />
      <SafeAreaView style={styles.safe} edges={['top']}>
        {/* 제목은 그대로 — 고정 LAIM 헤더 아래로 내려 준다 */}
        <View style={[styles.header, { paddingTop: TAB_HEADER_BAR + 4, paddingHorizontal: layout.gutter }]}>
          <Text style={styles.title}>현장 도구</Text>
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.body,
            {
              width: '100%',
              maxWidth: layout.gridMax,
              alignSelf: 'center',
              paddingHorizontal: layout.gutter,
              paddingBottom: tabFabScrollPaddingBottom(insets.bottom),
            },
          ]}
          showsVerticalScrollIndicator={false}>
        {groups.map((group, gi) => (
          <View key={group.id} style={gi > 0 ? styles.groupNext : undefined}>
            <View style={styles.groupHead}>
              <View style={styles.groupDot} />
              <Text style={styles.groupTitle}>{group.title}</Text>
            </View>

            <View style={styles.grid}>
              {group.rows.map((row, ri) => (
                <View key={`${group.id}-row-${ri}`} style={styles.row}>
                  {row.map((item) => (
                    <ToolBox
                      key={item.id}
                      id={item.id}
                      width={boxW}
                      reduceMotion={reduceMotion}
                      onPress={() => openTool(item.id)}
                    />
                  ))}
                </View>
              ))}
            </View>
          </View>
        ))}

        {latestScan ? (
          <PressableScale
            onPress={() => openTool('scan')}
            style={styles.savedMini}
            haptic="light"
            accessibilityLabel={`저장된 3D 스캔 ${savedScans.length}개 보기`}
          >
            <View style={styles.savedMiniIcon}>
              <Ionicons name="cube-outline" size={20} color={colors.limeInk} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.savedMiniTitle} numberOfLines={1}>
                저장된 3D 스캔 {savedScans.length}개 · {latestScan.name}
              </Text>
              <Text style={styles.savedMiniSub} numberOfLines={1}>
                {formatScanDate(latestScan.createdAt)} · {scanSpecPieces(latestScan.summary).find(Boolean) ?? '스캔'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
          </PressableScale>
        ) : null}

        <BrandFoot />
      </ScrollView>
      </SafeAreaView>

      {/* 고정 상단 헤더 — 라임 워드마크·호흡 점 + 알림 종·마이 (도구 제목은 그대로 아래에) */}
      <TabTopHeader topInset={insets.top} />
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.screen },
    safe: { flex: 1 },
    header: { paddingHorizontal: sp.lg, paddingTop: sp.sm, paddingBottom: sp.sm },
    title: { fontSize: 26, lineHeight: 35, fontWeight: '800', letterSpacing: -0.6, color: colors.ink },
    body: { paddingHorizontal: sp.lg, paddingTop: sp.xs, paddingBottom: 110 },
    groupNext: {
      marginTop: sp.xl,
      paddingTop: sp.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line2,
    },
    groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: sp.md },
    groupDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.lime },
    groupTitle: { fontSize: 18.5, lineHeight: 25, fontWeight: '800', color: colors.ink },
    grid: { gap: GRID_GAP },
    row: { flexDirection: 'row', gap: GRID_GAP },
    box: {
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
      paddingVertical: 10,
      gap: 4,
      overflow: 'hidden',
    },
    boxRim: {
      position: 'absolute',
      top: 0,
      left: 10,
      right: 10,
      height: 1.5,
    },
    glyphWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    boxGlow: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.lime,
      backgroundColor: colors.limeDim,
    },
    boxLabel: { fontSize: 15.5, lineHeight: 20, fontWeight: '800', color: colors.ink, textAlign: 'center' },
    savedMini: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      marginTop: sp.xxl,
      paddingVertical: 12,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    savedMiniIcon: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    savedMiniTitle: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
    savedMiniSub: { fontSize: 12.5, fontWeight: '500', color: colors.ink3, marginTop: 2 },
  }),
);
