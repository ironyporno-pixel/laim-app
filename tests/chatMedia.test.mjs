// 실행: node --experimental-strip-types --test tests/chatMedia.test.mjs   (Node 23+ 는 플래그 없이도 된다)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHAT_MAX_PHOTOS,
  CHAT_PHOTO_MAX_DATA_URL_CHARS,
  CHAT_PHOTO_STEPS,
  CHAT_VIDEO_MAX_BYTES,
  CHAT_VIDEO_MAX_MS,
  canRetryChatMessage,
  canSendChatMessage,
  chatAttachmentLabel,
  chatMessageFingerprint,
  chatVideoProblem,
  demoReplyForMedia,
  fitsChatPhoto,
  formatVideoDuration,
  needsVideoUpload,
  remainingPhotoSlots,
  resolveMediaUrl,
  uploadProgressLabel,
} from '../src/domain/chatMedia.ts';

test('사진 자리 — 최대 3장, 남은 자리 계산', () => {
  assert.equal(CHAT_MAX_PHOTOS, 3);
  assert.equal(remainingPhotoSlots(0), 3);
  assert.equal(remainingPhotoSlots(1), 2);
  assert.equal(remainingPhotoSlots(3), 0);
  assert.equal(remainingPhotoSlots(5), 0);
  assert.equal(remainingPhotoSlots(-2), 3);
});

test('사진 한도 — 45만 자 이하만 통과 · 빈 값 불가', () => {
  assert.equal(fitsChatPhoto('data:image/jpeg;base64,' + 'A'.repeat(100)), true);
  const edge = 'data:image/jpeg;base64,' + 'A'.repeat(CHAT_PHOTO_MAX_DATA_URL_CHARS - 23);
  assert.equal(edge.length, CHAT_PHOTO_MAX_DATA_URL_CHARS);
  assert.equal(fitsChatPhoto(edge), true);
  assert.equal(fitsChatPhoto(edge + 'A'), false);
  assert.equal(fitsChatPhoto(''), false);
});

test('사진 줄이는 순서 — 1600px 우선, 점점 낮춤', () => {
  assert.equal(CHAT_PHOTO_STEPS[0].resizeSide, 1600);
  assert.equal(CHAT_PHOTO_STEPS[0].compress, 0.62);
  assert.ok(CHAT_PHOTO_STEPS[1].compress < CHAT_PHOTO_STEPS[0].compress);
  assert.ok(CHAT_PHOTO_STEPS[2].resizeSide < CHAT_PHOTO_STEPS[1].resizeSide);
});

test('첨부 요약 라벨', () => {
  assert.equal(chatAttachmentLabel(0, false), '');
  assert.equal(chatAttachmentLabel(1, false), '사진 1장');
  assert.equal(chatAttachmentLabel(2, false), '사진 2장');
  assert.equal(chatAttachmentLabel(0, true), '영상');
  assert.equal(chatAttachmentLabel(1, true), '사진 1장 · 영상');
});

test('보내기 버튼 — 글 또는 사진·영상이 있으면 활성, 취소된 방은 항상 잠금', () => {
  assert.equal(canSendChatMessage('', 0, false), false);
  assert.equal(canSendChatMessage('   ', 0, false), false);
  assert.equal(canSendChatMessage('안녕하세요', 0, false), true);
  assert.equal(canSendChatMessage('', 1, false), true);
  assert.equal(canSendChatMessage('', 0, true), true);
  assert.equal(canSendChatMessage('현장 사진', 2, false), true);
  // 취소된 방(status '취소')은 서버가 409 로 거절하므로 글·사진이 있어도 보낼 수 없다
  assert.equal(canSendChatMessage('안녕하세요', 0, false, '취소'), false);
  assert.equal(canSendChatMessage('', 1, true, '취소'), false);
  assert.equal(canSendChatMessage('안녕하세요', 0, false, '채팅중'), true);
});

test('영상 길이 표시 — m:ss', () => {
  assert.equal(formatVideoDuration(0), '0:00');
  assert.equal(formatVideoDuration(500), '0:01');
  assert.equal(formatVideoDuration(42_000), '0:42');
  assert.equal(formatVideoDuration(60_000), '1:00');
  assert.equal(formatVideoDuration(125_400), '2:05');
  assert.equal(formatVideoDuration(-5), '0:00');
  assert.equal(formatVideoDuration(NaN), '0:00');
});

test('영상 한도 — 60초 · 30MB', () => {
  assert.equal(CHAT_VIDEO_MAX_MS, 60_000);
  assert.equal(CHAT_VIDEO_MAX_BYTES, 30_000_000);
  assert.equal(chatVideoProblem({ durationMs: 60_000, fileSize: 10_000_000 }), null);
  assert.equal(chatVideoProblem({ durationMs: 59_000 }), null);
  assert.match(chatVideoProblem({ durationMs: 62_000 }), /60초/);
  assert.equal(chatVideoProblem({ fileSize: 30_000_000 }), null);
  assert.match(chatVideoProblem({ fileSize: 30_000_001 }), /너무 커요/);
  assert.equal(chatVideoProblem({}), null);
});

