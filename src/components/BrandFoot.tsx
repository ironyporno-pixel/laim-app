import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import { SPATIAL } from '@/theme/spatial';
import { colors, type, themedStyles } from '@/theme/tokens';

/**
 * 탭 화면 맨 아래 공용 브랜드 풋터 — 슬로건 · LAIM 약자 · 홈페이지 링크.
 *
 *  · 홈·구인구직·커뮤니티·채팅·도구 탭 스크롤 끝에 똑같이 놓는다 (2026-12-28 대표님: 브랜딩 단계라 로고를 계속 노출)
 *  · `Link · Architecture · Interior · Makers` 약어의 첫 글자 L·A·I·M 만 라임 (온보딩·홈 풋터와 같은 규칙)
 *  · tone='dark' 는 항상 검정 배경인 홈(SPATIAL 팔레트), 기본('theme')은 스킨을 따르는 탭 화면용
 */
export function BrandFoot({ tone = 'theme' }: { tone?: 'theme' | 'dark' }) {
  const dark = tone === 'dark';
  const initialStyle = dark ? styles.initialDark : styles.initial;
  return (
    <View style={[styles.foot, dark && styles.footDark]}>
      <Text style={[styles.listFoot, dark && styles.listFootDark]}>
        라임은 현장과 기술자를 가장 빠르게 이어 드려요.
      </Text>
      <PressableScale
        onPress={() => {
          Linking.openURL('https://laim.co.kr').catch(() => {});
        }}
        accessibilityRole="link"
        accessibilityLabel="라임 홈페이지 laim.co.kr 열기"
        style={styles.footBrand}>
        <Text style={[styles.footLaim, dark && styles.footLaimDark]}>LAIM</Text>
        <Text style={[styles.footAcronym, dark && styles.footAcronymDark]}>
          <Text style={initialStyle}>L</Text>ink · <Text style={initialStyle}>A</Text>rchitecture ·{' '}
          <Text style={initialStyle}>I</Text>nterior · <Text style={initialStyle}>M</Text>akers
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    foot: { alignItems: 'center', marginTop: 12, marginBottom: 8 },
    footDark: { marginTop: 6 },
    listFoot: {
      ...type.small,
      lineHeight: 19,
      textAlign: 'center',
      color: colors.ink4,
      paddingHorizontal: 12,
    },
    listFootDark: {
      fontSize: 12.5,
      lineHeight: 18,
      color: SPATIAL.text3,
      textShadowColor: 'rgba(0,0,0,0.6)',
      textShadowRadius: 8,
      textShadowOffset: { width: 0, height: 1 },
    },
    footBrand: { alignItems: 'center', marginTop: 8, paddingHorizontal: 16, paddingVertical: 6 },
    footLaim: { fontSize: 22, lineHeight: 28, fontWeight: '900', color: colors.limeInk, letterSpacing: 2.5 },
    footLaimDark: { color: SPATIAL.lime },
    footAcronym: { ...type.small, color: colors.ink4, letterSpacing: 0.2, marginTop: 2 },
    footAcronymDark: {
      fontSize: 12,
      lineHeight: 16,
      color: SPATIAL.text3,
      textShadowColor: 'rgba(0,0,0,0.6)',
      textShadowRadius: 8,
      textShadowOffset: { width: 0, height: 1 },
    },
    /** 약어 L·A·I·M 첫 글자만 라임 — 온보딩·홈·구인구직·커뮤니티·채팅·도구 풋터 공통 규칙 */
    initial: { color: colors.limeInk },
    initialDark: { color: SPATIAL.lime },
  }),
);
