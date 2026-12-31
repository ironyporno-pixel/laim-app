import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Animated, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/BottomSheet';
import { GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import {
  AboutCard,
  BizInfoCard,
  HistoryCard,
  PortfolioCard,
  ReactionsCard,
  ReputationCard,
  ResultsCard,
  SelfProjectCard,
  SpecialtiesCard,
  type HistoryTabKey,
} from '@/components/profile/ProfileCards';
import { ProfileEditSheet } from '@/components/profile/ProfileEditSheet';
import { PortfolioViewer } from '@/components/profile/ProfilePortfolioViewer';
import { apiDeletePortfolioItem, apiGetPublicProfile, getStoredToken } from '@/api/client';
import { useLayout } from '@/hooks/useLayout';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import {
  chatPlanForProfile,
  countReviewTags,
  normalizePublicProfile,
  profileShareUrl,
  type PublicPortfolioItem,
  type PublicProfileResponse,
} from '@/domain/publicProfile';
import {
  heroChips,
  profileHeadline,
  profileVariantOf,
  specialtyChips,
  variantSpec,
  type ProfileSectionKind,
  type ProfileVariant,
} from '@/domain/profileVariant';
import { useApp } from '@/store/AppStore';
import { GLASS } from '@/theme/spatial';
import { colors } from '@/theme/tokens';

/**
 * 개인 프로필 페이지 v2 (2026-12-31 — 시안 3종 반영)
 *
 *  · 히어로 고정 배경(커버 사진 · 없으면 유형별 기본 다크 그라데이션) 위로
 *    다크 에메랄드 반투명 유리 카드가 스크롤에 따라 스르륵 올라온다 (배경 패럴랙스 + 딤).
 *  · 포지션은 기존 회원 유형을 domain/profileVariant.ts 한 곳에서 3가지 레이아웃으로 옮겨 쓴다:
 *      작업자(worker)   — 포트폴리오 · 받은 평판 · 소개 · 작업 이력
 *      업체(company)    — 시공 사례 · 시공 분야 · 받은 평판 · 소개 · 사업자 정보 · 작업 이력
 *      셀프 소비자(self) — 공사 기록 · 결과 사진 · 받은 반응 · 소개 · 작업 이력
 *  · 본인이면 우상단에 [꾸미기] — 커버·소개·시공 분야·공사 기록·포트폴리오를 편집한다.
 *  · 타인 프로필이면 하단에 [채팅하기] — 기존 동선(열린 방 → 공고 → 구직글 → 안내) 그대로.
 *  · 기존 기능 보존: 공개 범위(탈퇴·정지 404 · 익명 글 비노출), 공고·구직글·커뮤니티 상세 연결.
 */
export function PublicProfileScreen({ data }: { data: PublicProfileResponse }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const reduceMotion = useReduceMotion();
  const { state, notify } = useApp();

  const [snap, setSnap] = useState<PublicProfileResponse>(data);
  useEffect(() => {
    setSnap(data);
  }, [data]);

  const { profile, counts, mine } = snap;
  const variant: ProfileVariant = useMemo(() => profileVariantOf(profile), [profile]);
  const spec = variantSpec(variant);
  const headline = useMemo(() => profileHeadline({ headline: snap.headline, profile }), [snap.headline, profile]);
  const chips = useMemo(() => heroChips(profile, variant), [profile, variant]);
  const tagCounts = useMemo(
    () => (snap.reviewTagCounts.length ? snap.reviewTagCounts : countReviewTags(snap.reviews)),
    [snap.reviewTagCounts, snap.reviews],
  );

  const gutter = layout.gutter;
  const maxColumn = layout.phone ? 640 : 680;
  const gridCols = layout.phone ? 2 : 3;

  const [histTab, setHistTab] = useState<HistoryTabKey>(() => (counts.jobs > 0 || snap.jobs.length ? 'jobs' : counts.seekerPosts > 0 ? 'seekers' : 'posts'));
  const [editOpen, setEditOpen] = useState(false);
  const [viewer, setViewer] = useState<null | 'portfolio' | 'results'>(null);
  const [viewerItems, setViewerItems] = useState<PublicPortfolioItem[]>([]);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

  /* ── 스크롤에 따른 배경 패럴랙스 · 딤 ── */
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: Platform.OS !== 'web',
      }),
    [scrollY],
  );
  const bgScale = reduceMotion ? 1.04 : scrollY.interpolate({ inputRange: [-120, 0, 420], outputRange: [1.16, 1.06, 1.0], extrapolate: 'clamp' });
  const bgTranslateY = reduceMotion ? 0 : scrollY.interpolate({ inputRange: [0, 420], outputRange: [0, 84], extrapolate: 'clamp' });
  const dimOpacity = reduceMotion ? 0.24 : scrollY.interpolate({ inputRange: [0, 130, 340], outputRange: [0, 0.2, 0.68], extrapolate: 'clamp' });
  const scrimOpacity = reduceMotion ? 0.55 : scrollY.interpolate({ inputRange: [0, 110], outputRange: [0.3, 1], extrapolate: 'clamp' });

  /* ── 서버에서 다시 읽기 (꾸미기 저장 · 포트폴리오 삭제 뒤) ── */
  const refresh = useCallback(async () => {
    try {
      const res = await apiGetPublicProfile(profile.userId, getStoredToken());
      const next = normalizePublicProfile(res);
      if (next) setSnap(next);
    } catch {
      // 실패하면 화면의 값을 그대로 둔다
    }
  }, [profile.userId]);

  /* ── 전체 보기 (포트폴리오 · 결과 사진) ── */
  const openViewer = useCallback(
    async (kind: 'portfolio' | 'results') => {
      const base = snap.portfolioItems;
      setViewer(kind);
      if (snap.counts.portfolio <= base.length) {
        setViewerItems(base);
        return;
      }
      setViewerItems(base);
      setViewerLoading(true);
      try {
        const res = await apiGetPublicProfile(profile.userId, getStoredToken(), { portfolioOffset: 0, portfolioLimit: 24 });
        const next = normalizePublicProfile(res);
        if (next) setViewerItems(next.portfolioItems);
      } catch {
        // 이미 가진 첫 페이지만이라도 보여 준다
      } finally {
        setViewerLoading(false);
      }
    },
    [snap.portfolioItems, snap.counts.portfolio, profile.userId],
  );

  const deleteFromViewer = useCallback(
    async (id: string) => {
      const token = getStoredToken();
      if (!token) return;
      try {
        await apiDeletePortfolioItem(token, id);
        setViewerItems((prev) => prev.filter((x) => x.id !== id));
        await refresh();
        notify('사진을 지웠어요');
      } catch (err) {
        notify(err instanceof Error ? err.message : '사진을 지우지 못했어요.');
      }
    },
    [refresh, notify],
  );

  /* ── 공유 ── */
  const share = useCallback(async () => {
    const url = profileShareUrl(profile.userId);
    try {
      if (Platform.OS === 'web') {
        await Clipboard.setStringAsync(url);
        notify('프로필 링크를 복사했어요');
      } else {
        await Share.share({ message: `${profile.name}님의 라임 프로필\n${url}`, url });
      }
    } catch {
      // 공유 시트를 닫으면 아무 일도 하지 않는다
    }
  }, [profile.userId, profile.name, notify]);

  /* ── 채팅하기 (기존 동선 그대로) ── */
  const chatPlan = useMemo(
    () => chatPlanForProfile(state.rooms, profile.userId, { jobs: snap.jobs, seekerPosts: snap.seekerPosts }),
    [state.rooms, profile.userId, snap.jobs, snap.seekerPosts],
  );
  const pressChat = () => {
    if (chatPlan.kind === 'room') {
      router.push(`/room/${chatPlan.roomId}` as never);
      return;
    }
    if (chatPlan.kind === 'none') {
      notify(`${profile.name}님과는 아직 열린 채팅방이 없어요. 공고·구직글이 올라오면 대화를 걸 수 있어요.`);
      return;
    }
    setChatOpen(true);
  };
  const openChatEntry = () => {
    setChatOpen(false);
    if (chatPlan.kind === 'job') router.push(`/job/${chatPlan.jobId}` as never);
    else if (chatPlan.kind === 'seeker') router.push(`/seeker-detail/${chatPlan.seekerId}` as never);
  };

  const trustLine = `신뢰도 ${profile.temp.toFixed(1)}° · 완료 ${profile.completedJobs}건 · 재호출 ${profile.rehires}회 · 응답률 ${profile.responseRate}%`;
  const portfolioTotal = Math.max(counts.portfolio, snap.portfolioItems.length);
  const verified = profile.verifiedPhone || profile.verifiedBiz;

  const emptyPortfolioText = variant === 'company' ? '아직 시공 사례가 없어요' : variant === 'self' ? '아직 결과 사진이 없어요' : '아직 포트폴리오 사진이 없어요';

  const renderSection = (kind: ProfileSectionKind) => {
    switch (kind) {
      case 'portfolio':
        return (
          <PortfolioCard
            key={kind}
            title={spec.portfolioTitle}
            unit={spec.portfolioUnit}
            items={snap.portfolioItems}
            total={portfolioTotal}
            columns={gridCols}
            captionMode={variant === 'company'}
            emptyText={emptyPortfolioText}
            emptyIcon="images-outline"
            mine={mine}
            onOpenAll={() => void openViewer('portfolio')}
            onOpenItem={() => void openViewer('portfolio')}
            onAdd={mine ? () => setEditOpen(true) : undefined}
          />
        );
      case 'specialties':
        return (
          <SpecialtiesCard
            key={kind}
            chips={specialtyChips(snap.specialties, profile.processes)}
            mine={mine}
            onEdit={() => setEditOpen(true)}
          />
        );
      case 'selfProject':
        return <SelfProjectCard key={kind} selfProject={snap.selfProject} mine={mine} onEdit={() => setEditOpen(true)} />;
      case 'results':
        return (
          <ResultsCard
            key={kind}
            items={snap.portfolioItems}
            total={portfolioTotal}
            reactions={snap.reactions}
            mine={mine}
            onOpenAll={() => void openViewer('results')}
            onOpenItem={() => void openViewer('results')}
            onAdd={mine ? () => setEditOpen(true) : undefined}
          />
        );
      case 'reputation':
        return (
          <ReputationCard key={kind} rating={snap.rating} tagCounts={tagCounts} reviews={snap.reviews} trustLine={trustLine} />
        );
      case 'reactions':
        return <ReactionsCard key={kind} rating={snap.rating} tagCounts={tagCounts} reviews={snap.reviews} />;
      case 'about':
        if (!profile.bio && !profile.equipment) return null;
        return <AboutCard key={kind} bio={profile.bio} equipment={profile.equipment} />;
      case 'bizInfo':
        return (
          <BizInfoCard
            key={kind}
            name={profile.name}
            accountType={profile.accountType}
            role={profile.role}
            dong={profile.dong}
            verifiedBiz={profile.verifiedBiz}
            verifiedPhone={profile.verifiedPhone}
            completedJobs={profile.completedJobs}
            responseRate={profile.responseRate}
          />
        );
      case 'history':
        return (
          <HistoryCard
            key={kind}
            tab={histTab}
            onTab={setHistTab}
            jobs={snap.jobs}
            seekerPosts={snap.seekerPosts}
            posts={snap.posts}
            counts={{ jobs: counts.jobs, seekerPosts: counts.seekerPosts, posts: counts.posts }}
            onOpenJob={(id) => router.push(`/job/${id}` as never)}
            onOpenSeeker={(id) => router.push(`/seeker-detail/${id}` as never)}
            onOpenPost={(id) => router.push(`/post/${id}` as never)}
          />
        );
      default:
        return null;
    }
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        {/* 히어로 고정 배경 — 스크롤과 무관하게 뒤에 남고, 스크롤하면 살짝 줄며 어두워진다 */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: bgTranslateY }, { scale: bgScale }] }]}>
            {snap.coverUrl ? (
              <Image source={{ uri: snap.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
            ) : (
              <LinearGradient colors={[...spec.coverGradient]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill}>
                <LinearGradient colors={[spec.coverGlow, 'rgba(0,0,0,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 0.7 }} style={StyleSheet.absoluteFill} />
              </LinearGradient>
            )}
            {/* 히어로 아래로 갈수록 깊은 옵시디언 — 카드 뒤에서는 사진이 은은하게만 비친다 (시안과 같은 어두운 유리) */}
            <LinearGradient
              colors={['rgba(5,6,8,0.22)', 'rgba(5,6,8,0.16)', 'rgba(5,6,8,0.80)', 'rgba(5,6,8,0.95)', '#050608']}
              locations={[0, 0.12, 0.24, 0.38, 1]}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, styles.dimLayer, { opacity: dimOpacity }]} />
        </View>

        {/* 스크롤로 카드가 올라와도 워드마크·버튼이 읽히게 — 스크롤할수록 위쪽 막이 더 진해진다 */}
        <Animated.View pointerEvents="none" style={[styles.topScrim, { height: insets.top + 104, opacity: scrimOpacity }]}>
          <LinearGradient
            colors={['rgba(5,6,8,0.98)', 'rgba(5,6,8,0.96)', 'rgba(5,6,8,0.72)', 'rgba(5,6,8,0)']}
            locations={[0, 0.78, 0.92, 1]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        {/* 상단 바 — 워드마크 · 뒤로 · 공유 · (본인) 꾸미기 */}
        <View pointerEvents="box-none" style={[styles.topOuter, { paddingTop: insets.top + 6 }]}>
          <View style={[styles.topInner, { paddingHorizontal: gutter, maxWidth: maxColumn + gutter * 2 }]}>
            <View style={styles.brandRow} pointerEvents="none">
              <Text style={styles.brandText}>LAIM</Text>
              <View style={styles.brandDot} />
            </View>
            <View style={styles.topActions}>
              <TopIconButton icon="chevron-back" label="뒤로" onPress={() => router.back()} />
              <TopIconButton icon="share-outline" label="공유" onPress={() => void share()} />
              {mine ? <TopIconButton icon="color-wand-outline" label="프로필 꾸미기" onPress={() => setEditOpen(true)} highlight /> : null}
            </View>
          </View>
        </View>

        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: (mine ? 40 : 112) + insets.bottom }}>
          {/* 히어로 — 배경 위 아바타 · 이름 · 포지션 배지 · 태그 · 한 줄 소개 */}
          <View style={[styles.hero, { paddingTop: insets.top + 64, paddingHorizontal: gutter }]}>
            <View style={{ width: '100%', maxWidth: maxColumn, alignSelf: 'center' }}>
              {variant === 'company' ? (
                <>
                  <HeroAvatar uri={profile.photoUri} initial={profile.initial || profile.name.charAt(0)} shape="rounded" size={82} icon="business-outline" />
                  <View style={[styles.nameRow, { marginTop: 14 }]}>
                    <Text style={styles.name} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
                      {profile.name}
                    </Text>
                    {verified ? <Ionicons name="checkmark-circle" size={21} color={GLASS.lime} style={{ marginLeft: 5 }} /> : null}
                    {mine ? <MineTag /> : null}
                  </View>
                  <HeroChips badge={spec.badge} chips={chips} />
                  <Text style={styles.headline} lineBreakStrategyIOS="hangul-word">
                    {headline}
                  </Text>
                </>
              ) : (
                <View style={styles.personRow}>
                  <HeroAvatar uri={profile.photoUri} initial={profile.initial || profile.name.charAt(0)} shape="circle" size={92} />
                  <View style={{ flex: 1, minWidth: 0, marginLeft: 14 }}>
                    <View style={styles.nameRow}>
                      <Text style={styles.name} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
                        {profile.name}
                      </Text>
                      {verified ? <Ionicons name="checkmark-circle" size={21} color={GLASS.lime} style={{ marginLeft: 5 }} /> : null}
                      {mine ? <MineTag /> : null}
                    </View>
                    <HeroChips badge={spec.badge} chips={chips} />
                    <Text style={styles.headline} lineBreakStrategyIOS="hangul-word">
                      {headline}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </View>

          {/* 유리 카드 — 배경 위로 스르륵 올라온다 */}
          <View style={[styles.cards, { paddingHorizontal: gutter }]}>
            <View style={{ width: '100%', maxWidth: maxColumn, alignSelf: 'center', gap: 12 }}>
              {spec.sections.map(renderSection)}
              {mine ? (
                <PressableScale
                  onPress={() => setEditOpen(true)}
                  haptic="selection"
                  style={styles.footerEdit}
                  accessibilityRole="button"
                  accessibilityLabel="내 프로필 꾸미기">
                  <Ionicons name="color-wand-outline" size={17} color={GLASS.lime} />
                  <Text style={styles.footerEditText}>커버 사진 · 소개 · {spec.portfolioTitle} 꾸미기</Text>
                </PressableScale>
              ) : null}
            </View>
          </View>
        </Animated.ScrollView>

        {/* 하단 고정 [채팅하기] — 본인 프로필이면 숨긴다 */}
        {mine ? null : (
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14), paddingHorizontal: gutter }]}>
            <LinearGradient
              colors={['rgba(5,6,8,0)', '#050608']}
              pointerEvents="none"
              style={styles.bottomFade}
            />
            <PressableScale
              onPress={pressChat}
              haptic="medium"
              pressedScale={0.98}
              style={styles.chatBtn}
              accessibilityRole="button"
              accessibilityLabel={`${profile.name}님에게 채팅하기`}>
              <Ionicons name="chatbubble-ellipses-outline" size={20} color={GLASS.onLime} />
              <Text style={styles.chatBtnText}>채팅하기</Text>
            </PressableScale>
          </View>
        )}

        {/* 전체 보기 — 포트폴리오 · 결과 사진 */}
        <PortfolioViewer
          visible={viewer !== null}
          title={viewer === 'results' ? '결과 사진' : spec.portfolioTitle}
          unit={viewer === 'results' ? '장' : spec.portfolioUnit}
          total={Math.max(viewerItems.length, portfolioTotal)}
          items={viewerItems}
          loading={viewerLoading}
          mine={mine}
          captionMode={variant === 'company' || variant === 'self'}
          onClose={() => setViewer(null)}
          onDelete={deleteFromViewer}
          onAdd={
            mine
              ? () => {
                  setViewer(null);
                  setEditOpen(true);
                }
              : undefined
          }
        />

        {/* 내 프로필 꾸미기 시트 */}
        {mine ? (
          <ProfileEditSheet visible={editOpen} onClose={() => setEditOpen(false)} data={snap} variant={variant} onRefresh={refresh} />
        ) : null}

        {/* 채팅 시작 안내 시트 (기존 동선 그대로) */}
        <BottomSheet
          visible={chatOpen}
          onClose={() => setChatOpen(false)}
          title="채팅 시작하기"
          subtitle={`${profile.name}님에게 대화를 걸어요`}
          footer={
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <GhostButton label="닫기" onPress={() => setChatOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton
                label={chatPlan.kind === 'job' ? '공고 보기' : '구직글 보기'}
                icon={chatPlan.kind === 'job' ? 'briefcase-outline' : 'document-text-outline'}
                onPress={openChatEntry}
                style={{ flex: 1.5 }}
              />
            </View>
          }>
          <Text style={[styles.sheetText, { color: colors.ink2 }]} lineBreakStrategyIOS="hangul-word">
            {chatPlan.kind === 'job'
              ? `${profile.name}님이 올린 공고에 지원하면 채팅방이 열려 바로 대화할 수 있어요.`
              : `${profile.name}님의 구직글에서 「채팅으로 제안」을 보내면 채팅방이 열려요.`}
          </Text>
          <Text style={[styles.sheetHint, { color: colors.ink4 }]}>
            {chatPlan.kind === 'job' ? '공고를 열어 내용을 확인하고 지원해 보세요.' : '구직글을 열어 제안 급여와 가능일을 보내 보세요.'}
          </Text>
        </BottomSheet>
      </View>
    </SwipeBack>
  );
}

