/**
 * 푸시 알림 탭 → 앱 안 화면 경로 (순수 함수 · React Native 의존 없음 → node 테스트)
 *
 *  서버(laim-web)가 Expo 푸시에 붙이는 data 모양:
 *    · 채팅 메시지      { type: 'chat', roomId }        → /room/[roomId]
 *    · 지원·확정·완료·취소 { type: 'apply'|'confirm'|'complete'|'cancel', roomId, … } → /room/[roomId]
 *    · 앱 내 통화       { type: 'call', action: 'invite', callId, roomId } → /room/[roomId] (방에서 벨을 따라잡는다)
 *    · 3D 스캔 완성    { type: 'splat', jobId }           → /tools?tool=scan&t=[jobId] (3D 스캔 도구 화면)
 *    · 공지·인증·신고    { type: 'notice'|'verification'|'report', … } → /notifications
 *    · 1:1 문의 답변     { type: 'inquiry', inquiryId }   → /inquiry (1:1 문의하기 화면 · 내 문의 내역)
 *  방 번호가 있으면 채팅·지원 등 종류와 상관없이 그 채팅방을 바로 연다.
 */

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;
const SPLAT_JOB_ID_PATTERN = /^[0-9a-f]{24}$/;

export function routeForNotificationData(data: unknown): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;

  const rawRoom = typeof d.roomId === 'string' ? d.roomId : typeof d.room_id === 'string' ? d.room_id : '';
  const roomId = rawRoom.trim();
  if (roomId && ROOM_ID_PATTERN.test(roomId)) {
    return `/room/${roomId}`;
  }

  const type = typeof d.type === 'string' ? d.type : '';
  if (
    type === 'chat' ||
    type === 'apply' ||
    type === 'confirm' ||
    type === 'complete' ||
    type === 'cancel' ||
    type === 'call'
  ) {
    // 방 번호가 빠진 알림 — 채팅 목록으로 보낸다
    return '/chats';
  }
  if (type === 'splat') {
    // 3D 스캔 완성 — 3D 스캔 도구 화면으로 (jobId 가 있으면 그 잡 번호를 그대로 넘겨 연다)
    const rawJob = typeof d.jobId === 'string' ? d.jobId : typeof d.job_id === 'string' ? d.job_id : '';
    const jobId = rawJob.trim();
    return SPLAT_JOB_ID_PATTERN.test(jobId)
      ? `/tools?tool=scan&t=${encodeURIComponent(jobId)}`
      : '/tools?tool=scan&t=splat';
  }
  if (type === 'inquiry') {
    // 1:1 문의에 운영팀 답변이 붙었다 — 1:1 문의하기 화면으로 (내 문의 내역 탭에서 답변을 본다)
    return '/inquiry';
  }
  if (type === 'geofence') {
    // 현장 출퇴근 지오펜스 알림(진입·이탈) — 출퇴근 알림 도구 화면으로
    return '/tool/geofence';
  }
  if (type === 'comment') {
    // 내 커뮤니티 글에 댓글이 달렸다 — 그 글로
    const postId = typeof d.postId === 'string' ? d.postId.trim() : typeof d.post_id === 'string' ? d.post_id.trim() : '';
    return /^[A-Za-z0-9_-]{3,80}$/.test(postId) ? `/post/${encodeURIComponent(postId)}` : '/community';
  }
  if (type === 'jobClosed' || type === 'jobAlert' || type === 'job') {
    // keyword 알림·채용 완료 — 공고 상세로
    const jobId = typeof d.jobId === 'string' ? d.jobId.trim() : typeof d.job_id === 'string' ? d.job_id.trim() : '';
    return /^[A-Za-z0-9_-]{3,80}$/.test(jobId) ? `/job/${encodeURIComponent(jobId)}` : '/jobs';
  }
  if (type === 'community' || type === 'communityAlert') {
    // keyword 알림 — 커뮤니티 글로
    const postId = typeof d.postId === 'string' ? d.postId.trim() : typeof d.post_id === 'string' ? d.post_id.trim() : '';
    return /^[A-Za-z0-9_-]{3,80}$/.test(postId) ? `/post/${encodeURIComponent(postId)}` : '/community';
  }
  if (type === 'proposal') {
    // 구직 제안 — 방 번호가 빠졌으면 채팅 목록으로
    return '/chats';
  }
  if (type === 'notice' || type === 'verification' || type === 'report' || type === 'system') {
    return '/notifications';
  }
  // 모르는 알림이라도 알림함은 열어 준다
  return '/notifications';
}

/** 홈 화면 앱 아이콘 배지에 표시할 숫자 — 안 읽은 알림 개수(음수·NaN 은 0) */
export function badgeCountForUnread(unread: number): number {
  if (!Number.isFinite(unread) || unread <= 0) return 0;
  return Math.min(9999, Math.floor(unread));
}
