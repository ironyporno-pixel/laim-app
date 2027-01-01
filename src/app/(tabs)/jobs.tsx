import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import { BrandFoot } from '@/components/BrandFoot';
import { FilterChip, PrimaryButton } from '@/components/Buttons';
import { JobCard } from '@/components/JobCard';
import { JobDetailSheet } from '@/components/JobDetailSheet';
import { LocationSheet } from '@/components/LocationSheet';
import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { ProcessBar } from '@/components/ProcessBar';
import { ProcessGlow } from '@/components/ProcessGlow';
import { SeekerCard } from '@/components/SeekerCard';
import { SeekerDetailSheet } from '@/components/SeekerDetailSheet';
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
import { colors, getThemeSkin, radius, type, themedStyles } from '@/theme/tokens';

const SEEKER_SORTS: { key: SeekerSortMode; icon: 'sparkles-outline' | 'speedometer-outline' | 'briefcase-outline' | 'calendar-outline' }[] = [
  { key: '추천순', icon: 'sparkles-outline' },
  { key: '신뢰도 순', icon: 'speedometer-outline' },
  { key: '경력 순', icon: 'briefcase-outline' },
  { key: '날짜 순', icon: 'calendar-outline' },
];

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
  const items = useMemo(() => filteredJobItems(state), [state]);
  // 내가 신고한 구직글은 내 화면에서만 바로 숨긴다 (관리자가 기각하면 다시 보인다)
  const seekerItems = useMemo(
    () => sortedSeekerPosts(state, seekerSort).filter((p) => !isReportedHidden(myReports, 'seeker', p.id)),
    [state, seekerSort, myReports],
  );

  // 필터가 실제로 걸렸을 때만 '필터 초기화'를 보여 준다 (공정 · 급구만 · 날짜 · 검색어 · 역할)
  // 정렬만 바꾼 상태는 필터가 아니다 (2027-01-01 12:30 대표님 — '필터 초기화'가 늘 보이던 것 수정)
  const hasFilter =
    state.process !== '전체' ||
    state.role !== '전체' ||
    state.urgentOnly ||
    state.dongFilter.length > 0 ||
    state.dateFilter !== '전체' ||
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

  // 구직은 공정 · 동네 · 검색어가 걸렸을 때만 필터 초기화를 보여 준다 (정렬만 바꾼 상태는 필터가 아니다)
  const hasSeekerFilter =
    state.process !== '전체' ||
    state.dongFilter.length > 0 ||
    state.query.trim().length > 0;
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
          {/* 상단 바 — 왼쪽 유리 세그먼트(구인 | 구직) · 오른쪽 유리 검색 버튼.
              내 공고 버튼은 뺐다 (2027-01-01 대표님 — 진입은 다른 곳에 그대로). */}
          <View style={styles.topBar}>
            <View style={styles.boardSeg}>
              {/* 유리 결(위→아래 은은한 광택) */}
              <LinearGradient
                pointerEvents="none"
                colors={['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.015)', 'rgba(255,255,255,0)']}
                locations={[0, 0.45, 1]}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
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
                    <Text style={[styles.boardSegText, active && styles.boardSegTextOn]} numberOfLines={1}>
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
              style={styles.searchGlass}
              accessibilityRole="button"
              accessibilityLabel={searchOpen ? '검색 닫기' : '검색'}>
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
                    glass
                  />
                ) : null}
                <FilterChip
                  label="추천순"
                  icon="sparkles-outline"
                  active={state.sortMode === '추천순'}
                  onPress={() => setSortMode('추천순')}
                  compact
                  glass
                />
                <FilterChip
                  label="가까운 순"
                  icon="navigate-outline"
                  active={state.sortMode === '가까운 순'}
                  onPress={() => setSortMode('가까운 순')}
                  compact
                  glass
                />
                <FilterChip
                  label="날짜 순"
                  icon="calendar-outline"
                  active={state.sortMode === '날짜 순'}
                  onPress={() => setSortMode('날짜 순')}
                  compact
                  glass
                />
                <FilterChip
                  label="급구만"
                  icon="alert-circle-outline"
                  active={state.urgentOnly}
                  onPress={() => setUrgentOnly(!state.urgentOnly)}
                  compact
                  glass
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
                    glass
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
                    glass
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
                      <SeekerCard post={p} compact onPress={() => setSheetSeekerId(p.id)} />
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
  const boardGlass = light
    ? { bg: 'rgba(255,255,255,0.90)', border: 'rgba(60,48,28,0.12)' }
    : { bg: 'rgba(9,15,12,0.80)', border: 'rgba(200,255,62,0.20)' };
  return StyleSheet.create({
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
  });
});
