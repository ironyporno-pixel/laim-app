import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuroraBackground } from '@/components/AuroraBackground';
import { ago } from '@/components/CommunityCard';
import { BrandFoot } from '@/components/BrandFoot';
import { GlassCard } from '@/components/GlassCard';
import { LightGlassFill } from '@/components/LightGlass';
import { LocationSheet } from '@/components/LocationSheet';
import { HeaderRightActions } from '@/components/HeaderRightActions';
import { PressableScale } from '@/components/PressableScale';
import { SpatialHero } from '@/components/SpatialHero';
import { isBlockedAuthor } from '@/domain/blocking';
import { timeAgo } from '@/domain/format';
import { useLayout } from '@/hooks/useLayout';
import { tabFabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import { greetingFontScale, greetingLines, greetingName, homeHeadline, localHourOf } from '@/domain/homeGreeting';
import { reportDockScroll } from '@/store/DockScrollStore';
import {
  walkSplatCardLines,
  walkSplatIsActive,
  walkSplatTimeAgo,
  type WalkSplatResult,
} from '@/domain/walkScan';
import type { CommunityKind, CommunityPost, Job, PayType, SeekerPost } from '@/domain/types';
import { filteredJobItems, getDong, sortedSeekerPosts, useApp } from '@/store/AppStore';
import { isHiringClosed } from '@/domain/jobSort';
import { useWalkSplat } from '@/store/WalkSplatStore';
import { SPATIAL, payManShort } from '@/theme/spatial';
import { colors, getThemeSkin, isLightSkin, themedStyles, useThemeVersion } from '@/theme/tokens';
import { useHomeConfig } from '@/utils/useHomeConfig';
import { useInfoFeed } from '@/utils/useInfoFeed';
/**
 * 2027-01-02 — 라이트 테마(white-lime) 홈: 쿨 라이트 그레이 스튜디오 + 화이트 유리.
 * 다크 스킨(black-lime · laser)은 기존 SPATIAL(옵시디언 + 라임) 그대로 보존한다.
 * `HS` 는 지금 스킨의 팔레트를 읽는 동적 프록시 — 스타일시트는 themedStyles 로 스킨이 바뀌면 다시 만들어진다.
 */
type HomePalette = Record<keyof typeof SPATIAL, string>;
const HOME_LIGHT: HomePalette = {
  ...SPATIAL,
  bg: '#F1F3F5',
  panel: 'rgba(255,255,255,0.46)',
  panelSolid: '#FFFFFF',
  panelSoft: 'rgba(255,255,255,0.42)',
  border: 'rgba(255,255,255,0.72)',
  borderSoft: 'rgba(43,52,60,0.10)',
  borderLime: 'rgba(43,52,60,0.22)',
  // 2027-01-02 C안 — UI 강조는 중성(차콜 #262F37 · 잉크 #2B343C), 라임은 배경 오로라에만
  lime: '#2B343C',
  limeSoft: '#2B343C',
  limeDim: 'rgba(43,52,60,0.06)',
  limeLine: 'rgba(43,52,60,0.28)',
  onLime: '#FFFFFF',
  emerald: '#1F7A4D',
  text: '#2B343C',
  text2: '#4E5963',
  text3: '#57626C',
  text4: '#5A6570',
  danger: '#B3261E',
  dangerDim: 'rgba(179,38,30,0.10)',
  scrim: 'rgba(43,52,60,0.22)',
};
const HS: HomePalette = new Proxy({} as HomePalette, {
  get(_t, prop: PropertyKey) {
    const pal: HomePalette = getThemeSkin() === 'white-lime' ? HOME_LIGHT : (SPATIAL as unknown as HomePalette);
    return pal[prop as keyof typeof SPATIAL];
  },
});
/** 라이트(white-lime)면 light, 아니면 dark — 홈 스타일시트의 색 상수를 스킨에 맞춘다 */
const lt = (light: string, dark: string): string => (getThemeSkin() === 'white-lime' ? light : dark);
/** 강조 채움(버튼·점) — 라이트는 중성 잉크(차콜 #262F37), 다크는 애시드 라임. 라이트에서 라임은 배경 오로라·오브 액체에만 남긴다 */
const limeFill = (): string => (getThemeSkin() === 'white-lime' ? '#262F37' : SPATIAL.lime);


/** 구인구직 한눈에 — 최근 올라온 구인 · 구직을 섞어서 보여 줄 줄 */
type HireRow =
  | { key: string; kind: 'job'; minutesAgo: number; job: Job; distanceKm: number }
  | { key: string; kind: 'seeker'; minutesAgo: number; post: SeekerPost };

type QuickToolId = 'scan' | 'calc' | 'level' | 'ruler';

/** 스캔 카드 썸네일 — 미니 아이소메트릭 룸 (투명 배경) */
const SCAN_THUMB = require('@/assets/home/spatial-thumb.png');

/** 모션은 네이티브 드라이버로 — 웹에서는 JS 드라이버 */
const NATIVE_DRIVER = Platform.OS !== 'web';

const COMMUNITY_KIND_LABEL: Record<CommunityKind, string> = {
  review: '현장톡',
  pay: '단가·일당',
  warn: '주의·미수금',
  sos: '현장 SOS',
  tip: '시공 노하우',
  market: '장터·나눔',
  promo: '팀·업체 홍보',
};

/** 현장 도구 바로가기 — 2×2 카드 (2026-12-28 확정 시안: 아이콘 · 이름 · 한 줄 설명) */
const QUICK_TOOLS: { id: QuickToolId; label: string; sub: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { id: 'scan', label: '3D 스캔', sub: '공간 및 현장 입체 스캔', icon: 'scan-outline' },
  { id: 'calc', label: '물량 계산', sub: '자재·소요량 자동 계산', icon: 'calculator-outline' },
  { id: 'level', label: '레이저 레벨', sub: '수평·수직 정밀 측정', icon: 'git-commit-outline' },
  { id: 'ruler', label: 'AR 줄자', sub: '카메라로 즉시 치수 측정', icon: 'resize-outline' },
];

function jobPayText(payType: PayType, amount: number): string {
  if (payType === '협의') return '협의';
  return payManShort(amount);
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const layout = useLayout();
  const {
    state,
    mode,
    blocked,
    myReports,
    refresh,
  } = useApp();

  useThemeVersion(); // 스킨이 바뀌면 홈(라이트/다크)을 다시 그린다
  const isLight = getThemeSkin() === 'white-lime';
  const [locOpen, setLocOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // 홈 첫 화면 시간대 인사 (2027-01-02) — 기기 로컬 시각 기준 · 1분마다 다시 잰다
  const [greetHour, setGreetHour] = useState(() => localHourOf());
  useEffect(() => {
    const t = setInterval(() => setGreetHour(localHourOf()), 60_000);
    return () => clearInterval(t);
  }, []);
  // 2027-01-02 — 인사는 2줄: 1줄 「{이름} 님,」 · 2줄 시간대 문구. 줄마다 글자 수에 맞춰 글씨 크기를 줄이고(아래) 한 줄 안에 넣는다
  const greetLoggedIn = mode === 'live';
  const greet = greetingLines(greetHour, greetingName(state.me));
  // 2027-01-02 C안 — 라이트 히어로 H1: 34 / 600 / -.032em / 1.24 (다크는 기존 31 · 900 그대로)
  const headlineBase = isLight ? (layout.tablet ? 38 : 34) : layout.tablet ? 36 : 31;
  const headlineLineH = isLight ? (layout.tablet ? 48 : 42) : layout.tablet ? 46 : 38;
  // 스크롤 값(px) — 고정 배경 필름의 딤·상단 헤더 스크롬이 이 값을 따라 움직인다
  const scrollY = useRef(new Animated.Value(0)).current;

  // 홈 모션 설정(관리자 콘솔) — 못 받으면 기본 ON
  const { config, reload: reloadConfig } = useHomeConfig();
  const reduceMotion = useReduceMotion();
  const motion = config.motionEnabled && !reduceMotion;

  // 현장 소식 — 얇은 한 줄(맨 앞 1건)만 보여 주고 탭하면 전체(/info)로
  const { items: infoItems, reload: reloadInfo } = useInfoFeed(1);

  // 내 최근 3D 스캔 — 걸으며 3D 생성 매니저(WalkSplatStore)의 진행 중 잡 · 완성 결과
  const {
    job: splatJob,
    results: splatResults,
    hydrated: splatHydrated,
    openResultViewer,
    openViewer,
  } = useWalkSplat();
  const splatActive = !!splatJob && walkSplatIsActive(splatJob.phase);
  const [splatNow, setSplatNow] = useState(() => Date.now());
  useEffect(() => {
    if (!splatActive) return;
    setSplatNow(Date.now());
    const int = setInterval(() => setSplatNow(Date.now()), 1000);
    return () => clearInterval(int);
  }, [splatActive, splatJob?.id, splatJob?.phase]);

  // 당겨서 새로고침 — 서버 · 현장 정보 · 홈 설정까지 함께
  const onPullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refresh(), reloadInfo(), reloadConfig()]);
    } finally {
      setRefreshing(false);
    }
  }, [refresh, reloadInfo, reloadConfig]);

  // 실서버 모드: 홈에 돌아올 때 다른 사람이 올린 공고 · 구직글을 다시 불러온다
  useFocusEffect(
    useCallback(() => {
      if (mode === 'live') refresh();
    }, [mode, refresh]),
  );

  const dong = getDong(state);

  // 맛보기는 구인구직 탭의 검색 · 필터와 무관하게 항상 보여 준다
  const previewState = useMemo(
    () => ({
      ...state,
      query: '',
      process: '전체' as const,
      role: '전체' as const,
      urgentOnly: false,
      dongFilter: [] as string[],
      dateFilter: '전체' as const,
    }),
    [state],
  );
  // 홈 맛보기 덱은 모집중 공고만 (채용이 끝난 공고는 구인구직 목록 맨 아래에만 보인다)
  const jobItems = useMemo(
    () => filteredJobItems(previewState).filter(({ job }) => !isHiringClosed(job.status)),
    [previewState],
  );
  const seekerItems = useMemo(() => sortedSeekerPosts(previewState, '추천순'), [previewState]);

  // 구인 · 구직을 최신순으로 섞은 목록
  const hireRows = useMemo<HireRow[]>(() => {
    const now = Date.now();
    const jobs: HireRow[] = jobItems.map(({ job, distanceKm }) => ({
      key: `job-${job.id}`,
      kind: 'job',
      minutesAgo: Math.max(0, job.minsAgo),
      job,
      distanceKm,
    }));
    const seekers: HireRow[] = seekerItems.map((post) => ({
      key: `seeker-${post.id}`,
      kind: 'seeker',
      minutesAgo: Math.max(0, (now - post.createdAt) / 60000),
      post,
    }));
    return [...jobs, ...seekers].sort((a, b) => a.minutesAgo - b.minutesAgo);
  }, [jobItems, seekerItems]);

  // 실전 덱 '오늘 구인구직' 3줄 — 급구를 먼저, 그다음 최신순
  const deckRows = useMemo<HireRow[]>(() => {
    const urgent = hireRows.filter((r) => r.kind === 'job' && r.job.urgent);
    const rest = hireRows.filter((r) => !(r.kind === 'job' && r.job.urgent));
    return [...urgent, ...rest].slice(0, 3);
  }, [hireRows]);

  // 최고 일당 — 일당 · 팀 공고 기준 (도급 · 협의 제외)
  const maxDailyPay = useMemo(() => {
    let max = 0;
    for (const { job } of jobItems) {
      if (job.payType !== '일당' && job.payType !== '팀') continue;
      if (job.payAmount > max) max = job.payAmount;
    }
    return max > 0 ? max : null;
  }, [jobItems]);

  const subline = useMemo(() => {
    const parts = [`실시간 구인 ${jobItems.length}`, `구직 ${seekerItems.length}`];
    if (maxDailyPay) parts.push(`최고 일당 ${payManShort(maxDailyPay)}`);
    return parts.join(' · ');
  }, [jobItems.length, seekerItems.length, maxDailyPay]);

  // 커뮤니티 — 종류를 가리지 않고 최신 글 순으로 (맨 아래 가볍게 2건)
  const latestPosts = useMemo(() => {
    const reported = new Set(
      myReports.filter((r) => r.targetType === 'community' && r.status !== '기각').map((r) => r.targetId ?? ''),
    );
    return state.community
      .filter((p) => !isBlockedAuthor(blocked, p) && !reported.has(p.id))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [state.community, blocked, myReports]);

  const goJobs = (board: 'jobs' | 'seekers') => {
    router.navigate({ pathname: '/(tabs)/jobs', params: { board, t: String(Date.now()) } } as never);
  };
  const goCommunity = (tab?: CommunityKind) => {
    if (tab) {
      router.navigate({ pathname: '/(tabs)/community', params: { tab, t: String(Date.now()) } } as never);
    } else {
      router.navigate({ pathname: '/(tabs)/community' } as never);
    }
  };
  const goTools = (tool?: string) => {
    if (tool) {
      router.navigate({ pathname: '/(tabs)/tools', params: { tool, t: String(Date.now()) } } as never);
    } else {
      router.navigate({ pathname: '/(tabs)/tools' } as never);
    }
  };

  const headerPadTop = insets.top + 2;
  const headerH = insets.top + 54;
  // 히어로 카피 영역 높이 — 화면 높이의 70% (작은 기기 500, 큰 기기 660 상한)
  // 태블릿은 히어로 문구가 커진 만큼 히어로를 조금 더 길게 (덱과 겹치지 않게)
  const heroH = isLight
    ? layout.tablet
      ? Math.round(Math.min(Math.max(winH * 0.5, 460), 620))
      : Math.round(Math.min(Math.max(winH * 0.5, 380), 480))
    : layout.tablet
      ? Math.round(Math.min(Math.max(winH * 0.62, 560), 760))
      : Math.round(Math.min(Math.max(winH * 0.7, 500), 660));
  /** 라이트 — 방 사진 띠는 히어로 아래로 40pt 더 흘러 아래 덱 카드 뒤에서 오로라로 자연스럽게 이어진다 */
  const heroBandH = heroH + 40;

  // 스크롤 값 추적 — 네이티브 드라이버로 scrollY(Animated.Value)를 갱신하고,
  // 리스너에서는 헤더 상태(scrolled)만 가볍게 바꾼다.
  // 배경 영상은 이제 화면에 고정되어 계속 보이므로 스크롤 이탈 시 멈추지 않는다(탭 이탈 · 백그라운드에서만 일시정지).
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: NATIVE_DRIVER,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          const y = e.nativeEvent.contentOffset.y;
          const next = y > 26;
          setScrolled((prev) => (prev === next ? prev : next));
          // 하단 유리 도크 — 스크롤을 내리면 62→50 으로 살짝 줄고 맨 위에서 펴진다
          reportDockScroll(y);
        },
      }),
    [scrollY],
  );

  // 상단 헤더 뒤 어두운 그라데이션 — 스크롤 0 → 48px 에서 0 → 1 로 차오른다
  const headerScrimOpacity = useMemo(
    () =>
      scrollY.interpolate({ inputRange: [0, 48], outputRange: [0, 1], extrapolate: 'clamp' }),
    [scrollY],
  );

  /* 실전 덱 조각들 — 휴대폰은 한 줄로, 태블릿은 두 단으로 같은 조각을 배치한다 */
  const jobsDeckEl = (
    <Reveal enabled={motion} index={0}>
      <JobsDeck
        jobCount={jobItems.length}
        maxDailyPay={maxDailyPay}
        rows={deckRows}
        onMore={() => goJobs('jobs')}
        onMoreSeekers={() => goJobs('seekers')}
        onOpenRow={(row) => {
          if (row.kind === 'job') router.push(`/job/${row.job.id}` as never);
          else goJobs('seekers');
        }}
      />
    </Reveal>
  );

  const scanDeckEl = (
    <Reveal enabled={motion} index={1}>
      <ScanDeck
        hydrated={splatHydrated}
        job={splatJob}
        results={splatResults}
        now={splatNow}
        onMore={() => goTools('scan')}
        onStartScan={() => goTools('scan')}
        onOpenJob={() => {
          if (
            splatJob &&
            splatJob.jobId &&
            !walkSplatIsActive(splatJob.phase) &&
            splatJob.phase !== 'error'
          ) {
            openViewer(splatJob.jobId, splatJob.dims);
          } else {
            // 서버가 처리 중인 잡 · 오류로 멈춘 잡은 3D 스캔 도구 화면에서 이어서 본다
            goTools('scan');
          }
        }}
        onOpenResult={(r) => openResultViewer(r)}
      />
    </Reveal>
  );

  const toolsQuickEl = (
    <Reveal enabled={motion} index={2}>
      <ToolsQuick onOpen={goTools} onMore={() => goTools()} />
    </Reveal>
  );

  const newsEl = infoItems[0] ? (
    <Reveal enabled={motion} index={3}>
      <NewsThin title={infoItems[0].title} onPress={() => router.push('/info' as never)} />
    </Reveal>
  ) : null;

  const communityEl = (
    <Reveal enabled={motion} index={4}>
      <CommunityLight
        posts={latestPosts.slice(0, 2)}
        onMore={() => goCommunity()}
        onOpenPost={(kind) => goCommunity(kind)}
      />
    </Reveal>
  );

  return (
    <View style={styles.root}>
      {/* 배경 — 화면 전체에 고정된 브랜드 3D 루프 필름 (스크롤과 무관하게 제자리에서 재생, 스크롤하면 딤이 차오른다) */}
      <View style={[StyleSheet.absoluteFill, layout.navWidth > 0 && { left: layout.navWidth }]} pointerEvents="none">
        {isLight ? (
          // 라이트 테마 — 화면 뒤 은은히 흐르는 파스텔 오로라 + 위쪽 밝은 방 사진 띠(의자가 덱 카드에 가리지 않게 아래 기준으로 잘라 올린다)
          <View style={StyleSheet.absoluteFill}>
            <AuroraBackground />
            <View style={[styles.heroPhotoBand, { height: heroBandH }]}>
              <Image
                source={require('../../../assets/home-light-hero.jpg')}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                contentPosition="bottom"
                transition={motion ? 250 : 0}
              />
              {/* 사진 아래 끝은 오로라 바탕으로 자연스럽게 사라진다 (의자 아래 바닥만 페이드) */}
              <LinearGradient
                colors={['rgba(241,243,245,0)', 'rgba(241,243,245,0.62)', 'rgba(241,243,245,1)']}
                locations={[0.8, 0.93, 1]}
                style={StyleSheet.absoluteFill}
              />
              {/* C안 — 상단 92pt 흰 헤이즈: 워드마크·동네 알약·히어로 제목이 사진 위에서도 또렷하게 (대비 5.3↑) */}
              <LinearGradient
                pointerEvents="none"
                colors={['rgba(248,250,251,0.86)', 'rgba(248,250,251,0.82)', 'rgba(248,250,251,0.30)', 'rgba(248,250,251,0)']}
                locations={[0, 0.44, 0.72, 1]}
                style={styles.heroTopHaze}
              />
            </View>
          </View>
        ) : (
          <SpatialHero motion={motion} scrollY={scrollY} />
        )}
      </View>

      <Animated.ScrollView
        style={[styles.flex, layout.navWidth > 0 && { marginLeft: layout.navWidth }]}
        contentContainerStyle={{
          paddingTop: 0,
          paddingBottom: tabFabScrollPaddingBottom(insets.bottom),
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={onScroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onPullRefresh}
            tintColor={HS.lime}
            colors={[HS.lime]}
            progressBackgroundColor={isLight ? '#FFFFFF' : '#121815'}
          />
        }>
        {/* ── 첫 화면: Spatial Canvas ── */}
        <View style={[styles.hero, { height: heroH }, isLight && styles.heroLight]}>
          <View style={[styles.heroCopy, isLight && { paddingTop: headerH + 6, paddingBottom: 0 }]} pointerEvents="none">
            {greetLoggedIn ? (
              <>
                {greet.line1 ? (
                  <Text
                    style={[
                      styles.headline,
                      isLight && styles.headlineLight,
                      isLight && styles.headlineTypoL,
                      layout.tablet && styles.headlineWide,
                      layout.tablet && isLight && styles.headlineLightWide,
                      { fontSize: headlineBase * greetingFontScale(greet.line1), lineHeight: headlineLineH * greetingFontScale(greet.line1) },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.7}
                    testID="home-headline">
                    {greet.line1}
                  </Text>
                ) : null}
                <Text
                  style={[
                    styles.headline,
                    styles.headlineSecond,
                    isLight && styles.headlineLight,
                    isLight && styles.headlineTypoL,
                    layout.tablet && styles.headlineWide,
                    layout.tablet && isLight && styles.headlineLightWide,
                    { fontSize: headlineBase * greetingFontScale(greet.line2), lineHeight: headlineLineH * greetingFontScale(greet.line2) },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  testID="home-headline-line2">
                  {greet.line2}
                </Text>
              </>
            ) : (
              <Text
                style={[styles.headline, isLight && styles.headlineLight, isLight && styles.headlineTypoL, layout.tablet && styles.headlineWide, layout.tablet && isLight && styles.headlineLightWide]}
                testID="home-headline">
                {homeHeadline({ loggedIn: false, hour: greetHour })}
              </Text>
            )}
            {/* 2027-01-02 C안 — 라이트에서는 히어로 보조줄("실시간 구인 119 · 구직 3 · 최고 일당 85만")을 덜어 낸다 (다크는 그대로) */}
            {isLight ? null : (
              <Text style={[styles.subline, layout.tablet && styles.sublineWide]} numberOfLines={1}>
                {subline}
              </Text>
            )}
          </View>
        </View>

        {/* ── 살짝 아래로 스크롤하면 올라오는 실전 덱 ── */}
        {/*  휴대폰: 지금처럼 한 줄 덱 (최대 560) · 태블릿(≥740): 두 단으로 나눠 옆을 비우지 않는다 */}
        <View style={[styles.deck, layout.tablet && styles.deckWide]}>
          {layout.tablet ? (
            <View style={styles.deckCols}>
              <View style={styles.deckCol}>
                {jobsDeckEl}
                {communityEl}
              </View>
              <View style={styles.deckCol}>
                {scanDeckEl}
                {toolsQuickEl}
                {newsEl}
              </View>
            </View>
          ) : (
            <>
              {jobsDeckEl}
              {scanDeckEl}
              {toolsQuickEl}
              {newsEl}
              {communityEl}
            </>
          )}

          <BrandFoot tone={isLight ? 'theme' : 'dark'} />
        </View>
      </Animated.ScrollView>

      {/* ── 상단 헤더 스크롬 — 스크롤하면 헤더 뒤로 어두운 그라데이션이 깔려 글자가 영상에 묻히지 않는다 ── */}
      <Animated.View
        style={[styles.headerScrim, layout.navWidth > 0 && { left: layout.navWidth }, { height: headerH + 28, opacity: headerScrimOpacity }]}
        pointerEvents="none">
        <LinearGradient
          colors={isLight ? ['rgba(241,243,245,0.96)', 'rgba(241,243,245,0.80)', 'rgba(241,243,245,0)'] : ['rgba(5,6,8,0.96)', 'rgba(5,6,8,0.82)', 'rgba(5,6,8,0)']}
          locations={[0, 0.6, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* ── 상단 미니멀 헤더 (스크롤하면 은은하게 배경이 깔린다) ── */}
      <View
        style={[
          styles.header,
          layout.navWidth > 0 && { left: layout.navWidth },
          { paddingTop: headerPadTop, height: headerH, paddingHorizontal: layout.gutter },
          scrolled && styles.headerSolid,
        ]}
        pointerEvents="box-none">
        <View style={styles.brandRow} pointerEvents="none">
          <Text style={styles.brandLaim}>라임</Text>
          <BrandDot animate={!reduceMotion} />
        </View>
        <PressableScale
          onPress={() => setLocOpen(true)}
          haptic="selection"
          pressedScale={0.95}
          style={[styles.locPill, isLight && styles.locPillLight]}
          accessibilityRole="button"
          accessibilityLabel={`${dong.name}, 위치 변경`}>
          {isLight ? <LightGlassFill pill radius={16} /> : null}
          <Ionicons name="location-sharp" size={12} color={isLight ? colors.ink : HS.lime} />
          <Text style={styles.locName}>{dong.name}</Text>
          <Ionicons name="chevron-down" size={13} color={isLight ? colors.ink3 : 'rgba(255,255,255,0.62)'} />
        </PressableScale>
        <View style={{ flex: 1 }} />
        {/* 알림 종이 왼쪽 · 마이(프로필)가 맨 오른쪽 끝 — 공용 버튼 (누르면 그 자리에서 X 가 되고 알림/마이 오버레이 시트가 올린다) */}
        <HeaderRightActions color={isLight ? colors.ink : SPATIAL.text} />
      </View>

      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />
    </View>
  );
}

/* ───────────── 실전 덱 1: 오늘 구인구직 ───────────── */

function JobsDeck({
  jobCount,
  maxDailyPay,
  rows,
  onMore,
  onMoreSeekers,
  onOpenRow,
}: {
  jobCount: number;
  maxDailyPay: number | null;
  rows: HireRow[];
  onMore: () => void;
  onMoreSeekers: () => void;
  onOpenRow: (row: HireRow) => void;
}) {
  // 2027-01-02 C안 — 라이트는 부가 문구를 덜어 낸 얇은 3줄(배지·제목·금액) 카드 (다크는 그대로)
  const light = isLightSkin(useThemeVersion());
  return (
    <GlassCard glow>
      <View style={[styles.jobsHead, light && styles.jobsHeadL]}>
        <View style={[styles.jobsChip, light && styles.jobsChipL]}>
          <View style={[styles.jobsChipDot, light && styles.jobsChipDotL]} />
          <Text style={[styles.jobsChipText, light && styles.jobsChipTextL]}>오늘 구인</Text>
        </View>
        <Text style={[styles.jobsHeadCount, light && styles.jobsHeadCountL]}>{jobCount}건</Text>
        <View style={{ flex: 1 }} />
        <PressableScale
          onPress={onMore}
          hitSlop={8}
          haptic="selection"
          style={styles.jobsHeadRight}
          accessibilityRole="button"
          accessibilityLabel="최고 일당 공고 보기">
          {maxDailyPay ? <Text style={[styles.jobsMaxPay, light && styles.jobsMaxPayL]}>최고 일당 {payManShort(maxDailyPay)}</Text> : null}
          <Ionicons name="chevron-forward" size={15} color={light ? HS.text2 : HS.lime} />
        </PressableScale>
      </View>
      <View style={[styles.rowDivider, light && styles.rowDividerL]} />

      {rows.length === 0 ? (
        <View style={styles.deckEmpty}>
          <Text style={styles.deckEmptyText}>내 주변에 올라온 구인 · 구직글이 없어요.</Text>
          <View style={styles.deckEmptyBtns}>
            <PressableScale
              onPress={onMore}
              style={styles.emptyCta}
              haptic="medium"
              accessibilityRole="button"
              accessibilityLabel="구인 둘러보기">
              <Text style={styles.emptyCtaText}>구인 둘러보기</Text>
            </PressableScale>
            <PressableScale
              onPress={onMoreSeekers}
              style={styles.emptyCtaGhost}
              haptic="medium"
              accessibilityRole="button"
              accessibilityLabel="구직 둘러보기">
              <Text style={styles.emptyCtaGhostText}>구직 둘러보기</Text>
            </PressableScale>
          </View>
        </View>
      ) : (
        rows.map((row, i) => {
          const urgent = row.kind === 'job' && row.job.urgent;
          const title = row.kind === 'job' ? row.job.title : row.post.title;
          const meta =
            row.kind === 'job'
              ? `${row.job.dong} · ${timeAgo(row.job.minsAgo)}`
              : `${row.post.dong} · ${ago(row.post.createdAt)}`;
          const pay =
            row.kind === 'job'
              ? jobPayText(row.job.payType, row.job.payAmount)
              : jobPayText(row.post.payType, row.post.payAmount);
          return (
            <PressableScale
              key={row.key}
              onPress={() => onOpenRow(row)}
              style={[styles.hireRow, i < rows.length - 1 && styles.rowDivider, i < rows.length - 1 && light && styles.rowDividerL, light && styles.hireRowL]}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel={`${row.kind === 'job' ? '구인' : '구직'} ${title}`}>
              <View
                style={[
                  styles.kindPill,
                  light && styles.kindPillL,
                  urgent
                    ? [styles.kindPillUrgent, light && styles.kindPillUrgentL]
                    : row.kind === 'job'
                      ? [styles.kindPillJob, light && styles.kindPillJobL]
                      : [styles.kindPillSeeker, light && styles.kindPillSeekerL],
                ]}>
                {urgent ? <View style={[styles.kindPillDot, light && styles.kindPillDotL]} /> : null}
                <Text
                  style={[
                    styles.kindPillText,
                    light && styles.kindPillTextL,
                    urgent
                      ? [styles.kindPillTextUrgent, light && styles.kindPillTextUrgentL]
                      : row.kind === 'job'
                        ? [styles.kindPillTextJob, light && styles.kindPillTextJobL]
                        : [styles.kindPillTextSeeker, light && styles.kindPillTextSeekerL],
                  ]}>
                  {row.kind === 'job' ? (urgent ? '급구' : '구인') : '구직'}
                </Text>
              </View>
              <View style={styles.hireBody}>
                <Text style={[styles.hireTitle, light && styles.hireTitleL]} numberOfLines={1}>
                  {title}
                </Text>
                {/* C안 — 라이트에서는 행 보조줄("잠실동 · 2분 전")을 덜어 낸다 (다크는 그대로) */}
                {light ? null : (
                  <Text style={styles.hireMeta} numberOfLines={1}>
                    {meta}
                  </Text>
                )}
              </View>
              <Text style={[styles.hirePay, light && styles.hirePayL]}>{pay}</Text>
            </PressableScale>
          );
        })
      )}

      <PressableScale
        onPress={onMore}
        haptic="selection"
        style={styles.deckFooter}
        accessibilityRole="button"
        accessibilityLabel="구인구직 전체 보기">
        <Text style={[styles.deckFooterText, light && styles.deckFooterTextL]}>전체 보기</Text>
        <Ionicons name="chevron-forward" size={13} color={light ? HS.text2 : HS.lime} />
      </PressableScale>
    </GlassCard>
  );
}

/* ───────────── 실전 덱 2: 내 최근 3D 스캔 ───────────── */

function ScanDeck({
  hydrated,
  job,
  results,
  now,
  onMore,
  onStartScan,
  onOpenJob,
  onOpenResult,
}: {
  hydrated: boolean;
  job: ReturnType<typeof useWalkSplat>['job'];
  results: WalkSplatResult[];
  now: number;
  onMore: () => void;
  onStartScan: () => void;
  onOpenJob: () => void;
  onOpenResult: (r: WalkSplatResult) => void;
}) {
  if (!hydrated) return null;

  const active = !!job && walkSplatIsActive(job.phase);
  const failed = !!job && job.phase === 'error';
  const lines = job ? walkSplatCardLines(job, now) : null;
  const completed = results.slice(0, 2);

  return (
    <View>
      <View style={styles.secHead}>
        <Text style={styles.secTitle}>내 최근 3D 스캔</Text>
        <PressableScale
          onPress={onMore}
          hitSlop={8}
          style={styles.secMoreBtn}
          accessibilityRole="button"
          accessibilityLabel="3D 스캔 전체 보기">
          <Text style={styles.secMore}>전체</Text>
          <Ionicons name="chevron-forward" size={13} color={HS.text3} />
        </PressableScale>
      </View>

      <View style={styles.scanList}>
        {/* 진행 중이거나 실패한 3D 생성 잡 */}
        {job && lines ? (
          <GlassCard radius={20} style={failed ? styles.scanCardErr : styles.scanCardActive}>
            <PressableScale
              onPress={onOpenJob}
              style={styles.scanRow}
              accessibilityRole="button"
              accessibilityLabel={`${job.title} 3D 스캔 ${lines.label}`}>
              <View style={styles.scanThumb}>
                <Image source={SCAN_THUMB} style={styles.scanThumbImg} contentFit="contain" transition={0} />
              </View>
              <View style={styles.scanBody}>
                <Text style={styles.scanTitle} numberOfLines={1}>
                  {job.title}
                </Text>
                <View style={styles.scanStatusRow}>
                  {active ? (
                    <View style={styles.scanDot} />
                  ) : (
                    <Ionicons name="alert-circle-outline" size={13} color={HS.danger} />
                  )}
                  <Text
                    style={[styles.scanStatus, active ? styles.scanStatusActive : styles.scanStatusErr]}
                    numberOfLines={1}>
                    {failed ? '확인 필요 · 다시 시도' : lines.label}
                  </Text>
                </View>
              </View>
              {active ? <ActivityIndicator size="small" color={HS.lime} /> : null}
              <Ionicons name="chevron-forward" size={16} color={HS.text4} />
            </PressableScale>
          </GlassCard>
        ) : null}

        {/* 완성된 3D 스캔 최신 2건 */}
        {completed.map((r) => {
          const agoTxt = walkSplatTimeAgo(r.completedAt, now);
          const status = agoTxt === '방금 전' ? '방금 완성 · 보기' : `${agoTxt} 완성 · 보기`;
          return (
            <GlassCard key={r.jobId} radius={20}>
              <PressableScale
                onPress={() => onOpenResult(r)}
                style={styles.scanRow}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel={`${r.title} 3D로 보기`}>
                <View style={styles.scanThumb}>
                  <Image source={SCAN_THUMB} style={styles.scanThumbImg} contentFit="contain" transition={0} />
                </View>
                <View style={styles.scanBody}>
                  <Text style={styles.scanTitle} numberOfLines={1}>
                    {r.title}
                  </Text>
                  <View style={styles.scanStatusRow}>
                    <Ionicons name="checkmark-circle" size={13} color={HS.lime} />
                    <Text style={styles.scanStatusDone} numberOfLines={1}>
                      {status}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color={HS.text4} />
              </PressableScale>
            </GlassCard>
          );
        })}

        {/* 아직 3D 스캔이 없을 때 */}
        {!job && completed.length === 0 ? (
          <GlassCard radius={20}>
            <View style={styles.scanEmpty}>
              <Text style={styles.scanEmptyTitle}>아직 3D 스캔이 없어요</Text>
              <Text style={styles.scanEmptySub}>걸으며 찍으면 방이 3D로 만들어져요.</Text>
              <PressableScale
                onPress={onStartScan}
                haptic="medium"
                style={styles.scanStartBtn}
                accessibilityRole="button"
                accessibilityLabel="첫 3D 스캔 시작하기">
                <Ionicons name="scan-outline" size={16} color={HS.onLime} />
                <Text style={styles.scanStartText}>첫 3D 스캔 시작하기</Text>
              </PressableScale>
            </View>
          </GlassCard>
        ) : null}
      </View>
    </View>
  );
}

/* ───────────── 실전 덱 3: 현장 도구 바로가기 ───────────── */

function ToolsQuick({ onOpen, onMore }: { onOpen: (tool: QuickToolId) => void; onMore: () => void }) {
  return (
    <View>
      <View style={styles.secHead}>
        <Text style={styles.secTitle}>현장 도구 바로가기</Text>
        <PressableScale
          onPress={onMore}
          hitSlop={8}
          style={styles.secMoreBtn}
          accessibilityRole="button"
          accessibilityLabel="도구 전체 보기">
          <Text style={styles.secMore}>도구 전체</Text>
          <Ionicons name="chevron-forward" size={13} color={HS.text3} />
        </PressableScale>
      </View>
      <View style={styles.toolGrid}>
        {QUICK_TOOLS.map((t) => (
          <GlassCard key={t.id} radius={20} style={styles.toolCard}>
            <PressableScale
              onPress={() => onOpen(t.id)}
              haptic="light"
              style={styles.toolPress}
              accessibilityRole="button"
              accessibilityLabel={t.label}>
              <View style={styles.toolIcon}>
                <Ionicons name={t.icon} size={22} color={HS.lime} />
              </View>
              <Text style={styles.toolLabel} numberOfLines={1}>
                {t.label}
              </Text>
              <Text style={styles.toolSub} numberOfLines={1}>
                {t.sub}
              </Text>
            </PressableScale>
          </GlassCard>
        ))}
      </View>
    </View>
  );
}

/* ───────────── 실전 덱 4: 현장 소식 (얇은 한 줄) ───────────── */

function NewsThin({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <GlassCard radius={18}>
      <PressableScale
        onPress={onPress}
        haptic="light"
        style={styles.newsRow}
        accessibilityRole="button"
        accessibilityLabel={`현장 소식 ${title}`}>
        <Ionicons name="newspaper-outline" size={15} color={HS.lime} />
        <Text style={styles.newsLabel}>현장 소식</Text>
        <View style={styles.newsSep} />
        <Text style={styles.newsTitle} numberOfLines={1}>
          {title}
        </Text>
        <Ionicons name="chevron-forward" size={14} color={HS.text4} />
      </PressableScale>
    </GlassCard>
  );
}

/* ───────────── 실전 덱 5: 커뮤니티 최신 2건 ───────────── */

function CommunityLight({
  posts,
  onMore,
  onOpenPost,
}: {
  posts: CommunityPost[];
  onMore: () => void;
  onOpenPost: (kind: CommunityKind) => void;
}) {
  return (
    <View>
      <View style={styles.secHead}>
        <Text style={styles.secTitle}>커뮤니티 최신</Text>
        <PressableScale
          onPress={onMore}
          hitSlop={8}
          style={styles.secMoreBtn}
          accessibilityRole="button"
          accessibilityLabel="커뮤니티 더보기">
          <Text style={styles.secMore}>더보기</Text>
          <Ionicons name="chevron-forward" size={13} color={HS.text3} />
        </PressableScale>
      </View>

      {posts.length === 0 ? (
        <View style={styles.deckEmpty}>
          <Text style={styles.deckEmptyText}>아직 올라온 커뮤니티 글이 없어요.</Text>
        </View>
      ) : (
        <GlassCard radius={22}>
          {posts.map((p, i) => (
            <PressableScale
              key={p.id}
              onPress={() => onOpenPost(p.kind)}
              style={[styles.commRow, i < posts.length - 1 && styles.rowDivider]}
              accessibilityRole="button"
              accessibilityLabel={`${COMMUNITY_KIND_LABEL[p.kind]} ${p.title}`}>
              <View style={styles.commTop}>
                <View style={styles.commChip}>
                  <Text style={styles.commChipText}>{COMMUNITY_KIND_LABEL[p.kind]}</Text>
                </View>
                {p.mine ? (
                  <View style={styles.commMine}>
                    <Text style={styles.commMineText}>내 글</Text>
                  </View>
                ) : null}
                <Text style={styles.commMeta} numberOfLines={1}>
                  {p.author} · {ago(p.createdAt)}
                </Text>
              </View>
              <Text style={styles.commTitle} numberOfLines={2}>
                {p.title}
              </Text>
            </PressableScale>
          ))}
        </GlassCard>
      )}
    </View>
  );
}

/* ───────────── 공용 부품 ───────────── */

/* ───────────── 모션 ───────────── */

/** 기기 '동작 줄이기' 설정을 존중한다 (설정이 바뀌면 즉시 따라간다) */
function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setReduce(!!v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => setReduce(!!v));
    return () => {
      alive = false;
      try {
        sub?.remove?.();
      } catch {
        /* 구버전 RN 대비 */
      }
    };
  }, []);
  return reduce;
}

/** 덱 카드 등장 — fade + 살짝 위로 (index × 70ms 스태거, 340ms) */
function Reveal({ enabled, index, children }: { enabled: boolean; index: number; children: React.ReactNode }) {
  const progress = useRef(new Animated.Value(enabled ? 0 : 1)).current;
  const startedRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      progress.setValue(1);
      return;
    }
    if (startedRef.current) return;
    startedRef.current = true;
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 340,
      delay: Math.min(8, index) * 70,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [enabled, index, progress]);

  if (!enabled) return <View>{children}</View>;
  return (
    <Animated.View
      style={{
        opacity: progress,
        transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
      }}>
      {children}
    </Animated.View>
  );
}

