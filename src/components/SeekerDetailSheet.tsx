import React, { useEffect, useState } from 'react';

import { RiseDetailSheet } from './RiseDetailSheet';
import { SeekerDetailView } from './SeekerDetailView';

/**
 * 구직글 상세 시트 (2026-12-31 대표님 지시 — "구인구직도 커뮤니티처럼 올라오는 것")
 * · 구인구직 목록의 구직 보드에서 작업자 글을 누르면 `/seeker-detail/[id]` 로 이동하지 않고 아래에서 올라오는 시트로 연다
 * · 껍데기는 커뮤니티 `PostDetailSheet` · 구인 공고 `JobDetailSheet` 와 같은 `RiseDetailSheet`
 * · 내용은 /seeker-detail/[id] 화면과 같은 SeekerDetailView (채팅으로 제안·찜·신고/차단·내리기·공개 프로필 그대로)
 */
export function SeekerDetailSheet({
  seekerId,
  onClose,
  onNavigate,
}: {
  /** 열 구직글 id — null 이면 닫힌다 */
  seekerId: string | null;
  /** 시트가 다 내려간 뒤 알린다 */
  onClose: () => void;
  /** 다른 화면(공개 프로필·채팅방)으로 넘어가기 — 시트를 먼저 내리고 넘긴다 */
  onNavigate?: (route: string) => void;
}) {
  /** 닫히는 애니메이션 동안에도 내용을 그대로 두려고 마지막 구직글 id 를 기억한다 */
  const [activeId, setActiveId] = useState<string | null>(seekerId);

  useEffect(() => {
    if (seekerId) setActiveId(seekerId);
  }, [seekerId]);

  return (
    <RiseDetailSheet
      open={!!seekerId}
      onClose={onClose}
      closeLabel="구직글 시트 닫기"
      handleLabel="구직글 시트 손잡이 · 아래로 끌어 닫기"
      testID="seeker-sheet-panel">
      {({ close }) =>
        activeId ? (
          <SeekerDetailView seekerId={activeId} inSheet onClose={close} onNavigate={onNavigate} />
        ) : null
      }
    </RiseDetailSheet>
  );
}
