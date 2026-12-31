import React, { useMemo } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { CircleIconButton } from '@/components/Buttons';
import { SwipeBack } from '@/components/SwipeBack';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

interface ReceivedReview {
  id: string;
  peerName: string;
  peerInitial: string;
  jobTitle: string;
  tags: string[];
  note?: string;
  delta: number;
  createdAt: number;
  time: string;
}

export default function ReviewsScreen() {
  const router = useRouter();
  const { state } = useApp();
  const me = state.me;

  const reviews = useMemo<ReceivedReview[]>(() => {
    const list: ReceivedReview[] = [];
    for (const room of state.rooms) {
      for (const m of room.messages) {
        if (m.kind !== 'review' || !m.review || m.review.direction !== 'to-me') continue;
        list.push({
          id: m.id,
          peerName: room.peerName,
          peerInitial: room.peerInitial,
          jobTitle: room.jobTitle,
          tags: m.review.tags,
          note: m.review.note,
          delta: m.review.delta,
          createdAt: m.createdAt,
          time: m.time,
        });
      }
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [state.rooms]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of reviews) for (const t of r.tags) map.set(t, (map.get(t) ?? 0) + 1);
    return Array.from(map.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
  }, [reviews]);

  return (
    <SwipeBack>
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.headRow}>
            <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" size={40} />
            <Text style={styles.title}>받은 후기</Text>
          </View>
          <Text style={styles.subtitle}>
            작업을 마친 상대가 남긴 평판과 한 줄 후기예요.
          </Text>

          <View style={styles.summary}>
            <View style={styles.summaryItem}>
              <Text style={styles.summaryValue}>{reviews.length}건</Text>
              <Text style={styles.summaryLabel}>받은 후기</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Text style={styles.summaryValue}>{me.tagsReceived.length}개</Text>
              <Text style={styles.summaryLabel}>받은 평판</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Text style={styles.summaryValue}>{me.temp.toFixed(1)}</Text>
              <Text style={styles.summaryLabel}>신뢰도</Text>
            </View>
          </View>

          {tagCounts.length > 0 ? (
            <View style={styles.tagWrap}>
              {tagCounts.map(({ tag, count }) => (
                <View key={tag} style={styles.tagPill}>
                  <Ionicons name="thumbs-up" size={12} color={colors.limeInk} />
                  <Text style={styles.tagText}>{tag}</Text>
                  {count > 1 ? <Text style={styles.tagCount}>×{count}</Text> : null}
                </View>
              ))}
            </View>
          ) : null}

          {reviews.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="chatbubble-ellipses-outline" size={28} color={colors.ink4} />
              <Text style={styles.emptyTitle}>아직 받은 후기가 없어요</Text>
              <Text style={styles.emptyText}>작업을 완료하면 상대가 평판과 한 줄 후기를 남길 수 있어요.</Text>
            </View>
          ) : (
            reviews.map((r) => (
              <View key={r.id} style={styles.card}>
                <View style={styles.cardHead}>
                  <Avatar initial={r.peerInitial} size={38} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.peerName}>{r.peerName}</Text>
                    <Text style={styles.jobTitle} numberOfLines={1}>
                      {r.jobTitle}
                    </Text>
                  </View>
                  <Text style={styles.delta}>+{r.delta.toFixed(1)}</Text>
                </View>

                <View style={styles.tags}>
                  {r.tags.map((t) => (
                    <View key={t} style={styles.tagPill}>
                      <Ionicons name="thumbs-up" size={11} color={colors.limeInk} />
                      <Text style={styles.tagText}>{t}</Text>
                    </View>
                  ))}
                </View>

                {r.note ? <Text style={styles.note}>“{r.note}”</Text> : null}
                <Text style={styles.time}>{r.time}</Text>
              </View>
            ))
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 48,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  title: {
    ...type.screenTitle,
    fontSize: 22,
  },
  subtitle: {
    ...type.small,
    color: colors.ink3,
    lineHeight: 19,
    marginBottom: 14,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingVertical: 14,
    marginBottom: 12,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryValue: {
    ...type.cardTitle,
    color: colors.ink,
  },
  summaryLabel: {
    ...type.small,
    fontSize: 11.5,
    color: colors.ink3,
    marginTop: 2,
  },
  summaryDivider: { width: 1, height: 26, backgroundColor: colors.line },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 14,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  tagText: {
    ...type.small,
    fontSize: 12,
    color: colors.ink2,
    fontWeight: '600',
  },
  tagCount: {
    ...type.small,
    fontSize: 11,
    color: colors.ink4,
    fontWeight: '700',
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 40,
    gap: 8,
  },
  emptyTitle: {
    ...type.cardTitle,
    color: colors.ink,
  },
  emptyText: {
    ...type.small,
    color: colors.ink3,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 20,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 14,
    marginBottom: 10,
    gap: 10,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  peerName: {
    ...type.cardTitle,
    fontSize: 14.5,
    color: colors.ink,
  },
  jobTitle: {
    ...type.small,
    fontSize: 12,
    color: colors.ink3,
    marginTop: 1,
  },
  delta: {
    ...type.small,
    color: colors.limeInk,
    fontWeight: '800',
    fontSize: 13,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  note: {
    ...type.small,
    color: colors.ink2,
    lineHeight: 20,
  },
  time: {
    ...type.small,
    fontSize: 11.5,
    color: colors.ink4,
  },
}));
