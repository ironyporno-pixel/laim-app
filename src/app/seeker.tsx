import React, { useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { LoginSheet } from '@/components/LoginSheet';
import { ProcessGrid } from '@/components/ProcessGrid';
import { SwipeBack } from '@/components/SwipeBack';
import { ROLES } from '@/data/seed';
import { isWorkerRole } from '@/domain/roles';
import { formatNumber } from '@/domain/format';
import type { PayType, Process, WorkerRole } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

const PAY_OPTIONS: PayType[] = ['일당', '도급', '팀', '협의'];
const AVAILABLE_OPTIONS = ['오늘부터 가능', '내일부터 가능', '이번 주 안에 가능', '날짜 협의'];

/** 구직글 쓰기 — 구직자가 자기 소개와 희망 조건을 올려 구인하는 분들이 보게 한다 */
export default function SeekerScreen() {
  const router = useRouter();
  const { state, mode, notify, addSeekerPost } = useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const me = state.me;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // 희망 급여 칸을 누르면 키보드가 올라오면서 칸이 가려지므로, 올라온 뒤 아래로 스크롤해 숫자를 보며 입력하게 한다
  const keepAmountVisible = () => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 280);
  };

  const [process, setProcess] = useState<Process>(me.processes[0] ?? '목공');
  const [role, setRole] = useState<WorkerRole>(isWorkerRole(me.role) ? me.role : '기공');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [payType, setPayType] = useState<PayType>('일당');
  const [amountDigits, setAmountDigits] = useState('');
  const [available, setAvailable] = useState(AVAILABLE_OPTIONS[1]);
  const [submitting, setSubmitting] = useState(false);

  const amount = Number(amountDigits || '0');
  const valid = title.trim().length > 0 && body.trim().length > 0 && (payType === '협의' || amount >= 10000);

  const submit = async () => {
    if (!valid || submitting) return;
    if (mode !== 'live') {
      setLoginOpen(true);
      return;
    }
    setSubmitting(true);
    try {
      await addSeekerPost({
        process,
        role,
        title: title.trim(),
        body: body.trim(),
        payType,
        payAmount: payType === '협의' ? 0 : amount,
        available,
      });
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      notify('구직글을 올렸어요 · 구인하는 분들이 볼 수 있어요');
      router.back();
    } catch (err) {
      notify(err instanceof Error ? err.message : '구직글을 올리지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SwipeBack>
    <View style={styles.root}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets>
          <View style={styles.headRow}>
            <CircleIconButton icon="close" onPress={() => router.back()} accessibilityLabel="구직글 쓰기 닫기" size={40} />
            <Text style={styles.title}>구직글 쓰기</Text>
          </View>

          <Text style={styles.label}>주력 공정</Text>
          <ProcessGrid layout="row" selected={[process]} onToggle={(p) => p !== '전체' && setProcess(p)} />

          <Text style={styles.label}>역할</Text>
          <View style={styles.chipRow}>
            {ROLES.map((r) => (
              <FilterChip key={r} label={r} active={role === r} onPress={() => setRole(r)} compact />
            ))}
          </View>

          <Text style={styles.label}>한 줄 소개</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            style={styles.input}
            placeholder="예: 12년차, 내일부터 일 시작 가능합니다"
            placeholderTextColor={colors.ink4}
            maxLength={40}
          />

          <Text style={styles.label}>소개 · 희망 조건</Text>
          <TextInput
            value={body}
            onChangeText={setBody}
            style={[styles.input, styles.textarea]}
            placeholder="어떤 일을 잘하는지, 언제 어디까지 가능한지 적어 주세요"
            placeholderTextColor={colors.ink4}
            multiline
            maxLength={300}
          />

          <Text style={styles.label}>희망 급여</Text>
          <View style={styles.chipRow}>
            {PAY_OPTIONS.map((t) => (
              <FilterChip key={t} label={t} active={payType === t} onPress={() => setPayType(t)} compact />
            ))}
          </View>
          {payType !== '협의' ? (
            <TextInput
              value={amountDigits ? formatNumber(amount) : ''}
              onChangeText={(v) => setAmountDigits(v.replace(/[^0-9]/g, '').replace(/[^0-9]/g, '').slice(0, 9))}
              style={styles.input}
              placeholder="직접 입력 (원)"
              placeholderTextColor={colors.ink4}
              keyboardType="number-pad"
              onFocus={keepAmountVisible}
            />
          ) : (
            <Text style={styles.hint}>협의로 올리면 구인하는 분과 이야기해서 정해요.</Text>
          )}

          <Text style={styles.label}>가능 날짜</Text>
          <View style={styles.chipRow}>
            {AVAILABLE_OPTIONS.map((d) => (
              <FilterChip key={d} label={d} active={available === d} onPress={() => setAvailable(d)} compact />
            ))}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <PrimaryButton label={submitting ? '올리는 중…' : '구직글 올리기'} onPress={submit} disabled={!valid || submitting} />
        </View>
      </SafeAreaView>
      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={() => {
          setLoginOpen(false);
          router.replace('/home');
        }}
      />
    </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 24, gap: 8, width: '100%', maxWidth: 640, alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8, marginBottom: 8 },
  title: { ...type.screenTitle },
  label: { ...type.small, color: colors.ink3, fontWeight: '700', marginTop: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...type.body,
    color: colors.ink,
  },
  textarea: { minHeight: 110, textAlignVertical: 'top' },
  hint: { ...type.small, color: colors.ink3 },
  footer: { paddingHorizontal: 16, paddingTop: 10 },
}));
