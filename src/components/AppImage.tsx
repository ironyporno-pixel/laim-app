import React from 'react';
import { Image, type ImageProps } from 'expo-image';
import type { StyleProp, ImageStyle } from 'react-native';

import {
  recyclingKeyFor,
  resolveImageUri,
  resolveTier,
  type ImageInput,
  type ImageTier,
} from '@/utils/imageUrl';

/**
 * 앱 공용 사진 컴포넌트 — expo-image 를 감싸 "작게 보이는 사진은 자동으로 썸네일" 규칙을 한 곳에 모은다.
 *
 *  · 티어 자동 분기: tier 지정 > sizeHint(긴 변 pt) > style 의 width·height 숫자
 *      ≤96px → avatar(200px) · ≤220px → thumb(400px) · 그 이상 → full(원본/1280px)
 *  · 원하는 티어의 썸네일 주소가 없으면(지금 data URL · 기존 서버/샘플 주소) 원본으로 안전하게 폴백
 *  · cachePolicy="memory-disk"(메모리+디스크 캐시) · recyclingKey(목록 재활용 시 깜빡임 방지) 를 항상 적용
 *  · transition·contentFit 기본값도 여기서 맞춘다 (개별 화면에서 필요한 값만 덮어쓰기)
 */
export interface AppImageProps
  extends Omit<ImageProps, 'source' | 'style' | 'cachePolicy' | 'recyclingKey' | 'contentFit' | 'transition'> {
  /** 사진 — 주소 문자열 · require() 에셋 번호 · { uri, thumb?, avatar? } 변형 묶음 */
  source: ImageInput | ImageProps['source'];
  /** 표시 크기(긴 변 pt) — 넘기면 자동으로 티어를 고른다 */
  sizeHint?: number;
  /** 티어 직접 지정 — 자동 분기보다 우선한다 */
  tier?: ImageTier;
  style?: StyleProp<ImageStyle>;
  cachePolicy?: ImageProps['cachePolicy'];
  recyclingKey?: string | null;
  transition?: ImageProps['transition'];
  contentFit?: ImageProps['contentFit'];
}

export function AppImage({
  source,
  sizeHint,
  tier,
  style,
  cachePolicy = 'memory-disk',
  recyclingKey,
  transition = 120,
  contentFit = 'cover',
  ...rest
}: AppImageProps) {
  const resolvedTier = resolveTier({ tier, sizeHint, style });
  const picked = resolveImageUri(source as ImageInput, resolvedTier);
  if (picked == null) return null;
  const expoSource = typeof picked === 'number' ? picked : { uri: picked };
  const key = recyclingKey === undefined ? recyclingKeyFor(picked) : recyclingKey;
  return (
    <Image
      {...rest}
      source={expoSource}
      style={style}
      contentFit={contentFit}
      transition={transition}
      cachePolicy={cachePolicy}
      recyclingKey={key}
    />
  );
}
