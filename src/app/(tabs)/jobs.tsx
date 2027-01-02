import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import { AuroraBackground } from '@/components/AuroraBackground';
import { BrandFoot } from '@/components/BrandFoot';
import { PrimaryButton } from '@/components/Buttons';
import { JobCard } from '@/components/JobCard';
import { JobDetailSheet } from '@/components/JobDetailSheet';
import { JobsFilterSheet, filterPillLabel } from '@/components/JobsFilterSheet';
import { LightGlassFill } from '@/components/LightGlass';
import { LocationSheet } from '@/components/LocationSheet';
import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { ProcessBar } from '@/components/ProcessBar';
import { ProcessGlow } from '@/components/ProcessGlow';
import { SeekerCard } from '@/components/SeekerCard';
import { SeekerDetailSheet } from '@/components/SeekerDetailSheet';
import { TabTopHeader, tabTopHeaderContentPadTop } from '@/components/TabTopHeader';
import {
  DEFAULT_JOB_FILTERS,
  DEFAULT_JOB_SORT,
  DEFAULT_SEEKER_FILTERS,
  DEFAULT_SEEKER_SORT,
  activeJobFilterCount,
  activeSeekerFilterCount,
  filterJobsByDetails,
  filterSeekersByDetails,
  type JobDetailFilters,
  type JobSortMode,
  type SeekerDetailFilters,
  type SeekerSortMode,
} from '@/domain/jobFilters';
import type { PayType, RoleFilter } from '@/domain/types';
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
} from '@/store/AppStore';
import { isReportedHidden } from '@/domain/reports';
import { colors, getThemeSkin, isLightSkin, radius, type, themedStyles, useThemeVersion } from '@/theme/tokens';

