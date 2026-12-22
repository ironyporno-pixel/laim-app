import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { FilterChip } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { PROCESSES } from '@/data/seed';
import type { Process } from '@/domain/types';
import { formatNumber } from '@/domain/format';
import { useApp } from '@/store/AppStore';
import { colors, radius, type } from '@/theme/tokens';

type Seg = '전체' | '커뮤니티' | '장터' | '광고';
type ProcFilter = '전체' | Process;

const PROC_BLURB: Partial<Record<Process, string>> = {
  전기: '전기 안전 물품 · 배선 팁 이야기',
  목공: '목공 공구 · 마감 팁 이야기',
  도배: '도배 자재 · 현장 후기 이야기',
  타일: '타일 줄눈 · 시공 팁 이야기',
  설비: '배관 · 누수 점검 이야기',
};

function ago(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

/** 커뮤니티 — 현장 작업자들의 게시글과 업체·자재 광고 */
export default function CommunityScreen() {
  const { state, toggleCommunityLike } = useApp();
  const [seg, setSeg] = useState<Seg>('전체');
  const [proc, setProc] = useState<ProcFilter>('전체');

  const posts = useMemo(() => {
    let list = [...state.community].sort((a, b) => b.createdAt - a.createdAt);
    if (proc !== '전체') list = list.filter((p) => p.process === proc);
    if (seg === '커뮤니티') return list.filter((p) => p.kind === 'post');
    if (seg === '장터') return list.filter((p) => p.kind === 'market');
    if (seg === '광고') return list.filter((p) => p.kind === 'ad');
    return list;
  }, [state.community, seg, proc]);

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>커뮤니티</Text>
          x

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.procRow}>
            {(['전체', ...PROCESSES] as ProcFilter[]).map((p) => (
              <FilterChip key={p} label={p} active={proc === p} onPress={() => setProc(p)} compact />
            ))}
          </ScrollView>
          {proc !== '전체' ? (
            <Text style={styles.blurb}>
              {PROC_BLURB[proc as Process] ?? `${proc} 현장 작업자들의 이야기와 꿀팁`}
            </Text>
          ) : null}

          <View style={styles.segRow}>
            {(['전체', '커뮤니티', '장터', '광고'] as Seg[]).map((s) => (
              <FilterChip key={s} label={s} active={seg === s} onPress={() => setSeg(s)} />
            ))}
          </View>

          {posts.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>아직 이 공정에 올라온 글이 없어요.</Text>
            </View>
          ) : null}

          <View style={{ gap: 12 }}>
            {posts.map((p) => (
              <View key={p.id} style={[styles.card, p.kind === 'ad' && styles.adCard]}>
                <View style={styles.head}>
                  <Avatar initial={p.initial} size={38} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.author}>{p.author}</Text>
                    <Text style={styles.meta}>
                      {p.category} · {ago(p.createdAt)}
                    </Text>
                  </View>
                  {p.kind === 'ad' ? (
                    <View style={styles.adTag}>
                      <Text style={styles.adTagText}>광고</Text>
                    </View>
                  ) : null}
                  {p.kind === 'market' ? (
                    <View style={styles.marketTag}>
                      <Text style={styles.marketTagText}>장터</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.postTitle}>{p.title}</Text>
                <Text style={styles.postBody}>{p.body}</Text>
                {p.kind === 'market' && p.price ? (
                  <Text style={styles.price}>인하 · {formatNumber(p.price)}원</Text>
                ) : null}
                <View style={styles.actions}>
                  <PressableScale
                    onPress={() => toggleCommunityLike(p.id)}
                    hitSlop={8}
                    style={styles.action}
                    accessibilityRole="button"
                    accessibilityLabel="좋아요">
                    <Ionicons
                      name={p.liked ? 'heart' : 'heart-outline'}
                      size={18}
                      color={p.liked ? colors.lime : colors.ink4}
                    />
                    <Text style={[styles.actionText, p.liked && { color: colors.lime }]}>{p.likes}</Text>
                  </PressableScale>
                  <View style={styles.action}>
                    <Ionicons name="chatbubble-outline" size={17} color={colors.ink4} />
                    <Text style={styles.actionText}>{p.comments}</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120 },
  title: { ...type.screenTitle },
  subtitle: { ...type.sub, color: colors.ink3, marginTop: 4, marginBottom: 14 },
  procRow: { gap: 8, paddingBottom: 2, paddingRight: 8 },
  blurb: { ...type.sub, color: colors.lime, marginTop: 10, fontWeight: '700' },
  segRow: { flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 14 },
  empty: { paddingVertical: 40, alignItems: 'center' },
  emptyText: { ...type.sub, color: colors.ink3 },
  card: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 8,
  },
  adCard: { borderColor: colors.limeLine, backgroundColor: colors.surface2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  author: { ...type.cardTitle },
  meta: { ...type.small, color: colors.ink3, marginTop: 2 },
  adTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
  },
  adTagText: { ...type.small, color: colors.lime, fontWeight: '700' },
  marketTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.line2,
  },
  marketTagText: { ...type.small, color: colors.ink2, fontWeight: '700' },
  price: { ...type.body, color: colors.lime, fontWeight: '700' },
  postTitle: { ...type.body, color: colors.ink, fontWeight: '700' },
  postBody: { ...type.sub, color: colors.ink2, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 16, marginTop: 2 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionText: { ...type.small, color: colors.ink4 },
});
