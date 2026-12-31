import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { BottomSheet } from '@/components/BottomSheet';
import { PrimaryButton, CircleIconButton, FilterChip, GhostButton } from '@/components/Buttons';
import { ProcessBadge, RoleBadge } from '@/components/Badges';
import { SwipeBack } from '@/components/SwipeBack';
import { PROCESSES, ROLES } from '@/data/seed';
import type { Process, WorkerRole } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, radius, sp, type, themedStyles } from '@/theme/tokens';

function daysAgoLabel(ms?: number): string {
  if (!ms) return '아직 함께한 기록이 없어요';
  const days = Math.max(0, Math.round((Date.now() - ms) / 86400000));
  if (days === 0) return '오늘 함께 작업했어요';
  return `${days}일 전 함께 작업`;
}

/** 단골 작업자 · 팀 — 다시 부르기 */
export default function RegularsScreen() {
  const router = useRouter();
  const { regulars, removeRegular, addRegular, openRegularChat, notify } = useApp();
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [role, setRole] = useState<WorkerRole>('기공');
  const [process, setProcess] = useState<Process>('목공');

  const recentCount = useMemo(
    () => regulars.filter((r) => r.lastWorkedAt && Date.now() - r.lastWorkedAt < 30 * 86400000).length,
    [regulars],
  );

  const callAgain = async (id: string) => {
    const roomId = await openRegularChat(id);
    if (roomId) {
      router.push(`/room/${roomId}` as never);
    } else {
      notify('이 작업자와 연결된 채팅방이 없어요. 공고에 지원하면 채팅이 열려요.');
    }
  };

  const submitAdd = () => {
    if (!name.trim()) {
      notify('이름을 입력해 주세요');
      return;
    }
    addRegular({ name, role, process, note });
    setName('');
    setNote('');
    setAddOpen(false);
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            <View style={styles.headRow}>
              <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" size={40} />
              <Text style={styles.title}>단골 작업자 · 팀</Text>
            </View>
            <Text style={styles.subtitle}>
              함께 작업하며 믿음이 간 작업자와 팀을 저장해 두고, 다음 현장에서 바로 다시 불러 보세요.
            </Text>

            <View style={styles.summary}>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryValue}>{regulars.length}명</Text>
                <Text style={styles.summaryLabel}>저장한 단골</Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryItem}>
                <Text style={styles.summaryValue}>{recentCount}명</Text>
                <Text style={styles.summaryLabel}>최근 30일 함께</Text>
              </View>
            </View>

            <PrimaryButton
              label="+ 단골 추가"
              icon="person-add-outline"
              onPress={() => setAddOpen(true)}
              style={{ marginBottom: sp.md }}
            />

            {regulars.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="people-outline" size={28} color={colors.ink4} />
                <Text style={styles.emptyTitle}>아직 저장한 단골이 없어요</Text>
                <Text style={styles.emptyText}>함께 일한 작업자나 팀을 추가해 두면 다음 현장에서 바로 부를 수 있어요.</Text>
              </View>
            ) : (
              regulars.map((r) => (
                <View key={r.id} style={styles.card} testID={`regular-card-${r.id}`}>
                  <View style={styles.cardHead}>
                    <Avatar initial={r.name.charAt(0) || '단'} size={44} highlight />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.peerName} numberOfLines={1}>
                        {r.name}
                      </Text>
                      <View style={styles.badgeRow}>
                        <RoleBadge role={r.role} compact />
                        <ProcessBadge process={r.process} />
                      </View>
                    </View>
                    <View style={styles.tempBox}>
                      <Ionicons name="speedometer-outline" size={14} color={colors.limeInk} />
                      <Text style={styles.tempText}>{r.temp.toFixed(1)}</Text>
                    </View>
                  </View>

                  {r.note ? <Text style={styles.note}>{r.note}</Text> : null}
                  <Text style={styles.lastWorked}>{daysAgoLabel(r.lastWorkedAt)}</Text>

                  <View style={styles.actions}>
                    <GhostButton
                      label="채팅으로 바로 부르기"
                      icon="chatbubble-ellipses-outline"
                      small
                      onPress={() => void callAgain(r.id)}
                      style={{ flex: 1 }}
                    />
                    <GhostButton label="단골 해제" small onPress={() => removeRegular(r.id)} style={styles.removeBtn} />
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        </SafeAreaView>

        <BottomSheet
          visible={addOpen}
          onClose={() => setAddOpen(false)}
          title="단골 추가"
          subtitle="다시 부르고 싶은 작업자 · 팀을 적어 두세요"
          footer={
            <View style={styles.sheetBtns}>
              <GhostButton label="취소" onPress={() => setAddOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton label="단골에 추가" onPress={submitAdd} style={{ flex: 1.4 }} />
            </View>
          }>
          <Text style={styles.fieldLabel}>이름 · 팀명</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="예: 김성수 반장 / 대성인조팀"
            placeholderTextColor={colors.ink4}
            style={styles.input}
            maxLength={30}
          />

          <Text style={styles.fieldLabel}>역할</Text>
          <View style={styles.chipWrap}>
            {ROLES.map((r) => (
              <FilterChip key={r} label={r} active={role === r} onPress={() => setRole(r)} compact />
            ))}
          </View>

          <Text style={styles.fieldLabel}>주력 공정</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipWrap}>
            {PROCESSES.map((p) => (
              <FilterChip key={p} label={p} active={process === p} onPress={() => setProcess(p)} compact />
            ))}
          </ScrollView>

          <Text style={styles.fieldLabel}>메모 (선택)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="예: 잠실·송파 목공 마감 팀"
            placeholderTextColor={colors.ink4}
            style={styles.input}
            maxLength={60}
          />
        </BottomSheet>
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
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingVertical: sp.lg,
    marginBottom: sp.md,
  },
  summaryItem: { flex: 1, alignItems: 'center', gap: 2 },
  summaryValue: { ...type.header, color: colors.limeInk, fontSize: 22 },
  summaryLabel: { ...type.small, color: colors.ink3 },
  summaryDivider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.line },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: sp.lg,
    marginBottom: sp.md,
    gap: sp.sm,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: sp.md },
  peerName: { ...type.cardTitle, fontSize: 17 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  tempBox: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  tempText: { ...type.chip, color: colors.limeInk, fontWeight: '700' },
  note: { ...type.body, color: colors.ink2, fontSize: 15 },
  lastWorked: { ...type.small, color: colors.ink3 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: sp.sm, marginTop: sp.xs },
  removeBtn: { paddingHorizontal: 12 },
  empty: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 34,
    paddingHorizontal: 20,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    backgroundColor: colors.boxBg,
    borderColor: colors.cardBorder2,
  },
  emptyTitle: { ...type.bodyBold, marginTop: 4 },
  emptyText: { ...type.sub, color: colors.ink3, textAlign: 'center' },
  fieldLabel: { ...type.chip, color: colors.ink2, marginTop: sp.md, marginBottom: 6 },
  input: {
    minHeight: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.surface2,
    paddingHorizontal: sp.md,
    fontSize: 16,
    color: colors.ink,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingVertical: 2 },
  sheetBtns: { flexDirection: 'row', gap: sp.sm },
}));
