/**
 * WalkSplatOverlay — 백그라운드 3D 생성 완료 배너 + 전역 3D 뷰어 (빌드 23 OTA · 2026-12-27)
 *
 *  · 앱 어디에 있어도(root _layout 에서 마운트) 3D 생성이 완성되면 위쪽에 가벼운 완료 배너를 띄운다.
 *      `3D 스캔이 완성돼 아래쪽에 저장됐어요`  [보기]  [닫기]
 *    — 3D 스캔 모달이 열려 있으면 매니저가 배너를 띄우지 않는다(모달 안에서 안내).
 *  · [보기] 를 누르면 그 자리에서 SplatViewerModal(전체화면 WebView 뷰어)을 연다.
 *  · 자동으로 닫히는 시간은 WALK_SPLAT_BANNER_MS (20초).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { WALK_SPLAT_DONE_BANNER_TEXT, type ViewerDim } from '@/domain/walkScan';
import { useWalkSplat } from '@/store/WalkSplatStore';
import { colors, radius, shadow, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

type SplatViewerComponent = React.ComponentType<{
  visible: boolean;
  jobId: string | null;
  dims?: ViewerDim[];
  onClose: () => void;
  onGoCalc?: () => void;
}>;

/** SplatViewerModal 은 react-native-webview 를 쓰므로 iOS·안드로이드 바이너리에서만 불러온다 */
function loadSplatViewerModal(): SplatViewerComponent | null {
  if (Platform.OS === 'web') return null;
  try {
    const mod = require('@/components/SplatViewerModal') as typeof import('@/components/SplatViewerModal');
    return mod?.SplatViewerModal ?? null;
  } catch {
    return null;
  }
}

export function WalkSplatOverlay() {
  useThemeVersion();
  const insets = useSafeAreaInsets();
  const { banner, viewer, dismissBanner, openResultViewer, closeViewer, goCalcFromViewer, hasCalcHandler } =
    useWalkSplat();
  const Viewer = useMemo(() => loadSplatViewerModal(), []);
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!banner) return;
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [banner, anim]);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] });

  return (
    <>
      {banner ? (
        <View pointerEvents="box-none" style={[styles.bannerWrap, { top: insets.top + 8 }]}>
          <Animated.View style={[styles.bannerCard, { opacity: anim, transform: [{ translateY }] }]}>
            <View style={styles.bannerIcon}>
              <Ionicons name="cube" size={18} color={colors.onLime} />
            </View>
            <Text style={styles.bannerText} numberOfLines={2}>
              {WALK_SPLAT_DONE_BANNER_TEXT}
            </Text>
            <PressableScale
              onPress={() => openResultViewer(banner)}
              style={styles.viewBtn}
              haptic="medium"
              accessibilityRole="button"
              accessibilityLabel="3D 스캔 보기"
            >
              <Text style={styles.viewBtnText}>보기</Text>
            </PressableScale>
            <PressableScale
              onPress={dismissBanner}
              style={styles.closeBtn}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="닫기"
            >
              <Ionicons name="close" size={20} color={colors.ink2} />
            </PressableScale>
          </Animated.View>
        </View>
      ) : null}

      {viewer && Viewer ? (
        <Viewer
          visible
          jobId={viewer.jobId}
          dims={viewer.dims}
          onClose={closeViewer}
          onGoCalc={hasCalcHandler ? goCalcFromViewer : undefined}
        />
      ) : null}
    </>
  );
}

export default WalkSplatOverlay;

const styles = themedStyles(() =>
  StyleSheet.create({
    bannerWrap: { position: 'absolute', left: sp.md, right: sp.md, alignItems: 'center', zIndex: 50 },
    bannerCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      alignSelf: 'stretch',
      paddingVertical: 10,
      paddingLeft: 12,
      paddingRight: 6,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.limeLine,
      ...shadow,
    },
    bannerIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    bannerText: { flex: 1, minWidth: 0, fontSize: 14.5, lineHeight: 19, fontWeight: '800', color: colors.ink },
    viewBtn: {
      minHeight: 38,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    viewBtnText: { fontSize: 14.5, fontWeight: '800', color: colors.onLime },
    closeBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  }),
);
