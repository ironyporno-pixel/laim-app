/**
 * 채팅방 작업 흐름 — 취소·노쇼 상태를 앱 화면 판정에 맞춘다 (순수 함수, 단위 테스트 대상)
 *
 * 서버는 작업 취소·노쇼 신고를 `POST /api/rooms/:roomId/cancel` 로 처리하고,
 * 채팅방 DTO 에 status '취소' · cancelled · cancelKind · cancelReason 을 내려준다.
 * 취소된 방은 메시지 전송·작업 확정이 서버에서 409 로 막히므로 앱도 같은 기준으로 잠근다.
 */

import type { ChatRoom, RoomCancelKind } from './types';

type CancelState = Pick<ChatRoom, 'status' | 'cancelled'>;

/** 취소(또는 노쇼 신고)로 닫힌 방인지 — 서버 DTO 의 status === '취소' 또는 cancelled === true */
export function isRoomCancelled(room: CancelState | null | undefined): boolean {
  if (!room) return false;
  return room.cancelled === true || room.status === '취소';
}

/** 채팅방 상단 배너 오른쪽에 붙는 버튼 — 취소된 방이 다시 「작업 확정」으로 보이지 않게 먼저 가린다 */
export type RoomBannerAction = 'none' | 'confirm' | 'complete' | 'review' | 'reviewed' | 'cancelled';

export function roomBannerAction(
  room: Pick<ChatRoom, 'kind' | 'status' | 'cancelled' | 'reviewedByMe'>,
): RoomBannerAction {
  if (isRoomCancelled(room)) return 'cancelled';
  // 구직 제안 방 · 자재 편집샵 업체 문의 방 — 작업 확정/완료 흐름이 없다
  if (room.kind === 'proposal' || room.kind === 'shop') return 'none';
  if (room.status === '작업확정') return 'complete';
  if (room.status === '작업완료') return room.reviewedByMe ? 'reviewed' : 'review';
  if (room.status === '지원완료' || room.status === '채팅중') return 'confirm';
  return 'none';
}

/** 이 방에서 작업 취소·노쇼 신고를 할 수 있는지 — 구직 제안 방이 아닌, 아직 안 취소된 작업확정 방 */
export function canCancelRoom(room: Pick<ChatRoom, 'kind' | 'status' | 'cancelled'>): boolean {
  if (room.kind === 'proposal' || room.kind === 'shop') return false;
  return !isRoomCancelled(room) && room.status === '작업확정';
}

/** 입력줄(글·사진·퀵답장)을 잠글 방인지 — 취소된 방은 보내면 서버가 409 로 거절한다 */
export function isRoomInputLocked(room: CancelState | null | undefined): boolean {
  return isRoomCancelled(room);
}

/** 취소·노쇼 시트에서 빠르게 고르는 사유 칩 */
export const ROOM_CANCEL_QUICK_REASONS: Record<RoomCancelKind, readonly string[]> = {
  cancel: ['일정이 바뀌었어요', '현장 사정이 생겼어요', '상대와 합의가 안 됐어요'],
  noshow: ['약속 시간에 나오지 않았어요', '연락이 되지 않아요', '현장에 나타나지 않았어요'],
};

/** 서버 vStr(reason, {min:2, max:300}) 과 같은 기준 */
export function cancelReasonValid(reason: string): boolean {
  const t = reason.trim();
  return t.length >= 2 && t.length <= 300;
}

/** 취소 뒤 방에 남는 시스템 메시지 — 서버 cancel.ts 와 같은 문구 */
export function cancelSystemText(kind: RoomCancelKind, reason: string): string {
  return kind === 'noshow'
    ? `노쇼 신고가 접수됐어요. 운영진 확인 후 처리돼요. (사유: ${reason})`
    : `작업 확정이 취소됐어요. (사유: ${reason})`;
}

/** 취소된 방 배너에 붙는 짧은 말 */
export function cancelBannerLabel(kind: RoomCancelKind | null | undefined): string {
  return kind === 'noshow' ? '노쇼 신고됨' : '취소됨';
}

/** 취소된 방 안내 문구 — 사유가 있으면 함께 보여 준다 */
export function cancelNoticeText(room: Pick<ChatRoom, 'cancelKind' | 'cancelReason'>): string {
  const reason = (room.cancelReason ?? '').trim();
  const head =
    room.cancelKind === 'noshow'
      ? '노쇼 신고가 접수된 작업이에요. 운영진이 확인한 뒤 처리돼요.'
      : '취소된 작업이에요.';
  return reason ? `${head} 사유: ${reason}` : head;
}
