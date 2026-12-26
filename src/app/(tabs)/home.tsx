import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { HomeHeroBanner, HomeMenuVisuals, HomeSectionConfig } from '@/api/client';
import { ago } from '@/components/CommunityCard';
import { HomeNews } from '@/components/HomeNews';
import { LocationSheet } from '@/components/LocationSheet';
import { NotificationBell } from '@/components/NotificationBell';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PressableScale } from '@/components/PressableScale';
import { RegisterFab } from '@/components/RegisterFab';
import { formatPay, formatRadiusLabel, startInLabel, timeAgo } from '@/domain/format';
import { safeCtaTarget } from '@/domain/homeConfig';
import type { CommunityKind, CommunityPost, Job, SeekerPost } from '@/domain/types';
import { heroImageSource, toolImageSource } from '@/data/homeImages';
import { filteredJobItems, getDong, sortedSeekerPosts, useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';
import { useHomeConfig } from '@/utils/useHomeConfig';
import { useInfoFeed } from '@/utils/useInfoFeed';

/** 구인구직 한눈에 — 최근 올라온 구인 · 구직을 섞어서 보여 줄 줄 */
type HireRow =
  | { key: string; kind: 'job'; minutesAgo: number; job: Job; distanceKm: number }
  | { key: string; kind: 'seeker'; minutesAgo: number; post: SeekerPost };

type ToolPick = {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  benefit: string;
};

type HomeImageSource = NonNullable<ReturnType<typeof toolImageSource>>;

/** 모션(등장 스태거 · LIVE 점 호흡)은 네이티브 드라이버로 — 웹에서는 JS 드라이버 */
const NATIVE_DRIVER = Platform.OS !== 'web';
const REVEAL_DURATION_MS = 340;
const REVEAL_STAGGER_MS = 70;
/** 히어로는 항상 어두운 일러스트 위라 스킨과 무관하게 쓰는 라임 포인트 */
const HERO_LIME = '#C8FF3E';

/**
 * 이거 사용해 보세요 — tools.tsx 의 실제 도구들 중 앞에서부터 골라 보여 준다.
 * 홈 설정의 count 만큼 앞에서부터 잘라 쓴다 (기본 3개: 일당·정산, 3D 스캔, 자재 물량).
 */
const TOOL_PICKS: ToolPick[] = [
  {
    key: 'pay',
    icon: 'cash-outline',
    title: '일당 · 정산 계산기',
    benefit: '공수 · 식대 · 3.3% 공제 · VAT까지 하루 정산 한 번에',
  },
  {
    key: 'scan',
    icon: 'scan-outline',
    title: '3D 공간 스캔',
    benefit: '아이폰 프로 LiDAR로 방 벽 · 창문 · 문 치수를 자동으로',
  },
  {
    key: 'calc',
    icon: 'calculator-outline',
    title: '자재 물량 계산기',
    benefit: '도배지 · 타일 · 마루 · 페인트 필요 수량을 한 번에',
  },
  {
    key: 'mapping',
    icon: 'videocam-outline',
    title: '프로젝터 매핑',
    benefit: '프로젝터 화면을 벽면에 맞추는 매핑 · AI 코칭',
  },
  {
    key: 'unit',
    icon: 'resize-outline',
    title: '평 · 헤베 · 루베 계산기',
    benefit: '평 · ㎡ · ㎥ 변환과 1톤 트럭 대수까지 바로',
  },
  {
    key: 'tile',
    icon: 'grid-outline',
    title: '타일 · 마루 분할 계산기',
    benefit: '첫장 재단 치수와 필요 장수(+10%)를 한 번에',
  },
  {
    key: 'stair',
    icon: 'trending-up-outline',
    title: '계단 · 경사 계산기',
    benefit: '층고로 단수 · 단높이 · 경사각을 쾌적 범위까지',
  },
];

const COMMUNITY_KIND_LABEL: Record<CommunityKind, string> = {
  review: '작업후기',
  tip: '기술공유',
  market: '중고장터',
  promo: '셀프홍보',
};

export default function HomeScreen() {
  const router = useRouter();
  const { state, mode, blocked, refresh } = useApp();
  const [locOpen, setLocOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  // 홈 구성(관리자 콘솔 /api/home-config) — 못 받으면 기본 배치 · 기본 배너로 조용히 폴백
  const { config, reload: reloadConfig } = useHomeConfig();
  const { sections, heroBanner, menuVisuals, toolImages } = config;
  // 모션 = 관리자 콘솔 모션 ON && 기기 '동작 줄이기' 꺼져 있음
  const reduceMotion = useReduceMotion();
  const motion = config.motionEnabled && !reduceMotion;
  const infoCount = sections.find((s) => s.key === 'info')?.count ?? 3;
  const { items: infoItems, reload: reloadInfo } = useInfoFeed(Math.min(50, Math.max(1, infoCount)));

  // 당겨서 새로고침 — 실서버면 서버에서 다시 받아 온다 (현장 정보 · 홈 설정도 함께)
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
      dateFilter: '전체' as const,
    }),
    [state],
  );
  const jobItems = useMemo(() => filteredJobItems(previewState), [previewState]);
  const seekerItems = useMemo(() => sortedSeekerPosts(previewState, '추천순'), [previewState]);

  const blockedNames = useMemo(() => new Set(blocked.map((b) => b.name)), [blocked]);

  // 구인 · 구직을 최신순으로 섞어 한 목록으로 (탭의 무거운 카드 대신 홈용 가벼운 줄)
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

  // 커뮤니티 — 종류를 가리지 않고 최신 글 순으로
  const latestPosts = useMemo(
    () =>
      state.community
        .filter((p) => !blockedNames.has(p.author))
        .sort((a, b) => b.createdAt - a.createdAt),
    [state.community, blockedNames],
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

  // 히어로 배너 CTA — 앱 내부 경로('/…')는 라우터로, https 주소는 외부 브라우저로
  const goHeroCta = () => {
    const target = safeCtaTarget(heroBanner.ctaRoute);
    if (!target) return;
    if (target.kind === 'external') {
      Linking.openURL(target.url).catch(() => {});
      return;
    }
    try {
      router.push(target.path as never);
    } catch {
      goTools();
    }
  };

  const renderSection = (sec: HomeSectionConfig) => {
    switch (sec.key) {
      case 'info':
        // 정보가 없으면(서버 미배포 · 실패 · 빈 목록) 섹션을 조용히 숨긴다
        if (infoItems.length === 0) return null;
        return (
          <HomeNews key="info" items={infoItems} count={sec.count} onMore={() => router.push('/info' as never)} />
        );
      case 'tools':
        return (
          <ToolSection
            key="tools"
            count={sec.count}
            onOpen={goTools}
            visuals={menuVisuals}
            toolImages={toolImages}
          />
        );
      case 'jobs':
        return (
          <JobsSection
            key="jobs"
            dongName={dong.name}
            radiusKm={state.radiusKm}
            jobCount={jobItems.length}
            seekerCount={seekerItems.length}
            rows={hireRows.slice(0, sec.count)}
            onMoreJobs={() => goJobs('jobs')}
            onMoreSeekers={() => goJobs('seekers')}
            onOpenRow={(row) => {
              if (row.kind === 'job') router.push(`/job/${row.job.id}`);
              else goJobs('seekers');
            }}
          />
        );
      case 'community':
        return (
          <CommunitySection
            key="community"
            posts={latestPosts.slice(0, sec.count)}
            onMore={() => goCommunity()}
            onOpenPost={(kind) => goCommunity(kind)}
            onMorePost={(p) =>
              setReportTarget({ id: p.id, author: p.author, targetType: 'community', label: p.title })
            }
          />
        );
      default:
        return null;
    }
  };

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
          {/* 상단 바 — 라임 로고 옆에 동네 · 반경, 오른쪽에 알림 종(숫자 뱃지) */}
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

          {/* 대시보드 섹션 — 순서 · 표시 여부 · 개수 · 모션 · 배너 · 메뉴 비주얼은 관리자 콘솔(/api/home-config) 설정을 따른다 */}
          {heroBanner.enabled ? (
            <Reveal enabled={motion} index={0}>
              <HeroBanner banner={heroBanner} motion={motion} onPressCta={goHeroCta} />
            </Reveal>
          ) : null}

          {sections
            .filter((s) => s.visible)
            .map((sec, i) => (
              <Reveal key={sec.key} enabled={motion} index={(heroBanner.enabled ? 1 : 0) + i}>
                {renderSection(sec)}
              </Reveal>
            ))}

          <BrandFoot />
        </ScrollView>
      </SafeAreaView>

      <RegisterFab />
      <LocationSheet visible={locOpen} onClose={() => setLocOpen(false)} />
      <PostActionSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </View>
  );
}

