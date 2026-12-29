import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { InfoDetailSheet } from './InfoDetailSheet';
import { PressableScale } from './PressableScale';
import { CategoryPill } from './CategoryPill';
import type { InfoItem } from '@/api/client';
import {
  infoCardA11yLabel,
  infoCategoryLabel,
  infoMetaLine,
  infoSummaryText,
  infoTitleText,
} from '@/domain/info';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

export { CategoryPill } from './CategoryPill';

/**
 * 홈 '오늘의 현장 정보' — 서버(/api/info)에 정보가 있을 때만 그려진다.
 * · 맨 앞 1건은 큰 헤드라인 카드, 나머지는 count - 1 건까지 한 줄 목록 (count 1 이면 헤드라인만)
 * · 카드를 누르면 앱을 떠나지 않고 읽기 시트(InfoDetailSheet)가 열린다 — 원문은 시트 안 '원문 보기'로
 */
export function HomeNews({
  items,
  count,
  onMore,
}: {
  items: InfoItem[];
  /** 홈 설정에서 정한 이 섹션의 개수 (1~10) */
  count: number;
  onMore: () => void;
}) {
  const [reading, setReading] = useState<InfoItem | null>(null);
  const shown = items.slice(0, Math.max(1, count));
  const lead = shown[0];
  if (!lead) return null;
  const rows = shown.slice(1);

  return (
    <View>
      <View style={styles.secHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.secTitle}>오늘의 현장 정보</Text>
          <Text style={styles.secSub}>현장에 도움 되는 소식 · 교육 · 자격</Text>
        </View>
        <PressableScale
          onPress={onMore}
          hitSlop={8}
          style={styles.moreBtn}
          accessibilityRole="button"
          accessibilityLabel="현장 정보 전체 보기">
          <Text style={styles.moreText}>전체 보기</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.limeInk} />
        </PressableScale>
      </View>

      <LeadCard item={lead} onRead={() => setReading(lead)} />

      {rows.length > 0 ? (
        <View style={styles.list}>
          {rows.map((it) => (
            <CompactNewsRow key={it.id} item={it} onRead={() => setReading(it)} />
          ))}
        </View>
      ) : null}

      <InfoDetailSheet item={reading} onClose={() => setReading(null)} />
    </View>
  );
}

function LeadCard({ item, onRead }: { item: InfoItem; onRead: () => void }) {
  const meta = infoMetaLine(item);
  const summary = infoSummaryText(item.summary);
  return (
    <PressableScale
      onPress={onRead}
      style={styles.leadCard}
      accessibilityRole="button"
      accessibilityLabel={infoCardA11yLabel(item)}>
      <View style={styles.rowTop}>
        <CategoryPill label={infoCategoryLabel(item.category)} />
        {meta ? (
          <Text style={styles.meta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Text style={styles.leadTitle} numberOfLines={3}>
        {infoTitleText(item.title)}
      </Text>
      {summary ? (
        <Text style={styles.leadSummary} numberOfLines={2}>
          {summary}
        </Text>
      ) : null}
    </PressableScale>
  );
}

function CompactNewsRow({ item, onRead }: { item: InfoItem; onRead: () => void }) {
  const meta = infoMetaLine(item);
  return (
    <PressableScale
      onPress={onRead}
      style={styles.rowCard}
      accessibilityRole="button"
      accessibilityLabel={infoCardA11yLabel(item)}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.rowTop}>
          <CategoryPill label={infoCategoryLabel(item.category)} />
          {meta ? (
            <Text style={styles.meta} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {infoTitleText(item.title)}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.ink4} />
    </PressableScale>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    secHead: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 12,
      marginTop: 20,
      marginBottom: 10,
    },
    secTitle: { ...type.header, fontSize: 20 },
    secSub: { ...type.sub, marginTop: 3 },
    moreBtn: { flexDirection: 'row', alignItems: 'center', gap: 1, paddingBottom: 2 },
    moreText: { ...type.chip, fontSize: 13.5, color: colors.limeInk },
    rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    meta: { ...type.small, color: colors.ink4, flexShrink: 1 },
    leadCard: {
      gap: 8,
      padding: 16,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    leadTitle: {
      fontSize: 18.5,
      lineHeight: 25,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.3,
    },
    leadSummary: {
      ...type.sub,
      fontSize: 14.5,
      lineHeight: 20,
      color: colors.ink2,
    },
    list: { gap: 10, marginTop: 10 },
    rowCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    rowTitle: {
      ...type.cardTitle,
      fontSize: 16,
      lineHeight: 22,
      marginTop: 6,
    },
  }),
);
