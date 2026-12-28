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
  Linking,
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

import { ago } from '@/components/CommunityCard';
import { CommandBar } from '@/components/CommandBar';
import { GlassCard } from '@/components/GlassCard';
import { HomeCommandSheet } from '@/components/HomeCommandSheet';
import type { HomeCommandTab, HomeJobDraft, HomeJobFilter } from '@/domain/homeCommand';
import { LocationSheet } from '@/components/LocationSheet';
import { NotificationBell } from '@/components/NotificationBell';
import { PressableScale } from '@/components/PressableScale';
import { SpatialHero } from '@/components/SpatialHero';
import { timeAgo } from '@/domain/format';
import {
  walkSplatCardLines,
  walkSplatIsActive,
  walkSplatTimeAgo,
  type WalkSplatResult,
} from '@/domain/walkScan';
import type { CommunityKind, CommunityPost, Job, PayType, SeekerPost } from '@/domain/types';
import { filteredJobItems, getDong, sortedSeekerPosts, useApp } from '@/store/AppStore';
import { useWalkSplat } from '@/store/WalkSplatStore';
import { SPATIAL, payManShort } from '@/theme/spatial';
import { useHomeConfig } from '@/utils/useHomeConfig';
import { useInfoFeed } from '@/utils/useInfoFeed';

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
  review: '작업후기',
  tip: '기술공유',
  market: '중고장터',
  promo: '셀프홍보',
};

