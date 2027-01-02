import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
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
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppImage } from '@/components/AppImage';
import { LevelBadge } from '@/components/Badges';
import { BottomSheet } from '@/components/BottomSheet';
import { CircleIconButton, FilterChip, GhostButton, PrimaryButton } from '@/components/Buttons';
import { ChatMediaViewer, type ChatMediaViewerState } from '@/components/ChatMediaViewer';
import { PostActionSheet, type ReportTarget } from '@/components/PostActionSheet';
import { PressableScale } from '@/components/PressableScale';
import { SwipeBack } from '@/components/SwipeBack';
import { useCall } from '@/call/CallProvider';
import {
} from '@/data/seed';
import { dateLabelFromToday, formatPay, splitRoles } from '@/domain/format';
import {
  CHAT_MAX_PHOTOS,
  canSendChatMessage,
  chatVideoProblem,
  formatVideoDuration,
  remainingPhotoSlots,
  uploadProgressLabel,
} from '@/domain/chatMedia';
import { REHIRE_TAG, REVIEW_TAGS, reviewDelta } from '@/domain/levels';
import {
  ROOM_CANCEL_QUICK_REASONS,
  canCancelRoom,
  cancelBannerLabel,
  cancelNoticeText,
  cancelReasonValid,
  isRoomInputLocked,
  roomBannerAction,
} from '@/domain/roomFlow';
import { profileRouteForRoom } from '@/domain/publicProfile';
import { suggestReplies } from '@/domain/replies';
import type { ChatMessage, ChatRoom, ChatVideo, ConfirmCard, Job, PendingChatVideo, ReviewCard, RoomCancelKind } from '@/domain/types';
import { pickChatPhotos, pickChatVideo } from '@/utils/photoPicker';
import { getJob, getRoom, useApp } from '@/store/AppStore';
import { colors, radius, sp, type, themedStyles } from '@/theme/tokens';

const EMPTY_MESSAGES: ChatMessage[] = [];
type FreshKind = 'pop' | 'confirm' | 'none';
type DeliveryState = '전송 중' | '전송됨' | '읽음';
/** 새 말풍선이 아래에서 톡 올라오며 자리 잡는 스프링 */
const ENTER_SPRING = { damping: 14, stiffness: 240, mass: 0.72 };
const DELIVERY_POP = { damping: 11, stiffness: 380, mass: 0.5 };
/** 채팅 입력창 위 퀵 액션 — [현장 도착] · [완료 보고]가 보내는 체크 메시지 */
const ARRIVAL_MESSAGE = '✅ 현장 도착했어요. 지금 작업 시작합니다.';
const COMPLETION_MESSAGE = '✅ 작업 완료했어요. 확인 부탁드려요.';

