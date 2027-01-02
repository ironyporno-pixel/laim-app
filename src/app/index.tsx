import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  Animated,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LaimLaserLoader } from '@/components/LaimLaserLoader';
import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { SocialLoginButtons } from '@/components/SocialLoginButtons';
import { HERO_IMAGE } from '@/data/images';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { useApp } from '@/store/AppStore';
import { GLASS } from '@/theme/spatial';

/**
 * 온보딩(웰컴) — W1 글래스 시안 (`laim-welcome-glass-w1.png`, 2026-12-28 대표님 확정 "난 W1로 할게")
 *
 *  · 깊은 옵시디언(#050608) 바탕 + 블루프린트 히어로(hero-laim) + 안내선
 *  · 왼쪽 위 LAIM · 호흡하는 라임 점
 *  · 아래에는 `+` 시트와 한 세트인 떠 있는 다크 에메랄드 유리 판(좌우 DOCK_SIDE, 상단 라임 림 글로우)
 *      라임 LAIM · 건축 인테리어 필수 앱 · Link. Architecture. Interior. Makers.
 *      현장에 필요한 모든 것, 라임으로 시작하세요 (짧은 라임 밑줄)
 *      라임 솔리드 `둘러보기 →` · 유리 테두리 `휴대폰 번호로 로그인 · 가입` · 약관 한 줄
 *  · 기존 버튼 액션/라우팅/자동 로그인 이동 로직은 그대로다
 *
 *  2027-01-02 대표님 지시("뒤이미지 원래그대로에서 유리카드느낌만" · 시안 `tmp/laim-login-design/A.png`·`B.png`):
 *   · 뒤 배경(블루프린트 히어로 · 안내선 · 딤)은 그대로 둔다.
 *   · 앞쪽 카드만 정돈된 짙은 스모크 유리 판으로: 화면 아래에 붙는 라운드 32 판 · 위 1px 은은한 하이라이트 ·
 *     라임 네온 글로우/테두리 완화 · 형광 라임 밑줄 제거 · 「둘러보기 →」 외곽 발광 제거(깔끔한 라임 그라데이션) ·
 *     「간편 로그인 · 가입」 옆 점 대신 얇은 구분선 · 소셜 4종은 다크 유리 2×2 로 통일(아이콘만 브랜드 색).
 *   · 브랜드(라임 LAIM · 건축 인테리어 필수 앱)는 카드 위 왼쪽(배경 위)으로 — 시안과 같은 자리.
 *
 *  2026-12-29: 저장된 로그인 복원 중(booting)이거나 이미 로그인(live)이면 웰컴을 아예 그리지 않고
 *  `LaimLaserLoader`(레이저 건축 스캔 로딩 화면)만 보여 준 뒤 홈으로 이동한다 —
 *  웰컴과 홈이 페이드 전환으로 반투명하게 겹쳐 보이던 문제(frame_02) 제거.
 *  비로그인(데모)일 때만 이 W1 웰컴 화면이 그대로 보인다.
 */
