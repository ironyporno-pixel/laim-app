import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from './Avatar';
import { ProcessBadge, RoleBadge } from './Badges';
import { PressableScale } from './PressableScale';
import { formatPay } from '@/domain/format';
import type { SeekerPost } from '@/domain/types';
import { colors, radius, themedStyles } from '@/theme/tokens';

/** 신뢰도 한 줄 — '신뢰도 42.8 · 추천 태그 12' (있는 값만, 없으면 null) */
function reliabilityLine(p: SeekerPost): string | null {
  const parts: string[] = [];
  if (typeof p.temp === 'number') parts.push(`신뢰도 ${p.temp.toFixed(1)}`);
  if (typeof p.tagsCount === 'number') parts.push(`추천 태그 ${p.tagsCount}`);
  return parts.length ? parts.join(' · ') : null;
}

/**
 * 구직 카드 — 이름 아래에 신뢰도·추천 태그 줄과 공정·경력·지역 줄을 나눠 여유 있게 읽히게 한다.
 * (글자 13.5/19 · 색 대비 ink2~ink3 · 제목은 한글 어절 단위로 줄바꿈)
 */
export function SeekerCard({ post: p, onPress }: { post: SeekerPost; onPress?: () => void }) {
  const line = reliabilityLine(p);
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      style={styles.seekerCard}
      accessibilityRole="button"
      accessibilityLabel={`${p.name} 구직글 상세 보기`}>
      <View style={styles.seekerHead}>
        <Avatar initial={p.initial} size={44} />
        <View style={styles.headText}>
          <Text style={styles.seekerName} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
            {p.name}
          </Text>
          {line ? (
            <View style={styles.reliabilityRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.limeInk} />
              <Text style={styles.seekerReliability} numberOfLines={1}>
                {line}
              </Text>
            </View>
          ) : null}
          <Text style={styles.seekerSub} numberOfLines={2} lineBreakStrategyIOS="hangul-word">
            {p.process} · {p.role} · 경력 {p.careerYears}년 · {p.dong}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.ink4} />
      </View>
      <Text
        style={styles.seekerTitle}
        numberOfLines={2}
        lineBreakStrategyIOS="hangul-word"
        textBreakStrategy="balanced">
        {p.title}
      </Text>
      <Text style={styles.seekerBody} lineBreakStrategyIOS="hangul-word">
        {p.body}
      </Text>
      <View style={styles.seekerBadges}>
        <ProcessBadge process={p.process} />
        <RoleBadge role={p.role} />
      </View>
      <Text style={styles.seekerMeta}>
        {p.payType === '협의' ? '희망 급여 · 협의' : `희망 급여 · ${formatPay(p.payType, p.payAmount)}`} · {p.available}
      </Text>
    </PressableScale>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  seekerCard: {
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  seekerHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headText: { flex: 1, minWidth: 0, gap: 3 },
  seekerName: { fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  reliabilityRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  seekerReliability: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
  seekerSub: { fontSize: 13.5, lineHeight: 19, fontWeight: '500', color: colors.ink3 },
  seekerTitle: {
    fontSize: 16.5,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.ink,
    marginTop: 2,
  },
  seekerBody: { fontSize: 14.5, lineHeight: 22, fontWeight: '400', color: colors.ink2 },
  seekerBadges: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  seekerMeta: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },
}));
