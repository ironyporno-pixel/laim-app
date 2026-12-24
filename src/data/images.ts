import type { ImageProps } from 'expo-image';
import type { JobImageKey } from '@/domain/types';

type ExpoImageSource = NonNullable<ImageProps['source']>;

/** 현장 사진 에셋 맵 (projects/laim-web/img → assets/jobs) */
export const JOB_IMAGES: Record<JobImageKey, ExpoImageSource> = {
  'sub-mok-kitchen': require('@/assets/jobs/sub-mok-kitchen.jpg'),
  'sub-mok-ceiling': require('@/assets/jobs/sub-mok-ceiling.jpg'),
  'sub-mok-door': require('@/assets/jobs/sub-mok-door.jpg'),
  'sub-mok-floor': require('@/assets/jobs/sub-mok-floor.jpg'),
  'sub-elec-light': require('@/assets/jobs/sub-elec-light.jpg'),
  'sub-elec-panel': require('@/assets/jobs/sub-elec-panel.jpg'),
  'sub-tile-bath': require('@/assets/jobs/sub-tile-bath.jpg'),
  'sub-tile-kitchen': require('@/assets/jobs/sub-tile-kitchen.jpg'),
  'sub-paper-silk': require('@/assets/jobs/sub-paper-silk.jpg'),
  'sub-paper-hapji': require('@/assets/jobs/sub-paper-hapji.jpg'),
  'sub-plumb-faucet': require('@/assets/jobs/sub-plumb-faucet.jpg'),
  'sub-plumb-leak': require('@/assets/jobs/sub-plumb-leak.jpg'),
  'sub-demo-full': require('@/assets/jobs/sub-demo-full.jpg'),
  'sub-demo-waste': require('@/assets/jobs/sub-demo-waste.jpg'),
  'sub-film-door': require('@/assets/jobs/sub-film-door.jpg'),
  'sub-film-kitchen': require('@/assets/jobs/sub-film-kitchen.jpg'),
};

export const HERO_IMAGE: ExpoImageSource = require('@/assets/hero/hero-laim.jpg');
/** 화이트(아이보리) 스킨용 시공 일러스트 — 미색 바탕에 선화 + 연두 포인트 */
export const HERO_IMAGE_IVORY: ExpoImageSource = require('@/assets/hero/hero-laim-ivory.jpg');
