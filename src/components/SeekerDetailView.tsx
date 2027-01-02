import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { ProcessBadge, RoleBadge } from '@/components/Badges';
import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, GhostButton, PrimaryButton } from '@/components/Buttons';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { ago } from '@/components/CommunityCard';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PressableScale } from '@/components/PressableScale';
import { ROLE_META, formatPay } from '@/domain/format';
import { profileRouteForSeeker } from '@/domain/publicProfile';
import { isReportedHidden } from '@/domain/reports';
import { useApp } from '@/store/AppStore';
import { sharePost } from '@/utils/share';
import { colors, radius, type, themedStyles, getThemeSkin } from '@/theme/tokens';

/**
 * 구직글 상세 내용 — 작업자 정보 · 핵심 정보 · 소개 · 구직 정보 · 하단 제안 바 · 「채팅으로 제안」 시트
 * · 구인구직 목록에서는 `SeekerDetailSheet`(아래에서 올라오는 시트) 안에 `inSheet` 로 들어간다 (2026-12-31)
 * · 알림·공유 링크로 바로 들어오면 `/seeker-detail/[id]` 화면이 이 내용을 그대로 보여 준다
 */
export function SeekerDetailView({
  seekerId,
  inSheet = false,
  onClose,
  onNavigate,
}: {
  seekerId: string;
  /** 시트 안에 들어간 모드 — 위쪽 세이프 에어리어를 비우지 않고, 뒤로 버튼이 닫기(X)가 된다 */
  inSheet?: boolean;
  /** 뒤로(화면) 또는 시트 닫기 */
  onClose: () => void;
  /** 다른 화면(공개 프로필 · 채팅방)으로 넘어가기 — 시트에서는 시트를 닫은 뒤 넘긴다 */
  onNavigate?: (route: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const go = useCallback(
    (route: string) => {
      if (onNavigate) onNavigate(route);
    },
    [onNavigate],
  );
  const { state, myReports, notify, removeSeekerPost, fetchSeekerPost, toggleSeekerFavorite, contactSeeker } = useApp();
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  // 「채팅으로 제안」 시트 — 제안 급여 · 가능일 · 한마디
  const [proposeOpen, setProposeOpen] = useState(false);
  const [proposePay, setProposePay] = useState('');
  const [proposeAvailable, setProposeAvailable] = useState('');
  const [proposeMessage, setProposeMessage] = useState('');
  const [proposeBusy, setProposeBusy] = useState(false);
  const [proposeError, setProposeError] = useState<string | null>(null);

  const post = state.seekerPosts.find((p) => p.id === seekerId);

  // 목록에 없는 구직글이면 live 에서 GET /api/seekers/:id 로 한 번 더 찾는다
  useEffect(() => {
    let alive = true;
    if (post) {
      setChecked(true);
      return;
    }
    (async () => {
      await fetchSeekerPost(seekerId);
      if (alive) setChecked(true);
    })();
    return () => {
      alive = false;
    };
  }, [seekerId, post, fetchSeekerPost]);

  // 내가 신고한 구직글은 내 화면에서 바로 막는다 (관리자가 기각하면 다시 열린다)
  const topPad = inSheet ? 8 : insets.top + 12;
  const backIcon = inSheet ? 'close' : 'chevron-back';
  const backLabel = inSheet ? '닫기' : '뒤로';

  if (isReportedHidden(myReports, 'seeker', seekerId)) {
    return (
      <View style={[styles.root, { paddingTop: topPad, paddingHorizontal: 16 }]}>
        <View style={styles.sheetTopRow}>
          <CircleIconButton icon={backIcon} onPress={onClose} accessibilityLabel={backLabel} />
        </View>
        <View style={styles.notFound}>
          <Ionicons name="eye-off-outline" size={34} color={colors.ink4} />
          <Text style={styles.title}>신고한 구직글이에요</Text>
          <Text style={styles.memoText}>운영진이 확인 중이에요. 기각되면 다시 볼 수 있어요.</Text>
        </View>
      </View>
    );
  }

  if (!post) {
    return (
      <View style={[styles.root, { paddingTop: topPad, paddingHorizontal: 16 }]}>
        <View style={styles.sheetTopRow}>
          <CircleIconButton icon={backIcon} onPress={onClose} accessibilityLabel={backLabel} />
        </View>
        <View style={styles.notFound}>
          <Text style={styles.title}>{checked ? '구직글을 찾을 수 없어요' : '구직글을 불러오는 중…'}</Text>
          {checked ? <Text style={styles.memoText}>이미 내렸거나 삭제된 구직글이에요.</Text> : null}
        </View>
      </View>
    );
  }

  const isMine = !!post.mine;
  const roleMeta = ROLE_META[post.role as keyof typeof ROLE_META];
  const payLabel = post.payType === '협의' ? '희망 급여 · 협의' : formatPay(post.payType, post.payAmount);
  const isFavorite = state.seekerFavorites.includes(post.id);

  const openPropose = () => {
    setProposePay(post.payType === '협의' ? '' : String(post.payAmount || ''));
    setProposeAvailable(post.available || '');
    setProposeMessage('');
    setProposeError(null);
    setProposeOpen(true);
  };

  const submitPropose = async () => {
    if (proposeBusy) return;
    const payDigits = proposePay.replace(/[^0-9]/g, '');
    const payNum = payDigits ? Number(payDigits) : undefined;
    if (payNum !== undefined && (payNum < 10000 || payNum > 100_000_000)) {
      setProposeError('제안 급여는 1만 원 ~ 1억 원 사이로 넣어 주세요.');
      return;
    }
    setProposeBusy(true);
    setProposeError(null);
    try {
      const roomId = await contactSeeker(post.id, {
        message: proposeMessage.trim() || undefined,
        proposedPay: payNum,
        available: proposeAvailable.trim() || undefined,
      });
      setProposeOpen(false);
      if (roomId) go(`/room/${roomId}`);
      else notify('제안 채팅방을 열지 못했어요.');
    } catch (err) {
      setProposeError(err instanceof Error ? err.message : '제안을 보내지 못했어요.');
    } finally {
      setProposeBusy(false);
    }
  };

  const askRemove = () => setConfirmOpen(true);
  const confirmRemove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      removeSeekerPost(post.id);
      notify('구직글을 내렸어요');
      setConfirmOpen(false);
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : '구직글을 내리지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  return (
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
            <View style={[styles.heroTop, { top: inSheet ? 8 : insets.top + 8 }]}>
              <CircleIconButton icon={backIcon} onPress={onClose} accessibilityLabel={backLabel} variant="overlay" size={42} />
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
                        userId: post.userId,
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
            <PressableScale
              onPress={
                profileRouteForSeeker(post)
                  ? () => go(profileRouteForSeeker(post) as string)
                  : undefined
              }
              disabled={!profileRouteForSeeker(post)}
              haptic="selection"
              style={[styles.heroInfo, { paddingTop: inSheet ? 58 : insets.top + 62 }]}
              accessibilityRole={profileRouteForSeeker(post) ? 'button' : undefined}
              accessibilityLabel={profileRouteForSeeker(post) ? `${post.name} 프로필 보기` : undefined}>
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
              {profileRouteForSeeker(post) ? (
                <Ionicons name="chevron-forward" size={20} color={colors.ink4} />
              ) : null}
            </PressableScale>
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
            <>
              <PressableScale
                onPress={() => toggleSeekerFavorite(post.id)}
                haptic="selection"
                style={[styles.favBtn, isFavorite && styles.favBtnOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: isFavorite }}
                accessibilityLabel={isFavorite ? '구직자 찜 해제' : '구직자 찜하기'}>
                <Ionicons name={isFavorite ? 'heart' : 'heart-outline'} size={23} color={isFavorite ? colors.limeInk : colors.ink2} />
              </PressableScale>
              <PrimaryButton
                label="채팅으로 제안"
                icon="chatbubble-ellipses-outline"
                onPress={openPropose}
                style={{ flex: 1 }}
              />
            </>
          )}
        </View>

        {/* 채팅으로 제안 — 제안 급여 · 가능일 · 한마디 */}
        <BottomSheet
          visible={proposeOpen}
          onClose={() => {
            if (!proposeBusy) setProposeOpen(false);
          }}
          title="채팅으로 제안하기"
          subtitle={`${post.name}님에게 보낼 제안이에요`}
          scrollable
          footer={
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <GhostButton label="취소" onPress={() => setProposeOpen(false)} disabled={proposeBusy} style={{ flex: 1 }} />
              <PrimaryButton
                label={proposeBusy ? '보내는 중…' : '제안 보내기'}
                icon="paper-plane-outline"
                onPress={() => void submitPropose()}
                disabled={proposeBusy}
                style={{ flex: 1.5 }}
              />
            </View>
          }>
          <View style={{ gap: 6 }}>
            <Text style={styles.fieldLabel}>제안 급여 (원)</Text>
            <TextInput
              value={proposePay}
              onChangeText={(t) => setProposePay(t.replace(/[^0-9]/g, '').slice(0, 9))}
              keyboardType="number-pad"
              placeholder={post.payType === '협의' ? '희망 급여 협의 — 적지 않아도 돼요' : '예: 180000'}
              placeholderTextColor={colors.ink4}
              style={styles.fieldInput}
              accessibilityLabel="제안 급여"
            />
            <Text style={[styles.fieldLabel, { marginTop: 10 }]}>가능일</Text>
            <TextInput
              value={proposeAvailable}
              onChangeText={setProposeAvailable}
              placeholder="예: 내일부터, 이번 주"
              placeholderTextColor={colors.ink4}
              maxLength={40}
              style={styles.fieldInput}
              accessibilityLabel="가능일"
            />
            <Text style={[styles.fieldLabel, { marginTop: 10 }]}>한마디</Text>
            <TextInput
              value={proposeMessage}
              onChangeText={setProposeMessage}
              placeholder="예: 잠실 목공 현장, 내일부터 3일 가능하실까요?"
              placeholderTextColor={colors.ink4}
              multiline
              maxLength={300}
              style={[styles.fieldInput, { minHeight: 84, textAlignVertical: 'top' }]}
              accessibilityLabel="제안 한마디"
            />
            {proposeError ? <Text style={styles.fieldError}>{proposeError}</Text> : null}
            <Text style={styles.fieldHint}>
              보내면 제안 전용 채팅방이 열리고, 상대가 알림으로 받아요.
            </Text>
          </View>
        </BottomSheet>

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
  );
}

