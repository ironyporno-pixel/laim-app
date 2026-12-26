// 실행: node --experimental-strip-types --test tests/mappingLiveToken.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LIVE_TOKEN_ENDPOINT,
  LIVE_TOKEN_TIMEOUT_MS,
  LIVE_WS_URL,
  MappingDiagnoseError,
  buildLiveWebSocketUrl,
  mappingLiveTokenErrorMessage,
  parseLiveTokenResponse,
  requestMappingLiveToken,
} from '../src/domain/projectionMapping.ts';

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
  setupLocked: true,
  latencyMs: 123,
  ...extra,
});

const respond = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });

/* ─────────────────────────── 상수 · 주소 ─────────────────────────── */

test('상수: live-token 엔드포인트 · 20초 타임아웃 · Gemini Live WebSocket 주소', () => {
  assert.equal(LIVE_TOKEN_ENDPOINT, 'https://laim.co.kr/api/mapping/live-token');
  assert.equal(LIVE_TOKEN_TIMEOUT_MS, 20000);
  assert.match(LIVE_WS_URL, /^wss:\/\/generativelanguage\.googleapis\.com\//);
  assert.match(LIVE_WS_URL, /BidiGenerateContentConstrained$/);
});

test('buildLiveWebSocketUrl: access_token 을 붙이고 특수문자는 인코딩한다', () => {
  const url = buildLiveWebSocketUrl('auth_tokens/abc');
  assert.equal(url, `${LIVE_WS_URL}?access_token=auth_tokens%2Fabc`);
  assert.equal(buildLiveWebSocketUrl('t', 'wss://x.example/ws'), 'wss://x.example/ws?access_token=t');
  assert.equal(buildLiveWebSocketUrl('t', 'wss://x.example/ws?key=1'), 'wss://x.example/ws?key=1&access_token=t');
  assert.equal(buildLiveWebSocketUrl('t', ''), `${LIVE_WS_URL}?access_token=t`);
});

/* ─────────────────────────── 응답 파서 ─────────────────────────── */

test('parseLiveTokenResponse: 정상 200 응답 → MappingLiveToken 필드 그대로', () => {
  const t = parseLiveTokenResponse(okTokenBody());
  assert.equal(t.token, 'auth_tokens/1234abcd-ephemeral');
  assert.equal(t.wsUrl, LIVE_WS_URL);
  assert.equal(t.model, 'models/gemini-live-1');
  assert.equal(t.expireTime, '2026-12-26T04:22:02Z');
  assert.equal(t.newSessionExpireTime, '2026-12-26T04:09:02Z');
  assert.equal(t.expiresInSec, 900);
  assert.equal(t.newSessionExpiresInSec, 120);
  assert.equal(t.setupLocked, true);
  assert.equal(t.latencyMs, 123);
  assert.match(t.systemInstruction, /매핑/);
});

test('parseLiveTokenResponse: 토큰이 없거나 auth_tokens/ 가 아니거나 ok!==true 면 gemini_invalid_response', () => {
  const bad = (e) =>
    e instanceof MappingDiagnoseError &&
    e.status === 502 &&
    e.code === 'gemini_invalid_response' &&
    /해석하지 못했어요/.test(e.message);
  assert.throws(() => parseLiveTokenResponse({ ok: true, token: '' }), bad);
  assert.throws(() => parseLiveTokenResponse({ ok: true, token: 'abc' }), bad);
  assert.throws(() => parseLiveTokenResponse({ ok: false, token: 'auth_tokens/x' }), bad);
  assert.throws(() => parseLiveTokenResponse(null), bad);
  assert.throws(() => parseLiveTokenResponse('oops'), bad);
});

test('parseLiveTokenResponse: wsUrl·model·숫자·systemInstruction 이 빠지면 기본값으로 채운다', () => {
  const t = parseLiveTokenResponse({ ok: true, token: 'auth_tokens/x' });
  assert.equal(t.wsUrl, LIVE_WS_URL);
  assert.equal(t.model, 'models/gemini-live-1');
  assert.equal(t.expiresInSec, 900);
  assert.equal(t.newSessionExpiresInSec, 120);
  assert.equal(t.setupLocked, true);
  assert.equal(t.systemInstruction, undefined);
  assert.equal(t.latencyMs, undefined);
  assert.equal(t.expireTime, '');
  const t2 = parseLiveTokenResponse(
    okTokenBody({ wsUrl: 'wss://custom.example/live', expiresInSec: -1, setupLocked: false, latencyMs: 'fast' }),
  );
  assert.equal(t2.wsUrl, 'wss://custom.example/live');
  assert.equal(t2.expiresInSec, 900);
  assert.equal(t2.setupLocked, false);
  assert.equal(t2.latencyMs, undefined);
});

/* ─────────────────────────── 오류 문구 ─────────────────────────── */

test('mappingLiveTokenErrorMessage: 400 · 405 · 413 · 429 · 503 · 502 코드별 · 0(네트워크/타임아웃)', () => {
  assert.match(mappingLiveTokenErrorMessage(400), /현장 정보를 읽지 못했어요/);
  assert.match(mappingLiveTokenErrorMessage(405), /요청 형식/);
  assert.match(mappingLiveTokenErrorMessage(413), /너무 커요/);
  assert.match(mappingLiveTokenErrorMessage(429), /너무 잦아요/);
  assert.match(mappingLiveTokenErrorMessage(503), /준비 중/);
  assert.match(mappingLiveTokenErrorMessage(502, 'gemini_timeout'), /시간 안에 끝나지 않았어요/);
  assert.match(mappingLiveTokenErrorMessage(502, 'gemini_unreachable'), /연결하지 못했어요/);
  assert.match(mappingLiveTokenErrorMessage(502, 'gemini_invalid_response'), /해석하지 못했어요/);
  assert.match(mappingLiveTokenErrorMessage(502, 'gemini_failed'), /토큰을 발급하지 못했어요/);
  assert.match(mappingLiveTokenErrorMessage(502, '뭔가'), /토큰을 발급하지 못했어요/);
  assert.match(mappingLiveTokenErrorMessage(0, 'timeout'), /20초/);
  assert.match(mappingLiveTokenErrorMessage(0, 'network_error'), /연결할 수 없어요/);
  assert.equal(mappingLiveTokenErrorMessage(418, 'x', '서버가 직접 알려 준 문구'), '서버가 직접 알려 준 문구');
  assert.match(mappingLiveTokenErrorMessage(500), /받지 못했어요 \(500\)/);
});

/* ─────────────────────────── 요청 ─────────────────────────── */

test('requestMappingLiveToken: context 와 함께 POST 1회 → 토큰 파싱', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return respond(200, okTokenBody());
  };
  const t = await requestMappingLiveToken(
    { projectors: '2h', wallType: 'flat', overlapPct: 15, gamma: 2.2, symptom: '오른쪽이 기울어요' },
    { fetchImpl },
  );
  assert.equal(t.token, 'auth_tokens/1234abcd-ephemeral');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, LIVE_TOKEN_ENDPOINT);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.context, { projectors: '2h', wallType: 'flat', overlapPct: 15, gamma: 2.2, symptom: '오른쪽이 기울어요' });
});

