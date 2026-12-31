import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { BizBadge, LevelBadge, ProcessBadge } from '@/components/Badges';
import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { ago } from '@/components/CommunityCard';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { TempGauge } from '@/components/TempGauge';
import { COMMUNITY_KIND_LABEL } from '@/domain/community';
import { formatPay } from '@/domain/format';
import { levelOf } from '@/domain/levels';
import {
  careerLabel,
  chatPlanForProfile,
  defaultProfileTab,
  profileRoleLine,
  profileTabs,
  type ProfileTabKey,
  type PublicProfileResponse,
  type PublicProfileReview,
} from '@/domain/publicProfile';
import type { CommunityPost, Job, SeekerPost } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 신뢰도 게이지가 36.5~85 밖이면 막대 끝에 붙는다 — 숫자로도 함께 보여 준다 */
function tempText(t: number): string {
  return `${t.toFixed(1)}°`;
}

/**
 * 다른 회원 공개 프로필 — 구인·구직·커뮤니티·채팅 어디서든 작성자를 눌러 들어온다.
 *
 *  · 프로필(아바타·이름·회원 유형·공정·경력·지역·인증 배지·신뢰도·소개·장비)
 *  · 요약 카운트 4개(공고·구직글·커뮤니티·받은 후기) — 탭을 누르면 그 목록
 *  · [채팅하기] — 이미 열린 채팅방이 있으면 그 방으로, 없으면 공고·구직글로 안내 (본인 프로필이면 숨김)
 */
