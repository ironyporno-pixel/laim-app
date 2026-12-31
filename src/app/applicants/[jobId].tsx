import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { ApplicationStatusChip, LevelBadge, RoleBadge } from '@/components/Badges';
import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { dateLabelFromToday, formatPay, rolesLabel, shortPeriodLabel } from '@/domain/format';
import { levelOf } from '@/domain/levels';
import type { Applicant, ConfirmCard, Job, Process } from '@/domain/types';
import { applicantsForJob, getJob, useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

export default function ApplicantsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ jobId: string }>();
  const { state, notify, chatWithApplicant, passApplicant, confirmJob, regulars, addRegular, removeRegular } = useApp();
  const job = getJob(state, params.jobId);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Applicant | null>(null);

  const list = useMemo(
    () => (job ? applicantsForJob(state, job.id).filter((a) => a.status !== '다음에') : []),
    [state, job],
  );
  const detail = detailId ? state.applicants.find((a) => a.id === detailId) ?? null : null;

  const regularOf = (a: Applicant) => regulars.find((r) => r.name === a.name && r.process === a.processLabel);
  const toggleRegular = (a: Applicant) => {
    const existing = regularOf(a);
    if (existing) {
      removeRegular(existing.id);
      notify(`${a.name}님을 단골에서 해제했어요`);
      return;
    }
    addRegular({ name: a.name, role: a.role, process: a.processLabel as Process, temp: a.temp });
  };

  if (!job) {
    return (
      <SafeAreaView edges={['top']} style={styles.root}>
        <View style={styles.headerRow}>
          <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" variant="plain" />
        </View>
        <Text style={styles.bigTitle}>공고를 찾을 수 없어요</Text>
      </SafeAreaView>
    );
  }

  const openChat = async (a: Applicant) => {
    const roomId = await chatWithApplicant(a.id);
    if (roomId) {
      setDetailId(null);
      router.push(`/room/${roomId}`);
    }
  };

  const pass = (a: Applicant) => {
    passApplicant(a.id);
    setDetailId(null);
    notify(`${a.name}님을 '다음에'로 넘겼어요`);
  };

  const submitConfirm = async (a: Applicant, card: ConfirmCard) => {
    const roomId = await chatWithApplicant(a.id);
    if (!roomId) return;
    try {
      await confirmJob(roomId, card);
    } catch (err) {
      notify(err instanceof Error ? err.message : '작업 확정을 보내지 못했어요.');
      return;
    }
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    setConfirmTarget(null);
    setDetailId(null);
    notify(`${a.name}님과 작업을 확정했어요 · 확정 카드를 보냈어요`);
    router.push(`/room/${roomId}`);
  };

  return (
    <SwipeBack>
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.headerRow}>
        <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" variant="plain" size={40} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.bigTitle}>지원자 목록 ({list.length})</Text>

        {/* 공고 요약 바 */}
        <View style={styles.summaryBar}>
          <View style={styles.summaryDot} />
          <Text style={styles.summaryText} numberOfLines={1}>
            {job.shortTitle} · {shortPeriodLabel(job.startInDays, job.periodDays)}
          </Text>
          <Text style={[styles.summaryStatus, job.status !== '모집중' && { color: colors.ink3 }]}>
            {job.status === '모집중' ? '모집중' : job.confirmedWith ? `${job.confirmedWith}님 확정` : job.status}
          </Text>
        </View>

        {list.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="people-outline" size={30} color={colors.ink4} />
            <Text style={styles.emptyTitle}>아직 지원자가 없어요</Text>
            <Text style={styles.emptyText}>공고가 노출되면 지원자가 여기에 모여요.</Text>
          </View>
        ) : (
          <View style={styles.list}>
            {list.map((a) => {
              const lv = levelOf(a);
              const locked = a.status === '작업확정' || a.status === '작업완료';
              return (
                <PressableScale
                  key={a.id}
                  onPress={() => setDetailId(a.id)}
                  style={styles.card}
                  accessibilityRole="button"
                  accessibilityLabel={`${a.name} 지원자 상세`}>
                  {/* 이름 · 등급 · 거리 · 신뢰도 */}
                  <View style={styles.cardHead}>
                    <Avatar initial={a.initial} size={46} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={styles.nameRow}>
                        <Text style={styles.name}>{a.name}</Text>
                        <LevelBadge level={lv} />
                        {a.status !== '지원완료' && a.status !== '채팅중' ? <ApplicationStatusChip status={a.status} /> : null}
                      </View>
                      <View style={styles.metaRow}>
                        <RoleBadge role={a.role} compact />
                        <Text style={styles.meta} numberOfLines={1}>
                          {a.processLabel} · {a.yearsLabel} · {a.distanceKm.toFixed(1)}km
                        </Text>
                      </View>
                    </View>
                    <View style={styles.tempBox}>
                      <Text style={styles.tempLabel}>신뢰도</Text>
                      <View style={styles.tempValueRow}>
                        <Ionicons name="speedometer-outline" size={16} color={colors.limeInk} />
                        <Text style={styles.tempValue}>{a.temp.toFixed(1)}</Text>
                      </View>
                      <PressableScale
                        onPress={() => toggleRegular(a)}
                        style={styles.starBtn}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={regularOf(a) ? `${a.name} 단골 해제` : `${a.name} 단골로 찜하기`}>
                        <Ionicons
                          name={regularOf(a) ? 'star' : 'star-outline'}
                          size={20}
                          color={regularOf(a) ? colors.limeInk : colors.ink3}
                        />
                      </PressableScale>
                    </View>
                  </View>

                  {/* 받은 평판 */}
                  {a.tags.length > 0 ? (
                    <View style={styles.tagPill}>
                      <Ionicons name="thumbs-up" size={13} color={colors.limeInk} />
                      <Text style={styles.tagText} numberOfLines={1}>
                        {a.tags.join(' · ')}
                      </Text>
                    </View>
                  ) : null}

                  {/* 제시 급여 */}
                  {a.proposedPay ? (
                    <View style={styles.proposedRow}>
                      <Ionicons name="cash-outline" size={13} color={colors.limeInk} />
                      <Text style={styles.proposedText}>제시 급여 · {formatPay('일당', a.proposedPay)}</Text>
                    </View>
                  ) : null}

                  {/* 한마디 */}
                  <Text style={styles.message}>“{a.message}”</Text>

                  {/* 버튼 */}
                  {locked ? (
                    <View style={styles.btnRow}>
                      <GhostButton label="채팅 보기" onPress={() => openChat(a)} style={{ flex: 1 }} icon="chatbubble-ellipses-outline" />
                      <View style={styles.lockedHint}>
                        <Text style={styles.lockedHintText}>{a.status === '작업확정' ? '확정된 지원자' : '작업 완료'}</Text>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.btnRow}>
                      <GhostButton label="채팅하기" onPress={() => openChat(a)} style={styles.flexBtn} />
                      <GhostButton label="다음에" onPress={() => pass(a)} style={styles.flexBtn} />
                      <PrimaryButton
                        label="작업 확정"
                        onPress={() => setConfirmTarget(a)}
                        style={styles.flexBtnPrimary}
                      />
                    </View>
                  )}
                </PressableScale>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* 지원자 상세 시트 */}
      <BottomSheet visible={!!detail} onClose={() => setDetailId(null)} title={detail ? `${detail.name} 지원자` : ''} subtitle={detail ? `${detail.processLabel} · ${detail.role} · ${detail.yearsLabel}` : undefined}>
        {detail ? <ApplicantDetail applicant={detail} job={job} /> : null}
      </BottomSheet>

      {/* 작업 확정 시트 */}
      {confirmTarget ? (
        <ConfirmSheet
          applicant={confirmTarget}
          job={job}
          visible={!!confirmTarget}
          onClose={() => setConfirmTarget(null)}
          onSubmit={(card) => submitConfirm(confirmTarget, card)}
        />
      ) : null}
    </SafeAreaView>
    </SwipeBack>
  );
}

function ApplicantDetail({ applicant: a, job }: { applicant: Applicant; job: Job }) {
  const lv = levelOf(a);
  const { state, regulars, addRegular, removeRegular, notify } = useApp();
  const existing = regulars.find((r) => r.name === a.name && r.process === a.processLabel);
  const toggleRegular = () => {
    if (existing) {
      removeRegular(existing.id);
      notify(`${a.name}님을 단골에서 해제했어요`);
      return;
    }
    addRegular({ name: a.name, role: a.role, process: a.processLabel as Process, temp: a.temp });
  };
  const roomId = state.rooms.find((r) => r.applicantId === a.id)?.id;
  const router = useRouter();
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.detailHead}>
        <Avatar initial={a.initial} size={54} highlight />
        <View style={{ flex: 1 }}>
          <View style={styles.nameRow}>
            <Text style={styles.detailName}>{a.name}</Text>
            <LevelBadge level={lv} />
            <RoleBadge role={a.role} />
          </View>
          <Text style={styles.meta}>
            {a.processLabel} · {a.role} · {a.yearsLabel} · {a.distanceKm.toFixed(1)}km
          </Text>
        </View>
        <View style={styles.tempBox}>
          <Text style={styles.tempLabel}>신뢰도</Text>
          <View style={styles.tempValueRow}>
            <Ionicons name="speedometer-outline" size={16} color={colors.limeInk} />
            <Text style={styles.tempValue}>{a.temp.toFixed(1)}</Text>
          </View>
        </View>
      </View>

      <PressableScale
        onPress={toggleRegular}
        style={styles.detailStar}
        accessibilityRole="button"
        accessibilityLabel={existing ? '단골 해제' : '단골로 찜하기'}>
        <Ionicons name={existing ? 'star' : 'star-outline'} size={18} color={existing ? colors.limeInk : colors.ink3} />
        <Text style={styles.detailStarText}>{existing ? '단골' : '단골로 찜하기'}</Text>
      </PressableScale>

      <View style={styles.statRow}>
        <View style={styles.statBox}>
          <Text style={styles.statValue}>{a.completedJobs}건</Text>
          <Text style={styles.statLabel}>완료 작업</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statValue}>{a.rehires}회</Text>
          <Text style={styles.statLabel}>재호출</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statValue}>{a.tagsCount}개</Text>
          <Text style={styles.statLabel}>받은 평판</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statValue}>{a.noShows ?? 0}건</Text>
          <Text style={styles.statLabel}>노쇼</Text>
        </View>
      </View>

      {a.tags.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Text style={styles.detailLabel}>받은 평판</Text>
          <View style={styles.chipWrap}>
            {a.tags.map((t) => (
              <View key={t} style={styles.tagPill}>
                <Ionicons name="thumbs-up" size={12} color={colors.limeInk} />
                <Text style={styles.tagText}>{t}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ gap: 6 }}>
        <Text style={styles.detailLabel}>한마디</Text>
        <Text style={styles.detailBody}>“{a.message}”</Text>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={styles.detailLabel}>지원 공고</Text>
        <Text style={styles.detailBody}>
          {job.title} · {formatPay(job.payType, job.payAmount)} · 모집 {rolesLabel(job.role)} · {dateLabelFromToday(job.startInDays)} 시작
        </Text>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={styles.detailLabel}>가능 날짜</Text>
        <Text style={styles.detailBody}>{a.available}</Text>
      </View>

      <View style={{ gap: 6 }}>
        <Text style={styles.detailLabel}>제시 급여</Text>
        <Text style={styles.detailBody}>
          {a.proposedPay ? `지원자 제시 · ${formatPay('일당', a.proposedPay)}` : `공고 급여대로 · ${formatPay(job.payType, job.payAmount)}`}
        </Text>
      </View>

      {roomId ? (
        <GhostButton
          label="채팅방 열기"
          icon="chatbubble-ellipses-outline"
          onPress={() => {
            router.push(`/room/${roomId}`);
          }}
        />
      ) : (
        <Text style={styles.detailHint}>아래 [채팅하기] 또는 [작업 확정]을 누르면 채팅방이 열려요.</Text>
      )}
    </View>
  );
}

