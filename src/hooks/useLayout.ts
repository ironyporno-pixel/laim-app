import { useEffect, useMemo, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

import { getLayout, type Layout } from '@/domain/layout';

/** 정적 웹 빌드(SSR)와 첫 하이드레이션 렌더가 쓰는 기본 창 크기 — 휴대폰 기준 */
const SSR_WINDOW = { width: 390, height: 844 } as const;

/**
 * 지금 창 폭·높이에 맞는 반응형 레이아웃 기준.
 *
 *  · 휴대폰(<600)에서는 모든 값이 기존 레이아웃과 같다 — 화면은 layout.phone 일 때 아무것도 바꾸지 않는다.
 *  · 웹 정적 빌드는 서버(SSR)가 휴대폰 기본값으로 HTML 을 만든다. 첫 하이드레이션 렌더도 같은 값이어야
 *    React 하이드레이션 경고(#418) 없이 깨끗하게 붙는다. 마운트 직후 실제 창 크기로 한 번 더 그린다.
 */
export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
  const [mounted, setMounted] = useState(Platform.OS !== 'web');
  useEffect(() => {
    setMounted(true);
  }, []);
  const w = mounted ? width : SSR_WINDOW.width;
  const h = mounted ? height : SSR_WINDOW.height;
  return useMemo(() => getLayout(w, h), [w, h]);
}
