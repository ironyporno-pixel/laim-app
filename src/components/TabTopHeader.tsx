import React, { useCallback, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { HeaderRightActions } from './HeaderRightActions';
import { LightGlassFill } from './LightGlass';
import { LocationSheet } from './LocationSheet';
import { PressableScale } from './PressableScale';
import { useLayout } from '@/hooks/useLayout';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { getDong, useApp } from '@/store/AppStore';
import { SPATIAL } from '@/theme/spatial';
import { colors, getThemeSkin, isLightSkin, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 탭 상단 헤더 색 — white-lime 에서는 미색 바탕 위에 읽히는 흑갈색 워드마크·진한 라임 포인트·밝은 유리 칩,
 * 어두운 스킨(black-lime · laser)에서는 기존 그대로(흰 워드마크·라임 점·어두운 유리 칩)
 */
function topHeaderTone() {
  if (getThemeSkin() === 'white-lime') {
    return {
      ink: colors.ink,
      accent: colors.limeInk,
      chevron: colors.ink3,
      pillBg: 'rgba(255,255,255,0.72)',
      pillBorder: colors.line2,
      bell: colors.ink,
      dotShadow: 'rgba(46,56,65,0.25)',
    };
  }
  return {
    ink: '#FFFFFF',
    accent: SPATIAL.lime,
    chevron: 'rgba(255,255,255,0.62)',
    pillBg: 'rgba(255,255,255,0.07)',
    pillBorder: 'rgba(255,255,255,0.11)',
    bell: SPATIAL.text,
    dotShadow: SPATIAL.lime,
  };
}

/** 상단 헤더 바 높이(상태바 제외) — 홈 헤더와 같은 54 */
export const TAB_HEADER_BAR = 54;

/** 헤더 전체 높이 (상태바 포함) */
export function tabTopHeaderHeight(topInset: number): number {
  return topInset + TAB_HEADER_BAR;
}

/**
 * 탭 화면 ScrollView contentContainerStyle.paddingTop 에 넣는 값.
 * 탭 화면은 SafeAreaView edges=['top'] 안이라 상태바만큼은 이미 비어 있고, 그 아래 헤더 바(54) + 여유(gap)만큼 내린다.
 */
export function tabTopHeaderContentPadTop(gap = 8): number {
  return TAB_HEADER_BAR + gap;
}

/**
 * 탭 화면 고정 상단 헤더 (2026-12-28 대표님 지시 — 홈처럼 LAIM 워드마크·알림 종·마이 아이콘을 위에 고정)
 *
 *  · 홈 헤더와 같은 모양: 왼쪽 `라임` + 호흡하는 라임 점 + 동네 칩(잠실동 ▾ · 누르면 LocationSheet),
 *    오른쪽 알림 종만 (마이는 하단 도크로 이동 — 2026-12-28 확정 B안)
 *  · position:absolute 로 스크롤과 무관하게 고정. backdrop 이면 헤더 바탕을 화면 배경색(colors.bg)으로 덮어
 *    스크롤 콘텐츠가 글자·아이콘 뒤로 비치지 않는다.
 *  · showLocation=false 이면 동네 칩을 숨긴다 (마이 탭)
 */
export function TabTopHeader({
  topInset,
  brand = true,
  showProfile = true,
  showLocation = true,
  backdrop = false,
  inPane = false,
}: {
  topInset: number;
  brand?: boolean;
  showProfile?: boolean;
  showLocation?: boolean;
  backdrop?: boolean;
  /** 태블릿 채팅 2단의 왼쪽 목록 판 안 — 레일 오프셋 없이 판 폭에 맞춘다 */
  inPane?: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const layout = useLayout();
  // useApp 이 스킨 변경을 구독한다(useThemeVersion) — 스킨이 바뀌면 헤더 색도 바로 따라간다
  const { state } = useApp();
  const dong = getDong(state);
  const [locOpen, setLocOpen] = useState(false);
  // 2027-01-02 C안 — 라이트 동네 알약은 진한 유리(.66→.50) + 1px 흰 테두리(.80)
  const lightPill = isLightSkin(useThemeVersion());
  const tone = topHeaderTone();

  return (
    <>
      <View
        style={[
          styles.header,
          backdrop && styles.headerBackdrop,
          // 넓은 화면: 왼쪽 레일 아래에서 시작해 화면 여백(layout.gutter)에 맞춘다
          layout.navWidth > 0 && !inPane ? { left: layout.navWidth } : null,
          { paddingLeft: inPane ? 16 : layout.gutter, paddingRight: inPane ? 16 : layout.gutter },
          { paddingTop: topInset + 2, height: tabTopHeaderHeight(topInset) },
        ]}
        pointerEvents="box-none">
        {brand ? (
          <View style={styles.brandRow} pointerEvents="none">
            <Text style={styles.brandLaim}>라임</Text>
            <BrandDot animate={!reduceMotion} />
          </View>
        ) : null}
        {showLocation ? (
          <PressableScale
            onPress={() => setLocOpen(true)}
            haptic="selection"
            pressedScale={0.95}
            style={[styles.locPill, lightPill && styles.locPillLight]}
            accessibilityRole="button"
            accessibilityLabel={`${dong.name}, 위치 변경`}>
            {lightPill ? <LightGlassFill pill radius={16} /> : null}
            <Ionicons name="location-sharp" size={12} color={tone.accent} />
            <Text style={styles.locName} numberOfLines={1}>
              {dong.name}
            </Text>
            <Ionicons name="chevron-down" size={13} color={tone.chevron} />
          </PressableScale>
        ) : null}
        <View style={{ flex: 1 }} />
        {/* 알림 종 — 사람(프로필) 아이콘은 마이가 도크로 내려가면서 제거 */}
        <HeaderRightActions color={tone.bell} />
      </View>

      {/* 홈 헤더와 같은 위치 변경 시트 — 헤더의 동네 칩을 누르면 연다 */}
      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />
    </>
  );
}

/* ───────────── LAIM 워드마크 옆 라임 점 (숨쉬듯 깜빡임 — 홈 BrandDot 과 같다) ───────────── */

function BrandDot({ animate }: { animate: boolean }) {
  const opacity = useRef(new Animated.Value(1)).current;

  useFocusEffect(
    useCallback(() => {
      if (!animate) {
        opacity.setValue(1);
        return;
      }
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(opacity, {
            toValue: 0.35,
            duration: 800,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 1,
            duration: 800,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();
      return () => {
        loop.stop();
        opacity.setValue(1);
      };
    }, [animate, opacity]),
  );

  return <Animated.View pointerEvents="none" style={[styles.brandDot, { opacity }]} />;
}

const styles = themedStyles(() => {
  const tone = topHeaderTone();
  return StyleSheet.create({
    header: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      zIndex: 20,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      gap: 10,
    },
    /** 스크롤 콘텐츠가 헤더 뒤로 지나갈 때 가려 주는 단색 바탕 (화면 배경과 같은 colors.bg) */
    headerBackdrop: {
      backgroundColor: colors.bg,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      marginRight: 2,
    },
    brandLaim: {
      fontSize: 24,
      lineHeight: 30,
      fontWeight: '900',
      letterSpacing: -0.6,
      color: tone.ink,
    },
    brandDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      marginLeft: 3,
      marginTop: 1,
      backgroundColor: tone.accent,
      shadowColor: tone.dotShadow,
      shadowOpacity: 0.9,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
      elevation: 6,
    },
    /** 홈 헤더 locPill 과 같은 모양·크기·색·간격 (home.tsx styles.locPill 복제) — 스킨 대응 색 */
    locPill: {
      height: 32,
      maxWidth: 112,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingLeft: 10,
      paddingRight: 8,
      borderRadius: 16,
      backgroundColor: tone.pillBg,
      borderWidth: 1,
      borderColor: tone.pillBorder,
    },
    locPillLight: {
      backgroundColor: 'transparent',
      borderColor: 'rgba(255,255,255,0.80)',
      boxShadow: '0px 6px 18px rgba(60,80,100,0.11), 0px 1px 3px rgba(60,80,100,0.06)',
    },
    locName: {
      fontSize: 13.5,
      lineHeight: 18,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: tone.ink,
      flexShrink: 1,
    },
  });
});
