import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ApiClientError,
  apiGetVerifyRequests,
  apiSubmitVerifyRequest,
  getStoredToken,
} from '@/api/client';
import type { VerifyKind, VerifyRequest } from '@/api/client';
import { CircleIconButton, GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { useApp } from '@/store/AppStore';
import { pickImages } from '@/utils/photoPicker';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

type Mode = 'phone' | 'biz';

const DEMO_CODE = '123456';
/** 서버가 받는 서류 사진 데이터 URL 최대 길이 */
const MAX_DOC_CHARS = 3_000_000;
const MAX_NOTE_CHARS = 500;

// 인증 서류 종류 — 서버 VERIFY_KINDS(biz · license · safety)와 같은 목록 (2027-01-02 · 4차)
const VERIFY_KINDS: { value: VerifyKind; label: string }[] = [
  { value: 'biz', label: '사업자등록증' },
  { value: 'license', label: '자격증' },
  { value: 'safety', label: '건설기초안전교육 이수증' },
];

/** 고른 서류에 맞는 한 줄 안내 — 사업자등록증은 사진 서류 심사 흐름 그대로 (국세청 간편 확인은 준비 중) */
function verifyKindHint(kind: VerifyKind): string {
  if (kind === 'biz') return '사업자등록증 사진으로 신청해요. 국세청 사업자 상태 간편 확인은 준비 중이에요.';
  if (kind === 'safety') return '건설기초안전교육 이수증 사진을 올려 주세요. (과정명 · 수료일이 보이게)';
  return '자격증 사진을 올려 주세요. (자격명 · 취득일이 보이게)';
}

function dateTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}. ${p(d.getMonth() + 1)}. ${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 최신 인증 신청 한 건의 상태 카드 (대기 · 승인 · 반려) */
function StatusBanner({ item }: { item: VerifyRequest }) {
  const isPending = item.status === '대기';
  const isApproved = item.status === '승인';
  const icon = isPending ? 'hourglass-outline' : isApproved ? 'checkmark-circle' : 'alert-circle';
  const iconColor = isPending ? colors.gold : isApproved ? colors.limeInk : colors.danger;
  const title = isPending
    ? `${item.kindLabel} 심사 중`
    : isApproved
      ? `${item.kindLabel} 인증 완료`
      : `${item.kindLabel} 신청이 반려됐어요`;
  const body = isPending
    ? '운영진이 서류를 확인하고 있어요. 결과가 나오면 앱 알림으로 알려드려요.'
    : isApproved
      ? '인증이 승인됐어요. 프로필에 사업자 인증 배지가 표시돼요.'
      : item.adminNote || '서류를 확인할 수 없어 반려됐어요. 아래에서 서류를 다시 올려 신청해 주세요.';

  return (
    <View
      style={[
        styles.statusBox,
        isPending ? styles.statusPending : isApproved ? styles.statusApproved : styles.statusRejected,
      ]}>
      <View style={styles.statusHead}>
        <Ionicons name={icon} size={18} color={iconColor} />
        <Text style={styles.statusTitle}>{title}</Text>
      </View>
      <Text style={styles.statusBody}>{body}</Text>
      {!isPending && !isApproved && item.adminNote ? (
        <Text style={styles.statusBody}>아래에서 서류를 다시 올려 신청할 수 있어요.</Text>
      ) : null}
      <Text style={styles.statusDate}>
        {dateTime(item.createdAt)} 접수
        {item.reviewedAt ? ` · ${dateTime(item.reviewedAt)} 심사` : ''}
      </Text>
    </View>
  );
}

export default function VerifyScreen() {
  const router = useRouter();
  const { state, notify, updateProfile, mode, refresh } = useApp();
  const me = state.me;

  const [open, setOpen] = useState<Mode | null>(null);

  // 휴대폰 인증 상태
  const [phone, setPhone] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [phoneError, setPhoneError] = useState('');

  // 사업자 인증 상태 (체험 모드)
  const [bizNo, setBizNo] = useState('');
  const [bizChecking, setBizChecking] = useState(false);
  const [bizError, setBizError] = useState('');

  // 사업자 · 자격 인증 서류 신청 상태 (실서버)
  const [verifyRequests, setVerifyRequests] = useState<VerifyRequest[]>([]);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyLoadError, setVerifyLoadError] = useState('');
  const [verifyKind, setVerifyKind] = useState<VerifyKind>('biz');
  const [docDataUrl, setDocDataUrl] = useState<string | null>(null);
  const [docPicking, setDocPicking] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const bizDigits = bizNo.replace(/[^0-9]/g, '');

  const latest = verifyRequests[0] ?? null;
  const pendingRequest = verifyRequests.find((r) => r.status === '대기') ?? null;
  const approvedRequest = verifyRequests.find((r) => r.status === '승인') ?? null;
  const olderRequests = verifyRequests.slice(1);
  const bizApproved = me.verifiedBiz || !!approvedRequest;

  /** 실서버에서 인증 신청 현황을 불러온다 (실서버 로그인 상태일 때만) */
  const loadVerifyRequests = useCallback(async () => {
    const token = getStoredToken();
    if (!token) return;
    setVerifyLoading(true);
    try {
      const res = await apiGetVerifyRequests(token);
      if (!aliveRef.current) return;
      const list = res.requests ?? [];
      setVerifyRequests(list);
      setVerifyLoadError('');
      // 승인된 신청이 있으면 프로필의 인증 배지(verifiedBiz)도 바로 맞춰 준다
      if (list.some((r) => r.status === '승인')) refresh().catch(() => {});
    } catch (err) {
      if (!aliveRef.current) return;
      setVerifyLoadError(err instanceof Error ? err.message : '인증 현황을 불러오지 못했어요.');
    } finally {
      if (aliveRef.current) setVerifyLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    if (mode === 'live') {
      void loadVerifyRequests();
      return;
    }
    // 체험 모드로 돌아가면 실서버 신청 상태는 비운다
    setVerifyRequests([]);
    setVerifyLoadError('');
    setSubmitError('');
    setDocDataUrl(null);
    setNote('');
  }, [mode, loadVerifyRequests]);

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

  /** 서류 사진 고르기 — 카메라 촬영 / 사진 보관함 (인증 서류 프리셋 · 1280px 이하 JPEG 데이터 URL 로 줄여 돌려받는다) */
  const pickDoc = async () => {
    if (docPicking || submitting) return;
    setDocPicking(true);
    setSubmitError('');
    try {
      const urls = await pickImages(1, 'doc');
      const url = urls[0];
      if (url) {
        if (url.length > MAX_DOC_CHARS) {
          setSubmitError('서류 사진이 너무 커요. 한 장만, 조금 작게 줄여 주세요.');
        } else {
          setDocDataUrl(url);
        }
      }
    } catch {
      setSubmitError('사진을 불러오지 못했어요. 다시 시도해 주세요.');
    } finally {
      setDocPicking(false);
    }
  };

  /** 인증 서류 접수 (실서버) */
  const submitVerify = async () => {
    if (submitting) return;
    if (!docDataUrl) {
      setSubmitError('서류 사진을 먼저 올려 주세요.');
      return;
    }
    const token = getStoredToken();
    if (!token) {
      setSubmitError('로그인이 필요해요. 다시 로그인해 주세요.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await apiSubmitVerifyRequest(token, {
        kind: verifyKind,
        docDataUrl,
        note: note.trim(),
      });
      if (!aliveRef.current) return;
      // 접수 성공 — 바로 '대기' 상태로 보여 주고 서버 현황도 다시 불러온다
      setVerifyRequests((prev) => [res.request, ...prev.filter((r) => r.id !== res.request.id)]);
      setDocDataUrl(null);
      setNote('');
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      notify('인증 서류를 접수했어요. 운영진 확인 후 결과를 알려드려요.');
      await loadVerifyRequests();
    } catch (err) {
      if (!aliveRef.current) return;
      if (err instanceof ApiClientError && err.status === 409) {
        setSubmitError(err.message || '이미 심사 중인 인증 신청이 있어요. 결과를 기다려 주세요.');
        // 심사 중인 신청이 있다는 뜻이니 현황을 다시 불러와 화면을 맞춘다
        void loadVerifyRequests();
      } else if (err instanceof Error && err.message) {
        setSubmitError(err.message);
      } else {
        setSubmitError('인증 서류를 접수하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
    } finally {
      if (aliveRef.current) setSubmitting(false);
    }
  };

  return (
    <SwipeBack>
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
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
                {mode === 'live' ? '휴대폰 인증과 사업자 · 자격 인증을 마치면 프로필에 배지가 달리고,\n' : '휴대폰 인증과 사업자 인증을 마치면 프로필에 배지가 달리고,\n'}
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
              ) : mode === 'live' ? (
                <View style={styles.infoPill}>
                  <Ionicons name="chatbubble-ellipses-outline" size={12} color={colors.ink2} />
                  <Text style={styles.infoPillText}>문자 인증</Text>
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
            ) : mode === 'live' ? (
              <Text style={styles.note}>
                로그인할 때 휴대폰으로 받은 문자 인증번호로 본인 확인을 해요.{'\n'}
                휴대폰 인증 배지는 운영진이 확인해 부여해요.
              </Text>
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

          {/* 사업자 · 자격 인증 */}
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.iconWrap}>
                <Ionicons
                  name={mode === 'live' ? 'shield-checkmark-outline' : 'business-outline'}
                  size={20}
                  color={colors.limeInk}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{mode === 'live' ? '사업자 · 자격 인증' : '사업자 인증'}</Text>
                <Text style={styles.cardSub}>
                  {mode === 'live' ? '서류를 올리면 운영진이 확인해요' : '사업자등록번호로 확인해요'}
                </Text>
              </View>
              {mode === 'live' ? (
                pendingRequest ? (
                  <View style={styles.waitPill}>
                    <Ionicons name="hourglass-outline" size={12} color={colors.goldInk} />
                    <Text style={styles.waitText}>심사 중</Text>
                  </View>
                ) : bizApproved ? (
                  <View style={styles.donePill}>
                    <Ionicons name="checkmark" size={13} color={colors.onLime} />
                    <Text style={styles.doneText}>인증 완료</Text>
                  </View>
                ) : latest?.status === '반려' ? (
                  <View style={styles.rejectPill}>
                    <Text style={styles.rejectText}>반려</Text>
                  </View>
                ) : null
              ) : me.verifiedBiz ? (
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

            {mode === 'live' ? (
              verifyLoading && verifyRequests.length === 0 ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={colors.limeInk} />
                  <Text style={styles.note}>인증 현황을 불러오는 중이에요...</Text>
                </View>
              ) : (
                <>
                  {verifyLoadError ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.error}>{verifyLoadError}</Text>
                      <GhostButton
                        label="다시 불러오기"
                        small
                        onPress={() => void loadVerifyRequests()}
                        style={{ alignSelf: 'flex-start' }}
                      />
                    </View>
                  ) : null}

                  {latest ? (
                    <StatusBanner item={latest} />
                  ) : !verifyLoadError ? (
                    <Text style={styles.note}>
                      아직 인증 신청 내역이 없어요. 아래에서 사업자등록증 · 자격증 · 건설기초안전교육 이수증 사진을 올려 신청해 보세요.
                    </Text>
                  ) : null}

                  {olderRequests.length > 0 ? (
                    <View style={styles.history}>
                      <Text style={styles.label}>지난 신청 내역</Text>
                      {olderRequests.map((r) => (
                        <View key={r.id} style={styles.historyRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.historyTitle}>{r.kindLabel}</Text>
                            <Text style={styles.historySub}>
                              {dateTime(r.createdAt)} 접수
                              {r.reviewedAt ? ` · ${dateTime(r.reviewedAt)} 심사` : ''}
                            </Text>
                            {r.adminNote ? <Text style={styles.historyNote}>{r.adminNote}</Text> : null}
                          </View>
                          <View
                            style={[
                              styles.miniPill,
                              r.status === '승인'
                                ? styles.miniApproved
                                : r.status === '반려'
                                  ? styles.miniRejected
                                  : styles.miniPending,
                            ]}>
                            <Text
                              style={[
                                styles.miniPillText,
                                {
                                  color:
                                    r.status === '승인'
                                      ? colors.onLime
                                      : r.status === '반려'
                                        ? colors.danger
                                        : colors.ink2,
                                },
                              ]}>
                              {r.status}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {pendingRequest ? (
                    <Text style={styles.note}>
                      심사 중에는 새로 신청할 수 없어요. 결과가 나오면 앱 알림으로 알려드려요.
                    </Text>
                  ) : (
                    <View style={styles.form}>
                      <Text style={styles.label}>신청할 서류</Text>
                      <View style={styles.segment}>
                        {VERIFY_KINDS.map((k) => (
                          <PressableScale
                            key={k.value}
                            onPress={() => {
                              setVerifyKind(k.value);
                              setSubmitError('');
                            }}
                            style={[styles.segmentBtn, verifyKind === k.value && styles.segmentBtnOn]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: verifyKind === k.value }}>
                            <Text style={[styles.segmentText, verifyKind === k.value && styles.segmentTextOn]}>
                              {k.label}
                            </Text>
                          </PressableScale>
                        ))}
                      </View>
                      <Text style={styles.demoHint}>{verifyKindHint(verifyKind)}</Text>

                      <Text style={styles.label}>서류 사진</Text>
                      {docDataUrl ? (
                        <>
                          <View style={styles.docPreviewWrap}>
                            <Image
                              source={{ uri: docDataUrl }}
                              style={styles.docPreview}
                              contentFit="contain"
                              transition={120}
                            />
                            <PressableScale
                              onPress={() => setDocDataUrl(null)}
                              style={styles.docRemove}
                              hitSlop={8}
                              disabled={submitting}
                              accessibilityRole="button"
                              accessibilityLabel="서류 사진 지우기">
                              <Ionicons name="close" size={16} color="#FFFFFF" />
                            </PressableScale>
                          </View>
                          <View style={styles.docBtnRow}>
                            <GhostButton
                              label={docPicking ? '불러오는 중...' : '사진 바꾸기'}
                              icon="camera-outline"
                              small
                              onPress={pickDoc}
                              disabled={docPicking || submitting}
                            />
                          </View>
                        </>
                      ) : (
                        <PressableScale
                          onPress={pickDoc}
                          disabled={docPicking || submitting}
                          style={styles.docAdd}
                          accessibilityRole="button"
                          accessibilityLabel="서류 사진 올리기">
                          <Ionicons name="camera-outline" size={24} color={colors.ink3} />
                          <Text style={styles.docAddTitle}>
                            {docPicking ? '사진 불러오는 중...' : '서류 사진 올리기'}
                          </Text>
                          <Text style={styles.docAddSub}>카메라로 찍거나 사진 보관함에서 골라요</Text>
                        </PressableScale>
                      )}

                      <Text style={styles.label}>
                        메모 <Text style={styles.labelOptional}>(선택)</Text>
                      </Text>
                      <TextInput
                        value={note}
                        onChangeText={(v) => setNote(v.slice(0, MAX_NOTE_CHARS))}
                        style={[styles.input, styles.memoInput]}
                        placeholder="예: 목공 기능사 자격증 · 2024년 취득"
                        placeholderTextColor={colors.ink4}
                        multiline
                        maxLength={MAX_NOTE_CHARS}
                        editable={!submitting}
                      />
                      <Text style={styles.charCount}>
                        {note.length}/{MAX_NOTE_CHARS}
                      </Text>

                      {submitError ? <Text style={styles.error}>{submitError}</Text> : null}

                      <PrimaryButton
                        label={submitting ? '접수 중...' : '인증 서류 접수'}
                        onPress={submitVerify}
                        disabled={submitting || !docDataUrl}
                      />
                      <Text style={styles.demoHint}>
                        서류는 인증 심사 목적으로만 사용돼요. 주민등록번호처럼 꼭 필요한 곳 외의 번호가 보이면 가려서 찍어 주세요.
                      </Text>
                    </View>
                  )}
                </>
              )
            ) : me.verifiedBiz ? (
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
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
    </SwipeBack>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 48, gap: 12, width: '100%', maxWidth: 760, alignSelf: 'center' },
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
  waitPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
  },
  waitText: { ...type.small, color: colors.goldInk, fontWeight: '800' },
  rejectPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerDim,
  },
  rejectText: { ...type.small, color: colors.danger, fontWeight: '800' },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  infoPillText: { ...type.small, color: colors.ink2, fontWeight: '700' },
  note: { ...type.sub, color: colors.ink3, lineHeight: 20 },
  form: { gap: 8 },
  label: { ...type.small, color: colors.ink3, fontWeight: '700' },
  labelOptional: { ...type.small, color: colors.ink4, fontWeight: '500' },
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
  memoInput: {
    minHeight: 84,
    textAlignVertical: 'top',
    lineHeight: 22,
    paddingTop: 12,
  },
  charCount: { ...type.small, color: colors.ink4, textAlign: 'right' },
  demoHint: { ...type.small, color: colors.ink4, lineHeight: 17 },
  error: { ...type.small, color: colors.danger },
  errorBox: { gap: 6 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusBox: {
    borderRadius: radius.md,
    padding: 12,
    gap: 4,
    borderWidth: 1,
  },
  statusPending: { backgroundColor: colors.surface2, borderColor: colors.cardBorder2 },
  statusApproved: { backgroundColor: colors.limeDim, borderColor: colors.cardAccent },
  statusRejected: { backgroundColor: colors.dangerDim, borderColor: 'transparent' },
  statusHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusTitle: { ...type.bodyBold, fontSize: 15.5, color: colors.ink },
  statusBody: { ...type.sub, color: colors.ink2, lineHeight: 19 },
  statusDate: { ...type.small, color: colors.ink4, marginTop: 2 },
  history: { gap: 4, paddingTop: 2 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  historyTitle: { ...type.chip, color: colors.ink },
  historySub: { ...type.small, color: colors.ink3, marginTop: 2 },
  historyNote: { ...type.small, color: colors.ink2, marginTop: 4, lineHeight: 17 },
  miniPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  miniPending: { backgroundColor: colors.surface3 },
  miniApproved: { backgroundColor: colors.lime },
  miniRejected: { backgroundColor: colors.dangerDim },
  miniPillText: { ...type.badge, fontWeight: '800' },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.surface2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnOn: { backgroundColor: colors.lime },
  segmentText: { ...type.chip, fontSize: 14.5, color: colors.ink2 },
  segmentTextOn: { color: colors.onLime, fontWeight: '700' },
  docAdd: {
    minHeight: 120,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 14,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
    borderStyle: 'dashed',
  },
  docAddTitle: { ...type.chip, color: colors.ink2, fontWeight: '700' },
  docAddSub: { ...type.small, color: colors.ink4 },
  docPreviewWrap: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  docPreview: { width: '100%', height: 190 },
  docRemove: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14,15,16,0.72)',
  },
  docBtnRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
}));
