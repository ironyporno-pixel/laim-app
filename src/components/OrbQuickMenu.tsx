import React, { useEffect } from 'react';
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

import { OrbDockButton } from './OrbDockButton';
import { PressableScale } from './PressableScale';
import {
  ORB_MENU_METRICS,
  ORB_MENU_MOTION,
  ORB_QUICK_ACTIONS,
  orbMenuBottom,
  orbRowDelayMs,
  type OrbQuickKey,
} from '@/domain/orbDock';
import { colors, radius, useThemedStyles } from '@/theme/tokens';

/**
 * 중앙 오브 퀵 액션 메뉴 (2026-12-31 대표님 확정 — `IMG_5392` + 실제 앱 기능 5줄)
 *
 *  · 오브를 누르면 배경이 어둡게 살짝 깔리고(스크림), 오브에서 라임 빛이 은은하게 퍼지며
 *    `커뮤니티 · 도구 · 구인 등록 · 구직글 쓰기 · 새 현장` 5줄이 아래→위 순서로 떠오른다(Reanimated, ~260ms).
 *  · 바깥(스크림) 탭 · 오브 다시 누르기 · X · 안드로이드 뒤로가기(onRequestClose)로 닫힌다.
 *  · '동작 줄이기'면 모션 없이 바로 나타난다.
 */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
  const y = useSharedValue<number>(ORB_MENU_MOTION.fromY);
  const scale = useSharedValue<number>(ORB_MENU_MOTION.fromScale);
  const opacity = useSharedValue<number>(0);
  const delay = orbRowDelayMs(index);

  useEffect(() => {
    if (!open) return;
    const dur = reduceMotion ? 0 : ORB_MENU_MOTION.durationMs;
    const d = reduceMotion ? 0 : delay;
    y.value = ORB_MENU_MOTION.fromY;
    scale.value = ORB_MENU_MOTION.fromScale;
    opacity.value = 0;
    if (reduceMotion) {
      y.value = 0;
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    const ease = Easing.out(Easing.cubic);
    y.value = withDelay(d, withTiming(0, { duration: dur, easing: ease }));
    scale.value = withDelay(d, withTiming(1, { duration: dur, easing: ease }));
    opacity.value = withDelay(Math.round(d * 0.6), withTiming(1, { duration: Math.round(dur * 0.7), easing: Easing.linear }));
    return () => {
      cancelAnimation(y);
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [open, reduceMotion, delay, y, scale, opacity]);

  const rowStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <Animated.View style={rowStyle}>
      <PressableScale
        onPress={onPress}
        haptic="selection"
        pressedScale={0.97}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`${action.label} — ${action.sub}`}>
        <View style={styles.rowIcon}>
          <Ionicons name={action.icon} size={ORB_MENU_METRICS.rowIconGlyph} color={colors.limeInk} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.rowLabel} numberOfLines={1}>
            {action.label}
          </Text>
          <Text style={styles.rowSub} numberOfLines={1}>
            {action.sub}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={17} color={colors.ink4} />
      </PressableScale>
    </Animated.View>
  );
}

