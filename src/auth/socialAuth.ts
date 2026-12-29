/**
 * 소셜 로그인 런타임 — 각 공급자의 네이티브 SDK 로 신원 증명을 받아 서버에서 검증한다.
 *
 *   · Apple   expo-apple-authentication  → identityToken(Apple 이 서명한 JWT) + 첫 로그인 이름(fullName)
 *   · 카카오   @react-native-seoul/kakao-login → 카카오톡 앱으로 바로 넘어가 한 번에 로그인 → accessToken
 *   · 네이버   @react-native-seoul/naver-login → 네이버 앱/계정 로그인 → accessToken
 *   · 구글     @react-native-google-signin/google-signin → Google 계정 선택 → idToken
 *
 * 받은 증명은 POST /api/auth/oauth/:provider 로 보내고, 응답 해석은 src/domain/socialAuth.ts 가 한다.
 * 웹(laim.co.kr/app)에는 소셜 버튼을 두지 않는다 — 웹은 휴대폰 번호 + 인증번호 로그인만 쓴다.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';

import { ApiClientError, apiSocialLogin } from '@/api/client';
import {
  interpretSocialLoginResponse,
  parseOAuthClientConfig,
  socialLoginErrorMessage,
  type OAuthClientConfig,
  type SocialLoginOutcome,
  type SocialProvider,
} from '@/domain/socialAuth';

/** SDK 키는 app.config.js 가 expo.extra.oauth 로 꽂아 준다 (원본: oauth.config.js) */
export function currentOAuthClientConfig(): OAuthClientConfig {
  const extra = Constants.expoConfig?.extra as { oauth?: unknown } | undefined;
  return parseOAuthClientConfig(extra?.oauth);
}

/** 소셜 로그인 실패 — 화면에는 message 를 그대로 보여 준다 */
export class SocialLoginError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SocialLoginError';
    this.code = code;
  }
}

function cancelError(): SocialLoginError {
  const err = new SocialLoginError('cancelled', '로그인을 취소했어요.');
  return err;
}

/** 사용자가 로그인 창을 닫았을 때 — 오류 문구 대신 조용히 넘어간다 */
export function isSocialCancel(err: unknown): boolean {
  if (!err) return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  return (
    code === 'ERR_REQUEST_CANCELED' ||
    code === 'ERR_CANCELED' ||
    code === 'CANCELLED' ||
    code === 'cancelled' ||
    /cancel/i.test(message) ||
    /취소/.test(message)
  );
}

/** 소셜 로그인 중 생긴 오류를 사용자에게 보여 줄 한국어 문장으로 */
export function socialLoginErrorText(err: unknown): string {
  if (err instanceof ApiClientError) return socialLoginErrorMessage(err.code, err.message);
  if (err instanceof SocialLoginError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return socialLoginErrorMessage(undefined);
}

/* ───────────── 공급자별 SDK 호출 (필요할 때만 불러온다) ───────────── */

async function appleCredential(): Promise<Record<string, unknown>> {
  const AppleAuthentication = require('expo-apple-authentication') as typeof import('expo-apple-authentication');
  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
  });
  if (!credential || typeof credential.identityToken !== 'string' || !credential.identityToken) {
    throw new SocialLoginError('oauth_invalid_token', 'Apple 로그인 확인값을 받지 못했어요. 다시 시도해 주세요.');
  }
  // 이름은 Apple 이 첫 로그인 때만 준다 — 있으면 함께 보내 새 계정의 활동명으로 미리 채운다
  const full = credential.fullName;
  const fullName =
    full && (full.givenName || full.familyName)
      ? { givenName: full.givenName || '', familyName: full.familyName || '' }
      : undefined;
  return fullName
    ? { identityToken: credential.identityToken, fullName }
    : { identityToken: credential.identityToken };
}

