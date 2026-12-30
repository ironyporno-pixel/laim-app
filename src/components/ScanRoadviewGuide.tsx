import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { SCAN_ROADVIEW_COPY, formatRecentWalkTag } from '@/domain/scanDevice';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';

/**
 * 3D 스캔 미지원 기기(아이폰 일반 모델 · 안드로이드 · 판단 실패)에서 보여 주는 「360° 로드뷰 안내」 화면.
 *
 *  · LiDAR 가 없어 3D 실측 스캔(방 스캔)이 안 되는 휴대폰에는 3D 스캔 버튼 대신
 *    걷기 스캔으로 360° 로드뷰(자동 로드뷰)를 만드는 길을 크게 안내한다.
 *  · 주 버튼 하나로 이어진다 —
 *      최근 걷기 스캔이 있으면  →  「최근 걷기 스캔으로 로드뷰 만들기」 (자동 로드뷰)
 *      없으면(걷기 스캔 가능)   →  「걷기 스캔으로 로드뷰 만들기」 (걷기 스캔 시작)
 *      걷기 스캔을 못 하는 기기 →  「360° 로드뷰 투어 열기」
 *  · 글씨는 크고 쉽게, 개발 용어 없이 — 「LiDAR」 한 줄만 어느 휴대폰에서 3D 스캔이 되는지 알려 준다.
 */
export type ScanRecentWalk = {
  savedAt: number;
  frames: number;
};

export function ScanRoadviewGuide({
  recentWalk,
  walkAvailable,
  onWalkScan,
  onMakeRoadview,
  onOpenTours,
}: {
  /** 최근 걷기 스캔(24시간 안 · 프레임 남아 있음) — 있으면 주 버튼이 바로 자동 로드뷰로 이어진다 */
  recentWalk: ScanRecentWalk | null;
  /** 이 화면에서 걷기 스캔을 할 수 있는지 (iOS · LaimWalk 네이티브 모듈) */
  walkAvailable: boolean;
  onWalkScan: () => void;
  onMakeRoadview: () => void;
  onOpenTours: () => void;
}) {
  useThemeVersion();
  const recentTag = recentWalk ? formatRecentWalkTag(recentWalk.savedAt, recentWalk.frames) : null;

  const primary = walkAvailable
    ? recentWalk
      ? { icon: 'footsteps-outline' as const, label: SCAN_ROADVIEW_COPY.ctaRecent, onPress: onMakeRoadview }
      : { icon: 'walk-outline' as const, label: SCAN_ROADVIEW_COPY.cta, onPress: onWalkScan }
    : { icon: 'map-outline' as const, label: SCAN_ROADVIEW_COPY.ctaTours, onPress: onOpenTours };

  return (
    <View style={{ gap: sp.md }}>
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.iconWrap}>
            <Ionicons name="phone-portrait-outline" size={24} color={colors.limeInk} />
          </View>
          <Text style={styles.eyebrow}>{SCAN_ROADVIEW_COPY.eyebrow}</Text>
        </View>

        <Text style={styles.title} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">
          {SCAN_ROADVIEW_COPY.title}
        </Text>
        <Text style={styles.lead} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">
          {SCAN_ROADVIEW_COPY.lead}
        </Text>

        {recentTag ? (
          <View style={styles.recentPill}>
            <Ionicons name="time-outline" size={15} color={colors.limeInk} />
            <Text style={styles.recentText} numberOfLines={1}>
              {recentTag}
            </Text>
          </View>
        ) : null}

        <PressableScale
          onPress={primary.onPress}
          style={styles.primaryBtn}
          haptic="medium"
          accessibilityRole="button"
          accessibilityLabel={primary.label}
        >
          <Ionicons name={primary.icon} size={20} color={colors.onLime} />
          <Text style={styles.primaryText}>{primary.label}</Text>
        </PressableScale>

        {walkAvailable && recentWalk ? (
          <PressableScale
            onPress={onWalkScan}
            style={styles.ghostBtn}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel={SCAN_ROADVIEW_COPY.walkAgain}
          >
            <Ionicons name="walk-outline" size={17} color={colors.limeInk} />
            <Text style={styles.ghostText}>{SCAN_ROADVIEW_COPY.walkAgain}</Text>
          </PressableScale>
        ) : null}

        <View style={styles.noteRow}>
          <Ionicons name="information-circle-outline" size={15} color={colors.ink3} />
          <Text style={styles.noteText}>{SCAN_ROADVIEW_COPY.lidarNote}</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{SCAN_ROADVIEW_COPY.stepsTitle}</Text>
        {SCAN_ROADVIEW_COPY.steps.map((step, i) => (
          <View key={step} style={styles.stepRow}>
            <View style={styles.stepDot}>
              <Text style={styles.stepDotText}>{i + 1}</Text>
            </View>
            <Text style={styles.stepText} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">
              {step}
            </Text>
          </View>
        ))}
        {walkAvailable && recentWalk ? (
          <PressableScale
            onPress={onOpenTours}
            style={styles.linkBtn}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel={SCAN_ROADVIEW_COPY.tourLink}
          >
            <Text style={styles.linkText}>{SCAN_ROADVIEW_COPY.tourLink}</Text>
            <Ionicons name="chevron-forward" size={15} color={colors.limeInk} />
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    hero: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.limeLine,
      padding: sp.lg,
    },
    heroTop: { flexDirection: 'row', alignItems: 'center', gap: sp.sm, marginBottom: sp.sm },
    iconWrap: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    eyebrow: { ...type.chip, fontSize: 13, color: colors.limeInk, letterSpacing: 0.2 },
    title: {
      fontSize: 22,
      lineHeight: 30,
      fontWeight: '800',
      letterSpacing: -0.4,
      color: colors.ink,
    },
    lead: {
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '600',
      color: colors.ink2,
      marginTop: 6,
    },
    recentPill: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      marginTop: sp.md,
      paddingHorizontal: 12,
      minHeight: 32,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    recentText: { ...type.chip, fontSize: 13, color: colors.limeInk },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 54,
      marginTop: sp.lg,
      paddingHorizontal: 16,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    primaryText: { fontSize: 17, fontWeight: '800', color: colors.onLime },
    ghostBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 46,
      marginTop: sp.sm,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    ghostText: { fontSize: 15.5, fontWeight: '700', color: colors.limeInk },
    noteRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: sp.md },
    noteText: { flex: 1, ...type.small, fontSize: 13, lineHeight: 18, color: colors.ink3 },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.lg,
      gap: sp.sm,
    },
    cardTitle: { ...type.cardTitle, marginBottom: 2 },
    stepRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    stepDot: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepDotText: { fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
    stepText: { flex: 1, fontSize: 15.5, lineHeight: 22, fontWeight: '600', color: colors.ink2 },
    linkBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 2,
      marginTop: sp.sm,
      paddingVertical: 6,
    },
    linkText: { fontSize: 14.5, fontWeight: '700', color: colors.limeInk },
  }),
);
