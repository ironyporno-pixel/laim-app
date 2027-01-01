// 실행: node --experimental-strip-types --test tests/liveVoice.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HOME_LIVE_DEFAULT_VOICE_ID,
  HOME_LIVE_VOICE_OPTIONS,
  HOME_LIVE_VOICE_SHORT_NAMES,
  HOME_LIVE_VOICE_STORAGE_KEY,
  LIVE_DEFAULT_VOICE_ID,
  LIVE_VOICE_OPTIONS,
  LIVE_VOICE_STORAGE_KEY,
  buildLiveTokenVoicePayload,
  homeLiveVoiceOptionById,
  isSupportedLiveVoiceId,
  liveVoiceOptionById,
  resolveHomeLiveVoiceId,
  resolveLiveVoiceId,
} from '../src/domain/liveVoice.ts';
import { LIVE_TOKEN_ENDPOINT, LIVE_WS_URL, parseLiveTokenResponse, requestMappingLiveToken } from '../src/domain/projectionMapping.ts';

/* ─────────────────────────── 목록 · 기본값 ─────────────────────────── */

test('목소리 목록: 3~6개 · 첫 항목이 기본값 · 기본은 밝고 상냥한 미스리 같은 서울 여성 목소리', () => {
  assert.ok(LIVE_VOICE_OPTIONS.length >= 3 && LIVE_VOICE_OPTIONS.length <= 6);
  assert.equal(LIVE_VOICE_OPTIONS[0].id, LIVE_DEFAULT_VOICE_ID);
  assert.equal(LIVE_DEFAULT_VOICE_ID, 'ko-kr-concierge-1');
  // 화면 맨 위 · 기본 설명에 '미스리' 가 들어간다
  assert.match(LIVE_VOICE_OPTIONS[0].name, /미스리.*밝은 목소리/);
  assert.match(LIVE_VOICE_OPTIONS[0].description, /밝고.*산뜻/);
  // 저장 키는 기존 매핑 저장소와 겹치지 않는 별도 키
  assert.equal(LIVE_VOICE_STORAGE_KEY, 'laim:mapping:live-voice:v1');
});

test('목소리 목록: ID 중복 없음 · 모두 ko-KR 확장 음성 라이브러리 ID · 한국어 이름/설명이 비지 않는다', () => {
  const ids = new Set();
  for (const opt of LIVE_VOICE_OPTIONS) {
    assert.match(opt.id, /^ko-kr-[a-z]+-[0-9]+$/, opt.id);
    assert.ok(!ids.has(opt.id), `duplicate ${opt.id}`);
    ids.add(opt.id);
    assert.ok(opt.name.trim().length > 0 && opt.name.length <= 20);
    assert.ok(opt.description.trim().length > 0);
  }
  // 서버(laim-web live-token.ts LIVE_VOICE_IDS)와 같은 순서 · 같은 5개
  assert.deepEqual(
    LIVE_VOICE_OPTIONS.map((o) => o.id),
    ['ko-kr-concierge-1', 'ko-kr-podcaster-4', 'ko-kr-storyteller-4', 'ko-kr-csagent-9', 'ko-kr-podcaster-8'],
  );
});

/* ─────────────────────────── 저장값 해석 · 안전 폴백 ─────────────────────────── */

test('resolveLiveVoiceId: 지원 ID 는 그대로 · 빈 문자열/null/미지원/비문자열은 기본 목소리', () => {
  for (const opt of LIVE_VOICE_OPTIONS) assert.equal(resolveLiveVoiceId(opt.id), opt.id);
  assert.equal(resolveLiveVoiceId('  ko-kr-podcaster-8  '), 'ko-kr-podcaster-8');
  assert.equal(resolveLiveVoiceId(''), LIVE_DEFAULT_VOICE_ID);
  assert.equal(resolveLiveVoiceId('   '), LIVE_DEFAULT_VOICE_ID);
  assert.equal(resolveLiveVoiceId(null), LIVE_DEFAULT_VOICE_ID);
  assert.equal(resolveLiveVoiceId(undefined), LIVE_DEFAULT_VOICE_ID);
  assert.equal(resolveLiveVoiceId('Kore'), LIVE_DEFAULT_VOICE_ID); // 예전 프리빌트 이름은 이 목록 밖
  assert.equal(resolveLiveVoiceId('ko-kr-nope-99'), LIVE_DEFAULT_VOICE_ID);
  assert.equal(resolveLiveVoiceId(123), LIVE_DEFAULT_VOICE_ID);
  assert.equal(resolveLiveVoiceId({ voice: 'ko-kr-concierge-1' }), LIVE_DEFAULT_VOICE_ID);
});