async function kakaoCredential(): Promise<Record<string, unknown>> {
  const mod = require('@react-native-seoul/kakao-login') as {
    login?: () => Promise<{ accessToken?: string } | null>;
    default?: { login?: () => Promise<{ accessToken?: string } | null> };
  };
  // Metro/Babel 의 ESM 상호운용에 따라 named export 또는 default 에 있을 수 있다
  const login = mod.login ?? mod.default?.login;
  if (typeof login !== 'function') {
    throw new SocialLoginError('oauth_verify_failed', '카카오 로그인 모듈을 찾지 못했어요. 앱을 다시 열어 주세요.');
  }
  const token = await login();
  if (!token || typeof token.accessToken !== 'string' || !token.accessToken) {
    throw new SocialLoginError('oauth_verify_failed', '카카오 로그인하지 못했어요. 다시 시도해 주세요.');
  }
  return { accessToken: token.accessToken };
}

let naverInitializedKey: string | null = null;

async function naverCredential(cfg: OAuthClientConfig): Promise<Record<string, unknown>> {
  const mod = require('@react-native-seoul/naver-login') as {
    default?: typeof import('@react-native-seoul/naver-login').default;
  } & Partial<typeof import('@react-native-seoul/naver-login')>;
  const NaverLogin = mod.default ?? (mod as unknown as typeof import('@react-native-seoul/naver-login').default);
  const initKey = `${cfg.naverClientId}:${cfg.naverUrlScheme}`;
  // iOS 는 앱 실행 뒤 첫 initialize 값만 적용된다 — 같은 설정이면 한 번만 부른다
  if (naverInitializedKey !== initKey) {
    NaverLogin.initialize({
      consumerKey: cfg.naverClientId,
      consumerSecret: cfg.naverClientSecret,
      appName: '라임',
      serviceUrlSchemeIOS: cfg.naverUrlScheme,
    });
    naverInitializedKey = initKey;
  }
  const res = await NaverLogin.login();
  if (res && res.isSuccess && res.successResponse?.accessToken) {
    return { accessToken: res.successResponse.accessToken };
  }
  if (res && res.failureResponse?.isCancel) throw cancelError();
  throw new SocialLoginError('oauth_verify_failed', '네이버 로그인하지 못했어요. 다시 시도해 주세요.');
}

async function googleCredential(cfg: OAuthClientConfig): Promise<Record<string, unknown>> {
  const { GoogleSignin } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
  GoogleSignin.configure({
    iosClientId: Platform.OS === 'ios' ? cfg.googleIosClientId : undefined,
    webClientId: cfg.googleWebClientId || undefined,
    scopes: ['email', 'profile'],
  });
  const res = await GoogleSignin.signIn();
  if (res.type === 'cancelled') throw cancelError();
  const data = res.type === 'success' ? res.data : null;
  const idToken = data?.idToken;
  if (!idToken) {
    throw new SocialLoginError('oauth_verify_failed', '구글 로그인 확인값을 받지 못했어요. 다시 시도해 주세요.');
  }
  return { idToken };
}

async function providerCredential(provider: SocialProvider, cfg: OAuthClientConfig): Promise<Record<string, unknown>> {
  if (Platform.OS === 'web') {
    throw new SocialLoginError('unsupported', '웹에서는 휴대폰 번호로 로그인해 주세요.');
  }
  switch (provider) {
    case 'apple':
      return appleCredential();
    case 'kakao':
      return kakaoCredential();
    case 'naver':
      return naverCredential(cfg);
    case 'google':
      return googleCredential(cfg);
    default:
      throw new SocialLoginError('unknown_provider', '알 수 없는 소셜 로그인이에요.');
  }
}

/**
 * 네이티브 SDK 로그인 → 서버 검증.
 * 돌려주는 결과: 세션 토큰(이미 아는 계정) · 휴대폰 확인 대기(새 계정) · invalid
 * 취소는 SocialLoginError('cancelled') 로 던진다.
 */
export async function runNativeSocialLogin(
  provider: SocialProvider,
  cfg: OAuthClientConfig = currentOAuthClientConfig(),
): Promise<SocialLoginOutcome> {
  const credential = await providerCredential(provider, cfg);
  const res = await apiSocialLogin(provider, credential);
  return interpretSocialLoginResponse(res);
}
