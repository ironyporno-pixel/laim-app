import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { AuroraBackground } from './AuroraBackground';
import { LightGlassFill } from './LightGlass';
import { OrbDockButton } from './OrbDockButton';
import { PressableScale } from './PressableScale';
import {
  ORB_MENU_METRICS,
  ORB_MENU_MOTION,
  ORB_QUICK_ACTIONS,
  ORB_SHOP_KEY,
  orbMenuBottom,
  orbMenuSearchDelayMs,
  orbRowDelayMs,
  type OrbQuickKey,
} from '@/domain/orbDock';
import { colors, getThemeSkin, isLightSkin, useThemedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 중앙 오브 퀵 액션 메뉴 (2027-01-01 대표님 확정 — 5번 에디토리얼 레이아웃 + 검색창 맨 위)
 *
 *  · 차분하고 절제된 다크 유리 카드(화이트 라임 스킨은 밝은 프로스티드 글래스), 1px 유리 테두리,
 *    행별 개별 박스·섹션 헤더·서브텍스트·화살표 없이 여백만으로 나눈다.
 *  · 맨 위(가로 꽉 참, X 버튼 없음): `✨ 무엇이든 말하거나 검색...  [🎤 AI]` — 누르면 기존 HomeCommandSheet.
 *  · 아래 4줄(비대칭 에디토리얼 — 큰 제목 왼쪽 21px bold · 얇은 라임 선 아이콘 오른쪽):
 *      자재 편집샵 [NEW] ─── bag-handle-outline (2027-01-02 대표님 "라임 오브에 붙히자" — 맨 위 첫 줄) ·
 *      도구 ─── construct-outline · 커뮤니티 ─── people-outline · 현장노트 ─── document-text-outline
 *  · 펼침: 오브 위에서 유리 판이 솟아오르며(opacity+translateY+scale) 아래 줄부터 위로
 *      `현장노트 → 커뮤니티 → 도구 → 검색창` 45ms 간격으로 우아하게 안착, 닫힘은 부드럽게 접힌다.
 *  · 바깥(스크림) 탭 · 오브 다시 누르기(×) · 안드로이드 뒤로가기로 닫힌다.
 *  · '동작 줄이기'면 모션 없이 바로 나타나고 사라진다.
 */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** 아래에서 위로 스르륵 — 한 요소용 등장 모션 */
function useStaggerIn(open: boolean, reduceMotion: boolean, delay: number) {
  const y = useSharedValue<number>(ORB_MENU_MOTION.fromY);
  const scale = useSharedValue<number>(ORB_MENU_MOTION.fromScale);
  const opacity = useSharedValue<number>(0);

  useEffect(() => {
    if (!open) return;
    if (reduceMotion) {
      cancelAnimation(y);
      cancelAnimation(scale);
      cancelAnimation(opacity);
      y.value = 0;
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    const dur = ORB_MENU_MOTION.durationMs;
    y.value = ORB_MENU_MOTION.fromY;
    scale.value = ORB_MENU_MOTION.fromScale;
    opacity.value = 0;
    const ease = Easing.out(Easing.cubic);
    y.value = withDelay(delay, withTiming(0, { duration: dur, easing: ease }));
    scale.value = withDelay(delay, withTiming(1, { duration: dur, easing: ease }));
    opacity.value = withDelay(Math.round(delay * 0.6), withTiming(1, { duration: Math.round(dur * 0.7), easing: Easing.linear }));
    return () => {
      cancelAnimation(y);
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [open, reduceMotion, delay, y, scale, opacity]);

  return useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: y.value }, { scale: scale.value }],
  }));
}

