import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppImage } from './AppImage';
import { colors, themedStyles } from '@/theme/tokens';

/** 이름 첫 글자 아바타 — 사진이 있으면 AppImage 가 avatar 티어(200px 썸네일 · memory-disk 캐시 · recyclingKey)로 그린다 */
export function Avatar({
  initial,
  size = 44,
  highlight,
  uri,
}: {
  initial: string;
  size?: number;
  highlight?: boolean;
  uri?: string | null;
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
          borderColor: highlight ? colors.cardAccent : colors.cardBorder,
        },
      ]}>
      {uri ? (
        <AppImage
          source={uri}
          tier="avatar"
          sizeHint={size}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          contentFit="cover"
        />
      ) : (
        <Text style={[styles.text, { fontSize: Math.round(size * 0.42), color: highlight ? colors.limeInk : colors.ink }]}>
          {initial}
        </Text>
      )}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
  text: {
    fontWeight: '700',
  },
}));