test('isSupportedLiveVoiceId · liveVoiceOptionById', () => {
  assert.equal(isSupportedLiveVoiceId('ko-kr-concierge-1'), true);
  assert.equal(isSupportedLiveVoiceId('ko-kr-concierge-2'), false);
  assert.equal(isSupportedLiveVoiceId(null), false);
  assert.equal(liveVoiceOptionById('ko-kr-csagent-9').name, '또렷하고 친절한 목소리');
  assert.equal(liveVoiceOptionById('garbage').id, LIVE_DEFAULT_VOICE_ID);
  assert.equal(liveVoiceOptionById(undefined).name, LIVE_VOICE_OPTIONS[0].name);
});

test('buildLiveTokenVoicePayload: 지원 ID 만 { voice } 를 싣고, 빈 값 · 미지원 값은 아예 보내지 않는다', () => {
  assert.deepEqual(buildLiveTokenVoicePayload('ko-kr-concierge-1'), { voice: 'ko-kr-concierge-1' });
  assert.deepEqual(buildLiveTokenVoicePayload(' ko-kr-podcaster-4 '), { voice: 'ko-kr-podcaster-4' });
  assert.deepEqual(buildLiveTokenVoicePayload(''), {});
  assert.deepEqual(buildLiveTokenVoicePayload('   '), {});
  assert.deepEqual(buildLiveTokenVoicePayload(null), {});
  assert.deepEqual(buildLiveTokenVoicePayload(undefined), {});
  assert.deepEqual(buildLiveTokenVoicePayload('ko-kr-nope-99'), {});
  assert.deepEqual(buildLiveTokenVoicePayload('Kore'), {});
  assert.deepEqual(buildLiveTokenVoicePayload(42), {});
});

/* ─────────────────────────── 토큰 요청 본문 · 응답 파서 ─────────────────────────── */

const respond = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
const okTokenBody = (extra = {}) => ({
  ok: true,
  token: 'auth_tokens/1234abcd-ephemeral',
  model: 'models/gemini-live-1',
  wsUrl: LIVE_WS_URL,
  expireTime: '2026-12-26T04:22:02Z',
  newSessionExpireTime: '2026-12-26T04:09:02Z',
  expiresInSec: 900,
  newSessionExpiresInSec: 120,
  systemInstruction: '당신은 프로젝션 매핑 현장 베테랑 엔지니어입니다.',
  voice: 'ko-kr-concierge-1',
  setupLocked: true,
  latencyMs: 123,
  ...extra,
});

test('requestMappingLiveToken: voice 를 body 에 실어 보낸다 (context 와 함께)', async () => {
  let sent = null;
  const fetchImpl = async (url, init) => {
    assert.equal(url, LIVE_TOKEN_ENDPOINT);
    sent = JSON.parse(init.body);
    return respond(200, okTokenBody());
  };
  const t = await requestMappingLiveToken(
    { projectors: '2h' },
    { fetchImpl, voice: 'ko-kr-storyteller-4' },
  );
  assert.deepEqual(sent, { context: { projectors: '2h' }, voice: 'ko-kr-storyteller-4' });
  assert.equal(t.voice, 'ko-kr-concierge-1'); // 서버가 실제로 적용했다고 알려 준 목소리
});

test('requestMappingLiveToken: voice 가 없거나 빈 값 · 미지원 값이면 voice 를 아예 보내지 않는다 (안전 폴백)', async () => {
  for (const voice of [undefined, null, '', '  ', 'ko-kr-nope-99', 'Kore']) {
    let sent = null;
    const fetchImpl = async (_url, init) => {
      sent = JSON.parse(init.body);
      return respond(200, okTokenBody());
    };
    await requestMappingLiveToken({ projectors: '1' }, { fetchImpl, voice });
    assert.deepEqual(sent, { context: { projectors: '1' } }, `voice=${String(voice)}`);
  }
  // context 도 없고 voice 도 없으면 여전히 빈 객체 {}
  let raw = null;
  await requestMappingLiveToken(undefined, { fetchImpl: async (_u, init) => { raw = init.body; return respond(200, okTokenBody()); } });
  assert.equal(raw, '{}');
});

test('parseLiveTokenResponse: 응답의 voice 를 읽고, 없으면 생략한다', () => {
  assert.equal(parseLiveTokenResponse(okTokenBody()).voice, 'ko-kr-concierge-1');
  const { voice: _omit, ...withoutVoice } = okTokenBody();
  assert.equal(parseLiveTokenResponse(withoutVoice).voice, undefined);
  assert.equal(parseLiveTokenResponse(okTokenBody({ voice: '  ' })).voice, undefined);
  assert.equal(parseLiveTokenResponse(okTokenBody({ voice: 123 })).voice, undefined);
});

/* ─────────────────────────── 홈 AI 비서(현장비서 라임) 목소리 5종 ─────────────────────────── */

