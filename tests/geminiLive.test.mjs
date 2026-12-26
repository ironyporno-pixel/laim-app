// 실행: node --experimental-strip-types --test tests/geminiLive.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LIVE_AUDIO_INPUT_MIME,
  LIVE_AUDIO_INPUT_RATE,
  LIVE_AUDIO_OUTPUT_MIME,
  LIVE_AUDIO_OUTPUT_RATE,
  LIVE_CAPTION_MAX_CHARS,
  LIVE_FRAME_INTERVAL_MS,
  LIVE_FRAME_MAX_SIDE,
  LIVE_FRAME_QUALITY,
  LIVE_MIC_RESUME_DELAY_MS,
  LIVE_OPENING_TEXT,
  LIVE_PLAY_FIRST_SEGMENT_MS,
  LIVE_PLAY_NEXT_SEGMENT_MS,
  LIVE_QUESTION_CHIPS,
  LIVE_SETUP_TIMEOUT_MS,
  LIVE_SOCKET_CLOSED_MESSAGE,
  LIVE_TOKEN_EXPIRED_MESSAGE,
  LIVE_USER_CAPTION_MAX_CHARS,
  appendCaption,
  appendUserCaption,
  base64ToBytes,
  buildLiveAudioMessage,
  buildLiveAudioStreamEndMessage,
  buildLiveSetupMessage,
  buildLiveSocketUrlFromToken,
  buildLiveTextMessage,
  buildLiveVideoMessage,
  buildPcmWavBase64,
  buildPcmWavBytes,
  buildWavHeader,
  bytesToBase64,
  concatBytes,
  liveCaptionPlaceholder,
  liveCaptionText,
  livePhaseBadge,
  liveSocketCloseMessage,
  maskLiveToken,
  parseLiveServerMessage,
  parsePcmRateFromMime,
  pcmBytesToMs,
  pcmMsToBytes,
  pcmWavDataUri,
  redactLiveSecret,
  serializeLiveMessage,
  shouldStartSegment,
} from '../src/domain/geminiLive.ts';
import { LIVE_WS_URL, MappingDiagnoseError } from '../src/domain/projectionMapping.ts';

const ascii = (bytes, start, len) => String.fromCharCode(...bytes.slice(start, start + len));
const u32 = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
const u16 = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);

/* ─────────────────────────── 상수 ─────────────────────────── */

test('상수: 프레임 간격·품질·오디오 규격·재생 조각·질문 칩', () => {
  assert.equal(LIVE_FRAME_INTERVAL_MS, 1800);
  assert.equal(LIVE_FRAME_MAX_SIDE, 960);
  assert.equal(LIVE_FRAME_QUALITY, 0.35);
  assert.equal(LIVE_AUDIO_INPUT_RATE, 16000);
  assert.equal(LIVE_AUDIO_OUTPUT_RATE, 24000);
  assert.equal(LIVE_AUDIO_INPUT_MIME, 'audio/pcm;rate=16000');
  assert.equal(LIVE_AUDIO_OUTPUT_MIME, 'audio/pcm;rate=24000');
  assert.ok(LIVE_PLAY_FIRST_SEGMENT_MS > LIVE_PLAY_NEXT_SEGMENT_MS);
  assert.equal(LIVE_PLAY_FIRST_SEGMENT_MS, 500);
  assert.equal(LIVE_PLAY_NEXT_SEGMENT_MS, 250);
  assert.equal(LIVE_MIC_RESUME_DELAY_MS, 350);
  assert.equal(LIVE_SETUP_TIMEOUT_MS, 10000);
  assert.ok(LIVE_QUESTION_CHIPS.length >= 3);
  assert.ok(LIVE_QUESTION_CHIPS.every((q) => typeof q === 'string' && q.length > 0));
  assert.match(LIVE_OPENING_TEXT, /인사/);
  assert.equal(LIVE_CAPTION_MAX_CHARS, 220);
  assert.equal(LIVE_USER_CAPTION_MAX_CHARS, 80);
});

/* ─────────────────────────── base64 ─────────────────────────── */

