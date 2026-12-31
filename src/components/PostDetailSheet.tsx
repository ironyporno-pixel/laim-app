import React, { useEffect, useState } from 'react';

import { PostDetailView } from './PostDetailView';
import { RiseDetailSheet } from './RiseDetailSheet';

/**
 * 커뮤니티 글 상세 시트 (2026-12-31 대표님 지시 — "페이지로 넘어가는 게 아니고 글이 튀어나온다")
 * · 목록에서 글을 누르면 새 화면으로 이동하지 않고, 피드 위로 아래에서 올라오는 시트로 글 상세를 연다
 * · 껍데기(스프링·스와이프 닫기·스크림·키보드·넓은 화면 카드)는 `RiseDetailSheet` 공용 래퍼를 쓴다
 *   (구인 공고 `JobDetailSheet` · 구직글 `SeekerDetailSheet` 도 같은 껍데기)
 * · 내용은 /post/[id] 화면과 같은 PostDetailView (본문·사진·댓글·좋아요·신고·삭제·수정 그대로)
 */
export function PostDetailSheet({
  postId,
  onClose,
  onNavigate,
}: {
  /** 열 글 id — null 이면 닫힌다 */
  postId: string | null;
  /** 시트가 다 내려간 뒤 알린다 */
  onClose: () => void;
  /** 다른 화면(공개 프로필 등)으로 넘어가기 */
  onNavigate?: (route: string) => void;
}) {
  /** 닫히는 애니메이션 동안에도 글 내용을 그대로 두려고 마지막 글 id 를 기억한다 */
  const [activeId, setActiveId] = useState<string | null>(postId);

  useEffect(() => {
    if (postId) setActiveId(postId);
  }, [postId]);

  return (
    <RiseDetailSheet
      open={!!postId}
      onClose={onClose}
      closeLabel="글 시트 닫기"
      handleLabel="글 시트 손잡이 · 아래로 끌어 닫기"
      testID="post-sheet-panel">
      {({ close }) =>
        activeId ? (
          <PostDetailView
            postId={activeId}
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