test('홈 AI 비서 기본 목소리 = 맑은 상담원(ko-kr-csagent-9) · 저장 키는 매핑 코치와 따로', () => {
  // laim-web functions/api/home/live-token.ts 의 LIVE_DEFAULT_VOICE_ID 와 같은 값
  assert.equal(HOME_LIVE_DEFAULT_VOICE_ID, 'ko-kr-csagent-9');
  // 매핑 코치 기본(ko-kr-concierge-1)은 그대로다 — 홈이 바꿔도 매핑은 안 바뀐다
  assert.equal(LIVE_DEFAULT_VOICE_ID, 'ko-kr-concierge-1');
  assert.equal(HOME_LIVE_VOICE_STORAGE_KEY, 'laim:home:live-voice:v1');
  assert.notEqual(HOME_LIVE_VOICE_STORAGE_KEY, LIVE_VOICE_STORAGE_KEY);
});

test('홈 목소리 목록 5종 — 매핑과 같은 ID·순서 · 각자 짧은 이름 · 기본은 하나(맑은 상담원)', () => {
  assert.equal(HOME_LIVE_VOICE_OPTIONS.length, 5);
  assert.deepEqual(
    HOME_LIVE_VOICE_OPTIONS.map((o) => o.id),
    LIVE_VOICE_OPTIONS.map((o) => o.id),
    '매핑 코치와 같은 목록 · 같은 순서(서버 화이트리스트)',
  );
  for (const opt of HOME_LIVE_VOICE_OPTIONS) {
    assert.equal(opt.shortName, HOME_LIVE_VOICE_SHORT_NAMES[opt.id]);
    assert.ok(opt.shortName.trim().length > 0 && opt.shortName.length <= 8, opt.shortName);
    // 설명(성별·나이·톤)은 LIVE_VOICE_OPTIONS 그대로 물려받는다
    const base = LIVE_VOICE_OPTIONS.find((v) => v.id === opt.id);
    assert.equal(opt.description, base.description);
    assert.equal(opt.name, base.name);
  }
  const defaults = HOME_LIVE_VOICE_OPTIONS.filter((o) => o.isDefault);
  assert.equal(defaults.length, 1);
  assert.equal(defaults[0].id, 'ko-kr-csagent-9');
  assert.equal(defaults[0].shortName, '맑은 상담원');
  assert.match(defaults[0].description, /서울 상담원\(33세 여성\)/);
  // 다섯 짧은 이름이 서로 겹치지 않는다
  assert.equal(new Set(HOME_LIVE_VOICE_OPTIONS.map((o) => o.shortName)).size, 5);
});

test('resolveHomeLiveVoiceId — 홈 기본은 맑은 상담원: 저장값이 없거나 이상하면 csagent-9 로 되돌린다', () => {
  for (const opt of HOME_LIVE_VOICE_OPTIONS) assert.equal(resolveHomeLiveVoiceId(opt.id), opt.id);
  assert.equal(resolveHomeLiveVoiceId('  ko-kr-podcaster-8  '), 'ko-kr-podcaster-8');
  for (const bad of ['', '   ', null, undefined, 'Kore', 'ko-kr-nope-99', 123, { voice: 'ko-kr-csagent-9' }]) {
    assert.equal(resolveHomeLiveVoiceId(bad), 'ko-kr-csagent-9', `bad=${String(bad)}`);
  }
  // 매핑 기본(concierge-1)으로 되돌아가지 않는다
  assert.notEqual(resolveHomeLiveVoiceId(null), LIVE_DEFAULT_VOICE_ID);
});

test('homeLiveVoiceOptionById — 고른 목소리 항목(짧은 이름 · 기본 여부), 없으면 기본 항목', () => {
  assert.equal(homeLiveVoiceOptionById('ko-kr-csagent-9').shortName, '맑은 상담원');
  assert.equal(homeLiveVoiceOptionById('ko-kr-csagent-9').isDefault, true);
  assert.equal(homeLiveVoiceOptionById('ko-kr-concierge-1').shortName, '밝은 가이드');
  assert.equal(homeLiveVoiceOptionById('ko-kr-concierge-1').isDefault, false);
  assert.equal(homeLiveVoiceOptionById('garbage').id, 'ko-kr-csagent-9');
  assert.equal(homeLiveVoiceOptionById(undefined).shortName, '맑은 상담원');
  // 토큰 요청 본문에는 지원 ID 만 싣는다 — 홈 기본값도 화이트리스트 안
  assert.deepEqual(buildLiveTokenVoicePayload(resolveHomeLiveVoiceId('garbage')), { voice: 'ko-kr-csagent-9' });
  assert.deepEqual(buildLiveTokenVoicePayload(resolveHomeLiveVoiceId('ko-kr-podcaster-8')), { voice: 'ko-kr-podcaster-8' });
});
