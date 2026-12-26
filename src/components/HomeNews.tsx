import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import type { InfoItem } from '@/api/client';
import { infoDateLabel, infoSafeUrl, openInfoUrl } from '@/utils/info';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 현장 정보 분류 칩 (예: 교육 · 자격 · 소식) — 홈과 /info 화면이 함께 쓴다 */
export function CategoryPill({ label }: { label: string }) {
  return (
    <View style={styles.pill}>
      <Text style={styles.pillText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** '출처 · 날짜' 한 줄 */
function infoMeta(item: InfoItem): string {
  return [(item.source ?? '').trim(), infoDateLabel(item)].filter(Boolean).join(' · ');
}

/**
 * 홈 '오늘의 현장 정보' — 서버(/api/info)에 정보가 있을 때만 그려진다.
 * · 맨 앞 1건은 큰 헤드라인 카드, 나머지는 count - 1 건까지 한 줄 목록 (count 1 이면 헤드라인만)
 * · 카드를 누르면 원문(https)을 외부 브라우저로 연다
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

      <LeadCard item={lead} />

      {rows.length > 0 ? (
        <View style={styles.list}>
          {rows.map((it) => (
            <CompactNewsRow key={it.id} item={it} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function LeadCard({ item }: { item: InfoItem }) {
  const meta = infoMeta(item);
  const canOpen = !!infoSafeUrl(item.url);
  return (
    <PressableScale
      onPress={() => openInfoUrl(item.url)}
      disabled={!canOpen}
      style={styles.leadCard}
      accessibilityRole="button"
      accessibilityLabel={`${item.category || '현장 정보'} ${item.title}${canOpen ? ', 원문 열기' : ''}`}>
      <View style={styles.rowTop}>
        <CategoryPill label={(item.category || '소식').trim()} />
        {meta ? (
          <Text style={styles.meta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Text style={styles.leadTitle} numberOfLines={3}>
        {item.title}
      </Text>
      {item.summary ? (
        <Text style={styles.leadSummary} numberOfLines={2}>
          {item.summary}
        </Text>
      ) : null}
    </PressableScale>
  );
}

function CompactNewsRow({ item }: { item: InfoItem }) {
  const meta = infoMeta(item);
  const canOpen = !!infoSafeUrl(item.url);
  return (
    <PressableScale
      onPress={() => openInfoUrl(item.url)}
      disabled={!canOpen}
      style={styles.rowCard}
      accessibilityRole="button"
      accessibilityLabel={`${item.category || '현장 정보'} ${item.title}${canOpen ? ', 원문 열기' : ''}`}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.rowTop}>
          <CategoryPill label={(item.category || '소식').trim()} />
          {meta ? (
            <Text style={styles.meta} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {item.title}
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
    pill: {
      height: 24,
      paddingHorizontal: 8,
      borderRadius: 7,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    pillText: { ...type.chip, fontSize: 12.5, color: colors.limeInk },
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
