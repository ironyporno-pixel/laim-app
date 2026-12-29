/**
 * 동적 Expo 설정 — app.json 의 정적 설정(config)에 소셜 로그인(네이티브 SDK) 값을 꽂아 준다.
 *
 *   oauth.config.js  ──(빌드 때 config plugin)──►  Info.plist URL scheme · KAKAO_APP_KEY · reversed client ID
 *                    ──(expo.extra.oauth)────────►  앱 코드가 읽는 런타임 값 (src/auth/socialAuth.ts)
 *
 * 키가 비어 있으면 그 공급자의 config plugin 은 넣지 않는다 (Google 플러그인은 형식이 틀린 scheme 을 받으면
 * 빌드를 막기 때문). 키를 채우면 그때부터 플러그인과 앱 코드가 함께 켜진다 — 빌드는 언제나 된다.
 */
const oauth = require('./oauth.config.js');

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

module.exports = ({ config }) => {
  const expo = config;
  const plugins = Array.isArray(expo.plugins) ? [...expo.plugins] : [];
  const indexOf = (name) => plugins.findIndex((p) => (Array.isArray(p) ? p[0] : p) === name);
  const setPlugin = (name, props) => {
    const i = indexOf(name);
    if (i >= 0) plugins[i] = [name, props];
    else plugins.push([name, props]);
  };

  // Apple — 항상 포함 (entitlement com.apple.developer.applesignin)
  if (indexOf('expo-apple-authentication') < 0) plugins.push('expo-apple-authentication');

  const kakaoKey = clean(oauth.kakaoNativeAppKey);
  const naverScheme = clean(oauth.naverUrlScheme) || 'laimnaver';
  const googleScheme = clean(oauth.googleIosUrlScheme);
  const googleClientId = clean(oauth.googleIosClientId);

  // 카카오 — 네이티브 앱 키가 있을 때만: kakao{NATIVE_APP_KEY} URL scheme + KAKAO_APP_KEY
  if (kakaoKey) {
    setPlugin('@react-native-seoul/kakao-login', { kakaoAppKey: kakaoKey });
    // Android 빌드 대비 카카오 Maven 저장소 (iOS 빌드에는 영향 없음)
    const bp = indexOf('expo-build-properties');
    if (bp >= 0 && Array.isArray(plugins[bp])) {
      const props = { ...(plugins[bp][1] || {}) };
      const repos = Array.isArray(props.android?.extraMavenRepos) ? props.android.extraMavenRepos : [];
      const KAKAO_MAVEN = 'https://devrepo.kakao.com/nexus/content/groups/public/';
      props.android = { ...(props.android || {}), extraMavenRepos: repos.includes(KAKAO_MAVEN) ? repos : [...repos, KAKAO_MAVEN] };
      plugins[bp] = ['expo-build-properties', props];
    }
  }

  // 네이버 — urlScheme 은 항상 등록 (키는 앱 코드가 initialize 할 때 쓴다)
  setPlugin('@react-native-seoul/naver-login', { urlScheme: naverScheme });

  // 구글 — reversed client ID(com.googleusercontent.apps.…)가 형식에 맞을 때만
  if (googleScheme.startsWith('com.googleusercontent.apps.')) {
    setPlugin('@react-native-google-signin/google-signin', { iosUrlScheme: googleScheme });
  }

  return {
    ...expo,
    plugins,
    extra: {
      ...(expo.extra || {}),
      oauth: {
        appleEnabled: true,
        kakaoNativeAppKey: kakaoKey,
        naverClientId: clean(oauth.naverClientId),
        naverClientSecret: clean(oauth.naverClientSecret),
        naverUrlScheme: naverScheme,
        googleIosClientId: googleClientId,
        googleIosUrlScheme: googleScheme,
        googleWebClientId: clean(oauth.googleWebClientId),
      },
    },
  };
};
