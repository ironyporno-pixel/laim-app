/**
 * 소셜 로그인(Apple · 카카오 · 네이버 · 구글) — 순수 규칙 (React Native 의존 없음)
 *
 * 앱은 각 공급자의 **네이티브 SDK** 로 로그인해 신원 증명(Apple identityToken · Google idToken ·
 * 카카오/네이버 accessToken)을 받고, 서버 `POST /api/auth/oauth/:provider` 로 보낸다.
 * 서버가 검증을 마치면 둘 중 하나를 돌려준다.
 *   · 이미 아는 계정   → { ok, needsPhone: false, token, profile, isNew }   → 바로 로그인
 *   · 처음 보는 소셜   → { ok, needsPhone: true, ticket, provider, name, email, picture }
 *                        → 앱이 휴대폰 번호 + 인증번호(OTP)를 한 번 확인하며 가입
 *
 * 이 파일은 그 규칙만 담는다 — config 읽기 · 버튼 활성 여부 · 서버 응답 해석 · 오류 문구.
 * 실제 SDK 호출은 src/auth/socialAuth.ts.
 */

export type SocialProvider = 'apple' | 'kakao' | 'naver' | 'google';

/** 화면에 보여 주는 순서 — 애플을 먼저 두어 나머지와 같은 크기·같은 자리(지침 4.8)로 둔다 */
export const SOCIAL_PROVIDERS: readonly SocialProvider[] = ['apple', 'kakao', 'naver', 'google'];

export const SOCIAL_PROVIDER_LABEL: Record<SocialProvider, string> = {
  apple: 'Apple',
  kakao: '카카오',
  naver: '네이버',
  google: '구글',
};

/** app.config.js 가 expo.extra.oauth 로 꽂아 주는 빌드 설정 (oauth.config.js 에서 채운다) */
export interface OAuthClientConfig {
  appleEnabled: boolean;
  kakaoNativeAppKey: string;
  naverClientId: string;
  naverClientSecret: string;
  naverUrlScheme: string;
  googleIosClientId: string;
  googleIosUrlScheme: string;
  googleWebClientId: string;
}

export const DEFAULT_OAUTH_CLIENT_CONFIG: OAuthClientConfig = {
  appleEnabled: true,
  kakaoNativeAppKey: '',
  naverClientId: '',
  naverClientSecret: '',
  naverUrlScheme: 'laimnaver',
  googleIosClientId: '',
  googleIosUrlScheme: '',
  googleWebClientId: '',
};

function clean(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** expo.extra.oauth(또는 없음/깨진 값)을 안전하게 OAuthClientConfig 로 정리한다 */
export function parseOAuthClientConfig(raw: unknown): OAuthClientConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_OAUTH_CLIENT_CONFIG };
  const r = raw as Record<string, unknown>;
  return {
    appleEnabled: r.appleEnabled !== false,
    kakaoNativeAppKey: clean(r.kakaoNativeAppKey),
    naverClientId: clean(r.naverClientId),
    naverClientSecret: clean(r.naverClientSecret),
    naverUrlScheme: clean(r.naverUrlScheme) || DEFAULT_OAUTH_CLIENT_CONFIG.naverUrlScheme,
    googleIosClientId: clean(r.googleIosClientId),
    googleIosUrlScheme: clean(r.googleIosUrlScheme),
    googleWebClientId: clean(r.googleWebClientId),
  };
}

/** 이 빌드에 그 공급자의 SDK 키가 채워져 있는지 */
export function isSocialProviderConfigured(provider: SocialProvider, cfg: OAuthClientConfig): boolean {
  switch (provider) {
    case 'apple':
      return cfg.appleEnabled;
    case 'kakao':
      return cfg.kakaoNativeAppKey.length > 0;
    case 'naver':
      return cfg.naverClientId.length > 0 && cfg.naverClientSecret.length > 0 && cfg.naverUrlScheme.length > 0;
    case 'google':
      return cfg.googleIosClientId.length > 0 && cfg.googleIosUrlScheme.startsWith('com.googleusercontent.apps.');
    default:
      return false;
  }
}