/* ───────────── LAIM 워드마크 옆 라임 점 (숨쉬듯 깜빡임) ───────────── */

/**
 * 홈 상단 `LAIM` 옆 라임 점 — opacity 1 → 0.35 → 1 을 약 1.6초 주기로 은은하게 반복한다.
 * · useNativeDriver 로 돌고, 화면을 벗어나는 순간(useFocusEffect cleanup) 멈춘다.
 * · 기기 '동작 줄이기'(Reduce Motion)가 켜져 있으면 깜빡이지 않고 켜진 채로 둔다.
 */
function BrandDot({ animate }: { animate: boolean }) {
  const opacity = useRef(new Animated.Value(1)).current;

  useFocusEffect(
    useCallback(() => {
      if (!animate) {
        opacity.setValue(1);
        return;
      }
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(opacity, {
            toValue: 0.35,
            duration: 800,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 1,
            duration: 800,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();
      return () => {
        loop.stop();
        opacity.setValue(1);
      };
    }, [animate, opacity]),
  );

  return <Animated.View pointerEvents="none" style={[styles.brandDot, { opacity }]} />;
}

/* ───────────── 스타일 ───────────── */

const styles = themedStyles(() => {
  /** 2027-01-02 C안 — 라이트(white-lime) 전용 타이포·여백. 다크 스킨은 기존 값 그대로 */
  const L = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: HS.bg },
  flex: { flex: 1 },

  /* 상단 헤더 */
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 10,
  },
  headerSolid: {
    backgroundColor: lt('rgba(241,243,245,0.86)', 'rgba(5,6,8,0.72)'),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: lt('rgba(23,33,45,0.08)', 'rgba(255,255,255,0.08)'),
  },
  headerScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    zIndex: 19,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginRight: 2,
  },
  brandLaim: {
    fontSize: L ? 25 : 24,
    lineHeight: 30,
    fontWeight: L ? '800' : '900',
    letterSpacing: L ? -1.1 : -0.6,
    color: lt('#2B343C', '#FFFFFF'),
  },
  brandDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginLeft: 3,
    marginTop: 1,
    backgroundColor: limeFill(),
    shadowColor: limeFill(),
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  profileBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  locPill: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 10,
    paddingRight: 8,
    borderRadius: 16,
    backgroundColor: lt('rgba(255,255,255,0.70)', 'rgba(255,255,255,0.07)'),
    borderWidth: 1,
    borderColor: lt('rgba(255,255,255,0.95)', 'rgba(255,255,255,0.11)'),
  },
  /** C안 — 라이트 동네 알약은 진한 유리(.66→.50) + 1px 흰 테두리(.80) (LightGlassFill 이 바탕) */
  locPillLight: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.80)',
    boxShadow: '0px 6px 18px rgba(60,80,100,0.11), 0px 1px 3px rgba(60,80,100,0.06)',
  },
  locName: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: L ? '600' : '700',
    letterSpacing: L ? -0.27 : -0.2,
    color: HS.text,
  },

  /* 히어로 — 고정 브랜드 필름(SpatialHero) 배경 위로 카피가 스크롤되며 올라간다 (자체 배경 없음) */
  hero: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    justifyContent: 'flex-end',
  },
  heroCopy: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 26,
  },
  /** 라이트 — 인사 글씨는 위(헤더 아래)에 두고, 사진 속 라임 의자는 글씨 아래·카드 위에 보이게 한다 */
  heroLight: {
    justifyContent: 'flex-start',
  },
  heroPhotoBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    overflow: 'hidden',
  },
  /** C안 — 히어로 사진 상단 92pt 흰 헤이즈 (헤더·제목 대비) */
  heroTopHaze: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 92,
  },
  headline: {
    marginTop: 4,
    fontSize: L ? 34 : 31,
    lineHeight: L ? 42 : 40,
    fontWeight: '900',
    letterSpacing: -1.0,
    color: lt('#2B343C', '#FFFFFF'),
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 14,
    textShadowOffset: { width: 0, height: 2 },
  },
  subline: {
    marginTop: 10,
    paddingHorizontal: 20,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    letterSpacing: -0.1,
    color: 'rgba(255,255,255,0.72)',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 1 },
  },

  /** 2027-01-02 — 라이트 테마(밝은 건축 이미지 위) 히어로 글씨: 쿨 잉크 + 은은한 흰 글로우 */
  headlineLight: {
    color: '#2B343C',
    textShadowColor: 'rgba(255,255,255,0.85)',
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 1 },
  },
  headlineLightWide: {
    color: '#2B343C',
  },
  /** C안 — 라이트 H1: 34 / 600 / -.032em (34×.032=1.09) */
  headlineTypoL: {
    fontWeight: '600',
    letterSpacing: -1.09,
    textShadowColor: 'rgba(255,255,255,0.85)',
    textShadowRadius: 10,
  },
  sublineLight: {
    color: '#4E5963',
    textShadowColor: 'rgba(255,255,255,0.8)',
    textShadowRadius: 8,
    textShadowOffset: { width: 0, height: 1 },
  },
  /** 2줄 인사 사이 — 두 줄이 한 덩어리로 읽히게 살짝만 띄운다 */
  headlineSecond: {
    marginTop: 2,
  },
  /** 태블릿(≥740): 히어로 문구를 키운다 */
  headlineWide: {
    fontSize: 36,
    lineHeight: 48,
    letterSpacing: -1.2,
  },
  sublineWide: {
    fontSize: 15.5,
    lineHeight: 22,
    marginTop: 14,
  },

  /* 실전 덱 */
  deck: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 18,
    gap: 24,
  },
  /** 태블릿(≥740) — 두 단 덱 (남는 가로 폭을 두 카드 단으로 나눠 쓴다) */
  deckWide: {
    maxWidth: 1040,
    paddingHorizontal: 24,
  },
  deckCols: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 20,
  },
  deckCol: {
    flex: 1,
    minWidth: 0,
    gap: 24,
  },
  secHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  secTitle: {
    fontSize: L ? 21 : 20,
    lineHeight: 26,
    fontWeight: L ? '600' : '900',
    letterSpacing: L ? -0.63 : -0.4,
    color: lt('#2B343C', '#FFFFFF'),
    textShadowColor: L ? 'transparent' : 'rgba(0,0,0,0.6)',
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 1 },
  },
  secMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    paddingVertical: 4,
  },
  secMore: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    color: HS.text3,
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: lt('rgba(23,33,45,0.08)', 'rgba(255,255,255,0.08)'),
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: lt('rgba(43,52,60,0.075)', 'rgba(255,255,255,0.08)'),
  },
  rowDividerL: {
    borderBottomColor: 'rgba(43,52,60,0.075)',
  },

  /* 오늘 구인구직 카드 */
  jobsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 16,
    paddingTop: 15,
    paddingBottom: 13,
  },
  /** C안 — 헤드 한 줄 58pt · 좌우 18 (mock .jc-head) */
  jobsHeadL: {
    height: 58,
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 0,
    paddingBottom: 0,
  },
  jobsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: HS.limeDim,
    borderWidth: 1,
    borderColor: lt('rgba(43,52,60,0.18)', 'rgba(200,255,62,0.26)'),
  },
  /** C안 `.chip` — 흰 .55 유리 · rgba(43,52,60,.09) 테두리 · 잉크2 글씨 */
  jobsChipL: {
    height: 28,
    paddingHorizontal: 11,
    paddingVertical: 0,
    gap: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.55)',
    borderColor: 'rgba(43,52,60,0.09)',
  },
  jobsChipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: limeFill(),
  },
  jobsChipDotL: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#4E5963',
  },
  jobsChipText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: HS.lime,
  },
  jobsChipTextL: {
    fontWeight: '600',
    letterSpacing: -0.125,
    color: '#4E5963',
  },
  jobsHeadCount: {
    fontSize: 19.5,
    lineHeight: 25,
    fontWeight: '900',
    letterSpacing: -0.4,
    color: lt('#2B343C', '#FFFFFF'),
  },
  /** C안 — 119건: 21 / 700 / -.028em / tabular (금액·개수 자리 맞춤) */
  jobsHeadCountL: {
    fontSize: 21,
    lineHeight: 25,
    fontWeight: '700',
    letterSpacing: -0.59,
    fontVariant: ['tabular-nums'],
  },
  jobsHeadRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  jobsMaxPay: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '900',
    letterSpacing: -0.2,
    color: HS.lime,
  },
  jobsMaxPayL: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    letterSpacing: -0.16,
    color: '#4E5963',
  },
  hireRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  /** C안 — 한 줄 64pt (mock .jc-row height 64 · 좌우 18) */
  hireRowL: {
    height: 64,
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 0,
  },
  kindPill: {
    minWidth: 46,
    height: 28,
    paddingHorizontal: 9,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  /** C안 `.tag.dark` — 차콜(#262F37) 알약 · 흰 글씨 · 12.5 / 600 / 26pt */
  kindPillL: {
    minWidth: 44,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 999,
    gap: 5,
  },
  kindPillUrgent: { backgroundColor: limeFill() },
  kindPillUrgentL: { backgroundColor: '#262F37' },
  kindPillJob: {
    backgroundColor: lt('rgba(43,52,60,0.06)', 'rgba(200,255,62,0.12)'),
    borderWidth: 1,
    borderColor: lt('rgba(43,52,60,0.18)', 'rgba(200,255,62,0.30)'),
  },
  /** C안 `.tag.soft` — rgba(43,52,60,.065) · 테두리 없음 */
  kindPillJobL: {
    backgroundColor: 'rgba(43,52,60,0.065)',
    borderWidth: 0,
    borderColor: 'transparent',
  },
  kindPillSeeker: {
    backgroundColor: lt('rgba(255,255,255,0.70)', 'rgba(255,255,255,0.07)'),
    borderWidth: 1,
    borderColor: lt('rgba(23,33,45,0.14)', 'rgba(255,255,255,0.13)'),
  },
  kindPillSeekerL: {
    backgroundColor: 'rgba(255,255,255,0.55)',
    borderColor: 'rgba(43,52,60,0.09)',
  },
  kindPillDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: HS.onLime,
  },
  kindPillDotL: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  kindPillText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
  },
  kindPillTextL: {
    fontWeight: '600',
    letterSpacing: -0.125,
  },
  kindPillTextUrgent: { color: HS.onLime, fontWeight: '900' },
  kindPillTextUrgentL: { fontWeight: '600' },
  kindPillTextJob: { color: HS.lime },
  kindPillTextJobL: { color: HS.text2 },
  kindPillTextSeeker: { color: HS.text2 },
  kindPillTextSeekerL: { color: HS.text2 },
  hireBody: { flex: 1, minWidth: 0 },
  hireTitle: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: lt('#2B343C', '#FFFFFF'),
  },
  /** C안 — 카드 제목 16.5 / 600 / -.022em */
  hireTitleL: {
    fontWeight: '600',
    letterSpacing: -0.36,
    lineHeight: 22,
  },
  hireMeta: {
    marginTop: 3,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: HS.text3,
  },
  hirePay: {
    fontSize: 17.5,
    lineHeight: 23,
    fontWeight: '900',
    letterSpacing: -0.3,
    color: HS.lime,
  },
  /** C안 — 금액 17.5 / 700 / -.022em / tabular / 잉크 #2B343C */
  hirePayL: {
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.385,
    color: '#2B343C',
    fontVariant: ['tabular-nums'],
  },
  deckFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: lt('rgba(23,33,45,0.08)', 'rgba(255,255,255,0.08)'),
  },
  deckFooterText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    color: HS.lime,
  },
  /** C안 — 전체 보기 14.5 / 600 / 잉크2 */
  deckFooterTextL: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: -0.22,
    color: '#4E5963',
  },
  deckEmpty: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    gap: 10,
  },
  deckEmptyText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    color: HS.text3,
    textAlign: 'center',
  },
  deckEmptyBtns: { flexDirection: 'row', gap: 8 },
  emptyCta: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: limeFill(),
  },
  emptyCtaText: { fontSize: 13.5, fontWeight: '900', color: HS.onLime },
  emptyCtaGhost: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: lt('rgba(23,33,45,0.06)', 'rgba(255,255,255,0.06)'),
    borderWidth: 1,
    borderColor: lt('rgba(23,33,45,0.14)', 'rgba(255,255,255,0.14)'),
  },
  emptyCtaGhostText: { fontSize: 13.5, fontWeight: '800', color: HS.text2 },

  /* 내 최근 3D 스캔 */
  scanList: { gap: 10 },
  scanCardActive: {
    borderColor: lt('rgba(43,52,60,0.20)', 'rgba(200,255,62,0.34)'),
  },
  scanCardErr: {
    borderColor: 'rgba(255,138,122,0.45)',
    backgroundColor: lt('rgba(255,235,232,0.92)', 'rgba(30,18,16,0.86)'),
  },
  scanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  scanThumb: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: lt('#FFFFFF', '#09110C'),
    borderWidth: 1,
    borderColor: lt('rgba(43,52,60,0.12)', 'rgba(200,255,62,0.24)'),
    overflow: 'hidden',
  },
  scanThumbImg: { width: 46, height: 40 },
  scanBody: { flex: 1, minWidth: 0 },
  scanTitle: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: lt('#2B343C', '#FFFFFF'),
  },
  scanStatusRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  scanDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: limeFill(),
  },
  scanStatus: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
  },
  scanStatusActive: { color: HS.lime },
  scanStatusDone: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: HS.text3,
  },
  scanStatusErr: { color: HS.danger },
  scanEmpty: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    gap: 5,
  },
  scanEmptyTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '800',
    color: lt('#2B343C', '#FFFFFF'),
  },
  scanEmptySub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
    color: HS.text3,
  },
  scanStartBtn: {
    marginTop: 10,
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 21,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: limeFill(),
  },
  scanStartText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '900',
    color: HS.onLime,
  },

  /* 현장 도구 바로가기 — 2×2 유리 카드 (2026-12-28 확정 시안) */
  toolGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  toolCard: { flexBasis: '47%', flexGrow: 1 },
  toolPress: {
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 15,
    gap: 3,
  },
  toolIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: HS.limeDim,
    borderWidth: 1,
    borderColor: lt('rgba(43,52,60,0.16)', 'rgba(200,255,62,0.34)'),
    marginBottom: 9,
  },
  toolLabel: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: HS.text,
  },
  toolSub: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: HS.text3,
  },

  /* 현장 소식 한 줄 */
  newsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  newsLabel: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '800',
    color: HS.lime,
  },
  newsSep: {
    width: 1,
    height: 12,
    backgroundColor: lt('rgba(23,33,45,0.16)', 'rgba(255,255,255,0.16)'),
  },
  newsTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: HS.text2,
  },

  /* 커뮤니티 최신 */
  commRow: {
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  commTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  commChip: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 7,
    backgroundColor: HS.limeDim,
    borderWidth: 1,
    borderColor: lt('rgba(43,52,60,0.14)', 'rgba(200,255,62,0.24)'),
  },
  commChipText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '800',
    color: HS.lime,
  },
  commMine: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: lt('rgba(23,33,45,0.08)', 'rgba(255,255,255,0.08)'),
  },
  commMineText: { fontSize: 10.5, lineHeight: 13, fontWeight: '700', color: HS.text2 },
  commMeta: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: HS.text4,
  },
  commTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: lt('#2B343C', '#FFFFFF'),
  },

  /* 브랜드 푸터 */

  });
});
