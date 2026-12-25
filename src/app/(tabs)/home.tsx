import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CommunityCard } from '@/components/CommunityCard';
import { JobCard } from '@/components/JobCard';
import { LocationSheet } from '@/components/LocationSheet';
import { NotificationBell } from '@/components/NotificationBell';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PressableScale } from '@/components/PressableScale';
import { RegisterFab } from '@/components/RegisterFab';
import { SeekerCard } from '@/components/SeekerCard';
import type { CommunityKind, CommunityPost } from '@/domain/types';
import { formatRadiusLabel } from '@/domain/format';
import { filteredJobItems, getDong, sortedSeekerPosts, useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 섹션 하나에 보여 줄 맛보기 개수 */
const PREVIEW_COUNT = 2;

export default function HomeScreen() {
  const router = useRouter();
  const { state, mode, blocked, refresh, toggleFavorite, toggleCommunityLike } = useApp();
  const [locOpen, setLocOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  // 당겨서 새로고침 — 실서버 모드면 서버에서 다시 받아 온다
  const onPullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  // 실서버 모드: 홈에 돌아올 때 다른 사람이 올린 공고·구직글을 다시 불러온다
  useFocusEffect(
    useCallback(() => {
      if (mode === 'live') refresh();
    }, [mode, refresh]),
  );

  const dong = getDong(state);

  // 맛보기는 구인구직 탭의 검색·필터와 무관하게 항상 보여 준다
  const previewState = useMemo(
    () => ({
      ...state,
      query: '',
      process: '전체' as const,
      urgentOnly: false,
      dateFilter: '전체' as const,
    }),
    [state],
  );
  const jobItems = useMemo(() => filteredJobItems(previewState), [previewState]);
  const seekerItems = useMemo(() => sortedSeekerPosts(previewState, '추천순'), [previewState]);

  const blockedNames = useMemo(() => new Set(blocked.map((b) => b.name)), [blocked]);
  const promoPosts = useMemo(
    () => postsOfKind(state.community, 'promo').filter((p) => !blockedNames.has(p.author)),
    [state.community, blockedNames],
  );
  const marketPosts = useMemo(
    () => postsOfKind(state.community, 'market').filter((p) => !blockedNames.has(p.author)),
    [state.community, blockedNames],
  );

  const goJobs = (board: 'jobs' | 'seekers') => {
    router.navigate({ pathname: '/(tabs)/jobs', params: { board, t: String(Date.now()) } } as never);
  };
  const goCommunity = (tab: CommunityKind) => {
    router.navigate({ pathname: '/(tabs)/community', params: { tab, t: String(Date.now()) } } as never);
  };

  const mePhoto = state.me.photoUri ?? null;

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onPullRefresh}
              tintColor={colors.limeInk}
            />
          }>
          {/* 상단 바 — 라임 로고 옆에 동네·반경, 오른쪽에 알림 종(숫자 뱃지) */}
          <View style={styles.topBar}>
            <View style={styles.brandRow}>
              <Text style={styles.brandKo}>라임</Text>
            </View>
            <PressableScale
              onPress={() => setLocOpen(true)}
              style={styles.locBtn}
              accessibilityRole="button"
              accessibilityLabel={`${dong.name}, 위치 변경`}>
              <Text style={styles.locName}>{dong.name}</Text>
              <Ionicons name="chevron-down" size={13} color={colors.limeInk} />
            </PressableScale>
            <View style={{ flex: 1 }} />
            <NotificationBell />
          </View>

          {/* 구인 맛보기 */}
          <SectionHead
            title="구인"
            sub={`${dong.name} ${formatRadiusLabel(state.radiusKm)} · ${jobItems.length}건`}
            onMore={() => goJobs('jobs')}
          />
          {jobItems.length === 0 ? (
            <EmptyLine text="내 주변에 올라온 구인이 없어요." />
          ) : (
            <View style={styles.list}>
              {jobItems.slice(0, PREVIEW_COUNT).map((item) => (
                <JobCard
                  key={item.job.id}
                  item={item}
                  favorite={state.favorites.includes(item.job.id)}
                  applicationStatus={state.myApplications.find((a) => a.jobId === item.job.id)?.status}
                  onPress={() => router.push(`/job/${item.job.id}`)}
                  onToggleFavorite={() => toggleFavorite(item.job.id)}
                />
              ))}
            </View>
          )}

          {/* 구직 맛보기 */}
          <SectionHead
            title="구직"
            sub={`내 주변 구직글 ${seekerItems.length}명`}
            onMore={() => goJobs('seekers')}
          />
          {seekerItems.length === 0 ? (
            <EmptyLine text="아직 올라온 구직글이 없어요." />
          ) : (
            <View style={styles.list}>
              {seekerItems.slice(0, PREVIEW_COUNT).map((p) => (
                <SeekerCard key={p.id} post={p} />
              ))}
            </View>
          )}

          {/* 커뮤니티 — 셀프홍보 · 중고장터 맛보기 */}
          <View style={styles.communityHead}>
            <Text style={styles.secTitle}>커뮤니티</Text>
            <Text style={styles.secSub}>작업후기 · 기술공유 · 중고장터 · 셀프홍보</Text>
          </View>

          <SubHead title="셀프홍보" count={promoPosts.length} onMore={() => goCommunity('promo')} />
          {promoPosts.length === 0 ? (
            <EmptyLine text="아직 셀프홍보 글이 없어요." />
          ) : (
            <View style={styles.list}>
              {promoPosts.slice(0, PREVIEW_COUNT).map((p) => (
                <CommunityCard
                  key={p.id}
                  post={p}
                  mePhoto={mePhoto}
                  onToggleLike={() => toggleCommunityLike(p.id)}
                  onMore={() => setReportTarget({ id: p.id, author: p.author, targetType: 'community', label: p.title })}
                />
              ))}
            </View>
          )}

          <SubHead title="중고장터" count={marketPosts.length} onMore={() => goCommunity('market')} />
          {marketPosts.length === 0 ? (
            <EmptyLine text="아직 중고장터 글이 없어요." />
          ) : (
            <View style={styles.list}>
              {marketPosts.slice(0, PREVIEW_COUNT).map((p) => (
                <CommunityCard
                  key={p.id}
                  post={p}
                  mePhoto={mePhoto}
                  onToggleLike={() => toggleCommunityLike(p.id)}
                  onMore={() => setReportTarget({ id: p.id, author: p.author, targetType: 'community', label: p.title })}
                />
              ))}
            </View>
          )}

          <BrandFoot />
        </ScrollView>
      </SafeAreaView>

      <RegisterFab />
      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />
      <PostActionSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </View>
  );
}

