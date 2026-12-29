// 실행: node --experimental-strip-types --test tests/call.test.mjs
// 앱 내 1:1 음성 통화 순수 로직 — 시간 표시 · 신호 파서 · 상태 전이 · PCM 버퍼 · WAV · 신호 버스
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CALL_AUDIO_RATE,
  CALL_CONNECT_TIMEOUT_MS,
  CALL_ENDED_DISMISS_MS,
  CALL_JITTER_MAX_MS,
  CALL_PLAY_CHUNK_MS,
  CALL_PLAY_FIRST_CHUNK_MS,
  CALL_RING_TIMEOUT_MS,
  CALL_SYSTEM_MISSED,
  CALL_SYSTEM_REJECTED,
  PcmChunkBuffer,
  buildCallWavBytes,
  callElapsedMs,
  callPcmBytesForMs,
  callSystemEndedText,
  endTextForDuration,
  formatCallClock,
  formatCallDuration,
  isCallLivePhase,
  parseCallSignal,
  reduceCallSession,
  streamBufferToPcm16,
} from '../src/domain/call.ts';
import { callSignalListenerCount, publishCallSignal, subscribeCallSignal } from '../src/call/callSignals.ts';

/* ─────────── 표시 형식 ─────────── */

test('통화 경과 시간: mm:ss, 한 시간 넘으면 h:mm:ss', () => {
  assert.equal(formatCallClock(0), '00:00');
  assert.equal(formatCallClock(5_000), '00:05');
  assert.equal(formatCallClock(65_000), '01:05');
  assert.equal(formatCallClock(3_599_000), '59:59');
  assert.equal(formatCallClock(3_600_000), '1:00:00');
  assert.equal(formatCallClock(3_665_000), '1:01:05');
  // 음수·NaN 은 0 으로
  assert.equal(formatCallClock(-5000), '00:00');
  assert.equal(formatCallClock(Number.NaN), '00:00');
});

test('통화 기록 문구: "2분 30초" · "45초" · "1시간 2분"', () => {
  assert.equal(formatCallDuration(150_000), '2분 30초');
  assert.equal(formatCallDuration(45_000), '45초');
  assert.equal(formatCallDuration(60_000), '1분');
  assert.equal(formatCallDuration(3_600_000), '1시간');
  assert.equal(formatCallDuration(3_690_000), '1시간 1분');
  // 1초 미만이지만 0 보다 크면 "1초" (통화 0초 카드 방지)
  assert.equal(formatCallDuration(400), '1초');
  assert.equal(formatCallDuration(0), '0초');
  assert.equal(formatCallDuration(-100), '0초');
  assert.equal(formatCallDuration(Number.NaN), '0초');
});

test('채팅 시스템 카드 문구 (서버와 같은 형식)', () => {
  assert.equal(callSystemEndedText(150_000), '📞 통화 2분 30초');
  assert.equal(callSystemEndedText(45_000), '📞 통화 45초');
  assert.equal(CALL_SYSTEM_REJECTED, '📞 통화 거절');
  assert.equal(CALL_SYSTEM_MISSED, '📞 부재중 통화');
  assert.equal(endTextForDuration(150_000), '통화가 끝났어요 · 2분 30초');
});

/* ─────────── 신호 파서 ─────────── */

test('통화 신호 파서: invite/accept/reject/cancel/end 를 받는다', () => {
  const invite = parseCallSignal({
    type: 'call',
    action: 'invite',
    callId: 'call_1234abcd-5678',
    roomId: 'room_abc-123',
    fromName: '김철수',
    createdAt: 1000,
  });
  assert.deepEqual(invite, {
    type: 'call',
    action: 'invite',
    callId: 'call_1234abcd-5678',
    roomId: 'room_abc-123',
    fromName: '김철수',
    createdAt: 1000,
  });
  for (const action of ['accept', 'reject', 'cancel', 'end']) {
    const sig = parseCallSignal({ type: 'call', action, callId: 'call_abcdefgh', roomId: 'room_1', durationMs: 5000 });
    assert.equal(sig?.action, action);
    assert.equal(sig?.durationMs, 5000);
  }
});

