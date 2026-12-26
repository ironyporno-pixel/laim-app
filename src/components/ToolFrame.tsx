import React, { useCallback, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { ToolGuideSheet, useToolGuide } from '@/components/ToolGuideSheet';
import { getTool, type ToolId } from '@/domain/toolsCatalog';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 도구 전체 화면 공통 틀 — '끄고 켜는 기기'처럼 쓰는 현장 도구 화면
 *
 *  · 상단 왼쪽: 작게 `LAIM · <도구명>` / 오른쪽: `? 설명서` 버튼 (누르면 설명서 시트)
 *  · 가운데: 도구 본문 (기본은 세로 스크롤)
 *  · 하단 가운데: 큰 원형 전원 버튼(라임 88px) — 누르면 화면이 아래로 슬라이드하며 닫히고 도구 메뉴 그리드로 돌아간다
 *  · 상단 X 는 두지 않는다. 처음 열 때만 반투명 가이드 시트가 뜬다.
 */
export function ToolFrame({
  tool,
  onClose,
  children,
  scroll = true,
  bgColor,
}: {
  tool: ToolId;
  /** 슬라이드 다운 애니메이션이 끝난 뒤 호출 — 라우터 back */
  onClose: () => void;
  children: React.ReactNode;
  scroll?: boolean;
  bgColor?: string;
}) {
  useThemeVersion();
  const { height: winH } = useWindowDimensions();
  const item = getTool(tool);
  const guide = useToolGuide(tool);
  const slide = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);

  const powerOff = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.timing(slide, {
      toValue: 1,
      duration: 260,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onClose());
  }, [onClose, slide]);

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [0, winH] });

  return (
    <Animated.View
      style={[
        styles.root,
        bgColor ? { backgroundColor: bgColor } : null,
        { transform: [{ translateY }] },
      ]}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text style={styles.brand} numberOfLines={1}>
            LAIM · {item.title}
          </Text>
          <PressableScale
            onPress={guide.openManual}
            style={styles.manualBtn}
            haptic="light"
            accessibilityLabel="설명서 보기"
          >
            <Ionicons name="help-circle-outline" size={18} color={colors.limeInk} />
            <Text style={styles.manualText}>설명서</Text>
          </PressableScale>
        </View>

        {scroll ? (
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={styles.body}>{children}</View>
        )}

        <View style={styles.bottomBar}>
          <PressableScale
            onPress={powerOff}
            style={styles.powerBtn}
            haptic="medium"
            pressedScale={0.93}
            accessibilityLabel="도구 끄기"
          >
            <Ionicons name="power" size={44} color={colors.onLime} />
          </PressableScale>
          <Text style={styles.powerLabel}>끄기</Text>
        </View>
      </SafeAreaView>

      {guide.firstOpen ? (
        <ToolGuideSheet tool={tool} mode="first" onClose={guide.confirmFirst} />
      ) : null}
      {guide.manualOpen ? (
        <ToolGuideSheet tool={tool} mode="manual" onClose={guide.closeManual} />
      ) : null}
    </Animated.View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    safe: { flex: 1 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: sp.sm,
      paddingHorizontal: sp.lg,
      paddingTop: sp.sm,
      paddingBottom: sp.sm,
    },
    brand: {
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '800',
      letterSpacing: 0.6,
      color: colors.ink3,
    },
    manualBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 40,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    manualText: { fontSize: 14, fontWeight: '800', color: colors.limeInk },
    body: { flex: 1 },
    bodyContent: { paddingHorizontal: sp.lg, paddingTop: sp.xs, paddingBottom: sp.lg, gap: sp.md },
    bottomBar: { alignItems: 'center', paddingTop: sp.sm, paddingBottom: sp.sm },
    powerBtn: {
      width: 88,
      height: 88,
      borderRadius: 44,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.lime,
      shadowOpacity: 0.5,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 0 },
      elevation: 8,
    },
    powerLabel: { marginTop: 6, fontSize: 12.5, fontWeight: '700', color: colors.ink3 },
  }),
);
