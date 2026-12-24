import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CircleIconButton, GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

type Mode = 'phone' | 'biz';

const DEMO_CODE = '123456';

export default function VerifyScreen() {
  const router = useRouter();
  const { state, notify, updateProfile, mode } = useApp();
  const me = state.me;

  const [open, setOpen] = useState<Mode | null>(null);

  // 휴대폰 인증 상태
  const [phone, setPhone] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [phoneError, setPhoneError] = useState('');

  // 사업자 인증 상태
  const [bizNo, setBizNo] = useState('');
  const [bizChecking, setBizChecking] = useState(false);
  const [bizError, setBizError] = useState('');

  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const bizDigits = bizNo.replace(/[^0-9]/g, '');

  const sendCode = () => {
    if (mode === 'live') {
      notify('문자 인증은 다음 단계에서 연결돼요 · 지금은 체험 모드에서 인증 흐름을 볼 수 있어요');
      return;
    }
    if (phoneDigits.length < 10) {
      setPhoneError('휴대폰 번호를 정확히 입력해 주세요.');
      return;
    }
    setPhoneError('');
    setCodeSent(true);
    notify(`인증번호를 보냈어요 · 체험용 인증번호는 ${DEMO_CODE}`);
  };

  const confirmCode = () => {
    if (mode === 'live') {
      notify('문자 인증은 다음 단계에서 연결돼요 · 지금은 체험 모드에서 인증 흐름을 볼 수 있어요');
      return;
    }
    if (code.trim() !== DEMO_CODE) {
      setPhoneError('인증번호가 맞지 않아요.');
      return;
    }
    setPhoneError('');
    updateProfile({ verifiedPhone: true });
    setOpen(null);
    setCodeSent(false);
    setCode('');
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    notify('휴대폰 인증 완료! 프로필에 인증 배지가 달렸어요');
  };

  const verifyBiz = () => {
    if (mode === 'live') {
      notify('사업자 인증은 다음 단계에서 연결돼요 · 지금은 체험 모드에서 인증 흐름을 볼 수 있어요');
      return;
    }
    if (bizDigits.length !== 10) {
      setBizError('사업자등록번호 10자리를 입력해 주세요.');
      return;
    }
    setBizError('');
    setBizChecking(true);
    setTimeout(() => {
      setBizChecking(false);
      updateProfile({ verifiedBiz: true });
      setOpen(null);
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      notify('사업자 인증 완료! 이제 사업자 배지가 표시돼요');
    }, 900);
  };

  return (
    <SwipeBack>
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.headRow}>
            <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" size={40} />
            <Text style={styles.title}>인증 센터</Text>
          </View>

          {/* 안내 */}
          <View style={styles.intro}>
            <Ionicons name="shield-checkmark" size={22} color={colors.limeInk} />
            <View style={{ flex: 1 }}>
              <Text style={styles.introTitle}>인증하면 일이 더 잘 붙어요</Text>
              <Text style={styles.introText}>
                휴대폰 인증과 사업자 인증을 마치면 프로필에 배지가 달리고,{'\n'}
                구인을 올리거나 지원할 때 상대에게 신뢰를 더 줄 수 있어요.
              </Text>
            </View>
          </View>

          {/* 휴대폰 인증 */}
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.iconWrap}>
                <Ionicons name="phone-portrait-outline" size={20} color={colors.limeInk} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>휴대폰 인증</Text>
                <Text style={styles.cardSub}>본인 명의 휴대폰으로 확인해요</Text>
              </View>
              {me.verifiedPhone ? (
                <View style={styles.donePill}>
                  <Ionicons name="checkmark" size={13} color={colors.onLime} />
                  <Text style={styles.doneText}>인증 완료</Text>
                </View>
              ) : (
                <PressableScale
                  onPress={() => setOpen(open === 'phone' ? null : 'phone')}
                  style={styles.startBtn}
                  accessibilityRole="button"
                  accessibilityLabel="휴대폰 인증하기">
                  <Text style={styles.startText}>{open === 'phone' ? '닫기' : '인증하기'}</Text>
                </PressableScale>
              )}
            </View>

            {me.verifiedPhone ? (
              <Text style={styles.note}>휴대폰 인증 배지가 프로필에 표시되고 있어요.</Text>
            ) : open === 'phone' ? (
              <View style={styles.form}>
                <Text style={styles.label}>휴대폰 번호</Text>
                <View style={styles.inputRow}>
                  <TextInput
                    value={phone}
                    onChangeText={(v) => setPhone(v.replace(/[^0-9]/g, '').slice(0, 11))}
                    style={[styles.input, { flex: 1 }]}
                    placeholder="01012345678"
                    placeholderTextColor={colors.ink4}
                    keyboardType="number-pad"
                    editable={!codeSent}
                  />
                  <GhostButton
                    label={codeSent ? '다시 보내기' : '인증번호 받기'}
                    onPress={sendCode}
                    small
                    style={{ minHeight: 48 }}
                  />
                </View>

                {codeSent ? (
                  <>
                    <Text style={styles.label}>인증번호 6자리</Text>
                    <TextInput
                      value={code}
                      onChangeText={(v) => setCode(v.replace(/[^0-9]/g, '').slice(0, 6))}
                      style={styles.input}
                      placeholder="인증번호 입력"
                      placeholderTextColor={colors.ink4}
                      keyboardType="number-pad"
                      maxLength={6}
                    />
                    <Text style={styles.demoHint}>체험용 인증번호 · {DEMO_CODE}</Text>
                    <PrimaryButton label="인증 완료" onPress={confirmCode} disabled={code.length !== 6} />
                  </>
                ) : null}

                {phoneError ? <Text style={styles.error}>{phoneError}</Text> : null}
              </View>
            ) : (
              <Text style={styles.note}>인증하면 휴대폰 배지가 달리고, 지원할 때 상대가 안심하고 연락해요.</Text>
            )}
          </View>

          {/* 사업자 인증 */}
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.iconWrap}>
                <Ionicons name="business-outline" size={20} color={colors.limeInk} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>사업자 인증</Text>
                <Text style={styles.cardSub}>사업자등록번호로 확인해요</Text>
              </View>
              {me.verifiedBiz ? (
                <View style={styles.donePill}>
                  <Ionicons name="checkmark" size={13} color={colors.onLime} />
                  <Text style={styles.doneText}>인증 완료</Text>
                </View>
              ) : (
                <PressableScale
                  onPress={() => setOpen(open === 'biz' ? null : 'biz')}
                  style={styles.startBtn}
                  accessibilityRole="button"
                  accessibilityLabel="사업자 인증하기">
                  <Text style={styles.startText}>{open === 'biz' ? '닫기' : '인증하기'}</Text>
                </PressableScale>
              )}
            </View>

            {me.verifiedBiz ? (
              <Text style={styles.note}>사업자 인증 배지가 프로필과 구인글에 표시돼요.</Text>
            ) : open === 'biz' ? (
              <View style={styles.form}>
                <Text style={styles.label}>사업자등록번호</Text>
                <TextInput
                  value={bizNo}
                  onChangeText={(v) => setBizNo(v.replace(/[^0-9]/g, '').slice(0, 10))}
                  style={styles.input}
                  placeholder="10자리 숫자"
                  placeholderTextColor={colors.ink4}
                  keyboardType="number-pad"
                  maxLength={10}
                />
                {bizError ? <Text style={styles.error}>{bizError}</Text> : null}
                <PrimaryButton
                  label={bizChecking ? '확인 중...' : '사업자 정보 확인'}
                  onPress={verifyBiz}
                  disabled={bizChecking || bizDigits.length !== 10}
                />
                <Text style={styles.demoHint}>체험 빌드라 실제 국세청 조회 없이 인증 처리돼요.</Text>
              </View>
            ) : (
              <Text style={styles.note}>
                사업자 인증을 하면 작업자를 구할 때 “사업자 인증” 배지가 붙어 지원자가 더 믿고 찾아와요.
              </Text>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 48, gap: 12 },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    marginBottom: 4,
  },
  title: { ...type.screenTitle },
  intro: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  introTitle: { ...type.cardTitle, color: colors.ink, marginBottom: 4 },
  introText: { ...type.sub, color: colors.ink2, lineHeight: 20 },
  card: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    gap: 10,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { ...type.cardTitle },
  cardSub: { ...type.small, color: colors.ink3, marginTop: 2 },
  startBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
  },
  startText: { ...type.chip, color: colors.onLime, fontWeight: '800' },
  donePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
  },
  doneText: { ...type.small, color: colors.onLime, fontWeight: '800' },
  note: { ...type.sub, color: colors.ink3, lineHeight: 20 },
  form: { gap: 8 },
  label: { ...type.small, color: colors.ink3, fontWeight: '700' },
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: 14,
    ...type.body,
    color: colors.ink,
  },
  demoHint: { ...type.small, color: colors.ink4 },
  error: { ...type.small, color: colors.danger },
}));