/* ───────────── 섹션: 이거 사용해 보세요 (도구) ───────────── */

function ToolSection({
  count,
  onOpen,
  visuals,
  toolImages,
}: {
  count: number;
  onOpen: (tool?: string) => void;
  visuals: HomeMenuVisuals;
  toolImages: Record<string, string>;
}) {
  const picks = TOOL_PICKS.slice(0, Math.max(0, count));
  if (picks.length === 0) return null;
  const showImages = visuals.showImages;
  const visualStyle = visuals.style;

  return (
    <View>
      <SectionHead title="이거 사용해 보세요" sub="현장에서 바로 쓰는 라임 도구">
        <MoreLink label="도구 전체" onPress={() => onOpen()} a11y="도구 전체 보기" />
      </SectionHead>

      {/* photo(사진 강조): 일러스트를 크게 깔고 아래 어두운 그라데이션 위에 제목 · 설명 */}
      {showImages && visualStyle === 'photo' ? (
        <View style={styles.photoList}>
          {picks.map((t) => {
            const src = toolImageSource(t.key, toolImages);
            return src ? (
              <PhotoToolCard key={t.key} tool={t} source={src} onPress={() => onOpen(t.key)} />
            ) : (
              <View key={t.key} style={styles.photoFallback}>
                <IconToolRow tool={t} onPress={() => onOpen(t.key)} divider={false} />
              </View>
            );
          })}
        </View>
      ) : (
        <View style={styles.groupCard}>
          {picks.map((t, i) => {
            const src = showImages ? toolImageSource(t.key, toolImages) : null;
            return (
              <PressableScale
                key={t.key}
                onPress={() => onOpen(t.key)}
                style={[styles.compactRow, i < picks.length - 1 && styles.rowDivider]}
                accessibilityRole="button"
                accessibilityLabel={`${t.title} — ${t.benefit}`}>
                {src ? (
                  visualStyle === 'minimal' ? (
                    <View style={styles.toolThumbMinimal}>
                      <Image source={src} style={styles.toolThumbImage} contentFit="cover" transition={180} />
                    </View>
                  ) : (
                    <View style={styles.toolThumbGlowWrap}>
                      <View style={styles.toolThumbGlowClip}>
                        <Image source={src} style={styles.toolThumbImage} contentFit="cover" transition={180} />
                        <LinearGradient
                          colors={['rgba(200,255,62,0.22)', 'rgba(13,15,12,0.02)']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 1 }}
                          style={styles.toolThumbOverlay}
                          pointerEvents="none"
                        />
                      </View>
                    </View>
                  )
                ) : (
                  <View style={styles.toolIcon}>
                    <Ionicons name={t.icon} size={20} color={colors.limeInk} />
                  </View>
                )}
                <View style={styles.compactBody}>
                  <Text style={styles.compactTitle} numberOfLines={1}>
                    {t.title}
                  </Text>
                  <Text style={styles.compactMetaWrap} numberOfLines={2}>
                    {t.benefit}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.ink4} />
              </PressableScale>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** 이미지가 없는 도구용 줄 (photo 스타일에서 일러스트가 없을 때만) */
function IconToolRow({ tool, onPress, divider }: { tool: ToolPick; onPress: () => void; divider: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      style={[styles.compactRow, divider && styles.rowDivider]}
      accessibilityRole="button"
      accessibilityLabel={`${tool.title} — ${tool.benefit}`}>
      <View style={styles.toolIcon}>
        <Ionicons name={tool.icon} size={20} color={colors.limeInk} />
      </View>
      <View style={styles.compactBody}>
        <Text style={styles.compactTitle} numberOfLines={1}>
          {tool.title}
        </Text>
        <Text style={styles.compactMetaWrap} numberOfLines={2}>
          {tool.benefit}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.ink4} />
    </PressableScale>
  );
}

/** photo(사진 강조) 스타일 도구 카드 — 일러스트 배경 + 아래 어두운 그라데이션 + 제목/설명 */
function PhotoToolCard({
  tool,
  source,
  onPress,
}: {
  tool: ToolPick;
  source: HomeImageSource;
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={styles.photoCard}
      accessibilityRole="button"
      accessibilityLabel={`${tool.title} — ${tool.benefit}`}>
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={220} />
      <LinearGradient
        colors={['rgba(7,9,7,0.04)', 'rgba(7,9,7,0.5)', 'rgba(7,9,7,0.95)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.photoBody}>
        <View style={styles.photoTitleRow}>
          <View style={styles.photoIconChip}>
            <Ionicons name={tool.icon} size={15} color={HERO_LIME} />
          </View>
          <Text style={styles.photoTitle} numberOfLines={1}>
            {tool.title}
          </Text>
        </View>
        <Text style={styles.photoBenefit} numberOfLines={2}>
          {tool.benefit}
        </Text>
      </View>
      <View style={styles.photoChevron}>
        <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
      </View>
    </PressableScale>
  );
}

/* ───────────── 홈 히어로 배너 ───────────── */

function HeroBanner({
  banner,
  motion,
  onPressCta,
}: {
  banner: HomeHeroBanner;
  motion: boolean;
  onPressCta: () => void;
}) {
  // LIVE 점의 잔잔한 호흡 (모션 켜졌을 때만)
  const dot = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!motion) {
      dot.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(dot, {
          toValue: 0.2,
          duration: 850,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
        Animated.timing(dot, {
          toValue: 1,
          duration: 850,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [motion, dot]);

  const showCta = !!banner.ctaLabel && !!safeCtaTarget(banner.ctaRoute);

  return (
    <View style={styles.hero}>
      <Image
        source={heroImageSource(banner.imageUrl)}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={motion ? 420 : 0}
      />
      <LinearGradient
        colors={['rgba(7,9,7,0.1)', 'rgba(7,9,7,0.58)', 'rgba(7,9,7,0.95)']}
        locations={[0, 0.46, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.heroBody}>
        {banner.badge ? (
          <View style={styles.heroBadge}>
            <Animated.View style={[styles.heroLiveDot, { opacity: dot }]} />
            <Text style={styles.heroBadgeText} numberOfLines={1}>
              {banner.badge}
            </Text>
          </View>
        ) : null}
        <Text style={styles.heroTitle} numberOfLines={3}>
          {banner.title}
        </Text>
        {banner.subtitle ? (
          <Text style={styles.heroSub} numberOfLines={2}>
            {banner.subtitle}
          </Text>
        ) : null}
        {showCta ? (
          <PressableScale
            onPress={onPressCta}
            haptic="medium"
            pressedScale={0.96}
            style={styles.heroCta}
            accessibilityRole="button"
            accessibilityLabel={banner.ctaLabel}>
            <Text style={styles.heroCtaText}>{banner.ctaLabel}</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.onLime} />
          </PressableScale>
        ) : null}
      </View>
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

/**
 * 섹션 등장 모션 — 부드러운 fade + 살짝 위로 rise, 섹션마다 index * 70ms 스태거 (340ms)
 * · motion 이 꺼져 있거나 '동작 줄이기'면 애니메이션 없이 그대로 그린다
 */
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
      duration: REVEAL_DURATION_MS,
      delay: Math.min(8, index) * REVEAL_STAGGER_MS,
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
        transform: [
          {
            translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }),
          },
        ],
      }}>
      {children}
    </Animated.View>
  );
}

/* ───────────── 섹션: 구인구직 한눈에 ───────────── */

function JobsSection({
  dongName,
  radiusKm,
  jobCount,
  seekerCount,
  rows,
  onMoreJobs,
  onMoreSeekers,
  onOpenRow,
}: {
  dongName: string;
  radiusKm: number;
  jobCount: number;
  seekerCount: number;
  rows: HireRow[];
  onMoreJobs: () => void;
  onMoreSeekers: () => void;
  onOpenRow: (row: HireRow) => void;
}) {
  return (
    <View>
      <SectionHead
        title="구인구직"
        sub={`${dongName} ${formatRadiusLabel(radiusKm)} · 최근 올라온 글`}>
        <MoreLink label="더보기" onPress={onMoreJobs} a11y="구인구직 더보기" />
      </SectionHead>

      <View style={styles.countRow}>
        <PressableScale
          onPress={onMoreJobs}
          haptic="selection"
          style={[styles.countChip, styles.countChipJob]}
          accessibilityRole="button"
          accessibilityLabel={`구인 ${jobCount}건 보기`}>
          <Text style={[styles.countText, styles.countTextJob]}>구인 {jobCount}</Text>
        </PressableScale>
        <PressableScale
          onPress={onMoreSeekers}
          haptic="selection"
          style={styles.countChip}
          accessibilityRole="button"
          accessibilityLabel={`구직 ${seekerCount}건 보기`}>
          <Text style={styles.countText}>구직 {seekerCount}</Text>
        </PressableScale>
      </View>

      {rows.length === 0 ? (
        <EmptyLine text="내 주변에 올라온 구인 · 구직글이 없어요." />
      ) : (
        <View style={styles.groupCard}>
          {rows.map((row, i) => (
            <PressableScale
              key={row.key}
              onPress={() => onOpenRow(row)}
              style={[styles.compactRow, i < rows.length - 1 && styles.rowDivider]}
              accessibilityRole="button"
              accessibilityLabel={
                row.kind === 'job' ? `구인 ${row.job.title}` : `구직 ${row.post.title}`
              }>
              <KindTag kind={row.kind} />
              <View style={styles.compactBody}>
                <Text style={styles.compactTitle} numberOfLines={2}>
                  {row.kind === 'job' ? row.job.title : row.post.title}
                </Text>
                <Text style={styles.compactMeta} numberOfLines={1}>
                  {row.kind === 'job' ? jobMeta(row) : seekerMeta(row.post)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.ink4} />
            </PressableScale>
          ))}
        </View>
      )}
    </View>
  );
}

function jobMeta(row: Extract<HireRow, { kind: 'job' }>): string {
  const { job, distanceKm } = row;
  return [
    formatPay(job.payType, job.payAmount),
    `${job.dong} ${distanceKm.toFixed(1)}km`,
    startInLabel(job.startInDays),
    timeAgo(job.minsAgo),
  ].join(' · ');
}

function seekerMeta(p: SeekerPost): string {
  const pay = p.payType === '협의' ? '급여 협의' : `희망 ${formatPay(p.payType, p.payAmount)}`;
  return [
    pay,
    `${p.process} · ${p.role}`,
    `경력 ${p.careerYears}년`,
    p.dong,
    ago(p.createdAt),
  ].join(' · ');
}

function KindTag({ kind }: { kind: 'job' | 'seeker' }) {
  const isJob = kind === 'job';
  return (
    <View style={[styles.kindTag, isJob ? styles.kindTagJob : styles.kindTagSeeker]}>
      <Text style={[styles.kindTagText, isJob && styles.kindTagTextJob]}>
        {isJob ? '구인' : '구직'}
      </Text>
    </View>
  );
}

/* ───────────── 섹션: 커뮤니티 최신 ───────────── */

function CommunitySection({
  posts,
  onMore,
  onOpenPost,
  onMorePost,
}: {
  posts: CommunityPost[];
  onMore: () => void;
  onOpenPost: (kind: CommunityKind) => void;
  onMorePost: (p: CommunityPost) => void;
}) {
  return (
    <View>
      <SectionHead title="커뮤니티 최신" sub="작업후기 · 기술공유 · 중고장터 · 셀프홍보">
        <MoreLink label="더보기" onPress={onMore} a11y="커뮤니티 더보기" />
      </SectionHead>

      {posts.length === 0 ? (
        <EmptyLine text="아직 올라온 커뮤니티 글이 없어요." />
      ) : (
        <View style={styles.groupCard}>
          {posts.map((p, i) => (
            <PressableScale
              key={p.id}
              onPress={() => onOpenPost(p.kind)}
              style={[styles.communityRow, i < posts.length - 1 && styles.rowDivider]}
              accessibilityRole="button"
              accessibilityLabel={`${COMMUNITY_KIND_LABEL[p.kind]} ${p.title}`}>
              <View style={styles.postTop}>
                <KindChip kind={p.kind} />
                {p.mine ? (
                  <View style={styles.mineTag}>
                    <Text style={styles.mineTagText}>내 글</Text>
                  </View>
                ) : null}
                <View style={{ flex: 1 }} />
                {!p.mine ? (
                  <PressableScale
                    onPress={() => onMorePost(p)}
                    haptic="selection"
                    hitSlop={10}
                    style={styles.postMore}
                    accessibilityRole="button"
                    accessibilityLabel="신고 또는 차단">
                    <Ionicons name="ellipsis-horizontal" size={18} color={colors.ink4} />
                  </PressableScale>
                ) : null}
              </View>
              <Text style={styles.compactTitle} numberOfLines={2}>
                {p.title}
              </Text>
              <View style={styles.postMetaRow}>
                <Text style={[styles.compactMeta, styles.compactMetaFlat, { flexShrink: 1 }]} numberOfLines={1}>
                  {p.author} · {ago(p.createdAt)}
                </Text>
                <Ionicons name="heart-outline" size={13} color={colors.ink4} />
                <Text style={[styles.compactMeta, styles.compactMetaFlat]}>{p.likes}</Text>
                <Ionicons name="chatbubble-outline" size={12} color={colors.ink4} />
                <Text style={[styles.compactMeta, styles.compactMetaFlat]}>{p.comments}</Text>
              </View>
            </PressableScale>
          ))}
        </View>
      )}
    </View>
  );
}

function KindChip({ kind }: { kind: CommunityKind }) {
  const promo = kind === 'promo';
  return (
    <View style={[styles.kindChip, promo && styles.kindChipPromo]}>
      <Text style={[styles.kindChipText, promo && styles.kindChipTextPromo]}>
        {COMMUNITY_KIND_LABEL[kind]}
      </Text>
    </View>
  );
}

/* ───────────── 공용 부품 ───────────── */

/** 섹션 헤드 — 제목 · 요약 + 오른쪽 링크 */
function SectionHead({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.secHead}>
      <View style={{ flex: 1 }}>
        <Text style={styles.secTitle}>{title}</Text>
        {sub ? (
          <Text style={styles.secSub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function MoreLink({ label, onPress, a11y }: { label: string; onPress: () => void; a11y: string }) {
  return (
    <PressableScale
      onPress={onPress}
      hitSlop={8}
      style={styles.moreBtn}
      accessibilityRole="button"
      accessibilityLabel={a11y}>
      <Text style={styles.moreText}>{label}</Text>
      <Ionicons name="chevron-forward" size={14} color={colors.limeInk} />
    </PressableScale>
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

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    safe: { flex: 1 },
    content: {
      paddingHorizontal: 16,
      paddingTop: 4,
      paddingBottom: 120,
    },
    /* ── 히어로 배너 ── */
    hero: {
      marginTop: 8,
      borderRadius: radius.xl,
      overflow: 'hidden',
      backgroundColor: '#0D0F0C',
      borderWidth: 1,
      borderColor: colors.cardAccent,
      minHeight: 236,
      justifyContent: 'flex-end',
    },
    heroBody: {
      paddingHorizontal: 18,
      paddingTop: 24,
      paddingBottom: 18,
      alignItems: 'flex-start',
    },
    heroBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(7,9,7,0.55)',
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.5)',
      marginBottom: 12,
    },
    heroLiveDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: HERO_LIME,
    },
    heroBadgeText: {
      fontSize: 11.5,
      lineHeight: 15,
      fontWeight: '800',
      letterSpacing: 0.4,
      color: HERO_LIME,
    },
    heroTitle: {
      fontSize: 27,
      lineHeight: 34,
      fontWeight: '900',
      letterSpacing: -0.9,
      color: '#FFFFFF',
    },
    heroSub: {
      fontSize: 13.5,
      lineHeight: 19,
      fontWeight: '600',
      color: 'rgba(255,255,255,0.82)',
      marginTop: 7,
    },
    heroCta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 42,
      paddingHorizontal: 18,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
      marginTop: 14,
    },
    heroCtaText: {
      fontSize: 14.5,
      lineHeight: 19,
      fontWeight: '800',
      letterSpacing: -0.2,
      color: colors.onLime,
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
      marginTop: 22,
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
    countRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 10,
    },
    countChip: {
      minHeight: 34,
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    countChipJob: {
      backgroundColor: colors.limeDim,
      borderColor: colors.cardAccent,
    },
    countText: {
      ...type.chip,
      fontSize: 13,
      color: colors.ink2,
    },
    countTextJob: { color: colors.limeInk },
    groupCard: {
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    compactRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    communityRow: {
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    rowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.line,
    },
    compactBody: { flex: 1, minWidth: 0 },
    compactTitle: {
      ...type.cardTitle,
      fontSize: 15.5,
      lineHeight: 21,
    },
    compactMeta: {
      ...type.small,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.ink3,
      marginTop: 4,
    },
    compactMetaFlat: { marginTop: 0 },
    compactMetaWrap: {
      ...type.small,
      fontSize: 13,
      lineHeight: 18,
      color: colors.ink3,
      marginTop: 3,
    },
    toolIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    /* lime-glow(라임 글로우): 썸네일 둘레에 은은한 라임 글로우 */
    toolThumbGlowWrap: {
      width: 60,
      height: 60,
      borderRadius: 15,
      shadowColor: HERO_LIME,
      shadowOpacity: 0.42,
      shadowRadius: 9,
      shadowOffset: { width: 0, height: 0 },
      elevation: 5,
    },
    toolThumbGlowClip: {
      flex: 1,
      borderRadius: 15,
      overflow: 'hidden',
      backgroundColor: '#0D0F0C',
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    toolThumbOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      borderRadius: 15,
    },
    /* minimal(미니멀): 작고 납작한 썸네일 — 글로우 · 장식 없음 */
    toolThumbMinimal: {
      width: 44,
      height: 44,
      borderRadius: 10,
      overflow: 'hidden',
      backgroundColor: '#0D0F0C',
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    toolThumbImage: { width: '100%', height: '100%' },
    /* photo(사진 강조): 일러스트를 크게 깔은 카드 */
    photoList: { gap: 10 },
    photoCard: {
      height: 128,
      borderRadius: radius.xl,
      overflow: 'hidden',
      backgroundColor: '#0D0F0C',
      borderWidth: 1,
      borderColor: colors.cardAccent,
      justifyContent: 'flex-end',
    },
    photoFallback: {
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    photoBody: {
      paddingHorizontal: 16,
      paddingBottom: 12,
      paddingRight: 40,
    },
    photoTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    photoIconChip: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(7,9,7,0.6)',
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.5)',
    },
    photoTitle: {
      flexShrink: 1,
      color: '#FFFFFF',
      fontSize: 17,
      lineHeight: 23,
      fontWeight: '900',
      letterSpacing: -0.4,
    },
    photoBenefit: {
      color: 'rgba(255,255,255,0.8)',
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '500',
      marginTop: 4,
    },
    photoChevron: {
      position: 'absolute',
      right: 14,
      bottom: 14,
    },
    kindTag: {
      height: 26,
      minWidth: 42,
      paddingHorizontal: 8,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kindTagJob: { backgroundColor: colors.lime },
    kindTagSeeker: {
      backgroundColor: colors.surface3,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    kindTagText: {
      ...type.chip,
      fontSize: 12.5,
      color: colors.ink,
    },
    kindTagTextJob: { color: colors.onLime },
    kindChip: {
      height: 22,
      paddingHorizontal: 8,
      borderRadius: 6,
      backgroundColor: colors.surface3,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kindChipPromo: {
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    kindChipText: {
      ...type.badge,
      fontSize: 11.5,
      color: colors.ink2,
    },
    kindChipTextPromo: { color: colors.limeInk },
    postTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 5,
    },
    postMore: { padding: 2 },
    postMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 5,
    },
    mineTag: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    mineTagText: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.limeInk },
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
    foot: { alignItems: 'center', marginTop: 26, marginBottom: 8 },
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
  }),
);
