import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Platform, StyleSheet, Text } from 'react-native';

import { PressableScale } from './PressableScale';
import { colors, radius, shadow } from '@/theme/tokens';

/** 우하단 ＋ 등록 플로팅 버튼 — 탭 바 위에 뜨고, 카드/목록은 아래 여백을 비워 둔다 */
export function RegisterFab() {
  const router = useRouter();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel="구인 등록"
      onPress={() => {
        if (Platform.OS !== 'web') {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }
        router.push('/register');
      }}
      style={styles.fab}>
      <Ionicons name="add" size={22} color={colors.onLime} />
      <Text style={styles.fabText}>등록</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    height: 52,
    paddingLeft: 12,
    paddingRight: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    ...shadow,
    shadowOpacity: 0.32,
    shadowRadius: 16,
  },
  fabText: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '700',
    color: colors.onLime,
    letterSpacing: -0.2,
  },
});
