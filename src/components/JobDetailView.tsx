import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApplicationStatusChip, BizBadge, LevelBadge, ProcessBadge, RoleBadges, UrgentBadge } from '@/components/Badges';
import { AppImage } from '@/components/AppImage';
import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { LoginSheet } from '@/components/LoginSheet';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PressableScale } from '@/components/PressableScale';
import { Avatar } from '@/components/Avatar';
import { JOB_IMAGES } from '@/data/images';
import { defaultApplyMessage } from '@/domain/applyMessage';
import {
  ROLE_META,
  dateLabelFromToday,
  formatNumber,
  formatPay,
  haversineKm,
  payNoteFor,
  roleFullLabel,
  rolesLabel,
  scheduleLabel,
  splitRoles,
  timeAgo,
} from '@/domain/format';
import { levelOf } from '@/domain/levels';
import { profileRouteForJob } from '@/domain/publicProfile';
import type { Job } from '@/domain/types';
import { getDong, getJob, myApplicationForJob, useApp } from '@/store/AppStore';
import { sharePost } from '@/utils/share';
import { sideInsetFor } from '@/domain/layout';
import { useLayout } from '@/hooks/useLayout';
import { colors, radius, sp, type, themedStyles, getThemeSkin } from '@/theme/tokens';

const MESSAGE_EXAMPLES = ['내일 오전부터 바로 가능합니다', '팀 2인으로 출근 가능해요', '비슷한 현장 경험 많습니다'];

/**
 * 구인 공고 상세 내용 — 현장 사진 · 핵심 정보 · 발주자 · 작업 내용 · 하단 지원 바 · 지원 시트
 * · 구인구직 목록에서는 `JobDetailSheet`(아래에서 올라오는 시트) 안에 `inSheet` 로 들어간다 (2026-12-31)
 * · 알림·공유 링크로 바로 들어오면 `/job/[id]` 화면이 이 내용을 그대로 보여 준다
 */