export default function WelcomeScreen() {
  const router = useRouter();
  const { mode, booting, socialPending } = useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  /**
   * 히어로 영역 높이 — 블루프린트 방이 좌우로 잘리지 않는 비율(가로 1.13배), 화면이 작으면 62% 로 제한.
   * window 치수를 바로 읽지 않고 onLayout 으로 잰다 — 웹 정적 렌더(SSR)와 첫 하이드레이션이 같은 값을 그려
   * 하이드레이션 불일치(React #418)를 내지 않게 한다.
   */
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const guideW = dims ? dims.w : 390;
  const heroH = dims ? Math.round(Math.min(dims.w * 1.13, dims.h * 0.62)) : 400;
  /** 웹(laim.co.kr/app)은 휴대폰 번호 로그인만 — 네이티브(아이폰·안드로이드)에만 소셜 로그인 버튼을 둔다 */
  const showSocial = Platform.OS !== 'web';

  // 저장된 로그인으로 실서버 모드가 되면 바로 홈으로
  useEffect(() => {
    if (mode === 'live') router.replace('/home');
  }, [mode, router]);

  // 소셜 로그인이 "처음 보는 계정"이라 휴대폰 번호 확인을 돌려주면 로그인 시트를 열어 확인 단계를 보여 준다
  useEffect(() => {
    if (socialPending) setLoginOpen(true);
  }, [socialPending]);

  // 세션 복원 중이거나 이미 로그인 상태 — 웰컴(둘러보기)을 0.1초도 그리지 않고 레이저 로딩 화면만 보여 준다
  if (booting || mode === 'live') {
    return <LaimLaserLoader />;
  }

  const enter = () => {
    router.replace('/home');
  };

  return (
    <View
      style={styles.root}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w > 0 && h > 0) setDims({ w, h });
      }}>
      {/* 배경 — 깊은 옵시디언 + 블루프린트 히어로(hero-laim) */}
      <View pointerEvents="none" style={[styles.hero, { height: heroH }]}>
        <Image source={HERO_IMAGE} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        <LinearGradient
          colors={[
            'rgba(5,6,8,0.62)',
            'rgba(5,6,8,0.06)',
            'rgba(5,6,8,0.16)',
            'rgba(5,6,8,0.86)',
            '#050608',
          ]}
          locations={[0, 0.22, 0.62, 0.9, 1]}
          style={StyleSheet.absoluteFill}
        />
        {/* 블루프린트 안내선 4개 (모서리 점은 2026-12-28 대표님 요청으로 제거) */}
        <View style={[styles.guideV, { left: guideW * 0.15, top: heroH * 0.15, height: heroH * 0.72 }]} />
        <View style={[styles.guideV, { left: guideW * 0.85, top: heroH * 0.15, height: heroH * 0.72 }]} />
        <View style={[styles.guideH, { top: heroH * 0.15 }]} />
        <View style={[styles.guideH, { top: heroH * 0.87 }]} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}
        bounces={false}
        showsVerticalScrollIndicator={false}>
        {/* 좌상단 브랜드 — 라임 LAIM · 호흡하는 라임 점 · 건축 인테리어 필수 앱 (시안과 같은 자리, 배경 위) */}
        <View style={styles.topBar}>
          <View style={styles.brandLine}>
            <Text style={styles.logo}>라임</Text>
            <Text style={styles.logoEn}>LAIM</Text>
            <BreathingDot animate={!reduceMotion} />
          </View>
          <Text style={styles.logoSub}>건축 인테리어 필수 앱</Text>
        </View>

        {/* 히어로가 보이는 여백 — 작은 화면에서도 카드가 접히지 않게 최소 높이만 둔다 */}
        <View style={styles.heroSpace} />

        {/* 2027-01-02 시안 — 화면 아래에 붙는 짙은 스모크 유리 판 */}
        <View style={[styles.card, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]} testID="login-card">
          <LinearGradient
            colors={['rgba(17,23,18,0.60)', 'rgba(8,12,9,0.82)', 'rgba(6,9,7,0.90)']}
            locations={[0, 0.58, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          {/* 위쪽 1px 은은한 하이라이트 (가운데가 밝고 양끝은 사라지는 선) */}
          <LinearGradient
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.50)', 'rgba(255,255,255,0)']}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.cardTopLine}
            pointerEvents="none"
          />

          <Text style={styles.overture}>
            <Text style={styles.sloganInitial}>L</Text>ink.{' '}
            <Text style={styles.sloganInitial}>A</Text>rchitecture.{' '}
            <Text style={styles.sloganInitial}>I</Text>nterior.{' '}
            <Text style={styles.sloganInitial}>M</Text>akers.
          </Text>

          <Text style={styles.headline}>{'현장에 필요한 모든 것,\n라임으로 시작하세요'}</Text>

          {/* 체험 모드 진입 — 깔끔한 라임 그라데이션 버튼 (과한 외곽 발광 없음). 액션은 기존 그대로 */}
          <PressableScale
            onPress={enter}
            haptic="medium"
            pressedScale={0.98}
            style={styles.cta}
            testID="welcome-browse"
            accessibilityRole="button"
            accessibilityLabel="둘러보기">
            <LinearGradient
              colors={['#D9FF62', '#C8FB3F', '#BFF23A']}
              locations={[0, 0.55, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.ctaFill}
              pointerEvents="none"
            />
            <Text style={styles.ctaText}>둘러보기</Text>
            <Ionicons name="arrow-forward" size={18} color={GLASS.onLime} />
          </PressableScale>

          {/* 네이티브: 소셜 로그인 4종(다크 유리 2×2) + 또는 + 휴대폰 번호 로그인 / 웹: 휴대폰 번호만 */}
          {showSocial ? (
            <>
              <View style={styles.caption}>
                <View style={styles.captionLine} />
                <Text style={styles.captionText}>간편 로그인 · 가입</Text>
                <View style={styles.captionLine} />
              </View>
              <SocialLoginButtons onSignedIn={() => router.replace('/home')} />
              <Text style={styles.orText}>또는</Text>
            </>
          ) : null}

          <PressableScale
            onPress={() => setLoginOpen(true)}
            haptic="light"
            pressedScale={0.98}
            style={[styles.loginBtn, !showSocial && styles.loginBtnFirst]}
            testID="welcome-phone-login"
            accessibilityRole="button"
            accessibilityLabel="휴대폰 번호로 로그인, 가입">
            <Text style={styles.loginText}>휴대폰 번호로 로그인 · 가입</Text>
          </PressableScale>

          <Text style={styles.terms}>
            가입 시{' '}
            <Text style={styles.termsLink} onPress={() => router.push('/terms/terms')} suppressHighlighting>
              이용약관
            </Text>
            {' · '}
            <Text style={styles.termsLink} onPress={() => router.push('/terms/privacy')} suppressHighlighting>
              개인정보처리방침
            </Text>
            {' · '}
            <Text style={styles.termsLink} onPress={() => router.push('/terms/location')} suppressHighlighting>
              위치기반서비스 약관
            </Text>
            에 동의하게 됩니다
          </Text>
        </View>
      </ScrollView>

      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={(isNew) => {
          setLoginOpen(false);
          router.replace(isNew ? '/profile?from=signup' : '/home');
        }}
      />
    </View>
  );
}