test('bytesToBase64 · base64ToBytes: 길이 0~7 과 큰 버퍼 모두 Buffer 결과와 같고 왕복한다', () => {
  for (let len = 0; len <= 7; len++) {
    const bytes = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) & 0xff);
    const mine = bytesToBase64(bytes);
    assert.equal(mine, Buffer.from(bytes).toString('base64'), `len=${len}`);
    assert.deepEqual(Array.from(base64ToBytes(mine)), Array.from(bytes), `roundtrip len=${len}`);
  }
  const big = Uint8Array.from({ length: 24001 }, (_, i) => (i * 131 + (i >> 3)) & 0xff);
  assert.equal(bytesToBase64(big), Buffer.from(big).toString('base64'));
  assert.deepEqual(base64ToBytes(Buffer.from(big).toString('base64')), big);
  // ArrayBuffer 를 그대로 넘겨도 된다
  assert.equal(bytesToBase64(big.buffer.slice(0, 5)), Buffer.from(big.slice(0, 5)).toString('base64'));
});

test('base64ToBytes: 줄바꿈·공백·URL-safe 문자를 견디고 "=" 뒤는 읽지 않는다', () => {
  const bytes = Uint8Array.from([251, 255, 190, 0, 1]);
  const standard = Buffer.from(bytes).toString('base64'); // "+/++AAE=" 형태
  assert.deepEqual(base64ToBytes(standard), bytes);
  const wrapped = standard.match(/.{1,3}/g).join('\n ');
  assert.deepEqual(base64ToBytes(wrapped), bytes);
  const urlSafe = standard.replace(/\+/g, '-').replace(/\//g, '_');
  assert.deepEqual(base64ToBytes(urlSafe), bytes);
  assert.deepEqual(base64ToBytes(''), new Uint8Array(0));
  // '=' 뒤에 쓰레기가 있어도 앞의 전체 블록까지만 읽는다
  assert.deepEqual(base64ToBytes('AA==AAAA'), Uint8Array.from([0]));
});

/* ─────────────────────────── WAV 헤더 ─────────────────────────── */

test('buildWavHeader: 44바이트 RIFF/WAVE/PCM 헤더 필드', () => {
  const header = buildWavHeader(96000, 24000, 1);
  assert.equal(header.length, 44);
  assert.equal(ascii(header, 0, 4), 'RIFF');
  assert.equal(u32(header, 4), 36 + 96000);
  assert.equal(ascii(header, 8, 4), 'WAVE');
  assert.equal(ascii(header, 12, 4), 'fmt ');
  assert.equal(u32(header, 16), 16);
  assert.equal(u16(header, 20), 1); // PCM
  assert.equal(u16(header, 22), 1); // mono
  assert.equal(u32(header, 24), 24000);
  assert.equal(u32(header, 28), 24000 * 2); // byteRate
  assert.equal(u16(header, 32), 2); // blockAlign = 채널 1 × 2바이트
  assert.equal(u16(header, 34), 16); // bits per sample
  assert.equal(ascii(header, 36, 4), 'data');
  assert.equal(u32(header, 40), 96000);
});

test('buildWavHeader: 스테레오·임의 샘플레이트도 blockAlign · byteRate 가 맞는다', () => {
  const header = buildWavHeader(1000, 16000, 2);
  assert.equal(u16(header, 22), 2);
  assert.equal(u32(header, 28), 16000 * 4);
  assert.equal(u16(header, 32), 4);
  assert.equal(u32(header, 40), 1000);
  assert.equal(u32(header, 4), 1036);
});

test('buildPcmWavBytes: PCM 을 44바이트 뒤에 그대로 붙이고 홀수 바이트는 잘라 낸다', () => {
  const pcm = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const wav = buildPcmWavBytes(pcm, 24000, 1);
  assert.equal(wav.length, 44 + 8);
  assert.deepEqual(Array.from(wav.slice(44)), Array.from(pcm));
  assert.equal(u32(wav, 40), 8);
  assert.equal(wav.buffer.byteLength, 52); // DataView 가 정확히 이 슬라이스만 본다
  // ArrayBuffer 입력도 받는다
  const wav2 = buildPcmWavBytes(pcm.buffer, 24000, 1);
  assert.deepEqual(Array.from(wav2), Array.from(wav));
  // 홀수 길이 → 16-bit 샘플 반쪽은 버린다
  const odd = buildPcmWavBytes(Uint8Array.from([9, 8, 7]), 24000, 1);
  assert.equal(odd.length, 44 + 2);
  assert.equal(u32(odd, 40), 2);
  assert.deepEqual(Array.from(odd.slice(44)), [9, 8]);
  // 빈 입력도 유효한 44바이트 WAV
  const empty = buildPcmWavBytes(new Uint8Array(0));
  assert.equal(empty.length, 44);
  assert.equal(u32(empty, 40), 0);
  assert.equal(u32(empty, 4), 36);
});

test('buildPcmWavBase64 · pcmWavDataUri: WAV 바이트의 base64 와 data URI', () => {
  const pcm = Uint8Array.from({ length: 4800 }, (_, i) => (i * 13) & 0xff); // 0.1초 @24kHz
  const b64 = buildPcmWavBase64(pcm, 24000, 1);
  const bytes = base64ToBytes(b64);
  assert.equal(bytes.length, 44 + 4800);
  assert.equal(ascii(bytes, 0, 4), 'RIFF');
  assert.equal(u32(bytes, 24), 24000);
  assert.equal(u32(bytes, 40), 4800);
  assert.deepEqual(Array.from(bytes.slice(44)), Array.from(pcm));
  assert.equal(pcmWavDataUri(pcm, 24000, 1), `data:audio/wav;base64,${b64}`);
});

test('concatBytes: 여러 조각을 순서대로 이어 붙인다', () => {
  const merged = concatBytes([Uint8Array.from([1, 2]), new Uint8Array(0), Uint8Array.from([3, 4, 5])]);
  assert.deepEqual(Array.from(merged), [1, 2, 3, 4, 5]);
  assert.equal(concatBytes([]).length, 0);
});

/* ─────────────────────────── 길이 ↔ 시간 · 재생 조각 ─────────────────────────── */

test('pcmBytesToMs · pcmMsToBytes: 24kHz 16-bit mono 기준', () => {
  assert.equal(pcmBytesToMs(48000, 24000, 1), 1000);
  assert.equal(pcmBytesToMs(24000, 24000, 1), 500);
  assert.equal(pcmBytesToMs(0, 24000, 1), 0);
  assert.equal(pcmBytesToMs(100, 0, 1), 0);
  assert.equal(pcmMsToBytes(1000, 24000, 1), 48000);
  assert.equal(pcmMsToBytes(500, 24000, 1), 24000);
  assert.equal(pcmMsToBytes(100, 16000, 1), 3200);
  assert.equal(pcmMsToBytes(-5, 24000, 1), 0);
  // 왕복
  assert.equal(pcmBytesToMs(pcmMsToBytes(250, 24000, 1), 24000, 1), 250);
});

test('shouldStartSegment: 첫 조각 500ms · 다음 조각 250ms · turnComplete 면 남은 양과 무관하게 시작', () => {
  // 24kHz 16bit — 48000바이트 = 1초
  assert.equal(shouldStartSegment(0, 24000, false, true), false);
  assert.equal(shouldStartSegment(24000, 24000, false, true), true); // 500ms
  assert.equal(shouldStartSegment(23998, 24000, false, true), false); // 499.96ms
  assert.equal(shouldStartSegment(23998, 24000, false, false), true); // 다음 조각은 250ms 기준
  assert.equal(shouldStartSegment(11998, 24000, false, false), false);
  assert.equal(shouldStartSegment(12000, 24000, false, false), true);
  assert.equal(shouldStartSegment(2, 24000, true, true), true); // turnComplete 뒤 남은 1샘플
  assert.equal(shouldStartSegment(2, 24000, true, false), true);
  assert.equal(shouldStartSegment(0, 24000, true, true), false);
  assert.equal(shouldStartSegment(100, 0, false, true), false); // 샘플레이트 이상
});

/* ─────────────────────────── 메시지 빌더 ─────────────────────────── */

test('buildLiveSetupMessage: 빈 setup 객체만 보낸다 (설정은 서버 토큰에 잠김)', () => {
  const msg = buildLiveSetupMessage();
  assert.deepEqual(msg, { setup: {} });
  assert.equal(serializeLiveMessage(msg), '{"setup":{}}');
});

test('buildLiveVideoMessage: realtimeInput.video { data, mimeType: image/jpeg }', () => {
  const msg = buildLiveVideoMessage('QUJD', 'image/jpeg');
  assert.deepEqual(msg, { realtimeInput: { video: { data: 'QUJD', mimeType: 'image/jpeg' } } });
  assert.equal(buildLiveVideoMessage('x').realtimeInput.video.mimeType, 'image/jpeg');
  assert.equal(JSON.parse(serializeLiveMessage(msg)).realtimeInput.video.data, 'QUJD');
});

test('buildLiveAudioMessage: realtimeInput.audio { data, mimeType: audio/pcm;rate=16000 }', () => {
  const msg = buildLiveAudioMessage('UENN');
  assert.deepEqual(msg, { realtimeInput: { audio: { data: 'UENN', mimeType: 'audio/pcm;rate=16000' } } });
  assert.equal(buildLiveAudioMessage('x', 8000).realtimeInput.audio.mimeType, 'audio/pcm;rate=8000');
  assert.deepEqual(buildLiveAudioStreamEndMessage(), { realtimeInput: { audioStreamEnd: true } });
});

test('buildLiveTextMessage: clientContent.turns 한 턴 + turnComplete, 앞뒤 공백은 정리', () => {
  const msg = buildLiveTextMessage('  지금 화면 어때요?  ');
  assert.deepEqual(msg, {
    clientContent: { turns: [{ role: 'user', parts: [{ text: '지금 화면 어때요?' }] }], turnComplete: true },
  });
});

/* ─────────────────────────── 토큰 · 주소 정리 ─────────────────────────── */

test('buildLiveSocketUrlFromToken: auth_tokens/ 토큰만 wsUrl 에 붙이고 아니면 MappingDiagnoseError', () => {
  const url = buildLiveSocketUrlFromToken({ token: 'auth_tokens/abc/def', wsUrl: LIVE_WS_URL });
  assert.equal(url, `${LIVE_WS_URL}?access_token=${encodeURIComponent('auth_tokens/abc/def')}`);
  const custom = buildLiveSocketUrlFromToken({ token: 'auth_tokens/x', wsUrl: 'wss://x.example/ws' });
  assert.equal(custom, 'wss://x.example/ws?access_token=auth_tokens%2Fx');
  // wsUrl 이 비면 기본 주소
  assert.equal(buildLiveSocketUrlFromToken({ token: 'auth_tokens/x', wsUrl: '' }), `${LIVE_WS_URL}?access_token=auth_tokens%2Fx`);
  for (const bad of [null, undefined, {}, { token: '', wsUrl: LIVE_WS_URL }, { token: 'abc', wsUrl: LIVE_WS_URL }, { token: 'auth_token/x' }]) {
    assert.throws(
      () => buildLiveSocketUrlFromToken(bad),
      (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'gemini_invalid_response',
    );
  }
});

test('maskLiveToken · redactLiveSecret: 로그·오류 문구에 토큰 원문을 남기지 않는다', () => {
  assert.equal(maskLiveToken('auth_tokens/secret-abcd'), 'auth_tokens/…abcd');
  assert.equal(maskLiveToken(''), '');
  assert.equal(maskLiveToken(null), '');
  assert.equal(maskLiveToken('not-a-token'), '***(invalid)');
  const secret = 'auth_tokens/secret-abcd';
  const text = `wss://x/ws?access_token=${encodeURIComponent(secret)} failed ${secret} auth_tokens/other-1234`;
  const redacted = redactLiveSecret(text, secret);
  assert.ok(!redacted.includes('secret-abcd'));
  assert.ok(!redacted.includes('other-1234'));
  assert.match(redacted, /access_token=\[token\]/);
  assert.match(redacted, /auth_tokens\/\[token\]/);
  // 토큰 인자 없이도 auth_tokens/ 패턴은 가린다
  assert.ok(!redactLiveSecret(secret).includes('secret-abcd'));
  assert.equal(redactLiveSecret('평범한 오류'), '평범한 오류');
});

/* ─────────────────────────── 서버 메시지 파서 ─────────────────────────── */

test('parsePcmRateFromMime: rate=24000 을 읽고 없으면 기본값', () => {
  assert.equal(parsePcmRateFromMime('audio/pcm;rate=24000'), 24000);
  assert.equal(parsePcmRateFromMime('audio/pcm; rate=16000; channels=1'), 16000);
  assert.equal(parsePcmRateFromMime('audio/pcm'), 24000);
  assert.equal(parsePcmRateFromMime(undefined, 16000), 16000);
  assert.equal(parsePcmRateFromMime('audio/pcm;rate=0', 24000), 24000);
});

test('parseLiveServerMessage: setupComplete {}', () => {
  assert.deepEqual(parseLiveServerMessage('{"setupComplete":{}}'), [{ type: 'setupComplete' }]);
  assert.deepEqual(parseLiveServerMessage({ setupComplete: {} }), [{ type: 'setupComplete' }]);
});

test('parseLiveServerMessage: 출력 자막 + 오디오 inlineData + turnComplete 를 한 메시지에서 순서대로', () => {
  const msg = {
    serverContent: {
      outputTranscription: { text: '검은색 격자 ' },
      modelTurn: {
        parts: [
          { inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AAAA' } },
          { text: '보조 텍스트' },
          { thought: true, text: '생각은 읽지 않는다' },
          { inlineData: { data: 'BBBB' } },
        ],
      },
      generationComplete: true,
      turnComplete: true,
    },
  };
  const events = parseLiveServerMessage(JSON.stringify(msg));
  assert.deepEqual(events, [
    { type: 'transcript', source: 'output', text: '검은색 격자 ' },
    { type: 'audio', data: 'AAAA', mimeType: 'audio/pcm;rate=24000', sampleRate: 24000 },
    { type: 'text', text: '보조 텍스트' },
    { type: 'audio', data: 'BBBB', mimeType: 'audio/pcm;rate=24000', sampleRate: 24000 },
    { type: 'generationComplete' },
    { type: 'turnComplete' },
  ]);
});

test('parseLiveServerMessage: 실시간 응답 메시지 모양(자막만 · 오디오만 · 빈 parts)', () => {
  // 실제 프로브에서 받은 모양 — 자막 조각만 올 때
  const txOnly = { serverContent: { outputTranscription: { text: '패턴과' }, modelTurn: { parts: [] } } };
  assert.deepEqual(parseLiveServerMessage(txOnly), [{ type: 'transcript', source: 'output', text: '패턴과' }]);
  // 오디오 조각만 올 때
  const audioOnly = { serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'QkJC' } }] } } };
  assert.deepEqual(parseLiveServerMessage(audioOnly), [
    { type: 'audio', data: 'QkJC', mimeType: 'audio/pcm;rate=24000', sampleRate: 24000 },
  ]);
  // turnComplete 만
  assert.deepEqual(parseLiveServerMessage({ serverContent: { turnComplete: true } }), [{ type: 'turnComplete' }]);
  // 다른 샘플레이트
  const rate16 = { serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=16000', data: 'x' } }] } } };
  assert.equal(parseLiveServerMessage(rate16)[0].sampleRate, 16000);
});