/** 맨 위 검색 바 — 마지막에 안착한다 (줄 3개 뒤 45ms 간격) */
function SearchHead({ open, reduceMotion, onSearch }: { open: boolean; reduceMotion: boolean; onSearch: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const headStyle = useStaggerIn(open, reduceMotion, orbMenuSearchDelayMs());
  return (
    <Animated.View style={[styles.head, headStyle]}>
      <PressableScale
        onPress={onSearch}
        haptic="selection"
        pressedScale={0.98}
        style={styles.searchPill}
        testID="orb-menu-search"
        accessibilityRole="button"
        accessibilityLabel="AI 검색 — 무엇이든 말하거나 검색">
        <Ionicons name="sparkles" size={16} color={colors.limeInk} />
        <Text style={styles.searchText} numberOfLines={1}>
          무엇이든 말하거나 검색...
        </Text>
        <View style={styles.searchGo}>
          <Ionicons name="mic" size={13} color={colors.limeInk} />
          <Text style={styles.searchGoText}>AI</Text>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

/** 에디토리얼 한 줄 — 큰 제목 왼쪽 · 얇은 라임 선 아이콘 오른쪽 (개별 박스 없음) */
function QuickRow({
  index,
  open,
  reduceMotion,
  onPress,
}: {
  index: number;
  open: boolean;
  reduceMotion: boolean;
  onPress: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const action = ORB_QUICK_ACTIONS[index];
  const rowStyle = useStaggerIn(open, reduceMotion, orbRowDelayMs(index));
  /** 맨 위 「자재 편집샵」 줄 — 새로 붙인 입구라 라임 글씨 + NEW 메달로 한눈에 띄게 */
  const isShop = action.key === ORB_SHOP_KEY;

  return (
    <Animated.View style={rowStyle}>
      <PressableScale
        onPress={onPress}
        haptic="selection"
        pressedScale={0.985}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={action.label}>
        <View style={styles.rowLeft}>
          <Text style={[styles.rowLabel, isShop && styles.rowLabelShop]} numberOfLines={1}>
            {action.label}
          </Text>
          {isShop ? (
            <View style={styles.shopBadge}>
              <Text style={styles.shopBadgeText}>NEW</Text>
            </View>
          ) : null}
        </View>
        <Ionicons name={action.icon} size={ORB_MENU_METRICS.rowIconGlyph} color={colors.limeInk} />
      </PressableScale>
    </Animated.View>
  );
}

export function OrbQuickMenu({
  open,
  bottomSpace,
  reduceMotion,
  onClose,
  onDismiss,
  onPick,
  onSearch,
}: {
  open: boolean;
  /** 도크가 화면 바닥에서 떠 있는 거리 — dockBottomSpace(insets.bottom) */
  bottomSpace: number;
  reduceMotion: boolean;
  onClose: () => void;
  /** iOS Modal 이 완전히 내려간 뒤(UIKit dismiss 완료) 한 번 불린다 — 다음 Modal(AI 검색)을 열 안전한 시점 */
  onDismiss?: () => void;
  onPick: (key: OrbQuickKey) => void;
  /** 맨 위 AI 검색 바 — 기존 홈 커맨드 시트(HomeCommandSheet: 규칙 파서 + AI 해석 + 음성 마이크)를 연다 */
  onSearch: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const themeVersion = useThemeVersion();
  const { width: winW } = useWindowDimensions();
  const wide = winW >= 600;
  /** 윗선 림 하이라이트 색 — 밝은 스킨은 흰빛, 어두운 스킨은 옅은 흰빛 (스킨 버전을 인자로 넘겨 캐시를 우회) */
  const light = isLightSkin(themeVersion);
  const rimHi = light ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.10)';

  const scrim = useSharedValue(0);
  const panel = useSharedValue(0);
  const glow = useSharedValue(0);
  /** 닫힘 모션이 끝날 때까지 Modal 을 붙잡아 두는 상태 */
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      if (reduceMotion) {
        cancelAnimation(scrim);
        cancelAnimation(panel);
        cancelAnimation(glow);
        scrim.value = 1;
        panel.value = 1;
        glow.value = 1;
        return;
      }
      scrim.value = 0;
      panel.value = 0;
      glow.value = 0;
      scrim.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.quad) });
      panel.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
      glow.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
      return () => {
        cancelAnimation(scrim);
        cancelAnimation(panel);
        cancelAnimation(glow);
      };
    }
    if (!mounted) return;
    if (reduceMotion) {
      cancelAnimation(scrim);
      cancelAnimation(panel);
      cancelAnimation(glow);
      scrim.value = 0;
      panel.value = 0;
      glow.value = 0;
      setMounted(false);
      return;
    }
    // 닫힘 — 유리 판·스크림이 160ms 동안 부드럽게 접힌다
    const closeMs = ORB_MENU_MOTION.closeMs;
    scrim.value = withTiming(0, { duration: closeMs, easing: Easing.in(Easing.quad) });
    panel.value = withTiming(0, { duration: closeMs, easing: Easing.in(Easing.cubic) });
    glow.value = 0;
    const t = setTimeout(() => setMounted(false), closeMs + 20);
    return () => clearTimeout(t);
  }, [open, mounted, reduceMotion, scrim, panel, glow]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  const panelStyle = useAnimatedStyle(() => ({
    opacity: panel.value,
    transform: [{ translateY: (1 - panel.value) * 18 }, { scale: 0.97 + panel.value * 0.03 }],
  }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: glow.value * 0.9,
    transform: [{ scale: 0.6 + glow.value * 0.4 }],
  }));

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose} onDismiss={onDismiss}>
      <View style={styles.root}>
        {/* 라이트 — 메뉴 뒤에도 같은 은은한 오로라 배경이 흐른다 (다크 스킨은 기존처럼 화면이 어둡게만 깔린다) */}
        {light ? <AuroraBackground /> : null}
        {/* 어둡게 깔리는 스크림 — 누르면 닫힌다 (C안 라이트: 오로라가 그대로 보이는 아주 옅은 스크림) */}
        <AnimatedPressable
          style={[StyleSheet.absoluteFill, styles.scrim, light && styles.scrimLight, scrimStyle]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="빠른 실행 메뉴 닫기"
        />

        {/* 오브에서 퍼지는 라임 빛 — 다크 스킨 (C안 라이트는 오브 자체 halo 로 충분하고, 판 뒤 흰 빛덩어리가 생기지 않게 그리지 않는다) */}
        {light ? null : (
          <Animated.View pointerEvents="none" style={[styles.glowWrap, { bottom: bottomSpace + 20 }, glowStyle]}>
            <LinearGradient
              colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.045)', 'rgba(200,255,62,0.11)']}
              locations={[0, 0.55, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.glowFill}
            />
          </Animated.View>
        )}

        {/* 5번 에디토리얼 유리 카드 — 검색창 맨 위 + 도구 · 커뮤니티 · 현장노트 3줄 */}
        <Animated.View
          testID="orb-quick-menu"
          style={[
            styles.panel,
            light && styles.panelLight,
            light ? styles.panelShadowLight : styles.panelShadow,
            { bottom: orbMenuBottom(bottomSpace) },
            wide && { left: Math.max(16, Math.round((winW - 420) / 2)), right: Math.max(16, Math.round((winW - 420) / 2)) },
            panelStyle,
          ]}>
          {/* 2027-01-02 C안 — 라이트는 진짜 유리 판(GlassView/폴백): 흰 .58→.42→.45 · 흰 테두리 .72 · 라운드 30 */}
          {light ? <LightGlassFill radius={30} /> : null}
          {/* 윗선 림 하이라이트 — 유리 판 모서리를 가볍게 받는 1px 선 */}
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0)', rimHi, 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.panelRim}
          />
          <SearchHead open={open} reduceMotion={reduceMotion} onSearch={onSearch} />
          <View style={styles.rows}>
            {ORB_QUICK_ACTIONS.map((action, i) => (
              <QuickRow
                key={action.key}
                index={i}
                open={open}
                reduceMotion={reduceMotion}
                onPress={() => onPick(action.key)}
              />
            ))}
          </View>
        </Animated.View>

        {/* 오브 다시 누르기 → 닫기 (메뉴가 열린 동안 같은 자리의 오브가 × 닫기 버튼이 된다) */}
        <OrbDockButton
          bottomSpace={bottomSpace}
          reduceMotion={reduceMotion}
          hot
          onPress={onClose}
        />
      </View>
    </Modal>
  );
}