export function PublicProfileScreen({ data }: { data: PublicProfileResponse }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, notify } = useApp();
  const { profile, counts, mine } = data;
  const [tab, setTab] = useState<ProfileTabKey>(() => defaultProfileTab(counts));
  const [chatOpen, setChatOpen] = useState(false);

  const level = levelOf({
    temp: profile.temp,
    completedJobs: profile.completedJobs,
    rehires: profile.rehires,
    tagsCount: profile.tagsCount,
    noShows: profile.noShows,
  });
  const tabs = profileTabs(counts);
  const roleLine = profileRoleLine(profile);
  const chatPlan = useMemo(
    () => chatPlanForProfile(state.rooms, profile.userId, { jobs: data.jobs, seekerPosts: data.seekerPosts }),
    [state.rooms, profile.userId, data.jobs, data.seekerPosts],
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

  return (
    <SwipeBack>
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: (mine ? 32 : 104) + insets.bottom }]}
          showsVerticalScrollIndicator={false}>
          {/* 상단 헤더 밴드 */}
          <View style={styles.hero}>
            <LinearGradient
              colors={['rgba(22,40,28,0.92)', 'rgba(8,13,10,0.96)', 'rgba(5,6,8,1)']}
              locations={[0, 0.55, 1]}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={['rgba(200,255,62,0)', 'rgba(200,255,62,0.5)', 'rgba(200,255,62,0)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.heroRim}
              pointerEvents="none"
            />
            <View style={[styles.heroTop, { top: insets.top + 8 }]}>
              <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" variant="overlay" size={42} />
            </View>
            <View style={[styles.heroInfo, { paddingTop: insets.top + 62 }]}>
              <Avatar initial={profile.initial || profile.name.charAt(0)} size={72} highlight uri={profile.photoUri} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.name} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
                    {profile.name}
                  </Text>
                  {profile.verifiedBiz ? <BizBadge compact /> : null}
                  {mine ? (
                    <View style={styles.mineTag}>
                      <Text style={styles.mineTagText}>내 프로필</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.heroSub} numberOfLines={1}>
                  {roleLine}
                </Text>
                <Text style={styles.heroMeta} numberOfLines={1}>
                  {profile.dong} · 경력 {careerLabel(profile.careerYears)} · 완료 {profile.completedJobs}건
                </Text>
              </View>
            </View>
            <View style={styles.heroBadges}>
              {profile.processes.map((p) => (
                <ProcessBadge key={p} process={p} />
              ))}
              {profile.verifiedPhone ? (
                <View style={styles.phoneBadge}>
                  <Ionicons name="checkmark-circle" size={13} color={colors.limeInk} />
                  <Text style={styles.phoneBadgeText}>휴대폰 인증</Text>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.body}>
            {/* 신뢰도 카드 */}
            <View style={styles.tempCard}>
              <View style={styles.tempHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.tempLabel}>신뢰도</Text>
                  <Text style={styles.tempValue}>{tempText(profile.temp)}</Text>
                </View>
                <LevelBadge level={level} />
              </View>
              <TempGauge temp={profile.temp} />
              <Text style={styles.tempSub}>
                재호출 {profile.rehires}회 · 추천 태그 {profile.tagsCount}개 · 응답률 {profile.responseRate}%
              </Text>
            </View>

            <View style={styles.divider} />

            <Text style={styles.sectionTitle}>소개</Text>
            {profile.bio ? (
              <Text style={styles.memoText} lineBreakStrategyIOS="hangul-word">
                {profile.bio}
              </Text>
            ) : (
              <Text style={styles.emptyInline}>아직 소개글이 없어요</Text>
            )}

            <View style={styles.divider} />

            <Text style={styles.sectionTitle}>보유 장비</Text>
            {profile.equipment ? (
              <Text style={styles.memoText} lineBreakStrategyIOS="hangul-word">
                {profile.equipment}
              </Text>
            ) : (
              <Text style={styles.emptyInline}>등록한 장비가 없어요</Text>
            )}

            {/* 활동 요약 탭 */}
            <View style={styles.tabRow}>
              {tabs.map((t) => (
                <FilterChip
                  key={t.key}
                  label={`${t.label} ${t.count}`}
                  compact
                  active={tab === t.key}
                  onPress={() => setTab(t.key)}
                />
              ))}
            </View>

            <View style={styles.listCard}>
              {tab === 'jobs' ? (
                <JobList jobs={data.jobs} emptyText={tabs[0].emptyText} onOpen={(id) => router.push(`/job/${id}` as never)} />
              ) : null}
              {tab === 'seekers' ? (
                <SeekerList
                  posts={data.seekerPosts}
                  emptyText={tabs[1].emptyText}
                  onOpen={(id) => router.push(`/seeker-detail/${id}` as never)}
                />
              ) : null}
              {tab === 'posts' ? (
                <PostList posts={data.posts} emptyText={tabs[2].emptyText} onOpen={(id) => router.push(`/post/${id}` as never)} />
              ) : null}
              {tab === 'reviews' ? <ReviewList reviews={data.reviews} emptyText={tabs[3].emptyText} /> : null}
            </View>
          </View>
        </ScrollView>

        {/* 하단 고정 [채팅하기] — 본인 프로필이면 숨긴다 */}
        {mine ? null : (
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
            <PrimaryButton label="채팅하기" icon="chatbubble-ellipses-outline" onPress={pressChat} style={{ flex: 1 }} />
          </View>
        )}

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
          <Text style={styles.sheetText} lineBreakStrategyIOS="hangul-word">
            {chatPlan.kind === 'job'
              ? `${profile.name}님이 올린 공고에 지원하면 채팅방이 열려 바로 대화할 수 있어요.`
              : `${profile.name}님의 구직글에서 「채팅으로 제안」을 보내면 채팅방이 열려요.`}
          </Text>
          <Text style={styles.sheetHint}>
            {chatPlan.kind === 'job' ? '공고를 열어 내용을 확인하고 지원해 보세요.' : '구직글을 열어 제안 급여와 가능일을 보내 보세요.'}
          </Text>
        </BottomSheet>
      </View>
    </SwipeBack>
  );
}

/* ───────────── 탭별 목록 ───────────── */

function JobList({ jobs, emptyText, onOpen }: { jobs: Job[]; emptyText: string; onOpen: (id: string) => void }) {
  if (!jobs.length) return <EmptyRow text={emptyText} />;
  return (
    <>
      {jobs.map((j, i) => (
        <PressableScale
          key={j.id}
          onPress={() => onOpen(j.id)}
          haptic="selection"
          style={[styles.row, i > 0 && styles.rowDivider]}
          accessibilityRole="button"
          accessibilityLabel={`${j.title} 공고 보기`}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {j.title}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {j.process} · {j.dong} · {formatPay(j.payType, j.payAmount)} · {j.status}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
        </PressableScale>
      ))}
    </>
  );
}

function SeekerList({ posts, emptyText, onOpen }: { posts: SeekerPost[]; emptyText: string; onOpen: (id: string) => void }) {
  if (!posts.length) return <EmptyRow text={emptyText} />;
  return (
    <>
      {posts.map((p, i) => (
        <PressableScale
          key={p.id}
          onPress={() => onOpen(p.id)}
          haptic="selection"
          style={[styles.row, i > 0 && styles.rowDivider]}
          accessibilityRole="button"
          accessibilityLabel={`${p.title} 구직글 보기`}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {p.title}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {p.process} · {p.role} · {formatPay(p.payType, p.payAmount)} · {p.dong}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
        </PressableScale>
      ))}
    </>
  );
}

function PostList({ posts, emptyText, onOpen }: { posts: CommunityPost[]; emptyText: string; onOpen: (id: string) => void }) {
  if (!posts.length) return <EmptyRow text={emptyText} />;
  return (
    <>
      {posts.map((p, i) => (
        <PressableScale
          key={p.id}
          onPress={() => onOpen(p.id)}
          haptic="selection"
          style={[styles.row, i > 0 && styles.rowDivider]}
          accessibilityRole="button"
          accessibilityLabel={`${p.title} 글 보기`}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {p.title}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {COMMUNITY_KIND_LABEL[p.kind]} · 좋아요 {p.likes} · 댓글 {p.comments} · {ago(p.createdAt)}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
        </PressableScale>
      ))}
    </>
  );
}

function ReviewList({ reviews, emptyText }: { reviews: PublicProfileReview[]; emptyText: string }) {
  if (!reviews.length) return <EmptyRow text={emptyText} />;
  return (
    <>
      {reviews.map((r, i) => (
        <View key={r.id} style={[styles.reviewRow, i > 0 && styles.rowDivider]}>
          <View style={styles.reviewHead}>
            <Avatar initial={r.peerInitial || r.peerName.charAt(0)} size={32} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.reviewName} numberOfLines={1}>
                {r.peerName}
              </Text>
              <Text style={styles.rowSub} numberOfLines={1}>
                {r.jobTitle} · {r.time}
              </Text>
            </View>
            <View style={styles.deltaChip}>
              <Text style={styles.deltaText}>{`+${r.delta.toFixed(1)}°`}</Text>
            </View>
          </View>
          {r.tags.length ? (
            <View style={styles.tagRow}>
              {r.tags.map((t, k) => (
                <View key={`${r.id}-${k}`} style={styles.tag}>
                  <Text style={styles.tagText}>{t}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {r.note ? (
            <Text style={styles.reviewNote} lineBreakStrategyIOS="hangul-word">
              {r.note}
            </Text>
          ) : null}
        </View>
      ))}
    </>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <View style={styles.emptyRow}>
      <Ionicons name="file-tray-outline" size={26} color={colors.ink4} />
      <Text style={styles.emptyRowText}>{text}</Text>
    </View>
  );
}

/** 찾을 수 없는 프로필 (없는 회원 · 탈퇴·정지 회원 404) */
export function PublicProfileNotFound({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <SwipeBack>
      <View style={[styles.root, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
        <CircleIconButton icon="chevron-back" onPress={onBack} accessibilityLabel="뒤로" />
        <View style={styles.notFound}>
          <Ionicons name="person-circle-outline" size={44} color={colors.ink4} />
          <Text style={styles.notFoundTitle}>찾을 수 없는 프로필이에요</Text>
          <Text style={styles.notFoundText}>탈퇴했거나 더 이상 볼 수 없는 회원이에요.</Text>
        </View>
      </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: {},
    hero: { paddingHorizontal: 16, paddingBottom: 14, overflow: 'hidden' },
    heroRim: { position: 'absolute', top: 0, left: 20, right: 20, height: 1.5 },
    heroTop: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
    heroInfo: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    name: { ...type.screenTitle, fontSize: 24, lineHeight: 31, flexShrink: 1 },
    mineTag: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    mineTagText: { ...type.badge, color: colors.limeInk },
    heroSub: { ...type.chip, color: colors.ink2, marginTop: 2 },
    heroMeta: { ...type.sub, color: colors.ink3, marginTop: 2 },
    heroBadges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 14 },
    phoneBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      height: 26,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    phoneBadgeText: { ...type.badge, color: colors.limeInk },

    body: { paddingHorizontal: 16 },
    tempCard: {
      marginTop: 4,
      padding: 14,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 10,
    },
    tempHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    tempLabel: { ...type.small, color: colors.ink3 },
    tempValue: { ...type.screenTitle, fontSize: 26, lineHeight: 32, color: colors.ink },
    tempSub: { ...type.small, color: colors.ink3 },

    divider: { height: 1, backgroundColor: colors.line, marginVertical: 16 },
    sectionTitle: { ...type.cardTitle, color: colors.ink, marginBottom: 8 },
    memoText: { ...type.body, color: colors.ink2, lineHeight: 24 },
    emptyInline: { ...type.body, color: colors.ink4 },

    tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20, marginBottom: 10 },
    listCard: {
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 14,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13 },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line2 },
    rowTitle: { ...type.bodyBold, fontSize: 15.5, lineHeight: 21, color: colors.ink },
    rowSub: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.ink3, marginTop: 2 },

    reviewRow: { paddingVertical: 13, gap: 8 },
    reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    reviewName: { ...type.chip, fontSize: 14.5, color: colors.ink },
    deltaChip: {
      paddingHorizontal: 8,
      height: 24,
      justifyContent: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    deltaText: { ...type.badge, color: colors.limeInk },
    tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    tag: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    tagText: { ...type.badge, color: colors.ink2 },
    reviewNote: { ...type.body, fontSize: 15, lineHeight: 22, color: colors.ink2 },

    emptyRow: { alignItems: 'center', gap: 8, paddingVertical: 30 },
    emptyRowText: { ...type.sub, color: colors.ink3 },

    bottomBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 16,
      paddingTop: 12,
      backgroundColor: colors.bg,
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },

    sheetText: { ...type.body, color: colors.ink2, lineHeight: 24 },
    sheetHint: { ...type.small, color: colors.ink4, marginTop: 8 },

    notFound: { alignItems: 'center', gap: 10, paddingTop: 120 },
    notFoundTitle: { ...type.screenTitle, fontSize: 22, lineHeight: 30, color: colors.ink, textAlign: 'center' },
    notFoundText: { ...type.body, color: colors.ink3, textAlign: 'center' },
  }),
);
