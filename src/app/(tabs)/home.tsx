import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { JobCard } from '@/components/JobCard';
import { LocationSheet } from '@/components/LocationSheet';
import { PressableScale } from '@/components/PressableScale';
import { ProcessBar, ProcessGridSheet } from '@/components/ProcessBar';
import { RegisterFab } from '@/components/RegisterFab';
import { SlidingTabs } from '@/components/SlidingTabs';
import { Avatar } from '@/components/Avatar';
import { ProcessBadge, RoleBadge } from '@/components/Badges';
import { formatPay, formatRadiusLabel } from '@/domain/format';
import { filteredJobItems, getDong, useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

export default function HomeScreen() {
  const router = useRouter();
  const {
    state,
    mode,
    refresh,
    setProcess,
    setUrgentOnly,
    setSortMode,
    setDateFilter,
    setQuery,
    toggleFavorite,
  } = useApp();
  const [board, setBoard] = useState<'jobs' | 'seekers'>('jobs');
  const [locOpen, setLocOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [procSheetOpen, setProcSheetOpen] = useState(false);

  // 실서버 모드: 홈에 돌아올 때 다른 사람이 올린 공고·구직글을 다시 불러온다
  useFocusEffect(
    useCallback(() => {
      if (mode === 'live') refresh();
    }, [mode, refresh]),
  );

  const dong = getDong(state);
  const items = useMemo(() => filteredJobItems(state), [state]);
  const seekerItems = useMemo(() => {
    const q = state.query.trim().toLowerCase();
    let list = state.process === '전체' ? state.seekerPosts : state.seekerPosts.filter((p) => p.process === state.process);
    if (q) {
      list = list.filter((p) =>
        [p.name, p.title, p.body, p.process, p.role, p.dong].some((v) => (v ?? '').toLowerCase().includes(q)),
      );
    }
    return list;
  }, [state.seekerPosts, state.process, state.query]);

  const hasFilter =
    state.process !== '전체' ||
    state.urgentOnly ||
    state.dateFilter !== '전체' ||
    state.sortMode !== '가까운 순' ||
    state.query.trim().length > 0;

  const resetFilters = () => {
    setProcess('전체');
    setUrgentOnly(false);
    setDateFilter('전체');
    setSortMode('가까운 순');
    setQuery('');
  };

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          {/* 상단 바 */}
          <View style={styles.topBar}>
            <View style={styles.brandRow}>
              <Text style={styles.brandKo}>라임</Text>
              <Text style={styles.brandEn}>LAIM</Text>
            </View>
            <CircleIconButton
              icon={searchOpen ? 'close' : 'search'}
              onPress={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setQuery('');
              }}
              accessibilityLabel={searchOpen ? '검색 닫기' : '검색'}
              variant="plain"
              size={42}
            />
          </View>

          <SlidingTabs
            options={[
              { key: 'jobs', label: '구인', accessibilityLabel: '구인 탭' },
              { key: 'seekers', label: '구직', accessibilityLabel: '구직 탭' },
            ]}
            value={board}
            onChange={(k) => setBoard(k)}
            style={styles.boardTabs}
            tabStyle={styles.boardTab}
            textStyle={styles.boardTabText}
          />

          {searchOpen ? (
            <View style={styles.searchRow}>
              <Ionicons name="search" size={18} color={colors.ink3} />
              <TextInput
                value={state.query}
                onChangeText={setQuery}
                placeholder="공정 · 제목 · 위치 · 이름 검색"
                placeholderTextColor={colors.ink4}
                style={styles.searchInput}
                autoFocus
                returnKeyType="search"
                accessibilityLabel="검색"
              />
              {state.query.length > 0 ? (
                <PressableScale
                  onPress={() => setQuery('')}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="검색어 지우기">
                  <Ionicons name="close-circle" size={18} color={colors.ink3} />
                </PressableScale>
              ) : null}
            </View>
          ) : null}

          {board === 'jobs' ? (
            <>
            {/* 동네 · 반경 · 날짜 */}
            <View style={styles.locRow}>
              <PressableScale
                onPress={() => setLocOpen(true)}
                style={styles.locBtn}
                accessibilityRole="button"
                accessibilityLabel={`${dong.name}, 위치 변경`}>
                <Text style={styles.locName}>{dong.name}</Text>
                <Ionicons name="chevron-down" size={20} color={colors.limeInk} />
              </PressableScale>
              <FilterChip label={formatRadiusLabel(state.radiusKm)} onPress={() => setLocOpen(true)} compact />
              <FilterChip label={`날짜 ${state.dateFilter}`} onPress={() => setLocOpen(true)} compact />
            </View>

            {/* 공정 바 — 1줄 가로 스크롤(전체 + 16개 공정) + 오른쪽 고정 '전체보기 ▾' */}
            <ProcessBar
              value={state.process}
              onChange={setProcess}
              onOpenAll={() => setProcSheetOpen(true)}
            />

            {/* 필터 */}
            <View style={styles.filterRow}>
              <FilterChip
                label="추천순"
                icon="sparkles-outline"
                active={state.sortMode === '추천순'}
                onPress={() => setSortMode('추천순')}
                compact
              />
              <FilterChip
                label="가까운 순"
                icon="navigate-outline"
                active={state.sortMode === '가까운 순'}
                onPress={() => setSortMode('가까운 순')}
                compact
              />
              <FilterChip
                label="날짜 순"
                icon="calendar-outline"
                active={state.sortMode === '날짜 순'}
                onPress={() => setSortMode('날짜 순')}
                compact
              />
              <FilterChip
                label="급구만"
                icon="alert-circle-outline"
                active={state.urgentOnly}
                onPress={() => setUrgentOnly(!state.urgentOnly)}
                compact
              />
            </View>

            {/* 섹션 헤드 */}
            <View style={styles.secHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.secTitle}>지금 진행 중인 구인 목록</Text>
                <Text style={styles.secSub}>
                  {dong.name} {formatRadiusLabel(state.radiusKm)} · {items.length}건
                </Text>
              </View>
              {hasFilter ? (
                <PressableScale onPress={resetFilters} hitSlop={8} accessibilityRole="button" accessibilityLabel="필터 초기화">
                  <Text style={styles.reset}>필터 초기화</Text>
                </PressableScale>
              ) : null}
            </View>

            {/* 작업 카드 리스트 */}
            {items.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="search-outline" size={30} color={colors.ink4} />
                <Text style={styles.emptyTitle}>조건에 맞는 구인이 없어요</Text>
                <Text style={styles.emptyText}>반경을 넓히거나 필터를 바꿔서 다시 찾아보세요.</Text>
                <View style={styles.emptyBtns}>
                  <PrimaryButton label="위치 · 반경 바꾸기" onPress={() => setLocOpen(true)} style={{ flexGrow: 1 }} />
                  {hasFilter ? (
                    <PressableScale onPress={resetFilters} style={styles.emptyReset} accessibilityRole="button">
                      <Text style={styles.emptyResetText}>필터 초기화</Text>
                    </PressableScale>
                  ) : null}
                </View>
              </View>
            ) : (
              <View style={styles.list}>
                {items.map((item) => (
                  <JobCard
                    key={item.job.id}
                    item={item}
                    favorite={state.favorites.includes(item.job.id)}
                    applicationStatus={state.myApplications.find((a) => a.jobId === item.job.id)?.status}
                    onPress={() => router.push(`/job/${item.job.id}`)}
                    onToggleFavorite={() => toggleFavorite(item.job.id)}
                  />
                ))}
                <Text style={styles.listFoot}>
                  라임은 내 위치 반경 안의 현장과 기술자를 가장 빠르게 이어 드려요.
                </Text>
              </View>
            )}
            </>
          ) : (
            <>
            <ProcessBar
              value={state.process}
              onChange={setProcess}
              onOpenAll={() => setProcSheetOpen(true)}
            />
            <View style={{ gap: 12 }}>
              <View style={styles.secHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.secTitle}>구직하는 작업자</Text>
                  <Text style={styles.secSub}>내 주변 구직글 {seekerItems.length}명</Text>
                </View>
              </View>
              {seekerItems.length === 0 ? (
                <View style={styles.empty}>
                  <Ionicons name="search-outline" size={30} color={colors.ink4} />
                  <Text style={styles.emptyTitle}>조건에 맞는 구직글이 없어요</Text>
                  <Text style={styles.emptyText}>다른 공정을 골라 다시 찾아보세요.</Text>
                </View>
              ) : null}
              {seekerItems.map((p) => (
                <View key={p.id} style={styles.seekerCard}>
                  <View style={styles.seekerHead}>
                    <Avatar initial={p.initial} size={42} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.seekerName}>{p.name}</Text>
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
              ))}
            </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>

      <RegisterFab />
      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />
      <ProcessGridSheet
        visible={procSheetOpen}
        onClose={() => setProcSheetOpen(false)}
        value={state.process}
        onSelect={setProcess}
      />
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
    minHeight: 48,
  },
  boardTabs: {
    marginBottom: 12,
  },
  boardTab: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 4,
  },
  boardTabText: {
    ...type.chip,
    color: colors.ink2,
    fontWeight: '700',
  },
  boardTabTextOn: {
    color: colors.onLime,
  },
  seekerCard: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 8,
  },
  seekerHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  seekerName: { ...type.cardTitle },
  seekerSub: { ...type.small, color: colors.ink3, marginTop: 2 },
  seekerTitle: { ...type.body, color: colors.ink, fontWeight: '700' },
  seekerBody: { ...type.sub, color: colors.ink2, lineHeight: 20 },
  seekerBadges: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  seekerMeta: { ...type.small, color: colors.ink3 },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    flex: 1,
  },
  brandKo: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '900',
    color: colors.limeInk,
    letterSpacing: -0.8,
  },
  brandEn: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: 0.5,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    ...type.body,
    color: colors.ink,
    paddingVertical: 10,
    fontSize: 15,
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
    marginBottom: 2,
  },
  locBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginRight: 2,
  },
  locName: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.5,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  secHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    marginTop: 20,
    marginBottom: 12,
  },
  secTitle: {
    ...type.header,
    fontSize: 20,
  },
  secSub: {
    ...type.sub,
    marginTop: 3,
  },
  reset: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.limeInk,
    paddingBottom: 2,
  },
  list: {
    gap: 10,
  },
  listFoot: {
    ...type.small,
    textAlign: 'center',
    color: colors.ink4,
    marginTop: 10,
    marginBottom: 6,
    paddingHorizontal: 12,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 34,
    paddingHorizontal: 18,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.line2,
    backgroundColor: colors.bg2,
    gap: 6,
  },
  emptyTitle: {
    ...type.cardTitle,
    marginTop: 4,
  },
  emptyText: {
    ...type.sub,
    textAlign: 'center',
    marginBottom: 10,
  },
  emptyBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'stretch',
  },
  emptyReset: {
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyResetText: {
    ...type.chip,
    fontSize: 14.5,
    color: colors.ink,
  },
}));
