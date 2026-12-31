import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { useApp } from '@/store/AppStore';
import { colors, radius, sp, type, themedStyles } from '@/theme/tokens';

const REPORT_REASONS = ['임금체불', '노쇼', '비매너', '허위공고'] as const;

function dateTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}. ${p(d.getMonth() + 1)}. ${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 안전 · 신고 센터 */
export default function SafetyScreen() {
  const router = useRouter();
  const { mode, myReports, blocked, submitReport, loadMyReports, blockUser, unblockUser, notify } = useApp();

  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number]>('임금체불');
  const [detail, setDetail] = useState('');
  const [sending, setSending] = useState(false);

  const [blockName, setBlockName] = useState('');
  const [blockReason, setBlockReason] = useState('');

  useEffect(() => {
    if (mode === 'live') void loadMyReports();
  }, [mode, loadMyReports]);

  const submit = async () => {
    if (detail.trim().length < 2) {
      notify('어떤 일이 있었는지 한 줄 이상 적어 주세요');
      return;
    }
    setSending(true);
    try {
      const res = await submitReport({ reason, detail: detail.trim(), targetType: 'user' });
      setDetail('');
      notify(
        res.demo
          ? '체험 모드에서는 내 기록에만 저장돼요. 실서버 로그인 후 접수하면 운영 콘솔로 전달됩니다.'
          : '신고를 접수했어요. 운영진이 확인 후 처리할게요.',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : '신고를 접수하지 못했어요.');
    } finally {
      setSending(false);
    }
  };

  const addBlock = () => {
    if (!blockName.trim()) {
      notify('차단할 이름을 입력해 주세요');
      return;
    }
    void blockUser({ name: blockName, reason: blockReason });
    setBlockName('');
    setBlockReason('');
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets>
            <View style={styles.headRow}>
              <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" size={40} />
              <Text style={styles.title}>안전 · 신고 센터</Text>
            </View>
            <Text style={styles.subtitle}>
              현장에서 문제가 생겼을 때 바로 신고하고, 차단한 사람과 인증 배지를 확인할 수 있어요.
            </Text>

            {/* 인증 배지 안내 */}
            <View style={styles.infoCard}>
              <View style={styles.infoHead}>
                <Ionicons name="shield-checkmark" size={22} color={colors.limeInk} />
                <Text style={styles.infoTitle}>인증 배지 안내</Text>
              </View>
              <Text style={styles.infoText}>
                · <Text style={styles.infoStrong}>휴대폰 인증</Text> — 본인 명의 번호 인증을 마친 계정에 달려요.{'\n'}·{' '}
                <Text style={styles.infoStrong}>사업자 인증</Text> — 사업자등록번호가 확인된 업체 · 팀에 달려요.{'\n'}· 인증 배지는 운영진 확인 후 부여되며, 인증 센터에서
                신청할 수 있어요.
              </Text>
              <GhostButton
                label="인증 센터로 가기"
                icon="chevron-forward"
                small
                onPress={() => router.push('/verify' as never)}
                style={{ alignSelf: 'flex-start', marginTop: sp.sm }}
              />
            </View>

            {/* 신고 접수 */}
            <Text style={styles.sectionTitle}>신고 접수</Text>
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>유형</Text>
              <View style={styles.chipWrap}>
                {REPORT_REASONS.map((r) => (
                  <FilterChip key={r} label={r} active={reason === r} onPress={() => setReason(r)} compact />
                ))}
              </View>

              <Text style={styles.fieldLabel}>내용</Text>
              <TextInput
                value={detail}
                onChangeText={setDetail}
                placeholder="예: 작업 후 약속한 일당을 3일째 받지 못하고 있어요."
                placeholderTextColor={colors.ink4}
                style={[styles.input, styles.textarea]}
                multiline
                maxLength={1000}
                textAlignVertical="top"
              />
              <Text style={styles.helper}>
                {mode === 'live'
                  ? '접수한 신고는 운영 콘솔의 신고/분쟁함으로 전달돼요.'
                  : '체험 모드에서는 내 기록에만 저장돼요. 실서버 로그인 시 운영진에게 전달됩니다.'}
              </Text>
              <PrimaryButton
                label={sending ? '접수 중…' : '신고 접수'}
                icon="megaphone-outline"
                onPress={() => void submit()}
                disabled={sending}
                style={{ marginTop: sp.sm }}
              />
            </View>

            {/* 내 신고 내역 */}
            <Text style={styles.sectionTitle}>내 신고 내역</Text>
            {myReports.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.emptyText}>아직 접수한 신고가 없어요.</Text>
              </View>
            ) : (
              myReports.map((r) => (
                <View key={r.id} style={styles.card} testID={`report-card-${r.id}`}>
                  <View style={styles.reportHead}>
                    <Text style={styles.reportReason}>{r.reason}</Text>
                    <View style={styles.statusPill}>
                      <Text style={styles.statusText}>{r.status}</Text>
                    </View>
                  </View>
                  {r.detail ? <Text style={styles.reportDetail}>{r.detail}</Text> : null}
                  <Text style={styles.reportMeta}>접수 {dateTime(r.createdAt)} · {r.id}</Text>
                </View>
              ))
            )}

            {/* 차단 목록 */}
            <Text style={styles.sectionTitle}>차단 목록</Text>
            <View style={styles.card}>
              {mode === 'live' ? (
                <Text style={styles.helper}>
                  실서버에서는 글 · 공고 · 채팅방의 ⋮ 메뉴에서 그 사람을 눌러 차단해요. 차단하면 서로의 글 · 공고 · 채팅이 보이지 않아요.
                </Text>
              ) : null}
              <View style={styles.blockForm}>
                <TextInput
                  value={blockName}
                  onChangeText={setBlockName}
                  placeholder="차단할 이름"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, { flex: 1 }]}
                  maxLength={30}
                />
                <TextInput
                  value={blockReason}
                  onChangeText={setBlockReason}
                  placeholder="사유 (선택)"
                  placeholderTextColor={colors.ink4}
                  style={[styles.input, { flex: 1.3 }]}
                  maxLength={40}
                />
                <GhostButton label="차단" small onPress={addBlock} />
              </View>

              {blocked.length === 0 ? (
                <Text style={styles.emptyText}>차단한 사람이 없어요.</Text>
              ) : (
                blocked.map((b) => (
                  <View key={b.id} style={styles.blockRow} testID={`blocked-row-${b.id}`}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.blockName}>{b.name}</Text>
                      <Text style={styles.blockReason} numberOfLines={2}>
                        {b.reason} · {dateTime(b.blockedAt)}
                      </Text>
                    </View>
                    <PressableScale
                      onPress={() => unblockUser(b.id)}
                      style={styles.unblockBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`${b.name} 차단 해제`}>
                      <Text style={styles.unblockText}>차단 해제</Text>
                    </PressableScale>
                  </View>
                ))
              )}
            </View>

            <Text style={styles.foot}>
              긴급한 위험이 있다면 112 · 119에 먼저 연락해 주세요.{'\n'}라임은 신고 내용을 확인하고 이용약관에 따라 조치해요.
            </Text>
          </ScrollView>
        </SafeAreaView>
      </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: sp.lg, paddingTop: sp.sm, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm, marginBottom: sp.sm },
  title: { ...type.screenTitle, flex: 1 },
  subtitle: { ...type.body, color: colors.ink3, marginBottom: sp.lg },
  infoCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: sp.lg,
    marginBottom: sp.lg,
  },
  infoHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  infoTitle: { ...type.cardTitle, fontSize: 17 },
  infoText: { ...type.body, color: colors.ink2, fontSize: 15, lineHeight: 23 },
  infoStrong: { color: colors.ink, fontWeight: '700' },
  sectionTitle: { ...type.cardTitle, fontSize: 17, marginBottom: sp.sm, marginTop: sp.xs },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: sp.lg,
    marginBottom: sp.md,
    gap: 8,
  },
  fieldLabel: { ...type.chip, color: colors.ink2, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: sp.sm },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.surface2,
    paddingHorizontal: sp.md,
    fontSize: 16,
    color: colors.ink,
  },
  textarea: { minHeight: 96, paddingTop: sp.md, paddingBottom: sp.md },
  helper: { ...type.small, color: colors.ink3, lineHeight: 17 },
  reportHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  reportReason: { ...type.cardTitle, fontSize: 16 },
  statusPill: { backgroundColor: colors.limeDim, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3, borderWidth: 1, borderColor: colors.cardAccent },
  statusText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.limeInk },
  reportDetail: { ...type.body, color: colors.ink2, fontSize: 15 },
  reportMeta: { ...type.small, color: colors.ink3 },
  blockForm: { flexDirection: Platform.OS === 'web' ? 'row' : 'row', alignItems: 'center', gap: 6, marginBottom: sp.sm, flexWrap: 'wrap' },
  blockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp.sm,
    paddingVertical: sp.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  blockName: { ...type.bodyBold, fontSize: 15 },
  blockReason: { ...type.small, color: colors.ink3 },
  unblockBtn: { paddingHorizontal: 12, minHeight: 36, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.cardBorder2, alignItems: 'center', justifyContent: 'center' },
  unblockText: { ...type.chip, fontSize: 13, color: colors.ink2 },
  empty: {
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder2,
    marginBottom: sp.md,
    backgroundColor: colors.boxBg,
    alignItems: 'center',
  },
  emptyText: { ...type.sub, color: colors.ink3 },
  foot: { ...type.small, color: colors.ink3, marginTop: sp.md, lineHeight: 18 },
}));
