// 실행: node --experimental-strip-types --test tests/socialAuth.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_OAUTH_CLIENT_CONFIG,
  SOCIAL_PROVIDERS,
  SOCIAL_PROVIDER_LABEL,
  interpretSocialLoginResponse,
  isSocialProviderAvailable,
  isSocialProviderConfigured,
  parseOAuthClientConfig,
  socialLoginErrorMessage,
  socialNameHint,
} from '../src/domain/socialAuth.ts';

/* ───────────── 설정 파싱 ───────────── */

test('parseOAuthClientConfig: 없음·깨진 값은 기본값(키 비어 있음, naverUrlScheme=laimnaver)', () => {
  for (const raw of [null, undefined, 'nope', 42, []]) {
    const cfg = parseOAuthClientConfig(raw);
    assert.deepEqual(cfg, DEFAULT_OAUTH_CLIENT_CONFIG);
    assert.equal(cfg.naverUrlScheme, 'laimnaver');
    assert.equal(cfg.appleEnabled, true);
  }
});

test('parseOAuthClientConfig: 값 공백을 다듬고 appleEnabled=false 를 존중한다', () => {
  const cfg = parseOAuthClientConfig({
    appleEnabled: false,
    kakaoNativeAppKey: '  abcdef  ',
    naverClientId: ' nid ',
    naverClientSecret: 'nsec',
    naverUrlScheme: '  ',
    googleIosClientId: '123.apps.googleusercontent.com',
    googleIosUrlScheme: ' com.googleusercontent.apps.123 ',
    googleWebClientId: ' web ',
  });
  assert.equal(cfg.appleEnabled, false);
  assert.equal(cfg.kakaoNativeAppKey, 'abcdef');
  assert.equal(cfg.naverClientId, 'nid');
  assert.equal(cfg.naverUrlScheme, 'laimnaver'); // 빈 문자열이면 기본 scheme
  assert.equal(cfg.googleIosUrlScheme, 'com.googleusercontent.apps.123');
  assert.equal(cfg.googleWebClientId, 'web');
});

/* ───────────── 버튼 활성(준비 여부) ───────────── */

test('isSocialProviderConfigured: 공급자별로 필요한 키가 다르다', () => {
  const empty = parseOAuthClientConfig(null);
  assert.equal(isSocialProviderConfigured('apple', empty), true);
  assert.equal(isSocialProviderConfigured('kakao', empty), false);
  assert.equal(isSocialProviderConfigured('naver', empty), false);
  assert.equal(isSocialProviderConfigured('google', empty), false);

  assert.equal(isSocialProviderConfigured('kakao', { ...empty, kakaoNativeAppKey: 'k' }), true);
  assert.equal(isSocialProviderConfigured('naver', { ...empty, naverClientId: 'a', naverClientSecret: 'b' }), true);
  assert.equal(isSocialProviderConfigured('naver', { ...empty, naverClientId: 'a', naverUrlScheme: 'x' }), false);
  assert.equal(
    isSocialProviderConfigured('google', { ...empty, googleIosClientId: 'id', googleIosUrlScheme: 'wrong.scheme' }),
    false,
  );
  assert.equal(
    isSocialProviderConfigured('google', {
      ...empty,
      googleIosClientId: 'id',
      googleIosUrlScheme: 'com.googleusercontent.apps.123-abc',
    }),
    true,
  );
});

test('isSocialProviderAvailable: 웹에는 소셜 버튼 없음 · Android 는 Apple 없음 · iOS 는 네 종류', () => {
  const full = parseOAuthClientConfig({
    kakaoNativeAppKey: 'k',
    naverClientId: 'n',
    naverClientSecret: 's',
    googleIosClientId: 'gid',
    googleIosUrlScheme: 'com.googleusercontent.apps.1',
  });
  for (const p of SOCIAL_PROVIDERS) assert.equal(isSocialProviderAvailable(p, full, 'web'), false);
  assert.equal(isSocialProviderAvailable('apple', full, 'android'), false);
  assert.equal(isSocialProviderAvailable('kakao', full, 'android'), true);
  for (const p of SOCIAL_PROVIDERS) assert.equal(isSocialProviderAvailable(p, full, 'ios'), true);
  // 키가 비어 있으면 iOS 에서도 안 켜진다
  const empty = parseOAuthClientConfig(null);
  assert.equal(isSocialProviderAvailable('apple', empty, 'ios'), true);
  assert.equal(isSocialProviderAvailable('kakao', empty, 'ios'), false);
});

