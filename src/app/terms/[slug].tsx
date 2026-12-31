import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleIconButton } from '@/components/Buttons';
import { SwipeBack } from '@/components/SwipeBack';
import { TERMS } from '@/data/seed';
import { colors, radius, type, themedStyles, useThemeVersion } from '@/theme/tokens';

/** 이용약관 / 위치기반서비스 이용약관 / 개인정보처리방침 화면 (정식 출시 전 전문 교체) */
export default function TermsScreen() {
  useThemeVersion();
  const router = useRouter();
  const params = useLocalSearchParams<{ slug: string }>();
  const doc =
    params.slug === 'location'
      ? TERMS.location
      : params.slug === 'privacy'
        ? TERMS.privacy
        : TERMS.terms;

  return (
    <SwipeBack>
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.header}>
        <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" variant="plain" size={40} />
        <Text style={styles.headerTitle} numberOfLines={1}>
          {doc.title}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.bigTitle}>{doc.title}</Text>
        <Text style={styles.updated}>최종 업데이트 {doc.updated}</Text>

        {doc.notice ? (
          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={18} color={colors.limeInk} />
            <Text style={styles.noticeText}>{doc.notice}</Text>
          </View>
        ) : null}

        {doc.sections.map((s) => (
          <View key={s.heading} style={styles.section}>
            <Text style={styles.heading}>{s.heading}</Text>
            <Text style={styles.body}>{s.body}</Text>
          </View>
        ))}

        <View style={styles.footer}>
          <Text style={styles.footerBrand}>라임 LAIM</Text>
          <Text style={styles.footerText}>
            Link. Architecture. Interior. Makers.{'\n'}주식회사 아무것도두려워말라 · 대표 강경민{'\n'}사업자등록번호 204-86-18125 · 010-9497-8540 · km9008@naver.com
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
    </SwipeBack>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    height: 48,
  },
  headerTitle: {
    ...type.cardTitle,
    fontSize: 17,
    flex: 1,
    textAlign: 'center',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 48,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  bigTitle: {
    ...type.screenTitle,
    fontSize: 26,
  },
  updated: {
    ...type.small,
    marginTop: 4,
    marginBottom: 16,
  },
  notice: {
    flexDirection: 'row',
    gap: 8,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    marginBottom: 8,
  },
  noticeText: {
    ...type.sub,
    flex: 1,
    color: colors.ink,
    lineHeight: 19,
  },
  section: {
    marginTop: 20,
    gap: 8,
  },
  heading: {
    ...type.cardTitle,
    fontSize: 17,
  },
  body: {
    ...type.body,
    fontSize: 15.5,
    lineHeight: 25,
    color: colors.ink2,
  },
  footer: {
    marginTop: 34,
    paddingTop: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    alignItems: 'center',
    gap: 6,
  },
  footerBrand: {
    ...type.chip,
    color: colors.limeInk,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  footerText: {
    ...type.small,
    textAlign: 'center',
    lineHeight: 18,
    color: colors.ink4,
  },
}));