/* ───────────── 히어로 조각 ───────────── */

function TopIconButton({
  icon,
  label,
  onPress,
  highlight,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  highlight?: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      hitSlop={6}
      style={[styles.topBtn, highlight && styles.topBtnLime]}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <Ionicons name={icon} size={21} color="#FFFFFF" />
    </PressableScale>
  );
}

function HeroAvatar({
  uri,
  initial,
  shape,
  size,
  icon,
}: {
  uri: string | null;
  initial: string;
  shape: 'circle' | 'rounded';
  size: number;
  /** 사진이 없고 업체(라운드 사각)면 글자 대신 라임 아이콘 로고 */
  icon?: React.ComponentProps<typeof Ionicons>['name'];
}) {
  const radius = shape === 'circle' ? size / 2 : Math.round(size * 0.26);
  return (
    <View style={[styles.avatarRing, { width: size + 10, height: size + 10, borderRadius: radius + 5 }]}>
      <View style={[styles.avatarInner, { width: size, height: size, borderRadius: radius }]}>
        {uri ? (
          <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius }} contentFit="cover" transition={150} />
        ) : icon ? (
          <Ionicons name={icon} size={Math.round(size * 0.42)} color={GLASS.lime} />
        ) : (
          <Text style={styles.avatarInitial}>{initial}</Text>
        )}
      </View>
    </View>
  );
}

