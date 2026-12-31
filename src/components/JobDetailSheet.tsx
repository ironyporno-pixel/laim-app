import React, { useEffect, useState } from 'react';

import { JobDetailView } from './JobDetailView';
import { RiseDetailSheet } from './RiseDetailSheet';

/**
 * 구인 공고 상세 시트 (2026-12-31 대표님 지시 — "구인구직도 커뮤니티처럼 올라오는 것")
 * · 구인구직 목록에서 공고를 누르면 `/job/[id]` 로 이동하지 않고, 목록 위로 아래에서 올라오는 시트로 공고 상세를 연다
 * · 껍데기(스프링·스와이프 닫기·스크림·키보드·넓은 화면 카드)는 커뮤니티 `PostDetailSheet` 와 같은 `RiseDetailSheet`
 * · 내용은 /job/[id] 화면과 같은 JobDetailView (지원하기·채팅 열기·신고/차단·수정/삭제·공개 프로필 그대로)
 */
export function JobDetailSheet({
  jobId,
  onClose,
  onNavigate,
}: {
  /** 열 공고 id — null 이면 닫힌다 */
  jobId: string | null;
  /** 시트가 다 내려간 뒤 알린다 */
  onClose: () => void;
  /** 다른 화면(공개 프로필·지원자·채팅·수정 등)으로 넘어가기 — 시트를 먼저 내리고 넘긴다 */
  onNavigate?: (route: string) => void;
}) {
  /** 닫히는 애니메이션 동안에도 내용을 그대로 두려고 마지막 공고 id 를 기억한다 */
  const [activeId, setActiveId] = useState<string | null>(jobId);

  useEffect(() => {
    if (jobId) setActiveId(jobId);
  }, [jobId]);

  return (
    <RiseDetailSheet
      open={!!jobId}
      onClose={onClose}
      closeLabel="공고 시트 닫기"
      handleLabel="공고 시트 손잡이 · 아래로 끌어 닫기"
      testID="job-sheet-panel">
      {({ close }) =>
        activeId ? (
          <JobDetailView
            jobId={activeId}
            inSheet
            onClose={close}
            onNavigate={onNavigate}
            onLoggedIn={() => {}}
          />
        ) : null
      }
    </RiseDetailSheet>
  );
}