export function JobDetailView({
  jobId,
  inSheet = false,
  onClose,
  onNavigate,
  onLoggedIn,
}: {
  jobId: string;
  /** 시트 안에 들어간 모드 — 위쪽 세이프 에어리어를 비우지 않고, 뒤로 버튼이 닫기(X)가 된다 */
  inSheet?: boolean;
  /** 뒤로(화면) 또는 시트 닫기 */
  onClose: () => void;
  /** 다른 화면(프로필·지원자·채팅·수정 등)으로 넘어가기 — 시트에서는 시트를 닫은 뒤 넘긴다 */
  onNavigate?: (route: string) => void;
  /** 체험 모드 로그인 시트를 마친 뒤 (화면에서는 홈/프로필로 보낸다) */
  onLoggedIn?: (isNew: boolean) => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const go = useCallback(
    (route: string) => {
      if (onNavigate) onNavigate(route);
      else router.push(route as never);
    },
    [onNavigate, router],
  );
  const { state, mode, notify, toggleFavorite, applyToJob, updateJob, deleteJob } = useApp();
  const [applyOpen, setApplyOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [confirmAction, setConfirmAction] = useState<'close' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);

  const job = getJob(state, jobId);
  const dong = getDong(state);

  const applied = job ? myApplicationForJob(state, job.id) : undefined;
  const favorite = job ? state.favorites.includes(job.id) : false;
  const applicantsCount = useMemo(
    () => (job ? state.applicants.filter((a) => a.jobId === job.id && a.status !== '다음에').length : 0),
    [state.applicants, job],
  );

  if (!job) {
    return (
      <View style={[styles.root, { paddingTop: inSheet ? 8 : insets.top + 12, paddingHorizontal: 16 }]}>
        <View style={styles.sheetTopRow}>
          <CircleIconButton
            icon={inSheet ? 'close' : 'chevron-back'}
            onPress={onClose}
            accessibilityLabel={inSheet ? '닫기' : '뒤로'}
          />
        </View>
        <View style={styles.notFound}>
          <Text style={styles.title}>공고를 찾을 수 없어요</Text>
          <Text style={styles.memoText}>이미 마감됐거나 삭제된 공고예요.</Text>
        </View>
      </View>
    );
  }

  const distanceKm = haversineKm(dong.lat, dong.lng, job.lat, job.lng);
  const isMine = !!job.mine;

  const runManage = async (action: 'close' | 'reopen' | 'delete') => {
    if (busy || !job) return;
    setBusy(true);
    try {
      if (action === 'close') {
        await updateJob(job.id, { status: '마감' });
        notify('공고를 마감했어요 · 지원자에게 채용이 끝났다고 알렸어요');
      } else if (action === 'reopen') {
        await updateJob(job.id, { status: '모집중' });
        notify('다시 모집을 시작했어요');
      } else {
        await deleteJob(job.id);
        notify('공고를 삭제했어요');
        onClose();
        return;
      }
      setConfirmAction(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : '처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };
  const contractorTemp = isMine ? state.me.temp : job.contractorTemp;
  const contractorBiz = isMine ? state.me.verifiedBiz : job.contractorBiz;
  const contractorResponse = isMine ? state.me.responseRate : job.contractorResponseRate;
  const contractorLevel = levelOf({ temp: contractorTemp, completedJobs: 6, rehires: 0, tagsCount: 0 });
  /** 발주자(공고 작성자) 공개 프로필 — 누르면 /user/:id */
  const ownerProfileRoute = profileRouteForJob(job);

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 110 + insets.bottom, width: '100%', maxWidth: layout.contentMax, alignSelf: 'center' }]}
        showsVerticalScrollIndicator={false}>
        {/* 현장 사진 */}
        <View style={styles.hero}>
          {job.photos?.[0] || job.imageKey ? (
            <AppImage
              source={job.photos?.[0] ? { uri: job.photos[0], thumb: job.photoThumbs?.[0] } : JOB_IMAGES[job.imageKey as Exclude<typeof job.imageKey, null | undefined>]}
              tier="full"
              style={StyleSheet.absoluteFill}
              transition={150}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.heroEmpty]}>
              <Text style={styles.heroEmptyText}>현장 사진 없음</Text>
            </View>
          )}
          <LinearGradient
            colors={['rgba(14,15,16,0.55)', 'rgba(14,15,16,0.05)', 'rgba(14,15,16,0.55)']}
            locations={[0, 0.4, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.heroTop, { top: inSheet ? 8 : insets.top + 8 }]}>
            <CircleIconButton
              icon={inSheet ? 'close' : 'chevron-back'}
              onPress={onClose}
              accessibilityLabel={inSheet ? '닫기' : '뒤로'}
              variant="overlay"
              size={42}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <CircleIconButton
                icon="share-social-outline"
                onPress={() => void sharePost('job', job.id, job.title)}
                accessibilityLabel="공고 공유하기"
                variant="overlay"
                size={42}
              />
              {isMine ? null : (
                <CircleIconButton
                  icon="ellipsis-horizontal"
                  onPress={() =>
                    setReportTarget({
                      id: job.id,
                      author: job.contractor,
                      userId: job.ownerId,
                      targetType: 'job',
                      label: job.title,
                    })
                  }
                  accessibilityLabel="신고 또는 차단"
                  variant="overlay"
                  size={42}
                />
              )}
              <CircleIconButton
                icon={favorite ? 'heart' : 'heart-outline'}
                onPress={() => toggleFavorite(job.id)}
                accessibilityLabel={favorite ? '찜 해제' : '찜하기'}
                variant="overlay"
                size={42}
                iconColor={favorite ? colors.limeInk : colors.ink}
              />
            </View>
          </View>
        </View>

        <View style={styles.body}>
          <View style={styles.badges}>
            {job.urgent ? <UrgentBadge /> : null}
            <ProcessBadge process={job.process} />
            <RoleBadges role={job.role} />
            {applied ? <ApplicationStatusChip status={applied.status} /> : null}
            {job.status !== '모집중' ? <ApplicationStatusChip status={job.status === '마감' ? '작업확정' : '작업완료'} /> : null}
          </View>

          <Text style={styles.title} lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced">
            {job.title}
          </Text>

          {/* 내 공고면 — 수정 · 조기 마감/다시 모집 · 삭제 */}
          {isMine ? (
            <View style={styles.manageRow}>
              <GhostButton label="수정" icon="create-outline" small onPress={() => go(`/register?edit=${job.id}`)} />
              {job.status === '모집중' ? (
                <GhostButton label="조기 마감" icon="checkmark-done-outline" small onPress={() => setConfirmAction('close')} />
              ) : job.status === '마감' && !job.confirmedWith ? (
                <GhostButton label="다시 모집" icon="refresh-outline" small onPress={() => void runManage('reopen')} />
              ) : null}
              <GhostButton label="삭제" icon="trash-outline" small onPress={() => setConfirmAction('delete')} />
            </View>
          ) : null}

          {/* 핵심 정보 카드 */}
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Ionicons name="cash-outline" size={19} color={colors.limeInk} />
              <Text style={styles.infoPay}>{formatPay(job.payType, job.payAmount)}</Text>
            </View>
            <View style={styles.infoRow}>
              <Ionicons name="person-outline" size={18} color={colors.limeInk} />
              <Text style={styles.infoText}>
                모집 역할 · {rolesLabel(job.role)}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Ionicons name="calendar-outline" size={18} color={colors.limeInk} />
              <Text style={styles.infoText}>{scheduleLabel(job)}</Text>
            </View>
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={18} color={colors.limeInk} />
              <Text style={styles.infoText}>
                {job.dong} · {distanceKm.toFixed(1)}km{job.site ? ` · ${job.site}` : ''}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Ionicons name="hourglass-outline" size={18} color={colors.limeInk} />
              <Text style={styles.infoText}>
                {isMine ? `지원자 ${applicantsCount}명` : `지원자 ${job.applicants}명`} · {timeAgo(job.minsAgo)} 등록
              </Text>
            </View>
          </View>

          {/* 발주자 — 누르면 공개 프로필(/user/:id) */}
          <PressableScale
            onPress={ownerProfileRoute ? () => go(ownerProfileRoute) : undefined}
            disabled={!ownerProfileRoute}
            haptic="selection"
            style={styles.ownerRow}
            accessibilityRole={ownerProfileRoute ? 'button' : undefined}
            accessibilityLabel={ownerProfileRoute ? `${job.contractor} 프로필 보기` : undefined}>
            <Avatar initial={isMine ? state.me.initial : job.contractor.charAt(0)} size={46} uri={isMine ? state.me.photoUri : null} />
            <View style={{ flex: 1 }}>
              <View style={styles.ownerNameRow}>
                <Text style={styles.ownerName}>{job.contractor}</Text>
                {contractorBiz ? <BizBadge compact /> : null}
              </View>
              <View style={styles.ownerMetaRow}>
                <Ionicons name="speedometer-outline" size={14} color={colors.limeInk} />
                <Text style={styles.ownerMeta}>신뢰도 {contractorTemp.toFixed(1)}</Text>
                <View style={styles.dotSep} />
                <Text style={styles.ownerMeta}>응답률 {contractorResponse}%</Text>
                <View style={styles.dotSep} />
                <LevelBadge level={contractorLevel} size="sm" />
              </View>
            </View>
            {ownerProfileRoute ? <Ionicons name="chevron-forward" size={18} color={colors.ink4} /> : null}
          </PressableScale>

          <View style={styles.divider} />

          <Text style={styles.sectionTitle}>작업 내용</Text>
          <Text style={styles.memoText} lineBreakStrategyIOS="hangul-word">{job.memo}</Text>

          <View style={styles.divider} />

          <Text style={styles.sectionTitle}>현장 정보</Text>
          <View style={styles.factRow}>
            <Text style={styles.factKey}>위치</Text>
            <Text style={styles.factVal}>
              내 위치에서 {distanceKm.toFixed(1)}km
            </Text>
          </View>
          <View style={styles.factRow}>
            <Text style={styles.factKey}>날짜</Text>
            <Text style={styles.factVal}>
              {dateLabelFromToday(job.startInDays)}부터 · {job.periodDays}일간
            </Text>
          </View>
          <View style={styles.factRow}>
            <Text style={styles.factKey}>역할</Text>
            <Text style={styles.factVal} lineBreakStrategyIOS="hangul-word">
              {splitRoles(job.role).map((r) => `${ROLE_META[r].full} — ${ROLE_META[r].hint}`).join(' / ') || job.role}
            </Text>
          </View>
          <View style={styles.factRow}>
            <Text style={styles.factKey}>지급</Text>
            <Text style={styles.factVal}>
              {job.payType} · {payNoteFor(job.payType)}
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* 하단 고정 바 */}
      <View
        style={[
          styles.bottomBar,
          {
            paddingBottom: Math.max(insets.bottom, 14),
            ...(inSheet
              ? { left: 0, right: 0 }
              : { left: sideInsetFor(layout.width, layout.contentMax), right: sideInsetFor(layout.width, layout.contentMax) }),
          },
        ]}>
        <PressableScale
          onPress={() => toggleFavorite(job.id)}
          style={styles.heartBtn}
          accessibilityRole="button"
          accessibilityLabel={favorite ? '찜 해제' : '찜하기'}>
          <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={24} color={favorite ? colors.limeInk : colors.ink} />
        </PressableScale>

        {isMine ? (
          <PrimaryButton
            label={`지원자 ${applicantsCount}명 보기`}
            onPress={() => go(`/applicants/${job.id}`)}
            style={{ flex: 1 }}
          />
        ) : applied ? (
          <PressableScale
            onPress={() => go(`/room/${applied.roomId}`)}
            style={styles.appliedBtn}
            accessibilityRole="button"
            accessibilityLabel="지원 완료, 채팅 보기">
            <Ionicons name="checkmark-circle" size={20} color={colors.limeInk} />
            <Text style={styles.appliedText}>
              {applied.status === '지원완료' ? '지원 완료 · 채팅 보기' : `${applied.status === '채팅중' ? '채팅중' : applied.status === '작업확정' ? '작업 확정' : '작업 완료'} · 채팅 보기`}
            </Text>
          </PressableScale>
        ) : (
          <PrimaryButton
            label="지원하기"
            onPress={() => (mode === 'live' ? setApplyOpen(true) : setLoginOpen(true))}
            style={{ flex: 1 }}
          />
        )}
      </View>

      {!isMine && !applied ? (
        <ApplySheet
          job={job}
          visible={applyOpen}
          onClose={() => setApplyOpen(false)}
          onEditProfile={() => go('/profile')}
        />
      ) : null}
      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={(isNew) => {
          setLoginOpen(false);
          onLoggedIn?.(!!isNew);
        }}
      />
      <PostActionSheet target={reportTarget} onClose={() => setReportTarget(null)} />
      <ConfirmSheet
        visible={!!confirmAction}
        title={confirmAction === 'delete' ? '이 공고를 삭제할까요?' : '공고를 조기 마감할까요?'}
        message={
          confirmAction === 'delete'
            ? '삭제한 공고는 다시 볼 수 없어요.'
            : '지원자에게 채용이 끝났다고 알려요. 작업 확정 전이면 다시 모집할 수 있어요.'
        }
        confirmLabel={confirmAction === 'delete' ? '삭제' : '조기 마감'}
        busy={busy}
        onConfirm={() => void runManage(confirmAction === 'delete' ? 'delete' : 'close')}
        onClose={() => setConfirmAction(null)}
      />
    </View>
  );
}