test('parseLiveServerMessage: inputTranscription · interrupted · 빈 문자열 무시', () => {
  const events = parseLiveServerMessage({
    serverContent: {
      inputTranscription: { text: '오른쪽이 조금 올라가 보여요' },
      outputTranscription: { text: '' },
      interrupted: true,
    },
  });
  assert.deepEqual(events, [
    { type: 'transcript', source: 'input', text: '오른쪽이 조금 올라가 보여요' },
    { type: 'interrupted' },
  ]);
});

test('parseLiveServerMessage: goAway · error · 알 수 없는 메시지 · 깨진 JSON', () => {
  assert.deepEqual(parseLiveServerMessage({ goAway: { timeLeft: '30s' } }), [{ type: 'goAway', timeLeft: '30s' }]);
  assert.deepEqual(parseLiveServerMessage({ goAway: {} }), [{ type: 'goAway', timeLeft: undefined }]);
  assert.deepEqual(parseLiveServerMessage({ error: { code: 1007, message: 'Invalid argument' } }), [
    { type: 'error', message: 'Invalid argument', code: 1007 },
  ]);
  assert.deepEqual(parseLiveServerMessage({ error: { status: 'UNAUTHENTICATED' } }), [
    { type: 'error', message: 'UNAUTHENTICATED', code: undefined },
  ]);
  assert.deepEqual(parseLiveServerMessage({ error: {} }), [{ type: 'error', message: 'Gemini Live 오류가 났어요.', code: undefined }]);
  assert.deepEqual(parseLiveServerMessage({ sessionResumption: {} }), [{ type: 'unknown' }]);
  assert.deepEqual(parseLiveServerMessage('not json'), [{ type: 'unknown' }]);
  assert.deepEqual(parseLiveServerMessage(null), [{ type: 'unknown' }]);
  assert.deepEqual(parseLiveServerMessage(42), [{ type: 'unknown' }]);
  assert.deepEqual(parseLiveServerMessage('[]'), [{ type: 'unknown' }]);
});

