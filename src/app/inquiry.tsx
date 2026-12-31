import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiClientError, apiCreateInquiry, apiMyInquiries, getStoredToken } from '@/api/client';
import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { LoginSheet } from '@/components/LoginSheet';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import {
  INQUIRY_BODY_MAX,
  INQUIRY_CATEGORIES,
  INQUIRY_CONTACT_MAX,
  INQUIRY_EMPTY_TEXT,
  INQUIRY_TITLE_MAX,
  checkInquiryDraft,
  countWaitingInquiries,
  hasInquiryReply,
  inquiryDateTime,
  isWaitingInquiry,
  normalizeInquiryItem,
  sortInquiries,
  type InquiryCategory,
  type InquiryItem,
} from '@/domain/inquiry';
import { useApp } from '@/store/AppStore';
import { colors, radius, sp, type, themedStyles } from '@/theme/tokens';

type Tab = 'write' | 'history';

/**
 * 마이 → 1:1 문의하기 (/inquiry · 2026-12-30 · JS/OTA)
 *
 *  · 문의하기 탭: 유형 칩 4종(계정/로그인 · 공고/지원 · 오류/버그 · 제안/기타) → 제목 → 내용 → (선택) 연락처 메모 → 문의 보내기
 *      → POST /api/inquiries (로그인한 사용자)
 *  · 내 문의 내역 탭: GET /api/inquiries/mine — 답변 대기 / 답변 완료 / 종료 배지 + 운영팀 답변 카드
 *  · 운영 콘솔(/ops-k9m2) '1:1 문의함' 에서 답변을 저장하면 notices・푸시(type: inquiry) → 이 화면(/inquiry)으로 열린다.
 *  · 실서버 로그인 전(체험 모드)에는 로그인 안내 카드만 보여 준다 — 문의는 로그인한 사람만 남길 수 있다.
 */
