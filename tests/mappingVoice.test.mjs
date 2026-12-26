// 실행: node --experimental-strip-types --test tests/mappingVoice.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_VOICE_SETTINGS,
  VOICE_PITCH_MAX,
  VOICE_PITCH_MIN,
  VOICE_PITCH_OPTIONS,
  VOICE_PREVIEW_TEXT,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  VOICE_RATE_OPTIONS,
  buildSpeechOptions,
  estimateSpeechMs,
  hasDiagnoseExtras,
  liveCoachNextDelayMs,
  pickKoreanVoices,
  parseDiagnoseResponse,
  resolveVoiceIdentifier,
  sanitizeVoiceSettings,
  voiceQualityLabel,
  voiceSettingsSummary,
  LIVE_COACH_MIN_INTERVAL_MS,
  LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS,
} from '../src/domain/projectionMapping.ts';

test('목소리 설정 기본값: 기기 기본 한국어 목소리 · 속도 0.98 · 높낮이 1.00', () => {
  assert.deepEqual(DEFAULT_VOICE_SETTINGS, { voiceIdentifier: null, rate: 0.98, pitch: 1.0 });
  assert.deepEqual(sanitizeVoiceSettings(null), DEFAULT_VOICE_SETTINGS);
  assert.deepEqual(sanitizeVoiceSettings(undefined), DEFAULT_VOICE_SETTINGS);
  assert.deepEqual(sanitizeVoiceSettings('이상한 값'), DEFAULT_VOICE_SETTINGS);
  assert.deepEqual(sanitizeVoiceSettings([]), DEFAULT_VOICE_SETTINGS);
  assert.deepEqual(sanitizeVoiceSettings({}), DEFAULT_VOICE_SETTINGS);
});

test('목소리 설정 sanitize: 속도·높낮이 범위 제한 · NaN 무시 · identifier 정리', () => {
  const low = sanitizeVoiceSettings({ rate: 0.01, pitch: -3, voiceIdentifier: '  com.apple.voice.compact.ko-KR.Yuna  ' });
  assert.equal(low.rate, VOICE_RATE_MIN);
  assert.equal(low.pitch, VOICE_PITCH_MIN);
  assert.equal(low.voiceIdentifier, 'com.apple.voice.compact.ko-KR.Yuna');

  const high = sanitizeVoiceSettings({ rate: 9, pitch: 9, voiceIdentifier: '   ' });
  assert.equal(high.rate, VOICE_RATE_MAX);
  assert.equal(high.pitch, VOICE_PITCH_MAX);
  assert.equal(high.voiceIdentifier, null);

  const nan = sanitizeVoiceSettings({ rate: Number.NaN, pitch: Number.POSITIVE_INFINITY, voiceIdentifier: 42 });
  assert.equal(nan.rate, DEFAULT_VOICE_SETTINGS.rate);
  assert.equal(nan.pitch, DEFAULT_VOICE_SETTINGS.pitch);
  assert.equal(nan.voiceIdentifier, null);

  const stringRate = sanitizeVoiceSettings({ rate: '1.1', pitch: '0.85' });
  assert.equal(stringRate.rate, DEFAULT_VOICE_SETTINGS.rate);
  assert.equal(stringRate.pitch, DEFAULT_VOICE_SETTINGS.pitch);

  const rounded = sanitizeVoiceSettings({ rate: 1.23456, pitch: 0.87654, voiceIdentifier: 'v1' });
  assert.equal(rounded.rate, 1.23);
  assert.equal(rounded.pitch, 0.88);
});