test('requestMappingLiveToken: context 없으면 빈 객체 {} 를 보낸다 (본문은 선택)', async () => {
  let sent = null;
  const fetchImpl = async (_url, init) => {
    sent = init.body;
    return respond(200, okTokenBody());
  };
  await requestMappingLiveToken(undefined, { fetchImpl });
  assert.equal(sent, '{}');
});

test('requestMappingLiveToken: 429 · 503 · 502 gemini_timeout · 400 은 상태에 맞는 한국어 오류로 던진다', async () => {
  await assert.rejects(
    requestMappingLiveToken(undefined, { fetchImpl: async () => respond(429, { ok: false, code: 'too_many_requests', error: 'too many' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 429 && /너무 잦아요/.test(e.message),
  );
  await assert.rejects(
    requestMappingLiveToken(undefined, { fetchImpl: async () => respond(503, { ok: false, code: 'ai_not_configured', error: 'not configured' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 503 && e.code === 'ai_not_configured' && /준비 중/.test(e.message),
  );
  await assert.rejects(
    requestMappingLiveToken(undefined, { fetchImpl: async () => respond(502, { ok: false, code: 'gemini_timeout', error: 'timeout' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'gemini_timeout' && /시간 안에/.test(e.message),
  );
  await assert.rejects(
    requestMappingLiveToken(undefined, { fetchImpl: async () => respond(400, { ok: false, code: 'bad_request', error: 'bad' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 400 && /현장 정보를 읽지 못했어요/.test(e.message),
  );
});

test('requestMappingLiveToken: 200 인데 본문이 JSON 이 아니거나 ok!==true 면 gemini_invalid_response', async () => {
  await assert.rejects(
    requestMappingLiveToken(undefined, { fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<html>oops</html>' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'gemini_invalid_response',
  );
  await assert.rejects(
    requestMappingLiveToken(undefined, {
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: false }) }),
    }),
    (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'gemini_invalid_response',
  );
  await assert.rejects(
    requestMappingLiveToken(undefined, {
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, token: 'nope' }) }),
    }),
    (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'gemini_invalid_response',
  );
});

test('requestMappingLiveToken: 네트워크 실패는 network_error · AbortError 는 timeout 문구', async () => {
  await assert.rejects(
    requestMappingLiveToken(undefined, {
      fetchImpl: async () => {
        throw new TypeError('Network request failed');
      },
    }),
    (e) => e instanceof MappingDiagnoseError && e.status === 0 && e.code === 'network_error' && /연결할 수 없어요/.test(e.message),
  );
  const abortingFetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      const abort = () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      };
      if (init?.signal?.aborted) abort();
      else init?.signal?.addEventListener('abort', abort);
    });
  await assert.rejects(
    requestMappingLiveToken(undefined, { fetchImpl: abortingFetch, timeoutMs: 20 }),
    (e) => e instanceof MappingDiagnoseError && e.status === 0 && e.code === 'timeout' && /20초/.test(e.message),
  );
});
