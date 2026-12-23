import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LevelBadge } from '@/components/Badges';
import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import {
} from '@/data/seed';
import { dateLabelFromToday, formatPay } from '@/domain/format';
import { REHIRE_TAG, REVIEW_TAGS, reviewDelta } from '@/domain/levels';
import { suggestReplies } from '@/domain/replies';
import type { ChatMessage, ChatRoom, ConfirmCard, Job, ReviewCard } from '@/domain/types';
import { getJob, getRoom, useApp } from '@/store/AppStore';
import { colors, radius, sp, type } from '@/theme/tokens';

export default function RoomScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ roomId: string }>();
  const {
    state,
    mode,
    realtime,
    refreshRoom,
    setActiveRoom,
    markRoomRead,
    sendMessage,
    confirmJob,
    completeJob,
    submitReview,
    notify,
  } = useApp();

  const room = getRoom(state, params.roomId);
  const job = room ? getJob(state, room.jobId) : undefined;

  const [text, setText] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);

  useFocusEffect(
    useCallback(() => {
      if (params.roomId) {
        setActiveRoom(params.roomId);
      }
      return () => setActiveRoom(null);
    }, [params.roomId, setActiveRoom]),
  );

  useEffect(() => {
    if (params.roomId) markRoomRead(params.roomId);
  }, [params.roomId, markRoomRead]);

  // 실서버 모드: 실시간(WebSocket) 연결 중이면 즉시 푸시로 받고,
  // 연결이 없을 때만 4초 폴링으로 폴백한다
  useEffect(() => {
    if (mode !== 'live' || !params.roomId) return;
    refreshRoom(params.roomId);
    if (realtime === 'open') return;
    const timer = setInterval(() => refreshRoom(params.roomId), 4000);
    return () => clearInterval(timer);
  }, [mode, params.roomId, refreshRoom, realtime]);

  // 보고 있는 방에 새 메시지가 쌓이면 바로 읽음 처리
  useEffect(() => {
    if (room && room.unread > 0) markRoomRead(room.id);
  }, [room, markRoomRead]);

  const quickReplies = useMemo(() => (room ? suggestReplies(room) : []), [room]);

  const send = (body?: string) => {
    const value = (body ?? text).trim();
    if (!value || !room) return;
    sendMessage(room.id, value);
    setText('');
  };

  const onComplete = () => {
    if (!room) return;
    const doIt = () => {
      completeJob(room.id);
    };
    if (Platform.OS === 'web') {
      doIt();
      return;
    }
    Alert.alert('작업을 완료할까요?', '완료 처리하면 신뢰도 +1.0° 오르고, 서로 추천 태그를 남길 수 있어요.', [
      { text: '취소', style: 'cancel' },
      { text: '작업 완료', onPress: doIt },
    ]);
  };

  if (!room) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
        <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" />
        <View style={styles.notFound}>
          <Text style={styles.peerName}>채팅방을 찾을 수 없어요</Text>
        </View>
      </View>
    );
  }

  const canReview = room.status === '작업완료' && !room.reviewedByMe;

  return (
    <View style={styles.root}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* 헤더 */}
        <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
          <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" variant="plain" size={40} />
          <View style={styles.headerName}>
            <Text style={styles.peerName} numberOfLines={1}>
              {room.peerName}
            </Text>
            {room.peerLevel ? <LevelBadge level={room.peerLevel} size="sm" /> : null}
            <Ionicons name="thermometer-outline" size={15} color={colors.lime} />
            <Text style={styles.peerTemp}>{room.peerTemp.toFixed(1)}°</Text>
          </View>
        </View>

        {/* 고정 공고 배너 */}
        <View style={styles.banner}>
          <View style={styles.bannerAccent} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              {room.jobTitle}
            </Text>
            <Text style={styles.bannerPay} numberOfLines={1}>
              {room.payLabel}
            </Text>
          </View>
          {room.status === '작업확정' ? (
            <GhostButton label="작업 완료" onPress={onComplete} small icon="checkmark-circle-outline" />
          ) : room.status === '작업완료' ? (
            room.reviewedByMe ? (
              <Text style={styles.reviewDone}>후기 완료</Text>
            ) : (
              <PrimaryButton label="후기 남기기" onPress={() => setReviewOpen(true)} style={styles.bannerPrimary} />
            )
          ) : (
            <PrimaryButton label="작업 확정" onPress={() => setConfirmOpen(true)} style={styles.bannerPrimary} />
          )}
        </View>

        {/* 메시지 */}
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {room.messages.map((m) => (
            <MessageRow key={m.id} message={m} room={room} />
          ))}
        </ScrollView>

        {/* 빠른 문구 */}
        <View style={styles.quickWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow} keyboardShouldPersistTaps="handled">
            {quickReplies.map((q) => (
              <PressableScale key={q} onPress={() => send(q)} style={styles.quickChip} accessibilityRole="button">
                <Text style={styles.quickText}>{q}</Text>
              </PressableScale>
            ))}
          </ScrollView>
        </View>

        {/* 입력 바 */}
        <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="메시지를 입력하세요"
            placeholderTextColor={colors.ink4}
            style={styles.input}
            multiline
            maxLength={500}
            returnKeyType="default"
          />
          <PressableScale
            onPress={() => send()}
            disabled={!text.trim()}
            style={[styles.sendBtn, !text.trim() && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityLabel="메시지 보내기">
            <Ionicons name="arrow-up" size={22} color={colors.onLime} />
          </PressableScale>
        </View>
      </KeyboardAvoidingView>

      {/* 작업 확정 시트 */}
      <RoomConfirmSheet
        visible={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        room={room}
        job={job}
        onSubmit={async (card) => {
          try {
            await confirmJob(room.id, card);
          } catch (err) {
            notify(err instanceof Error ? err.message : '작업 확정을 보내지 못했어요.');
            return;
          }
          if (Platform.OS !== 'web') {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          }
          setConfirmOpen(false);
          notify('작업 확정 카드를 보냈어요 · 양쪽 내 활동에 표시됩니다');
        }}
      />

      {/* 후기 남기기 시트 */}
      <ReviewSheet
        visible={reviewOpen}
        onClose={() => setReviewOpen(false)}
        room={room}
        onSubmit={async (tags, note) => {
          try {
            await submitReview(room.id, tags, note);
          } catch (err) {
            notify(err instanceof Error ? err.message : '후기를 보내지 못했어요.');
            return;
          }
          if (Platform.OS !== 'web') {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          }
          setReviewOpen(false);
          notify('추천 태그를 보냈어요');
        }}
      />
    </View>
  );
}

/* ───────────────────────── 메시지 렌더링 ───────────────────────── */

function MessageRow({ message: m, room }: { message: ChatMessage; room: ChatRoom }) {
  if (m.kind === 'system') {
    return (
      <View style={styles.systemWrap}>
        <Text style={styles.systemText}>{m.text}</Text>
      </View>
    );
  }

  if (m.kind === 'confirm' && m.confirm) {
    const c = m.confirm;
    return (
      <View style={styles.confirmCard}>
        <View style={styles.confirmHead}>
          <Ionicons name="checkmark" size={20} color={colors.lime} />
          <Text style={styles.confirmTitle}>작업 확정</Text>
          <Text style={styles.confirmTime}>{m.time}</Text>
        </View>
        <View style={styles.confirmRow}>
          <Text style={styles.confirmKey}>일정</Text>
          <Text style={styles.confirmVal}>
            {c.dateLabel} {c.timeLabel}
          </Text>
        </View>
        <View style={styles.confirmRow}>
          <Text style={styles.confirmKey}>장소</Text>
          <Text style={styles.confirmVal}>{c.address}</Text>
        </View>
        <View style={styles.confirmRow}>
          <Text style={styles.confirmKey}>조건</Text>
          <Text style={styles.confirmVal}>
            {c.payLabel} ({c.payNote})
          </Text>
        </View>
      </View>
    );
  }

  if (m.kind === 'review' && m.review) {
    return <ReviewBubble review={m.review} peerName={room.peerName} time={m.time} />;
  }

  const mine = m.from === 'me';
  return (
    <View style={[styles.msgRow, mine ? styles.msgRowMe : styles.msgRowThem]}>
      {mine ? <Text style={styles.msgTime}>{m.time}</Text> : null}
      <View style={[styles.bubble, mine ? styles.bubbleMe : styles.bubbleThem]}>
        <Text style={[styles.bubbleText, mine ? styles.bubbleTextMe : styles.bubbleTextThem]}>{m.text}</Text>
      </View>
      {!mine ? <Text style={styles.msgTime}>{m.time}</Text> : null}
    </View>
  );
}

function ReviewBubble({ review, peerName, time }: { review: ReviewCard; peerName: string; time: string }) {
  const mine = review.direction === 'to-them';
  return (
    <View style={[styles.reviewCard, !mine && styles.reviewCardIn]}>
      <View style={styles.reviewHead}>
        <Ionicons name="thumbs-up" size={16} color={colors.lime} />
        <Text style={styles.reviewTitle} numberOfLines={2}>
          {mine ? '내가 남긴 추천 태그' : `${peerName}님이 나에게 남긴 추천 태그`}
        </Text>
        <Text style={styles.reviewDelta}>+{review.delta.toFixed(1)}°</Text>
      </View>
      <View style={styles.reviewTags}>
        {review.tags.map((t) => (
          <View key={t} style={styles.reviewTag}>
            <Text style={styles.reviewTagText}>{t}</Text>
          </View>
        ))}
      </View>
      {review.note ? <Text style={styles.reviewNote}>“{review.note}”</Text> : null}
      <Text style={styles.reviewTime}>{time}</Text>
    </View>
  );
}

/* ───────────────────────── 작업 확정 시트 ───────────────────────── */

function RoomConfirmSheet({
  visible,
  onClose,
  room,
  job,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  room: ChatRoom;
  job?: Job;
  onSubmit: (card: ConfirmCard) => void;
}) {
  const startInDays = job?.startInDays ?? 1;
  const dateOptions = [
    dateLabelFromToday(startInDays),
    dateLabelFromToday(startInDays + 1),
    dateLabelFromToday(startInDays + 2),
  ];
  const defaultTime = job?.timeRange.split('~')[0] || '08:00';
  const timeOptions = Array.from(new Set([defaultTime, '08:00', '08:30', '09:00', '10:00', '13:00']));
  const payLabel = job ? formatPay(job.payType, job.payAmount) : room.payLabel;
  const noteOptions = ['작업일 당일 지급', '작업 완료 후 3일 내 지급'];

  const [dateLabel, setDateLabel] = useState(dateOptions[0]);
  const [timeLabel, setTimeLabel] = useState(defaultTime);
  const [address, setAddress] = useState(
    job ? `${job.site} · ${job.dong} (상세 주소는 확정 후 공유)` : '현장 주소 (확정 후 공유)',
  );
  const [payNote, setPayNote] = useState(noteOptions[job?.payType === '도급' ? 1 : 0]);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="작업 확정하기"
      subtitle={`${room.peerName}님에게 보낼 약속 카드를 만들어요.`}
      footer={
        <PrimaryButton
          label="확정 카드 보내기"
          icon="checkmark"
          onPress={() =>
            onSubmit({
              dateLabel,
              timeLabel,
              address: address.trim() || '현장 주소 (확정 후 공유)',
              payLabel,
              payNote,
            })
          }
        />
      }>
      <Text style={styles.fieldLabel}>일정</Text>
      <View style={styles.chipWrap}>
        {dateOptions.map((d) => (
          <FilterChip key={d} label={d} active={dateLabel === d} onPress={() => setDateLabel(d)} compact />
        ))}
      </View>
      <View style={styles.chipWrap}>
        {timeOptions.map((t) => (
          <FilterChip key={t} label={t} active={timeLabel === t} onPress={() => setTimeLabel(t)} compact />
        ))}
      </View>

      <Text style={styles.fieldLabel}>장소</Text>
      <TextInput
        value={address}
        onChangeText={setAddress}
        style={styles.addressInput}
        placeholder="현장 주소"
        placeholderTextColor={colors.ink4}
      />

      <Text style={styles.fieldLabel}>조건</Text>
      <View style={styles.condBox}>
        <Text style={styles.condPay}>{payLabel}</Text>
        <View style={styles.chipWrap}>
          {noteOptions.map((n) => (
            <FilterChip key={n} label={n} active={payNote === n} onPress={() => setPayNote(n)} compact />
          ))}
        </View>
      </View>
    </BottomSheet>
  );
}

