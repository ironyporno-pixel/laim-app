import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { NotificationBell } from './NotificationBell';
import { PressableScale } from './PressableScale';
import { SPATIAL } from '@/theme/spatial';
import { colors, themedStyles } from '@/theme/tokens';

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
 *  · 홈 헤더와 같은 모양: 왼쪽 `LAIM` + 호흡하는 라임 점, 오른쪽 알림 종 + 맨 아이콘 마이(person-outline)
 *  · position:absolute 로 스크롤과 무관하게 고정. backdrop 이면 헤더 바탕을 화면 배경색(colors.bg)으로 덮어
 *    스크롤 콘텐츠가 글자·아이콘 뒤로 비치지 않는다.
 *  · 마이 탭은 brand·showProfile 없이 종만(또는 showProfile=false)
 */
export function TabTopHeader({
  topInset,
  brand = true,
  showProfile = true,
  backdrop = false,
}: {
  topInset: number;
  brand?: boolean;
  showProfile?: boolean;
  backdrop?: boolean;
}) {
  const router = useRouter();
  const reduceMotion = useReduceMotion();

  return (
    <View
      style={[
        styles.header,
        backdrop && styles.headerBackdrop,
        { paddingTop: topInset + 2, height: tabTopHeaderHeight(topInset) },
      ]}
      pointerEvents="box-none">
      {brand ? (
        <View style={styles.brandRow} pointerEvents="none">
          <Text style={styles.brandLaim}>라임</Text>
          <BrandDot animate={!reduceMotion} />
        </View>
      ) : null}
      <View style={{ flex: 1 }} />
      {/* 알림 종이 왼쪽 · 마이(프로필)가 맨 오른쪽 끝 — 홈 헤더와 같은 크기·색 (원형 유리 없이 맨 아이콘) */}
      <NotificationBell size={40} color={SPATIAL.text} />
      {showProfile ? (
        <PressableScale
          onPress={() => router.navigate({ pathname: '/(tabs)/my' } as never)}
          haptic="selection"
          pressedScale={0.94}
          style={styles.profileBtn}
          accessibilityRole="button"
          accessibilityLabel="마이">
          <Ionicons name="person-outline" size={23} color={SPATIAL.text} />
        </PressableScale>
      ) : null}
    </View>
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

/** 기기 '동작 줄이기' 설정을 존중한다 (설정이 바뀌면 즉시 따라간다) */
function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setReduce(!!v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => setReduce(!!v));
    return () => {
      alive = false;
      try {
        sub?.remove?.();
      } catch {
        /* 구버전 RN 대비 */
      }
    };
  }, []);
  return reduce;
}

const styles = themedStyles(() =>
  StyleSheet.create({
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
      color: '#FFFFFF',
    },
    brandDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      marginLeft: 3,
      marginTop: 1,
      backgroundColor: SPATIAL.lime,
      shadowColor: SPATIAL.lime,
      shadowOpacity: 0.9,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 0 },
      elevation: 6,
    },
    profileBtn: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 2,
    },
  }),
);