const styles = themedStyles(() => {
  const light = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    sheetTopRow: { flexDirection: 'row', alignItems: 'center' },
    content: { width: '100%', maxWidth: 760, alignSelf: 'center' },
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
      backgroundColor: light ? '#FFFFFF' : colors.boxBg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.cardBorder2,
    },
    reportBtn: {
      flex: 1,
      minHeight: 52,
      borderRadius: radius.pill,
      backgroundColor: light ? '#FFFFFF' : colors.surface2,
      borderWidth: 1,
      borderColor: light ? colors.line2 : colors.cardBorder2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 14,
    },
    reportBtnText: { ...type.bodyBold, fontSize: 15.5, color: colors.ink2 },
    favBtn: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: light ? '#FFFFFF' : colors.surface2,
      borderWidth: 1,
      borderColor: light ? colors.line2 : colors.cardBorder2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    favBtnOn: { backgroundColor: colors.limeDim, borderColor: colors.cardAccent },
    fieldLabel: { ...type.small, color: colors.ink3, fontWeight: '700' },
    fieldInput: {
      minHeight: 48,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line,
      ...type.body,
      color: colors.ink,
    },
    fieldError: { ...type.small, color: colors.danger, fontWeight: '700', marginTop: 6 },
    fieldHint: { ...type.small, color: colors.ink3, lineHeight: 18, marginTop: 8 },
    notFound: { marginTop: 80, alignItems: 'center', gap: 8 },
    title: { ...type.screenTitle, fontSize: 22, lineHeight: 30, textAlign: 'center' },
  });
});