export default function RoomScreen(
  { embedded = false, embeddedRoomId }: { embedded?: boolean; embeddedRoomId?: string } = {},
) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ roomId: string }>();
  /** 대화방 id — 태블릿 채팅 2단 화면(chats 탭)에서는 오른쪽 판이 embeddedRoomId 로 직접 넘긴다 */
  const roomId = embeddedRoomId ?? params.roomId;
  const {
    state,
    mode,
    realtime,
    refreshRoom,
    setActiveRoom,
    markRoomRead,
    sendMessage,
    confirmJob,
    cancelJob,
    completeJob,
    submitReview,
    notify,
    regulars,
    addRegular,
    removeRegular,
    chatVideoEnabled,
    retryMessage,
    discardMessage,
  } = useApp();

  const room = getRoom(state, roomId);
  const job = room ? getJob(state, room.jobId) : undefined;
  // 앱 내 1:1 음성 통화 — 발신 버튼 · 놓친 벨 따라잡기(실시간 WS 가 끊져 있던 사이)
  const { startCall, syncRoomCall } = useCall();

  const [text, setText] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [demoReadAt, setDemoReadAt] = useState(0);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  // 보내기 전 사진 · 영상 미리보기
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [pendingVideo, setPendingVideo] = useState<PendingChatVideo | null>(null);
  const [picking, setPicking] = useState(false);
  const [mediaViewer, setMediaViewer] = useState<ChatMediaViewerState>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const messages = room?.messages ?? EMPTY_MESSAGES;
  const prevMessagesRef = useRef<ChatMessage[] | null>(null);

  // 새로 생긴 메시지 id → 등장 모션 종류 (첫 진입 때 기존 메시지는 조용히 표시)
  const freshMap = useMemo(() => {
    const map = new Map<string, FreshKind>();
    const prev = prevMessagesRef.current;
    if (prev) {
      const prevIds = new Set(prev.map((m) => m.id));
      const prevTmpTexts = new Set(prev.filter((m) => m.id.startsWith('tmp-')).map((m) => m.text));
      for (const m of messages) {
        if (prevIds.has(m.id)) continue;
        // 낙관적으로 보낸 메시지(tmp-)가 서버 확인본으로 바꿔 달릴 때는 말풍선을 다시 팝하지 않고 상태 표시만 톡 띄운다
        if (m.from === 'me' && !m.id.startsWith('tmp-') && prevTmpTexts.has(m.text)) {
          map.set(m.id, 'confirm');
        } else {
          map.set(m.id, 'pop');
        }
      }
    }
    return map;
  }, [messages]);

  useEffect(() => {
    prevMessagesRef.current = messages;
  }, [messages]);

  // 내가 보낸 마지막 텍스트 메시지 — 이 메시지 옆에만 전송·읽음 상태를 띄운다
  const lastMineText = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.from === 'me' && m.kind === 'text') return m;
    }
    return undefined;
  }, [messages]);

  // 체험(데모) 모드: 보낸 메시지가 잠시 뒤 상대에게 읽힌 것처럼 보여 준다
  useEffect(() => {
    if (mode !== 'demo' || !room) return;
    const mine = [...room.messages].reverse().find((m) => m.from === 'me' && m.kind === 'text');
    if (!mine || mine.id.startsWith('tmp-')) return;
    const timer = setTimeout(() => setDemoReadAt(mine.createdAt), 1100);
    return () => clearTimeout(timer);
  }, [mode, room]);

  const scrollToLatest = useCallback((animated = true) => {
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated }));
  }, []);

  // 새 메시지가 들어오면 부드럽게 맨 아래로 따라간다
  useEffect(() => {
    if (messages.length > 0) scrollToLatest(true);
  }, [messages.length, scrollToLatest]);


  useFocusEffect(
    useCallback(() => {
      if (roomId) {
        setActiveRoom(roomId);
      }
      return () => setActiveRoom(null);
    }, [roomId, setActiveRoom]),
  );

  useEffect(() => {
    if (roomId) markRoomRead(roomId);
  }, [roomId, markRoomRead]);

  // 실서버 모드: 실시간(WebSocket) 연결 중이면 즉시 푸시로 받고,
  // 연결이 없을 때만 4초 폴링으로 폴백한다
  useEffect(() => {
    if (mode !== 'live' || !roomId) return;
    refreshRoom(roomId);
    if (realtime === 'open') return;
    const timer = setInterval(() => refreshRoom(roomId), 4000);
    return () => clearInterval(timer);
  }, [mode, roomId, refreshRoom, realtime]);

  // 통화: 방에 들어오면 걸려 오는 통화가 있는지 한 번 확인한다 (푸시 탭으로 열었거나 WS 가 끊겨 있던 사이 놓친 벨)
  // 실시간 WS 가 없으면 4초마다 다시 확인한다 — 벨이 오면 CallOverlay 가 어느 화면에서든 뜬다
  useEffect(() => {
    if (mode !== 'live' || !roomId) return;
    void syncRoomCall(roomId);
    if (realtime === 'open') return;
    const timer = setInterval(() => {
      void syncRoomCall(roomId);
    }, 4000);
    return () => clearInterval(timer);
  }, [mode, roomId, realtime, syncRoomCall]);

  // 보고 있는 방에 새 메시지가 쌓이면 바로 읽음 처리
  useEffect(() => {
    if (room && room.unread > 0) markRoomRead(room.id);
  }, [room, markRoomRead]);

  const quickReplies = useMemo(() => (room ? suggestReplies(room) : []), [room]);
  const peerReadAt = mode === 'live' ? (room?.peerLastReadAt ?? 0) : demoReadAt;
  const deliveryOf = (m: ChatMessage): DeliveryState => {
    if (m.id.startsWith('tmp-')) return '전송 중';
    return peerReadAt >= m.createdAt ? '읽음' : '전송됨';
  };

  // 취소된 방은 서버가 메시지 전송을 409 로 거절한다 — 입력줄을 잠그고 보내기를 막는다
  const inputLocked = isRoomInputLocked(room);
  const canSend = !inputLocked && canSendChatMessage(text, pendingImages.length, !!pendingVideo, room?.status);

  /** 글만 보내기 — 퀵 답장 · 현장 도착 · 완료 보고 버튼 */
  const sendText = (body: string) => {
    const value = body.trim();
    if (!value || !room || inputLocked) return;
    sendMessage(room.id, value);
  };

  /** 입력줄의 글 + (있으면) 사진 · 영상 미리보기를 한 번에 보낸다 */
  const send = () => {
    if (!room || !canSend) return;
    sendMessage(room.id, text, {
      images: pendingImages.length ? pendingImages : undefined,
      video: pendingVideo ?? undefined,
    });
    setText('');
    setPendingImages([]);
    setPendingVideo(null);
  };

  const showNotice = (title: string, message: string) => {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') window.alert(`${title}\n${message}`);
      return;
    }
    Alert.alert(title, message);
  };

  /** 사진 고르기 — source: 카메라 / 앨범 (권한 거부·용량 초과 안내 포함) */
  const addPhotos = async (source: 'camera' | 'library') => {
    const slots = remainingPhotoSlots(pendingImages.length);
    if (slots <= 0) {
      notify(`사진은 최대 ${CHAT_MAX_PHOTOS}장까지 보낼 수 있어요.`);
      return;
    }
    setPicking(true);
    try {
      const res = await pickChatPhotos(source, slots);
      if (res.denied) {
        showNotice(
          source === 'camera' ? '카메라 권한이 필요해요' : '사진 접근 권한이 필요해요',
          source === 'camera'
            ? '아이폰 설정 > 라임에서 카메라 사용을 허용해 주세요.'
            : '아이폰 설정 > 라임에서 사진 접근을 허용해 주세요.',
        );
        return;
      }
      if (res.photos.length) setPendingImages((prev) => [...prev, ...res.photos].slice(0, CHAT_MAX_PHOTOS));
      if (res.skipped > 0) notify('사진 한 장이 너무 커서 건너뛰었어요.');
    } catch {
      notify('사진을 가져오지 못했어요. 다시 시도해 주세요.');
    } finally {
      setPicking(false);
    }
  };

  /** 영상 고르기 — R2(CHAT_MEDIA)가 켜져 있을 때만 안내한다. 60초 · 30MB 한도 검사 */
  const addVideo = async (source: 'camera' | 'library') => {
    if (!chatVideoEnabled) {
      notify('영상 보내기는 아직 준비 중이에요. 사진으로 보내 주세요.');
      return;
    }
    setPicking(true);
    try {
      const res = await pickChatVideo(source);
      if (res.denied) {
        showNotice(
          source === 'camera' ? '카메라 권한이 필요해요' : '사진 접근 권한이 필요해요',
          source === 'camera'
            ? '아이폰 설정 > 라임에서 카메라 사용을 허용해 주세요.'
            : '아이폰 설정 > 라임에서 사진 접근을 허용해 주세요.',
        );
        return;
      }
      if (res.error) {
        showNotice('영상을 보낼 수 없어요', res.error);
        return;
      }
      if (!res.video) return;
      const problem = chatVideoProblem(res.video);
      if (problem) {
        showNotice('영상을 보낼 수 없어요', problem);
        return;
      }
      setPendingVideo(res.video);
    } catch {
      notify('영상을 가져오지 못했어요. 다시 시도해 주세요.');
    } finally {
      setPicking(false);
    }
  };

  /** 입력줄 왼쪽 첨부 버튼 — 카메라 · 앨범 사진, (영상이 켜지면) 영상 찍기 · 고르기 */
  const openAttachMenu = () => {
    if (room?.status === '작업완료' || inputLocked) return;
    if (Platform.OS === 'web') {
      void addPhotos('library');
      return;
    }
    const buttons: { text: string; onPress?: () => void; style?: 'cancel' | 'destructive' }[] = [
      { text: '사진 찍기', onPress: () => void addPhotos('camera') },
      { text: '앨범에서 사진 고르기', onPress: () => void addPhotos('library') },
    ];
    if (chatVideoEnabled) {
      buttons.push({ text: '영상 찍기 (최대 60초 · 720p 압축)', onPress: () => void addVideo('camera') });
      buttons.push({ text: '앨범에서 영상 고르기 (최대 60초 · 720p 압축)', onPress: () => void addVideo('library') });
    }
    buttons.push({ text: '취소', style: 'cancel' });
    Alert.alert('사진 보내기', '사진은 최대 3장까지 보낼 수 있어요.', buttons, { cancelable: true });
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
    Alert.alert('작업을 완료할까요?', '완료 처리하면 신뢰도 +1.0 오르고, 서로 평판을 남길 수 있어요.', [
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

  /** 자재 편집샵 업체 문의 방 — 작업 흐름(확정·후기·통화·단골)이 없는 1:1 문의 채팅 (2027-01-02 · 0047) */
  const isShopRoom = room.kind === 'shop';
  const canReview = room.status === '작업완료' && !room.reviewedByMe;
  const bannerAction = roomBannerAction(room);
  const cancelled = bannerAction === 'cancelled';
  const regularWorker = regulars.find((r) => r.name === room.peerName);
  /** 공고가 있는 채팅방이면 상단 배너를 눌러 공고 상세로 간다 */
  const canOpenJob = !!room.jobId && !!job;
  const openJob = () => {
    if (canOpenJob) router.push(`/job/${room.jobId}` as never);
  };
  /** 확정 카드의 장소를 들고 현장 노트의 새 현장 시트를 바로 연다 (2026-12-30) */
  const addToSiteNote = (address: string) => {
    const title = job?.title || room.jobTitle;
    router.push(
      {
        pathname: '/site',
        params: { new: '1', title: title.slice(0, 60), address: (address || job?.site || '').slice(0, 120) },
      } as never,
    );
  };

  const body = (
    <View style={styles.root}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* 헤더 */}
        <View style={[styles.header, styles.column, { paddingTop: insets.top + 6 }]}>
          {embedded ? null : (
            <CircleIconButton icon="chevron-back" onPress={() => router.back()} accessibilityLabel="뒤로" variant="plain" size={40} />
          )}
          <View style={styles.headerName}>
            {/* 상대 이름·신뢰도 — 누르면 상대 공개 프로필(/user/:id) */}
            <PressableScale
              onPress={
                profileRouteForRoom(room)
                  ? () => router.push(profileRouteForRoom(room) as never)
                  : undefined
              }
              disabled={!profileRouteForRoom(room)}
              haptic="selection"
              style={styles.peerTap}
              accessibilityRole={profileRouteForRoom(room) ? 'button' : undefined}
              accessibilityLabel={profileRouteForRoom(room) ? `${room.peerName} 프로필 보기` : undefined}>
              <Text style={styles.peerName} numberOfLines={1}>
                {room.peerName}
              </Text>
              {room.peerLevel ? <LevelBadge level={room.peerLevel} size="sm" /> : null}
              {isShopRoom ? (
                <View style={styles.shopChatBadge}>
                  <Text style={styles.shopChatBadgeText}>자재 문의</Text>
                </View>
              ) : (
                <>
                  <Ionicons name="speedometer-outline" size={15} color={colors.limeInk} />
                  <Text style={styles.peerTemp}>{room.peerTemp.toFixed(1)}</Text>
                </>
              )}
              {profileRouteForRoom(room) ? (
                <Ionicons name="chevron-forward" size={15} color={colors.ink4} />
              ) : null}
            </PressableScale>
            {isShopRoom ? null : regularWorker ? (
              <PressableScale
                onPress={() => removeRegular(regularWorker.id)}
                style={styles.regularBtn}
                accessibilityRole="button"
                accessibilityLabel={`${room.peerName} 단골 해제`}>
                <Ionicons name="star" size={18} color={colors.limeInk} />
              </PressableScale>
            ) : (
              <PressableScale
                onPress={() =>
                  addRegular({
                    name: room.peerName,
                    role: splitRoles(job?.role ?? '기공')[0] ?? '기공',
                    process: job?.process ?? '목공',
                    temp: room.peerTemp,
                    note: room.jobTitle,
                  })
                }
                style={styles.regularBtn}
                accessibilityRole="button"
                accessibilityLabel={`${room.peerName} 단골로 찜하기`}>
                <Ionicons name="star-outline" size={18} color={colors.ink3} />
              </PressableScale>
            )}
          </View>
          {isShopRoom ? null : (
            <CircleIconButton
              icon="call-outline"
              onPress={() => {
                void startCall({ id: room.id, peerName: room.peerName });
              }}
              accessibilityLabel={`${room.peerName}님에게 음성 통화`}
              variant="plain"
              size={40}
            />
          )}
          <CircleIconButton
            icon="ellipsis-horizontal"
            onPress={() =>
              setReportTarget({
                id: room.id,
                author: room.peerName,
                userId: room.peerId,
                targetType: 'chat',
                label: room.jobTitle,
              })
            }
            accessibilityLabel="신고 또는 차단"
            variant="plain"
            size={40}
          />
        </View>

        {/* 고정 공고 배너 */}
        <View style={[styles.banner, styles.column]}>
          <View style={styles.bannerAccent} />
          {canOpenJob ? (
            <PressableScale
              onPress={openJob}
              haptic="selection"
              style={{ flex: 1, minWidth: 0 }}
              accessibilityRole="button"
              accessibilityLabel={`${room.jobTitle} 공고 보기`}>
              <Text style={styles.bannerTitle} numberOfLines={1}>
                {room.jobTitle}
              </Text>
              <Text style={styles.bannerPay} numberOfLines={1}>
                {room.payLabel}
              </Text>
            </PressableScale>
          ) : (
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.bannerTitle} numberOfLines={1}>
                {room.jobTitle}
              </Text>
              <Text style={styles.bannerPay} numberOfLines={1}>
                {room.payLabel}
              </Text>
            </View>
          )}
          {bannerAction === 'none' ? null : bannerAction === 'cancelled' ? (
            <Text style={styles.cancelledPill}>{cancelBannerLabel(room.cancelKind)}</Text>
          ) : bannerAction === 'complete' ? (
            <View style={styles.bannerActions}>
              {canCancelRoom(room) ? (
                <GhostButton
                  label="취소·노쇼"
                  onPress={() => setCancelOpen(true)}
                  small
                  style={styles.bannerCancelBtn}
                />
              ) : null}
              <GhostButton label="작업 완료" onPress={onComplete} small icon="checkmark-circle-outline" />
            </View>
          ) : bannerAction === 'reviewed' ? (
            <Text style={styles.reviewDone}>후기 완료</Text>
          ) : bannerAction === 'review' ? (
            <PrimaryButton label="후기 남기기" onPress={() => setReviewOpen(true)} style={styles.bannerPrimary} />
          ) : (
            <PrimaryButton label="작업 확정" onPress={() => setConfirmOpen(true)} style={styles.bannerPrimary} />
          )}
        </View>

        {/* 취소된 작업 안내 — 사유를 보여 주고 다시 '작업 확정' 버튼이 뜨지 않게 한다 */}
        {cancelled ? (
          <View style={[styles.cancelledBar, styles.column]}>
            <Ionicons name="close-circle-outline" size={16} color={colors.ink2} />
            <Text style={styles.cancelledBarText}>{cancelNoticeText(room)}</Text>
          </View>
        ) : null}

        {/* 메시지 */}
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={[styles.messages, styles.column]}
          onContentSizeChange={() => scrollToLatest(true)}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {room.messages.map((m) => (
            <MessageRow
              key={m.id}
              message={m}
              room={room}
              fresh={freshMap.get(m.id) ?? 'none'}
              showStatus={m.id === lastMineText?.id}
              delivery={deliveryOf(m)}
              onAddSite={addToSiteNote}
              onOpenPhoto={(images, index) => setMediaViewer({ kind: 'photos', images, index })}
              onOpenVideo={(video) => setMediaViewer({ kind: 'video', video })}
              onRetry={() => retryMessage(room.id, m.id)}
              onDiscard={() => discardMessage(room.id, m.id)}            />
          ))}
        </ScrollView>

        {/* 빠른 문구 · 현장 도착 / 완료 보고 체크 버튼 (취소된 방은 잠금 · 자재 문의 방은 없음) */}
        {inputLocked || isShopRoom ? null : (
        <View style={[styles.quickWrap, styles.column]}>
          {room.status !== '작업완료' ? (
            <View style={styles.checkRow}>
              <PressableScale
                onPress={() => sendText(ARRIVAL_MESSAGE)}
                style={styles.checkChip}
                accessibilityRole="button"
                accessibilityLabel="현장 도착">
                <Ionicons name="location" size={14} color={colors.onLime} />
                <Text style={styles.checkChipText}>현장 도착</Text>
              </PressableScale>
              <PressableScale
                onPress={() => sendText(COMPLETION_MESSAGE)}
                style={styles.checkChip}
                accessibilityRole="button"
                accessibilityLabel="완료 보고">
                <Ionicons name="checkmark-circle" size={14} color={colors.onLime} />
                <Text style={styles.checkChipText}>완료 보고</Text>
              </PressableScale>
            </View>
          ) : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow} keyboardShouldPersistTaps="handled">
            {quickReplies.map((q) => (
              <PressableScale key={q} onPress={() => sendText(q)} style={styles.quickChip} accessibilityRole="button">
                <Text style={styles.quickText}>{q}</Text>
              </PressableScale>
            ))}
          </ScrollView>
        </View>
        )}

        {/* 보내기 전 사진 · 영상 미리보기 — 빼기 버튼으로 한 장씩 지운다 */}
        {!inputLocked && (pendingImages.length > 0 || pendingVideo) ? (
          <View style={styles.pendingRow}>
            {pendingImages.map((uri, i) => (
              <View key={`${i}-${uri.slice(-16)}`} style={styles.pendingThumbWrap}>
                <AppImage source={uri} tier="thumb" style={styles.pendingThumb} transition={80} />
                <PressableScale
                  onPress={() => setPendingImages((prev) => prev.filter((_, idx) => idx !== i))}
                  style={styles.pendingRemove}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`사진 ${i + 1} 빼기`}>
                  <Ionicons name="close" size={14} color={colors.onLime} />
                </PressableScale>
              </View>
            ))}
            {pendingVideo ? (
              <View style={[styles.pendingThumbWrap, styles.pendingVideoWrap]}>
                <Ionicons name="videocam" size={22} color={colors.ink2} />
                <Text style={styles.pendingVideoText}>{formatVideoDuration(pendingVideo.durationMs)}</Text>
                <PressableScale
                  onPress={() => setPendingVideo(null)}
                  style={styles.pendingRemove}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="영상 빼기">
                  <Ionicons name="close" size={14} color={colors.onLime} />
                </PressableScale>
              </View>
            ) : null}
            <Text style={styles.pendingHint}>
              {pendingImages.length > 0 ? `사진 ${pendingImages.length}/${CHAT_MAX_PHOTOS}` : '영상 1개'}
            </Text>
          </View>
        ) : null}

        {/* 입력 바 — 왼쪽 사진 첨부 버튼 · 보내기 (취소된 방은 잠금 안내로 바꾼다) */}
        {inputLocked ? (
          <View style={[styles.lockedBar, styles.column, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <Ionicons name="lock-closed-outline" size={16} color={colors.ink3} />
            <Text style={styles.lockedBarText}>취소된 작업이에요 · 메시지를 보낼 수 없어요</Text>
          </View>
        ) : (
        <View style={[styles.inputBar, styles.column, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <PressableScale
            onPress={openAttachMenu}
            disabled={picking || room.status === '작업완료'}
            style={[styles.attachBtn, (picking || room.status === '작업완료') && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityLabel="사진 보내기">
            {picking ? (
              <ActivityIndicator size="small" color={colors.limeInk} />
            ) : (
              <Ionicons name="camera-outline" size={25} color={colors.limeInk} />
            )}
          </PressableScale>
          {Platform.OS === 'web' && chatVideoEnabled ? (
            <PressableScale
              onPress={() => void addVideo('library')}
              disabled={picking || room.status === '작업완료'}
              style={[styles.attachBtn, (picking || room.status === '작업완료') && { opacity: 0.4 }]}
              accessibilityRole="button"
              accessibilityLabel="영상 보내기">
              <Ionicons name="videocam-outline" size={25} color={colors.limeInk} />
            </PressableScale>
          ) : null}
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
            onPress={send}
            disabled={!canSend}
            style={[styles.sendBtn, !canSend && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityLabel="메시지 보내기">
            <Ionicons name="arrow-up" size={22} color={colors.onLime} />
          </PressableScale>
        </View>
        )}
      </KeyboardAvoidingView>

      {/* 사진 · 영상 전체 화면 보기 */}
      <ChatMediaViewer state={mediaViewer} onClose={() => setMediaViewer(null)} />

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

      {/* 작업 취소 · 노쇼 신고 시트 */}
      <CancelSheet
        visible={cancelOpen}
        onClose={() => setCancelOpen(false)}
        room={room}
        onSubmit={async (input) => {
          try {
            await cancelJob(room.id, input);
          } catch (err) {
            notify(err instanceof Error ? err.message : '작업 취소를 처리하지 못했어요.');
            return;
          }
          if (Platform.OS !== 'web') {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          }
          setCancelOpen(false);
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
          notify('평판을 보냈어요');
        }}
      />

      {/* 신고 · 차단 시트 */}
      <PostActionSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </View>
  );
  // 태블릿 채팅 2단의 오른쪽 판에서는 스와이프 뒤로가기를 두지 않는다
  return embedded ? body : <SwipeBack>{body}</SwipeBack>;
}

/* ───────────────────────── 메시지 렌더링 ───────────────────────── */

function MessageRow({
  message: m,
  room,
  fresh = 'none',
  showStatus = false,
  delivery = '전송됨',
  onAddSite,
  onOpenPhoto,
  onOpenVideo,
  onRetry,
  onDiscard,}: {
  message: ChatMessage;
  room: ChatRoom;
  fresh?: FreshKind;
  showStatus?: boolean;
  delivery?: DeliveryState;
  onAddSite?: (address: string) => void;
  onOpenPhoto: (images: string[], index: number) => void;
  onOpenVideo: (video: ChatVideo) => void;
  onRetry: () => void;
  onDiscard: () => void;}) {
  // 새 말풍선 등장 모션 — 아래에서 톡 올라오며 0.92 → 1로 팝
  const enter = useSharedValue(fresh === 'none' ? 1 : 0);
  useEffect(() => {
    if (fresh !== 'none') {
      enter.value = withSpring(1, ENTER_SPRING);
    }
  }, [enter, fresh]);
  const popStyle = useAnimatedStyle(() => ({
    opacity: fresh === 'none' ? 1 : Math.min(1, enter.value * 1.6),
    transform: [
      { translateY: interpolate(enter.value, [0, 1], [14, 0]) },
      { scale: interpolate(enter.value, [0, 1], [0.92, 1]) },
    ],
  }));

  if (m.kind === 'system') {
    return (
      <Animated.View style={[styles.systemWrap, popStyle]}>
        <Text style={styles.systemText}>{m.text}</Text>
      </Animated.View>
    );
  }

  if (m.kind === 'confirm' && m.confirm) {
    const c = m.confirm;
    return (
      <Animated.View style={[styles.confirmCard, popStyle]}>
        <View style={styles.confirmHead}>
          <Ionicons name="checkmark" size={20} color={colors.limeInk} />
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
        {onAddSite ? (
          <PressableScale
            onPress={() => onAddSite(c.address)}
            haptic="light"
            style={styles.confirmSiteBtn}
            accessibilityRole="button"
            accessibilityLabel="이 작업을 현장 노트에 추가">
            <Ionicons name="business-outline" size={16} color={colors.limeInk} />
            <Text style={styles.confirmSiteBtnText}>현장 노트에 추가</Text>
          </PressableScale>
        ) : null}
      </Animated.View>
    );
  }

  if (m.kind === 'review' && m.review) {
    return (
      <Animated.View style={popStyle}>
        <ReviewBubble review={m.review} peerName={room.peerName} time={m.time} />
      </Animated.View>
    );
  }

  const mine = m.from === 'me';
  const images = m.images ?? [];
  const video = m.video;
  const hasMedia = images.length > 0 || !!video;
  const failed = m.pending === 'failed';
  return (
    <Animated.View
      testID="msg-row"
      style={[styles.msgRow, mine ? styles.msgRowMe : styles.msgRowThem, popStyle]}>
      {mine ? (
        <View style={styles.metaCol}>
          <Text style={styles.msgTime}>{m.time}</Text>
          {failed ? (
            <View style={styles.failedBox}>
              <Text style={styles.failedText}>전송 실패</Text>
              <PressableScale onPress={onRetry} style={styles.retryBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="다시 보내기">
                <Ionicons name="refresh" size={12} color={colors.danger} />
                <Text style={styles.retryText}>다시 보내기</Text>
              </PressableScale>
              <PressableScale onPress={onDiscard} style={styles.discardBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="실패한 메시지 지우기">
                <Text style={styles.discardText}>지우기</Text>
              </PressableScale>
            </View>
          ) : showStatus ? (
            <DeliveryStatus status={delivery} popOnMount={fresh !== 'none'} />
          ) : null}
        </View>
      ) : null}
      <View style={[styles.bubble, mine ? styles.bubbleMe : styles.bubbleThem, hasMedia && styles.bubbleMedia]}>
        {images.length > 0 ? (
          <ChatPhotoGrid images={images} onOpen={(i) => onOpenPhoto(images, i)} />
        ) : null}
        {video ? (
          <ChatVideoTile
            video={video}
            onOpen={() => onOpenVideo(video)}
            uploading={m.pending === 'uploading'}
            progress={m.uploadRatio ?? 0}
          />
        ) : null}
        {m.text ? (
          <Text
            style={[
              styles.bubbleText,
              mine ? styles.bubbleTextMe : styles.bubbleTextThem,
              hasMedia && styles.bubbleCaption,
            ]}>
            {m.text}
          </Text>
        ) : null}
      </View>
      {!mine ? <Text style={styles.msgTime}>{m.time}</Text> : null}
    </Animated.View>
  );
}

/** 채팅 사진 격자 — 1장은 크게, 2~3장은 작은 네모로 나열. 탭하면 전체 화면 보기 */
function ChatPhotoGrid({ images, onOpen }: { images: string[]; onOpen: (index: number) => void }) {
  const shown = images.slice(0, CHAT_MAX_PHOTOS);
  const size = shown.length === 1 ? 210 : shown.length === 2 ? 130 : 92;
  return (
    <View style={styles.photoGrid}>
      {shown.map((uri, i) => (
        <PressableScale
          key={`${i}-${uri.slice(-16)}`}
          onPress={() => onOpen(i)}
          style={[styles.photoCell, { width: size, height: size }]}
          accessibilityRole="button"
          accessibilityLabel={`사진 ${i + 1} 크게 보기`}>
          <ChatPhoto uri={uri} />
        </PressableScale>
      ))}
    </View>
  );
}

/** 사진 한 장 — 불러오는 동안 스피너 (AppImage · memory-disk 캐시) */
function ChatPhoto({ uri }: { uri: string }) {
  const [loading, setLoading] = useState(true);
  return (
    <View style={styles.photoBg}>
      <AppImage
        source={uri}
        tier="thumb"
        style={styles.photoImg}
        transition={120}
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
      />
      {loading ? (
        <ActivityIndicator size="small" color={colors.ink3} style={StyleSheet.absoluteFill} />
      ) : null}
    </View>
  );
}

/** 영상 말풍선 — 재생 버튼 타일 + 길이 표시, 올리는 중이면 진행률 오버레이 */
function ChatVideoTile({
  video,
  onOpen,
  uploading = false,
  progress = 0,
}: {
  video: ChatVideo;
  onOpen: () => void;
  uploading?: boolean;
  progress?: number;
}) {
  return (
    <PressableScale
      onPress={onOpen}
      disabled={uploading}
      style={styles.videoTile}
      accessibilityRole="button"
      accessibilityLabel={`영상 ${formatVideoDuration(video.durationMs ?? 0)} 보기`}>
      <View style={styles.videoPlay}>
        <Ionicons name="play" size={26} color={colors.onLime} />
      </View>
      <View style={styles.videoDuration}>
        <Text style={styles.videoDurationText}>{formatVideoDuration(video.durationMs ?? 0)}</Text>
      </View>
      {uploading ? (
        <View style={styles.videoOverlay}>
          <ActivityIndicator color={colors.lime} />
          <Text style={styles.videoOverlayText}>{uploadProgressLabel(progress)}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

/** 내 메시지 옆의 전송·읽음 표시 — 상태가 바뀔 때 톡 튀며 바뀐다 */
function DeliveryStatus({ status, popOnMount }: { status: DeliveryState; popOnMount?: boolean }) {
  const pop = useSharedValue(popOnMount ? 0.45 : 1);
  const prevRef = useRef<DeliveryState>(status);

  useEffect(() => {
    if (popOnMount) {
      pop.value = withSpring(1, DELIVERY_POP);
    }
    // 첫 마운트에만 — 이후 변화는 아래 effect 가 처리한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (prevRef.current !== status) {
      prevRef.current = status;
      pop.value = 0.45;
      pop.value = withSpring(1, DELIVERY_POP);
    }
  }, [pop, status]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.value),
    transform: [{ scale: pop.value }],
  }));

  const read = status === '읽음';
  const sending = status === '전송 중';
  return (
    <Animated.View style={[styles.deliveryRow, animStyle]} accessibilityLabel={`메시지 ${status}`}>
      {sending ? (
        <View style={styles.sendingDot} />
      ) : (
        <Ionicons name={read ? 'checkmark-done' : 'checkmark'} size={12} color={read ? colors.limeInk : colors.ink3} />
      )}
      <Text style={[styles.deliveryText, read && styles.deliveryTextRead]}>{status}</Text>
    </Animated.View>
  );
}

function ReviewBubble({ review, peerName, time }: { review: ReviewCard; peerName: string; time: string }) {
  const mine = review.direction === 'to-them';
  return (
    <View style={[styles.reviewCard, !mine && styles.reviewCardIn]}>
      <View style={styles.reviewHead}>
        <Ionicons name="thumbs-up" size={16} color={colors.limeInk} />
        <Text style={styles.reviewTitle} numberOfLines={2}>
          {mine ? '내가 남긴 평판' : `${peerName}님이 나에게 남긴 평판`}
        </Text>
        <Text style={styles.reviewDelta}>+{review.delta.toFixed(1)}</Text>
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
      subtitle="탭 한 번으로 평판을 남겨 보세요."
      footer={
        <PrimaryButton
          label={selected.length ? `후기 보내기 (+${delta.toFixed(1)})` : '평판을 골라 주세요'}
          disabled={selected.length === 0}
          onPress={() => onSubmit(selected, note.trim() || undefined)}
        />
      }>
      <Text style={styles.fieldLabel}>평판 (여러 개 선택 가능)</Text>
      <View style={styles.reviewChipWrap}>
        {REVIEW_TAGS.map((t) => (
          <FilterChip key={t} label={t} active={selected.includes(t)} onPress={() => toggle(t)} />
        ))}
      </View>

      <View style={styles.deltaBox}>
        <Text style={styles.deltaLabel}>{room.peerName}님의 신뢰도</Text>
        <Text style={styles.deltaValue}>
          {room.peerTemp.toFixed(1)} → {Math.min(99.9, Math.round((room.peerTemp + delta) * 10) / 10).toFixed(1)}
        </Text>
      </View>
      <Text style={styles.deltaHint}>
        긍정 평판 0.5~1.5{hasRehire ? ' · "다시 부르고 싶어요" 재호출 +2.0 포함' : ' · "다시 부르고 싶어요"를 고르면 재호출 +2.0'}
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

/* ───────────────────────── 작업 취소 · 노쇼 신고 시트 ───────────────────────── */

function CancelSheet({
  visible,
  onClose,
  room,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  room: ChatRoom;
  onSubmit: (input: { kind: RoomCancelKind; reason: string }) => Promise<void>;
}) {
  const [kind, setKind] = useState<RoomCancelKind>('cancel');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) {
      setKind('cancel');
      setReason('');
      setBusy(false);
    }
  }, [visible]);

  const valid = cancelReasonValid(reason);
  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onSubmit({ kind, reason: reason.trim() });
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="작업 취소 · 노쇼 신고"
      subtitle={`${room.peerName}님과 확정한 작업이에요.`}
      footer={
        <PrimaryButton
          label={busy ? '처리 중…' : kind === 'noshow' ? '노쇼 신고 접수' : '작업 확정 취소'}
          icon={kind === 'noshow' ? 'warning-outline' : 'close-circle-outline'}
          disabled={!valid || busy}
          onPress={() => void submit()}
        />
      }>
      <Text style={styles.fieldLabel}>어떻게 할까요?</Text>
      <View style={styles.chipWrap}>
        <FilterChip label="작업 취소" active={kind === 'cancel'} onPress={() => setKind('cancel')} compact />
        <FilterChip label="상대 노쇼 신고" active={kind === 'noshow'} onPress={() => setKind('noshow')} compact />
      </View>
      <Text style={styles.cancelHint}>
        {kind === 'noshow'
          ? '노쇼 신고는 운영진이 확인한 뒤 처리돼요. 허위 신고는 제재될 수 있어요.'
          : '취소하면 공고가 다시 모집중으로 바뀌고 상대에게 알림이 가요.'}
      </Text>

      <Text style={styles.fieldLabel}>사유</Text>
      <View style={styles.chipWrap}>
        {ROOM_CANCEL_QUICK_REASONS[kind].map((q) => (
          <FilterChip key={q} label={q} active={reason === q} onPress={() => setReason(q)} compact />
        ))}
      </View>
      <TextInput
        value={reason}
        onChangeText={setReason}
        style={styles.addressInput}
        placeholder={kind === 'noshow' ? '어떤 상황이었는지 적어 주세요 (2자 이상)' : '취소 사유를 적어 주세요 (2자 이상)'}
        placeholderTextColor={colors.ink4}
        multiline
        maxLength={300}
      />
    </BottomSheet>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  /** 넓은 화면에서 대화 단이 화면 끝까지 늘지 않게 가운데 최대 760 (휴대폰 폭에서는 변화 없음) */
  column: { width: '100%', maxWidth: 760, alignSelf: 'center' },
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
  peerTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    minWidth: 0,
  },
  shopChatBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
  },
  shopChatBadgeText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.limeInk },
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
    borderColor: colors.cardBorder,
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
    color: colors.limeInk,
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
    color: colors.limeInk,
    paddingHorizontal: 6,
  },
  bannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bannerCancelBtn: {
    paddingHorizontal: 10,
    minHeight: 36,
  },
  cancelledPill: {
    ...type.chip,
    fontSize: 13,
    color: colors.ink3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    overflow: 'hidden',
  },
  cancelledBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  cancelledBarText: {
    ...type.small,
    flex: 1,
    color: colors.ink2,
    lineHeight: 18,
  },
  cancelHint: {
    ...type.small,
    color: colors.ink3,
    marginTop: sp.sm,
    lineHeight: 18,
  },
  lockedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 14,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  lockedBarText: {
    ...type.small,
    color: colors.ink3,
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
  metaCol: {
    alignItems: 'flex-end',
    gap: 2,
  },
  deliveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  deliveryText: {
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '600',
    color: colors.ink4,
  },
  deliveryTextRead: {
    color: colors.limeInk,
    fontWeight: '700',
  },
  sendingDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.ink3,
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
    borderColor: colors.cardBorder,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    overflow: 'hidden',
    lineHeight: 17,
  },
  confirmCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.cardAccent,
    backgroundColor: colors.boxBg,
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
    color: colors.limeInk,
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
  confirmSiteBtn: {
    marginTop: 4,
    minHeight: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  confirmSiteBtnText: {
    ...type.bodyBold,
    fontSize: 14.5,
    color: colors.limeInk,
  },
  reviewCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 8,
  },
  reviewCardIn: {
    backgroundColor: colors.inset,
    borderColor: colors.cardAccent,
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
    color: colors.limeInk,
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
    borderColor: colors.cardAccent,
  },
  reviewTagText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.limeInk,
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
  regularBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  quickWrap: {
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    gap: 7,
  },
  checkRow: {
    flexDirection: 'row',
    gap: 7,
    paddingHorizontal: 16,
  },
  checkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.lime,
    justifyContent: 'center',
  },
  checkChipText: {
    ...type.chip,
    fontSize: 13.5,
    color: colors.onLime,
    fontWeight: '800',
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
    borderColor: colors.cardBorder2,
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
  attachBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
  },
  /* ── 사진 · 영상 미리보기 (입력줄 위) ── */
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: colors.bg,
  },
  pendingThumbWrap: {
    width: 64,
    height: 64,
    borderRadius: 14,
    overflow: 'visible',
  },
  pendingThumb: {
    width: 64,
    height: 64,
    borderRadius: 14,
    backgroundColor: colors.surface3,
  },
  pendingVideoWrap: {
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: 14,
  },
  pendingVideoText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.ink2,
  },
  pendingRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingHint: {
    ...type.small,
    fontSize: 12.5,
    color: colors.ink3,
    marginLeft: 4,
  },
  /* ── 말풍선 안의 사진 · 영상 ── */
  bubbleMedia: {
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 6,
  },
  bubbleCaption: {
    paddingHorizontal: 8,
    paddingBottom: 4,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  photoCell: {
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.surface3,
  },
  photoBg: {
    flex: 1,
    backgroundColor: colors.surface3,
  },
  photoImg: {
    width: '100%',
    height: '100%',
  },
  videoTile: {
    width: 216,
    height: 136,
    borderRadius: 14,
    backgroundColor: '#101214',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  videoPlay: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoDuration: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },
  videoDurationText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  videoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  videoOverlayText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  /* ── 전송 실패 · 다시 보내기 ── */
  failedBox: {
    alignItems: 'flex-end',
    gap: 2,
  },
  failedText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '700',
    color: colors.danger,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: 28,
    paddingHorizontal: 4,
  },
  retryText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    color: colors.danger,
  },
  discardBtn: {
    minHeight: 26,
    paddingHorizontal: 4,
    justifyContent: 'center',
  },
  discardText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.ink3,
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
    borderColor: colors.cardBorder,
  },
  condPay: {
    ...type.cardTitle,
    color: colors.limeInk,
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
    borderColor: colors.cardBorder,
  },
  deltaLabel: {
    ...type.sub,
    color: colors.ink2,
  },
  deltaValue: {
    ...type.cardTitle,
    color: colors.limeInk,
    fontSize: 17,
  },
  deltaHint: {
    ...type.small,
    color: colors.ink3,
    marginTop: -6,
  },
}));