/** 작업 확정 카드 작성 시트 */
function ConfirmSheet({
  applicant,
  job,
  visible,
  onClose,
  onSubmit,
}: {
  applicant: Applicant;
  job: Job;
  visible: boolean;
  onClose: () => void;
  onSubmit: (card: ConfirmCard) => void;
}) {
  const dateOptions = [
    dateLabelFromToday(job.startInDays),
    dateLabelFromToday(job.startInDays + 1),
    dateLabelFromToday(job.startInDays + 2),
  ];
  const timeOptions = ['08:00', '08:30', '09:00', '10:00', '13:00'];
  const noteOptions = ['작업일 당일 지급', '작업 완료 후 3일 내 지급'];

  const [dateLabel, setDateLabel] = useState(dateOptions[0]);
  const [timeLabel, setTimeLabel] = useState(job.timeRange.split('~')[0] || '08:00');
  const [address, setAddress] = useState(`${job.site} · ${job.dong} (상세 주소는 확정 후 공유)`);
  const [payNote, setPayNote] = useState(noteOptions[job.payType === '도급' ? 1 : 0]);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={`${applicant.name}님과 작업 확정`}
      subtitle="확정 카드를 보내면 양쪽 '내 활동'에 표시돼요."
      footer={
        <PrimaryButton
          label="확정 카드 보내기"
          icon="checkmark"
          onPress={() =>
            onSubmit({
              dateLabel,
              timeLabel,
              address: address.trim() || `${job.site} · ${job.dong}`,
              payLabel: formatPay(job.payType, job.payAmount),
              payNote,
            })
          }
        />
      }>
      <Text style={styles.fieldLabel}>일정</Text>
      <View style={styles.chipWrap}>
        {dateOptions.map((d) => (
          <FilterChip key={d} label={d} active={dateLabel === d} onPress={() => setDateLabel(d)} compact />
        ))}
      </View>
      <View style={styles.chipWrap}>
        {timeOptions.map((t) => (
          <FilterChip key={t} label={t} active={timeLabel === t} onPress={() => setTimeLabel(t)} compact />
        ))}
      </View>

      <Text style={styles.fieldLabel}>장소</Text>
      <TextInput
        value={address}
        onChangeText={setAddress}
        style={styles.addressInput}
        placeholder="현장 주소"
        placeholderTextColor={colors.ink4}
      />

      <Text style={styles.fieldLabel}>조건</Text>
      <View style={styles.condBox}>
        <Text style={styles.condPay}>{formatPay(job.payType, job.payAmount)}</Text>
        <View style={styles.chipWrap}>
          {noteOptions.map((n) => (
            <FilterChip key={n} label={n} active={payNote === n} onPress={() => setPayNote(n)} compact />
          ))}
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 44,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 60,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  bigTitle: {
    ...type.screenTitle,
    fontSize: 28,
    lineHeight: 36,
    marginTop: 4,
    marginBottom: 12,
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    marginBottom: 14,
  },
  summaryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.lime,
  },
  summaryText: {
    ...type.chip,
    flex: 1,
    color: colors.ink,
    fontSize: 14.5,
  },
  summaryStatus: {
    ...type.chip,
    color: colors.limeInk,
    fontSize: 13.5,
  },
  list: { gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 16,
    gap: 10,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  name: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  meta: {
    ...type.sub,
    fontSize: 14,
    flexShrink: 1,
  },
  tempBox: {
    alignItems: 'flex-end',
  },
  starBtn: {
    marginTop: 6,
    padding: 2,
  },
  detailStar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  detailStarText: {
    ...type.small,
    fontWeight: '600',
    color: colors.ink,
  },
  tempLabel: {
    ...type.small,
    fontSize: 11.5,
    color: colors.ink3,
  },
  tempValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 1,
  },
  tempValue: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: colors.limeInk,
    letterSpacing: -0.3,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    maxWidth: '100%',
  },
  tagText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.limeInk,
    flexShrink: 1,
  },
  proposedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
  },
  proposedText: {
    ...type.small,
    color: colors.limeInk,
    fontWeight: '700',
  },
  message: {
    ...type.body,
    color: colors.ink,
    fontWeight: '500',
    fontSize: 15.5,
    lineHeight: 22,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  flexBtn: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 8,
  },
  flexBtnPrimary: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 8,
    borderRadius: radius.md,
  },
  lockedHint: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedHintText: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.ink3,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 36,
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
  },

  detailHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  detailName: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '700',
    color: colors.ink,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  statValue: {
    ...type.cardTitle,
    fontSize: 16.5,
    color: colors.ink,
  },
  statLabel: {
    ...type.small,
    fontSize: 11.5,
    marginTop: 2,
  },
  detailLabel: {
    ...type.chip,
    fontSize: 14,
    color: colors.ink2,
  },
  detailBody: {
    ...type.body,
    fontSize: 15.5,
    color: colors.ink,
  },
  detailHint: {
    ...type.sub,
    textAlign: 'center',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  fieldLabel: {
    ...type.chip,
    color: colors.ink,
    fontSize: 15,
    marginTop: 4,
    marginBottom: -4,
  },
  addressInput: {
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: 14,
    ...type.body,
    color: colors.ink,
    fontSize: 15,
  },
  condBox: {
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  condPay: {
    ...type.cardTitle,
    color: colors.limeInk,
  },
}));
