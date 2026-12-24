import React, { useCallback, useMemo } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { ApplicationStatusChip, LevelBadge } from '@/components/Badges';
import { PressableScale } from '@/components/PressableScale';
import { clockLabel } from '@/domain/format';
import type { ChatRoom } from '@/domain/types';
import { sortedRooms, useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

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
    return last.review?.direction === 'to-me' ? '상대가 추천 태그를 남겼어요' : '추천 태그를 남겼어요';
  }
  if (last.kind === 'system') return last.text;
  return `${last.from === 'me' ? '나: ' : ''}${last.text.replace(/\n/g, ' ')}`;
}

export default function ChatsScreen() {
  const router = useRouter();
  const { state, mode, realtime, refresh } = useApp();
  const rooms = useMemo(() => sortedRooms(state), [state]);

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
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>채팅</Text>
          <Text style={styles.subtitle}>현장 이야기와 작업 확정 카드가 오가는 곳이에요.</Text>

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
                  onPress={() => router.push(`/room/${room.id}`)}
                  style={styles.row}
                  accessibilityRole="button"
                  accessibilityLabel={`${room.peerName}님과의 채팅방`}>
                  <Avatar initial={room.peerInitial} size={48} highlight={room.unread > 0} uri={room.peerPhoto} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.nameRow}>
                      <Text style={styles.name} numberOfLines={1}>
                        {room.peerName}
                      </Text>
                      {room.peerLevel ? <LevelBadge level={room.peerLevel} size="sm" /> : null}
                      <Text style={styles.temp}>{room.peerTemp.toFixed(1)}</Text>
                      {room.status !== '채팅중' ? <ApplicationStatusChip status={room.status} /> : null}
                    </View>
                    <Text style={styles.jobTitle} numberOfLines={1}>
                      {room.jobTitle} · {room.payLabel}
                    </Text>
                    <Text style={[styles.preview, room.unread > 0 && { color: colors.ink, fontWeight: '600' }]} numberOfLines={1}>
                      {previewOf(room)}
                    </Text>
                  </View>
                  <View style={styles.right}>
                    <Text style={styles.time}>{roomTimeLabel(room.updatedAt)}</Text>
                    {room.unread > 0 ? (
                      <View style={styles.unread}>
                        <Text style={styles.unreadText}>{room.unread > 9 ? '9+' : room.unread}</Text>
                      </View>
                    ) : (
                      <View style={{ height: 20 }} />
                    )}
                  </View>
                </PressableScale>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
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
  list: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  name: {
    ...type.cardTitle,
    fontSize: 16.5,
    flexShrink: 1,
  },
  temp: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.limeInk,
  },
  jobTitle: {
    ...type.small,
    fontSize: 12.5,
    color: colors.ink3,
    marginTop: 2,
  },
  preview: {
    ...type.sub,
    color: colors.ink2,
    marginTop: 3,
  },
  right: {
    alignItems: 'flex-end',
    gap: 6,
  },
  time: {
    ...type.small,
    fontSize: 11.5,
    color: colors.ink4,
  },
  unread: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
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
