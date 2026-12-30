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
import { DOCK_SIDE } from '@/domain/plusMenuLayout';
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
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 10, paddingBottom: Math.max(insets.bottom, 14) },
        ]}
        bounces={false}
        showsVerticalScrollIndicator={false}>
        {/* 좌상단 LAIM · 호흡하는 라임 점 */}
        <View style={styles.topBar}>
          <Text style={styles.logo}>라임</Text>
          <BreathingDot animate={!reduceMotion} />
        </View>

        {/* 히어로가 보이는 여백 — 작은 화면에서도 카드가 접히지 않게 최소 높이만 둔다 */}
        <View style={styles.heroSpace} />

        {/* W1 — 떠 있는 다크 에메랄드 유리 판 */}
        <View style={styles.card}>
          <LinearGradient
            colors={['rgba(200,255,62,0.16)', 'rgba(200,255,62,0.04)', 'rgba(200,255,62,0)']}
            locations={[0, 0.45, 1]}
            style={styles.cardGlow}
            pointerEvents="none"
          />
          <LinearGradient
            colors={GLASS.rim}
            locations={[0, 0.5, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.cardRim}
            pointerEvents="none"
          />

          <View style={styles.brandRow}>
            <Text style={styles.brandKo}>라임</Text>
            <Text style={styles.brandEn}>LAIM</Text>
          </View>
          <Text style={styles.brandSub}>건축 인테리어 필수 앱</Text>

          <Text style={styles.slogan}>
            <Text style={styles.sloganInitial}>L</Text>ink.{' '}
            <Text style={styles.sloganInitial}>A</Text>rchitecture.{' '}
            <Text style={styles.sloganInitial}>I</Text>nterior.{' '}
            <Text style={styles.sloganInitial}>M</Text>akers.
          </Text>

          <View style={styles.headlineWrap}>
            <Text style={styles.headline}>현장에 필요한 모든 것,</Text>
            <View style={styles.headlineUnder}>
              <Text style={styles.headline}>라임으로 시작하세요</Text>
              <View style={styles.underline} pointerEvents="none" />
            </View>
          </View>

          {/* 체험 모드 진입 — 기존 액션 그대로 */}
          <PressableScale
            onPress={enter}
            haptic="medium"
            pressedScale={0.98}
            style={styles.cta}
            accessibilityRole="button"
            accessibilityLabel="둘러보기">
            <Text style={styles.ctaText}>둘러보기</Text>
            <Ionicons name="arrow-forward" size={19} color={GLASS.onLime} />
          </PressableScale>

          {/* 네이티브: 소셜 로그인 4종(같은 크기 2×2 타일) + 또는 + 휴대폰 번호 로그인 / 웹: 휴대폰 번호만 */}
          {showSocial ? (
            <>
              <View style={styles.loginHead}>
                <View style={styles.loginDot} />
                <Text style={styles.loginHeadTitle}>간편 로그인 · 가입</Text>
                <View style={styles.loginDot} />
              </View>
              <SocialLoginButtons onSignedIn={() => router.replace('/home')} />
              <View style={styles.orRow}>
                <View style={styles.orLine} />
                <Text style={styles.orText}>또는</Text>
                <View style={styles.orLine} />
              </View>
            </>
          ) : null}

          <PressableScale
            onPress={() => setLoginOpen(true)}
            haptic="light"
            pressedScale={0.98}
            style={styles.loginBtn}
            accessibilityRole="button"
            accessibilityLabel="휴대폰 번호로 로그인, 가입">
            <Text style={styles.loginText}>휴대폰 번호로 로그인 · 가입</Text>
          </PressableScale>

          <Text style={styles.terms} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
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
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 24,
  },
  logo: {
    fontSize: 25,
    lineHeight: 31,
    fontWeight: '900',
    letterSpacing: -0.7,
    color: GLASS.text,
  },
  logoDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginLeft: 4,
    marginBottom: 5,
    backgroundColor: GLASS.lime,
    shadowColor: GLASS.lime,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  heroSpace: {
    flexGrow: 1,
    minHeight: 110,
  },

  /* W1 유리 판 */
  card: {
    marginHorizontal: DOCK_SIDE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.24)',
    backgroundColor: 'rgba(10,17,13,0.95)',
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 18,
    overflow: 'hidden',
  },
  cardGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 84,
  },
  cardRim: {
    position: 'absolute',
    top: 0,
    left: 22,
    right: 22,
    height: 1.5,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  brandKo: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '900',
    letterSpacing: -0.4,
    color: GLASS.lime,
  },
  brandEn: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '900',
    letterSpacing: 0.3,
    color: GLASS.text,
  },
  brandSub: {
    marginTop: 4,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    letterSpacing: -0.1,
    color: GLASS.text3,
  },
  slogan: {
    marginTop: 22,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    letterSpacing: 0.5,
    color: GLASS.text3,
  },
  /** 슬로건 약어 L·A·I·M 첫 글자만 라임 — 나머지 글자는 회색 그대로 */
  sloganInitial: {
    color: GLASS.lime,
  },
  headlineWrap: {
    marginTop: 10,
  },
  headline: {
    fontSize: 24,
    lineHeight: 33,
    fontWeight: '800',
    letterSpacing: -0.9,
    color: GLASS.text,
  },
  headlineUnder: {
    alignSelf: 'flex-start',
  },
  underline: {
    position: 'absolute',
    left: -1,
    right: -1,
    bottom: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: GLASS.lime,
    shadowColor: GLASS.lime,
    shadowOpacity: 0.8,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  cta: {
    marginTop: 18,
    height: 46,
    borderRadius: 16,
    backgroundColor: GLASS.lime,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowColor: GLASS.lime,
    shadowOpacity: 0.32,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
  },
  ctaText: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.onLime,
  },
  loginHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 18,
    marginBottom: 10,
  },
  loginDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: GLASS.lime,
    opacity: 0.8,
  },
  loginHeadTitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: GLASS.text3,
  },
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  orLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  orText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: GLASS.text4,
  },
  loginBtn: {
    marginTop: 8,
    height: 46,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginText: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  terms: {
    marginTop: 12,
    fontSize: 9.2,
    lineHeight: 14,
    letterSpacing: -0.2,
    color: GLASS.text4,
    textAlign: 'center',
  },
  termsLink: {
    color: GLASS.text3,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
