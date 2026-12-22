import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme/tokens';

/** 이름 첫 글자 아바타 */
export function Avatar({
  initial,
  size = 44,
  highlight,
}: {
  initial: string;
  size?: number;
  highlight?: boolean;
}) {
  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: highlight ? colors.limeDim : colors.surface3,
          borderColor: highlight ? colors.limeLine : colors.line,
        },
      ]}>
      <Text style={[styles.text, { fontSize: Math.round(size * 0.42), color: highlight ? colors.lime : colors.ink }]}>
        {initial}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  text: {
    fontWeight: '700',
  },
});
