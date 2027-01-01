import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ImageStyle, type ViewStyle } from 'react-native';

import { shopImageUrl } from '@/domain/shopCatalog';
import { colors, useThemedStyles } from '@/theme/tokens';

/**
 * 자재 편집샵 상품 사진 (2027-01-02)
 *  · API 가 내려주는 상대 경로(`/shop/img/...`)를 https://laim.co.kr 기준 절대 주소로 바꿔 expo-image 로 그린다.
 *  · 주소가 비었거나 사진이 없으면 같은 크기의 조용한 자리(회색 유리)에 이미지 아이콘을 둔다.
 *  · 스킨이 바뀌면 자리 색·아이콘 색도 함께 바뀐다.
 */
export function ShopPhoto({
  path,
  style,
  recyclingKey,
  fit = 'cover',
}: {
  path: string;
  style?: StyleProp<ImageStyle>;
  recyclingKey?: string;
  fit?: 'cover' | 'contain';
}) {
  const styles = useThemedStyles(makeStyles);
  const uri = shopImageUrl(path);
  if (!uri) {
    return (
      <View style={[styles.fallback, style as StyleProp<ViewStyle>]}>
        <Ionicons name="image-outline" size={22} color={colors.ink4} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={style}
      contentFit={fit}
      transition={180}
      cachePolicy="memory-disk"
      recyclingKey={recyclingKey}
      accessibilityIgnoresInvertColors
    />
  );
}

const makeStyles = () =>
  StyleSheet.create({
    fallback: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface2,
    },
  });
