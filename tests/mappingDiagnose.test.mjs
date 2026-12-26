// 실행: node --experimental-strip-types --test tests/mappingDiagnose.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DIAGNOSE_ENDPOINT,
  DIAGNOSE_STATUS_LABELS,
  DIAGNOSE_TIMEOUT_MS,
  LIVE_COACH_AFTER_SPEECH_MS,
  LIVE_COACH_ALIGNED_MESSAGE,
  LIVE_COACH_MAX_DIAGNOSES,
  LIVE_COACH_MIN_INTERVAL_MS,
  LIVE_COACH_RESUME_EXTRA,
  LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS,
  MappingDiagnoseError,
  buildDiagnoseContext,
  buildDiagnoseRequest,
  diagnoseMappingPhoto,
  estimateSpeechMs,
  liveCoachNextDelayMs,
  liveCoachResumeRemaining,
  liveCoachStepAfterResult,
  mappingDiagnoseErrorMessage,
  parseDiagnoseResponse,
  photoResizeAction,
} from '../src/domain/projectionMapping.ts';

const okBody = (extra = {}) => ({
  ok: true,
  status: 'needs_adjust',
  summary: '오른쪽 프로젝터 B가 왼쪽으로 기울었어요',
  speech: '오른쪽 프로젝터 B의 위쪽 왼쪽 코너를 왼쪽으로 조금 내려 주세요. A는 그대로 두세요.',
  steps: [
    { target: 'B · Quad TL', action: '왼쪽으로 미세 이동', reason: '가운데 세로선이 기울어요' },
    { target: 'B · Quad BL', action: '오른쪽으로 1~2px', reason: '아래쪽 세로선을 맞춰요' },
  ],
  blendTip: '수평이 맞은 뒤 Soft Edge를 켜고 Gamma 2.2부터 시작하세요.',
  model: 'gemini-3.5-flash-lite',
  latencyMs: 4100,
  ...extra,
});

/* ─────────────────────────── 요청 · context ─────────────────────────── */

test('상수: 진단 엔드포인트 · 30초 타임아웃 · 상태 라벨 · 실시간 한도', () => {
  assert.equal(DIAGNOSE_ENDPOINT, 'https://laim.co.kr/api/mapping/diagnose');
  assert.equal(DIAGNOSE_TIMEOUT_MS, 30000);
  assert.deepEqual(DIAGNOSE_STATUS_LABELS, { aligned: '정렬 완료', needs_adjust: '조정 필요', retake: '다시 찍기' });
  assert.ok(LIVE_COACH_MAX_DIAGNOSES >= 10 && LIVE_COACH_MAX_DIAGNOSES <= 12);
  assert.equal(LIVE_COACH_RESUME_EXTRA, 5);
  assert.equal(LIVE_COACH_MIN_INTERVAL_MS, 4000);
  assert.equal(LIVE_COACH_AFTER_SPEECH_MS, 1500);
  assert.equal(LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS, 4000);
  assert.match(LIVE_COACH_ALIGNED_MESSAGE, /완벽하게 맞았어요/);
  assert.match(LIVE_COACH_ALIGNED_MESSAGE, /Soft Edge/);
});

test('buildDiagnoseContext: 상황·블렌딩 세팅 → 서버 context (2대 가로 = 2h)', () => {
  const ctx = buildDiagnoseContext(
    { projectors: 'two-h', wall: 'flat', state: 'center' },
    { overlapPercent: 15, gamma: 2.2 },
    { symptom: '가운데 세로선이 기울어요', note: 'MadMapper' },
  );
  assert.deepEqual(ctx, {
    projectors: '2h',
    wallType: 'flat',
    overlapPct: 15,
    gamma: 2.2,
    symptom: '가운데 세로선이 기울어요',
    note: 'MadMapper',
  });
  assert.equal(buildDiagnoseContext({ projectors: 'one', wall: 'curved', state: null }, { overlapPercent: 10, gamma: 2 }).projectors, '1');
  assert.equal(buildDiagnoseContext({ projectors: 'two-v', wall: 'corner', state: null }, { overlapPercent: 10, gamma: 2 }).projectors, '2v');
});