/** 플랫폼까지 따진 사용 가능 여부 — 웹에는 소셜 버튼을 두지 않고(휴대폰 번호 로그인만), Android 는 Apple 로그인 없음 */
export function isSocialProviderAvailable(provider: SocialProvider, cfg: OAuthClientConfig, os: string): boolean {
  if (os === 'web') return false;
  if (provider === 'apple' && os !== 'ios') return false;
  return isSocialProviderConfigured(provider, cfg);
}

/** 서버가 새 소셜 계정에 돌려준 "휴대폰 번호 확인 대기" 정보 (30분 유효) */
export interface SocialPending {
  ticket: string;
  provider: SocialProvider;
  email: string | null;
  name: string | null;
  picture: string | null;
}

export type SocialLoginOutcome =
  | { kind: 'session'; token: string; isNew: boolean }
  | { kind: 'needs-phone'; pending: SocialPending }
  | { kind: 'invalid' };

function asProvider(v: unknown): SocialProvider {
  return v === 'apple' || v === 'kakao' || v === 'naver' || v === 'google' ? v : 'apple';
}

function optStr(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
}

/** POST /api/auth/oauth/:provider 응답을 앱이 다룰 결과로 해석한다 */
export function interpretSocialLoginResponse(raw: unknown): SocialLoginOutcome {
  if (!raw || typeof raw !== 'object') return { kind: 'invalid' };
  const r = raw as Record<string, unknown>;
  if (r.ok !== true) return { kind: 'invalid' };

  if (r.needsPhone === true) {
    const ticket = optStr(r.ticket);
    if (!ticket) return { kind: 'invalid' };
    return {
      kind: 'needs-phone',
      pending: {
        ticket,
        provider: asProvider(r.provider),
        email: optStr(r.email),
        name: optStr(r.name),
        picture: optStr(r.picture),
      },
    };
  }

  const token = optStr(r.token);
  if (!token) return { kind: 'invalid' };
  return { kind: 'session', token, isNew: r.isNew === true };
}

/** 이름 입력칸에 미리 채워 둘 값 — 공급자 닉네임을 20자(서버 제한)로 자른다 */
export function socialNameHint(pending: Pick<SocialPending, 'name'> | null | undefined): string {
  if (!pending || typeof pending.name !== 'string') return '';
  return pending.name.replace(/\s+/g, ' ').trim().slice(0, 20);
}

/** 소셜 로그인 실패(코드)를 사용자에게 보여 줄 한국어 문장으로 바꾼다 */
export function socialLoginErrorMessage(code: string | undefined, fallback = '소셜 로그인을 마치지 못했어요. 잠시 후 다시 시도해 주세요.'): string {
  switch (code) {
    case 'provider_not_configured':
      return '아직 준비 중인 로그인이에요. 지금은 휴대폰 번호로 로그인해 주세요.';
    case 'social_expired':
      return '소셜 가입 확인이 만료됐어요. 소셜 로그인을 다시 시도해 주세요.';
    case 'oauth_audience_mismatch':
    case 'oauth_app_mismatch':
    case 'oauth_invalid_token':
    case 'oauth_token_expired':
    case 'oauth_verify_failed':
    case 'oauth_jwks_failed':
      return '소셜 로그인 확인에 실패했어요. 잠시 후 다시 시도해 주세요.';
    case 'banned':
      return '이용이 제한된 계정이에요. 운영진에게 문의해 주세요.';
    case 'network_error':
    case 'timeout':
      return '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.';
    default:
      return fallback;
  }
}

/** 버튼 배지 문구 — 이 빌드에 키가 없어 아직 쓸 수 없는 공급자 */
export const SOCIAL_NOT_READY_LABEL = '준비 중';