/* ───────────────────────── 후기 남기기 시트 ───────────────────────── */

function ReviewSheet({
  visible,
  onClose,
  room,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  room: ChatRoom;
  onSubmit: (tags: string[], note?: string) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');

  const delta = useMemo(() => reviewDelta(selected), [selected]);
  const hasRehire = selected.includes(REHIRE_TAG);

  const toggle = (t: string) => {
    setSelected((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={`${room.peerName}님에게 후기 남기기`}
      subtitle="탭 한 번으로 추천 태그를 남겨 보세요. 받은 태그는 다음 지원자 카드에 신뢰 자산으로 보여요."
      footer={
        <PrimaryButton
          label={selected.length ? `후기 보내기 (+${delta.toFixed(1)}°)` : '추천 태그를 골라 주세요'}
          disabled={selected.length === 0}
          onPress={() => onSubmit(selected, note.trim() || undefined)}
        />
      }>
      <Text style={styles.fieldLabel}>추천 태그 (여러 개 선택 가능)</Text>
      <View style={styles.reviewChipWrap}>
        {REVIEW_TAGS.map((t) => (
          <FilterChip key={t} label={t} active={selected.includes(t)} onPress={() => toggle(t)} />
        ))}
      </View>

      <View style={styles.deltaBox}>
        <Text style={styles.deltaLabel}>{room.peerName}님의 신뢰도</Text>
        <Text style={styles.deltaValue}>
          {room.peerTemp.toFixed(1)}° → {Math.min(99.9, Math.round((room.peerTemp + delta) * 10) / 10).toFixed(1)}°
        </Text>
      </View>
      <Text style={styles.deltaHint}>
        긍정 태그 0.5°~1.5°{hasRehire ? ' · "다시 부르고 싶어요" 재호출 +2.0° 포함' : ' · "다시 부르고 싶어요"를 고르면 재호출 +2.0°'}
      </Text>

      <Text style={styles.fieldLabel}>한 줄 메모 (선택)</Text>
      <TextInput
        value={note}
        onChangeText={setNote}
        style={styles.addressInput}
        placeholder="예) 간접박스 마감이 아주 깔끔했어요"
        placeholderTextColor={colors.ink4}
        maxLength={60}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 10,
    paddingBottom: 8,
    backgroundColor: colors.bg,
  },
  headerName: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  peerName: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  peerTemp: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    color: colors.ink2,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 8,
    paddingVertical: 10,
    paddingLeft: 0,
    paddingRight: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  bannerAccent: {
    width: 4,
    alignSelf: 'stretch',
    backgroundColor: colors.lime,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  bannerTitle: {
    ...type.sub,
    color: colors.ink2,
    marginLeft: 8,
  },
  bannerPay: {
    ...type.cardTitle,
    color: colors.lime,
    marginLeft: 8,
    marginTop: 1,
  },
  bannerPrimary: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
  },
  reviewDone: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.lime,
    paddingHorizontal: 6,
  },
  messages: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 12,
    gap: 10,
  },
  msgRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  msgRowMe: {
    justifyContent: 'flex-end',
  },
  msgRowThem: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '78%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
  },
  bubbleMe: {
    backgroundColor: colors.lime,
    borderBottomRightRadius: 7,
  },
  bubbleThem: {
    backgroundColor: colors.surface2,
    borderBottomLeftRadius: 7,
  },
  bubbleText: {
    fontSize: 16,
    lineHeight: 23,
  },
  bubbleTextMe: {
    color: colors.onLime,
    fontWeight: '500',
  },
  bubbleTextThem: {
    color: colors.ink,
  },
  msgTime: {
    ...type.small,
    fontSize: 11.5,
    color: colors.ink4,
    marginBottom: 2,
  },
  systemWrap: {
    alignItems: 'center',
    paddingVertical: 2,
  },
  systemText: {
    ...type.small,
    fontSize: 12,
    color: colors.ink2,
    textAlign: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    overflow: 'hidden',
    lineHeight: 17,
  },
  confirmCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.lime,
    backgroundColor: '#0A0B0C',
    padding: 16,
    gap: 8,
  },
  confirmHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  confirmTitle: {
    ...type.cardTitle,
    color: colors.lime,
    flex: 1,
  },
  confirmTime: {
    ...type.small,
    fontSize: 11.5,
    color: colors.ink4,
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 8,
  },
  confirmKey: {
    ...type.sub,
    width: 34,
    color: colors.ink3,
    lineHeight: 22,
  },
  confirmVal: {
    ...type.body,
    flex: 1,
    fontSize: 15.5,
    lineHeight: 22,
    color: colors.ink,
    fontWeight: '600',
  },
  reviewCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.limeLine,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 8,
  },
  reviewCardIn: {
    backgroundColor: colors.bg2,
    borderColor: colors.limeLine,
  },
  reviewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reviewTitle: {
    ...type.chip,
    flex: 1,
    color: colors.ink,
    fontSize: 14.5,
  },
  reviewDelta: {
    ...type.cardTitle,
    color: colors.lime,
    fontSize: 16.5,
  },
  reviewTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  reviewTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.28)',
  },
  reviewTagText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.lime,
  },
  reviewNote: {
    ...type.body,
    fontSize: 14.5,
    color: colors.ink2,
  },
  reviewTime: {
    ...type.small,
    fontSize: 11,
    color: colors.ink4,
    alignSelf: 'flex-end',
  },
  quickWrap: {
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  quickRow: {
    paddingHorizontal: 16,
    gap: 7,
  },
  quickChip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.bg2,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickText: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.ink2,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderRadius: 22,
    backgroundColor: colors.surface2,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    ...type.body,
    color: colors.ink,
    fontSize: 16,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notFound: {
    marginTop: 80,
    alignItems: 'center',
  },
  fieldLabel: {
    ...type.chip,
    color: colors.ink,
    fontSize: 15,
    marginTop: 4,
    marginBottom: -4,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  addressInput: {
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: 14,
    ...type.body,
    color: colors.ink,
    fontSize: 15,
  },
  condBox: {
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  condPay: {
    ...type.cardTitle,
    color: colors.lime,
  },
  reviewChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  deltaBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  deltaLabel: {
    ...type.sub,
    color: colors.ink2,
  },
  deltaValue: {
    ...type.cardTitle,
    color: colors.lime,
    fontSize: 17,
  },
  deltaHint: {
    ...type.small,
    color: colors.ink3,
    marginTop: -6,
  },
});