/** LAIM 옆 라임 점 — 1.6초 주기로 천천히 숨 쉰다 (동작 줄이기면 멈춤) */
function BreathingDot({ animate }: { animate: boolean }) {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!animate) {
      opacity.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.35,
          duration: 800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      opacity.setValue(1);
    };
  }, [animate, opacity]);

  return <Animated.View pointerEvents="none" style={[styles.logoDot, { opacity }]} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: GLASS.bg },
  hero: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: GLASS.bg,
    overflow: 'hidden',
  },
  guideV: {
    position: 'absolute',
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  guideH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  content: {
    flexGrow: 1,
  },
  topBar: {
    paddingHorizontal: 24,
  },
  brandLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 7,
  },
  logo: {
    fontSize: 23,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -1.0,
    color: '#FFFFFF',
  },
  logoEn: {
    fontSize: 15,
    lineHeight: 27,
    fontWeight: '600',
    letterSpacing: 3.0,
    color: 'rgba(255,255,255,0.92)',
  },
  logoSub: {
    marginTop: 5,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.72)',
  },
  logoDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginLeft: 1,
    marginBottom: 4,
    backgroundColor: GLASS.lime,
  },
  heroSpace: {
    flexGrow: 1,
    minHeight: 96,
  },

  /* 2027-01-02 시안 — 화면 아래에 붙는 짙은 스모크 유리 판 (라운드 32 · 위 1px 하이라이트) */
  card: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    borderBottomWidth: 0,
    backgroundColor: 'rgba(8,12,9,0.86)',
    paddingHorizontal: 22,
    paddingTop: 30,
    overflow: 'hidden',
  },
  cardTopLine: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 1,
  },
  overture: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '500',
    letterSpacing: 0.7,
    color: 'rgba(255,255,255,0.56)',
  },
  /** 슬로건 약어 L·A·I·M 첫 글자만 라임 — 나머지 글자는 회색 그대로 */
  sloganInitial: {
    color: GLASS.lime,
  },
  headline: {
    marginTop: 11,
    fontSize: 28,
    lineHeight: 35,
    fontWeight: '800',
    letterSpacing: -1.0,
    color: '#FFFFFF',
  },
  cta: {
    marginTop: 22,
    height: 54,
    borderRadius: 17,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  ctaFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  ctaText: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: '#07100A',
  },
  /** 「간편 로그인 · 가입」 — 점·발광 없이 양옆 얇은 구분선 */
  caption: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  captionLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  captionText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: 'rgba(255,255,255,0.50)',
  },
  orText: {
    marginTop: 10,
    textAlign: 'center',
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '500',
    letterSpacing: 0.8,
    color: 'rgba(255,255,255,0.46)',
  },
  loginBtn: {
    marginTop: 7,
    height: 50,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 웹(소셜 버튼 없음): 캡션 줄이 없으니 버튼 위 여백을 조금 더 준다 */
  loginBtnFirst: {
    marginTop: 20,
  },
  loginText: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: '#FFFFFF',
  },
  terms: {
    marginTop: 13,
    // 카드 안쪽 여백(22)보다 조금 넓게 — 약관 한 줄이 「…합니 / 다」처럼 한 글자만 다음 줄로 넘어가지 않게
    marginHorizontal: -8,
    fontSize: 10.5,
    lineHeight: 16,
    letterSpacing: -0.1,
    color: 'rgba(255,255,255,0.58)',
    textAlign: 'center',
  },
  termsLink: {
    color: 'rgba(255,255,255,0.80)',
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