export default function InquiryScreen() {
  const router = useRouter();
  const { notify } = useApp();

  const [tab, setTab] = useState<Tab>('write');
  const [inquiries, setInquiries] = useState<InquiryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  const [category, setCategory] = useState<InquiryCategory>('계정/로그인');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [contactNote, setContactNote] = useState('');
  const [sending, setSending] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setNeedLogin(true);
      setLoading(false);
      setInquiries([]);
      setErrorText(null);
      return;
    }
    setLoading(true);
    try {
      const res = await apiMyInquiries(token);
      setInquiries(sortInquiries((res.inquiries ?? []).map(normalizeInquiryItem)));
      setErrorText(null);
      setNeedLogin(false);
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setNeedLogin(true);
        setInquiries([]);
        setErrorText(null);
      } else {
        setErrorText(err instanceof ApiClientError ? err.message : '내 문의 내역을 불러오지 못했어요.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const waiting = useMemo(() => countWaitingInquiries(inquiries), [inquiries]);
  const replyCount = useMemo(() => inquiries.filter((i) => hasInquiryReply(i) && !isWaitingInquiry(i)).length, [inquiries]);

  const goBack = () => {
    try {
      router.back();
    } catch {
      router.replace('/(tabs)/my' as never);
    }
  };

  const submit = async () => {
    const check = checkInquiryDraft({ category, title, body, contactNote });
    if (!check.ok) {
      setFieldError(check.message);
      notify(check.message);
      return;
    }
    const token = getStoredToken();
    if (!token) {
      setNeedLogin(true);
      setLoginOpen(true);
      return;
    }
    setSending(true);
    setFieldError(null);
    try {
      await apiCreateInquiry(token, {
        category: check.value.category,
        title: check.value.title,
        body: check.value.body,
        ...(check.value.contactNote ? { contactNote: check.value.contactNote } : {}),
      });
      setCategory('계정/로그인');
      setTitle('');
      setBody('');
      setContactNote('');
      notify('문의를 보냈어요. 답변이 오면 알림으로 알려 드릴게요.');
      setTab('history');
      await load();
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setNeedLogin(true);
        setLoginOpen(true);
      } else {
        const message = err instanceof ApiClientError ? err.message : '문의를 보내지 못했어요. 잠시 후 다시 시도해 주세요.';
        setFieldError(message);
        notify(message);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <SwipeBack>
      <View style={styles.root}>
        <SafeAreaView edges={['top']} style={styles.safe}>
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              <View style={styles.headRow}>
                <CircleIconButton icon="chevron-back" onPress={goBack} accessibilityLabel="뒤로" size={40} />
                <View style={styles.flex}>
                  <Text style={styles.title}>1:1 문의</Text>
                  <Text style={styles.subTitle} numberOfLines={1}>
                    라임 운영팀에 직접 묻고 답변을 받아요
                  </Text>
                </View>
              </View>

              {/* 탭 — 문의하기 / 내 문의 내역 */}
              <View style={styles.tabRow}>
                <PressableScale
                  onPress={() => setTab('write')}
                  haptic="selection"
                  accessibilityRole="button"
                  accessibilityState={{ selected: tab === 'write' }}
                  accessibilityLabel="문의하기"
                  style={[styles.tabBtn, tab === 'write' && styles.tabBtnOn]}>
                  <Ionicons name="create-outline" size={18} color={tab === 'write' ? colors.onLime : colors.ink2} />
                  <Text style={[styles.tabText, tab === 'write' && styles.tabTextOn]}>문의하기</Text>
                </PressableScale>
                <PressableScale
                  onPress={() => {
                    setTab('history');
                    void load();
                  }}
                  haptic="selection"
                  accessibilityRole="button"
                  accessibilityState={{ selected: tab === 'history' }}
                  accessibilityLabel="내 문의 내역"
                  style={[styles.tabBtn, tab === 'history' && styles.tabBtnOn]}>
                  <Ionicons name="mail-open-outline" size={18} color={tab === 'history' ? colors.onLime : colors.ink2} />
                  <Text style={[styles.tabText, tab === 'history' && styles.tabTextOn]}>내 문의 내역</Text>
                  {waiting > 0 ? (
                    <View style={[styles.tabBadge, tab === 'history' && styles.tabBadgeOn]}>
                      <Text style={[styles.tabBadgeText, tab === 'history' && styles.tabBadgeTextOn]}>{waiting}</Text>
                    </View>
                  ) : null}
                </PressableScale>
              </View>

              {needLogin ? (
                <View style={styles.loginCard}>
                  <Ionicons name="lock-closed-outline" size={34} color={colors.limeInk} />
                  <Text style={styles.loginTitle}>로그인하면 1:1 문의를 남길 수 있어요</Text>
                  <Text style={styles.loginSub}>휴대폰 번호로 로그인하면 문의 내역과 운영팀 답변을 여기서 바로 확인할 수 있어요.</Text>
                  <PrimaryButton
                    label="로그인 · 가입하기"
                    icon="phone-portrait-outline"
                    onPress={() => setLoginOpen(true)}
                    style={styles.loginBtn}
                  />
                </View>
              ) : tab === 'write' ? (
                <>
                  {replyCount > 0 ? (
                    <PressableScale
                      onPress={() => {
                        setTab('history');
                        void load();
                      }}
                      haptic="light"
                      accessibilityRole="button"
                      accessibilityLabel="운영팀 답변이 도착했어요. 내 문의 내역 보기"
                      style={styles.replyBanner}>
                      <Ionicons name="notifications-outline" size={20} color={colors.limeInk} />
                      <Text style={styles.replyBannerText}>운영팀 답변이 도착했어요 · 눌러서 확인하기</Text>
                      <Ionicons name="chevron-forward" size={18} color={colors.limeInk} />
                    </PressableScale>
                  ) : null}

                  <Text style={styles.sectionTitle}>어떤 문의인가요?</Text>
                  <View style={styles.card}>
                    <Text style={styles.fieldLabel}>유형</Text>
                    <View style={styles.chipWrap}>
                      {INQUIRY_CATEGORIES.map((c) => (
                        <FilterChip key={c} label={c} active={category === c} onPress={() => setCategory(c)} compact />
                      ))}
                    </View>

                    <Text style={styles.fieldLabel}>제목</Text>
                    <TextInput
                      value={title}
                      onChangeText={(v) => {
                        setTitle(v);
                        if (fieldError) setFieldError(null);
                      }}
                      placeholder="예: 3D 스캔 도중 앱이 꺼져요"
                      placeholderTextColor={colors.ink4}
                      style={styles.input}
                      maxLength={INQUIRY_TITLE_MAX}
                      returnKeyType="next"
                    />
                    <Text style={styles.counter}>
                      {title.trim().length} / {INQUIRY_TITLE_MAX}
                    </Text>

                    <Text style={styles.fieldLabel}>내용</Text>
                    <TextInput
                      value={body}
                      onChangeText={(v) => {
                        setBody(v);
                        if (fieldError) setFieldError(null);
                      }}
                      placeholder="언제 · 어디서 · 어떤 일이 있었는지 적어 주세요. 화면 이름이나 오류 문구가 있으면 더 빨리 도와드릴 수 있어요."
                      placeholderTextColor={colors.ink4}
                      style={[styles.input, styles.textarea]}
                      multiline
                      maxLength={INQUIRY_BODY_MAX}
                      textAlignVertical="top"
                    />
                    <Text style={styles.counter}>
                      {body.trim().length} / {INQUIRY_BODY_MAX}
                    </Text>

                    <Text style={styles.fieldLabel}>연락처 메모 (선택)</Text>
                    <TextInput
                      value={contactNote}
                      onChangeText={setContactNote}
                      placeholder="예: 평일 오후 6시 이후에 전화가 편해요"
                      placeholderTextColor={colors.ink4}
                      style={styles.input}
                      maxLength={INQUIRY_CONTACT_MAX}
                    />

                    {fieldError ? (
                      <View style={styles.errorBox}>
                        <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                        <Text style={styles.errorText}>{fieldError}</Text>
                      </View>
                    ) : null}

                    <Text style={styles.helper}>
                      보낸 문의는 라임 운영팀이 확인하고 답변해요. 답변이 달리면 앱 알림과 푸시로 알려 드려요.
                    </Text>
                    <PrimaryButton
                      label={sending ? '보내는 중…' : '문의 보내기'}
                      icon="paper-plane-outline"
                      onPress={() => void submit()}
                      disabled={sending}
                      style={{ marginTop: sp.sm }}
                    />
                  </View>
                </>
              ) : (
                <>
                  <Text style={styles.sectionTitle}>
                    내 문의 내역{inquiries.length > 0 ? ` ${inquiries.length}건` : ''}
                  </Text>

                  {loading && inquiries.length === 0 ? (
                    <View style={styles.loadingWrap}>
                      <ActivityIndicator color={colors.limeInk} />
                      <Text style={styles.loadingText}>내 문의 내역을 불러오는 중…</Text>
                    </View>
                  ) : null}

                  {errorText ? (
                    <View style={styles.errorCard}>
                      <Text style={styles.errorText}>{errorText}</Text>
                      <PressableScale onPress={() => void load()} haptic="light" style={styles.retryBtn} accessibilityRole="button" accessibilityLabel="다시 불러오기">
                        <Text style={styles.retryText}>다시 불러오기</Text>
                      </PressableScale>
                    </View>
                  ) : null}

                  {!loading && !errorText && inquiries.length === 0 ? (
                    <View style={styles.empty}>
                      <Ionicons name="chatbubble-ellipses-outline" size={30} color={colors.ink3} />
                      <Text style={styles.emptyText}>{INQUIRY_EMPTY_TEXT}</Text>
                      <PrimaryButton
                        label="문의하러 가기"
                        icon="create-outline"
                        onPress={() => setTab('write')}
                        style={{ alignSelf: 'stretch', marginTop: sp.sm }}
                      />
                    </View>
                  ) : null}

                  {inquiries.map((q) => (
                    <InquiryCard key={q.id} item={q} />
                  ))}
                </>
              )}
            </ScrollView>
          </KeyboardAvoidingView>

          <LoginSheet
            visible={loginOpen}
            onClose={() => setLoginOpen(false)}
            onDone={() => {
              setLoginOpen(false);
              void load();
            }}
          />
        </SafeAreaView>
      </View>
    </SwipeBack>
  );
}

function InquiryCard({ item }: { item: InquiryItem }) {
  const waiting = isWaitingInquiry(item);
  const replied = hasInquiryReply(item);
  return (
    <View style={styles.card} testID={`inquiry-card-${item.id}`}>
      <View style={styles.itemHead}>
        <View style={styles.itemHeadLeft}>
          <Text style={styles.itemCategory}>{item.category}</Text>
          <Text style={styles.itemTitle}>{item.title}</Text>
        </View>
        <View style={[styles.statusPill, replied ? styles.statusDone : waiting ? styles.statusWait : styles.statusClosed]}>
          {replied ? (
            <Ionicons name="checkmark-circle" size={13} color={colors.limeInk} />
          ) : waiting ? (
            <Ionicons name="time-outline" size={13} color={colors.ink2} />
          ) : (
            <Ionicons name="archive-outline" size={13} color={colors.ink3} />
          )}
          <Text style={[styles.statusText, replied ? null : waiting ? styles.statusTextWait : styles.statusTextClosed]}>
            {replied ? '답변 완료' : waiting ? '답변 대기' : item.statusLabel || '종료'}
          </Text>
        </View>
      </View>

      <Text style={styles.itemBody}>{item.body}</Text>
      <Text style={styles.itemMeta}>보낸 때 {inquiryDateTime(item.createdAt)}</Text>

      {replied ? (
        <View style={styles.replyBox}>
          <View style={styles.replyHead}>
            <View style={styles.replyDot}>
              <Text style={styles.replyDotText}>秀</Text>
            </View>
            <Text style={styles.replyWho}>라임 운영팀 답변</Text>
            <Text style={styles.replyWhen}>{inquiryDateTime(item.repliedAt ?? item.updatedAt)}</Text>
          </View>
          <Text style={styles.replyText}>{item.adminReply}</Text>
        </View>
      ) : waiting ? (
        <View style={styles.waitBox}>
          <Ionicons name="ellipsis-horizontal-circle-outline" size={17} color={colors.ink3} />
          <Text style={styles.waitText}>아직 답변 전이에요. 운영팀이 확인하면 알림으로 알려 드려요.</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    safe: { flex: 1 },
    flex: { flex: 1 },
    content: { paddingHorizontal: sp.lg, paddingTop: sp.sm, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm, marginBottom: sp.md },
    title: { ...type.screenTitle },
    subTitle: { ...type.sub, color: colors.ink3, marginTop: 2 },

    tabRow: { flexDirection: 'row', gap: sp.sm, marginBottom: sp.lg },
    tabBtn: {
      flex: 1,
      minHeight: 50,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      backgroundColor: colors.surface2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 10,
    },
    tabBtnOn: { backgroundColor: colors.lime, borderColor: 'transparent' },
    tabText: { ...type.bodyBold, fontSize: 15 },
    tabTextOn: { color: colors.onLime },
    tabBadge: { minWidth: 22, paddingHorizontal: 6, borderRadius: radius.pill, backgroundColor: colors.limeDim, alignItems: 'center' },
    tabBadgeOn: { backgroundColor: colors.onLime },
    tabBadgeText: { ...type.small, fontWeight: '800', color: colors.limeInk, lineHeight: 20 },
    tabBadgeTextOn: { color: colors.lime },

    loginCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: radius.lg,
      padding: sp.xl,
      alignItems: 'center',
      gap: 8,
    },
    loginTitle: { ...type.cardTitle, textAlign: 'center' },
    loginSub: { ...type.body, fontSize: 15, color: colors.ink3, textAlign: 'center' },
    loginBtn: { alignSelf: 'stretch', marginTop: sp.sm },

    replyBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 48,
      paddingHorizontal: sp.md,
      paddingVertical: 10,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      backgroundColor: colors.limeDim,
      marginBottom: sp.md,
    },
    replyBannerText: { ...type.bodyBold, fontSize: 15, color: colors.limeInk, flex: 1 },

    sectionTitle: { ...type.cardTitle, fontSize: 17, marginBottom: sp.sm, marginTop: sp.xs },
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: radius.lg,
      padding: sp.lg,
      marginBottom: sp.md,
      gap: 6,
    },
    fieldLabel: { ...type.chip, color: colors.ink2, marginBottom: 6, marginTop: 4 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: sp.sm },
    input: {
      minHeight: 50,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.line2,
      backgroundColor: colors.surface2,
      paddingHorizontal: sp.md,
      fontSize: 16,
      lineHeight: 22,
      color: colors.ink,
    },
    textarea: { minHeight: 140, paddingTop: sp.md, paddingBottom: sp.md },
    counter: { ...type.small, color: colors.ink4, alignSelf: 'flex-end', marginBottom: 2 },
    helper: { ...type.small, color: colors.ink3, lineHeight: 18, marginTop: 4 },

    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: radius.md,
      backgroundColor: colors.dangerDim,
      paddingHorizontal: sp.md,
      paddingVertical: 10,
      marginTop: 4,
    },
    errorText: { ...type.body, fontSize: 14, color: colors.danger, flex: 1 },
    errorCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: radius.lg,
      padding: sp.lg,
      gap: 10,
      marginBottom: sp.md,
    },
    retryBtn: {
      alignSelf: 'flex-start',
      minHeight: 38,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    retryText: { ...type.chip, color: colors.ink },

    loadingWrap: { alignItems: 'center', paddingVertical: 24, gap: 8 },
    loadingText: { ...type.sub, color: colors.ink3 },
    empty: {
      paddingVertical: 22,
      paddingHorizontal: sp.lg,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.cardBorder2,
      backgroundColor: colors.boxBg,
      alignItems: 'center',
      gap: 8,
    },
    emptyText: { ...type.body, fontSize: 15, color: colors.ink3, textAlign: 'center', lineHeight: 22 },

    itemHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
    itemHeadLeft: { flex: 1, minWidth: 0 },
    itemCategory: { ...type.small, color: colors.limeInk, fontWeight: '800' },
    itemTitle: { ...type.cardTitle, fontSize: 17, marginTop: 2 },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radius.pill,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderWidth: 1,
    },
    statusWait: { backgroundColor: colors.surface2, borderColor: colors.cardBorder2 },
    statusDone: { backgroundColor: colors.limeDim, borderColor: colors.cardAccent },
    statusClosed: { backgroundColor: colors.surface2, borderColor: colors.cardBorder2 },
    statusText: { fontSize: 12.5, lineHeight: 17, fontWeight: '800', color: colors.limeInk },
    statusTextWait: { color: colors.ink2 },
    statusTextClosed: { color: colors.ink3 },
    itemBody: { ...type.body, fontSize: 15, color: colors.ink2, marginTop: 4 },
    itemMeta: { ...type.small, color: colors.ink4, marginTop: 2 },

    replyBox: {
      marginTop: 10,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      backgroundColor: colors.limeDim,
      padding: sp.md,
      gap: 6,
    },
    replyHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    replyDot: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    replyDotText: { fontSize: 11, fontWeight: '900', color: colors.onLime },
    replyWho: { ...type.chip, fontSize: 13.5, color: colors.limeInk, flex: 1 },
    replyWhen: { ...type.small, color: colors.ink3 },
    replyText: { ...type.body, fontSize: 15.5, lineHeight: 23, color: colors.ink },

    waitBox: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
    waitText: { ...type.small, color: colors.ink3, flex: 1, lineHeight: 17 },
  }),
);
