import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { useApp } from '@/store/AppStore';
import { colors, radius, type } from '@/theme/tokens';

type Tab = 'login' | 'register';

/**
 * 휴대폰 번호 + 숫자 PIN 로그인 · 회원가입 시트.
 * 가입하면 바로 로그인되어 실서버(Cloudflare D1) 데이터로 앱이 동작한다.
 * ('둘러보기 / 바로 시작'은 지금처럼 체험 모드로 열린다)
 */
export function LoginSheet({
  visible,
  onClose,
  onDone,
}: {
  visible: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { login, register, notify } = useApp();
  const [tab, setTab] = useState<Tab>('login');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) {
      setError('');
      setBusy(false);
      setPin('');
    }
  }, [visible]);

  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const validPin = /^\d{4,6}$/.test(pin);

  const submit = async () => {
    if (busy) return;
    if (phoneDigits.length < 10) {
      setError('휴대폰 번호를 정확히 입력해 주세요. (예: 010-1234-5678)');
      return;
    }
    if (tab === 'register' && name.trim().length < 1) {
      setError('이름(활동명)을 입력해 주세요.');
      return;
    }
    if (!validPin) {
      setError('비밀번호는 숫자 4~6자리로 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (tab === 'login') {
        await login(phone, pin);
      } else {
        await register(phone, name.trim(), pin);
      }
      notify(tab === 'login' ? '로그인했어요 · 라임 서버에 연결됐어요' : '가입 완료! 라임을 시작해요');
      setPhone('');
      setName('');
      setPin('');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : '로그인하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={tab === 'login' ? '휴대폰 번호로 로그인' : '라임 회원가입'}
      subtitle={
        tab === 'login'
          ? '가입할 때 정한 휴대폰 번호와 숫자 비밀번호를 넣어 주세요'
          : '이름과 4~6자리 숫자 비밀번호만 정하면 바로 시작할 수 있어요'
      }
      footer={
        <PrimaryButton
          label={busy ? '처리 중…' : tab === 'login' ? '로그인' : '가입하고 시작하기'}
          onPress={submit}
          disabled={busy}
        />
      }>
      <View style={styles.tabs}>
        <PressableScale
          onPress={() => {
            setTab('login');
            setError('');
          }}
          style={[styles.tab, tab === 'login' && styles.tabOn]}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'login' }}
          accessibilityLabel="로그인 탭">
          <Text style={[styles.tabText, tab === 'login' && styles.tabTextOn]}>로그인</Text>
        </PressableScale>
        <PressableScale
          onPress={() => {
            setTab('register');
            setError('');
          }}
          style={[styles.tab, tab === 'register' && styles.tabOn]}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'register' }}
          accessibilityLabel="회원가입 탭">
          <Text style={[styles.tabText, tab === 'register' && styles.tabTextOn]}>회원가입</Text>
        </PressableScale>
      </View>

      <Text style={styles.label}>휴대폰 번호</Text>
      <TextInput
        value={phone}
        onChangeText={(v) => setPhone(v.replace(/[^0-9]/g, '').slice(0, 11))}
        style={styles.input}
        placeholder="010-1234-5678"
        placeholderTextColor={colors.ink4}
        keyboardType="number-pad"
        maxLength={11}
        accessibilityLabel="휴대폰 번호"
        autoComplete="tel"
      />

      {tab === 'register' ? (
        <>
          <Text style={styles.label}>이름 (활동명)</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            style={styles.input}
            placeholder="예) 수공간 경민"
            placeholderTextColor={colors.ink4}
            maxLength={20}
            accessibilityLabel="이름"
          />
        </>
      ) : null}

      <Text style={styles.label}>숫자 비밀번호 (4~6자리)</Text>
      <TextInput
        value={pin}
        onChangeText={(v) => setPin(v.replace(/[^0-9]/g, '').slice(0, 6))}
        style={styles.input}
        placeholder="••••"
        placeholderTextColor={colors.ink4}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        accessibilityLabel="비밀번호"
        onSubmitEditing={submit}
      />

      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Text style={styles.hint}>
        지금은 문자 인증 없이 번호와 비밀번호만으로 가입해요. 실제 본인 인증(문자)·사업자 인증은 다음 단계에서
        붙일 예정이에요. 번호는 로그인 아이디로만 쓰고 다른 사람에게 보여 주지 않아요.
      </Text>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    gap: 8,
  },
  tab: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tabOn: {
    backgroundColor: colors.lime,
    borderColor: colors.lime,
  },
  tabText: {
    ...type.chip,
    color: colors.ink2,
    fontWeight: '700',
  },
  tabTextOn: {
    color: colors.onLime,
  },
  label: {
    ...type.chip,
    color: colors.ink,
    fontSize: 14.5,
    marginTop: 4,
    marginBottom: -6,
  },
  input: {
    minHeight: 50,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...type.body,
    color: colors.ink,
    fontSize: 16,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorText: {
    ...type.small,
    color: colors.danger,
    flex: 1,
    fontSize: 13,
  },
  hint: {
    ...type.small,
    color: colors.ink4,
    lineHeight: 18,
  },
});
