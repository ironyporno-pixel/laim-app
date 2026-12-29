/**
 * 라임 소셜 로그인(네이티브 SDK) 키 — 오늘 밤 eas build 전에 이 파일의 값을 채운다.
 *
 *  · 발급 방법·입력값은 notes/라임-소셜-로그인-준비물.md (워크스페이스 notes/)
 *  · app.config.js 가 이 값을 config plugin (Info.plist URL scheme · KAKAO_APP_KEY · reversed client ID) 과
 *    expo.extra.oauth (앱 코드가 읽는 런타임 값) 로 꽂아 준다.
 *  · 비워 둔 공급자는 앱에서 버튼에 "준비 중" 이 붙고 로그인을 시도하지 않는다 (빌드는 그대로 된다).
 *  · 여기 들어가는 값은 앱에 그대로 들어가는 공개 값이다(네이버 Client Secret 은 SDK 규격상 앱이 갖는 값).
 *    서버 시크릿은 여기에 두지 않는다 — 서버는 Cloudflare 환경변수로 따로 받는다.
 */
module.exports = {
  /* ── Apple — 별도 키 없음 ──────────────────────────────────────────
   * Sign in with Apple 은 Xcode entitlement(com.apple.developer.applesignin, app.json + 플러그인이 넣는다)과
   *  - developer.apple.com > Identifiers > App ID kr.co.laim.app 에서 Sign in with Apple 켜기 (또는 EAS 가 빌드 때 켬)
   *  - 서버 환경변수 APPLE_BUNDLE_ID (기본값 kr.co.laim.app)
   * 만 있으면 된다. 이 파일에 적을 값은 없다.
   */

  /* ── 카카오 ───────────────────────────────────────────────────────
   * developers.kakao.com > 내 애플리케이션 > (앱) > 플랫폼 키 > iOS > 네이티브 앱 키
   * (32자리 영소문자/숫자. REST API 키가 아니라 "네이티브 앱 키") */
  kakaoNativeAppKey: '9b51074c513987275b7f7aed71d31af2',

  /* ── 네이버 ───────────────────────────────────────────────────────
   * developers.naver.com > Application > 내 애플리케이션 > (앱) > Client ID / Client Secret
   * urlScheme 은 네이버 앱 등록 화면의 "URL Scheme" 에 적는 값과 정확히 같아야 한다 (소문자·숫자). */
  naverClientId: 'YHS3mb7iF_EIhOIOPwfS',
  naverClientSecret: 'I8xN8L9Z3L',
  naverUrlScheme: 'laimnaver',

  /* ── 구글 ─────────────────────────────────────────────────────────
   * Google Cloud Console > 사용자 인증 정보 > OAuth 2.0 클라이언트 ID (iOS, 번들 ID kr.co.laim.app)
   *  · googleIosClientId  : 예) 123456789012-abc123….apps.googleusercontent.com
   *  · googleIosUrlScheme : 위 클라이언트 ID 의 반대(reversed) 클라이언트 ID
   *                         예) com.googleusercontent.apps.123456789012-abc123…  (자동으로 만들어진다)
   *  · googleWebClientId  : (선택) 웹 클라이언트 ID — 서버가 서버 클라이언트 ID 로 검증할 때만.
   *                         비워 두면 iOS 클라이언트 ID 를 그대로 서버 검증(aud)에 쓴다. */
  googleIosClientId: '204524300349-7qol2telhtond97v2biuopesjualoce1.apps.googleusercontent.com',
  googleIosUrlScheme: 'com.googleusercontent.apps.204524300349-7qol2telhtond97v2biuopesjualoce1',
  googleWebClientId: '',
};
