import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleIconButton } from '@/components/Buttons';
import { CategoryPill } from '@/components/CategoryPill';
import { InfoDetailSheet } from '@/components/InfoDetailSheet';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import type { InfoItem } from '@/api/client';
import {
  infoCardA11yLabel,
  infoCategoryLabel,
  infoMetaLine,
  infoSummaryText,
  infoTitleText,
} from '@/domain/info';
import { useInfoFeed } from '@/utils/useInfoFeed';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

const ALL = '전체';

/** 현장 정보 — 현장에 도움 되는 소식 · 교육 · 자격 정보 전체 목록 (분류 필터 + 앱 안 읽기 시트) */
export default function InfoScreen() {
  const router = useRouter();
  const { items, loading, failed, reload } = useInfoFeed(50);
  const [cat, setCat] = useState<string>(ALL);
  const [refreshing, setRefreshing] = useState(false);
  /** 읽기 시트로 열어 둔 항목 — null 이면 시트가 닫힌다 */
  const [reading, setReading] = useState<InfoItem | null>(null);

  // 목록에 실제로 있는 분류만 칩으로 보여 준다 (서버가 내려 준 순서 유지)
  const categories = useMemo(() => {
    const seen: string[] = [];
    for (const it of items) {
      const c = (it.category ?? '').trim();
      if (c && !seen.includes(c)) seen.push(c);
    }
    return [ALL, ...seen];
  }, [items]);

  // 목록이 새로 바뀌어 고른 분류가 사라졌으면 '전체'로
  const active = categories.includes(cat) ? cat : ALL;
  const shown = useMemo(
    () =>
      active === ALL ? items : items.filter((it) => (it.category ?? '').trim() === active),
    [items, active],
  );

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.limeInk} />
            }>
            <View style={styles.headRow}>
              <CircleIconButton
                icon="chevron-back"
                onPress={() => router.back()}
                accessibilityLabel="뒤로"
                size={40}
              />
              <Text style={[styles.title, { flex: 1 }]}>현장 정보</Text>
            </View>
            <Text style={styles.subtitle}>현장에 도움 되는 소식 · 교육 · 자격 정보를 모아 왔어요.</Text>

            {categories.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
                style={styles.chipScroll}>
                {categories.map((c) => {
                  const on = active === c;
                  return (
                    <PressableScale
                      key={c}
                      onPress={() => setCat(c)}
                      haptic="selection"
                      style={[styles.chip, on && styles.chipOn]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}>
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{c}</Text>
                    </PressableScale>
                  );
                })}
              </ScrollView>
            ) : null}

            {loading && items.length === 0 ? (
              <View style={styles.stateBox}>
                <ActivityIndicator color={colors.limeInk} />
                <Text style={styles.stateText}>현장 정보를 불러오는 중…</Text>
              </View>
            ) : shown.length === 0 ? (
              <View style={styles.stateBox}>
                <Ionicons
                  name={failed ? 'cloud-offline-outline' : 'newspaper-outline'}
                  size={30}
                  color={colors.ink4}
                />
                <Text style={styles.stateTitle}>
                  {failed ? '현장 정보를 불러오지 못했어요' : '아직 올라온 현장 정보가 없어요'}
                </Text>
                {failed ? (
                  <PressableScale
                    onPress={() => reload()}
                    style={styles.retryBtn}
                    accessibilityRole="button"
                    accessibilityLabel="현장 정보 다시 불러오기">
                    <Text style={styles.retryText}>다시 불러오기</Text>
                  </PressableScale>
                ) : null}
              </View>
            ) : (
              <View style={styles.list}>
                {shown.map((it) => (
                  <InfoCard key={it.id} item={it} onRead={() => setReading(it)} />
                ))}
              </View>
            )}
          </ScrollView>
        </SafeAreaView>

        <InfoDetailSheet item={reading} onClose={() => setReading(null)} />
      </View>
    </SwipeBack>
  );
}

function InfoCard({ item, onRead }: { item: InfoItem; onRead: () => void }) {
  const meta = infoMetaLine(item);
  const summary = infoSummaryText(item.summary);

  return (
    <PressableScale
      onPress={onRead}
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={infoCardA11yLabel(item)}>
      <View style={styles.cardTop}>
        <CategoryPill label={infoCategoryLabel(item.category)} />
        <Ionicons name="chevron-forward" size={16} color={colors.ink4} />
      </View>
      <Text style={styles.cardTitle}>{infoTitleText(item.title)}</Text>
      {summary ? (
        <Text style={styles.cardSummary} numberOfLines={3}>
          {summary}
        </Text>
      ) : null}
      {meta ? <Text style={styles.cardMeta}>{meta}</Text> : null}
    </PressableScale>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    safe: { flex: 1 },
    content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120, width: '100%', maxWidth: 760, alignSelf: 'center' },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { ...type.screenTitle },
    subtitle: { ...type.sub, color: colors.ink3, marginTop: 6, marginBottom: 12 },
    chipScroll: { flexGrow: 0, marginBottom: 12 },
    chipRow: { gap: 8, paddingRight: 8 },
    chip: {
      minHeight: 40,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    chipText: { ...type.chip, fontSize: 13.5, color: colors.ink3 },
    chipTextOn: { color: colors.onLime },
    list: { gap: 10 },
    card: {
      gap: 8,
      padding: 14,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    cardTitle: { ...type.cardTitle, fontSize: 17, lineHeight: 23 },
    cardSummary: { ...type.sub, fontSize: 14.5, lineHeight: 20, color: colors.ink2 },
    cardMeta: { ...type.small, color: colors.ink4 },
    stateBox: { alignItems: 'center', paddingVertical: 50, gap: 8 },
    stateText: { ...type.sub, color: colors.ink3 },
    stateTitle: { ...type.sub, color: colors.ink3, textAlign: 'center' },
    retryBtn: {
      marginTop: 4,
      minHeight: 42,
      paddingHorizontal: 18,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    retryText: { ...type.chip, color: colors.limeInk },
  }),
);
