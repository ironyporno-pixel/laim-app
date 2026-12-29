import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, type, themedStyles } from '@/theme/tokens';

/** 현장 정보 분류 칩 (예: 교육 · 자격 · 소식) — 홈 · /info 목록 · 읽기 시트가 함께 쓴다 */
export function CategoryPill({ label }: { label: string }) {
  return (
    <View style={styles.pill}>
      <Text style={styles.pillText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    pill: {
      height: 24,
      paddingHorizontal: 8,
      borderRadius: 7,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    pillText: { ...type.chip, fontSize: 12.5, color: colors.limeInk },
  }),
);
