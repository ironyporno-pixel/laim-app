import type { ImageProps } from 'expo-image';

type ExpoImageSource = NonNullable<ImageProps['source']>;

/**
 * 홈 화면 기본 일러스트 (로컬 번들 — 네트워크 없이 0ms 로딩)
 * 다크 차콜 + 라임 라인 아트로 통일한 라임 자체 일러스트다.
 * 관리자 콘솔에서 이미지 주소(toolImages[key] · heroBanner.imageUrl)를 넣으면 그 원격 이미지가 우선한다.
 */
export const HOME_HERO_IMAGE: ExpoImageSource = require('@/assets/home/hero-site.jpg');

/** 도구 키별 기본 일러스트 — 없으면 도구 아이콘 원형 배지로 폴백한다 */
export const HOME_TOOL_IMAGES: Record<string, ExpoImageSource> = {
  pay: require('@/assets/home/tool-pay.jpg'),
  scan: require('@/assets/home/tool-scan.jpg'),
  calc: require('@/assets/home/tool-calc.jpg'),
  mapping: require('@/assets/home/tool-mapping.jpg'),
  unit: require('@/assets/home/tool-unit.jpg'),
  tile: require('@/assets/home/tool-tile.jpg'),
  stair: require('@/assets/home/tool-stair.jpg'),
};

/** 히어로 배경 소스 — 원격 이미지(이미 https 검증됨)가 있으면 우선, 없으면 로컬 일러스트 */
export function heroImageSource(imageUrl: string): ExpoImageSource {
  return imageUrl ? { uri: imageUrl } : HOME_HERO_IMAGE;
}

/** 도구 카드 이미지 소스 — 원격 주소가 있으면 우선, 없으면 로컬 기본 일러스트, 그것도 없으면 null */
export function toolImageSource(key: string, toolImages: Record<string, string>): ExpoImageSource | null {
  const remote = toolImages[key];
  if (remote) return { uri: remote };
  return HOME_TOOL_IMAGES[key] ?? null;
}
