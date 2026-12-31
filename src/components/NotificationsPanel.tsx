import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { CircleIconButton } from './Buttons';
import { PressableScale } from './PressableScale';
import type { IoniconName } from './Buttons';
import type { AppNotice, NoticeKind } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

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

export interface NotificationsPanelProps {
  /** 'screen' = /notifications 라우트 화면 · 'sheet' = 헤더 알림 종으로 연 오버레이 시트 안 */
  variant?: 'screen' | 'sheet';
  /** 라우트 화면의 뒤로 버튼 */
  onBack?: () => void;
  /** '알림 받기 설정' 시트 열기 — 시트 안에서는 호스트가 오버레이를 닫고 이어서 연다 */
  onOpenAlert: () => void;
  /** 다른 화면으로 이동 — 헤더 알림 시트에서는 오버레이를 먼저 닫고 이동하도록 호스트가 감싼다 */
  onNavigate?: (action: () => void) => void;
}

/**
 * 알림 내용 — 새 공고, 채팅, 지원, 채용 확정, 댓글 소식 + '알림 받기 설정' (2026-12-28 분리).
 * /notifications 라우트 화면과 헤더 알림 종 오버레이 시트가 함께 쓴다.
 */
export function NotificationsPanel({ variant = 'screen', onBack, onOpenAlert, onNavigate }: NotificationsPanelProps) {
  const router = useRouter();
  const { state, markAllNoticesRead, markNoticeRead } = useApp();
  const sheet = variant === 'sheet';
  const notices = [...state.notices].sort((a, b) => b.createdAt - a.createdAt);
  const unread = notices.filter((n) => !n.read).length;

  /** 알림을 누르면 읽음 처리하고, 목적지(link)가 있으면 그 화면을 연다 */
  const openNotice = (n: AppNotice) => {
    markNoticeRead(n.id);
    const link = typeof n.link === 'string' ? n.link.trim() : '';
    if (!link.startsWith('/') || link.startsWith('//')) return;
    const go = () => router.push(link as never);
    if (onNavigate) onNavigate(go);
    else go();
  };

  const body = (
    <>
      <View style={styles.headRow}>
        {onBack ? (
          <CircleIconButton icon="chevron-back" onPress={onBack} accessibilityLabel="뒤로" size={40} />
        ) : null}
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

      {/* 알림 받기 설정 — 키워드·공정·반경 기준 시트를 연다 */}
      <PressableScale
        onPress={onOpenAlert}
        haptic="selection"
        style={styles.settingRow}
        accessibilityRole="button"
        accessibilityLabel="알림 받기 설정">
        <View style={styles.settingIcon}>
          <Ionicons name="options-outline" size={20} color={colors.limeInk} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.settingTitle}>알림 받기 설정</Text>
          <Text style={styles.settingSub} numberOfLines={1}>
            키워드·공정·반경 기준에 맞는 새 글이 올라오면 알려 드려요
            {state.alerts.length ? ` · 기준 ${state.alerts.length}개` : ''}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
      </PressableScale>

      {notices.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="notifications-off-outline" size={30} color={colors.ink4} />
          <Text style={styles.emptyTitle}>아직 알림이 없어요</Text>
        </View>
      ) : (
        <View style={{ gap: 10, marginTop: 12 }}>
          {notices.map((n) => (
            <PressableScale
              key={n.id}
              onPress={() => openNotice(n)}
              haptic="selection"
              style={[styles.card, !n.read && styles.unreadCard]}
              accessibilityRole="button"
              accessibilityLabel={n.link ? `${n.title} — 열기` : n.title}>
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
              {!n.read ? (
                <View style={styles.dot} />
              ) : n.link ? (
                <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
              ) : null}
            </PressableScale>
          ))}
        </View>
      )}
    </>
  );

  // 시트 안에서는 바텀시트 자체의 스크롤을 쓰고, 라우트 화면에서는 이 패널이 스크롤한다
  if (sheet) return <View style={styles.contentSheet}>{body}</View>;
  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {body}
    </ScrollView>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120, width: '100%', maxWidth: 760, alignSelf: 'center' },
  contentSheet: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 8 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { ...type.screenTitle },
  readAll: { ...type.small, color: colors.limeInk, fontWeight: '700' },
  subtitle: { ...type.sub, color: colors.ink3, marginTop: 6, marginBottom: 12 },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    marginBottom: 4,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardAccent,
  },
  settingIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeDim,
  },
  settingTitle: { ...type.body, color: colors.ink, fontWeight: '700' },
  settingSub: { ...type.small, color: colors.ink3, marginTop: 2 },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  unreadCard: { borderColor: colors.cardAccent, backgroundColor: colors.surface2 },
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
