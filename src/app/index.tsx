import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { SocialLoginButtons } from '@/components/SocialLoginButtons';
import { HERO_IMAGE, HERO_IMAGE_IVORY } from '@/data/images';
import { useApp } from '@/store/AppStore';
import { colors, getThemeSkin, radius, type, themedStyles } from '@/theme/tokens';

/** 온보딩 · 로그인 화면 — 라임 LAIM · Link. Architecture. Interior. Makers. */
export default function WelcomeScreen() {
  const router = useRouter();
  const { mode, themeSkin, socialPending } = useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const heroHeight = Math.max(300, Math.min(440, Math.round(height * 0.45)));
  const isIvory = themeSkin === 'white-lime';
  const heroSource = isIvory ? HERO_IMAGE_IVORY : HERO_IMAGE;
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

  const enter = () => {
    router.replace('/home');
  };

  const phoneButton = (
    <PressableScale
      onPress={() => setLoginOpen(true)}
      haptic="light"
      style={styles.emailBtn}
      accessibilityRole="button"
      accessibilityLabel="휴대폰 번호로 로그인, 가입">
      <Ionicons name="phone-portrait-outline" size={16} color={colors.ink2} />
      <Text style={styles.emailText}>휴대폰 번호로 로그인 · 가입</Text>
    </PressableScale>
  );

  return (
    <View style={styles.root}>
      {/* 상단 히어로 이미지 + 블루프린트 라임 라인 */}
      <View style={[styles.hero, { height: heroHeight }]}>
        <Image source={heroSource} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        <LinearGradient
          colors={
            isIvory
              ? ['rgba(241,234,219,0.10)', 'rgba(241,234,219,0.55)', colors.bg]
              : ['rgba(14,15,16,0.10)', 'rgba(14,15,16,0.55)', colors.bg]
          }
          locations={[0, 0.58, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[styles.guideV, { left: width * 0.2, height: heroHeight * 0.66 }]} />
          <View style={[styles.guideH, { top: heroHeight * 0.34, width: width * 0.6 }]} />
          <View style={[styles.guideDot, { left: width * 0.2 - 3, top: heroHeight * 0.34 - 3 }]} />
          <View style={[styles.guideV, { left: width * 0.8, height: heroHeight * 0.24 }]} />
          <View style={[styles.guideDot, { left: width * 0.8 - 3, top: heroHeight * 0.24 - 3 }]} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: heroHeight - 64, paddingBottom: insets.bottom + 18 },
        ]}
        bounces={false}
        showsVerticalScrollIndicator={false}>
        <View style={styles.brandBlock}>
          <View style={styles.brandRow}>
            <Text style={styles.brandKo}>라임</Text>
            <Text style={styles.brandEn}>LAIM</Text>
          </View>
          <Text style={styles.brandSub}>인테리어 · 건축 · 시공 매칭</Text>
        </View>

        <Text style={styles.slogan}>Link. Architecture. Interior. Makers.</Text>

        <View style={styles.headlineWrap}>
          <Text style={styles.headline}>내 주변 현장 일감,</Text>
          <View style={styles.headlineUnder}>
            <Text style={styles.headline}>간편하게 시작하세요</Text>
            <View style={styles.underline} pointerEvents="none" />
          </View>
        </View>

        <View style={styles.spacer} />

        {/* 체험 모드 진입 */}
        <PressableScale onPress={enter} haptic="medium" style={styles.cta} accessibilityRole="button" accessibilityLabel="둘러보기">
          <Text style={styles.ctaText}>둘러보기</Text>
          <Ionicons name="arrow-forward" size={20} color={colors.onLime} />
        </PressableScale>

        {/* 로그인 — 유리 카드: 소셜 로그인 4종(같은 크기 타일) + 또는 + 휴대폰 번호 */}
        {showSocial ? (
          <View style={styles.loginCard}>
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
            {phoneButton}
          </View>
        ) : (
          <View style={styles.webLoginWrap}>{phoneButton}</View>
        )}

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
      </ScrollView>

      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home');
        }}
      />
    </View>
  );
}

const styles = themedStyles(() => {
  const light = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    hero: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.bg,
    },
    guideV: {
      position: 'absolute',
      top: 0,
      width: 1,
      backgroundColor: colors.limeLine,
    },
    guideH: {
      position: 'absolute',
      left: 0,
      height: 1,
      backgroundColor: colors.limeLine,
    },
    guideDot: {
      position: 'absolute',
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.lime,
    },
    content: {
      flexGrow: 1,
      paddingHorizontal: 20,
    },
    brandBlock: {
      gap: 4,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
    },
    brandKo: {
      fontSize: 36,
      lineHeight: 42,
      fontWeight: '900',
      color: colors.limeInk,
      letterSpacing: -1.4,
    },
    brandEn: {
      fontSize: 30,
      lineHeight: 36,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: 0.6,
    },
    brandSub: {
      ...type.sub,
      fontSize: 12.5,
      color: colors.ink3,
    },
    slogan: {
      ...type.chip,
      fontSize: 14.5,
      fontWeight: '500',
      color: colors.ink2,
      marginTop: 18,
      letterSpacing: 0.4,
    },
    headlineWrap: {
      marginTop: 8,
      gap: 2,
    },
    headline: {
      fontSize: 29,
      lineHeight: 38,
      fontWeight: '700',
      color: colors.ink,
      letterSpacing: -0.9,
    },
    headlineUnder: {
      alignSelf: 'flex-start',
    },
    underline: {
      position: 'absolute',
      left: -2,
      right: -2,
      bottom: 3,
      height: 11,
      borderRadius: 5,
      backgroundColor: colors.limeLine,
    },
    spacer: {
      flexGrow: 1,
      minHeight: 18,
    },
    cta: {
      minHeight: 56,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    ctaText: {
      fontSize: 18,
      lineHeight: 24,
      fontWeight: '700',
      color: colors.onLime,
      letterSpacing: -0.3,
    },
    /* 유리 로그인 카드 — 어두운 스킨은 반투명 유리, 미색 스킨은 흰 카드 */
    loginCard: {
      marginTop: 12,
      borderRadius: radius.xxl,
      paddingHorizontal: 12,
      paddingTop: 11,
      paddingBottom: 12,
      gap: 10,
      borderWidth: 1,
      backgroundColor: light ? colors.surface : 'rgba(255,255,255,0.05)',
      borderColor: light ? 'rgba(60,48,28,0.10)' : 'rgba(255,255,255,0.13)',
      shadowColor: '#000',
      shadowOpacity: light ? 0.1 : 0.34,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
    },
    loginHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    loginDot: {
      width: 5,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.lime,
    },
    loginHeadTitle: {
      ...type.small,
      color: colors.ink3,
      fontSize: 12.5,
      fontWeight: '700',
      letterSpacing: 0.3,
    },
    orRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: -1,
      marginBottom: -1,
    },
    orLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.line2,
    },
    orText: {
      ...type.small,
      color: colors.ink4,
      fontSize: 12,
    },
    emailBtn: {
      minHeight: 50,
      borderRadius: radius.lg,
      backgroundColor: light ? colors.surface2 : 'rgba(255,255,255,0.07)',
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
    },
    emailText: {
      ...type.chip,
      fontSize: 15,
      fontWeight: '700',
      color: colors.ink,
    },
    webLoginWrap: {
      marginTop: 12,
    },
    terms: {
      fontSize: 10.5,
      color: colors.ink4,
      textAlign: 'center',
      marginTop: 14,
      lineHeight: 15,
    },
    termsLink: {
      color: colors.ink2,
      fontWeight: '600',
      textDecorationLine: 'underline',
    },
  });
});