test('buildDiagnoseContext: 빈 상황은 선택 항목을 빼고, 범위를 자른다 (overlap 0~60 · gamma 1~3.2 · 글자 수)', () => {
  const empty = buildDiagnoseContext({ projectors: null, wall: null, state: null }, { overlapPercent: 15, gamma: 2.2 });
  assert.deepEqual(empty, { overlapPct: 15, gamma: 2.2 });

  const clamped = buildDiagnoseContext(
    { projectors: null, wall: null, state: null },
    { overlapPercent: 99, gamma: 9 },
    { symptom: '가'.repeat(250), note: '나'.repeat(400) },
  );
  assert.equal(clamped.overlapPct, 60);
  assert.equal(clamped.gamma, 3.2);
  assert.equal(clamped.symptom.length, 200);
  assert.equal(clamped.note.length, 300);
  assert.equal('projectors' in clamped, false);
  assert.equal('wallType' in clamped, false);

  const low = buildDiagnoseContext({ projectors: null, wall: null, state: null }, { overlapPercent: -5, gamma: 0.2 }, { symptom: '   ', note: '' });
  assert.equal(low.overlapPct, 0);
  assert.equal(low.gamma, 1);
  assert.equal('symptom' in low, false);
  assert.equal('note' in low, false);
});

test('buildDiagnoseRequest: 순수 base64 → data URL · 이미 data URL 이면 유지 · 기본 mime image/jpeg', () => {
  const a = buildDiagnoseRequest({ imageBase64: 'QUJD', context: { projectors: '2h' } });
  assert.deepEqual(a, { imageBase64: 'data:image/jpeg;base64,QUJD', mimeType: 'image/jpeg', context: { projectors: '2h' } });
  const b = buildDiagnoseRequest({ imageBase64: 'data:image/png;base64,QUJD', mimeType: 'image/png' });
  assert.equal(b.imageBase64, 'data:image/png;base64,QUJD');
  assert.equal(b.mimeType, 'image/png');
  assert.equal('context' in b, false);
});

test('photoResizeAction: 긴 변만 1280px(또는 1024px)로 · 작거나 크기 모르면 null', () => {
  assert.deepEqual(photoResizeAction(4032, 3024), { resize: { width: 1280 } });
  assert.deepEqual(photoResizeAction(3024, 4032), { resize: { height: 1280 } });
  assert.equal(photoResizeAction(1280, 960), null);
  assert.equal(photoResizeAction(0, 100), null);
  assert.equal(photoResizeAction(Number.NaN, 100), null);
  assert.deepEqual(photoResizeAction(1920, 1080, 1024), { resize: { width: 1024 } });
  assert.deepEqual(photoResizeAction(1080, 1920, 1024), { resize: { height: 1024 } });
});

/* ─────────────────────────── 응답 파서 ─────────────────────────── */

test('parseDiagnoseResponse: 정상 응답 → 상태 · 요약 · 음성 · 단계 · 팁 · 모델 · 지연', () => {
  const res = parseDiagnoseResponse(okBody());
  assert.equal(res.status, 'needs_adjust');
  assert.equal(res.summary, '오른쪽 프로젝터 B가 왼쪽으로 기울었어요');
  assert.equal(res.steps.length, 2);
  assert.deepEqual(res.steps[0], { target: 'B · Quad TL', action: '왼쪽으로 미세 이동', reason: '가운데 세로선이 기울어요' });
  assert.equal(res.blendTip.startsWith('수평이'), true);
  assert.equal(res.model, 'gemini-3.5-flash-lite');
  assert.equal(res.latencyMs, 4100);
});

test('parseDiagnoseResponse: status 가 이상하면 needs_adjust · steps 는 최대 3개 · 빈 단계는 뺀다', () => {
  const many = okBody({
    status: 'weird',
    steps: [
      { target: 'A', action: 'a', reason: '' },
      { target: '', action: '', reason: '빈 항목' },
      { target: 'B', action: 'b', reason: 'r' },
      { target: 'C', action: 'c', reason: 'r' },
      { target: 'D', action: 'd', reason: 'r' },
    ],
  });
  const res = parseDiagnoseResponse(many);
  assert.equal(res.status, 'needs_adjust');
  assert.equal(res.steps.length, 3);
  assert.deepEqual(res.steps.map((s) => s.target), ['A', 'B', 'C']);
  assert.equal(parseDiagnoseResponse(okBody({ status: 'aligned' })).status, 'aligned');
  assert.equal(parseDiagnoseResponse(okBody({ status: 'retake' })).status, 'retake');
});

