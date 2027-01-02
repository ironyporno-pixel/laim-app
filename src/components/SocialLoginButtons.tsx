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
import { radius, themedStyles } from '@/theme/tokens';

/**
 * 소셜 로그인 버튼 4종 — Apple · 카카오 · 네이버 · 구글 (네이티브 SDK).
 *
 * · 2×2 같은 크기 타일: Apple 을 첫 자리에 두되 네 개 모두 같은 높이·같은 글자 크기로
 *   지침 4.8(서드파티 로그인을 넣으면 Apple 로그인도 같은 눈에 띔으로)을 맞춘다.
 * · 2027-01-02 대표님 지시(로그인 첫 화면 시안 A·B): **네 개 모두 다크 유리 버튼으로 통일** —
 *   높이 48 · 라운드 14 · 간격 8 · 짙은 유리 바탕(#141B16) · 얇은 흰 림 · 상단 1px 하이라이트 · 밝은 글씨 하나.
 *   원색 노랑·초록·흰색 버튼이 서로 부딪히던 것을 없애고, **아이콘만 공식 브랜드 색**으로 둔다
 *   (Apple 흰 · 카카오 노랑 · 네이버 초록 사각 N · 구글 파랑 G).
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
        const loading = busy === provider;
        const disabled = !!busy;
        return (
          <PressableScale
            key={provider}
            testID={`social-${provider}`}
            onPress={() => press(provider)}
            disabled={disabled}
            haptic="light"
            pressedScale={0.96}
            style={[styles.tile, variant === 'sheet' && styles.tileSheet, !ready && styles.tileSoon]}
            accessibilityRole="button"
            accessibilityLabel={
              ready ? `${SOCIAL_PROVIDER_LABEL[provider]}로 계속하기` : `${SOCIAL_PROVIDER_LABEL[provider]} 로그인 준비 중`
            }
            accessibilityState={{ disabled }}>
            {/* 상단 1px 은은한 하이라이트 — 유리 타일 결 */}
            <View pointerEvents="none" style={styles.tileHighlight} />
            <View style={styles.iconSlot}>
              {loading ? (
                <ActivityIndicator size="small" color={TILE_INK} />
              ) : (
                <BrandMark provider={provider} />
              )}
            </View>
            <Text style={styles.tileText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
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

/** 타일 공통 글자색 — 다크 유리 위 밝은 글씨 하나 (2027-01-02 시안) */
const TILE_INK = '#F3F6F3';
/** 아이콘만 공식 브랜드 색 — Apple 흰 · 카카오 노랑 · 네이버 초록(사각 N) · 구글 파랑 */
const BRAND_ICON: Record<SocialProvider, string> = {
  apple: '#FFFFFF',
  kakao: '#FEE500',
  naver: '#03C75A',
  google: '#4285F4',
};

function BrandMark({ provider }: { provider: SocialProvider }) {
  if (provider === 'apple') return <Ionicons name="logo-apple" size={19} color={BRAND_ICON.apple} />;
  if (provider === 'kakao') return <Ionicons name="chatbubble" size={15} color={BRAND_ICON.kakao} />;
  if (provider === 'naver') {
    return (
      <View style={styles.naverBadge}>
        <Text style={styles.naverN}>N</Text>
      </View>
    );
  }
  return <Ionicons name="logo-google" size={16} color={BRAND_ICON.google} />;
}

const styles = themedStyles(() =>
  StyleSheet.create({
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: 8,
      columnGap: 8,
    },
    /** 다크 유리 타일 — 높이 48 · 라운드 14 · 짙은 유리 + 얇은 흰 림 (2027-01-02 로그인 시안) */
    tile: {
      flexGrow: 1,
      flexBasis: '46%',
      height: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.13)',
      backgroundColor: '#141B16',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
      gap: 7,
      overflow: 'hidden',
    },
    tileSheet: {
      height: 48,
    },
    tileSoon: {
      opacity: 0.55,
    },
    /** 타일 위 1px 하이라이트 — 유리 결 */
    tileHighlight: {
      position: 'absolute',
      top: 0,
      left: 10,
      right: 10,
      height: 1,
      backgroundColor: 'rgba(255,255,255,0.14)',
    },
    iconSlot: {
      width: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileText: {
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: TILE_INK,
      flexShrink: 1,
    },
    naverBadge: {
      width: 17,
      height: 17,
      borderRadius: 4.5,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: BRAND_ICON.naver,
    },
    naverN: {
      color: '#FFFFFF',
      fontSize: 11.5,
      lineHeight: 14,
      fontWeight: '900',
      letterSpacing: -0.2,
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