test('통화 신호 파서: 잘못된 모양은 버린다', () => {
  assert.equal(parseCallSignal(null), null);
  assert.equal(parseCallSignal('call'), null);
  assert.equal(parseCallSignal([]), null);
  assert.equal(parseCallSignal({ type: 'chat', action: 'invite', callId: 'call_abcdefgh', roomId: 'room_1' }), null);
  assert.equal(parseCallSignal({ type: 'call', action: 'ring', callId: 'call_abcdefgh', roomId: 'room_1' }), null);
  assert.equal(parseCallSignal({ type: 'call', action: 'invite', callId: 'bad', roomId: 'room_1' }), null);
  assert.equal(parseCallSignal({ type: 'call', action: 'invite', callId: 'call_abcdefgh', roomId: '../admin' }), null);
  // 음수·NaN durationMs 는 버린다
  const sig = parseCallSignal({ type: 'call', action: 'end', callId: 'call_abcdefgh', roomId: 'room_1', durationMs: -3 });
  assert.equal(sig?.durationMs, undefined);
  // 긴 이름은 40자로 자른다
  const long = parseCallSignal({
    type: 'call',
    action: 'invite',
    callId: 'call_abcdefgh',
    roomId: 'room_1',
    fromName: '가'.repeat(80),
  });
  assert.equal(long?.fromName.length, 40);
});

/* ─────────── 상태 전이 ─────────── */

const SIGNAL = (action, extra = {}) => ({
  type: 'call',
  action,
  callId: 'call_abcdefgh',
  roomId: 'room_1',
  ...extra,
});

function outgoingState(now = 1000) {
  return {
    callId: 'call_abcdefgh',
    roomId: 'room_1',
    peerName: '김철수',
    phase: 'outgoing',
    isCaller: true,
    createdAt: now,
  };
}

function incomingState(now = 1000) {
  return {
    callId: 'call_abcdefgh',
    roomId: 'room_1',
    peerName: '이영희',
    phase: 'incoming',
    isCaller: false,
    createdAt: now,
  };
}

test('상태 전이 — 발신: outgoing → (accept) connecting → (peers 2) active → (end) ended', () => {
  let s = outgoingState();
  assert.equal(isCallLivePhase(s.phase), true);

  // 다른 통화의 신호는 무시
  const other = reduceCallSession(s, { type: 'signal', signal: { ...SIGNAL('accept'), callId: 'call_zzzzzzzz' } }, 1500);
  assert.equal(other, s);

  s = reduceCallSession(s, { type: 'signal', signal: SIGNAL('accept', { acceptedAt: 2000 }) }, 2100);
  assert.equal(s.phase, 'connecting');
  assert.equal(s.acceptedAt, 2000);

  // 한 명만 붙었을 때는 아직 connecting
  assert.equal(reduceCallSession(s, { type: 'peers', count: 1 }, 2200).phase, 'connecting');
  s = reduceCallSession(s, { type: 'peers', count: 2 }, 2300);
  assert.equal(s.phase, 'active');

  // end 신호가 오면 서버가 준 통화 시간으로 끝난다
  s = reduceCallSession(s, { type: 'signal', signal: SIGNAL('end', { durationMs: 150_000 }) }, 152_300);
  assert.equal(s.phase, 'ended');
  assert.equal(s.endText, '통화가 끝났어요 · 2분 30초');
  assert.equal(isCallLivePhase(s.phase), false);

  // 끝난 뒤 신호는 무시
  const again = reduceCallSession(s, { type: 'signal', signal: SIGNAL('accept') }, 160_000);
  assert.equal(again.phase, 'ended');
  assert.equal(again.endText, '통화가 끝났어요 · 2분 30초');
});

test('상태 전이 — 발신 거절 · 수신 거절 · 수신 취소', () => {
  const rejected = reduceCallSession(outgoingState(), { type: 'signal', signal: SIGNAL('reject') }, 5000);
  assert.equal(rejected.phase, 'ended');
  assert.equal(rejected.endText, '상대가 통화를 거절했어요');

  // 수신자가 받기 전 발신자가 취소하면 → incoming 쪽 ended
  const canceled = reduceCallSession(incomingState(), { type: 'signal', signal: SIGNAL('cancel') }, 5000);
  assert.equal(canceled.phase, 'ended');
  assert.equal(canceled.endText, '상대가 통화를 취소했어요');

  // 발신자 쪽은 cancel 신호로는 끝나지 않는다 (내가 누른 취소는 ended-local 로 처리)
  const callerNoop = reduceCallSession(outgoingState(), { type: 'signal', signal: SIGNAL('cancel') }, 5000);
  assert.equal(callerNoop.phase, 'outgoing');

  // 수신자가 받기 전 reject 신호(남의 통화)는 발신 상태를 바꾸지 않는다
  const busy = reduceCallSession(incomingState(), { type: 'signal', signal: SIGNAL('reject') }, 5000);
  assert.equal(busy.phase, 'incoming');
});

