// 실행: node --experimental-strip-types --test tests/pushLinks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { badgeCountForUnread, routeForNotificationData } from '../src/utils/pushLinks.ts';

test('푸시 알림 탭 경로: 채팅·지원·확정·완료는 그 채팅방으로', () => {
  assert.equal(routeForNotificationData({ type: 'chat', roomId: 'room_abc-123' }), '/room/room_abc-123');
  assert.equal(routeForNotificationData({ type: 'apply', roomId: 'r-1', jobId: 'j1' }), '/room/r-1');
  assert.equal(routeForNotificationData({ type: 'confirm', roomId: 'r-1' }), '/room/r-1');
  assert.equal(routeForNotificationData({ type: 'complete', roomId: 'r-1' }), '/room/r-1');
  assert.equal(routeForNotificationData({ type: 'cancel', kind: 'job', roomId: 'r-1' }), '/room/r-1');
  // room_id 스네이크 표기도 받는다
  assert.equal(routeForNotificationData({ type: 'chat', room_id: 'room_1' }), '/room/room_1');
  // 앱 내 통화 알림 — 방 번호가 있으면 그 방으로 (방에서 놓친 벨을 따라잡는다)
  assert.equal(
    routeForNotificationData({ type: 'call', action: 'invite', callId: 'call_abcdefgh', roomId: 'room_abc-123' }),
    '/room/room_abc-123',
  );
  assert.equal(routeForNotificationData({ type: 'call', action: 'invite' }), '/chats');
});

test('푸시 알림 탭 경로: 공지·인증·신고와 모르는 알림은 알림함으로', () => {
  assert.equal(routeForNotificationData({ type: 'notice', broadcast: true }), '/notifications');
  assert.equal(routeForNotificationData({ type: 'verification', requestId: 'v1', status: 'approved' }), '/notifications');
  assert.equal(routeForNotificationData({ type: 'report', reportId: 'rp1' }), '/notifications');
  assert.equal(routeForNotificationData({ type: 'mystery' }), '/notifications');
  assert.equal(routeForNotificationData({}), '/notifications');
});

test('푸시 알림 탭 경로: 1:1 문의 답변은 1:1 문의하기 화면으로', () => {
  assert.equal(routeForNotificationData({ type: 'inquiry', inquiryId: 'inq_0123456789abcdef' }), '/inquiry');
  assert.equal(routeForNotificationData({ type: 'inquiry' }), '/inquiry');
});

test('푸시 알림 탭 경로: 잘못된 방 번호는 무시하고, 빈 data 는 null', () => {
  assert.equal(routeForNotificationData(null), null);
  assert.equal(routeForNotificationData(undefined), null);
  assert.equal(routeForNotificationData('chat'), null);
  assert.equal(routeForNotificationData(['chat']), null);
  // 방 번호에 경로 문자·공백이 끼면 방으로 보내지 않는다 → 채팅 목록
  assert.equal(routeForNotificationData({ type: 'chat', roomId: '../admin' }), '/chats');
  assert.equal(routeForNotificationData({ type: 'chat', roomId: 'a b' }), '/chats');
  assert.equal(routeForNotificationData({ type: 'chat' }), '/chats');
});

test('푸시 알림 탭 경로: 3D 스캔 완성은 3D 스캔 도구 화면으로 (jobId 검증)', () => {
  const jobId = '0123456789abcdef01234567';
  assert.equal(
    routeForNotificationData({ type: 'splat', jobId }),
    `/tools?tool=scan&t=${jobId}`,
  );
  assert.equal(
    routeForNotificationData({ type: 'splat', job_id: jobId }),
    `/tools?tool=scan&t=${jobId}`,
  );
  assert.equal(routeForNotificationData({ type: 'splat' }), '/tools?tool=scan&t=splat');
  // 경로 문자·공백이 낀 jobId 는 넘기지 않는다
  assert.equal(routeForNotificationData({ type: 'splat', jobId: '../admin' }), '/tools?tool=scan&t=splat');
  assert.equal(routeForNotificationData({ type: 'splat', jobId: 'a b' }), '/tools?tool=scan&t=splat');
});

test('앱 아이콘 배지 숫자: 0 미만·NaN 은 0, 최대 9999', () => {
  assert.equal(badgeCountForUnread(0), 0);
  assert.equal(badgeCountForUnread(-3), 0);
  assert.equal(badgeCountForUnread(NaN), 0);
  assert.equal(badgeCountForUnread(2.7), 2);
  assert.equal(badgeCountForUnread(12), 12);
  assert.equal(badgeCountForUnread(20000), 9999);
});

test('푸시 알림 탭 경로: 댓글·구직 제안·키워드 알림(공고)·채용 완료', () => {
  assert.equal(routeForNotificationData({ type: 'comment', postId: 'cp_abc-123' }), '/post/cp_abc-123');
  assert.equal(routeForNotificationData({ type: 'comment' }), '/community');
  assert.equal(routeForNotificationData({ type: 'proposal', roomId: 'room_prop-1' }), '/room/room_prop-1');
  assert.equal(routeForNotificationData({ type: 'proposal' }), '/chats');
  assert.equal(routeForNotificationData({ type: 'jobAlert', jobId: 'job_123' }), '/job/job_123');
  assert.equal(routeForNotificationData({ type: 'jobClosed', jobId: 'job_123' }), '/job/job_123');
  assert.equal(routeForNotificationData({ type: 'communityAlert', postId: 'cp_9' }), '/post/cp_9');
  assert.equal(routeForNotificationData({ type: 'job', jobId: 'job_abc' }), '/job/job_abc');
  assert.equal(routeForNotificationData({ type: 'job', jobId: '' }), '/jobs');
});
