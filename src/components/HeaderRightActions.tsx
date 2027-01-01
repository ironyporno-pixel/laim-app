import React from 'react';

import { NotificationBell } from './NotificationBell';
import { SPATIAL } from '@/theme/spatial';

/**
 * 상단 헤더 오른쪽 묶음 — 알림 종만.
 * 2026-12-28 확정 B안: 마이가 하단 도크로 들어가면서 헤더의 사람(프로필) 아이콘은 제거했다 (종 옆은 비움).
 * 홈 헤더와 공용 탭 헤더(TabTopHeader)가 같은 컴포넌트를 쓴다.
 */
export function HeaderRightActions({ color = SPATIAL.text }: { showProfile?: boolean; color?: string } = {}) {
  return <NotificationBell size={40} color={color} />;
}
