import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFoot } from '@/components/BrandFoot';
import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { JobCard } from '@/components/JobCard';
import { JobDetailSheet } from '@/components/JobDetailSheet';
import { LocationSheet } from '@/components/LocationSheet';
import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { ProcessBar } from '@/components/ProcessBar';
import { SeekerCard } from '@/components/SeekerCard';
import { SeekerDetailSheet } from '@/components/SeekerDetailSheet';
import { SlidingTabs } from '@/components/SlidingTabs';
import { TabTopHeader, tabTopHeaderContentPadTop } from '@/components/TabTopHeader';
import { formatRadiusLabel } from '@/domain/format';
import { gridItemWidth } from '@/domain/layout';
import { useLayout } from '@/hooks/useLayout';
import { tabFabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import { reportDockScroll } from '@/store/DockScrollStore';
import { setJobsBoard } from '@/store/JobsBoardStore';
import {
  filteredJobItems,
  getDong,
  sortedSeekerPosts,
  useApp,
  type SeekerSortMode,
} from '@/store/AppStore';
import { isReportedHidden } from '@/domain/reports';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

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
  const layout = useLayout();
  /** 2열 이상(폴드 펼침·태블릿)이면 목록을 그리드로 — 휴대폰은 지금 그대로 한 줄 목록 */
  const grid = layout.columns > 1;
  const cardW = gridItemWidth(layout, 12);
  const params = useLocalSearchParams<{ board?: string; t?: string; search?: string }>();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const {
    state,
    mode,
    myReports,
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
  /** 목록에서 누른 공고·구직글 — 페이지로 넘어가지 않고 아래에서 올라오는 시트로 보여 준다 (2026-12-31) */
  const [sheetJobId, setSheetJobId] = useState<string | null>(null);
  const [sheetSeekerId, setSheetSeekerId] = useState<string | null>(null);

  // 시트에서 공개 프로필·지원자·채팅·수정 화면으로 넘어갈 때: 시트를 먼저 내린 뒤 화면을 넘긴다
  const navigateFromSheet = useCallback(
    (route: string) => {
      setSheetJobId(null);
      setSheetSeekerId(null);
      setTimeout(() => router.push(route as never), 240);
    },
    [router],
  );

  // 홈 '더보기' → /jobs?board=jobs|seekers 로 들어오면 그 보드로 연다 (t 는 같은 값으로 다시 눌러도 반영되게 하는 nonce)
  useEffect(() => {
    if (params.board === 'jobs' || params.board === 'seekers') setBoard(params.board);
  }, [params.board, params.t]);

  // 오브 메뉴 맨 위 검색 바 → /jobs?board=jobs&search=1 로 들어오면 구인 보드의 실제 검색줄을 연다
  useEffect(() => {
    if (params.search !== '1') return;
    setBoard('jobs');
    setSearchOpen(true);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [params.search, params.t]);

  // 보드를 바꾸면 펼쳐 둔 공정 패널은 닫는다
  useEffect(() => {
    setProcessOpen(false);
  }, [board]);

  // 하단 도크 위 글쓰기 FAB(WriteFab)가 이 보드에 따라 구인(/register) · 구직(/seeker)으로 가도록 알린다
  useEffect(() => {
    setJobsBoard(board);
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
  // 내가 신고한 구직글은 내 화면에서만 바로 숨긴다 (관리자가 기각하면 다시 보인다)
  const seekerItems = useMemo(
    () => sortedSeekerPosts(state, seekerSort).filter((p) => !isReportedHidden(myReports, 'seeker', p.id)),
    [state, seekerSort, myReports],
  );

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
    <View style={[styles.root, layout.navWidth > 0 && { paddingLeft: layout.navWidth }]}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.content,
            {
              width: '100%',
              maxWidth: layout.gridMax,
              alignSelf: 'center',
              paddingHorizontal: layout.gutter,
              paddingTop: tabTopHeaderContentPadTop(6),
              paddingBottom: tabFabScrollPaddingBottom(insets.bottom),
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={(e) => reportDockScroll(e.nativeEvent.contentOffset.y)}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} tintColor={colors.limeInk} />
          }>
          {/* 상단 바 — 검색만 (동네 칩은 고정 헤더의 라임 로고 옆으로 올라갔고, 큰 제목은 고정 헤더 LAIM 으로 대체) */}
          <View style={styles.topBar}>
            <PressableScale
              onPress={() => router.push('/work?seg=posted' as never)}
              style={styles.myJobsBtn}
              haptic="selection"
              accessibilityRole="button"
              accessibilityLabel="내 공고 관리">
              <Ionicons name="briefcase-outline" size={16} color={colors.limeInk} />
              <Text style={styles.myJobsText}>내 공고</Text>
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

          {/* 공정 바 — 1줄 가로 스크롤 + 오른쪽 ▾ 누르면 전체 공정 펼침.
              구인·구직 두 분기 밖에 하나만 두고 board 를 key 로 줘 보드를 바꿀 때마다 새로 마운트한다
              (2026-12-28: 두 분기의 같은 자리 ProcessBar 가 재사용되며 iOS 에서 구직 전환 후 타일이 빈칸으로 보이던 버그) */}
          <ProcessBar
            key={board}
            value={state.process}
            onChange={setProcess}
            onExpandedChange={setProcessOpen}
          />

          {board === 'jobs' ? (
            <>
              {/* 정렬 필터 — 한 줄 가로 스크롤(칩이 두 줄로 밀리지 않게) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={[styles.filterScroll, { marginHorizontal: -layout.gutter }]}
                contentContainerStyle={[styles.filterRow, { paddingLeft: layout.gutter }]}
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

              {/* 섹션 제목 뒤 장식 없음 — 배경 빛줄기는 대표님 지시(2026-12-31)로 뺐다 */}
              <View style={styles.jobsBody}>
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
                <>
                  <View style={grid ? styles.listGrid : styles.list}>
                    {items.map((item) => (
                      <View key={item.job.id} style={grid ? { width: cardW } : undefined}>
                        <JobCard
                          item={item}
                          favorite={state.favorites.includes(item.job.id)}
                          applicationStatus={state.myApplications.find((a) => a.jobId === item.job.id)?.status}
                          onPress={() => setSheetJobId(item.job.id)}
                          onToggleFavorite={() => toggleFavorite(item.job.id)}
                        />
                      </View>
                    ))}
                  </View>
                  {/* 목록이 짧아도 브랜드 문구가 반투명 도크 밑에 겹치지 않게 맨 아래로 밀어 둔다 (IMG_5401) */}
                  <View style={styles.footWrap}>
                    <BrandFoot />
                  </View>
                </>
              )}
              </View>
            </>
          ) : (
            <>
              {/* 구직 정렬 — 추천순(기본) · 신뢰도 순 · 경력 순 · 날짜 순 (한 줄 가로 스크롤) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={[styles.filterScroll, { marginHorizontal: -layout.gutter }]}
                contentContainerStyle={[styles.filterRow, { paddingLeft: layout.gutter }]}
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

              <View style={[styles.jobsBody, { gap: 12 }]}>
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
                <View style={grid ? styles.listGrid : styles.list}>
                  {seekerItems.map((p) => (
                    <View key={p.id} style={grid ? { width: cardW } : undefined}>
                      <SeekerCard post={p} onPress={() => setSheetSeekerId(p.id)} />
                    </View>
                  ))}
                </View>
                <View style={styles.footWrap}>
                  <BrandFoot />
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>

      {/* 빈 목록의 '위치 · 반경 바꾸기' 버튼이 여는 위치 시트 (헤더 칩은 TabTopHeader 안에 자기 시트를 따로 가진다) */}
      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />

      {/* 공고 상세 시트 — 구인 보드에서 공고를 누르면 아래에서 올라온다 (딥링크 /job/[id] 는 그대로) */}
      <JobDetailSheet jobId={sheetJobId} onClose={() => setSheetJobId(null)} onNavigate={navigateFromSheet} />

      {/* 구직글 상세 시트 — 구직 보드에서 작업자 글을 누르면 아래에서 올라온다 (딥링크 /seeker-detail/[id] 는 그대로) */}
      <SeekerDetailSheet
        seekerId={sheetSeekerId}
        onClose={() => setSheetSeekerId(null)}
        onNavigate={navigateFromSheet}
      />

      {/* 고정 상단 헤더 — 홈처럼 LAIM 워드마크·호흡 점 + 동네 칩 + 알림 종·마이 아이콘 (스크롤해도 제자리) */}
      <TabTopHeader topInset={insets.top} backdrop />

      <LoginSheet
        visible={loginOpen}
        aboveDock
        onClose={() => setLoginOpen(false)}
        onDone={(isNew) => {
          setLoginOpen(false);
          router.replace((isNew ? '/profile?from=signup' : '/home') as never);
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
    /** 목록이 짧아도 화면 높이를 채워 브랜드 문구가 도크 위로 올라오게 한다 */
    flexGrow: 1,
  },
  /** 브랜드 문구를 스크롤 내용 맨 아래로 밀어 둔다 — 짧은 목록에서 반투명 도크에 겹치던 문제 해결 */
  footWrap: {
    marginTop: 'auto',
  },
  /** 검색 버튼만 남은 줄 — 버튼 높이(42)에 맞춰 줄을 줄이고 아래 탭 줄과 붙지 않게 여백을 둔다 */
  myJobsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  myJobsText: { ...type.chip, color: colors.limeInk, fontSize: 13.5 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 42,
    marginBottom: 2,
    backgroundColor: colors.bg,
  },
  brandKo: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '900',
    color: colors.limeInk,
    letterSpacing: -0.8,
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
  /** 구인·구직 목록 본문 — 섹션·카드 묶음. 남는 높이를 채워 브랜드 문구를 맨 아래로 밀 수 있게 flexGrow */
  jobsBody: {
    position: 'relative',
    flexGrow: 1,
  },
  /** 폴드 펼침·태블릿 — 2열/3열 카드 그리드 (카드 폭은 화면 폭에서 계산해 넣는다) */
  listGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'stretch',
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