test('상태 전이 — 수신: incoming → (accepted-local) connecting → active → peer-left', () => {
  let s = incomingState();
  s = reduceCallSession(s, { type: 'accepted-local', at: 3000 }, 3000);
  assert.equal(s.phase, 'connecting');
  assert.equal(s.acceptedAt, 3000);

  s = reduceCallSession(s, { type: 'peers', count: 2 }, 3200);
  assert.equal(s.phase, 'active');

  // 상대 WS 가 끊기면 끝난다 — 경과 시간은 10초
  s = reduceCallSession(s, { type: 'peer-left' }, 13_000);
  assert.equal(s.phase, 'ended');
  assert.equal(s.endText, '통화가 끝났어요 · 10초');

  // 수신 상태에서는 accepted-local 이 아니면 active 가 되지 않는다
  const notAccepted = reduceCallSession(incomingState(), { type: 'peers', count: 2 }, 3200);
  assert.equal(notAccepted.phase, 'incoming');
});

test('상태 전이 — 내가 종료(ended-local) 하면 수락 시각부터의 경과로 문구를 만든다', () => {
  let s = outgoingState();
  s = reduceCallSession(s, { type: 'signal', signal: SIGNAL('accept', { acceptedAt: 2000 }) }, 2100);
  s = reduceCallSession(s, { type: 'peers', count: 2 }, 2300);
  s = reduceCallSession(s, { type: 'ended-local', at: 152_000 }, 152_000);
  assert.equal(s.phase, 'ended');
  assert.equal(s.endText, '통화가 끝났어요 · 2분 30초');
  assert.equal(callElapsedMs(s, 999_999), 150_000);
});

test('경과 시간: 수락 전에는 0, 진행 중에는 now 까지', () => {
  assert.equal(callElapsedMs(null, 5000), 0);
  assert.equal(callElapsedMs(outgoingState(), 5000), 0);
  const active = { ...incomingState(), phase: 'active', acceptedAt: 2000 };
  assert.equal(callElapsedMs(active, 27_500), 25_500);
  assert.equal(callElapsedMs(active, 1000), 0);
});

test('통화 타이밍 상수: 벨 45초 · 연결 대기 15초 · 종료 화면 1.6초', () => {
  assert.equal(CALL_RING_TIMEOUT_MS, 45_000);
  assert.equal(CALL_CONNECT_TIMEOUT_MS, 15_000);
  assert.equal(CALL_ENDED_DISMISS_MS, 1600);
});

/* ─────────── 오디오 ─────────── */

test('PCM 바이트 수: 100ms=3200 · 첫 조각 200ms · 이후 300ms', () => {
  assert.equal(CALL_AUDIO_RATE, 16000);
  assert.equal(callPcmBytesForMs(100), 3200);
  assert.equal(callPcmBytesForMs(CALL_PLAY_FIRST_CHUNK_MS), 6400);
  assert.equal(callPcmBytesForMs(CALL_PLAY_CHUNK_MS), 9600);
  assert.equal(callPcmBytesForMs(CALL_JITTER_MAX_MS), 48_000);
});

test('PcmChunkBuffer: 정확히 요청한 만큼 꺼내고 모자라면 null', () => {
  const buf = new PcmChunkBuffer();
  assert.equal(buf.take(6400), null);
  buf.push(new Uint8Array(3200).fill(1));
  assert.equal(buf.take(6400), null); // 아직 3200 뿐
  assert.equal(buf.byteLength, 3200);
  buf.push(new Uint8Array(3200).fill(2));
  const chunk = buf.take(6400);
  assert.equal(chunk.length, 6400);
  assert.equal(chunk[0], 1);
  assert.equal(chunk[3199], 1);
  assert.equal(chunk[3200], 2);
  assert.equal(chunk[6399], 2);
  assert.equal(buf.byteLength, 0);
});

test('PcmChunkBuffer: 조각 경계를 넘어 꺼내고 남은 건 다음 조각으로', () => {
  const buf = new PcmChunkBuffer();
  buf.push(new Uint8Array(3200).fill(7));
  buf.push(new Uint8Array(3200).fill(8));
  buf.push(new Uint8Array(3200).fill(9));
  const chunk = buf.take(6400);
  assert.equal(chunk.length, 6400);
  assert.equal(chunk[0], 7);
  assert.equal(chunk[6399], 8);
  assert.equal(buf.byteLength, 3200);
  const next = buf.take(9600);
  assert.equal(next, null);
  buf.push(new Uint8Array(6400).fill(10));
  const full = buf.take(9600);
  assert.equal(full.length, 9600);
  assert.equal(full[0], 9);
  assert.equal(full[3200], 10);
  assert.equal(buf.byteLength, 0);
});

