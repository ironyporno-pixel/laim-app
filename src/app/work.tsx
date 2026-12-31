import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ApplicationStatusChip,
  JobStatusChip,
  ProcessBadge,
  RoleBadge,
  RoleBadges,
  UrgentBadge,
} from '@/components/Badges';
import { CircleIconButton, GhostButton, PrimaryButton } from '@/components/Buttons';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { CommunityCard } from '@/components/CommunityCard';
import { JobCard } from '@/components/JobCard';
import { PressableScale } from '@/components/PressableScale';
import { RegisterFab } from '@/components/RegisterFab';
import { SeekerCard } from '@/components/SeekerCard';
import { SlidingTabs } from '@/components/SlidingTabs';
import { SwipeBack } from '@/components/SwipeBack';
import { formatPay, shortPeriodLabel, startInLabel } from '@/domain/format';
import { pickFavorites, savedTotal } from '@/domain/favorites';
import { profileRouteForAuthor } from '@/domain/publicProfile';
import type { Job } from '@/domain/types';
import { getJob, jobsWithDistance, myApplicationForJob, useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

type Segment = 'applied' | 'posted' | 'seeker' | 'saved';

export default function WorkScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ seg?: string }>();
  const {
    state,
    notify,
    toggleFavorite,
    toggleSeekerFavorite,
    toggleCommunityLike,
    toggleCommunityFavorite,
    removeSeekerPost,
    updateJob,
    deleteJob,
  } = useApp();
  const [seg, setSeg] = useState<Segment>(
    params.seg === 'posted' || params.seg === 'seeker' || params.seg === 'saved' ? params.seg : 'applied',
  );
  const [confirmTarget, setConfirmTarget] = useState<{ type: 'close' | 'delete'; job: Job } | null>(null);
  const [busy, setBusy] = useState(false);

  const runJobAction = async (type: 'close' | 'reopen' | 'delete', job: Job) => {
    if (busy) return;
    setBusy(true);
    try {
      if (type === 'close') {
        await updateJob(job.id, { status: '마감' });
        notify('공고를 마감했어요 · 지원자에게 채용이 끝났다고 알렸어요');
      } else if (type === 'reopen') {
        await updateJob(job.id, { status: '모집중' });
        notify('다시 모집을 시작했어요');
      } else {
        await deleteJob(job.id);
        notify('공고를 삭제했어요');
      }
      setConfirmTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : '처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const applied = useMemo(
    () => [...state.myApplications].sort((a, b) => b.createdAt - a.createdAt),
    [state.myApplications],
  );
  const posted = useMemo(
    () => state.jobs.filter((j) => j.mine).sort((a, b) => b.createdAt - a.createdAt),
    [state.jobs],
  );
  const savedItems = useMemo(
    () => jobsWithDistance(state).filter((it) => state.favorites.includes(it.job.id)),
    [state],
  );
  // 찜한 구직글 — 찜한 순서(최신 찜 먼저)대로. 내림·숨김으로 목록에 없는 글은 빠진다
  const savedSeekers = useMemo(
    () => pickFavorites(state.seekerPosts, state.seekerFavorites),
    [state.seekerPosts, state.seekerFavorites],
  );
  // 찜한 커뮤니티 글 — 찜한 순서대로. 삭제·숨김으로 목록에 없는 글은 빠진다
  const savedCommunity = useMemo(
    () => pickFavorites(state.community, state.communityFavorites),
    [state.community, state.communityFavorites],
  );

  const countFor = (jobId: string) =>
    state.applicants.filter((a) => a.jobId === jobId && a.status !== '다음에').length;

  return (
    <SwipeBack>
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.headRow}>
            <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" size={40} />
            <Text style={[styles.title, { marginTop: 0 }]}>내 활동</Text>
          </View>
          <Text style={styles.subtitle}>지원 현황과 내가 올린 공고를 한 곳에서 관리해요.</Text>

          {/* 세그먼트 탭 — 선택 표시가 스르륵 미끄러진다 */}
          <SlidingTabs<Segment>
            options={[
              { key: 'applied', label: `지원한 구인 ${applied.length}` },
              { key: 'posted', label: `올린 구인 ${posted.length}` },
              { key: 'seeker', label: `구직글 ${state.seekerPosts.filter((p) => p.mine).length}` },
              { key: 'saved', label: `찜 ${savedTotal(savedItems.length, savedSeekers.length, savedCommunity.length)}` },
            ]}
            value={seg}
            onChange={(k) => setSeg(k)}
            style={styles.segment}
            tabStyle={styles.segmentBtn}
            textStyle={styles.segmentText}
            activeTextStyle={styles.segmentTextOn}
          />

          {/* 지원한 작업 */}
          {seg === 'applied' ? (
            applied.length === 0 ? (
              <EmptyBox
                icon="paper-plane-outline"
                title="아직 지원한 작업이 없어요"
                text="홈에서 내 위치 반경의 작업을 찾아 원탭으로 지원해 보세요."
                actionLabel="홈에서 작업 찾기"
                onAction={() => router.navigate('/home')}
              />
            ) : (
              <View style={styles.list}>
                {applied.map((app) => {
                  const job = getJob(state, app.jobId);
                  if (!job) return null;
                  const room = state.rooms.find((r) => r.id === app.roomId);
                  return (
                    <View key={app.id} style={styles.card}>
                      <PressableScale onPress={() => router.push(`/job/${job.id}`)} style={{ gap: 6 }}>
                        <View style={styles.badgeRow}>
                          {job.urgent ? <UrgentBadge /> : null}
                          <ProcessBadge process={job.process} />
                          <RoleBadges role={job.role} />
                          <View style={{ flex: 1 }} />
                          <ApplicationStatusChip status={app.status} />
                        </View>
                        <Text style={styles.cardTitle} numberOfLines={2}>
                          {job.title}
                        </Text>
                        <Text style={styles.pay}>{formatPay(job.payType, job.payAmount)}</Text>
                        <View style={styles.metaRow}>
                          <Ionicons name="storefront-outline" size={14} color={colors.ink3} />
                          <Text style={styles.metaText} numberOfLines={1}>
                            {job.contractor} · {job.dong} · {startInLabel(job.startInDays)}
                          </Text>
                        </View>
                      </PressableScale>

                      <View style={styles.cardFoot}>
                        <Text style={styles.footHint}>
                          {app.status === '지원완료'
                            ? '발주자가 확인하면 채팅이 시작돼요'
                            : app.status === '채팅중'
                              ? '채팅에서 작업을 확정해 보세요'
                              : app.status === '작업확정'
                                ? '작업이 끝나면 완료 처리하고 후기를 남겨요'
                                : app.status === '작업완료'
                                  ? '평판으로 신뢰도를 올려 보세요'
                                  : '다음에 볼 공고로 넘겼어요'}
                        </Text>
                        {room ? (
                          <GhostButton
                            label={room.unread > 0 ? `채팅 ${room.unread}` : '채팅 보기'}
                            icon="chatbubble-ellipses-outline"
                            small
                            onPress={() => router.push(`/room/${room.id}`)}
                          />
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            )
          ) : null}

          {/* 올린 공고 */}
          {seg === 'posted' ? (
            posted.length === 0 ? (
              <EmptyBox
                icon="add-circle-outline"
                title="올린 공고가 없어요"
                text="우하단 ＋ 등록을 눌러 첫 작업을 등록해 보세요."
                actionLabel="구인 등록하기"
                onAction={() => router.push('/register')}
              />
            ) : (
              <View style={styles.list}>
                {posted.map((job) => (
                  <PostedJobCard
                    key={job.id}
                    job={job}
                    applicants={countFor(job.id)}
                    onOpenJob={() => router.push(`/job/${job.id}`)}
                    onOpenApplicants={() => router.push(`/applicants/${job.id}`)}
                    onEdit={() => router.push(`/register?edit=${job.id}` as never)}
                    onClose={() => setConfirmTarget({ type: 'close', job })}
                    onReopen={() => void runJobAction('reopen', job)}
                    onDelete={() => setConfirmTarget({ type: 'delete', job })}
                  />
                ))}
              </View>
            )
          ) : null}

          {/* 구직글 */}
          {seg === 'seeker' ? (
            <View style={{ gap: 10 }}>
              <PrimaryButton label="구직글 쓰기" icon="create-outline" onPress={() => router.push('/seeker' as never)} />
              {state.seekerPosts.filter((p) => p.mine).length === 0 ? (
                <EmptyBox
                  icon="megaphone-outline"
                  title="올린 구직글이 없어요"
                  text="구인하는 분들이 내 소개를 보고 먼저 연락할 수 있어요. 구직글을 올려 보세요."
                  actionLabel="구직글 쓰기"
                  onAction={() => router.push('/seeker' as never)}
                />
              ) : (
                <View style={styles.list}>
                  {state.seekerPosts.filter((p) => p.mine).map((p) => (
                    <View key={p.id} style={styles.card}>
                      <View style={styles.badgeRow}>
                        <ProcessBadge process={p.process} />
                        <RoleBadge role={p.role} />
                      </View>
                      <Text style={styles.jobTitle}>{p.title}</Text>
                      <Text style={styles.postBody}>{p.body}</Text>
                      <Text style={styles.postMeta}>
                        {p.payType === '협의' ? '희망 급여 · 협의' : `희망 급여 · ${formatPay(p.payType, p.payAmount)}`} · {p.available}
                      </Text>
                      <View style={styles.postActions}>
                        <GhostButton label="삭제" onPress={() => removeSeekerPost(p.id)} small />
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          ) : null}

          {/* 찜 — 찜한 구직글 · 찜한 공고 · 찜한 커뮤니티 글 */}
          {seg === 'saved' ? (
            savedItems.length === 0 && savedSeekers.length === 0 && savedCommunity.length === 0 ? (
              <EmptyBox
                icon="heart-outline"
                title="찜한 구직글·공고·커뮤니티 글이 없어요"
                text="구직자 상세·공고·커뮤니티 글의 하트나 북마크를 눌러 관심 있는 것을 모아 두세요."
                actionLabel="구인구직 둘러보기"
                onAction={() => router.navigate('/(tabs)/jobs' as never)}
              />
            ) : (
              <View style={{ gap: 18 }}>
                {savedSeekers.length > 0 ? (
                  <View style={{ gap: 10 }}>
                    <Text style={styles.sectionLabel}>찜한 구직글 {savedSeekers.length}</Text>
                    <View style={styles.list}>
                      {savedSeekers.map((post) => (
                        <SeekerCard
                          key={post.id}
                          post={post}
                          favorite
                          onToggleFavorite={() => toggleSeekerFavorite(post.id)}
                          onPress={() => router.push(`/seeker-detail/${post.id}` as never)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {savedItems.length > 0 ? (
                  <View style={{ gap: 10 }}>
                    <Text style={styles.sectionLabel}>찜한 공고 {savedItems.length}</Text>
                    <View style={styles.list}>
                      {savedItems.map((item) => (
                        <JobCard
                          key={item.job.id}
                          item={item}
                          favorite
                          applicationStatus={myApplicationForJob(state, item.job.id)?.status}
                          onPress={() => router.push(`/job/${item.job.id}`)}
                          onToggleFavorite={() => toggleFavorite(item.job.id)}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {savedCommunity.length > 0 ? (
                  <View style={{ gap: 10 }}>
                    <Text style={styles.sectionLabel}>찜한 커뮤니티 글 {savedCommunity.length}</Text>
                    <View style={styles.list}>
                      {savedCommunity.map((post) => (
                        <CommunityCard
                          key={post.id}
                          post={post}
                          mePhoto={state.me.photoUri ?? null}
                          showKind
                          favorite
                          onToggleFavorite={() => toggleCommunityFavorite(post.id)}
                          onToggleLike={() => toggleCommunityLike(post.id)}
                          onPress={() => router.push(`/post/${post.id}` as never)}
                          onPressAuthor={
                            profileRouteForAuthor(post.authorId, post.anon)
                              ? () => router.push(profileRouteForAuthor(post.authorId, post.anon) as never)
                              : undefined
                          }
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            )
          ) : null}
        </ScrollView>
      </SafeAreaView>

      <RegisterFab />

      <ConfirmSheet
        visible={!!confirmTarget}
        title={confirmTarget?.type === 'delete' ? '이 공고를 삭제할까요?' : '공고를 조기 마감할까요?'}
        message={
          confirmTarget?.type === 'delete'
            ? '삭제한 공고는 다시 볼 수 없어요.'
            : '지원자에게 채용이 끝났다고 알려요. 작업 확정 전이면 다시 모집할 수 있어요.'
        }
        confirmLabel={confirmTarget?.type === 'delete' ? '삭제' : '조기 마감'}
        busy={busy}
        onConfirm={() => {
          if (!confirmTarget) return;
          void runJobAction(confirmTarget.type, confirmTarget.job);
        }}
        onClose={() => setConfirmTarget(null)}
      />
    </View>
    </SwipeBack>
  );
}

function PostedJobCard({
  job,
  applicants,
  onOpenJob,
  onOpenApplicants,
  onEdit,
  onClose,
  onReopen,
  onDelete,
}: {
  job: Job;
  applicants: number;
  onOpenJob: () => void;
  onOpenApplicants: () => void;
  onEdit: () => void;
  onClose: () => void;
  onReopen: () => void;
  onDelete: () => void;
}) {
  return (
    <View style={styles.card}>
      <PressableScale onPress={onOpenJob} style={{ gap: 6 }}>
        <View style={styles.badgeRow}>
          {job.urgent ? <UrgentBadge /> : null}
          <ProcessBadge process={job.process} />
          <RoleBadges role={job.role} />
          <View style={{ flex: 1 }} />
          <JobStatusChip status={job.status} />
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>
          {job.title}
        </Text>
        <Text style={styles.pay}>{formatPay(job.payType, job.payAmount)}</Text>
        <View style={styles.metaRow}>
          <Ionicons name="calendar-outline" size={14} color={colors.ink3} />
          <Text style={styles.metaText} numberOfLines={1}>
            {shortPeriodLabel(job.startInDays, job.periodDays)} · {job.dong} · {job.site}
          </Text>
        </View>
      </PressableScale>

      <View style={styles.applicantBar}>
        <View style={styles.applicantLeft}>
          <Ionicons name="people-outline" size={17} color={colors.limeInk} />
          <Text style={styles.applicantText}>
            {job.status === '마감' && job.confirmedWith
              ? `${job.confirmedWith}님과 작업 확정`
              : job.status === '완료'
                ? `${job.confirmedWith ?? '지원자'}님과 작업 완료`
                : `지원자 ${applicants}명`}
          </Text>
        </View>
        {applicants > 0 || job.status !== '모집중' ? (
          <PrimaryButton label="지원자 보기" onPress={onOpenApplicants} style={styles.smallPrimary} />
        ) : (
          <GhostButton label="공고 보기" onPress={onOpenJob} small />
        )}
      </View>

      {/* 내 공고 관리 — 수정 · 조기 마감/다시 모집 · 삭제 */}
      <View style={styles.manageRow}>
        <GhostButton label="수정" icon="create-outline" onPress={onEdit} small />
        {job.status === '모집중' ? (
          <GhostButton label="조기 마감" icon="checkmark-done-outline" onPress={onClose} small />
        ) : job.status === '마감' && !job.confirmedWith ? (
          <GhostButton label="다시 모집" icon="refresh-outline" onPress={onReopen} small />
        ) : null}
        <GhostButton label="삭제" icon="trash-outline" onPress={onDelete} small />
      </View>
    </View>
  );
}

function EmptyBox({
  icon,
  title,
  text,
  actionLabel,
  onAction,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  text: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={32} color={colors.ink4} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyText}>{text}</Text>
      <PrimaryButton label={actionLabel} onPress={onAction} style={{ alignSelf: 'stretch' }} />
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  jobTitle: {
    ...type.cardTitle,
  },
  postBody: {
    ...type.sub,
    color: colors.ink2,
    lineHeight: 20,
  },
  postMeta: {
    ...type.small,
    color: colors.ink3,
  },
  postActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 120,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  title: {
    ...type.screenTitle,
  },
  subtitle: {
    ...type.sub,
    marginTop: 4,
    marginBottom: 14,
  },
  segment: {
    marginBottom: 14,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 2,
  },
  segmentText: {
    ...type.chip,
    fontSize: 12.5,
    color: colors.ink2,
  },
  segmentTextOn: {
    color: colors.onLime,
    fontWeight: '700',
  },
  sectionLabel: {
    ...type.sub,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
    color: colors.ink2,
    marginLeft: 2,
  },
  list: { gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 14,
    gap: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  cardTitle: {
    ...type.cardTitle,
    fontSize: 17.5,
    lineHeight: 23,
  },
  pay: {
    ...type.cardTitle,
    color: colors.limeInk,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    ...type.sub,
    fontSize: 13.5,
    color: colors.ink2,
    fontWeight: '600',
    flexShrink: 1,
  },
  cardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  footHint: {
    ...type.small,
    flex: 1,
    color: colors.ink3,
    lineHeight: 17,
  },
  manageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  applicantBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  applicantLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  applicantText: {
    ...type.chip,
    color: colors.ink,
    fontSize: 14.5,
    flexShrink: 1,
  },
  smallPrimary: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 18,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder2,
    backgroundColor: colors.boxBg,
    gap: 8,
  },
  emptyTitle: {
    ...type.cardTitle,
    marginTop: 2,
  },
  emptyText: {
    ...type.sub,
    textAlign: 'center',
    marginBottom: 8,
  },
}));