/* ─────────────────────────── 자막 · 상태 ─────────────────────────── */

test('appendCaption: 조각을 이어 붙이고 공백을 정리하며, 길면 뒷부분만 남긴다', () => {
  assert.equal(appendCaption('', '검은색 격자 '), '검은색 격자 ');
  assert.equal(appendCaption('검은색 격자 ', '패턴과'), '검은색 격자 패턴과');
  assert.equal(appendCaption('검은색\n격자', '  패턴'), '검은색 격자 패턴');
  const long = '가'.repeat(300);
  const cut = appendCaption('', long);
  assert.equal(cut.length, LIVE_CAPTION_MAX_CHARS);
  assert.equal(appendCaption('앞부분', '나'.repeat(LIVE_CAPTION_MAX_CHARS), LIVE_CAPTION_MAX_CHARS), '나'.repeat(LIVE_CAPTION_MAX_CHARS));
  // 최대 글자 수보다 짧으면 그대로
  assert.equal(appendCaption('', '짧은 자막', 50), '짧은 자막');
});

test('appendUserCaption: 내가 한 말은 한 줄용으로 줄이고, 잘리면 앞에 … 를 붙인다', () => {
  assert.equal(appendUserCaption('', '오른쪽'), '오른쪽');
  assert.equal(appendUserCaption('오른쪽', ' 이 올라가요'), '오른쪽 이 올라가요');
  const long = appendUserCaption('', '가'.repeat(200));
  assert.equal(long.length, LIVE_USER_CAPTION_MAX_CHARS + 1);
  assert.ok(long.startsWith('…'));
});