test('PcmChunkBuffer: 홀수 바이트는 버리고, dropOldest 는 오래된 것부터 버린다', () => {
  const buf = new PcmChunkBuffer();
  buf.push(new Uint8Array(3).fill(5)); // 2바이트만 남는다
  assert.equal(buf.byteLength, 2);
  buf.push(new Uint8Array(0));
  assert.equal(buf.byteLength, 2);

  buf.clear();
  buf.push(new Uint8Array(3200).fill(1));
  buf.push(new Uint8Array(3200).fill(2));
  buf.push(new Uint8Array(3200).fill(3));
  // 8000 바이트 이하로 → 9600-8000=1600 만큼 맨 앞(1)에서 버린다
  const dropped = buf.dropOldest(8000);
  assert.equal(dropped, 1600);
  assert.equal(buf.byteLength, 8000);
  const out = buf.take(8000);
  assert.equal(out.length, 8000);
  // 1의 남은 1600바이트 뒤에 2, 3 이 이어진다
  assert.equal(out[0], 1);
  assert.equal(out[1599], 1);
  assert.equal(out[1600], 2);
  assert.equal(out[4799], 2);
  assert.equal(out[4800], 3);
  assert.equal(out[7999], 3);

  // 이미 상한 이하면 아무것도 버리지 않는다
  assert.equal(buf.dropOldest(8000), 0);
  buf.push(new Uint8Array(9600));
  assert.equal(buf.dropOldest(8000), 1600);
  assert.equal(buf.byteLength, 8000);
  buf.clear();
  assert.equal(buf.byteLength, 0);
});

test('streamBufferToPcm16: 16kHz 모노는 그대로, 48kHz 스테레오는 다운믹스·리샘플', () => {
  // 16kHz · int16 mono — 그대로 나온다
  const pcm = new Uint8Array(3200);
  const view = new DataView(pcm.buffer);
  for (let i = 0; i < 1600; i += 1) view.setInt16(i * 2, (i % 100) * 10, true);
  const same = streamBufferToPcm16(pcm.buffer, 16000, 1, 16000);
  assert.deepEqual(Array.from(same), Array.from(pcm));

  // 빈 버퍼 → null
  assert.equal(streamBufferToPcm16(new ArrayBuffer(0), 16000, 1, 16000), null);

  // 48kHz 스테레오 100ms(9600샘플 · 19200바이트) → 16kHz 모노 100ms(1600샘플 · 3200바이트)
  const stereo = new ArrayBuffer(19200);
  const sview = new DataView(stereo);
  for (let i = 0; i < 9600; i += 1) {
    sview.setInt16(i * 2, 1000, true);
  }
  const mono16 = streamBufferToPcm16(stereo, 48000, 2, 16000);
  assert.equal(mono16.length, 3200);
  const outView = new DataView(mono16.buffer, mono16.byteOffset, mono16.byteLength);
  assert.equal(outView.getInt16(0, true), 1000);
});

test('buildCallWavBytes: 44바이트 WAV 헤더 + 16kHz PCM', () => {
  const pcm = new Uint8Array(3200).fill(0x11);
  const wav = buildCallWavBytes(pcm);
  assert.equal(wav.length, 44 + 3200);
  const ascii = (offset, len) => String.fromCharCode(...wav.subarray(offset, offset + len));
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(36, 4), 'data');
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000); // sample rate
  assert.equal(view.getUint16(34, true), 16); // 16bit
  assert.equal(view.getUint32(40, true), 3200); // data 크기
  assert.equal(wav[44], 0x11);
});

/* ─────────── 신호 버스 ─────────── */

test('신호 버스: 구독자에게 검증된 통화 신호만 넘기고 해제된다', () => {
  const seen = [];
  const unsubscribe = subscribeCallSignal((sig) => seen.push(sig));
  assert.equal(callSignalListenerCount(), 1);

  assert.equal(publishCallSignal({ type: 'room', event: 'message' }), null);
  assert.equal(seen.length, 0);

  const sent = publishCallSignal({
    type: 'call',
    action: 'invite',
    callId: 'call_abcdefgh',
    roomId: 'room_1',
    fromName: '김철수',
  });
  assert.equal(sent?.action, 'invite');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].fromName, '김철수');

  // 한 구독자가 던져도 다른 구독자는 받는다
  const second = [];
  const bad = subscribeCallSignal(() => {
    throw new Error('boom');
  });
  const good = subscribeCallSignal((sig) => second.push(sig));
  publishCallSignal({ type: 'call', action: 'end', callId: 'call_abcdefgh', roomId: 'room_1', durationMs: 1000 });
  assert.equal(seen.length, 2);
  assert.equal(second.length, 1);

  bad();
  good();
  unsubscribe();
  assert.equal(callSignalListenerCount(), 0);
});
