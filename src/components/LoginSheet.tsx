import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { SocialLoginButtons } from './SocialLoginButtons';
import { ApiClientError } from '@/api/client';
import { useApp } from '@/store/AppStore';
import { GLASS, SPATIAL } from '@/theme/spatial';
import { radius, themedStyles } from '@/theme/tokens';
import { ROLES } from '@/data/seed';
import { ROLE_META } from '@/domain/format';
import { ACCOUNT_TYPES } from '@/domain/roles';
import { SOCIAL_PROVIDER_LABEL, socialNameHint } from '@/domain/socialAuth';
import type { WorkerRole } from '@/domain/types';


/** 인증번호 재요청까지 기다리는 시간(초) — 서버 쿨다운(20초)과 맞춘다 */
const RESEND_COOL_SEC = 20;

/** 숫자만 남기고 010-1234-5678 처럼 하이픈을 붙여 보여 준다 */
export function formatPhoneInput(raw: string): string {
  const d = raw.replace(/[^0-9]/g, '').slice(0, 11);
  if (d.length < 4) return d;
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  if (d.length === 10 && !d.startsWith('010')) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length <= 10) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7, 11)}`;
}

/** 탈퇴 유예 만료일 — '2027년 1월 30일' (KST) */
export function formatWithdrawDay(ms: number): string {
  try {
    const d = new Date(ms + 9 * 3600 * 1000);
    return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
  } catch {
    return '';
  }
}

/**
 * 휴대폰 번호 + 인증번호 로그인 · 회원가입 시트.
 * 번호를 넣고 인증번호 한 번만 받으면 로그인(새 번호면 이름만 정하고 가입)까지 끝난다 — 비밀번호 없음.
 * 문자 발송(알리고) 승인 전에는 인증번호가 화면에 표시된다.
 *
 * 맨 위에 소셜 로그인 4종(네이티브 SDK)을 같은 크기 타일로 두고, 그 아래 "또는" 과 휴대폰 번호 로그인이 온다.
 * 소셜 로그인이 처음 보는 계정이면(AppStore.socialPending) 시트가 활동명·휴대폰 번호 확인 단계로 바뀌고,
 * 인증번호 확인 때 socialTicket 을 함께 보내 가입·연결까지 끝낸다.
 */
export function LoginSheet({
  visible,
  onClose,
  onDone,
  aboveDock = false,
}: {
  visible: boolean;
  onClose: () => void;
  /** 로그인·가입 완료 — isNew=true 면 방금 가입한 새 회원 */
  onDone: (isNew?: boolean) => void;
  /** 탭 화면(도크 위)에서 열릴 때 — 유리 판을 도크 바로 위로 띄운다 */
  aboveDock?: boolean;
}) {
  const router = useRouter();
  const { requestOtp, verifyOtp, recoverAccount, notify, socialPending, clearSocialPending } = useApp();
  const showSocial = Platform.OS !== 'web';
  /** 숫자만 저장한다 — 화면에는 formatPhoneInput 으로 하이픈을 붙여 보여 준다 */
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
  const [agreed, setAgreed] = useState(false);
  /** 인증번호를 다시 받을 때까지 남은 초 (0이면 다시 받기 가능) */
  const [cooldown, setCooldown] = useState(0);
  /** 탈퇴 유예 중인 번호로 OTP 확인을 마쳤을 때 — 복구 / 새 가입을 고르는 단계 */
  const [withdrawPending, setWithdrawPending] = useState<{
    ticket: string;
    ticketExpiresAt: number;
    requestedAt: number;
    purgeAt: number;
    nameMasked: string;
  } | null>(null);
  const cooldownRef = useRef(0);
  cooldownRef.current = cooldown;

  /** 소셜 로그인 뒤 휴대폰 번호 확인 대기 중 — 프로필(활동명·유형·역할·동의)까지 함께 받는다 */
  const socialMode = !!socialPending;
  /** 이름(활동명) 칸을 보여 줄 때: 휴대폰 OTP 가 새 번호라고 알렸을 때(needsName) 또는 소셜 가입 확인 중 */
  const profileFields = needsName || socialMode;
  /** 시트 첫 단계(번호 입력 전)에만 맨 위에 소셜 로그인 4종을 보여 준다 */
  const showSocialSection = showSocial && !socialMode && !needsName && !codeSent;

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
      setCooldown(0);
      setWithdrawPending(null);
      // 시트를 닫으면 남아 있는 소셜 가입 티켓은 버린다 — 다시 소셜 버튼을 누르면 새 티켓을 받는다
      clearSocialPending();
    }
  }, [visible, clearSocialPending]);

  // 소셜 로그인이 새 계정을 돌려주면: 활동명 칸에 소셜 닉네임(있으면)을 미리 채우고 확인 단계를 연다
  useEffect(() => {
    if (!socialPending) return;
    setError('');
    setBusy(false);
    setCode('');
    setCodeSent(false);
    setNeedsName(false);
    setDevCode(null);
    setCooldown(0);
    setAccountType('작업자');
    setRole('기공');
    setName(socialNameHint(socialPending));
  }, [socialPending]);

  // 재요청 쿨다운 카운트다운
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  /** 429 too_fast 오류 문구에서 남은 초를 읽어 쿨다운에 반영한다 */
  const startCooldownFromError = (err: unknown) => {
    const msg = err instanceof Error ? err.message : '';
    const m = /(\d+)\s*초/.exec(msg);
    const sec = m ? Number(m[1]) : RESEND_COOL_SEC;
    setCooldown(Math.max(1, Math.min(60, sec)));
  };

  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const validPhone = /^01[016789]\d{7,8}$/.test(phoneDigits);
  const validCode = /^\d{6}$/.test(code);

  const sendCode = async () => {
    if (busy) return;
    if (!validPhone) {
      setError('휴대폰 번호를 정확히 입력해 주세요. (예: 010-1234-5678)');
      return;
    }
    if (cooldownRef.current > 0) {
      setError(`잠시 후에 다시 요청해 주세요. (${cooldownRef.current}초)`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await requestOtp(phoneDigits);
      setCodeSent(true);
      setDevCode(res.devCode ?? null);
      setCode('');
      setNeedsName(false);
      setCooldown(RESEND_COOL_SEC);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'too_fast') {
        startCooldownFromError(err);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : '인증번호를 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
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
    if (profileFields && name.trim().length < 1) {
      setError('이름(활동명)을 입력해 주세요.');
      return;
    }
    if (profileFields && !agreed) {
      setError('이용약관과 개인정보처리방침에 동의해 주세요.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      // 탈퇴한 번호인데 '새로 가입'을 고른 경우 — 탈퇴 계정을 버리고 그 번호로 새 계정을 만든다
      if (withdrawPending && needsName) {
        await recoverAccount(withdrawPending.ticket, 'new', {
          name: name.trim(),
          accountType,
          role,
        });
        notify('새 계정으로 가입했어요 · 라임을 시작해요');
        setWithdrawPending(null);
        setPhone('');
        setCode('');
        setName('');
        setCodeSent(false);
        setCooldown(0);
        onDone(true);
        return;
      }
      const res = await verifyOtp(
        phoneDigits,
        code,
        profileFields ? name.trim() : undefined,
        accountType,
        role,
        socialPending?.ticket,
      );
      if (res.needsName) {
        setNeedsName(true);
        return;
      }
      if (res.withdrawPending) {
        setWithdrawPending(res.withdrawPending);
        return;
      }
      notify(res.isNew ? '가입 완료! 라임을 시작해요' : '로그인했어요 · 라임 서버에 연결됐어요');
      setPhone('');
      setCode('');
      setName('');
      setCodeSent(false);
      setCooldown(0);
      onDone(res.isNew === true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  /** 탈퇴 유예 중인 계정 되살리기 */
  const restoreWithdrawAccount = async () => {
    if (!withdrawPending || busy) return;
    setBusy(true);
    setError('');
    try {
      await recoverAccount(withdrawPending.ticket, 'restore');
      notify('계정을 되살렸어요 · 다시 오신 걸 환영해요');
      setWithdrawPending(null);
      setNeedsName(false);
      setPhone('');
      setCode('');
      setCodeSent(false);
      setCooldown(0);
      onDone(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '계정을 되살리지 못했어요. 잠시 후 다시 시도해 주세요.');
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
    setWithdrawPending(null);
    setCode('');
    setDevCode(null);
    setError('');
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      glass
      aboveDock={aboveDock}
      title={
        withdrawPending
          ? needsName
            ? '새 계정으로 가입하기'
            : '탈퇴한 계정이 있어요'
          : socialMode
            ? `${SOCIAL_PROVIDER_LABEL[socialPending.provider]} 계정으로 시작하기`
            : needsName
              ? '라임 회원가입'
              : '휴대폰 번호로 시작하기'
      }
      subtitle={
        withdrawPending
          ? needsName
            ? '이름(활동명)만 정하면 새 계정으로 가입 끝이에요'
            : '탈퇴한 계정을 되살리거나, 새 계정으로 새로 시작할 수 있어요'
          : socialMode
            ? '활동명과 휴대폰 번호만 확인하면 가입이 끝나요. 이미 가입한 번호면 그 계정에 연결돼요'
            : needsName
              ? '거의 다 됐어요. 이름(활동명)만 정하면 가입 끝이에요'
              : '휴대폰 번호를 넣고 인증번호 한 번만 받으면 돼요. 비밀번호는 없어요'
      }
      footer={
        withdrawPending && !needsName ? (
          <View style={{ gap: 8 }}>
            <PrimaryButton
              style={{ backgroundColor: GLASS.lime }}
              label={busy ? '처리 중…' : '계정 되살리기'}
              disabled={busy}
              onPress={restoreWithdrawAccount}
            />
            <GhostButton
              label="탈퇴한 계정 대신 새로 가입하기"
              disabled={busy}
              onPress={() => {
                setError('');
                setNeedsName(true);
              }}
            />
          </View>
        ) : (
          <PrimaryButton
            style={{ backgroundColor: GLASS.lime }}
            label={
              busy
                ? '처리 중…'
                : !codeSent
                  ? cooldown > 0
                    ? `인증번호 받기 (${cooldown}초)`
                    : '인증번호 받기'
                  : profileFields
                    ? '가입하고 시작하기'
                    : '인증번호 확인'
            }
            onPress={submit}
            disabled={busy || (!codeSent && cooldown > 0) || (profileFields && !agreed)}
          />
        )
      }>
      {/* 소셜 로그인 4종 — 시트 첫 단계에만. 같은 크기 타일로 Apple·카카오·네이버·구글 (지침 4.8) */}
      {showSocialSection ? (
        <>
          <SocialLoginButtons variant="sheet" onSignedIn={onDone} />
          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.orText}>또는 휴대폰 번호로</Text>
            <View style={styles.orLine} />
          </View>
        </>
      ) : null}

      {socialMode ? (
        <View style={styles.socialCard}>
          <Ionicons name="shield-checkmark-outline" size={18} color={GLASS.lime} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.socialCardTitle}>{SOCIAL_PROVIDER_LABEL[socialPending.provider]} 계정으로 시작해요</Text>
            <Text style={styles.socialCardSub} numberOfLines={1}>
              {socialPending.email ? `${socialPending.email} · ` : ''}휴대폰 번호만 한 번 확인하면 돼요
            </Text>
          </View>
        </View>
      ) : null}

      <Text style={styles.label}>휴대폰 번호</Text>
      <View style={styles.phoneRow}>
        <TextInput
          value={formatPhoneInput(phone)}
          onChangeText={(v) => {
            setPhone(v.replace(/[^0-9]/g, '').slice(0, 11));
            if (error) setError('');
          }}
          style={[styles.input, styles.phoneInput, error && !validPhone && styles.inputError]}
          placeholder="010-1234-5678"
          placeholderTextColor={GLASS.text4}
          keyboardType="number-pad"
          editable={!codeSent}
          accessibilityLabel="휴대폰 번호"
          autoComplete="tel"
          onSubmitEditing={() => {
            if (!codeSent) sendCode();
          }}
        />
        {codeSent ? (
          <Pressable onPress={editPhone} style={styles.editBtn} accessibilityLabel="번호 다시 입력">
            <Text style={styles.editText}>변경</Text>
          </Pressable>
        ) : null}
      </View>

      {withdrawPending && !needsName ? (
        <View style={styles.withdrawCard}>
          <Ionicons name="time-outline" size={18} color={GLASS.lime} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.withdrawCardTitle}>
              {withdrawPending.nameMasked}님, 탈퇴하신 계정이 있어요
            </Text>
            <Text style={styles.withdrawCardSub}>
              {formatWithdrawDay(withdrawPending.purgeAt)}까지 같은 번호로 다시 로그인하면 계정을 되살릴 수 있어요. 지나면 계정과
              연결된 공고·지원·채팅·후기·사진이 모두 지워져요.
            </Text>
          </View>
        </View>
      ) : null}

      {codeSent && !withdrawPending ? (
        <>
          <Text style={styles.label}>인증번호 6자리</Text>
          <TextInput
            value={code}
            onChangeText={(v) => {
              setCode(v.replace(/[^0-9]/g, '').slice(0, 6));
              if (error) setError('');
            }}
            style={styles.input}
            placeholder="숫자 6자리"
            placeholderTextColor={GLASS.text4}
            keyboardType="number-pad"
            maxLength={6}
            editable={!needsName}
            accessibilityLabel="인증번호"
            autoComplete="one-time-code"
            onSubmitEditing={() => {
              if (!needsName) confirm();
            }}
          />
          {devCode ? (
            <View style={styles.devCard}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.devTitle}>문자 발송 연결 전이에요</Text>
                <Text style={styles.devText}>
                  아래 인증번호를 입력해 주세요 · <Text style={styles.devCode}>{devCode}</Text>
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setCode(devCode);
                  setError('');
                }}
                style={styles.devFill}
                accessibilityRole="button"
                accessibilityLabel="인증번호 넣기">
                <Text style={styles.devFillText}>넣기</Text>
              </Pressable>
            </View>
          ) : null}
          {!needsName ? (
            <View style={styles.resendRow}>
              <Text style={styles.resendHint}>문자를 못 받았나요?</Text>
              <Pressable
                onPress={sendCode}
                disabled={busy || cooldown > 0}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="인증번호 다시 받기">
                <Text style={[styles.resendText, (busy || cooldown > 0) && styles.resendOff]}>
                  {cooldown > 0 ? `인증번호 다시 받기 (${cooldown}초)` : '인증번호 다시 받기'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </>
      ) : null}

      {profileFields ? (
        <>
          <Text style={styles.label}>이름 (활동명)</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            style={styles.input}
            placeholder="예) 수공간 경민"
            placeholderTextColor={GLASS.text4}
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

          <Pressable
            onPress={() => {
              setAgreed((v) => !v);
              if (error) setError('');
            }}
            style={styles.agreeRow}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            accessibilityLabel="이용약관 동의">
            <Ionicons name={agreed ? 'checkbox' : 'square-outline'} size={22} color={agreed ? GLASS.lime : GLASS.text4} />
            <Text style={styles.agreeText}>이용약관 · 개인정보처리방침 · 위치기반서비스 이용약관에 동의해요 (필수)</Text>
          </Pressable>
          <View style={styles.agreeLinks}>
            <Pressable onPress={() => router.push('/terms/terms' as never)} hitSlop={6}>
              <Text style={styles.agreeLink}>이용약관</Text>
            </Pressable>
            <Text style={styles.agreeSep}>·</Text>
            <Pressable onPress={() => router.push('/terms/privacy' as never)} hitSlop={6}>
              <Text style={styles.agreeLink}>개인정보처리방침</Text>
            </Pressable>
            <Text style={styles.agreeSep}>·</Text>
            <Pressable onPress={() => router.push('/terms/location' as never)} hitSlop={6}>
              <Text style={styles.agreeLink}>위치기반서비스 이용약관</Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle-outline" size={16} color={SPATIAL.danger} />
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

const styles = themedStyles(() =>
  StyleSheet.create({
    orRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 2,
      marginBottom: 2,
    },
    orLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: 'rgba(255,255,255,0.14)',
    },
    orText: {
      color: GLASS.text4,
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
    },
    socialCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radius.lg,
      backgroundColor: GLASS.limeDim,
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.32)',
    },
    socialCardTitle: {
      color: GLASS.lime,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '800',
    },
    socialCardSub: {
      color: GLASS.text2,
      fontSize: 12.5,
      lineHeight: 17,
      marginTop: 1,
    },
    withdrawCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 12,
      borderRadius: radius.lg,
      backgroundColor: GLASS.limeDim,
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.32)',
      marginTop: 8,
    },
    withdrawCardTitle: {
      color: GLASS.lime,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
    },
    withdrawCardSub: {
      color: GLASS.text2,
      fontSize: 13,
      lineHeight: 19,
      marginTop: 3,
    },
    label: {
      color: GLASS.text,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      letterSpacing: -0.2,
      marginTop: 6,
      marginBottom: -4,
    },
    phoneRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    phoneInput: {
      flex: 1,
    },
    inputError: {
      borderColor: SPATIAL.danger,
      shadowColor: SPATIAL.danger,
    },
    editBtn: {
      minHeight: 50,
      paddingHorizontal: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    editText: {
      color: GLASS.text3,
      fontSize: 14.5,
      fontWeight: '700',
      textDecorationLine: 'underline',
    },
    /** 라임 포커스 글로우 입력칸 — 다크 유리 알약 */
    input: {
      minHeight: 50,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(255,255,255,0.05)',
      borderWidth: 1.2,
      borderColor: 'rgba(200,255,62,0.55)',
      paddingHorizontal: 18,
      paddingVertical: 12,
      fontSize: 16,
      lineHeight: 22,
      fontWeight: '500',
      color: GLASS.text,
      shadowColor: GLASS.lime,
      shadowOpacity: 0.22,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 0 },
    },
    devCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      borderRadius: radius.lg,
      backgroundColor: GLASS.limeDim,
      borderWidth: 1,
      borderColor: 'rgba(200,255,62,0.32)',
    },
    devTitle: {
      color: GLASS.lime,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '700',
    },
    devText: {
      color: GLASS.text2,
      fontSize: 12.5,
      lineHeight: 17,
      marginTop: 2,
    },
    devCode: {
      color: GLASS.lime,
      fontSize: 16,
      lineHeight: 22,
      fontWeight: '800',
      letterSpacing: 1.5,
    },
    devFill: {
      minHeight: 38,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: GLASS.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    devFillText: {
      color: GLASS.onLime,
      fontSize: 14,
      fontWeight: '800',
    },
    resendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginTop: -2,
    },
    resendHint: {
      color: GLASS.text3,
      fontSize: 12.5,
      lineHeight: 17,
    },
    resendText: {
      color: GLASS.lime,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '700',
    },
    resendOff: {
      color: GLASS.text4,
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    errorText: {
      color: SPATIAL.danger,
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
    },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 4,
    },
    chip: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(255,255,255,0.05)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
    },
    chipOn: {
      backgroundColor: GLASS.lime,
      borderColor: 'transparent',
    },
    chipText: {
      fontWeight: '600',
      color: GLASS.text2,
      fontSize: 14,
      lineHeight: 19,
    },
    chipTextOn: {
      color: GLASS.onLime,
      fontWeight: '800',
    },
    hint: {
      color: GLASS.text4,
      fontSize: 12,
      lineHeight: 18,
    },
    agreeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 12,
      marginBottom: 6,
    },
    agreeText: {
      color: GLASS.text2,
      flex: 1,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    },
    agreeLinks: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
      marginBottom: 6,
      paddingLeft: 30,
    },
    agreeLink: {
      color: GLASS.lime,
      textDecorationLine: 'underline',
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
    },
    agreeSep: {
      color: GLASS.text4,
      fontSize: 13,
    },
  }),
);
