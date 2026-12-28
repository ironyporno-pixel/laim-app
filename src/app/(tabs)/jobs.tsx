import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFoot } from '@/components/BrandFoot';
import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { JobCard } from '@/components/JobCard';
import { LocationSheet } from '@/components/LocationSheet';
import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { ProcessBar } from '@/components/ProcessBar';
import { SeekerCard } from '@/components/SeekerCard';
import { SlidingTabs } from '@/components/SlidingTabs';
import { TabTopHeader, tabTopHeaderContentPadTop } from '@/components/TabTopHeader';
import { formatRadiusLabel } from '@/domain/format';
import { tabFabBottom, tabFabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import {
  filteredJobItems,
  getDong,
  sortedSeekerPosts,
  useApp,
  type SeekerSortMode,
} from '@/store/AppStore';
import { colors, radius, shadow, type, themedStyles } from '@/theme/tokens';

const SEEKER_SORTS: { key: SeekerSortMode; icon: 'sparkles-outline' | 'speedometer-outline' | 'briefcase-outline' | 'calendar-outline' }[] = [
  { key: '추천순', icon: 'sparkles-outline' },
  { key: '신뢰도 순', icon: 'speedometer-outline' },
  { key: '경력 순', icon: 'briefcase-outline' },
  { key: '날짜 순', icon: 'calendar-outline' },
];

/** 구인구직 — 구인(공고)과 구직(작업자)을 한 탭에서. 구직은 추천·신뢰도·경력·날짜 순으로 정렬 */
export default function JobsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ board?: string; t?: string }>();
  const {
    state,
    mode,
    refresh,
    setProcess,
    setRole,
    setUrgentOnly,
    setDongFilter,
    setSortMode,
    setDateFilter,
    setQuery,
    toggleFavorite,
  } = useApp();

  const [board, setBoard] = useState<'jobs' | 'seekers'>(params.board === 'seekers' ? 'seekers' : 'jobs');
  const [seekerSort, setSeekerSort] = useState<SeekerSortMode>('추천순');
  const [locOpen, setLocOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // 공정 '전체' 타일을 눌러 '공정 선택' 패널이 펼쳐지는 상태 (2026-12-28: 등록 버튼은 하단 탭 바 중앙 + 로 옮겼다)
  const [, setProcessOpen] = useState(false);

  // 홈 '더보기' → /jobs?board=jobs|seekers 로 들어오면 그 보드로 연다 (t 는 같은 값으로 다시 눌러도 반영되게 하는 nonce)
  useEffect(() => {
    if (params.board === 'jobs' || params.board === 'seekers') setBoard(params.board);
  }, [params.board, params.t]);

  // 보드를 바꾸면 펼쳐 둔 공정 패널은 닫는다
  useEffect(() => {
    setProcessOpen(false);
  }, [board]);

  // 당겨서 새로고침 — 실서버 모드면 서버에서 다시 받아 온다
  const onPullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  // 실서버 모드: 탭에 들어올 때 다른 사람이 올린 공고·구직글을 다시 불러온다
  useFocusEffect(
    useCallback(() => {
      if (mode === 'live') refresh();
    }, [mode, refresh]),
  );

  const dong = getDong(state);
  const items = useMemo(() => filteredJobItems(state), [state]);
  const seekerItems = useMemo(() => sortedSeekerPosts(state, seekerSort), [state, seekerSort]);

  // 필터가 실제로 걸렸을 때만 '필터 초기화'를 보여 준다 (공정 · 급구만 · 날짜 · 기본(가까운 순)이 아닌 정렬 · 검색어 · 역할)
  const hasFilter =
    state.process !== '전체' ||
    state.role !== '전체' ||
    state.urgentOnly ||
    state.dongFilter.length > 0 ||
    state.dateFilter !== '전체' ||
    state.sortMode !== '가까운 순' ||
    state.query.trim().length > 0;

  const resetFilters = () => {
    setProcess('전체');
    setRole('전체');
    setUrgentOnly(false);
    setDongFilter([]);
    setDateFilter('전체');
    setSortMode('가까운 순');
    setQuery('');
  };

  // 구직은 공정 · 동네 · 검색어 · 기본(추천순)이 아닌 정렬이 걸렸을 때만 필터 초기화를 보여 준다
  const hasSeekerFilter =
    state.process !== '전체' ||
    state.dongFilter.length > 0 ||
    state.query.trim().length > 0 ||
    seekerSort !== '추천순';
  const resetSeekerFilters = () => {
    setProcess('전체');
    setDongFilter([]);
    setQuery('');
    setSeekerSort('추천순');
  };
  const dongFilterLabel = state.dongFilter.join(' · ');

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: tabTopHeaderContentPadTop(6),
              paddingBottom: tabFabScrollPaddingBottom(insets.bottom),
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} tintColor={colors.limeInk} />
          }>
          {/* 상단 바 — 동네 · 검색 (큰 제목은 고정 헤더 LAIM 으로 대체) */}
          <View style={styles.topBar}>
            <PressableScale
              onPress={() => setLocOpen(true)}
              style={styles.locBtn}
              accessibilityRole="button"
              accessibilityLabel={`${dong.name}, 위치 변경`}>
              <Text style={styles.locName}>{dong.name}</Text>
              <Ionicons name="chevron-down" size={13} color={colors.limeInk} />
            </PressableScale>
            <View style={{ flex: 1 }} />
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
            variant="underline"
            gap={22}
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
                placeholder={board === 'jobs' ? '공정 · 제목 · 위치 · 이름 검색' : '이름 · 공정 · 제목 · 지역 검색'}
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
              {/* 공정 바 — 1줄 가로 스크롤 + 오른쪽 ▾ 누르면 전체 공정 펼침 */}
              <ProcessBar value={state.process} onChange={setProcess} onExpandedChange={setProcessOpen} />

              {/* 정렬 필터 — 한 줄 가로 스크롤(칩이 두 줄로 밀리지 않게) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.filterScroll}
                contentContainerStyle={styles.filterRow}
                keyboardShouldPersistTaps="handled">
                {state.dongFilter.length > 0 ? (
                  <FilterChip
                    label={`동네: ${dongFilterLabel}`}
                    icon="location-outline"
                    active
                    onPress={() => setDongFilter([])}
                    compact
                  />
                ) : null}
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
              </ScrollView>

              {/* 섹션 헤드 */}
              <View style={styles.secHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.secTitle}>지금 진행 중인 구인 목록</Text>
                  <Text style={styles.secSub}>
                    {dong.name} {formatRadiusLabel(state.radiusKm)}
                    {state.dongFilter.length > 0 ? ` · ${dongFilterLabel}` : ''} · {items.length}건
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
                  <BrandFoot />
                </View>
              )}
            </>
          ) : (
            <>
              <ProcessBar value={state.process} onChange={setProcess} onExpandedChange={setProcessOpen} />

              {/* 구직 정렬 — 추천순(기본) · 신뢰도 순 · 경력 순 · 날짜 순 (한 줄 가로 스크롤) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.filterScroll}
                contentContainerStyle={styles.filterRow}
                keyboardShouldPersistTaps="handled">
                {state.dongFilter.length > 0 ? (
                  <FilterChip
                    label={`동네: ${dongFilterLabel}`}
                    icon="location-outline"
                    active
                    onPress={() => setDongFilter([])}
                    compact
                  />
                ) : null}
                {SEEKER_SORTS.map((s) => (
                  <FilterChip
                    key={s.key}
                    label={s.key}
                    icon={s.icon}
                    active={seekerSort === s.key}
                    onPress={() => setSeekerSort(s.key)}
                    compact
                  />
                ))}
              </ScrollView>

              <View style={{ gap: 12 }}>
                <View style={styles.secHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.secTitle}>구직하는 작업자</Text>
                    <Text style={styles.secSub}>
                      내 주변 구직글 {seekerItems.length}명 · {seekerSort}
                    </Text>
                  </View>
                  {hasSeekerFilter ? (
                    <PressableScale onPress={resetSeekerFilters} hitSlop={8} accessibilityRole="button" accessibilityLabel="필터 초기화">
                      <Text style={styles.reset}>필터 초기화</Text>
                    </PressableScale>
                  ) : null}
                </View>
                {seekerItems.length === 0 ? (
                  <View style={styles.empty}>
                    <Ionicons name="search-outline" size={30} color={colors.ink4} />
                    <Text style={styles.emptyTitle}>조건에 맞는 구직글이 없어요</Text>
                    <Text style={styles.emptyText}>다른 공정을 골라 다시 찾아보세요.</Text>
                  </View>
                ) : null}
                {seekerItems.map((p) => (
                  <SeekerCard key={p.id} post={p} />
                ))}
                <BrandFoot />
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>

      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />

      {/* 고정 상단 헤더 — 홈처럼 LAIM 워드마크·호흡 점 + 알림 종·마이 아이콘 (스크롤해도 제자리) */}
      <TabTopHeader topInset={insets.top} backdrop />

      {/* 우하단 구인 등록 플로팅 버튼 — 커뮤니티 글쓰기 버튼과 같은 모양·같은 자리 (도크 바로 위) */}
      <PressableScale
        onPress={() => (mode === 'live' ? router.push('/register' as never) : setLoginOpen(true))}
        haptic="medium"
        style={[styles.writeBtn, { bottom: tabFabBottom(insets.bottom) }]}
        accessibilityRole="button"
        accessibilityLabel="구인 등록">
        <Ionicons name="create-outline" size={24} color={colors.onLime} />
      </PressableScale>

      <LoginSheet
        visible={loginOpen}
        aboveDock
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home' as never);
        }}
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
  writeBtn: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    zIndex: 5,
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.lime,
    ...shadow,
    shadowColor: colors.lime,
    shadowOpacity: 0.45,
    shadowRadius: 16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingBottom: 4,
    backgroundColor: colors.bg,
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
    marginLeft: 2,
  },
  locName: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    color: colors.ink2,
    letterSpacing: -0.3,
  },
  boardTabs: {
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  boardTab: {
    minHeight: 38,
    paddingHorizontal: 0,
  },
  boardTabText: {
    fontSize: 16,
    lineHeight: 21,
    color: colors.ink2,
    fontWeight: '700',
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
    borderColor: colors.cardBorder,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    ...type.body,
    color: colors.ink,
    paddingVertical: 10,
    fontSize: 15,
  },
  filterScroll: {
    marginTop: 14,
    marginHorizontal: -16,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 16,
    paddingRight: 20,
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
  empty: {
    alignItems: 'center',
    paddingVertical: 34,
    paddingHorizontal: 18,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder2,
    backgroundColor: colors.boxBg,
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
    borderColor: colors.cardBorder2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyResetText: {
    ...type.chip,
    fontSize: 14.5,
    color: colors.ink,
  },
}));