test('업로드 진행률 문구', () => {
  assert.equal(uploadProgressLabel(0), '영상 올리는 중 0%');
  assert.equal(uploadProgressLabel(0.426), '영상 올리는 중 43%');
  assert.equal(uploadProgressLabel(1), '영상 올리는 중 100%');
  assert.equal(uploadProgressLabel(1.7), '영상 올리는 중 100%');
  assert.equal(uploadProgressLabel(-1), '영상 올리는 중 0%');
});

test('체험 모드 자동 답장 — 사진·영상', () => {
  assert.equal(demoReplyForMedia(false, 0), null);
  assert.match(demoReplyForMedia(false, 2), /사진 잘 받았어요/);
  assert.match(demoReplyForMedia(true, 0), /영상 잘 봤어요/);
});

test('메시지 지문 — 글 · 사진 · 영상 (tmp- 와 서버 확인본이 같은 지문)', () => {
  const img = 'data:image/jpeg;base64,AAAA';
  assert.equal(chatMessageFingerprint({ text: ' 안녕 ' }), chatMessageFingerprint({ text: '안녕' }));
  assert.equal(
    chatMessageFingerprint({ text: '', images: [img] }),
    chatMessageFingerprint({ text: '', images: [img] }),
  );
  assert.notEqual(
    chatMessageFingerprint({ text: '', images: [img] }),
    chatMessageFingerprint({ text: '', images: [img, img] }),
  );
  assert.notEqual(
    chatMessageFingerprint({ text: '', images: [img] }),
    chatMessageFingerprint({ text: '캡션', images: [img] }),
  );
  assert.equal(
    chatMessageFingerprint({ text: '영상', video: { id: 'cm_1', url: 'file:///a.mov', durationMs: 5000 } }),
    chatMessageFingerprint({ text: '영상', video: { id: 'cm_1', url: '/api/chat-media/cm_1', durationMs: 5000 } }),
  );
  assert.notEqual(
    chatMessageFingerprint({ text: '', video: { id: 'x', url: 'a', durationMs: 5000 } }),
    chatMessageFingerprint({ text: '', video: { id: 'x', url: 'a', durationMs: 6000 } }),
  );
  assert.notEqual(chatMessageFingerprint({ text: '' }), chatMessageFingerprint({ text: 'x' }));
  assert.notEqual(
    chatMessageFingerprint({ text: '', video: { id: 'x', url: 'a', durationMs: 1 } }),
    chatMessageFingerprint({ text: '', images: [img] }),
  );
});

test('영상 주소 절대 경로 — 상대 /api/chat-media 만 바꾼다', () => {
  assert.equal(resolveMediaUrl('/api/chat-media/cm_1', 'https://laim.co.kr/api'), 'https://laim.co.kr/api/chat-media/cm_1');
  assert.equal(resolveMediaUrl('/api/chat-media/cm_1', 'http://127.0.0.1:8798/api'), 'http://127.0.0.1:8798/api/chat-media/cm_1');
  assert.equal(resolveMediaUrl('/api/chat-media/cm_1', 'https://laim.co.kr/api/'), 'https://laim.co.kr/api/chat-media/cm_1');
  assert.equal(resolveMediaUrl('https://cdn.example/v.mp4', 'https://laim.co.kr/api'), 'https://cdn.example/v.mp4');
  assert.equal(resolveMediaUrl('file:///var/mobile/a.mov', 'https://laim.co.kr/api'), 'file:///var/mobile/a.mov');
  assert.equal(resolveMediaUrl('data:image/jpeg;base64,AA', 'https://laim.co.kr/api'), 'data:image/jpeg;base64,AA');
});

test('실패 메시지 다시 보내기 판단', () => {
  const failedPhoto = { id: 'tmp-1', from: 'me', kind: 'text', text: '', time: '', createdAt: 1, images: ['data:image/jpeg;base64,A'], pending: 'failed' };
  const failedVideo = { id: 'tmp-2', from: 'me', kind: 'text', text: '', time: '', createdAt: 1, video: { id: 'tmp', url: 'file:///a.mov', durationMs: 3000 }, localVideo: { uri: 'file:///a.mov', mime: 'video/mp4', durationMs: 3000, width: 960, height: 540 }, pending: 'failed' };
  const sending = { ...failedPhoto, pending: 'sending' };
  const server = { id: 'msg_1', from: 'me', kind: 'text', text: 'hi', time: '', createdAt: 1 };
  assert.equal(canRetryChatMessage(failedPhoto), true);
  assert.equal(canRetryChatMessage(failedVideo), true);
  assert.equal(canRetryChatMessage(sending), false);
  assert.equal(canRetryChatMessage(server), false);
  assert.equal(needsVideoUpload(failedVideo), true);
  assert.equal(needsVideoUpload(failedPhoto), false);
});