function MineTag() {
  return (
    <View style={styles.mineTag}>
      <Text style={styles.mineTagText}>내 프로필</Text>
    </View>
  );
}

function HeroChips({ badge, chips }: { badge: string; chips: string[] }) {
  return (
    <View style={styles.chipsRow}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{badge}</Text>
      </View>
      {chips.map((c, i) => (
        <View key={`${c}-${i}`} style={styles.heroChip}>
          <Text style={styles.heroChipText} numberOfLines={1}>
            {c}
          </Text>
        </View>
      ))}
    </View>
  );
}

/* ───────────── 찾을 수 없는 프로필 (없는 회원 · 탈퇴·정지 회원 404) ───────────── */

export function PublicProfileNotFound({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <SwipeBack>
      <View style={[styles.root, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
        <PressableScale onPress={onBack} haptic="selection" style={styles.topBtn} accessibilityRole="button" accessibilityLabel="뒤로">
          <Ionicons name="chevron-back" size={21} color="#FFFFFF" />
        </PressableScale>
        <View style={styles.notFound}>
          <Ionicons name="person-circle-outline" size={44} color={GLASS.text4} />
          <Text style={styles.notFoundTitle}>찾을 수 없는 프로필이에요</Text>
          <Text style={styles.notFoundText}>탈퇴했거나 더 이상 볼 수 없는 회원이에요.</Text>
        </View>
      </View>
    </SwipeBack>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: GLASS.bg },
  dimLayer: { backgroundColor: '#050608' },

  topScrim: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 9 },
  topOuter: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  topInner: { width: '100%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44 },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  brandText: { fontSize: 21, lineHeight: 27, fontWeight: '900', letterSpacing: 0.4, color: '#FFFFFF' },
  brandDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: GLASS.lime, marginLeft: 3, marginTop: 2 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,12,10,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  topBtnLime: { backgroundColor: 'rgba(200,255,62,0.16)', borderColor: 'rgba(200,255,62,0.65)' },

  hero: { paddingBottom: 30 },
  personRow: { flexDirection: 'row', alignItems: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'nowrap' },
  name: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.5, color: '#FFFFFF', flexShrink: 1 },
  mineTag: {
    marginLeft: 7,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(200,255,62,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.55)',
  },
  mineTagText: { fontSize: 11, lineHeight: 15, fontWeight: '800', color: GLASS.lime },

  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8 },
  badge: { height: 28, paddingHorizontal: 11, justifyContent: 'center', borderRadius: 999, backgroundColor: GLASS.lime },
  badgeText: { fontSize: 13, lineHeight: 17, fontWeight: '800', color: GLASS.onLime },
  heroChip: {
    height: 28,
    paddingHorizontal: 10,
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: 'rgba(8,12,10,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  heroChipText: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: '#E8EEEA' },
  headline: { fontSize: 13.5, lineHeight: 19, fontWeight: '500', color: '#E3EAE5', marginTop: 7 },

  avatarRing: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: GLASS.lime,
    backgroundColor: 'rgba(8,12,10,0.5)',
    shadowColor: GLASS.lime,
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  avatarInner: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(12,20,15,0.9)' },
  avatarInitial: { fontSize: 34, fontWeight: '800', color: GLASS.lime },

  cards: { marginTop: -6 },
  footerEdit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 16,
    backgroundColor: 'rgba(200,255,62,0.08)',
    borderWidth: 1,
    borderColor: GLASS.border,
  },
  footerEditText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: GLASS.lime },

  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 14,
    backgroundColor: '#050608',
    borderTopWidth: 1,
    borderTopColor: GLASS.border,
  },
  bottomFade: { position: 'absolute', left: 0, right: 0, top: -30, height: 30 },
  chatBtn: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    height: 54,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: GLASS.lime,
  },
  chatBtnText: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: GLASS.onLime },

  sheetText: { fontSize: 15, lineHeight: 23 },
  sheetHint: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', marginTop: 8 },

  notFound: { alignItems: 'center', gap: 10, paddingTop: 120 },
  notFoundTitle: { fontSize: 22, lineHeight: 30, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
  notFoundText: { fontSize: 15, lineHeight: 22, color: '#B7C1B9', textAlign: 'center' },
});
