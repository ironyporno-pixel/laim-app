// 실행: node --experimental-strip-types --test tests/liveAudio.test.mjs
// 실시간 마이크 PCM(16kHz · 16bit mono) 변환 — 인코딩 · 다운믹스 · 리샘플 · RMS · Gemini Live 메시지
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LIVE_AUDIO_INPUT_CHUNK_MS,
  LIVE_AUDIO_INPUT_MIME,
  LIVE_AUDIO_INPUT_RATE,
  LIVE_MIC_SPEECH_HITS,
  LIVE_MIC_SPEECH_RMS,
  LIVE_MIC_RESUME_DELAY_MS,
  LIVE_MIC_DENIED_MESSAGE,
  LIVE_MIC_FALLBACK_MESSAGE,
  LIVE_MIC_UNSUPPORTED_MESSAGE,
  downmixToMono,
  int16Rms,
  int16ToPcmBytes,
  isSpeechLevel,
  livePhaseBadge,
  pcmBytesToInt16,
  pcmChunkFromStream,
  resampleMonoInt16,
  buildLiveAudioMessage,
  base64ToBytes,
  serializeLiveMessage,
} from '../src/domain/geminiLive.ts';

const int16 = (samples) => Int16Array.from(samples);

function bytesOf(samples) {
  return int16ToPcmBytes(int16(samples));
}

test('실시간 마이크 상수: 16kHz · 100ms 청크 · 말 감지 임계값 · 안내 문구', () => {
  assert.equal(LIVE_AUDIO_INPUT_RATE, 16000);
  assert.equal(LIVE_AUDIO_INPUT_MIME, 'audio/pcm;rate=16000');
  assert.equal(LIVE_AUDIO_INPUT_CHUNK_MS, 100);
  assert.equal(LIVE_MIC_SPEECH_RMS, 600);
  assert.equal(LIVE_MIC_SPEECH_HITS, 2);
  assert.equal(LIVE_MIC_RESUME_DELAY_MS, 350);
  assert.match(LIVE_MIC_DENIED_MESSAGE, /마이크 권한/);
  assert.match(LIVE_MIC_FALLBACK_MESSAGE, /질문/);
  assert.match(LIVE_MIC_UNSUPPORTED_MESSAGE, /실시간 듣기/);
});

test('int16ToPcmBytes · pcmBytesToInt16: little-endian 16bit 왕복 · 음수 · 홀수 꼬리', () => {
  const samples = [0, 1, -1, 258, -258, 32767, -32768, 1000, -1000];
  const bytes = int16ToPcmBytes(int16(samples));
  assert.equal(bytes.length, samples.length * 2);
  // 258 = 0x0102 → [0x02, 0x01] · -258 = 0xfefe → [0xfe, 0xfe]
  assert.deepEqual(Array.from(bytes.slice(6, 10)), [0x02, 0x01, 0xfe, 0xfe]);

  const back = pcmBytesToInt16(bytes);
  assert.deepEqual(Array.from(back), samples);

  // 홀수 바이트 꼬리는 버린다
  const odd = new Uint8Array([0x10, 0x00, 0x20]);
  assert.deepEqual(Array.from(pcmBytesToInt16(odd)), [16]);
  assert.deepEqual(Array.from(pcmBytesToInt16(new Uint8Array(0))), []);

  // ArrayBuffer 도 받는다
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  assert.deepEqual(Array.from(pcmBytesToInt16(ab)), samples);
});

test('downmixToMono: 인터리브 스테레오를 채널 평균으로 · 모노는 그대로 · 클리핑 없음', () => {
  // [L, R] = [1000, 3000] → 2000 · [2000, 4000] → 3000
  const stereo = int16([1000, 3000, 2000, 4000, -1000, -3000]);
  assert.deepEqual(Array.from(downmixToMono(stereo, 2)), [2000, 3000, -2000]);
  const mono = int16([1, 2, 3]);
  assert.equal(downmixToMono(mono, 1), mono);
  // [32767, 32767] → 32767 (범위 안) · 반올림
  assert.deepEqual(Array.from(downmixToMono(int16([32767, 32767, 1, 2]), 2)), [32767, 2]);
});

