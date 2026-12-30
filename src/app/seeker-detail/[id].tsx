import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { ProcessBadge, RoleBadge } from '@/components/Badges';
import { CircleIconButton, PrimaryButton } from '@/components/Buttons';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { ago } from '@/components/CommunityCard';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { ROLE_META, formatPay } from '@/domain/format';
import { isReportedHidden } from '@/domain/reports';
import { useApp } from '@/store/AppStore';
import { sharePost } from '@/utils/share';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 구직자 상세 — 구인 상세(job/[id])와 같은 결: 상단 SwipeBack/뒤로, 카드·배지, 스크롤, 하단 버튼 */
export default function SeekerDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string }>();
  const { state, myReports, notify, removeSeekerPost, fetchSeekerPost } = useApp();
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);

  const post = state.seekerPosts.find((p) => p.id === params.id);

  // 목록에 없는 구직글이면 live 에서 GET /api/seekers/:id 로 한 번 더 찾는다
  useEffect(() => {
    let alive = true;
    if (post) {
      setChecked(true);
      return;
    }
    (async () => {
      await fetchSeekerPost(params.id);
      if (alive) setChecked(true);
    })();
    return () => {
      alive = false;
    };
  }, [params.id, post, fetchSeekerPost]);

  // 내가 신고한 구직글은 내 화면에서 바로 막는다 (관리자가 기각하면 다시 열린다)
  if (isReportedHidden(myReports, 'seeker', params.id)) {
    return (
      <SwipeBack>
        <View style={[styles.root, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
          <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" />
          <View style={styles.notFound}>
            <Ionicons name="eye-off-outline" size={34} color={colors.ink4} />
            <Text style={styles.title}>신고한 구직글이에요</Text>
            <Text style={styles.memoText}>운영진이 확인 중이에요. 기각되면 다시 볼 수 있어요.</Text>
          </View>
        </View>
      </SwipeBack>
    );
  }

  if (!post) {
    return (
      <SwipeBack>
        <View style={[styles.root, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
          <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" />
          <View style={styles.notFound}>
            <Text style={styles.title}>{checked ? '구직글을 찾을 수 없어요' : '구직글을 불러오는 중…'}</Text>
            {checked ? <Text style={styles.memoText}>이미 내렸거나 삭제된 구직글이에요.</Text> : null}
          </View>
        </View>
      </SwipeBack>
    );
  }

  const isMine = !!post.mine;
  const roleMeta = ROLE_META[post.role as keyof typeof ROLE_META];
  const payLabel = post.payType === '협의' ? '희망 급여 · 협의' : formatPay(post.payType, post.payAmount);

  const askRemove = () => setConfirmOpen(true);
  const confirmRemove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      removeSeekerPost(post.id);
      notify('구직글을 내렸어요');
      setConfirmOpen(false);
      router.back();
    } catch (err) {
      notify(err instanceof Error ? err.message : '구직글을 내리지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: 110 + insets.bottom }]}
          showsVerticalScrollIndicator={false}>
          {/* 상단 헤더 밴드 — 구직글은 현장 사진이 없어 다크 에메랄드 유리 + 라임 림으로 대신한다 */}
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
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <CircleIconButton
                  icon="share-social-outline"
                  onPress={() => void sharePost('seeker', post.id, post.title)}
                  accessibilityLabel="구직글 공유하기"
                  variant="overlay"
                  size={42}
                />
                {isMine ? null : (
                  <CircleIconButton
                    icon="ellipsis-horizontal"
                    onPress={() =>
                      setReportTarget({
                        id: post.id,
                        author: post.name,
                        targetType: 'seeker',
                        label: post.title,
                      })
                    }
                    accessibilityLabel="신고 또는 차단"
                    variant="overlay"
                    size={42}
                  />
                )}
              </View>
            </View>
            <View style={[styles.heroInfo, { paddingTop: insets.top + 62 }]}>
              <Avatar initial={post.initial} size={64} highlight />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.name} numberOfLines={1} lineBreakStrategyIOS="hangul-word">
                    {post.name}
                  </Text>
                  {isMine ? (
                    <View style={styles.mineTag}>
                      <Text style={styles.mineTagText}>내 구직글</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.heroSub} numberOfLines={1}>
                  {post.process} · {post.role} · 경력 {post.careerYears}년 · {post.dong}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.body}>
            <View style={styles.badges}>
              <ProcessBadge process={post.process} />
              <RoleBadge role={post.role} />
            </View>

            <Text style={styles.postTitle}>{post.title}</Text>

            {/* 핵심 정보 카드 */}
            <View style={styles.infoCard}>
              <View style={styles.infoRow}>
                <Ionicons name="cash-outline" size={19} color={colors.limeInk} />
                <Text style={styles.infoPay}>{payLabel}</Text>
              </View>
              <View style={styles.infoRow}>
                <Ionicons name="calendar-outline" size={18} color={colors.limeInk} />
                <Text style={styles.infoText}>가능일 · {post.available}</Text>
              </View>
              <View style={styles.infoRow}>
                <Ionicons name="location-outline" size={18} color={colors.limeInk} />
                <Text style={styles.infoText}>활동 지역 · {post.dong}</Text>
              </View>
              <View style={styles.infoRow}>
                <Ionicons name="briefcase-outline" size={18} color={colors.limeInk} />
                <Text style={styles.infoText}>
                  경력 {post.careerYears}년{roleMeta ? ` · ${roleMeta.full}` : ''}
                </Text>
              </View>
              {typeof post.temp === 'number' || typeof post.tagsCount === 'number' || post.createdAt ? (
                <View style={styles.infoRow}>
                  <Ionicons name="shield-checkmark-outline" size={18} color={colors.limeInk} />
                  <Text style={styles.infoText}>
                    {typeof post.temp === 'number' ? `신뢰도 ${post.temp.toFixed(1)}` : '신뢰도 —'}
                    {typeof post.tagsCount === 'number' ? ` · 평판 ${post.tagsCount}` : ''}
                    {post.createdAt ? ` · ${ago(post.createdAt)} 등록` : ''}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.divider} />

            <Text style={styles.sectionTitle}>소개</Text>
            <Text style={styles.memoText} lineBreakStrategyIOS="hangul-word">{post.body}</Text>

            <View style={styles.divider} />

            <Text style={styles.sectionTitle}>구직 정보</Text>
            <View style={styles.factRow}>
              <Text style={styles.factKey}>공정</Text>
              <Text style={styles.factVal}>{post.process}</Text>
            </View>
            <View style={styles.factRow}>
              <Text style={styles.factKey}>역할</Text>
              <Text style={styles.factVal}>{roleMeta ? `${roleMeta.full} — ${roleMeta.hint}` : post.role}</Text>
            </View>
            <View style={styles.factRow}>
              <Text style={styles.factKey}>급여</Text>
              <Text style={styles.factVal}>{payLabel}</Text>
            </View>
            <View style={styles.factRow}>
              <Text style={styles.factKey}>가능일</Text>
              <Text style={styles.factVal}>{post.available}</Text>
            </View>
            <View style={styles.factRow}>
              <Text style={styles.factKey}>지역</Text>
              <Text style={styles.factVal}>{post.dong}</Text>
            </View>
          </View>
        </ScrollView>

        {/* 하단 고정 바 */}
        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          {isMine ? (
            <PrimaryButton label="구직글 내리기" icon="trash-outline" onPress={askRemove} style={{ flex: 1 }} />
          ) : (
            <PressableScale
              onPress={() =>
                setReportTarget({
                  id: post.id,
                  author: post.name,
                  targetType: 'seeker',
                  label: post.title,
                })
              }
              style={styles.reportBtn}
              accessibilityRole="button"
              accessibilityLabel="이 구직글 신고 또는 차단">
              <Ionicons name="flag-outline" size={19} color={colors.ink2} />
              <Text style={styles.reportBtnText}>신고 · 차단</Text>
            </PressableScale>
          )}
        </View>

        <ConfirmSheet
          visible={confirmOpen}
          title="구직글을 내릴까요?"
          message={post.title}
          confirmLabel="내리기"
          busy={busy}
          onConfirm={() => void confirmRemove()}
          onClose={() => setConfirmOpen(false)}
        />
        <PostActionSheet target={reportTarget} onClose={() => setReportTarget(null)} />
      </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    content: {},
    hero: {
      paddingHorizontal: 16,
      paddingBottom: 18,
      overflow: 'hidden',
    },
    heroRim: {
      position: 'absolute',
      top: 0,
      left: 20,
      right: 20,
      height: 1.5,
    },
    heroTop: {
      position: 'absolute',
      left: 16,
      right: 16,
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    heroInfo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
    },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    name: { ...type.screenTitle, fontSize: 24, lineHeight: 31, flexShrink: 1 },
    mineTag: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    mineTagText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: colors.limeInk },
    heroSub: { ...type.sub, color: colors.ink2, fontSize: 14, lineHeight: 20, marginTop: 4, fontWeight: '600' },
    body: { paddingHorizontal: 16, paddingTop: 14 },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
    postTitle: {
      ...type.screenTitle,
      fontSize: 22,
      lineHeight: 30,
      marginTop: 10,
      marginBottom: 14,
    },
    infoCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 16,
      gap: 12,
    },
    infoRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
    infoPay: { ...type.header, color: colors.limeInk, flex: 1 },
    infoText: { ...type.body, color: colors.ink, flex: 1, fontSize: 15.5, lineHeight: 22 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: 16 },
    sectionTitle: { ...type.cardTitle, marginBottom: 8 },
    memoText: { ...type.body, fontSize: 16, lineHeight: 25 },
    factRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
    factKey: { ...type.sub, width: 48, color: colors.ink4 },
    factVal: { ...type.body, flex: 1, fontSize: 15, lineHeight: 22, color: colors.ink2 },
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
      backgroundColor: colors.boxBg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.cardBorder2,
    },
    reportBtn: {
      flex: 1,
      minHeight: 52,
      borderRadius: radius.pill,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 14,
    },
    reportBtnText: { ...type.bodyBold, fontSize: 15.5, color: colors.ink2 },
    notFound: { marginTop: 80, alignItems: 'center', gap: 8 },
    title: { ...type.screenTitle, fontSize: 22, lineHeight: 30, textAlign: 'center' },
  }),
);
