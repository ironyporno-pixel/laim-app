// 실행: node --experimental-strip-types --test tests/geminiLive.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LIVE_AUDIO_INPUT_MIME,
  LIVE_AUDIO_INPUT_RATE,
  LIVE_AUDIO_OUTPUT_MIME,
  LIVE_AUDIO_OUTPUT_RATE,
  LIVE_CAPTION_MAX_CHARS,
  LIVE_FRAME_CAPTURE_QUALITY,
  LIVE_FRAME_INTERVAL_MS,
  LIVE_FRAME_MAX_BASE64_CHARS,
  LIVE_FRAME_MAX_SIDE,
  LIVE_FRAME_MIN_GAP_MS,
  LIVE_FRAME_QUALITY,
  LIVE_FRAME_REUSE_MAX_AGE_MS,
  LIVE_MIC_RESUME_DELAY_MS,
  LIVE_OPENING_TEXT,
  LIVE_PLAY_FIRST_SEGMENT_MS,
  LIVE_PLAY_NEXT_SEGMENT_MS,
  LIVE_QUESTION_CHIPS,
  LIVE_SCREEN_LOOK_NOTE,
  LIVE_SETUP_TIMEOUT_MS,
  LIVE_SOCKET_CLOSED_MESSAGE,
  LIVE_SPEECH_END_SILENCE_MS,
  LIVE_TOKEN_EXPIRED_MESSAGE,
  LIVE_USER_CAPTION_MAX_CHARS,
  LIVE_VIDEO_MEDIA_RESOLUTION,
  appendCaption,
  appendUserCaption,
  base64ToBytes,
  buildLiveAudioMessage,
  buildLiveAudioStreamEndMessage,
  buildLiveScreenQuestionText,
  buildLiveSetupMessage,
  buildLiveSocketUrlFromToken,
  buildLiveTextMessage,
  buildLiveVideoMessage,
  buildPcmWavBase64,
  buildPcmWavBytes,
  buildWavHeader,
  bytesToBase64,
  concatBytes,
  createLiveSpeechGate,
  decodeUtf8BytesFallback,
  isArrayBufferLike,
  isBlobLike,
  liveCaptionPlaceholder,
  liveCaptionText,
  liveFrameNextDelayMs,
  livePhaseBadge,
  liveSocketCloseMessage,
  liveVideoFrameGapOk,
  maskLiveToken,
  parseLiveServerMessage,
  parsePcmRateFromMime,
  pcmBytesToMs,
  pcmMsToBytes,
  pcmWavDataUri,
  readLiveSocketFrameText,
  redactLiveSecret,
  serializeLiveMessage,
  shouldStartSegment,
  stepLiveSpeechGate,
  utf8BytesToString,
  liveSocketFrameToText,
} from '../src/domain/geminiLive.ts';
import { LIVE_WS_URL, MappingDiagnoseError } from '../src/domain/projectionMapping.ts';

const ascii = (bytes, start, len) => String.fromCharCode(...bytes.slice(start, start + len));
const u32 = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
const u16 = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(offset, true);

/* ─────────────────────────── 상수 ─────────────────────────── */