const makeStyles = () => {
  /** 2027-01-02 C안 — 라이트 유리 판: 바탕은 LightGlassFill, 검색 알약은 흰 .55 + rgba(43,52,60,.08) 테두리 */
  const L = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
    root: { flex: 1 },
    scrim: { backgroundColor: colors.scrim },
    glowWrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center',
    },
    glowFill: {
      width: 250,
      height: 230,
      borderRadius: 125,
    },
    panel: {
      position: 'absolute',
      left: 16,
      right: 16,
      borderRadius: ORB_MENU_METRICS.radius,
      backgroundColor: colors.dockPanel,
      borderWidth: 1,
      borderColor: colors.dockPanelBorder,
      paddingTop: ORB_MENU_METRICS.panelPadTop,
      paddingBottom: ORB_MENU_METRICS.panelPadBottom,
      paddingHorizontal: 10,
      overflow: 'hidden',
    },
    panelLight: {
      backgroundColor: 'transparent',
      borderColor: 'rgba(255,255,255,0.72)',
      borderRadius: 30,
      paddingHorizontal: 14,
      paddingBottom: 10,
    },
    /** C안 라이트 스크림 — 오로라 위에 아주 옅게만 덮는다 (mock 에는 어두운 딤이 없다) */
    scrimLight: {
      backgroundColor: 'rgba(43,52,60,0.05)',
    },
    panelShadow: {
      shadowColor: '#000000',
      shadowOpacity: 0.42,
      shadowRadius: 22,
      shadowOffset: { width: 0, height: 14 },
      elevation: 18,
    },
    /** 라이트 — 유리 판이 오로라 위에 부드럽게 떠 보이는 얕은 쿨 그림자 */
    panelShadowLight: {
      boxShadow: '0px 8px 24px rgba(60,80,100,0.10), 0px 2px 5px rgba(60,80,100,0.05)',
    },
    panelRim: {
      position: 'absolute',
      top: 0,
      left: 22,
      right: 22,
      height: 1,
    },
    head: {
      height: ORB_MENU_METRICS.head,
      paddingHorizontal: 6,
      marginBottom: 4,
      justifyContent: 'center',
    },
    /** 맨 위 검색 바 — 가로 꽉 참, 얇은 유리 테두리 + 라임 반짝이 */
    searchPill: {
      flex: 1,
      height: ORB_MENU_METRICS.searchHeight,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 14,
      paddingRight: 6,
      borderRadius: 20,
      backgroundColor: L ? 'rgba(255,255,255,0.55)' : colors.surface2,
      borderWidth: 1,
      borderColor: L ? 'rgba(43,52,60,0.08)' : colors.line2,
    },
    searchText: {
      flex: 1,
      fontSize: L ? 15 : 14.5,
      lineHeight: 19,
      fontWeight: L ? '500' : '600',
      letterSpacing: -0.2,
      color: colors.ink3,
    },
    searchGo: {
      height: L ? 32 : 28,
      paddingHorizontal: L ? 11 : 10,
      borderRadius: L ? 16 : 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: L ? 4 : 3,
      backgroundColor: L ? 'rgba(43,52,60,0.07)' : colors.limeDim,
      borderWidth: L ? 0 : 1,
      borderColor: colors.cardAccent,
    },
    searchGoText: {
      fontSize: L ? 13 : 12,
      lineHeight: L ? 17 : 15,
      fontWeight: L ? '600' : '800',
      color: L ? colors.ink : colors.limeInk,
    },
    rows: {
      gap: ORB_MENU_METRICS.rowGap,
    },
    /** 에디토리얼 줄 — 큰 제목 왼쪽 · 라임 선 아이콘 오른쪽, 행 박스 없음 */
    row: {
      height: ORB_MENU_METRICS.rowHeight,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
    },
    rowLeft: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    rowLabel: {
      fontSize: 21,
      lineHeight: 27,
      fontWeight: L ? '600' : '800',
      letterSpacing: L ? -0.6 : -0.5,
      color: colors.ink,
    },
    /** 「자재 편집샵」 — 글씨용 라임(밝은 스킨은 진한 라임, 다크 스킨은 애시드 라임)으로 눈에 띄게 */
    rowLabelShop: {
      color: colors.limeInk,
    },
    shopBadge: {
      paddingHorizontal: 7,
      height: 20,
      borderRadius: L ? 6 : 10,
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    shopBadgeText: {
      fontSize: 10.5,
      lineHeight: 14,
      fontWeight: '800',
      letterSpacing: 0.6,
      color: colors.onLime,
    },
  });
};