test('parseDiagnoseResponse: speech 가 비면 summary 로 · summary 가 비면 speech 로 · 둘 다 없으면 오류', () => {
  const a = parseDiagnoseResponse(okBody({ speech: '' }));
  assert.equal(a.speech, a.summary);
  const b = parseDiagnoseResponse(okBody({ summary: '', speech: '왼쪽으로 미세요' }));
  assert.equal(b.summary, '왼쪽으로 미세요');
  assert.throws(
    () => parseDiagnoseResponse(okBody({ summary: '', speech: '' })),
    (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'ai_invalid_response',
  );
  assert.throws(
    () => parseDiagnoseResponse({ ok: false }),
    (e) => e instanceof MappingDiagnoseError && e.code === 'ai_invalid_response',
  );
  assert.throws(() => parseDiagnoseResponse(null), MappingDiagnoseError);
});

/* ─────────────────────────── 오류 문구 ─────────────────────────── */

test('mappingDiagnoseErrorMessage: 400 · 413 · 429 · 503 을 쉬운 한국어로 구분한다', () => {
  const m400 = mappingDiagnoseErrorMessage(400);
  const m413 = mappingDiagnoseErrorMessage(413);
  const m429 = mappingDiagnoseErrorMessage(429);
  const m503 = mappingDiagnoseErrorMessage(503);
  assert.match(m400, /사진 정보를 읽지 못했어요/);
  assert.match(m413, /사진이 너무 커요/);
  assert.match(m429, /너무 잦아요/);
  assert.match(m503, /준비 중이에요/);
  assert.equal(new Set([m400, m413, m429, m503]).size, 4);
});

test('mappingDiagnoseErrorMessage: 502 는 서버 code 별로 다르게 안내한다', () => {
  const timeout = mappingDiagnoseErrorMessage(502, 'ai_timeout');
  const rate = mappingDiagnoseErrorMessage(502, 'ai_rate_limited');
  const blocked = mappingDiagnoseErrorMessage(502, 'ai_blocked');
  const unreachable = mappingDiagnoseErrorMessage(502, 'ai_unreachable');
  const invalid = mappingDiagnoseErrorMessage(502, 'ai_invalid_response');
  const failed = mappingDiagnoseErrorMessage(502, 'ai_failed');
  const fallback = mappingDiagnoseErrorMessage(502, 'something_else');
  assert.match(timeout, /시간 안에 끝나지 않았어요/);
  assert.match(rate, /한도에 닿았어요/);
  assert.match(blocked, /진단할 수 없는 내용/);
  assert.match(unreachable, /연결하지 못했어요/);
  assert.match(invalid, /해석하지 못했어요/);
  assert.match(failed, /처리하지 못했어요/);
  assert.match(fallback, /잠시 응답하지 않아요/);
  assert.equal(new Set([timeout, rate, blocked, unreachable, invalid, failed, fallback]).size, 7);
});

test('mappingDiagnoseErrorMessage: 타임아웃(30초) · 네트워크 · 기타 상태', () => {
  const t = mappingDiagnoseErrorMessage(0, 'timeout');
  const n = mappingDiagnoseErrorMessage(0, 'network_error');
  assert.match(t, /30초/);
  assert.match(n, /연결할 수 없어요/);
  assert.match(mappingDiagnoseErrorMessage(500), /\(500\)/);
  assert.equal(mappingDiagnoseErrorMessage(418, 'x', '서버가 알려 준 문구'), '서버가 알려 준 문구');
});

/* ─────────────────────────── diagnoseMappingPhoto (fetch 주입) ─────────────────────────── */

test('diagnoseMappingPhoto: POST 본문 · 헤더 · 200 응답을 그대로 돌려준다', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, text: async () => JSON.stringify(okBody()) };
  };
  const result = await diagnoseMappingPhoto(
    {
      imageBase64: 'data:image/jpeg;base64,QUJD',
      mimeType: 'image/jpeg',
      context: { projectors: '2h', wallType: 'flat', overlapPct: 15, gamma: 2.2 },
    },
    { fetchImpl },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, DIAGNOSE_ENDPOINT);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.mimeType, 'image/jpeg');
  assert.equal(body.imageBase64, 'data:image/jpeg;base64,QUJD');
  assert.deepEqual(body.context, { projectors: '2h', wallType: 'flat', overlapPct: 15, gamma: 2.2 });
  assert.equal(result.status, 'needs_adjust');
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.equal(result.latencyMs, 4100);
});