test('상수: 프레임 간격·품질·오디오 규격·재생 조각·질문 칩', () => {
  // 2026-12-26 화면 인식 개선: 1800ms·960px·0.35 → 1200ms·1280px·0.55 (Gemini Live 1 FPS 한도 안)
  assert.equal(LIVE_FRAME_INTERVAL_MS, 1200);
  assert.equal(LIVE_FRAME_MAX_SIDE, 1280);
  assert.equal(LIVE_FRAME_QUALITY, 0.55);
  assert.ok(LIVE_FRAME_INTERVAL_MS >= 1000, 'Gemini Live 영상 입력 최대 1 FPS 를 넘지 않는다');
  assert.ok(LIVE_FRAME_MIN_GAP_MS >= 900 && LIVE_FRAME_MIN_GAP_MS <= 1000);
  assert.ok(LIVE_FRAME_CAPTURE_QUALITY > LIVE_FRAME_QUALITY);
  assert.ok(LIVE_FRAME_REUSE_MAX_AGE_MS > 0 && LIVE_FRAME_REUSE_MAX_AGE_MS < LIVE_FRAME_INTERVAL_MS);
  assert.ok(LIVE_FRAME_MAX_BASE64_CHARS >= 400_000 && LIVE_FRAME_MAX_BASE64_CHARS <= 1_000_000);
  assert.deepEqual(LIVE_VIDEO_MEDIA_RESOLUTION, { level: 'MEDIA_RESOLUTION_HIGH' });
  assert.ok(LIVE_SPEECH_END_SILENCE_MS > 0 && LIVE_SPEECH_END_SILENCE_MS < 1000);
  assert.equal(LIVE_AUDIO_INPUT_RATE, 16000);
  assert.equal(LIVE_AUDIO_OUTPUT_RATE, 24000);
  assert.equal(LIVE_AUDIO_INPUT_MIME, 'audio/pcm;rate=16000');
  assert.equal(LIVE_AUDIO_OUTPUT_MIME, 'audio/pcm;rate=24000');
  assert.ok(LIVE_PLAY_FIRST_SEGMENT_MS > LIVE_PLAY_NEXT_SEGMENT_MS);
  assert.equal(LIVE_PLAY_FIRST_SEGMENT_MS, 800);
  assert.equal(LIVE_PLAY_NEXT_SEGMENT_MS, 600);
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

test('shouldStartSegment: 첫 조각 800ms · 다음 조각 600ms · turnComplete·forceFlush 면 남은 양과 무관하게 시작', () => {
  // 24kHz 16bit — 48000바이트 = 1초
  assert.equal(shouldStartSegment(0, 24000, false, true), false);
  assert.equal(shouldStartSegment(38400, 24000, false, true), true); // 800ms
  assert.equal(shouldStartSegment(38398, 24000, false, true), false); // 799.96ms
  // 다음 조각은 600ms 기준 — 예전 250ms 문턱보다 커서 15초 응답을 20조각 안쪽으로 이어 붙인다
  assert.equal(shouldStartSegment(38398, 24000, false, false), true); // 799.96ms — 다음 조각 기준으로는 넘었다
  assert.equal(shouldStartSegment(28798, 24000, false, false), false); // 599.96ms
  assert.equal(shouldStartSegment(28800, 24000, false, false), true); // 600ms
  assert.equal(shouldStartSegment(2, 24000, true, true), true); // turnComplete 뒤 남은 1샘플
  assert.equal(shouldStartSegment(2, 24000, true, false), true);
  assert.equal(shouldStartSegment(0, 24000, true, true), false);
  // forceFlush — 재생 큐가 바닥난 뒤 문턱에 못 미치는 꼬리도 바로 이어 붙인다
  assert.equal(shouldStartSegment(19200, 24000, false, false, true), true); // 400ms 꼬리
  assert.equal(shouldStartSegment(2, 24000, false, true, true), true);
  assert.equal(shouldStartSegment(0, 24000, false, false, true), false);
  assert.equal(shouldStartSegment(100, 0, false, true), false); // 샘플레이트 이상
});

/* ─────────────────────────── 메시지 빌더 ─────────────────────────── */

test('실측 도착 트레이스(15초 응답 · 54조각 · 조각 사이 0~555ms)로 자를 때 — 새 문턱(800/600ms)은 조각 수를 절반으로 줄인다', () => {
  // 2026-12-26 라이브 토큰 실측: 6~8초 요청에 14.86초 분량이 54조각(40~560ms)으로
  // 총 14.1초에 걸쳐 도착 (실시간과 거의 같은 속도 · 5~9번째 조각 사이에 555ms 멈춤도 있었다)
  const gapsMs = [0, 30, 360, 27, 54, 18, 424, 6, 83, 62, 245, 236, 206, 512, 255, 230, 555, 361, 79, 244, 441, 232, 84, 402, 366, 234, 477, 242, 282, 437, 247, 332, 388, 252, 355, 267, 248, 229, 241, 320, 363, 235, 85, 478, 278, 243, 439, 322, 401, 237, 240, 331, 385];
  const chunkMs = [0, 0, 100, 160, 200, 320, 320, 240, 120, 320, 240, 240, 200, 520, 240, 240, 560, 360, 80, 240, 440, 240, 80, 400, 320, 280, 480, 240, 280, 440, 240, 320, 400, 240, 360, 280, 240, 240, 240, 320, 360, 240, 80, 480, 280, 240, 440, 320, 400, 240, 240, 320, 400, 40];
  assert.equal(gapsMs.length, chunkMs.length - 1);
  assert.equal(Math.max(...gapsMs), 555);
  let pending = 0;
  let cuts = 0;
  const cutMs = [];
  for (let i = 0; i < chunkMs.length; i++) {
    // gapsMs[i-1] 만큼은 도착이 없다 — 그 사이 재생 중인 큐만 흘러가고 pending 은 그대로다
    pending += pcmMsToBytes(chunkMs[i], LIVE_AUDIO_OUTPUT_RATE, 1);
    if (shouldStartSegment(pending, LIVE_AUDIO_OUTPUT_RATE, false, cuts === 0)) {
      cutMs.push(pcmBytesToMs(pending, LIVE_AUDIO_OUTPUT_RATE, 1));
      cuts += 1;
      pending = 0;
    }
  }
  // 예전 문턱(500/250ms)이면 34조각으로 잘려 15초에 33번 플레이어를 갈아끼웠다
  assert.equal(cuts, 18);
  assert.ok(cuts <= 20);
  assert.ok(cutMs[0] >= LIVE_PLAY_FIRST_SEGMENT_MS);
  assert.ok(cutMs.slice(1).every((ms) => ms >= LIVE_PLAY_NEXT_SEGMENT_MS));
  // 마지막 꼬리(문턱 아래)는 turnComplete/generationComplete 또는 큐 바닥(forceFlush) 때 바로 붙인다
  assert.ok(pending > 0);
  assert.equal(shouldStartSegment(pending, LIVE_AUDIO_OUTPUT_RATE, true, false), true);
  assert.equal(shouldStartSegment(pending, LIVE_AUDIO_OUTPUT_RATE, false, false, true), true);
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

test('buildLiveVideoMessage: mediaResolution(HIGH)을 주면 같은 realtimeInput 에 level 로 실린다 (실측 형식)', () => {
  const msg = buildLiveVideoMessage('QUJD', 'image/jpeg', LIVE_VIDEO_MEDIA_RESOLUTION);
  assert.deepEqual(msg, {
    realtimeInput: {
      video: { data: 'QUJD', mimeType: 'image/jpeg' },
      mediaResolution: { level: 'MEDIA_RESOLUTION_HIGH' },
    },
  });
  // null · undefined 면 예전 모양 그대로
  assert.deepEqual(buildLiveVideoMessage('QUJD', 'image/jpeg', null), {
    realtimeInput: { video: { data: 'QUJD', mimeType: 'image/jpeg' } },
  });
  assert.equal('mediaResolution' in buildLiveVideoMessage('QUJD', 'image/jpeg', undefined).realtimeInput, false);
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

test('buildLiveTextMessage: image 를 주면 같은 턴 parts 뒤에 inlineData(mimeType·data) 로 붙인다', () => {
  const msg = buildLiveTextMessage('지금 화면 어때요?', { data: 'QUJD', mimeType: 'image/jpeg' });
  assert.deepEqual(msg, {
    clientContent: {
      turns: [
        {
          role: 'user',
          parts: [{ text: '지금 화면 어때요?' }, { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } }],
        },
      ],
      turnComplete: true,
    },
  });
  // mimeType 생략 시 image/jpeg · 빈 data 는 붙이지 않는다
  assert.deepEqual(buildLiveTextMessage('질문', { data: 'QUJD' }).clientContent.turns[0].parts[1], {
    inlineData: { mimeType: 'image/jpeg', data: 'QUJD' },
  });
  assert.equal(buildLiveTextMessage('질문', { data: '' }).clientContent.turns[0].parts.length, 1);
  assert.equal(buildLiveTextMessage('질문', null).clientContent.turns[0].parts.length, 1);
});

test('buildLiveScreenQuestionText: 질문 앞에 화면 확인 지침을 붙이고, 빈 질문은 빈 문자열', () => {
  const out = buildLiveScreenQuestionText('  뭘 먼저 고치죠?  ');
  assert.equal(out, `${LIVE_SCREEN_LOOK_NOTE}\n뭘 먼저 고치죠?`);
  assert.match(LIVE_SCREEN_LOOK_NOTE, /화면/);
  assert.match(LIVE_SCREEN_LOOK_NOTE, /한 줄 확인/);
  assert.equal(buildLiveScreenQuestionText('   '), '');
  assert.equal(buildLiveScreenQuestionText(''), '');
});

test('liveFrameNextDelayMs: 캡처에 걸린 시간을 빼서 시작 간격을 1200ms 에 맞춘다', () => {
  assert.equal(liveFrameNextDelayMs(0), LIVE_FRAME_INTERVAL_MS);
  assert.equal(liveFrameNextDelayMs(400), 800);
  assert.equal(liveFrameNextDelayMs(1200), 0);
  assert.equal(liveFrameNextDelayMs(5000), 0);
  assert.equal(liveFrameNextDelayMs(-10), LIVE_FRAME_INTERVAL_MS);
  assert.equal(liveFrameNextDelayMs(Number.NaN), LIVE_FRAME_INTERVAL_MS);
  assert.equal(liveFrameNextDelayMs(300, 1000), 700);
});

test('liveVideoFrameGapOk: 첫 장은 보내고, 그 뒤로는 LIVE_FRAME_MIN_GAP_MS 안에 못 보낸다 (1 FPS 한도)', () => {
  assert.equal(liveVideoFrameGapOk(0, 1000), true);
  assert.equal(liveVideoFrameGapOk(1000, 1000 + LIVE_FRAME_MIN_GAP_MS - 1), false);
  assert.equal(liveVideoFrameGapOk(1000, 1000 + LIVE_FRAME_MIN_GAP_MS), true);
  assert.equal(liveVideoFrameGapOk(1000, 5000), true);
  assert.equal(liveVideoFrameGapOk(1000, 1500, 400), true);
});

test('stepLiveSpeechGate: 말 시작(연속 2청크)·말 끝(400ms 조용)을 한 번씩만 알린다', () => {
  let gate = createLiveSpeechGate();
  // 한 청크만 크면 아직 말 시작 아님 (hits 1)
  let step = stepLiveSpeechGate(gate, 1000, 0);
  assert.equal(step.speechStarted, false);
  assert.equal(step.speechEnded, false);
  assert.equal(step.state.inSpeech, false);
  gate = step.state;
  // 두 번째 청크에서 말 시작
  step = stepLiveSpeechGate(gate, 900, 100);
  assert.equal(step.speechStarted, true);
  assert.equal(step.state.inSpeech, true);
  gate = step.state;
  // 계속 말하는 중 — 다시 시작을 알리지 않는다
  step = stepLiveSpeechGate(gate, 800, 200);
  assert.equal(step.speechStarted, false);
  assert.equal(step.speechEnded, false);
  gate = step.state;
  // 조용해진 지 300ms — 아직 끝 아님
  step = stepLiveSpeechGate(gate, 50, 500);
  assert.equal(step.speechEnded, false);
  assert.equal(step.state.inSpeech, true);
  gate = step.state;
  // 마지막 말(200) + 400ms = 600 — 말 끝
  step = stepLiveSpeechGate(gate, 50, 600);
  assert.equal(step.speechEnded, true);
  assert.equal(step.speechStarted, false);
  assert.equal(step.state.inSpeech, false);
  gate = step.state;
  // 계속 조용하면 다시 알리지 않는다
  step = stepLiveSpeechGate(gate, 0, 1200);
  assert.equal(step.speechEnded, false);
  assert.equal(step.state.inSpeech, false);
  // 중간에 한 번 조용했다가 다시 말하면 새 말 시작
  gate = stepLiveSpeechGate(createLiveSpeechGate(), 900, 0).state;
  gate = stepLiveSpeechGate(gate, 900, 100).state;
  gate = stepLiveSpeechGate(gate, 0, 600).state; // 끝남
  step = stepLiveSpeechGate(gate, 900, 700);
  assert.equal(step.speechEnded, false);
  step = stepLiveSpeechGate(step.state, 900, 800);
  assert.equal(step.speechStarted, true);
  // NaN · 옵션 문턱
  assert.equal(stepLiveSpeechGate(createLiveSpeechGate(), Number.NaN, 0).state.inSpeech, false);
  const custom = stepLiveSpeechGate(createLiveSpeechGate(), 500, 0, { threshold: 400, hits: 1 });
  assert.equal(custom.speechStarted, true);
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
  assert.equal(livePhaseBadge('listening').label, '카메라 보는 중');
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

/* ─────────────────────────── UTF-8 바이너리 WS 프레임 디코딩 ─────────────────────────── */

const utf8Encode = (text) => new TextEncoder().encode(text);
/** TextDecoder 가 있으면(Nod) 그 기준을 정답으로, 없으면 알려진 기대값으로 견준다 */
const utf8Reference = (text) =>
  typeof TextDecoder === 'function' ? new TextDecoder('utf-8').decode(utf8Encode(text)) : text;

const utf8Samples = [
  '',
  'hello world',
  '{"setupComplete":{}}',
  '설정 완료',
  '한글·영문·숫자 12345 — 특수문자 !@#$%^&*()',
  '오른쪽 모서리를 살짝 올려 보세요',
  '이모지 😀🙌✅ — 4바이트 서러게이트 페어 👨‍👩‍👧‍👦',
  'café · naïve · ½ · ü — 2바이트 라틴',
  '\u0000\u0001\u007f\u0080\u07ff\u0800\uffff',
];

test('utf8BytesToString: ASCII · 한글 · 이모지(4바이트) · 섞인 문장을 그대로 복원한다', () => {
  for (const sample of utf8Samples) {
    const bytes = utf8Encode(sample);
    assert.equal(utf8BytesToString(bytes), utf8Reference(sample));
    assert.equal(utf8BytesToString(bytes.buffer), utf8Reference(sample)); // ArrayBuffer 입력
  }
  assert.equal(utf8BytesToString(new Uint8Array(0)), '');
  // 앞의 다른 데이터를 자른 subarray(byteOffset ≠ 0)도 정확히 읽는다
  const padded = utf8Encode('xx한글😀yy');
  const slice = padded.subarray(2, padded.length - 2);
  assert.equal(utf8BytesToString(slice), utf8Reference('한글😀'));
});

test('utf8BytesToString: 맨 앞 BOM(EF BB BF)은 건너뛴다 — JSON 파싱을 막지 않는다', () => {
  const json = '{"setupComplete":{}}';
  const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8Encode(json)]);
  assert.equal(utf8BytesToString(withBom), json);
  assert.equal(decodeUtf8BytesFallback(withBom), json);
  assert.deepEqual(parseLiveServerMessage(utf8BytesToString(withBom)), [{ type: 'setupComplete' }]);
});

test('decodeUtf8BytesFallback: Hermes 용 순수 JS 디코더도 한글·이모지·긴 문장을 같게 복원한다', () => {
  for (const sample of utf8Samples) {
    assert.equal(decodeUtf8BytesFallback(utf8Encode(sample)), utf8Reference(sample));
  }
  // 이모지는 UTF-16 서러게이트 페어(2 code unit)로 나온다
  const emoji = '😀';
  assert.equal(emoji.length, 2);
  assert.equal(decodeUtf8BytesFallback(utf8Encode(emoji)), emoji);
  // 여러 한글·이모지가 섞인 수십 KB 짜리 JSON 도 그대로다
  const big = JSON.stringify({ text: '매핑 현장 코치 🎯 '.repeat(2000) });
  assert.equal(decodeUtf8BytesFallback(utf8Encode(big)), big);
  assert.equal(utf8BytesToString(utf8Encode(big)), big);
});

test('decodeUtf8BytesFallback: 잘못된 바이트 · 잘린 꼬리는 U+FFFD 로 바꾸고 멈추지 않는다', () => {
  assert.equal(decodeUtf8BytesFallback(Uint8Array.from([0x41, 0xff, 0x42])), 'A\uFFFDB');
  assert.equal(decodeUtf8BytesFallback(Uint8Array.from([0x80])), '\uFFFD'); // 홀로 나온 continuation
  assert.equal(decodeUtf8BytesFallback(Uint8Array.from([0xc3])), '\uFFFD'); // 2바이트 잘림
  const hangul = utf8Encode('한'); // ED 95 9C
  assert.equal(decodeUtf8BytesFallback(hangul.subarray(0, 2)), '\uFFFD');
  assert.equal(decodeUtf8BytesFallback(hangul.subarray(0, 1)), '\uFFFD');
  const emojiBytes = utf8Encode('😀'); // F0 9F 98 80
  assert.equal(decodeUtf8BytesFallback(emojiBytes.subarray(0, 3)), '\uFFFD');
  // 앞은 정상, 꼬리만 잘린 경우 — 앞부분은 살린다
  const cut = new Uint8Array([...utf8Encode('한글'), ...hangul.subarray(0, 2)]);
  assert.equal(decodeUtf8BytesFallback(cut), '한글\uFFFD');
});

test('utf8BytesToString: TextDecoder 가 없는 런타임(Hermes · iOS)에서도 순수 JS 디코더로 같게 동작한다', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'TextDecoder');
  assert.ok(original, 'Node 에는 TextDecoder 가 있다');
  const sample = '{"serverContent":{"outputTranscription":{"text":"오른쪽이 높아요 🙌"}}}';
  try {
    Object.defineProperty(globalThis, 'TextDecoder', { value: undefined, configurable: true, writable: true });
    assert.equal(utf8BytesToString(utf8Encode(sample)), sample);
    assert.equal(utf8BytesToString(utf8Encode(sample).buffer), sample);
  } finally {
    Object.defineProperty(globalThis, 'TextDecoder', original);
  }
});

test('setupComplete 바이너리 프레임(Uint8Array) → utf8BytesToString → parseLiveServerMessage', () => {
  const frame = utf8Encode(JSON.stringify({ setupComplete: {} }));
  assert.ok(frame instanceof Uint8Array);
  const text = utf8BytesToString(frame);
  assert.equal(text, '{"setupComplete":{}}');
  assert.deepEqual(parseLiveServerMessage(text), [{ type: 'setupComplete' }]);
});

test('outputTranscription · inlineData 오디오 바이너리 프레임 → 화면 이벤트로 순서대로 복원된다', () => {
  const pcm = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const message = {
    serverContent: {
      outputTranscription: { text: '오른쪽 모서리를 살짝 올려 보세요 🙌' },
      modelTurn: {
        parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: bytesToBase64(pcm) } }],
      },
      generationComplete: true,
      turnComplete: true,
    },
  };
  const frame = utf8Encode(JSON.stringify(message));
  const events = parseLiveServerMessage(utf8BytesToString(frame));
  assert.deepEqual(events, [
    { type: 'transcript', source: 'output', text: '오른쪽 모서리를 살짝 올려 보세요 🙌' },
    { type: 'audio', data: bytesToBase64(pcm), mimeType: 'audio/pcm;rate=24000', sampleRate: 24000 },
    { type: 'generationComplete' },
    { type: 'turnComplete' },
  ]);
});