/** 상단 왼쪽 유리 세그먼트 — 구인 | 구직 (2027-01-01 대표님, 글씨만 띄운 탭 대신 유리 캡슐 안 세그먼트) */
const BOARD_TABS: { key: 'jobs' | 'seekers'; label: string; a11y: string }[] = [
  { key: 'jobs', label: '구인', a11y: '구인 탭' },
  { key: 'seekers', label: '구직', a11y: '구직 탭' },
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
  // 2027-01-02 C안 — 라이트(white-lime)에서는 부제·시간·메타·역할 칩을 덜어 낸 3줄 카드로 (다크는 그대로)
  const themeVersion = useThemeVersion();
  const light = isLightSkin(themeVersion);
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
    toggleSeekerFavorite,
  } = useApp();

  const [board, setBoard] = useState<'jobs' | 'seekers'>(params.board === 'seekers' ? 'seekers' : 'jobs');
  const [seekerSort, setSeekerSort] = useState<SeekerSortMode>(DEFAULT_SEEKER_SORT);
  /** 구인 상세 필터 중 스토어에 없는 급여 형태 — 화면이 들고 있다 (역할·급구·날짜는 스토어 필터를 그대로 쓴다) */
  const [jobPayTypes, setJobPayTypes] = useState<PayType[]>([]);
  /** 구직 상세 필터 — 적용된 값 (역할 · 경력 최소 · 신뢰도 최소 · 평판 최소) */
  const [seekerRole, setSeekerRole] = useState<RoleFilter>('전체');
  const [seekerCareerMin, setSeekerCareerMin] = useState(0);
  const [seekerTempMin, setSeekerTempMin] = useState(0);
  const [seekerTagsMin, setSeekerTagsMin] = useState(0);
  /** 정렬/필터 시트 — 시트 안에서 고르는 초안(적용하기 전까지 실제 목록은 그대로) */
  const [filterOpen, setFilterOpen] = useState(false);
  const [draftJobSort, setDraftJobSort] = useState<JobSortMode>(DEFAULT_JOB_SORT);
  const [draftJobFilters, setDraftJobFilters] = useState<JobDetailFilters>(DEFAULT_JOB_FILTERS);
  const [draftSeekerSort, setDraftSeekerSort] = useState<SeekerSortMode>(DEFAULT_SEEKER_SORT);
  const [draftSeekerFilters, setDraftSeekerFilters] = useState<SeekerDetailFilters>(DEFAULT_SEEKER_FILTERS);
  const [locOpen, setLocOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // 공정 '전체'를 누르면 캡슐 아래로 격자가 펼쳐지는 상태 — 화면이 소유한다(바깥 탭으로 닫는 배경을 이 화면에 그린다)
  const [processOpen, setProcessOpen] = useState(false);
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
  /** 지금 목록에 적용된 구인 상세 필터 — 역할·급구·날짜는 스토어(state) 값, 급여 형태는 화면 값 */
  const appliedJobFilters = useMemo<JobDetailFilters>(
    () => ({
      role: state.role,
      payTypes: jobPayTypes,
      urgentOnly: state.urgentOnly,
      dateFilter: state.dateFilter,
    }),
    [state.role, state.urgentOnly, state.dateFilter, jobPayTypes],
  );
  /** 지금 목록에 적용된 구직 상세 필터 */
  const appliedSeekerFilters = useMemo<SeekerDetailFilters>(
    () => ({
      role: seekerRole,
      careerMin: seekerCareerMin,
      minTemp: seekerTempMin,
      minTags: seekerTagsMin,
    }),
    [seekerRole, seekerCareerMin, seekerTempMin, seekerTagsMin],
  );
  const items = useMemo(
    () => filterJobsByDetails(filteredJobItems(state), appliedJobFilters),
    [state, appliedJobFilters],
  );
  // 내가 신고한 구직글은 내 화면에서만 바로 숨긴다 (관리자가 기각하면 다시 보인다)
  const seekerItems = useMemo(
    () =>
      filterSeekersByDetails(
        sortedSeekerPosts(state, seekerSort).filter((p) => !isReportedHidden(myReports, 'seeker', p.id)),
        appliedSeekerFilters,
      ),
    [state, seekerSort, myReports, appliedSeekerFilters],
  );
  /** 알약 버튼·배지에 쓰는 상세 필터 개수 (정렬은 안 센다) */
  const jobFilterCount = activeJobFilterCount(appliedJobFilters);
  const seekerFilterCount = activeSeekerFilterCount(appliedSeekerFilters);

  // 필터가 실제로 걸렸을 때만 '필터 초기화'를 보여 준다 (공정 · 급구만 · 날짜 · 검색어 · 역할 · 급여 형태)
  // 정렬만 바꾼 상태는 필터가 아니다 (2027-01-01 12:30 대표님 — '필터 초기화'가 늘 보이던 것 수정)
  const hasFilter =
    state.process !== '전체' ||
    state.role !== '전체' ||
    state.urgentOnly ||
    state.dongFilter.length > 0 ||
    state.dateFilter !== '전체' ||
    jobPayTypes.length > 0 ||
    state.query.trim().length > 0;

  const resetFilters = () => {
    setProcess('전체');
    setRole('전체');
    setUrgentOnly(false);
    setDongFilter([]);
    setDateFilter('전체');
    setSortMode(DEFAULT_JOB_SORT);
    setJobPayTypes([]);
    setQuery('');
  };

  // 구직은 공정 · 동네 · 검색어 · 상세 필터(역할·경력·신뢰도·평판)가 걸렸을 때만 필터 초기화를 보여 준다
  // (정렬만 바꾼 상태는 필터가 아니다)
  const hasSeekerFilter =
    state.process !== '전체' ||
    state.dongFilter.length > 0 ||
    state.query.trim().length > 0 ||
    seekerRole !== '전체' ||
    seekerCareerMin > 0 ||
    seekerTempMin > 0 ||
    seekerTagsMin > 0;
  const resetSeekerFilters = () => {
    setProcess('전체');
    setDongFilter([]);
    setQuery('');
    setSeekerSort(DEFAULT_SEEKER_SORT);
    setSeekerRole('전체');
    setSeekerCareerMin(0);
    setSeekerTempMin(0);
    setSeekerTagsMin(0);
  };
  const dongFilterLabel = state.dongFilter.join(' · ');

  /** 시트 열기 — 지금 적용된 값과 정렬을 그대로 초안으로 복사한다 */
  const openFilterSheet = () => {
    if (board === 'jobs') {
      setDraftJobSort(state.sortMode);
      setDraftJobFilters(appliedJobFilters);
    } else {
      setDraftSeekerSort(seekerSort);
      setDraftSeekerFilters(appliedSeekerFilters);
    }
    setFilterOpen(true);
  };
  const closeFilterSheet = () => setFilterOpen(false);
  /** 시트 초기화 — 초안을 기본값으로 되돌린다 (목록 반영은 '적용하기'로) */
  const resetFilterDraft = () => {
    if (board === 'jobs') {
      setDraftJobSort(DEFAULT_JOB_SORT);
      setDraftJobFilters(DEFAULT_JOB_FILTERS);
    } else {
      setDraftSeekerSort(DEFAULT_SEEKER_SORT);
      setDraftSeekerFilters(DEFAULT_SEEKER_FILTERS);
    }
  };
  /** 시트의 초안을 실제 목록에 반영하고 닫는다 */
  const applyFilterDraft = () => {
    if (board === 'jobs') {
      setSortMode(draftJobSort);
      setRole(draftJobFilters.role);
      setUrgentOnly(draftJobFilters.urgentOnly);
      setDateFilter(draftJobFilters.dateFilter);
      setJobPayTypes(draftJobFilters.payTypes);
    } else {
      setSeekerSort(draftSeekerSort);
      setSeekerRole(draftSeekerFilters.role);
      setSeekerCareerMin(draftSeekerFilters.careerMin);
      setSeekerTempMin(draftSeekerFilters.minTemp);
      setSeekerTagsMin(draftSeekerFilters.minTags);
    }
    setFilterOpen(false);
  };
  /** 시트 안에서 고르는 동안의 실시간 매칭 건수 — 구인 */
  const countJobMatches = (draftSort: JobSortMode, f: JobDetailFilters): number => {
    const preview = {
      ...state,
      sortMode: draftSort,
      role: f.role,
      urgentOnly: f.urgentOnly,
      dateFilter: f.dateFilter,
    };
    return filterJobsByDetails(filteredJobItems(preview), f).length;
  };
  /** 시트 안에서 고르는 동안의 실시간 매칭 건수 — 구직 */
  const countSeekerMatches = (draftSort: SeekerSortMode, f: SeekerDetailFilters): number =>
    filterSeekersByDetails(
      sortedSeekerPosts(state, draftSort).filter((p) => !isReportedHidden(myReports, 'seeker', p.id)),
      f,
    ).length;

  return (
    <View style={[styles.root, layout.navWidth > 0 && { paddingLeft: layout.navWidth }]}>
      <AuroraBackground />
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
          {/* 상단 바 — 왼쪽 유리 세그먼트(구인 | 구직) · 오른쪽 유리 검색 버튼.
              내 공고 버튼은 뺐다 (2027-01-01 대표님 — 진입은 다른 곳에 그대로). */}
          <View style={styles.topBar}>
            <View style={[styles.boardSeg, light && styles.boardSegLight]}>
              {/* C안 — 라이트는 진한 유리(.66→.50) + 1px 흰 테두리(.80) (LightGlassFill 이 유리 바탕) */}
              {light ? <LightGlassFill pill radius={20} /> : null}
              {/* 유리 결(위→아래 은은한 광택) */}
              {light ? null : (
                <LinearGradient
                  pointerEvents="none"
                  colors={['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.015)', 'rgba(255,255,255,0)']}
                  locations={[0, 0.45, 1]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
              )}
              {BOARD_TABS.map((t) => {
                const active = board === t.key;
                return (
                  <PressableScale
                    key={t.key}
                    onPress={() => setBoard(t.key)}
                    haptic="selection"
                    pressedScale={0.96}
                    style={[styles.boardSegBtn, active && styles.boardSegBtnOn]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={t.a11y}>
                    {active ? (
                      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.boardSegGlow]}>
                        <ProcessGlow size={40} />
                      </View>
                    ) : null}
                    <Text style={[styles.boardSegText, active && styles.boardSegTextOn, active && light && styles.boardSegTextOnL]} numberOfLines={1}>
                      {t.label}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
            <View style={{ flex: 1 }} />
            <PressableScale
              onPress={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setQuery('');
              }}
              haptic="selection"
              style={[styles.searchGlass, light && styles.searchGlassLight]}
              accessibilityRole="button"
              accessibilityLabel={searchOpen ? '검색 닫기' : '검색'}>
              {light ? <LightGlassFill pill radius={21} /> : null}
              <Ionicons name={searchOpen ? 'close' : 'search'} size={19} color={colors.ink} />
            </PressableScale>
          </View>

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
            expanded={processOpen}
            onExpandedChange={setProcessOpen}
          />

          {board === 'jobs' ? (
            <>
              {/* 섹션 제목 뒤 장식 없음 — 배경 빛줄기는 대표님 지시(2026-12-31)로 뺐다 */}
              <View style={styles.jobsBody}>
              {/* 섹션 헤드 — 오른쪽에 정렬/필터 유리 알약 하나 (가로 정렬 칩 줄은 시트 안으로 옮겼다) */}
              <View style={styles.secHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.secTitle}>지금 진행 중인 구인 목록</Text>
                  <View style={styles.secSubRow}>
                    {/* C안 — 라이트에서는 부제("잠실동 반경 5km · 119건")를 덜어 낸다 (다크는 그대로) */}
                    {light ? null : (
                      <Text style={styles.secSub}>
                        {dong.name} {formatRadiusLabel(state.radiusKm)}
                        {state.dongFilter.length > 0 ? ` · ${dongFilterLabel}` : ''} · {items.length}건
                      </Text>
                    )}
                    {hasFilter ? (
                      <PressableScale onPress={resetFilters} hitSlop={8} accessibilityRole="button" accessibilityLabel="필터 초기화">
                        <Text style={styles.reset}>필터 초기화</Text>
                      </PressableScale>
                    ) : null}
                  </View>
                </View>
                <PressableScale
                  onPress={openFilterSheet}
                  haptic="selection"
                  pressedScale={0.96}
                  style={styles.filterPill}
                  accessibilityRole="button"
                  accessibilityLabel={`정렬·필터 열기, 지금 ${filterPillLabel(state.sortMode, jobFilterCount)}`}>
                  {light ? <LightGlassFill pill radius={17} /> : null}
                  <LinearGradient
                    pointerEvents="none"
                    colors={light ? ['rgba(255,255,255,0)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)'] : ['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0)']}
                    locations={[0, 0.5, 1]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                  {jobFilterCount > 0 ? <View style={styles.filterDot} /> : null}
                  <Text style={styles.filterPillText} numberOfLines={1}>
                    {filterPillLabel(state.sortMode, jobFilterCount)}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color={colors.limeInk} />
                </PressableScale>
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
              <View style={[styles.jobsBody, { gap: 12 }]}>
                <View style={styles.secHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.secTitle}>구직하는 작업자</Text>
                    <View style={styles.secSubRow}>
                      {light ? null : (
                        <Text style={styles.secSub}>
                          내 주변 구직글 {seekerItems.length}명 · {seekerSort}
                        </Text>
                      )}
                      {hasSeekerFilter ? (
                        <PressableScale onPress={resetSeekerFilters} hitSlop={8} accessibilityRole="button" accessibilityLabel="필터 초기화">
                          <Text style={styles.reset}>필터 초기화</Text>
                        </PressableScale>
                      ) : null}
                    </View>
                  </View>
                  <PressableScale
                    onPress={openFilterSheet}
                    haptic="selection"
                    pressedScale={0.96}
                    style={styles.filterPill}
                    accessibilityRole="button"
                    accessibilityLabel={`정렬·필터 열기, 지금 ${filterPillLabel(seekerSort, seekerFilterCount)}`}>
                    {light ? <LightGlassFill pill radius={17} /> : null}
                    <LinearGradient
                      pointerEvents="none"
                      colors={light ? ['rgba(255,255,255,0)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)'] : ['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0)']}
                      locations={[0, 0.5, 1]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 0, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    {seekerFilterCount > 0 ? <View style={styles.filterDot} /> : null}
                    <Text style={styles.filterPillText} numberOfLines={1}>
                      {filterPillLabel(seekerSort, seekerFilterCount)}
                    </Text>
                    <Ionicons name="chevron-down" size={14} color={colors.limeInk} />
                  </PressableScale>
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
                      <SeekerCard
                        post={p}
                        compact
                        favorite={state.seekerFavorites.includes(p.id)}
                        onToggleFavorite={() => toggleSeekerFavorite(p.id)}
                        onPress={() => setSheetSeekerId(p.id)}
                      />
                    </View>
                  ))}
                </View>
                <View style={styles.footWrap}>
                  <BrandFoot />
                </View>
              </View>
            </>
          )}

          {/* 공정 격자가 펼쳐진 동안 — 바깥 아무 곳이나 누르면 닫힌다 (공정 바는 zIndex 10 으로 이 위에 선다) */}
          {processOpen ? (
            <Pressable
              style={styles.panelBackdrop}
              onPress={() => setProcessOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="공정 선택 닫기"
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>

      {/* 빈 목록의 '위치 · 반경 바꾸기' 버튼이 여는 위치 시트 (헤더 칩은 TabTopHeader 안에 자기 시트를 따로 가진다) */}
      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />

      {/* 정렬 · 상세 필터 통합 유리 시트 — 보드별 초안(적용 전까지 목록은 그대로), 고를 때마다 건수 미리보기 */}
      {board === 'jobs' ? (
        <JobsFilterSheet
          visible={filterOpen}
          onClose={closeFilterSheet}
          board="jobs"
          sort={draftJobSort}
          filters={draftJobFilters}
          onChangeSort={setDraftJobSort}
          onChangeFilters={setDraftJobFilters}
          matchCount={countJobMatches(draftJobSort, draftJobFilters)}
          onReset={resetFilterDraft}
          onApply={applyFilterDraft}
        />
      ) : (
        <JobsFilterSheet
          visible={filterOpen}
          onClose={closeFilterSheet}
          board="seekers"
          sort={draftSeekerSort}
          filters={draftSeekerFilters}
          onChangeSort={setDraftSeekerSort}
          onChangeFilters={setDraftSeekerFilters}
          matchCount={countSeekerMatches(draftSeekerSort, draftSeekerFilters)}
          onReset={resetFilterDraft}
          onApply={applyFilterDraft}
        />
      )}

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

const styles = themedStyles(() => {
  /** 화이트 라임은 밝은 프로스티드 유리, 나머지는 짙은 다크 유리 — 상단 세그먼트·검색 버튼이 같은 톤 */
  const light = getThemeSkin() === 'white-lime';
  // 2027-01-02 C안 — 라이트는 진한 유리(.66→.50). 바탕은 LightGlassFill 이 그리고 여기서는 테두리만 맡는다
  const boardGlass = light
    ? { bg: 'transparent', border: 'rgba(255,255,255,0.80)' }
    : { bg: 'rgba(9,15,12,0.80)', border: 'rgba(200,255,62,0.20)' };
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.screen },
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
  /** 상단 한 줄 — 2027-01-01: 왼쪽 유리 세그먼트(구인 | 구직) · 오른쪽 유리 검색 버튼 (내 공고 버튼은 뺐다) */
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 42,
    marginBottom: 2,
  },
  brandKo: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '900',
    color: colors.limeInk,
    letterSpacing: -0.8,
  },
  /** 구인 | 구직 — 하나의 유리 캡슐 세그먼트 (흐린 유리 바탕 + 1px 얇은 림, 과한 네온 없음) */
  boardSeg: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: 3,
    borderRadius: radius.pill,
    backgroundColor: boardGlass.bg,
    borderWidth: 1,
    borderColor: boardGlass.border,
    overflow: 'hidden',
  },
  /** C안 알약 유리 — 쿨톤 그림자 0 6px 18px rgba(60,80,100,.11) */
  boardSegLight: {
    boxShadow: '0px 6px 18px rgba(60,80,100,0.11), 0px 1px 3px rgba(60,80,100,0.06)',
  },
  boardSegBtn: {
    height: 34,
    paddingHorizontal: 15,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 고른 쪽 — 라임을 확실히 채운 알약 (2027-01-01 04:38 "흰색이라 켜졌는지 안 켜졌는지 구분이 별로") */
  boardSegBtnOn: {
    backgroundColor: colors.lime,
  },
  /** 고른 쪽 뒤에서 퍼지는 동그란 라임 빛 */
  boardSegGlow: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  boardSegText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: colors.ink4,
  },
  boardSegTextOn: {
    color: colors.onLime,
    fontWeight: '800',
  },
  boardSegTextOnL: {
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  /** 같은 유리 톤의 원형 검색 버튼 — 상단 오른쪽이 비어 보이지 않게 */
  searchGlass: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: boardGlass.bg,
    borderWidth: 1,
    borderColor: boardGlass.border,
    overflow: 'hidden',
  },
  searchGlassLight: {
    boxShadow: '0px 6px 18px rgba(60,80,100,0.11), 0px 1px 3px rgba(60,80,100,0.06)',
  },
  /** 펼친 공정 격자 바깥을 누르면 닫히는 투명 배경 — 공정 바(zIndex 10) 아래에 깔린다 */
  panelBackdrop: {
    position: 'absolute',
    left: -24,
    right: -24,
    top: 0,
    bottom: 0,
    zIndex: 5,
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
  secHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 20,
    marginBottom: 12,
  },
  /** 섹션 헤드 오른쪽 정렬/필터 유리 알약 — 현재 정렬 이름(+ 필터 개수)만 보여 준다 */
  /** C안 — 라이트에서는 가까운 순 같은 정렬 알약도 흰 유리(.66→.50, LightGlassFill) + 흰 테두리(.80) */
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 34,
    paddingLeft: 11,
    paddingRight: 8,
    borderRadius: radius.pill,
    backgroundColor: light ? 'transparent' : colors.surface,
    borderWidth: 1,
    borderColor: light ? 'rgba(255,255,255,0.80)' : colors.line2,
    overflow: 'hidden',
    ...(light
      ? { boxShadow: '0px 6px 18px rgba(60,80,100,0.11), 0px 1px 3px rgba(60,80,100,0.06)' as const }
      : null),
  },
  filterPillText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: light ? '600' : '700',
    letterSpacing: -0.2,
    color: light ? colors.ink2 : colors.ink,
  },
  /** 필터가 걸렸을 때 정렬 이름 앞의 라임 점 */
  filterDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.limeInk,
  },
  secTitle: {
    ...type.header,
    fontSize: light ? 21 : 20,
  },
  secSub: {
    ...type.sub,
    marginTop: 3,
  },
  /** 제목 아래 줄 — 부제 왼쪽 · '필터 초기화' 오른쪽 (제목 줄 오른쪽은 정렬/필터 알약 몫이라 제목이 줄바꿈되지 않게) */
  secSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 8,
  },
  reset: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.limeInk,
    paddingBottom: 2,
  },
  list: {
    gap: light ? 14 : 10,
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
  });
});