test('livePhaseBadge: 상태별 배지 문구 · 색', () => {
  assert.equal(livePhaseBadge('requesting').label, '연결 중…');
  assert.equal(livePhaseBadge('connecting').label, '연결 중…');
  assert.equal(livePhaseBadge('listening').label, '듣고 있어요');
  assert.equal(livePhaseBadge('listening', { micOn: false }).label, '마이크 꺼짐');
  assert.equal(livePhaseBadge('listening', { micAvailable: false }).label, '카메라만 보는 중');
  assert.equal(livePhaseBadge('speaking').label, 'AI가 말하는 중');
  assert.equal(livePhaseBadge('paused').label, '일시정지');
  assert.equal(livePhaseBadge('error').label, '연결 끊김');
  assert.equal(livePhaseBadge('listening').color, '#4ADE80');
  for (const p of ['requesting', 'connecting', 'listening', 'speaking', 'paused', 'error']) {
    assert.ok(typeof livePhaseBadge(p).color === 'string' && livePhaseBadge(p).color.startsWith('#'));
  }
});

test('liveCaptionPlaceholder · liveCaptionText: 자막이 없으면 상태별 안내, 있으면 자막', () => {
  assert.match(liveCaptionPlaceholder('requesting'), /연결/);
  assert.match(liveCaptionPlaceholder('connecting'), /연결/);
  assert.match(liveCaptionPlaceholder('listening'), /프로젝터/);
  assert.match(liveCaptionPlaceholder('speaking'), /말하는 중/);
  assert.match(liveCaptionPlaceholder('paused'), /일시정지/);
  assert.match(liveCaptionPlaceholder('error'), /다시/);
  assert.equal(liveCaptionText('listening', '  오른쪽이 살짝 높아요  '), '오른쪽이 살짝 높아요');
  assert.equal(liveCaptionText('listening', ''), liveCaptionPlaceholder('listening'));
  assert.equal(liveCaptionText('speaking', null), liveCaptionPlaceholder('speaking'));
});

test('liveSocketCloseMessage: goAway 뒤 끊김이면 시간 만료 안내, 아니면 다시 연결 안내', () => {
  assert.equal(liveSocketCloseMessage(1000, true), LIVE_TOKEN_EXPIRED_MESSAGE);
  assert.equal(liveSocketCloseMessage(1006, true), LIVE_TOKEN_EXPIRED_MESSAGE);
  assert.equal(liveSocketCloseMessage(1000, false), LIVE_SOCKET_CLOSED_MESSAGE);
  assert.equal(liveSocketCloseMessage(1006, false), LIVE_SOCKET_CLOSED_MESSAGE);
  assert.equal(liveSocketCloseMessage(undefined, false), LIVE_SOCKET_CLOSED_MESSAGE);
  assert.equal(liveSocketCloseMessage(1001), LIVE_SOCKET_CLOSED_MESSAGE);
});