test('resampleMonoInt16: 48kHz → 16kHz 는 묶음 평균(인수 3) 데시메이션', () => {
  const src = int16([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const out = resampleMonoInt16(src, 48000, 16000);
  assert.deepEqual(Array.from(out), [2, 5, 8]);
  // 남는 꼬리는 버린다
  assert.equal(resampleMonoInt16(new Int16Array(10), 48000, 16000).length, 3);

  // 반올림: 0.333 → 0, 0.667 → 1
  assert.deepEqual(Array.from(resampleMonoInt16(int16([0, 0, 1, 0, 0, 2]), 48000, 16000)), [0, 1]);
  // 32kHz(인수 2) · 24kHz(인수 1.5 → 비정수는 선형 보간)
  assert.deepEqual(Array.from(resampleMonoInt16(int16([10, 20, 30, 40]), 32000, 16000)), [15, 35]);
  assert.equal(resampleMonoInt16(new Int16Array(3200), 32000, 16000).length, 1600);
});

test('resampleMonoInt16: 같으면 그대로 · 44.1kHz → 16kHz 선형 보간 · 8kHz → 16kHz 업샘플', () => {
  const same = int16([1, 2, 3]);
  assert.equal(resampleMonoInt16(same, 16000, 16000), same);

  // 1초(44100개) → 16000개. 값이 i 라서 선형 보간 결과는 round(i * 44100/16000)
  const ramp = Int16Array.from({ length: 4410 }, (_, i) => i);
  const out = resampleMonoInt16(ramp, 44100, 16000);
  assert.equal(out.length, 1600);
  assert.equal(out[0], 0);
  assert.equal(out[1], Math.round(2.75625));
  assert.equal(out[1599], Math.round(1599 * 2.75625));
  for (let i = 1; i < out.length; i++) assert.ok(out[i] >= out[i - 1]);

  // 8kHz → 16kHz: 사이 값을 선형 보간으로 채운다 (마지막 샘플은 유지)
  const up = resampleMonoInt16(int16([0, 100, 200, 300]), 8000, 16000);
  assert.deepEqual(Array.from(up), [0, 50, 100, 150, 200, 250, 300, 300]);
  // 16kHz → 8kHz 비정수 아님(인수 2) → 평균
  assert.deepEqual(Array.from(resampleMonoInt16(int16([10, 20, 30, 40]), 16000, 8000)), [15, 35]);

  assert.equal(resampleMonoInt16(new Int16Array(0), 48000, 16000).length, 0);
  assert.equal(resampleMonoInt16(int16([1, 2]), 0, 16000).length, 2);
});

test('int16Rms · isSpeechLevel: 무음 0 · 일정 진폭은 진폭 그대로 · 임계값 판정', () => {
  assert.equal(int16Rms(int16([])), 0);
  assert.equal(int16Rms(int16([0, 0, 0, 0])), 0);
  assert.equal(int16Rms(int16([1000, 1000, 1000])), 1000);
  assert.equal(int16Rms(int16([-1000, 1000, -1000, 1000])), 1000);
  assert.ok(Math.abs(int16Rms(int16([3000, -4000])) - Math.sqrt((3000 * 3000 + 4000 * 4000) / 2)) < 1e-6);

  assert.equal(isSpeechLevel(LIVE_MIC_SPEECH_RMS), true);
  assert.equal(isSpeechLevel(LIVE_MIC_SPEECH_RMS - 1), false);
  assert.equal(isSpeechLevel(5000), true);
  assert.equal(isSpeechLevel(NaN), false);
});

test('pcmChunkFromStream: 16kHz mono 버퍼는 그대로 base64 · 100ms = 3200바이트', () => {
  // 100ms = 1600샘플 = 3200바이트 (진폭 1000 사인파 대신 상수로 RMS 확인)
  const samples = new Int16Array(1600).fill(1000);
  const bytes = int16ToPcmBytes(samples);
  assert.equal(bytes.length, 3200);

  const chunk = pcmChunkFromStream(bytes.buffer, 16000, 1, LIVE_AUDIO_INPUT_RATE);
  assert.ok(chunk);
  assert.equal(chunk.resampled, false);
  assert.equal(chunk.byteLength, 3200);
  assert.equal(chunk.sampleCount, 1600);
  assert.equal(chunk.rms, 1000);
  assert.equal(chunk.pcmBase64, Buffer.from(bytes).toString('base64'));
  // 우리 base64 디코더로 왕복해도 원본 바이트
  assert.deepEqual(Array.from(base64ToBytes(chunk.pcmBase64)), Array.from(bytes));
});

test('pcmChunkFromStream: 48kHz 스테레오 버퍼 → 16kHz mono 로 다운믹스·리샘플', () => {
  // 300프레임(48kHz에서 6.25ms) · 스테레오 L=1000, R=3000 → 모노 2000 → 인수 3 평균 → 100샘플 모두 2000
  const frames = 300;
  const interleaved = new Int16Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    interleaved[i * 2] = 1000;
    interleaved[i * 2 + 1] = 3000;
  }
  const chunk = pcmChunkFromStream(interleaved.buffer, 48000, 2, 16000);
  assert.ok(chunk);
  assert.equal(chunk.resampled, true);
  assert.equal(chunk.sampleCount, 100);
  assert.equal(chunk.byteLength, 200);
  assert.equal(chunk.rms, 2000); // RMS 는 다운믹스 뒤(리샘플 전) 값
  const decoded = pcmBytesToInt16(base64ToBytes(chunk.pcmBase64));
  assert.equal(decoded.length, 100);
  assert.ok(Array.from(decoded).every((v) => v === 2000));
});

test('pcmChunkFromStream: 44.1kHz mono · DataView(오프셋 있는 뷰) · 빈 입력은 null', () => {
  const ramp = Int16Array.from({ length: 4410 }, (_, i) => Math.min(i, 32767));
  const chunk = pcmChunkFromStream(ramp.buffer, 44100, 1, 16000);
  assert.ok(chunk);
  assert.equal(chunk.resampled, true);
  assert.equal(chunk.sampleCount, 1600);
  assert.equal(chunk.byteLength, 3200);

  // ArrayBufferView — 앞뒤 여분이 있는 뷰에서도 그 부분만 읽는다
  const backing = new ArrayBuffer(12);
  const dv = new DataView(backing);
  dv.setInt16(2, 1111, true);
  dv.setInt16(4, -2222, true);
  const view = new DataView(backing, 2, 4);
  const fromView = pcmChunkFromStream(view, 16000, 1, 16000);
  assert.ok(fromView);
  assert.equal(fromView.sampleCount, 2);
  assert.deepEqual(Array.from(pcmBytesToInt16(base64ToBytes(fromView.pcmBase64))), [1111, -2222]);

  assert.equal(pcmChunkFromStream(new ArrayBuffer(0), 16000, 1, 16000), null);
  assert.equal(pcmChunkFromStream(new Uint8Array([1]).buffer, 16000, 1, 16000), null);
  // 샘플레이트를 모르면(0) 대상 레이트로 보고 그대로 통과
  const unknownRate = pcmChunkFromStream(bytesOf([500, 500]).buffer, 0, 1, 16000);
  assert.ok(unknownRate);
  assert.equal(unknownRate.resampled, false);
  assert.deepEqual(Array.from(pcmBytesToInt16(base64ToBytes(unknownRate.pcmBase64))), [500, 500]);
});

test('마이크 청크 → buildLiveAudioMessage → 직렬화하면 realtimeInput.audio(16kHz PCM16)', () => {
  const bytes = bytesOf([1234, -2345, 3456, -4567]);
  const chunk = pcmChunkFromStream(bytes.buffer, 16000, 1, LIVE_AUDIO_INPUT_RATE);
  const msg = buildLiveAudioMessage(chunk.pcmBase64, LIVE_AUDIO_INPUT_RATE);
  assert.equal(msg.realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');
  assert.equal(msg.realtimeInput.audio.data, chunk.pcmBase64);
  const parsed = JSON.parse(serializeLiveMessage(msg));
  assert.deepEqual(parsed, {
    realtimeInput: { audio: { data: chunk.pcmBase64, mimeType: 'audio/pcm;rate=16000' } },
  });
  // 서버로 보낸 base64 를 풀면 원래 PCM 그대로
  assert.deepEqual(Array.from(pcmBytesToInt16(base64ToBytes(parsed.realtimeInput.audio.data))), [1234, -2345, 3456, -4567]);
});

test('livePhaseBadge: 실시간 마이크가 듣는 중이면 listening 배지를 「듣는 중…」으로', () => {
  assert.equal(livePhaseBadge('listening', { micLive: true }).label, '듣는 중…');
  assert.equal(livePhaseBadge('listening', { micLive: true }).color, '#C8FF3E');
  // 옵션이 없으면 기존과 같다 (하위 호환)
  assert.equal(livePhaseBadge('listening').label, '카메라 보는 중');
  assert.equal(livePhaseBadge('listening', { micLive: false }).label, '카메라 보는 중');
  assert.equal(livePhaseBadge('speaking', { micLive: true }).label, 'AI가 말하는 중');
});