test('SOCIAL_PROVIDERS: 네 종류, Apple 이 첫 자리 (지침 4.8 — 같은 크기 타일)', () => {
  assert.deepEqual([...SOCIAL_PROVIDERS], ['apple', 'kakao', 'naver', 'google']);
  assert.deepEqual(
    SOCIAL_PROVIDERS.map((p) => SOCIAL_PROVIDER_LABEL[p]),
    ['Apple', '카카오', '네이버', '구글'],
  );
});

/* ───────────── 서버 응답 해석 ───────────── */

test('interpretSocialLoginResponse: 이미 아는 계정 → 세션', () => {
  const out = interpretSocialLoginResponse({ ok: true, needsPhone: false, token: 't'.repeat(64), isNew: false });
  assert.deepEqual(out, { kind: 'session', token: 't'.repeat(64), isNew: false });
});

test('interpretSocialLoginResponse: 처음 보는 소셜 → 휴대폰 확인 대기(티켓·프로필 힌트)', () => {
  const out = interpretSocialLoginResponse({
    ok: true,
    needsPhone: true,
    ticket: 'a'.repeat(48),
    provider: 'kakao',
    email: null,
    name: '카카오신규',
    picture: 'https://img.example/k.png',
  });
  assert.deepEqual(out, {
    kind: 'needs-phone',
    pending: {
      ticket: 'a'.repeat(48),
      provider: 'kakao',
      email: null,
      name: '카카오신규',
      picture: 'https://img.example/k.png',
    },
  });
});

test('interpretSocialLoginResponse: 알 수 없는 provider 는 안전한 기본값(apple)으로, 빈 값은 null', () => {
  const out = interpretSocialLoginResponse({
    ok: true,
    needsPhone: true,
    ticket: 'x',
    provider: 'telegram',
    email: '  ',
    name: '',
    picture: undefined,
  });
  assert.equal(out.kind, 'needs-phone');
  assert.equal(out.pending.provider, 'apple');
  assert.equal(out.pending.email, null);
  assert.equal(out.pending.name, null);
  assert.equal(out.pending.picture, null);
});

test('interpretSocialLoginResponse: 티켓·토큰이 없거나 ok!==true 면 invalid', () => {
  assert.deepEqual(interpretSocialLoginResponse(null), { kind: 'invalid' });
  assert.deepEqual(interpretSocialLoginResponse({ ok: false, error: 'x' }), { kind: 'invalid' });
  assert.deepEqual(interpretSocialLoginResponse({ ok: true, needsPhone: true }), { kind: 'invalid' });
  assert.deepEqual(interpretSocialLoginResponse({ ok: true, needsPhone: false }), { kind: 'invalid' });
  assert.deepEqual(interpretSocialLoginResponse({ ok: true, token: '   ' }), { kind: 'invalid' });
});

test('interpretSocialLoginResponse: isNew 가 truthy 여도 true 만 인정', () => {
  const out = interpretSocialLoginResponse({ ok: true, token: 'tok', isNew: 'yes' });
  assert.equal(out.kind, 'session');
  assert.equal(out.isNew, false);
});

/* ───────────── 이름 힌트 · 오류 문구 ───────────── */

test('socialNameHint: 공백을 다듬고 20자에서 자른다', () => {
  assert.equal(socialNameHint(null), '');
  assert.equal(socialNameHint({ name: null }), '');
  assert.equal(socialNameHint({ name: '  수공간   경민 ' }), '수공간 경민');
  const long = '가'.repeat(30);
  assert.equal(socialNameHint({ name: long }).length, 20);
});

test('socialLoginErrorMessage: 준비 중·만료·검증 실패·차단·네트워크를 한국어로 안내', () => {
  assert.match(socialLoginErrorMessage('provider_not_configured'), /준비 중/);
  assert.match(socialLoginErrorMessage('social_expired'), /만료/);
  for (const code of ['oauth_invalid_token', 'oauth_audience_mismatch', 'oauth_app_mismatch', 'oauth_token_expired', 'oauth_verify_failed']) {
    assert.match(socialLoginErrorMessage(code), /확인에 실패/);
  }
  assert.match(socialLoginErrorMessage('banned'), /제한된 계정/);
  assert.match(socialLoginErrorMessage('network_error'), /인터넷 연결/);
  assert.equal(socialLoginErrorMessage('something_else', '직접 문구'), '직접 문구');
  assert.ok(socialLoginErrorMessage(undefined).length > 0);
});