test('목소리 선택지: 속도 5단계 · 높낮이 3단계 · 미리 듣기 문장', () => {
  assert.deepEqual(
    VOICE_RATE_OPTIONS.map((o) => o.value),
    [0.8, 0.9, 0.98, 1.1, 1.25],
  );
  assert.deepEqual(
    VOICE_PITCH_OPTIONS.map((o) => o.value),
    [0.85, 1.0, 1.15],
  );
  assert.equal(VOICE_PITCH_OPTIONS[0].label, '낮게');
  assert.equal(VOICE_PITCH_OPTIONS[1].label, '기본');
  assert.equal(VOICE_PITCH_OPTIONS[2].label, '밝게');
  assert.ok(VOICE_PREVIEW_TEXT.includes('프로젝터 A'));
  assert.ok(VOICE_PREVIEW_TEXT.includes('상단 왼쪽 코너'));
});

test('한국어 목소리 고르기: ko 언어만 · 중복 제거 · 고음질 우선 정렬', () => {
  const voices = [
    { identifier: 'en-us-1', name: 'Samantha', language: 'en-US', quality: 'Enhanced' },
    { identifier: 'ko-default-b', name: 'Yuna', language: 'ko-KR', quality: 'Default' },
    { identifier: 'ko-enhanced', name: 'Sora', language: 'ko-KR', quality: 'Enhanced' },
    { identifier: 'ko-default-a', name: 'Minji', language: 'ko-KR', quality: 'Default' },
    { identifier: 'kok-in', name: 'Konkani', language: 'kok-IN', quality: 'Default' },
    { identifier: 'ko-default-b', name: 'Yuna', language: 'ko-KR', quality: 'Default' },
    { identifier: '', name: '빈 ID', language: 'ko-KR', quality: 'Default' },
  ];
  const picked = pickKoreanVoices(voices);
  assert.deepEqual(
    picked.map((v) => v.identifier),
    ['ko-enhanced', 'ko-default-a', 'ko-default-b'],
  );
  assert.equal(picked[0].quality, 'Enhanced');
  assert.deepEqual(pickKoreanVoices(null), []);
  assert.deepEqual(pickKoreanVoices('nope'), []);
  assert.equal(voiceQualityLabel('Enhanced'), '고음질');
  assert.equal(voiceQualityLabel('Default'), '기본');
  assert.equal(voiceQualityLabel(null), '기본');
});

test('저장된 목소리가 기기에 없으면 기본 목소리(null)로 되돌린다', () => {
  const voices = pickKoreanVoices([{ identifier: 'ko-1', name: 'Yuna', language: 'ko-KR', quality: 'Default' }]);
  assert.equal(resolveVoiceIdentifier('ko-1', voices), 'ko-1');
  assert.equal(resolveVoiceIdentifier('ko-gone', voices), null);
  assert.equal(resolveVoiceIdentifier(null, voices), null);
});

test('Speech.speak 옵션: 저장된 목소리 · 속도 · 높낮이를 그대로 쓴다', () => {
  const opts = buildSpeechOptions({ voiceIdentifier: 'ko-enhanced', rate: 1.1, pitch: 0.85 });
  assert.equal(opts.language, 'ko-KR');
  assert.equal(opts.voice, 'ko-enhanced');
  assert.equal(opts.rate, 1.1);
  assert.equal(opts.pitch, 0.85);

  const fallback = buildSpeechOptions({ voiceIdentifier: null, rate: Number.NaN, pitch: 9 });
  assert.equal('voice' in fallback, false);
  assert.equal(fallback.rate, 0.98);
  assert.equal(fallback.pitch, VOICE_PITCH_MAX);

  let done = 0;
  const withCb = buildSpeechOptions(DEFAULT_VOICE_SETTINGS, { onDone: () => (done += 1) });
  withCb.onDone();
  assert.equal(done, 1);
});