/** 지원하기 바텀시트 — 내 간편 지원 프로필 요약 + 한마디 + 가능 날짜 */
function ApplySheet({
  job,
  visible,
  onClose,
  onEditProfile,
}: {
  job: Job;
  visible: boolean;
  onClose: () => void;
  onEditProfile: () => void;
}) {
  const { state, notify, applyToJob } = useApp();
  const me = state.me;
  const myLevel = levelOf({ ...me, tagsCount: me.tagsReceived.length });

  const defaultMessage = defaultApplyMessage(me);
  const [message, setMessage] = useState(defaultMessage);
  /** 제시 급여 입력칸에 포커스가 오면 시트를 맨 아래로 스크롤해 고정 버튼에 가리지 않게 한다 */
  const [payFocus, setPayFocus] = useState(0);
  const dateOptions = [
    '오늘부터 가능',
    '내일부터 가능',
    // 요일 괄호('(수)')는 빼서 세 칩이 한 줄에 들어가게 — 상세 정보의 날짜에는 요일이 그대로 보인다
    `${dateLabelFromToday(job.startInDays).replace(/\([^)]*\)/, '')}부터 가능`,
  ];
  const [available, setAvailable] = useState(dateOptions[2]);
  const [proposedDigits, setProposedDigits] = useState('');
  const [sent, setSent] = useState(false);
  const proposedAmount = Number(proposedDigits || '0');

  const submit = async () => {
    if (!message.trim() || sent) return;
    setSent(true);
    try {
      await applyToJob(job.id, {
        message: message.trim(),
        available,
        proposedPay: proposedAmount >= 10000 ? proposedAmount : undefined,
      });
    } catch (err) {
      setSent(false);
      notify(err instanceof Error ? err.message : '지원을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
      return;
    }
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    notify(`지원 완료! '내 활동'과 '채팅'에 반영했어요`);
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="지원하기"
      subtitle={job.title}
      bodyBottomInset={32}
      scrollToEndKey={payFocus}
      footer={<PrimaryButton label="지원 보내기" icon="paper-plane-outline" onPress={submit} disabled={!message.trim()} />}>
      {/* 내 지원 프로필 요약 */}
      <View style={styles.profileCard}>
        <View style={styles.profileHead}>
          <Avatar initial={me.initial} size={44} highlight uri={me.photoUri} />
          <View style={{ flex: 1 }}>
            <View style={styles.profileNameRow}>
              <Text style={styles.profileName}>{me.name}</Text>
              <LevelBadge level={myLevel} size="sm" />
            </View>
            <Text style={styles.profileSub}>
              {me.processes.join(' · ')} · {me.role} · 경력 {me.careerYears}년 · {me.dong}
            </Text>
          </View>
          <View style={styles.profileTemp}>
            <Text style={styles.profileTempLabel}>신뢰도</Text>
            <Text style={styles.profileTempValue}>{me.temp.toFixed(1)}</Text>
          </View>
        </View>
        <View style={styles.tagRow}>
          {me.tagsReceived.slice(0, 2).map((t) => (
            <View key={t} style={styles.tagPill}>
              <Ionicons name="thumbs-up" size={12} color={colors.limeInk} />
              <Text style={styles.tagText}>{t}</Text>
            </View>
          ))}
          {me.verifiedBiz ? <BizBadge compact /> : null}
        </View>
        <PressableScale
          onPress={() => {
            onClose();
            onEditProfile();
          }}
          style={styles.editProfileRow}
          accessibilityRole="button"
          accessibilityLabel="간편 지원 프로필 편집">
          <Ionicons name="create-outline" size={15} color={colors.ink2} />
          <Text style={styles.editProfileText}>한 번 저장해 둔 간편 지원 프로필 · 수정하기</Text>
          <Ionicons name="chevron-forward" size={15} color={colors.ink3} />
        </PressableScale>
      </View>

      <Text style={styles.fieldLabel}>한마디</Text>
      <TextInput
        value={message}
        onChangeText={setMessage}
        style={styles.messageInput}
        placeholder="발주자에게 전할 한마디"
        placeholderTextColor={colors.ink4}
        multiline
        maxLength={120}
      />
      {/* 예시 문구는 가로 스크롤 한 줄 — 시트 높이를 줄여 제시 급여 입력칸이 버튼 위에 바로 보이게 */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.exampleScroll}
        contentContainerStyle={styles.exampleRow}
        keyboardShouldPersistTaps="handled">
        {MESSAGE_EXAMPLES.map((m) => (
          <FilterChip key={m} label={m} active={message === m} onPress={() => setMessage(m)} compact />
        ))}
      </ScrollView>

      <Text style={styles.fieldLabel}>가능 날짜</Text>
      <View style={styles.chipRow}>
        {dateOptions.map((d) => (
          <FilterChip key={d} label={d} active={available === d} onPress={() => setAvailable(d)} compact />
        ))}
      </View>

      <View style={styles.proposedHead}>
        <Text style={styles.fieldLabel}>제시 급여</Text>
        <PressableScale
          onPress={() => setProposedDigits('')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="공고 급여대로">
          <Text style={[styles.proposedReset, proposedDigits === '' && { color: colors.limeInk }]}>
            공고 급여대로 ({formatPay(job.payType, job.payAmount)})
          </Text>
        </PressableScale>
      </View>
      <TextInput
        value={proposedDigits ? formatNumber(proposedAmount) : ''}
        onChangeText={(v) => setProposedDigits(v.replace(/[^0-9]/g, '').slice(0, 9))}
        style={styles.messageInput}
        placeholder="다르게 원하는 급여가 있으면 직접 입력 (선택)"
        placeholderTextColor={colors.ink4}
        keyboardType="number-pad"
        maxLength={11}
        onFocus={() => setPayFocus((n) => n + 1)}
      />
      {proposedAmount >= 10000 ? (
        <Text style={styles.proposedPreview}>제시 급여 · {formatNumber(proposedAmount)}원으로 지원해요</Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = themedStyles(() => {
  /** 2027-01-02 재설계 — 라이트 스킨은 반투명 대신 불투명 흰 판(뒤 글씨 비침 방지) */
  const light = getThemeSkin() === 'white-lime';
  return StyleSheet.create({
  heroEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface3,
  },
  heroEmptyText: {
    ...type.sub,
    color: colors.ink3,
    fontWeight: '700',
  },
  root: { flex: 1, backgroundColor: colors.bg },
  sheetTopRow: { flexDirection: 'row', alignItems: 'center' },
  content: {},
  hero: {
    height: 270,
    backgroundColor: colors.surface,
  },
  heroTop: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  manageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  title: {
    ...type.screenTitle,
    fontSize: 24,
    lineHeight: 32,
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
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  infoPay: {
    ...type.header,
    color: colors.limeInk,
  },
  infoText: {
    ...type.body,
    color: colors.ink,
    flex: 1,
    fontSize: 15.5,
  },
  ownerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    marginBottom: 4,
  },
  ownerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ownerName: {
    ...type.cardTitle,
  },
  ownerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 4,
  },
  ownerMeta: {
    ...type.sub,
    color: colors.ink2,
    fontWeight: '600',
  },
  dotSep: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.ink4,
    marginHorizontal: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.line,
    marginVertical: 16,
  },
  sectionTitle: {
    ...type.cardTitle,
    marginBottom: 8,
  },
  memoText: {
    ...type.body,
    fontSize: 16,
    lineHeight: 25,
  },
  factRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 8,
  },
  factKey: {
    ...type.sub,
    width: 44,
    color: colors.ink4,
  },
  factVal: {
    ...type.body,
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink2,
  },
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
  heartBtn: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: light ? '#FFFFFF' : colors.surface2,
    borderWidth: 1,
    borderColor: light ? colors.line2 : colors.cardBorder2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appliedBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.pill,
    backgroundColor: light ? '#FFFFFF' : colors.surface2,
    borderWidth: 1,
    borderColor: light ? colors.line2 : colors.cardAccent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  appliedText: {
    ...type.bodyBold,
    fontSize: 16,
    color: colors.limeInk,
  },
  notFound: {
    marginTop: 80,
    alignItems: 'center',
    gap: 8,
  },

  // ApplySheet
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 14,
    gap: 10,
  },
  profileHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  profileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  profileName: {
    ...type.cardTitle,
    fontSize: 17,
  },
  profileSub: {
    ...type.sub,
    marginTop: 2,
  },
  profileTemp: {
    alignItems: 'flex-end',
  },
  profileTempLabel: {
    ...type.small,
    fontSize: 11,
    color: colors.ink4,
  },
  profileTempValue: {
    ...type.header,
    fontSize: 19,
    color: colors.limeInk,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  tagText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.limeInk,
  },
  editProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  editProfileText: {
    ...type.sub,
    flex: 1,
    color: colors.ink2,
  },
  fieldLabel: {
    ...type.chip,
    color: colors.ink,
    fontSize: 15,
    marginTop: 4,
    marginBottom: -4,
  },
  proposedHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  proposedReset: {
    ...type.small,
    color: colors.ink3,
    textAlign: 'right',
    flex: 1,
  },
  proposedPreview: {
    ...type.small,
    color: colors.limeInk,
    marginTop: 6,
  },
  messageInput: {
    minHeight: 72,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...type.body,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  /** 예시 문구 가로 스크롤 — 본문 좌우 여백(20)을 뚫고 화면 끝까지 밀 수 있게 */
  exampleScroll: {
    marginHorizontal: -sp.xl,
    flexGrow: 0,
  },
  exampleRow: {
    flexDirection: 'row',
    gap: 7,
    paddingHorizontal: sp.xl,
    paddingRight: 28,
  },
  });
});
