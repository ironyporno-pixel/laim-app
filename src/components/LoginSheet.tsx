import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { PrimaryButton } from './Buttons';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';
import { ROLES } from '@/data/seed';
import { ROLE_META } from '@/domain/format';
import type { WorkerRole } from '@/domain/types';

/** 회원 유형 — 작업자(시공)면 세부 역할을, 아니면 유형 그대로를 역할로 둔다 */
const ACCOUNT_TYPES = ['작업자', '인테리어 업체', '건축업체', '건축가·설계자', '디자이너', '발주자', '기타'];

/**
 * 휴대폰 번호 + 인증번호 로그인 · 회원가입 시트.
 * 번호를 넣고 인증번호 한 번만 받으면 로그인(새 번호면 이름만 정하고 가입)까지 끝난다 — 비밀번호 없음.
 * 문자 발송(알리고) 승인 전에는 인증번호가 화면에 표시된다.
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
  const { requestOtp, verifyOtp, notify } = useApp();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [needsName, setNeedsName] = useState(false);
  const [accountType, setAccountType] = useState('작업자');
  const [role, setRole] = useState<WorkerRole>('기공');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) {
      setError('');
      setBusy(false);
      setCode('');
      setName('');
      setCodeSent(false);
      setNeedsName(false);
      setAccountType('작업자');
      setRole('기공');
      setDevCode(null);
    }
  }, [visible]);

  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const validPhone = phoneDigits.length >= 10;
  const validCode = /^\d{6}$/.test(code);

  const sendCode = async () => {
    if (busy) return;
    if (!validPhone) {
      setError('휴대폰 번호를 정확히 입력해 주세요. (예: 010-1234-5678)');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await requestOtp(phone);
      setCodeSent(true);
      setDevCode(res.devCode ?? null);
      setCode('');
      setNeedsName(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '인증번호를 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (busy) return;
    if (!validCode) {
      setError('인증번호 6자리를 입력해 주세요.');
      return;
    }
    if (needsName && name.trim().length < 1) {
      setError('이름(활동명)을 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await verifyOtp(phone, code, needsName ? name.trim() : undefined, accountType, role);
      if (res.needsName) {
        setNeedsName(true);
        return;
      }
      notify(res.isNew ? '가입 완료! 라임을 시작해요' : '로그인했어요 · 라임 서버에 연결됐어요');
      setPhone('');
      setCode('');
      setName('');
      setCodeSent(false);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : '확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!codeSent) return sendCode();
    return confirm();
  };

  const editPhone = () => {
    setCodeSent(false);
    setNeedsName(false);
    setCode('');
    setDevCode(null);
    setError('');
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={needsName ? '라임 회원가입' : '휴대폰 번호로 시작하기'}
      subtitle={
        needsName
          ? '거의 다 됐어요. 이름(활동명)만 정하면 가입 끝이에요'
          : '휴대폰 번호를 넣고 인증번호 한 번만 받으면 돼요. 비밀번호는 없어요'
      }
      footer={
        <PrimaryButton
          label={
            busy
              ? '처리 중…'
              : !codeSent
                ? '인증번호 받기'
                : needsName
                  ? '가입하고 시작하기'
                  : '확인'
          }
          onPress={submit}
          disabled={busy}
        />
      }>
      <Text style={styles.label}>휴대폰 번호</Text>
      <View style={styles.phoneRow}>
        <TextInput
          value={phone}
          onChangeText={(v) => setPhone(v.replace(/[^0-9]/g, '').slice(0, 11))}
          style={[styles.input, styles.phoneInput]}
          placeholder="010-1234-5678"
          placeholderTextColor={colors.ink4}
          keyboardType="number-pad"
          maxLength={11}
          editable={!codeSent}
          accessibilityLabel="휴대폰 번호"
          autoComplete="tel"
          returnKeyType={codeSent ? 'done' : 'next'}
        />
        {codeSent ? (
          <Pressable onPress={editPhone} style={styles.editBtn} accessibilityLabel="번호 다시 입력">
            <Text style={styles.editText}>변경</Text>
          </Pressable>
        ) : null}
      </View>

      {codeSent ? (
        <>
          <Text style={styles.label}>인증번호 6자리</Text>
          <TextInput
            value={code}
            onChangeText={(v) => setCode(v.replace(/[^0-9]/g, '').slice(0, 6))}
            style={styles.input}
            placeholder="••••••"
            placeholderTextColor={colors.ink4}
            keyboardType="number-pad"
            maxLength={6}
            editable={!needsName}
            accessibilityLabel="인증번호"
            autoComplete="one-time-code"
            onSubmitEditing={submit}
          />
          {devCode ? (
            <Text style={styles.devHint}>
              문자 발송 연결 전이라 인증번호는 {devCode} 입니다
            </Text>
          ) : null}
        </>
      ) : null}

      {needsName ? (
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
            onSubmitEditing={submit}
          />

          <Text style={styles.label}>어떤 분이세요?</Text>
          <View style={styles.chipWrap}>
            {ACCOUNT_TYPES.map((t) => (
              <Pressable
                key={t}
                onPress={() => setAccountType(t)}
                style={[styles.chip, accountType === t && styles.chipOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: accountType === t }}>
                <Text style={[styles.chipText, accountType === t && styles.chipTextOn]}>{t}</Text>
              </Pressable>
            ))}
          </View>

          {accountType === '작업자' ? (
            <>
              <Text style={styles.label}>현장 역할</Text>
              <View style={styles.chipWrap}>
                {ROLES.map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => setRole(r)}
                    style={[styles.chip, role === r && styles.chipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: role === r }}>
                    <Text style={[styles.chipText, role === r && styles.chipTextOn]}>{ROLE_META[r].label}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
        </>
      ) : null}

      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Text style={styles.hint}>
        번호는 로그인에만 쓰고 다른 사람에게 보여 주지 않아요. 본인 인증(문자)과 사업자 인증은 다음 단계에서
        더 붙일 예정이에요.
      </Text>
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  label: {
    ...type.chip,
    color: colors.ink,
    fontSize: 14.5,
    marginTop: 4,
    marginBottom: -6,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  phoneInput: {
    flex: 1,
  },
  editBtn: {
    minHeight: 50,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editText: {
    ...type.chip,
    color: colors.ink3,
    fontSize: 14.5,
    textDecorationLine: 'underline',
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
  devHint: {
    ...type.small,
    color: colors.ink3,
    fontSize: 13,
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
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line2,
  },
  chipOn: {
    backgroundColor: colors.lime,
    borderColor: colors.lime,
  },
  chipText: {
    ...type.chip,
    fontWeight: '600',
    color: colors.ink,
    fontSize: 14,
  },
  chipTextOn: {
    color: colors.onLime,
  },
  hint: {
    ...type.small,
    color: colors.ink4,
    lineHeight: 18,
  },
}));