test('liveSocketFrameToText: 문자열 · ArrayBuffer · TypedArray(view) 를 디코딩하고 Blob 등은 null', () => {
  const json = '{"setupComplete":{}}';
  const bytes = utf8Encode(json);
  assert.equal(liveSocketFrameToText(json), json);
  assert.equal(liveSocketFrameToText(''), null);
  assert.equal(liveSocketFrameToText(null), null);
  assert.equal(liveSocketFrameToText(undefined), null);
  assert.equal(liveSocketFrameToText(123), null);
  assert.equal(liveSocketFrameToText(bytes), json); // Uint8Array 그대로
  assert.equal(liveSocketFrameToText(bytes.buffer), json); // ArrayBuffer
  assert.equal(liveSocketFrameToText(new DataView(bytes.buffer)), json);
  const padded = utf8Encode(`--${json}--`);
  assert.equal(liveSocketFrameToText(padded.subarray(2, padded.length - 2)), json);
  assert.equal(liveSocketFrameToText(new Blob([json])), null); // Blob 은 비동기 변환으로
});

test('readLiveSocketFrameText: Blob(.text) · .arrayBuffer 만 있는 Blob 모양 · ArrayBuffer 모두 처리한다', async () => {
  const json = '{"serverContent":{"outputTranscription":{"text":"겹침이 보여요 😀"}}}';
  const bytes = utf8Encode(json);
  assert.equal(await readLiveSocketFrameText(json), json);
  assert.equal(await readLiveSocketFrameText(bytes.buffer), json);
  assert.equal(await readLiveSocketFrameText(new Blob([bytes])), json); // Node Blob .text()
  // React Native Blob 처럼 .text() 없이 .arrayBuffer() 만 있는 경우
  const rnLikeBlob = { size: bytes.length, type: '', arrayBuffer: async () => bytes.buffer.slice(0) };
  assert.equal(await readLiveSocketFrameText(rnLikeBlob), json);
  assert.equal(await readLiveSocketFrameText(null), null);
  assert.equal(await readLiveSocketFrameText({ foo: 1 }), null);
  assert.equal(isBlobLike(rnLikeBlob), true);
  assert.equal(isBlobLike(bytes), false);
  assert.equal(isArrayBufferLike(new Uint8Array(2)), false);
});

test('바이너리 프레임이 여러 개 와도 도착 순서대로 자막이 이어진다 (비동기 Blob 이 섞여도)', async () => {
  const frames = [
    utf8Encode(JSON.stringify({ serverContent: { outputTranscription: { text: '오른쪽 ' } } })),
    new Blob([utf8Encode(JSON.stringify({ serverContent: { outputTranscription: { text: '위쪽이 ' } } }))]),
    utf8Encode(JSON.stringify({ serverContent: { outputTranscription: { text: '높아요' } } })),
  ];
  // 화면(onmessage)과 같은 직렬 체인 — 도착 순서대로 디코딩한다
  let chain = Promise.resolve();
  const received = [];
  for (const data of frames) {
    chain = chain.then(async () => {
      const text = await readLiveSocketFrameText(data);
      for (const ev of parseLiveServerMessage(text)) {
        if (ev.type === 'transcript' && ev.source === 'output') received.push(ev.text);
      }
    });
  }
  await chain;
  assert.equal(received.join(''), '오른쪽 위쪽이 높아요');
});
