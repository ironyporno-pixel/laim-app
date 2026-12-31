import React, { useCallback, useEffect, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { ToolGlyph } from '@/components/ToolGlyph';
import { ToolGuideSheet, useToolGuide } from '@/components/ToolGuideSheet';
import { SCANLINE_FRAMES, toolMotion } from '@/domain/toolMotion';
import { getTool, type ToolId } from '@/domain/toolsCatalog';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 도구 전체 화면 공통 틀 — '끄고 켜는 기기'처럼 쓰는 현장 도구 화면
 *
 *  · 상단 왼쪽: 작은 도구 아이콘 + `LAIM · <도구명>` / 오른쪽: `? 설명서` 버튼 (누르면 설명서 시트)
 *  · 가운데: 도구 본문 (기본은 세로 스크롤)
 *  · 하단 가운데: 큰 원형 전원 버튼(라임 88px) — 누르면 화면이 살짝 작아지며 내려가고(불이 꺼지듯) 도구 메뉴로 돌아간다
 *  · 상단 X 는 두지 않는다. 처음 열 때만 반투명 가이드 시트가 뜬다.
 *
 * 모션(domain/toolMotion.ts 수치):
 *  · 열기: 0.92→1 스케일 + 페이드 + 28px 상승 (340ms) — 화면 자체는 _layout.tsx 에서 fade 로 바뀐다
 *  · 스캔라인: 상단을 라임 빛 한 줄이 아래로 훑고 사라진다 (지연 50ms + 460ms, 기다림 없음 · 1회만)
 *  · 상단 도구 아이콘: 0.4→1 스케일 인
 *  · 닫기: 0.94 로 작아지며 화면 14% 아래로 내려가고 페이드 (240ms) 뒤 라우터 back
 *  · '동작 줄이기'가 켜져 있으면 크기·이동·스캔라인을 빼고 닫기 페이드만 남긴다
 */
export function ToolFrame({
  tool,
  onClose,
  children,
  scroll = true,
  bgColor,
}: {
  tool: ToolId;
  /** 닫기 애니메이션이 끝난 뒤 호출 — 라우터 back */
  onClose: () => void;
  children: React.ReactNode;
  scroll?: boolean;
  bgColor?: string;
}) {
  useThemeVersion();
  const { height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const motion = toolMotion(reduceMotion);
  const item = getTool(tool);
  const guide = useToolGuide(tool);

  /** 열기 진행도 0→1 */
  const enter = useRef(new Animated.Value(0)).current;
  /** 닫기 진행도 0→1 */
  const exit = useRef(new Animated.Value(0)).current;
  /** 스캔라인 진행도 0→1 */
  const scan = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const scanAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (reduceMotion) {
      enter.setValue(1);
      scan.setValue(1);
      return;
    }
    if (closingRef.current) return;
    const openAnim = Animated.timing(enter, {
      toValue: 1,
      duration: motion.openMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const scanAnim = Animated.sequence([
      Animated.delay(motion.scanDelayMs),
      Animated.timing(scan, {
        toValue: 1,
        duration: motion.scanMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    scanAnimRef.current = scanAnim;
    openAnim.start();
    scanAnim.start();
    return () => {
      openAnim.stop();
      scanAnim.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduceMotion]);

  const powerOff = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    scanAnimRef.current?.stop();
    Animated.timing(exit, {
      toValue: 1,
      duration: motion.closeMs,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onClose());
  }, [motion.closeMs, onClose, exit]);

  const opacity = Animated.multiply(
    enter.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
    exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
  );
  const scale = Animated.multiply(
    enter.interpolate({ inputRange: [0, 1], outputRange: [motion.openScaleFrom, 1] }),
    exit.interpolate({ inputRange: [0, 1], outputRange: [1, motion.closeScaleTo] }),
  );
  const translateY = Animated.add(
    enter.interpolate({ inputRange: [0, 1], outputRange: [motion.openRisePx, 0] }),
    exit.interpolate({
      inputRange: [0, 1],
      outputRange: [0, Math.round(winH * motion.closeDropRatio)],
    }),
  );

  const scanOpacity = scan.interpolate({
    inputRange: [...SCANLINE_FRAMES.input],
    outputRange: [...SCANLINE_FRAMES.opacity],
  });
  const scanScaleX = scan.interpolate({
    inputRange: [0, 1],
    outputRange: [SCANLINE_FRAMES.scaleXFrom, 1],
  });
  const scanTranslateY = scan.interpolate({
    inputRange: [0, 1],
    outputRange: [0, motion.scanTravelPx],
  });

  const glyphScale = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [motion.glyphFrom, 1],
  });
  const glyphOpacity = enter.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [0, 1, 1],
  });

  return (
    <Animated.View
      style={[
        styles.root,
        bgColor ? { backgroundColor: bgColor } : null,
        { opacity, transform: [{ scale }, { translateY }] },
      ]}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Animated.View
            style={[styles.glyphChip, { opacity: glyphOpacity, transform: [{ scale: glyphScale }] }]}>
            <ToolGlyph id={tool} size={34} />
          </Animated.View>
          <Text style={styles.brand} numberOfLines={1}>
            LAIM · {item.title}
          </Text>
          <PressableScale
            onPress={guide.openManual}
            style={styles.manualBtn}
            haptic="light"
            accessibilityLabel="설명서 보기">
            <Ionicons name="help-circle-outline" size={18} color={colors.limeInk} />
            <Text style={styles.manualText}>설명서</Text>
          </PressableScale>
        </View>

        {scroll ? (
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets>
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
            accessibilityLabel="도구 끄기">
            <Ionicons name="power" size={30} color={colors.onLime} />
          </PressableScale>
          <Text style={styles.powerLabel}>끄기</Text>
        </View>
      </SafeAreaView>

      {!reduceMotion ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.scanline,
            {
              top: insets.top + 54,
              opacity: scanOpacity,
              transform: [{ translateY: scanTranslateY }, { scaleX: scanScaleX }],
            },
          ]}>
          <LinearGradient
            colors={['transparent', colors.lime, colors.lime2, 'transparent']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.scanlineFill}
          />
        </Animated.View>
      ) : null}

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
    glyphChip: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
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
    /** 스크롤 본문(계산기·기록 도구) — 넓은 화면에서 폼이 화면 끝까지 늘지 않게 가운데 760 (카메라 도구 본문은 body 라 영향 없음) */
    bodyContent: { paddingHorizontal: sp.lg, paddingTop: sp.xs, paddingBottom: sp.lg, gap: sp.md, width: '100%', maxWidth: 760, alignSelf: 'center' },
    bottomBar: { alignItems: 'center', paddingTop: sp.sm, paddingBottom: sp.sm },
    powerBtn: {
      width: 60,
      height: 60,
      borderRadius: 30,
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
    scanline: {
      position: 'absolute',
      left: sp.lg,
      right: sp.lg,
      height: 3,
      borderRadius: 2,
      shadowColor: colors.lime,
      shadowOpacity: 0.9,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 0 },
      elevation: 6,
    },
    scanlineFill: { flex: 1, borderRadius: 2 },
  }),
);
