import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from './Avatar';
import { ProcessBadge, RoleBadge } from './Badges';
import { formatPay } from '@/domain/format';
import type { SeekerPost } from '@/domain/types';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 이름 옆 신뢰도 한 줄 — '신뢰도 42.8 · 추천 태그 12' (있는 값만, 없으면 null) */
function reliabilityLine(p: SeekerPost): string | null {
  const parts: string[] = [];
  if (typeof p.temp === 'number') parts.push(`신뢰도 ${p.temp.toFixed(1)}`);
  if (typeof p.tagsCount === 'number') parts.push(`추천 태그 ${p.tagsCount}`);
  return parts.length ? parts.join(' · ') : null;
}

/** 구직 카드 — 이름 옆에 신뢰도·추천 태그 한 줄, 아래에 경력·지역·희망 급여·가능 날짜 */
export function SeekerCard({ post: p }: { post: SeekerPost }) {
  const line = reliabilityLine(p);
  return (
    <View style={styles.seekerCard}>
      <View style={styles.seekerHead}>
        <Avatar initial={p.initial} size={42} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.nameRow}>
            <Text style={styles.seekerName} numberOfLines={1}>
              {p.name}
            </Text>
            {line ? (
              <Text style={styles.seekerReliability} numberOfLines={1}>
                {line}
              </Text>
            ) : null}
          </View>
          <Text style={styles.seekerSub} numberOfLines={1}>
            {p.process} · {p.role} · 경력 {p.careerYears}년 · {p.dong}
          </Text>
        </View>
      </View>
      <Text style={styles.seekerTitle}>{p.title}</Text>
      <Text style={styles.seekerBody}>{p.body}</Text>
      <View style={styles.seekerBadges}>
        <ProcessBadge process={p.process} />
        <RoleBadge role={p.role} />
      </View>
      <Text style={styles.seekerMeta}>
        {p.payType === '협의' ? '희망 급여 · 협의' : `희망 급여 · ${formatPay(p.payType, p.payAmount)}`} · {p.available}
      </Text>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  seekerCard: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 8,
  },
  seekerHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nameRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6 },
  seekerName: { ...type.cardTitle },
  seekerReliability: { ...type.small, color: colors.ink3, fontWeight: '600' },
  seekerSub: { ...type.small, color: colors.ink3, marginTop: 2 },
  seekerTitle: { ...type.body, color: colors.ink, fontWeight: '700' },
  seekerBody: { ...type.sub, color: colors.ink2, lineHeight: 20 },
  seekerBadges: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  seekerMeta: { ...type.small, color: colors.ink3 },
}));
