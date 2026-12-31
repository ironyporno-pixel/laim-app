// 실행: node --experimental-strip-types --test tests/roomFlow.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROOM_CANCEL_QUICK_REASONS,
  canCancelRoom,
  cancelBannerLabel,
  cancelNoticeText,
  cancelReasonValid,
  cancelSystemText,
  isRoomCancelled,
  isRoomInputLocked,
  roomBannerAction,
} from '../src/domain/roomFlow.ts';

const room = (over = {}) => ({
  kind: 'job',
  status: '작업확정',
  cancelled: false,
  reviewedByMe: false,
  cancelKind: null,
  cancelReason: null,
  ...over,
});

test('취소 판정 — 서버 DTO 의 status 취소 · cancelled 둘 다 취소로 본다', () => {
  assert.equal(isRoomCancelled(room()), false);
  assert.equal(isRoomCancelled(room({ status: '취소' })), true);
  assert.equal(isRoomCancelled(room({ cancelled: true })), true);
  assert.equal(isRoomCancelled(null), false);
  assert.equal(isRoomInputLocked(room({ status: '취소' })), true);
  assert.equal(isRoomInputLocked(room({ status: '채팅중' })), false);
});

test('배너 버튼 — 취소된 방은 다시 「작업 확정」이 아니라 「취소됨」으로 보인다', () => {
  assert.equal(roomBannerAction(room({ status: '지원완료' })), 'confirm');
  assert.equal(roomBannerAction(room({ status: '채팅중' })), 'confirm');
  assert.equal(roomBannerAction(room({ status: '작업확정' })), 'complete');
  assert.equal(roomBannerAction(room({ status: '작업완료' })), 'review');
  assert.equal(roomBannerAction(room({ status: '작업완료', reviewedByMe: true })), 'reviewed');
  assert.equal(roomBannerAction(room({ status: '취소' })), 'cancelled');
  assert.equal(roomBannerAction(room({ status: '작업확정', cancelled: true })), 'cancelled');
  // 구직 제안 방은 작업 확정·취소가 없다
  assert.equal(roomBannerAction(room({ kind: 'proposal', status: '채팅중' })), 'none');
  assert.equal(roomBannerAction(room({ kind: 'proposal', status: '취소' })), 'cancelled');
});

test('작업 취소·노쇼 신고 가능 여부 — 작업확정이고 아직 안 취소된 일반 공고 방만', () => {
  assert.equal(canCancelRoom(room()), true);
  assert.equal(canCancelRoom(room({ status: '채팅중' })), false);
  assert.equal(canCancelRoom(room({ status: '작업완료' })), false);
  assert.equal(canCancelRoom(room({ status: '취소' })), false);
  assert.equal(canCancelRoom(room({ cancelled: true })), false);
  assert.equal(canCancelRoom(room({ kind: 'proposal' })), false);
});

test('사유 — 서버와 같은 2~300자 기준, 빠른 사유 칩이 두 종류 모두 있다', () => {
  assert.equal(cancelReasonValid(''), false);
  assert.equal(cancelReasonValid(' a '), false);
  assert.equal(cancelReasonValid('일정 변경'), true);
  assert.equal(cancelReasonValid('가'.repeat(300)), true);
  assert.equal(cancelReasonValid('가'.repeat(301)), false);
  assert.ok(ROOM_CANCEL_QUICK_REASONS.cancel.length >= 2);
  assert.ok(ROOM_CANCEL_QUICK_REASONS.noshow.length >= 2);
});

test('취소 안내 문구 — 서버 시스템 메시지와 같은 문구 · 사유 포함', () => {
  assert.equal(cancelSystemText('cancel', '일정이 바뀜'), '작업 확정이 취소됐어요. (사유: 일정이 바뀜)');
  assert.match(cancelSystemText('noshow', '연락 안 됨'), /노쇼 신고가 접수됐어요/);
  assert.equal(cancelBannerLabel('cancel'), '취소됨');
  assert.equal(cancelBannerLabel('noshow'), '노쇼 신고됨');
  assert.equal(cancelBannerLabel(null), '취소됨');
  assert.equal(
    cancelNoticeText({ cancelKind: 'cancel', cancelReason: '일정이 바뀌었어요' }),
    '취소된 작업이에요. 사유: 일정이 바뀌었어요',
  );
  assert.match(cancelNoticeText({ cancelKind: 'noshow', cancelReason: '' }), /노쇼 신고가 접수된 작업이에요/);
});