function postsOfKind(posts: CommunityPost[], kind: CommunityKind): CommunityPost[] {
  return [...posts].filter((p) => p.kind === kind).sort((a, b) => b.createdAt - a.createdAt);
}

/** 섹션 헤드 — 제목·요약 + '더보기'(해당 메뉴로 이동) */
function SectionHead({
  title,
  sub,
  onMore,
  moreLabel = '더보기',
}: {
  title: string;
  sub?: string;
  onMore: () => void;
  moreLabel?: string;
}) {
  return (
    <View style={styles.secHead}>
      <View style={{ flex: 1 }}>
        <Text style={styles.secTitle}>{title}</Text>
        {sub ? <Text style={styles.secSub}>{sub}</Text> : null}
      </View>
      <PressableScale
        onPress={onMore}
        hitSlop={8}
        style={styles.moreBtn}
        accessibilityRole="button"
        accessibilityLabel={`${title} ${moreLabel}`}>
        <Text style={styles.moreText}>{moreLabel}</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.limeInk} />
      </PressableScale>
    </View>
  );
}

/** 커뮤니티 안쪽 작은 섹션 헤드 */
function SubHead({ title, count, onMore }: { title: string; count: number; onMore: () => void }) {
  return (
    <View style={styles.subHead}>
      <Text style={styles.subTitle}>
        {title}
        <Text style={styles.subCount}> {count}개</Text>
      </Text>
      <PressableScale
        onPress={onMore}
        hitSlop={8}
        style={styles.moreBtn}
        accessibilityRole="button"
        accessibilityLabel={`${title} 더보기`}>
        <Text style={styles.moreText}>더보기</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.limeInk} />
      </PressableScale>
    </View>
  );
}

function EmptyLine({ text }: { text: string }) {
  return (
    <View style={styles.emptyLine}>
      <Text style={styles.emptyLineText}>{text}</Text>
    </View>
  );
}

/** 홈 맨 아래 브랜드 푸터 — 슬로건 · LAIM 약자 · 링크 */
function BrandFoot() {
  return (
    <View style={styles.foot}>
      <Text style={styles.listFoot}>라임은 현장과 기술자를 가장 빠르게 이어 드려요.</Text>
      <PressableScale
        onPress={() => {
          Linking.openURL('https://laim.co.kr').catch(() => {});
        }}
        accessibilityRole="link"
        accessibilityLabel="라임 홈페이지 laim.co.kr 열기"
        style={styles.footBrand}>
        <Text style={styles.footLaim}>LAIM</Text>
        <Text style={styles.footAcronym}>Link · Architecture · Interior · Makers</Text>
      </PressableScale>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 120,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingBottom: 4,
    backgroundColor: colors.bg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  brandKo: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '900',
    color: colors.limeInk,
    letterSpacing: -0.8,
  },
  locBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  locName: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    color: colors.ink2,
    letterSpacing: -0.3,
  },
  secHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    marginTop: 20,
    marginBottom: 10,
  },
  secTitle: {
    ...type.header,
    fontSize: 20,
  },
  secSub: {
    ...type.sub,
    marginTop: 3,
  },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    paddingBottom: 2,
  },
  moreText: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.limeInk,
  },
  communityHead: {
    marginTop: 24,
    marginBottom: 2,
  },
  subHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 14,
    marginBottom: 8,
  },
  subTitle: {
    ...type.cardTitle,
    fontSize: 16.5,
  },
  subCount: {
    ...type.small,
    color: colors.ink3,
    fontWeight: '600',
  },
  list: {
    gap: 10,
  },
  emptyLine: {
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder2,
    backgroundColor: colors.boxBg,
  },
  emptyLineText: {
    ...type.sub,
    color: colors.ink3,
    textAlign: 'center',
  },
  foot: { alignItems: 'center', marginTop: 24, marginBottom: 8 },
  listFoot: {
    ...type.small,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.ink4,
    paddingHorizontal: 12,
  },
  footBrand: { alignItems: 'center', marginTop: 8, paddingHorizontal: 16, paddingVertical: 6 },
  footLaim: { fontSize: 22, lineHeight: 28, fontWeight: '900', color: colors.limeInk, letterSpacing: 2.5 },
  footAcronym: { ...type.small, color: colors.ink4, letterSpacing: 0.2, marginTop: 2 },
}));
