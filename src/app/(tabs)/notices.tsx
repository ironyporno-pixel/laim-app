import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import type { NoticeKind } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';
import type { IoniconName } from '@/components/Buttons';

const KIND_ICON: Record<NoticeKind, IoniconName> = {
  chat: 'chatbubble-ellipses-outline',
  job: 'briefcase-outline',
  apply: 'paper-plane-outline',
  hired: 'checkmark-circle-outline',
  community: 'people-outline',
  system: 'notifications-outline',
};

function ago(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

/** 알림 — 새 공고, 채팅, 지원, 채용 확정, 댓글 소식을 한곳에서 */
export default function NoticesScreen() {
  const { state, markAllNoticesRead, markNoticeRead } = useApp();
  const notices = [...state.notices].sort((a, b) => b.createdAt - a.createdAt);
  const unread = notices.filter((n) => !n.read).length;

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.headRow}>
            <Text style={[styles.title, { flex: 1 }]}>알림</Text>
            {unread > 0 ? (
              <PressableScale onPress={markAllNoticesRead} hitSlop={8} accessibilityRole="button">
                <Text style={styles.readAll}>모두 읽음</Text>
              </PressableScale>
            ) : null}
          </View>
          <Text style={styles.subtitle}>
            {unread > 0 ? `새 알림 ${unread}개가 있어요.` : '새 알림이 없어요.'}
          </Text>

          {notices.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="notifications-off-outline" size={30} color={colors.ink4} />
              <Text style={styles.emptyTitle}>아직 알림이 없어요</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {notices.map((n) => (
                <PressableScale
                  key={n.id}
                  onPress={() => markNoticeRead(n.id)}
                  style={[styles.card, !n.read && styles.unreadCard]}>
                  <View style={[styles.iconWrap, !n.read && styles.iconWrapOn]}>
                    <Ionicons
                      name={KIND_ICON[n.kind]}
                      size={19}
                      color={!n.read ? colors.limeInk : colors.ink3}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.noticeTitle}>{n.title}</Text>
                    <Text style={styles.noticeBody} numberOfLines={2}>
                      {n.body}
                    </Text>
                    <Text style={styles.time}>{ago(n.createdAt)}</Text>
                  </View>
                  {!n.read ? <View style={styles.dot} /> : null}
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
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120 },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  title: { ...type.screenTitle },
  readAll: { ...type.small, color: colors.limeInk, fontWeight: '700' },
  subtitle: { ...type.sub, color: colors.ink3, marginTop: 4, marginBottom: 14 },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  unreadCard: { borderColor: colors.limeLine, backgroundColor: colors.surface2 },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface3,
  },
  iconWrapOn: { backgroundColor: colors.limeDim },
  noticeTitle: { ...type.body, color: colors.ink, fontWeight: '700' },
  noticeBody: { ...type.sub, color: colors.ink2, marginTop: 2, lineHeight: 20 },
  time: { ...type.small, color: colors.ink4, marginTop: 4 },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.lime,
    marginTop: 6,
  },
  empty: { alignItems: 'center', paddingVertical: 50, gap: 8 },
  emptyTitle: { ...type.sub, color: colors.ink3 },
}));
