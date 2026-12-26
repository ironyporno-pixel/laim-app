import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { apiGetHomeConfig } from '@/api/client';
import {
  DEFAULT_HOME_SECTIONS,
  HOME_SECTION_MAX_COUNT,
  HOME_SECTION_MIN_COUNT,
  normalizeHomeConfig,
  normalizeHomeSections,
  type HomeConfig,
  type HomeSectionConfig,
  type HomeSectionKey,
} from '@/domain/homeConfig';

export {
  DEFAULT_HOME_SECTIONS,
  HOME_SECTION_MAX_COUNT,
  HOME_SECTION_MIN_COUNT,
  normalizeHomeSections,
};
export type { HomeSectionConfig, HomeSectionKey };

export interface HomeConfigState {
  /** 화면에 그릴 순서대로 정리된 홈 섹션 설정 (첫 렌더부터 기본값) */
  sections: HomeSectionConfig[];
  /** 모션 · 히어로 배너 · 메뉴 비주얼 · 도구 이미지까지 포함한 전체 홈 구성 (첫 렌더부터 기본값) */
  config: HomeConfig;
  /** 서버 설정을 다시 받아 온다 — focus · 당겨서 새로고침에서 부른다 */
  reload: () => Promise<void>;
}

/**
 * 홈 대시보드 원격 구성(/api/home-config).
 * · 첫 화면은 기본값(기본 배치 · 모션 ON · 기본 히어로 배너 · 라임 글로우)으로 바로 그리고,
 *   서버 설정이 도착하면 그 값으로 바꾼다
 * · 서버에 설정이 없거나 실패하면 조용히 기본값(또는 마지막으로 받은 설정)을 유지한다
 * · 신규 필드(motionEnabled · heroBanner · menuVisuals · toolImages)가 없는 예전 응답도
 *   normalizeHomeConfig 가 기본값으로 메워 준다
 */
export function useHomeConfig(): HomeConfigState {
  const [config, setConfig] = useState<HomeConfig>(() => normalizeHomeConfig(null));
  const epochRef = useRef(0);

  const reload = useCallback(async () => {
    const epoch = ++epochRef.current;
    try {
      const res = await apiGetHomeConfig();
      if (epoch !== epochRef.current) return;
      setConfig(normalizeHomeConfig(res.config));
    } catch {
      // 설정을 못 받아도 화면은 그대로 — 기본값(또는 마지막 성공 설정) 유지
      if (epoch !== epochRef.current) return;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
      return () => {
        epochRef.current += 1;
      };
    }, [reload]),
  );

  return { sections: config.sections, config, reload };
}
