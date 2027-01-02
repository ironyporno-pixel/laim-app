import React, { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import RoomScreen from '@/app/room/[roomId]';
import { AuroraBackground } from '@/components/AuroraBackground';
import { Avatar } from '@/components/Avatar';
import { BrandFoot } from '@/components/BrandFoot';
import { PressableScale } from '@/components/PressableScale';
import { TabTopHeader, tabTopHeaderContentPadTop } from '@/components/TabTopHeader';
import { clockLabel } from '@/domain/format';
import { tabFabScrollPaddingBottom } from '@/domain/plusMenuLayout';
import { reportDockScroll } from '@/store/DockScrollStore';
import { useLayout } from '@/hooks/useLayout';
import type { ChatRoom } from '@/domain/types';
import { sortedRooms, useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles, useThemeVersion } from '@/theme/tokens';

function roomTimeLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return clockLabel(d);
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return '어제';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function previewOf(room: ChatRoom): string {
  const last = room.messages[room.messages.length - 1];
  if (!last) return '아직 메시지가 없어요';
  if (last.kind === 'confirm') return '✓ 작업 확정 카드';
  if (last.kind === 'review') {
    return last.review?.direction === 'to-me' ? '상대가 평판을 남겼어요' : '평판을 남겼어요';
  }
  if (last.kind === 'system') return last.text;
  return `${last.from === 'me' ? '나: ' : ''}${last.text.replace(/\n/g, ' ')}`;
}

export default function ChatsScreen() {
  // 화면 루트가 스킨 변경을 구독한다 — 채팅 목록·헤더·도크가 실시간 스킨 전환을 바로 따라간다
  useThemeVersion();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const { state, mode, realtime, refresh } = useApp();
  const rooms = useMemo(() => sortedRooms(state), [state]);
  /** 태블릿(레일 내비 ≥900): 왼쪽 대화 목록 + 오른쪽 대화 판 2단 */
  const twoPane = layout.rail;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const activeId = selectedId && rooms.some((r) => r.id === selectedId) ? selectedId : (rooms[0]?.id ?? null);

  // 실서버 모드: 실시간(WebSocket) 연결 중이면 푸시로 즉시 갱신,
  // 연결이 없을 때만 8초 폴링으로 폴백한다
  useFocusEffect(
    useCallback(() => {
      if (mode !== 'live') return;
      refresh();
      if (realtime === 'open') return;
      const timer = setInterval(() => refresh(), 8000);
      return () => clearInterval(timer);
    }, [mode, refresh, realtime]),
  );

  return (
    <View
      style={[
        styles.root,
        layout.navWidth > 0 && { paddingLeft: layout.navWidth },
        twoPane && styles.rootRow,
      ]}>
      <AuroraBackground />
      <View style={twoPane ? styles.listPane : styles.paneFlex}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              width: '100%',
              maxWidth: twoPane ? undefined : layout.tablet ? 760 : layout.gridMax,
              alignSelf: 'center',
              paddingHorizontal: layout.gutter,
              paddingTop: tabTopHeaderContentPadTop(10),
              paddingBottom: tabFabScrollPaddingBottom(insets.bottom),
            },
          ]}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(e) => reportDockScroll(e.nativeEvent.contentOffset.y)}>
          {rooms.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="chatbubble-ellipses-outline" size={32} color={colors.ink4} />
              <Text style={styles.emptyTitle}>아직 채팅방이 없어요</Text>
              <Text style={styles.emptyText}>
                공고에 지원하거나 지원자에게 [채팅하기]를 누르면 여기에 채팅방이 생겨요.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {rooms.map((room) => (
                <PressableScale
                  key={room.id}
                  onPress={() => (twoPane ? setSelectedId(room.id) : router.push(`/room/${room.id}`))}
                  style={[styles.row, twoPane && activeId === room.id && styles.rowActive]}
                  pressedScale={0.985}
                  accessibilityRole="button"
                  accessibilityLabel={`${room.peerName}님과의 채팅방`}>
                  <Avatar initial={room.peerInitial} size={52} highlight={room.unread > 0} uri={room.peerPhoto} />
                  <View style={styles.body}>
                    <Text style={styles.name} numberOfLines={1}>
                      {room.peerName}
                    </Text>
                    <Text
                      style={[styles.preview, room.unread > 0 && styles.previewUnread]}
                      numberOfLines={1}>
                      {previewOf(room)}
                    </Text>
                  </View>
                  <View style={styles.right}>
                    <Text style={[styles.time, room.unread > 0 && styles.timeUnread]}>
                      {roomTimeLabel(room.updatedAt)}
                    </Text>
                    {room.unread > 0 ? (
                      <View style={styles.unread}>
                        <Text style={styles.unreadText}>{room.unread > 9 ? '9+' : room.unread}</Text>
                      </View>
                    ) : null}
                  </View>
                </PressableScale>
              ))}
            </View>
          )}

          <BrandFoot />
        </ScrollView>
      </SafeAreaView>

      {/* 고정 상단 헤더 — 홈처럼 라임 워드마크·호흡 점 + 알림 종·마이 아이콘 (큰 제목 없이 목록이 바로 이어진다) */}
      <TabTopHeader topInset={insets.top} backdrop inPane={twoPane} />
      </View>

      {/* 태블릿 2단: 고른 대화방을 오른쪽 판에서 바로 연다 */}
      {twoPane ? (
        <View style={styles.chatPane}>
          {activeId ? (
            <RoomScreen key={activeId} embedded embeddedRoomId={activeId} />
          ) : (
            <View style={styles.emptyPane}>
              <Ionicons name="chatbubble-ellipses-outline" size={30} color={colors.ink4} />
              <Text style={styles.emptyText}>왼쪽에서 대화방을 골라 주세요</Text>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.screen },
  rootRow: { flexDirection: 'row' },
  paneFlex: { flex: 1 },
  /** 태블릿 2단 — 왼쪽 대화 목록 판 */
  listPane: {
    width: 340,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.cardBorder2,
  },
  /** 태블릿 2단 — 오른쪽 대화 판 */
  chatPane: {
    flex: 1,
    minWidth: 0,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.cardBorder2,
  },
  emptyPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  rowActive: {
    borderColor: colors.cardAccent,
    backgroundColor: colors.surface2,
  },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 40,
  },
  title: {
    ...type.screenTitle,
  },
  subtitle: {
    ...type.sub,
    marginTop: 4,
    marginBottom: 16,
  },
  // 2026-12-28 확정 시안 — 채팅방마다 따로 떠 있는 다크 에메랄드 유리 카드
  list: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 76,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
  },
  body: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    ...type.cardTitle,
    fontSize: 16.5,
    lineHeight: 22,
  },
  preview: {
    ...type.sub,
    fontSize: 14,
    lineHeight: 19,
    color: colors.ink3,
    marginTop: 2,
  },
  previewUnread: {
    color: colors.ink,
    fontWeight: '600',
  },
  right: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 5,
    minWidth: 34,
  },
  time: {
    ...type.small,
    fontSize: 11.5,
    color: colors.ink4,
  },
  timeUnread: {
    color: colors.limeInk,
    fontWeight: '700',
  },
  unread: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '700',
    color: colors.onLime,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 20,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.cardBorder2,
    backgroundColor: colors.boxBg,
    gap: 8,
  },
  emptyTitle: {
    ...type.cardTitle,
    marginTop: 2,
  },
  emptyText: {
    ...type.sub,
    textAlign: 'center',
  },
}));
