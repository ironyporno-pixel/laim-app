import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from './PressableScale';
import { currentOAuthClientConfig } from '@/auth/socialAuth';
import {
  SOCIAL_PROVIDERS,
  SOCIAL_PROVIDER_LABEL,
  isSocialProviderAvailable,
  type SocialProvider,
} from '@/domain/socialAuth';
import { useApp } from '@/store/AppStore';
import { colors, radius, themedStyles } from '@/theme/tokens';

/**
 * 소셜 로그인 버튼 4종 — Apple · 카카오 · 네이버 · 구글 (네이티브 SDK).
 *
 * · 2×2 같은 크기 타일: Apple 을 첫 자리에 두되 네 개 모두 같은 높이·같은 글자 크기로
 *   지침 4.8(서드파티 로그인을 넣으면 Apple 로그인도 같은 눈에 띔으로)을 맞춘다.
 * · 브랜드 색은 알아보기 쉽게 그대로 쓰되(카카오 노랑 · 네이버 초록 · 구글 흰색 · 애플 검정),
 *   모서리·굵기·아이콘 크기는 라임 버튼 규칙(radius.lg · 700 굵기 · PressableScale)을 따른다.
 * · 이 빌드에 SDK 키가 없는 공급자(oauth.config.js 가 빈 값)는 타일에 "준비 중" 배지가 붙고,
 *   누르면 AppStore 가 안내 문구를 띄운 뒤 로그인을 시도하지 않는다.
 * · 웹(laim.co.kr/app)에는 이 버튼을 두지 않는다 — 웹은 휴대폰 번호 로그인만.
 */
export function SocialLoginButtons({
  onSignedIn,
  variant = 'screen',
}: {
  /** 이미 아는 계정으로 바로 로그인됐을 때 (새 계정이면 AppStore.socialPending 이 채워지고 시트가 확인 단계로 바뀐다) */
  onSignedIn?: () => void;
  variant?: 'screen' | 'sheet';
}) {
  const { startSocialLogin } = useApp();
  const cfg = useMemo(() => currentOAuthClientConfig(), []);
  const [busy, setBusy] = useState<SocialProvider | null>(null);

  if (Platform.OS === 'web') return null;

  const providers = SOCIAL_PROVIDERS.filter((p) => p !== 'apple' || Platform.OS === 'ios');
  const readiness = providers.map((p) => ({ provider: p, ready: isSocialProviderAvailable(p, cfg, Platform.OS) }));

  const press = async (provider: SocialProvider) => {
    if (busy) return;
    setBusy(provider);
    try {
      const result = await startSocialLogin(provider);
      if (result === 'signed-in') onSignedIn?.();
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.grid}>
      {readiness.map(({ provider, ready }) => {
        const palette = BRAND[provider]();
        const loading = busy === provider;
        const disabled = !!busy;
        return (
          <PressableScale
            key={provider}
            onPress={() => press(provider)}
            disabled={disabled}
            haptic="light"
            pressedScale={0.96}
            style={[
              styles.tile,
              variant === 'sheet' && styles.tileSheet,
              { backgroundColor: palette.bg, borderColor: palette.border },
              !ready && styles.tileSoon,
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              ready ? `${SOCIAL_PROVIDER_LABEL[provider]}로 계속하기` : `${SOCIAL_PROVIDER_LABEL[provider]} 로그인 준비 중`
            }
            accessibilityState={{ disabled }}>
            <View style={styles.iconSlot}>
              {loading ? (
                <ActivityIndicator size="small" color={palette.ink} />
              ) : (
                <BrandMark provider={provider} color={palette.ink} />
              )}
            </View>
            <Text
              style={[styles.tileText, { color: palette.ink }, variant === 'sheet' && styles.tileTextSheet]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}>
              {loading ? '로그인 중…' : `${SOCIAL_PROVIDER_LABEL[provider]}로 계속하기`}
            </Text>
            {!ready ? (
              <View style={styles.soonBadge} pointerEvents="none">
                <Text style={styles.soonBadgeText}>준비 중</Text>
              </View>
            ) : null}
          </PressableScale>
        );
      })}
    </View>
  );
}

function BrandMark({ provider, color }: { provider: SocialProvider; color: string }) {
  if (provider === 'apple') return <Ionicons name="logo-apple" size={20} color={color} />;
  if (provider === 'kakao') return <Ionicons name="chatbubble" size={16} color={color} />;
  if (provider === 'naver') return <Text style={[styles.naverN, { color }]}>N</Text>;
  return <Ionicons name="logo-google" size={17} color={color} />;
}

/** 스킨(검정/미색/레이저)은 colors 프록시에서 읽으므로 렌더할 때마다 만든다 */
const BRAND: Record<SocialProvider, () => { bg: string; ink: string; border: string }> = {
  apple: () => ({ bg: '#0B0C0D', ink: '#FFFFFF', border: 'rgba(255,255,255,0.24)' }),
  kakao: () => ({ bg: colors.kakao, ink: colors.kakaoInk, border: 'rgba(25,22,0,0.10)' }),
  naver: () => ({ bg: colors.naver, ink: colors.naverInk, border: 'rgba(0,80,36,0.12)' }),
  google: () => ({ bg: '#FFFFFF', ink: '#1F1F1F', border: colors.cardBorder2 }),
};

const styles = themedStyles(() =>
  StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: 10,
      columnGap: 10,
    },
    tile: {
      flexGrow: 1,
      flexBasis: '46%',
      minHeight: 54,
      borderRadius: radius.lg,
      borderWidth: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
      gap: 7,
      // 은은한 아래 그림자 — 타일이 유리 위에 살짝 떠 보이게
      shadowColor: '#000',
      shadowOpacity: 0.22,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 3 },
    },
    tileSheet: {
      minHeight: 52,
    },
    tileSoon: {
      opacity: 0.55,
    },
    iconSlot: {
      minWidth: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileText: {
      fontSize: 14.5,
      lineHeight: 19,
      fontWeight: '700',
      letterSpacing: -0.2,
      flexShrink: 1,
    },
    tileTextSheet: {
      fontSize: 14,
    },
    naverN: {
      fontSize: 19,
      lineHeight: 21,
      fontWeight: '900',
      letterSpacing: -0.4,
    },
    soonBadge: {
      position: 'absolute',
      top: -7,
      right: 8,
      paddingHorizontal: 6,
      paddingVertical: 1.5,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(12,13,14,0.86)',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'rgba(255,255,255,0.35)',
    },
    soonBadgeText: {
      fontSize: 10,
      lineHeight: 13,
      fontWeight: '700',
      color: '#FFFFFF',
      letterSpacing: 0.2,
    },
  }),
);
