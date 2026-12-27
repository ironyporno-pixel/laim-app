import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { SPATIAL } from '@/theme/spatial';

/**
 * 떠 있는 유리 커맨드 캡슐 바
 * · 왼쪽: 라임 반짝이 + '무엇이든 말하거나 검색...' — 누르면 검색 · 빠른 명령 시트가 열린다
 * · 오른쪽: 라임 필 [스캔] — 누르면 바로 3D 스캔(도구 탭의 3D 스캔)으로 이동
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
          colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <PressableScale
          onPress={onOpenSearch}
          haptic="light"
          pressedScale={0.985}
          style={styles.searchArea}
          accessibilityRole="button"
          accessibilityLabel="무엇이든 말하거나 검색하기">
          <Ionicons name="sparkles" size={18} color={SPATIAL.lime} />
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
          <Ionicons name="scan-outline" size={18} color={SPATIAL.onLime} />
          <Text style={styles.scanText}>스캔</Text>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadowWrap: {
    borderRadius: 29,
    shadowColor: SPATIAL.lime,
    shadowOpacity: 0.26,
    shadowRadius: 18,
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
    backgroundColor: 'rgba(15,19,17,0.94)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.22)',
    overflow: 'hidden',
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
    color: 'rgba(255,255,255,0.56)',
  },
  scanBtn: {
    height: 44,
    paddingLeft: 12,
    paddingRight: 15,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: SPATIAL.lime,
  },
  scanText: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '900',
    letterSpacing: -0.2,
    color: SPATIAL.onLime,
  },
});

export default CommandBar;