/** 현장 도구 바로가기 — 2×2 카드 (2026-12-28 확정 시안: 아이콘 · 이름 · 한 줄 설명) */
const QUICK_TOOLS: { id: QuickToolId; label: string; sub: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { id: 'scan', label: '3D 스캔', sub: '공간 및 현장 입체 스캔', icon: 'scan-outline' },
  { id: 'calc', label: '물량 계산', sub: '자재 및 소요량 자동 산출', icon: 'calculator-outline' },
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
  const {
    state,
    mode,
    blocked,
    refresh,
    setProcess,
    setRole,
    setUrgentOnly,
    setDateFilter,
    setQuery,
    setDongFilter,
  } = useApp();

  const [locOpen, setLocOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [scrolled, setScrolled] = useState(false);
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
  const jobItems = useMemo(() => filteredJobItems(previewState), [previewState]);
  const seekerItems = useMemo(() => sortedSeekerPosts(previewState, '추천순'), [previewState]);
  const blockedNames = useMemo(() => new Set(blocked.map((b) => b.name)), [blocked]);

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
  const latestPosts = useMemo(
    () =>
      state.community
        .filter((p) => !blockedNames.has(p.author))
        .sort((a, b) => b.createdAt - a.createdAt),
    [state.community, blockedNames],
  );

  // 커맨드 시트 검색용 — 모집 중 공고 전체(반경 무관)
  const activeJobs = useMemo(() => state.jobs.filter((j) => j.status === '모집중'), [state.jobs]);
  const recentJobs = useMemo(
    () => [...activeJobs].sort((a, b) => a.minsAgo - b.minsAgo).slice(0, 3),
    [activeJobs],
  );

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

  /** 홈 커맨드(AI · 규칙)의 filter_jobs 실행 — 구인구직 탭에 조건을 걸고 바로 이동한다 */
  const applyJobFilter = (f: HomeJobFilter) => {
    setProcess((f.process as never) ?? '전체');
    setRole((f.role as never) ?? '전체');
    setUrgentOnly(!!f.urgent);
    setDateFilter((f.dateFilter as never) ?? '전체');
    setQuery(f.query ?? '');
    setDongFilter(f.dongs ?? []);
    router.navigate({ pathname: '/(tabs)/jobs', params: { board: 'jobs', t: String(Date.now()) } } as never);
  };

  /** 홈 커맨드 draft_job 실행 — 구인 등록 화면에 초안을 미리 채워 연다 */
  const openDraftJob = (d: HomeJobDraft) => {
    const params: Record<string, string> = { t: String(Date.now()) };
    if (d.process) params.process = d.process;
    if (d.role) params.role = d.role;
    if (d.title) params.title = d.title;
    if (d.pay) params.pay = String(d.pay);
    if (d.date) params.date = d.date;
    if (d.dong) params.dong = d.dong;
    if (d.urgent) params.urgent = '1';
    router.push({ pathname: '/register', params } as never);
  };

  /** 홈 커맨드 open_tab 실행 */
  const openTab = (tab: HomeCommandTab) => {
    const t = String(Date.now());
    switch (tab) {
      case 'home':
        router.navigate({ pathname: '/(tabs)/home', params: { t } } as never);
        break;
      case 'jobs':
        router.navigate({ pathname: '/(tabs)/jobs', params: { board: 'jobs', t } } as never);
        break;
      case 'community':
        router.navigate({ pathname: '/(tabs)/community', params: { t } } as never);
        break;
      case 'tools':
        router.navigate({ pathname: '/(tabs)/tools', params: { t } } as never);
        break;
      case 'chats':
        router.navigate({ pathname: '/(tabs)/chats', params: { t } } as never);
        break;
      case 'my':
        router.navigate({ pathname: '/(tabs)/my', params: { t } } as never);
        break;
      case 'info':
        router.push('/info' as never);
        break;
      case 'notifications':
        router.push('/notifications' as never);
        break;
      case 'profile':
        router.push('/profile' as never);
        break;
      case 'register':
        router.push('/register' as never);
        break;
      case 'ledger':
        router.push('/ledger' as never);
        break;
    }
  };

  const headerPadTop = insets.top + 2;
  const headerH = insets.top + 54;
  // 히어로 카피 영역 높이 — 화면 높이의 70% (작은 기기 500, 큰 기기 660 상한)
  const heroH = Math.round(Math.min(Math.max(winH * 0.7, 500), 660));

  // 스크롤 값 추적 — 네이티브 드라이버로 scrollY(Animated.Value)를 갱신하고,
  // 리스너에서는 헤더 상태(scrolled)만 가볍게 바꾼다.
  // 배경 영상은 이제 화면에 고정되어 계속 보이므로 스크롤 이탈 시 멈추지 않는다(탭 이탈 · 백그라운드에서만 일시정지).
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: NATIVE_DRIVER,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          const next = e.nativeEvent.contentOffset.y > 26;
          setScrolled((prev) => (prev === next ? prev : next));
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

  return (
    <View style={styles.root}>
      {/* 배경 — 화면 전체에 고정된 브랜드 3D 루프 필름 (스크롤과 무관하게 제자리에서 재생, 스크롤하면 딤이 차오른다) */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <SpatialHero motion={motion} scrollY={scrollY} />
      </View>

      <Animated.ScrollView
        style={styles.flex}
        contentContainerStyle={{
          paddingTop: 0,
          paddingBottom: 132,
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={onScroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onPullRefresh}
            tintColor={SPATIAL.lime}
            colors={[SPATIAL.lime]}
            progressBackgroundColor="#121815"
          />
        }>
        {/* ── 첫 화면: Spatial Canvas ── */}
        <View style={[styles.hero, { height: heroH }]}>
          <View style={styles.heroCopy} pointerEvents="none">
            <Text style={styles.headline}>{'현장을 스캔하고,\n바로 연결하세요.'}</Text>
            <Text style={styles.subline} numberOfLines={1}>
              {subline}
            </Text>
          </View>
        </View>

        {/* ── 살짝 아래로 스크롤하면 올라오는 실전 덱 ── */}
        <View style={styles.deck}>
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

          <Reveal enabled={motion} index={2}>
            <ToolsQuick onOpen={goTools} onMore={() => goTools()} />
          </Reveal>

          {infoItems[0] ? (
            <Reveal enabled={motion} index={3}>
              <NewsThin title={infoItems[0].title} onPress={() => router.push('/info' as never)} />
            </Reveal>
          ) : null}

          <Reveal enabled={motion} index={4}>
            <CommunityLight
              posts={latestPosts.slice(0, 2)}
              onMore={() => goCommunity()}
              onOpenPost={(kind) => goCommunity(kind)}
            />
          </Reveal>

          <BrandFoot />
        </View>
      </Animated.ScrollView>

      {/* ── 상단 헤더 스크롬 — 스크롤하면 헤더 뒤로 어두운 그라데이션이 깔려 글자가 영상에 묻히지 않는다 ── */}
      <Animated.View
        style={[styles.headerScrim, { height: headerH + 28, opacity: headerScrimOpacity }]}
        pointerEvents="none">
        <LinearGradient
          colors={['rgba(5,6,8,0.96)', 'rgba(5,6,8,0.82)', 'rgba(5,6,8,0)']}
          locations={[0, 0.6, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* ── 상단 미니멀 헤더 (스크롤하면 은은하게 배경이 깔린다) ── */}
      <View
        style={[
          styles.header,
          { paddingTop: headerPadTop, height: headerH },
          scrolled && styles.headerSolid,
        ]}
        pointerEvents="box-none">
        <View style={styles.brandRow} pointerEvents="none">
          <Text style={styles.brandLaim}>LAIM</Text>
          <BrandDot animate={!reduceMotion} />
        </View>
        <PressableScale
          onPress={() => setLocOpen(true)}
          haptic="selection"
          pressedScale={0.95}
          style={styles.locPill}
          accessibilityRole="button"
          accessibilityLabel={`${dong.name}, 위치 변경`}>
          <Ionicons name="location-sharp" size={12} color={SPATIAL.lime} />
          <Text style={styles.locName}>{dong.name}</Text>
          <Ionicons name="chevron-down" size={13} color="rgba(255,255,255,0.62)" />
        </PressableScale>
        <View style={{ flex: 1 }} />
        <PressableScale
          onPress={() => router.navigate({ pathname: '/(tabs)/my' } as never)}
          haptic="selection"
          pressedScale={0.94}
          style={styles.profileBtn}
          accessibilityRole="button"
          accessibilityLabel="마이">
          <Ionicons name="person-outline" size={20} color={SPATIAL.text2} />
        </PressableScale>
        <NotificationBell size={40} color={SPATIAL.text} />
      </View>

      {/* ── 떠 있는 유리 커맨드 캡슐 바 ── */}
      <View style={styles.cmdDock} pointerEvents="box-none">
        <View style={styles.cmdInner}>
          <CommandBar onOpenSearch={() => setCmdOpen(true)} onPressScan={() => goTools('scan')} />
        </View>
      </View>

      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />
      <HomeCommandSheet
        visible={cmdOpen}
        onClose={() => setCmdOpen(false)}
        jobs={activeJobs}
        seekers={state.seekerPosts}
        posts={state.community}
        recentJobs={recentJobs}
        onOpenJob={(id) => router.push(`/job/${id}` as never)}
        onOpenSeeker={() => goJobs('seekers')}
        onOpenCommunity={(kind) => goCommunity(kind)}
        onQuickTool={(id) => goTools(id)}
        onWriteJob={() => router.push('/register' as never)}
        onApplyJobFilter={applyJobFilter}
        onOpenDraftJob={openDraftJob}
        onOpenTab={openTab}
      />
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
  return (
    <GlassCard glow>
      <View style={styles.jobsHead}>
        <View style={styles.jobsChip}>
          <View style={styles.jobsChipDot} />
          <Text style={styles.jobsChipText}>오늘 구인</Text>
        </View>
        <Text style={styles.jobsHeadCount}>{jobCount}건</Text>
        <View style={{ flex: 1 }} />
        <PressableScale
          onPress={onMore}
          hitSlop={8}
          haptic="selection"
          style={styles.jobsHeadRight}
          accessibilityRole="button"
          accessibilityLabel="최고 일당 공고 보기">
          {maxDailyPay ? <Text style={styles.jobsMaxPay}>최고 일당 {payManShort(maxDailyPay)}</Text> : null}
          <Ionicons name="chevron-forward" size={15} color={SPATIAL.lime} />
        </PressableScale>
      </View>
      <View style={styles.rowDivider} />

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
              style={[styles.hireRow, i < rows.length - 1 && styles.rowDivider]}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel={`${row.kind === 'job' ? '구인' : '구직'} ${title}`}>
              <View
                style={[
                  styles.kindPill,
                  urgent ? styles.kindPillUrgent : row.kind === 'job' ? styles.kindPillJob : styles.kindPillSeeker,
                ]}>
                {urgent ? <View style={styles.kindPillDot} /> : null}
                <Text
                  style={[
                    styles.kindPillText,
                    urgent
                      ? styles.kindPillTextUrgent
                      : row.kind === 'job'
                        ? styles.kindPillTextJob
                        : styles.kindPillTextSeeker,
                  ]}>
                  {row.kind === 'job' ? (urgent ? '급구' : '구인') : '구직'}
                </Text>
              </View>
              <View style={styles.hireBody}>
                <Text style={styles.hireTitle} numberOfLines={1}>
                  {title}
                </Text>
                <Text style={styles.hireMeta} numberOfLines={1}>
                  {meta}
                </Text>
              </View>
              <Text style={styles.hirePay}>{pay}</Text>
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
        <Text style={styles.deckFooterText}>전체 보기</Text>
        <Ionicons name="chevron-forward" size={13} color={SPATIAL.lime} />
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
          <Ionicons name="chevron-forward" size={13} color={SPATIAL.text3} />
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
                    <Ionicons name="alert-circle-outline" size={13} color={SPATIAL.danger} />
                  )}
                  <Text
                    style={[styles.scanStatus, active ? styles.scanStatusActive : styles.scanStatusErr]}
                    numberOfLines={1}>
                    {failed ? '확인 필요 · 다시 시도' : lines.label}
                  </Text>
                </View>
              </View>
              {active ? <ActivityIndicator size="small" color={SPATIAL.lime} /> : null}
              <Ionicons name="chevron-forward" size={16} color={SPATIAL.text4} />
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
                    <Ionicons name="checkmark-circle" size={13} color={SPATIAL.lime} />
                    <Text style={styles.scanStatusDone} numberOfLines={1}>
                      {status}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color={SPATIAL.text4} />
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
                <Ionicons name="scan-outline" size={16} color={SPATIAL.onLime} />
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
          <Ionicons name="chevron-forward" size={13} color={SPATIAL.text3} />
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
                <Ionicons name={t.icon} size={22} color={SPATIAL.lime} />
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
        <Ionicons name="newspaper-outline" size={15} color={SPATIAL.lime} />
        <Text style={styles.newsLabel}>현장 소식</Text>
        <View style={styles.newsSep} />
        <Text style={styles.newsTitle} numberOfLines={1}>
          {title}
        </Text>
        <Ionicons name="chevron-forward" size={14} color={SPATIAL.text4} />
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
          <Ionicons name="chevron-forward" size={13} color={SPATIAL.text3} />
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SPATIAL.bg },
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
    backgroundColor: 'rgba(5,6,8,0.72)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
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
    fontSize: 23,
    lineHeight: 28,
    fontWeight: '900',
    letterSpacing: 0.4,
    color: '#FFFFFF',
  },
  brandDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginLeft: 3,
    marginTop: 1,
    backgroundColor: SPATIAL.lime,
    shadowColor: SPATIAL.lime,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  profileBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  locPill: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 10,
    paddingRight: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
  },
  locName: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: SPATIAL.text,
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
  headline: {
    marginTop: 4,
    fontSize: 31,
    lineHeight: 40,
    fontWeight: '900',
    letterSpacing: -1.0,
    color: '#FFFFFF',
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

  /* 실전 덱 */
  deck: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 18,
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
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '900',
    letterSpacing: -0.4,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.6)',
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
    color: SPATIAL.text3,
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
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
  jobsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.26)',
  },
  jobsChipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: SPATIAL.lime,
  },
  jobsChipText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: SPATIAL.lime,
  },
  jobsHeadCount: {
    fontSize: 19.5,
    lineHeight: 25,
    fontWeight: '900',
    letterSpacing: -0.4,
    color: '#FFFFFF',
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
    color: SPATIAL.lime,
  },
  hireRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 16,
    paddingVertical: 13,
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
  kindPillUrgent: { backgroundColor: SPATIAL.lime },
  kindPillJob: {
    backgroundColor: 'rgba(200,255,62,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  kindPillSeeker: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
  },
  kindPillDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: SPATIAL.onLime,
  },
  kindPillText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
  },
  kindPillTextUrgent: { color: SPATIAL.onLime, fontWeight: '900' },
  kindPillTextJob: { color: SPATIAL.lime },
  kindPillTextSeeker: { color: SPATIAL.text2 },
  hireBody: { flex: 1, minWidth: 0 },
  hireTitle: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: '#FFFFFF',
  },
  hireMeta: {
    marginTop: 3,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: SPATIAL.text3,
  },
  hirePay: {
    fontSize: 17.5,
    lineHeight: 23,
    fontWeight: '900',
    letterSpacing: -0.3,
    color: SPATIAL.lime,
  },
  deckFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  deckFooterText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    color: SPATIAL.lime,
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
    color: SPATIAL.text3,
    textAlign: 'center',
  },
  deckEmptyBtns: { flexDirection: 'row', gap: 8 },
  emptyCta: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SPATIAL.lime,
  },
  emptyCtaText: { fontSize: 13.5, fontWeight: '900', color: SPATIAL.onLime },
  emptyCtaGhost: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  emptyCtaGhostText: { fontSize: 13.5, fontWeight: '800', color: SPATIAL.text2 },

  /* 내 최근 3D 스캔 */
  scanList: { gap: 10 },
  scanCardActive: {
    borderColor: 'rgba(200,255,62,0.34)',
  },
  scanCardErr: {
    borderColor: 'rgba(255,138,122,0.45)',
    backgroundColor: 'rgba(30,18,16,0.86)',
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
    backgroundColor: '#09110C',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.24)',
    overflow: 'hidden',
  },
  scanThumbImg: { width: 46, height: 40 },
  scanBody: { flex: 1, minWidth: 0 },
  scanTitle: {
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: '#FFFFFF',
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
    backgroundColor: SPATIAL.lime,
  },
  scanStatus: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
  },
  scanStatusActive: { color: SPATIAL.lime },
  scanStatusDone: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: SPATIAL.text3,
  },
  scanStatusErr: { color: SPATIAL.danger },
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
    color: '#FFFFFF',
  },
  scanEmptySub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
    color: SPATIAL.text3,
  },
  scanStartBtn: {
    marginTop: 10,
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 21,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: SPATIAL.lime,
  },
  scanStartText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '900',
    color: SPATIAL.onLime,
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
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.34)',
    marginBottom: 9,
  },
  toolLabel: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: SPATIAL.text,
  },
  toolSub: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: SPATIAL.text3,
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
    color: SPATIAL.lime,
  },
  newsSep: {
    width: 1,
    height: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  newsTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: SPATIAL.text2,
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
    backgroundColor: SPATIAL.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.24)',
  },
  commChipText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '800',
    color: SPATIAL.lime,
  },
  commMine: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  commMineText: { fontSize: 10.5, lineHeight: 13, fontWeight: '700', color: SPATIAL.text2 },
  commMeta: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: SPATIAL.text4,
  },
  commTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: '#FFFFFF',
  },

  /* 브랜드 푸터 */
  foot: { alignItems: 'center', marginTop: 6, marginBottom: 8 },
  listFoot: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
    textAlign: 'center',
    color: SPATIAL.text3,
    paddingHorizontal: 12,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 8,
    textShadowOffset: { width: 0, height: 1 },
  },
  footBrand: { alignItems: 'center', marginTop: 8, paddingHorizontal: 16, paddingVertical: 6 },
  footLaim: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '900',
    letterSpacing: 2.5,
    color: SPATIAL.lime,
  },
  footAcronym: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.2,
    color: SPATIAL.text3,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 8,
    textShadowOffset: { width: 0, height: 1 },
  },

  /* 떠 있는 커맨드 바 */
  cmdDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 10,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  cmdInner: {
    width: '100%',
    maxWidth: 560,
  },
});