export function OrbQuickMenu({
  open,
  bottomSpace,
  reduceMotion,
  onClose,
  onPick,
  onSearch,
}: {
  open: boolean;
  /** 도크가 화면 바닥에서 떠 있는 거리 — dockBottomSpace(insets.bottom) */
  bottomSpace: number;
  reduceMotion: boolean;
  onClose: () => void;
  onPick: (key: OrbQuickKey) => void;
  /** 맨 위 AI 검색 바 — 기존 홈 커맨드 시트(HomeCommandSheet: 규칙 파서 + AI 해석 + 음성 마이크)를 연다 */
  onSearch: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { width: winW } = useWindowDimensions();
  const wide = winW >= 600;

  const scrim = useSharedValue(0);
  const panel = useSharedValue(0);
  const glow = useSharedValue(0);
  /** 메뉴가 열려 있는 동안은 도크가 늘 펴진 상태 — 오브도 펴진 크기로 그린다 */
  const stillCompact = useSharedValue(0);

  useEffect(() => {
    if (!open) return;
    if (reduceMotion) {
      scrim.value = 1;
      panel.value = 1;
      glow.value = 1;
      return;
    }
    scrim.value = 0;
    panel.value = 0;
    glow.value = 0;
    scrim.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.quad) });
    panel.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) });
    glow.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
    return () => {
      cancelAnimation(scrim);
      cancelAnimation(panel);
      cancelAnimation(glow);
    };
  }, [open, reduceMotion, scrim, panel, glow]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  const panelStyle = useAnimatedStyle(() => ({
    opacity: panel.value,
    transform: [{ translateY: (1 - panel.value) * 18 }, { scale: 0.97 + panel.value * 0.03 }],
  }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: glow.value * 0.9,
    transform: [{ scale: 0.6 + glow.value * 0.4 }],
  }));

  // 그룹(이동 / 쓰기)별로 줄을 묶는다 — 위→아래 순서 그대로
  const groups: { name: string; rows: number[] }[] = [];
  ORB_QUICK_ACTIONS.forEach((a, i) => {
    const last = groups[groups.length - 1];
    if (last && last.name === a.group) last.rows.push(i);
    else groups.push({ name: a.group, rows: [i] });
  });

  return (
    <Modal visible={open} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        {/* 어둡게 깔리는 스크림 — 누르면 닫힌다 */}
        <AnimatedPressable
          style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="빠른 실행 메뉴 닫기"
        />

        {/* 오브에서 퍼지는 라임 빛 — 좌우 꽉 찬 래퍼에서 가운데 정렬(도크 정중앙과 같은 선) */}
        <Animated.View pointerEvents="none" style={[styles.glowWrap, { bottom: bottomSpace + 20 }, glowStyle]}>
          <LinearGradient
            colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.045)', 'rgba(200,255,62,0.11)']}
            locations={[0, 0.55, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.glowFill}
          />
        </Animated.View>

        {/* 5줄 메뉴 판 */}
        <Animated.View
          testID="orb-quick-menu"
          style={[
            styles.panel,
            styles.panelShadow,
            { bottom: orbMenuBottom(bottomSpace) },
            wide && { left: Math.max(16, Math.round((winW - 420) / 2)), right: Math.max(16, Math.round((winW - 420) / 2)) },
            panelStyle,
          ]}>
          {/* 맨 위 AI 검색 바 — 누르면 기존 AI 검색·음성 시트(HomeCommandSheet)가 바로 올라온다 */}
          <View style={styles.head}>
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
            <PressableScale
              onPress={onClose}
              haptic="light"
              hitSlop={8}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="빠른 실행 메뉴 닫기 X">
              <Ionicons name="close" size={18} color={colors.ink2} />
            </PressableScale>
          </View>

          {groups.map((g) => (
            <View key={g.name}>
              <View style={styles.groupHead}>
                <Text style={styles.groupLabel}>{g.name}</Text>
                <View style={styles.groupLine} />
              </View>
              {g.rows.map((i) => (
                <QuickRow
                  key={ORB_QUICK_ACTIONS[i].key}
                  index={i}
                  open={open}
                  reduceMotion={reduceMotion}
                  onPress={() => onPick(ORB_QUICK_ACTIONS[i].key)}
                />
              ))}
            </View>
          ))}
        </Animated.View>

        {/* 오브 다시 누르기 → 닫기 (메뉴가 열린 동안 같은 자리의 오브가 닫기 버튼이 된다) */}
        <OrbDockButton
          compactSv={stillCompact}
          bottomSpace={bottomSpace}
          reduceMotion={reduceMotion}
          hot
          onPress={onClose}
        />
      </View>
    </Modal>
  );
}

const makeStyles = () =>
  StyleSheet.create({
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
      paddingHorizontal: 8,
    },
    panelShadow: {
      shadowColor: '#000000',
      shadowOpacity: 0.42,
      shadowRadius: 22,
      shadowOffset: { width: 0, height: 14 },
      elevation: 18,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      height: ORB_MENU_METRICS.head,
      paddingHorizontal: 4,
      marginBottom: 2,
    },
    /** 맨 위 검색 바 — 얇은 유리 테두리 + 라임 돋보기 */
    searchPill: {
      flex: 1,
      height: ORB_MENU_METRICS.searchHeight,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 12,
      paddingRight: 6,
      borderRadius: 19,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    searchText: {
      flex: 1,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '600',
      letterSpacing: -0.2,
      color: colors.ink3,
    },
    searchGo: {
      height: 26,
      paddingHorizontal: 9,
      borderRadius: 13,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    searchGoText: {
      fontSize: 12,
      lineHeight: 15,
      fontWeight: '800',
      color: colors.limeInk,
    },
    closeBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    groupHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      height: ORB_MENU_METRICS.groupHead,
      paddingHorizontal: 8,
    },
    groupLabel: { fontSize: 11.5, lineHeight: 14, fontWeight: '800', letterSpacing: -0.1, color: colors.ink4 },
    groupLine: { flex: 1, height: 1, backgroundColor: colors.line },
    row: {
      height: ORB_MENU_METRICS.rowHeight,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      paddingHorizontal: 8,
      marginBottom: ORB_MENU_METRICS.rowGap,
      borderRadius: radius.lg,
      backgroundColor: colors.dockPanel,
    },
    rowIcon: {
      width: ORB_MENU_METRICS.rowIcon,
      height: ORB_MENU_METRICS.rowIcon,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    rowLabel: { fontSize: 15.5, lineHeight: 20, fontWeight: '800', letterSpacing: -0.3, color: colors.ink },
    rowSub: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: -0.1, color: colors.ink3, marginTop: 1 },
  });