test('설정 요약과 말하기 속도에 따른 예상 재생 시간', () => {
  assert.equal(voiceSettingsSummary(DEFAULT_VOICE_SETTINGS), '한국어 · 속도 기본 0.98 · 높낮이 기본');
  assert.equal(
    voiceSettingsSummary({ voiceIdentifier: 'x', rate: 0.8, pitch: 1.15 }),
    '한국어 · 속도 느리게 0.80 · 높낮이 밝게',
  );
  const text = '가나다라마바사아자차';
  assert.equal(estimateSpeechMs(text), 600 + 10 * 190);
  assert.ok(estimateSpeechMs(text, 0.8) > estimateSpeechMs(text, 1.25));
  assert.equal(estimateSpeechMs(''), 0);
  assert.equal(liveCoachNextDelayMs(text, false, 1.25), LIVE_COACH_MIN_INTERVAL_MS);
  assert.equal(liveCoachNextDelayMs(text, true, 0.98), estimateSpeechMs(text) + LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS);
  assert.ok(liveCoachNextDelayMs(text, true, 0.8) > liveCoachNextDelayMs(text, true, 1.25));
});

const baseBody = (extra = {}) => ({
  ok: true,
  status: 'needs_adjust',
  summary: '오른쪽 프로젝터가 조금 높아요',
  speech: '오른쪽 프로젝터를 조금 내려 주세요',
  steps: [{ target: '프로젝터 B', action: '상단 왼쪽을 아래로', reason: '겹침이 어긋남' }],
  blendTip: '겹침 구간 밝기를 맞춰 보세요',
  ...extra,
});

test('선택 필드 3종: 없으면 결과에 아예 붙지 않는다 (서버 배포 전 호환)', () => {
  const r = parseDiagnoseResponse(baseBody());
  assert.equal(r.colorCheck, undefined);
  assert.equal(r.projectorSettings, undefined);
  assert.equal(r.fineTune, undefined);
  assert.equal('colorCheck' in r, false);
  assert.equal('projectorSettings' in r, false);
  assert.equal('fineTune' in r, false);
  assert.equal(hasDiagnoseExtras(r), false);
  assert.equal(hasDiagnoseExtras(null), false);
});

test('선택 필드 3종: 있으면 정리해 통과 · 빈 값은 버린다', () => {
  const r = parseDiagnoseResponse(
    baseBody({
      colorCheck: { brightness: '두 대 밝기를 똑같이', colorTemp: ' 5000K로 맞추기 ', rgbAdjust: '', contrast: '대비 낮추기' },
      projectorSettings: [
        { item: '키스톤', check: '자동 키스톤 끄기' },
        { item: '', check: '' },
        { item: '에코 모드', check: '' },
        '쓰레기',
      ],
      fineTune: '  마지막으로 겹침 가운데를 손으로 미세 조정  ',
    }),
  );
  assert.deepEqual(r.colorCheck, {
    brightness: '두 대 밝기를 똑같이',
    colorTemp: '5000K로 맞추기',
    rgbAdjust: '',
    contrast: '대비 낮추기',
  });
  assert.deepEqual(r.projectorSettings, [
    { item: '키스톤', check: '자동 키스톤 끄기' },
    { item: '에코 모드', check: '' },
  ]);
  assert.equal(r.fineTune, '마지막으로 겹침 가운데를 손으로 미세 조정');
  assert.equal(hasDiagnoseExtras(r), true);

  // 빈 선택 필드는 버린다
  const empty = parseDiagnoseResponse(baseBody({ colorCheck: { brightness: ' ' }, projectorSettings: [{ item: '', check: '' }], fineTune: '   ' }));
  assert.equal(empty.colorCheck, undefined);
  assert.equal(empty.projectorSettings, undefined);
  assert.equal(empty.fineTune, undefined);
  assert.equal(hasDiagnoseExtras(empty), false);

  // 잘못된 타입도 앱을 깨지 않는다
  const weird = parseDiagnoseResponse(baseBody({ colorCheck: 'x', projectorSettings: 'y', fineTune: 12 }));
  assert.equal(weird.colorCheck, undefined);
  assert.equal(weird.projectorSettings, undefined);
  assert.equal(weird.fineTune, undefined);
});
