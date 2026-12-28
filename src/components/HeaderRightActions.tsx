import React from 'react';

import { NotificationBell } from './NotificationBell';
import { ProfileIconButton } from './ProfileIconButton';
import { SPATIAL } from '@/theme/spatial';

/**
 * 상단 헤더 오른쪽 묶음 — 알림 종 + (프로필 있으면) 마이 아이콘.
 * 홈 헤더와 공용 탭 헤더(TabTopHeader)가 같은 컴포넌트를 쓴다 (2026-12-28 — 오버레이 X 전환 통일).
 * 열림 상태에 따라 하나만 X 로 남고 다른 하나는 숨는 것은 각 버튼이 HeaderOverlayStore 로 처리한다.
 */
export function HeaderRightActions({ showProfile = true }: { showProfile?: boolean }) {
  return (
    <>
      <NotificationBell size={40} color={SPATIAL.text} />
      {showProfile ? <ProfileIconButton color={SPATIAL.text} /> : null}
    </>
  );
}
