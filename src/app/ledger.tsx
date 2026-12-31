import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { formatWon } from '@/domain/format';
import { useApp } from '@/store/AppStore';
import type { LedgerStatus } from '@/store/AppStore';
import { colors, radius, sp, type, themedStyles } from '@/theme/tokens';

function todayString(): string {
  const d = new Date();
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function monthPrefix(): string {
  const d = new Date();
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
}

function dateLabel(date: string): string {
  // 'YYYY-MM-DD' → '2026. 12. 20.'
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  return `${m[1]}. ${Number(m[2])}. ${Number(m[3])}.`;
}

/** 수입 · 미수금 메모 */
export default function LedgerScreen() {
  const router = useRouter();
  const { ledger, addLedgerEntry, toggleLedgerStatus, removeLedgerEntry, notify } = useApp();
  const [addOpen, setAddOpen] = useState(false);
  const [site, setSite] = useState('');
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayString());
  const [status, setStatus] = useState<LedgerStatus>('입금완료');

  const summary = useMemo(() => {
    const month = monthPrefix();
    let paidThisMonth = 0;
    let unpaid = 0;
    let paidTotal = 0;
    for (const e of ledger) {
      if (e.status === '입금완료') {
        paidTotal += e.amount;
        if (e.date.startsWith(month)) paidThisMonth += e.amount;
      } else {
        unpaid += e.amount;
      }
    }
    return { paidThisMonth, paidTotal, unpaid };
  }, [ledger]);

  const sorted = useMemo(() => [...ledger].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt)), [ledger]);

  const submitAdd = () => {
    if (!site.trim()) {
      notify('현장명을 입력해 주세요');
      return;
    }
    const amount = Number(amountText.replace(/[^0-9]/g, ''));
    if (!amount) {
      notify('금액을 숫자로 입력해 주세요');
      return;
    }
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : todayString();
    addLedgerEntry({ site, amount, date: safeDate, status });
    setSite('');
    setAmountText('');
    setDate(todayString());
    setStatus('입금완료');
    setAddOpen(false);
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            <View style={styles.headRow}>
              <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" size={40} />
              <Text style={styles.title}>수입 · 미수금</Text>
            </View>
            <Text style={styles.subtitle}>
              현장별 입금과 못 받은 돈을 간단히 적어 두고, 이번 달 수입과 미수금을 한눈에 확인하세요.
            </Text>

            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryLabel}>이번 달 입금 완료</Text>
                <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit>
                  {formatWon(summary.paidThisMonth)}
                </Text>
                <Text style={styles.summarySub}>전체 입금 {formatWon(summary.paidTotal)}</Text>
              </View>
              <View style={[styles.summaryCard, styles.summaryUnpaid]}>
                <Text style={styles.summaryLabel}>미수금 합계</Text>
                <Text style={[styles.summaryValue, { color: colors.danger }]} numberOfLines={1} adjustsFontSizeToFit>
                  {formatWon(summary.unpaid)}
                </Text>
                <Text style={styles.summarySub}>아직 못 받은 금액</Text>
              </View>
            </View>

            <PrimaryButton
              label="+ 내역 추가"
              icon="add"
              onPress={() => setAddOpen(true)}
              style={{ marginBottom: sp.md }}
            />

            {sorted.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="receipt-outline" size={28} color={colors.ink4} />
                <Text style={styles.emptyTitle}>아직 적어 둔 내역이 없어요</Text>
                <Text style={styles.emptyText}>현장명과 금액을 적으면 이번 달 입금과 미수금이 자동으로 합산돼요.</Text>
              </View>
            ) : (
              sorted.map((e) => {
                const paid = e.status === '입금완료';
                return (
                  <View key={e.id} style={styles.card} testID={`ledger-card-${e.id}`}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.site} numberOfLines={1}>
                        {e.site}
                      </Text>
                      <Text style={styles.date}>{dateLabel(e.date)}</Text>
                    </View>
                    <View style={styles.amountCol}>
                      <Text style={[styles.amount, !paid && { color: colors.danger }]}>{formatWon(e.amount)}</Text>
                      <PressableScale
                        onPress={() => toggleLedgerStatus(e.id)}
                        style={[styles.statusChip, paid ? styles.statusPaid : styles.statusUnpaid]}
                        accessibilityRole="button"
                        accessibilityLabel={`${e.site} ${paid ? '미수금으로 바꾸기' : '입금완료로 바꾸기'}`}>
                        <Text style={[styles.statusText, paid ? { color: colors.limeInk } : { color: colors.danger }]}>
                          {e.status} · 탭해서 전환
                        </Text>
                      </PressableScale>
                    </View>
                    <PressableScale
                      onPress={() => removeLedgerEntry(e.id)}
                      style={styles.deleteBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`${e.site} 내역 삭제`}>
                      <Ionicons name="trash-outline" size={18} color={colors.ink4} />
                    </PressableScale>
                  </View>
                );
              })
            )}
          </ScrollView>
        </SafeAreaView>

        <BottomSheet
          visible={addOpen}
          onClose={() => setAddOpen(false)}
          title="내역 추가"
          subtitle="현장명 · 금액 · 날짜 · 상태를 적어 주세요"
          footer={
            <View style={styles.sheetBtns}>
              <GhostButton label="취소" onPress={() => setAddOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton label="저장" onPress={submitAdd} style={{ flex: 1.4 }} />
            </View>
          }>
          <Text style={styles.fieldLabel}>현장명</Text>
          <TextInput
            value={site}
            onChangeText={setSite}
            placeholder="예: 잠실 리센츠 34평 목공"
            placeholderTextColor={colors.ink4}
            style={styles.input}
            maxLength={40}
          />

          <Text style={styles.fieldLabel}>금액 (원)</Text>
          <TextInput
            value={amountText}
            onChangeText={(t) => setAmountText(t.replace(/[^0-9]/g, ''))}
            placeholder="예: 2300000"
            placeholderTextColor={colors.ink4}
            style={styles.input}
            keyboardType={Platform.OS === 'web' ? 'numeric' : 'number-pad'}
            inputMode="numeric"
            maxLength={12}
          />
          {amountText ? <Text style={styles.amountPreview}>{formatWon(Number(amountText) || 0)}</Text> : null}

          <Text style={styles.fieldLabel}>날짜 (YYYY-MM-DD)</Text>
          <TextInput
            value={date}
            onChangeText={setDate}
            placeholder="2026-12-23"
            placeholderTextColor={colors.ink4}
            style={styles.input}
            maxLength={10}
          />
          <View style={styles.quickDateRow}>
            <FilterChip label="오늘" active={date === todayString()} onPress={() => setDate(todayString())} compact />
            {(() => {
              const y = new Date(Date.now() - 86400000);
              const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
              const ys = `${y.getFullYear()}-${p(y.getMonth() + 1)}-${p(y.getDate())}`;
              return <FilterChip label="어제" active={date === ys} onPress={() => setDate(ys)} compact />;
            })()}
          </View>

          <Text style={styles.fieldLabel}>상태</Text>
          <View style={styles.quickDateRow}>
            <FilterChip label="입금완료" active={status === '입금완료'} onPress={() => setStatus('입금완료')} compact />
            <FilterChip label="미수금" active={status === '미수금'} onPress={() => setStatus('미수금')} compact />
          </View>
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
  summaryRow: { flexDirection: 'row', gap: sp.sm, marginBottom: sp.md },
  summaryCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: sp.md,
    gap: 4,
  },
  summaryUnpaid: { borderColor: colors.cardBorder2 },
  summaryLabel: { ...type.sub, color: colors.ink3, fontWeight: '700' },
  summaryValue: { ...type.header, color: colors.limeInk, fontSize: 22 },
  summarySub: { ...type.small, color: colors.ink3 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    paddingHorizontal: sp.lg,
    paddingVertical: sp.md,
    marginBottom: sp.sm,
  },
  site: { ...type.cardTitle, fontSize: 16 },
  date: { ...type.small, color: colors.ink3, marginTop: 2 },
  amountCol: { alignItems: 'flex-end', gap: 5 },
  amount: { ...type.cardTitle, fontSize: 17, color: colors.limeInk },
  statusChip: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill, borderWidth: 1 },
  statusPaid: { backgroundColor: colors.limeDim, borderColor: colors.cardAccent },
  statusUnpaid: { backgroundColor: colors.dangerDim, borderColor: 'transparent' },
  statusText: { fontSize: 11.5, lineHeight: 15, fontWeight: '700' },
  deleteBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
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
  amountPreview: { ...type.sub, color: colors.limeInk, fontWeight: '700', marginTop: 6 },
  quickDateRow: { flexDirection: 'row', gap: 6, marginTop: sp.sm, flexWrap: 'wrap' },
  sheetBtns: { flexDirection: 'row', gap: sp.sm },
}));