test('diagnoseMappingPhoto: 502 ai_blocked · 503 · 429 는 상태에 맞는 한국어 오류를 던진다', async () => {
  const respond = (status, body) => async () => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });

  await assert.rejects(
    diagnoseMappingPhoto({ imageBase64: 'QUJD' }, { fetchImpl: respond(502, { ok: false, code: 'ai_blocked', error: 'blocked' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'ai_blocked' && /진단할 수 없는 내용/.test(e.message),
  );
  await assert.rejects(
    diagnoseMappingPhoto({ imageBase64: 'QUJD' }, { fetchImpl: respond(503, { ok: false, code: 'ai_not_configured', error: 'not configured' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 503 && /준비 중/.test(e.message),
  );
  await assert.rejects(
    diagnoseMappingPhoto({ imageBase64: 'QUJD' }, { fetchImpl: respond(429, { ok: false, code: 'too_many_requests', error: 'too many' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 429 && /너무 잦아요/.test(e.message),
  );
  await assert.rejects(
    diagnoseMappingPhoto({ imageBase64: 'QUJD' }, { fetchImpl: respond(413, { ok: false, code: 'payload_too_large', error: 'big' }) }),
    (e) => e instanceof MappingDiagnoseError && e.status === 413 && /사진이 너무 커요/.test(e.message),
  );
});

test('diagnoseMappingPhoto: 200 인데 ok!==true 거나 본문이 JSON 이 아니면 ai_invalid_response', async () => {
  await assert.rejects(
    diagnoseMappingPhoto(
      { imageBase64: 'QUJD' },
      { fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: false, code: 'ai_invalid_response' }) }) },
    ),
    (e) => e instanceof MappingDiagnoseError && e.status === 502 && e.code === 'ai_invalid_response' && /해석하지 못했어요/.test(e.message),
  );
  await assert.rejects(
    diagnoseMappingPhoto({ imageBase64: 'QUJD' }, { fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<html>oops</html>' }) }),
    (e) => e instanceof MappingDiagnoseError && e.code === 'ai_invalid_response',
  );
});

test('diagnoseMappingPhoto: 네트워크 실패는 network_error · AbortError 는 timeout 문구', async () => {
  await assert.rejects(
    diagnoseMappingPhoto(
      { imageBase64: 'QUJD' },
      {
        fetchImpl: async () => {
          throw new TypeError('Network request failed');
        },
      },
    ),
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
    diagnoseMappingPhoto({ imageBase64: 'QUJD' }, { fetchImpl: abortingFetch, timeoutMs: 20 }),
    (e) => e instanceof MappingDiagnoseError && e.status === 0 && e.code === 'timeout' && /30초/.test(e.message),
  );
});

/* ─────────────────────────── 실시간 카메라 코칭 로직 ─────────────────────────── */

test('liveCoachStepAfterResult: aligned 면 일시정지 · 남은 횟수 0이면 한도 일시정지 · 아니면 계속', () => {
  assert.equal(liveCoachStepAfterResult('aligned', 7), 'pause_aligned');
  assert.equal(liveCoachStepAfterResult('aligned', 0), 'pause_aligned');
  assert.equal(liveCoachStepAfterResult('needs_adjust', 1), 'continue');
  assert.equal(liveCoachStepAfterResult('retake', 5), 'continue');
  assert.equal(liveCoachStepAfterResult('needs_adjust', 0), 'pause_limit');
  assert.equal(liveCoachStepAfterResult('retake', 0), 'pause_limit');
});

test('liveCoachResumeRemaining: 한도 일시정지에서만 5회 추가 · 그 외에는 유지', () => {
  assert.equal(liveCoachResumeRemaining(0, true), 5);
  assert.equal(liveCoachResumeRemaining(3, true), 8);
  assert.equal(liveCoachResumeRemaining(3, false), 3);
  assert.equal(liveCoachResumeRemaining(-2, false), 0);
});

test('estimateSpeechMs · liveCoachNextDelayMs: 음성이 꺼지면 4초 · 켜지면 예상 재생 + 4초', () => {
  assert.equal(estimateSpeechMs(''), 0);
  assert.equal(estimateSpeechMs('   '), 0);
  assert.equal(estimateSpeechMs('가나다라마바사아자차'), 600 + 10 * 190);
  assert.equal(liveCoachNextDelayMs('왼쪽으로 미세요', false), LIVE_COACH_MIN_INTERVAL_MS);
  assert.equal(liveCoachNextDelayMs('', true), LIVE_COACH_MIN_INTERVAL_MS);
  assert.equal(liveCoachNextDelayMs('왼쪽으로 미세요', true), estimateSpeechMs('왼쪽으로 미세요') + LIVE_COACH_SPEECH_FALLBACK_BUFFER_MS);
  assert.ok(liveCoachNextDelayMs('왼쪽으로 미세요', true) > LIVE_COACH_MIN_INTERVAL_MS);
});
