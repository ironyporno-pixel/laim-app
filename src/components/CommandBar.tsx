import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { GLASS } from '@/theme/spatial';

/**
 * 떠 있는 유리 커맨드 캡슐 바 (2026-12-28 6탭 디자인 패키지)
 * · 왼쪽: 라임 반짝이 + '무엇이든 말하거나 검색...' — 누르면 검색 · 빠른 명령 시트가 열린다
 * · 오른쪽: 라임 필 [스캔] — 누르면 바로 3D 스캔(도구 탭의 3D 스캔)으로 이동
 * · 투명도 55~65% 의 다크 에메랄드 유리(rgba(10,18,13,0.60)) + 1px 라임 림 글로우
 * · 홈 화면 위에 absolute 로 떠서 스크롤해도 항상 손 닿는 곳에 있다
 */
export function CommandBar({
  onOpenSearch,
  onPressScan,
}: {
  onOpenSearch: () => void;
  onPressScan: () => void;
}) {
  return (
    <View style={styles.shadowWrap}>
      <View style={styles.bar}>
        <LinearGradient
          colors={GLASS.sheen}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <LinearGradient
          colors={GLASS.rim}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.rim}
          pointerEvents="none"
        />
        <PressableScale
          onPress={onOpenSearch}
          haptic="light"
          pressedScale={0.985}
          style={styles.searchArea}
          accessibilityRole="button"
          accessibilityLabel="무엇이든 말하거나 검색하기">
          <Ionicons name="sparkles" size={18} color={GLASS.lime} />
          <Text style={styles.placeholder} numberOfLines={1}>
            무엇이든 말하거나 검색...
          </Text>
        </PressableScale>
        <PressableScale
          onPress={onPressScan}
          haptic="medium"
          pressedScale={0.95}
          style={styles.scanBtn}
          accessibilityRole="button"
          accessibilityLabel="3D 스캔 시작하기">
          <Ionicons name="scan-outline" size={18} color={GLASS.onLime} />
          <Text style={styles.scanText}>스캔</Text>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadowWrap: {
    borderRadius: 29,
    shadowColor: GLASS.lime,
    shadowOpacity: 0.28,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  bar: {
    height: 58,
    borderRadius: 29,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 17,
    paddingRight: 7,
    // 투명도 55~65% — 2026-12-28 디자인 패키지 (기존 0.86 → 0.60)
    backgroundColor: 'rgba(10,18,13,0.60)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.42)',
    overflow: 'hidden',
  },
  rim: {
    position: 'absolute',
    top: 0,
    left: 18,
    right: 18,
    height: 1.5,
  },
  searchArea: {
    flex: 1,
    minWidth: 0,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
  },
  placeholder: {
    flex: 1,
    marginLeft: 9,
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: 'rgba(255,255,255,0.62)',
  },
  scanBtn: {
    height: 44,
    paddingLeft: 12,
    paddingRight: 15,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: GLASS.lime,
  },
  scanText: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '900',
    letterSpacing: -0.2,
    color: GLASS.onLime,
  },
});

export default CommandBar;
