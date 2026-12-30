import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from './PressableScale';
import type { IoniconName } from './Buttons';
import {
  DOCK_SIDE,
  TAB_FAB_SIZE,
  WRITE_MENU_METRICS,
} from '@/domain/plusMenuLayout';
import { useJobsBoard } from '@/store/JobsBoardStore';
import { colors, radius, shadow, themedStyles } from '@/theme/tokens';

/**
 * 탭 공통 글쓰기 FAB (2026-12-30 개편 — 시안 `laim-write-fab-mock-v2.png`)
 *
 *  · 하단 도크(6칸) 바로 위 오른쪽에 뜨는 둥근 라임 글쓰기 버튼.
 *  · 탭마다 하는 일이 다르다:
 *      - 커뮤니티 탭  → 커뮤니티 글쓰기 (WriteSheet)
 *      - 구인구직 탭  → 구인 보드면 구인 글쓰기(/register) · 구직 보드면 구직 글쓰기(/seeker)
 *      - 글 쓸 곳이 없는 탭(홈 · 도구 · 채팅 · 마이) → 누르면 FAB 위로 3줄 메뉴가 올라온다
 *        (구인 글쓰기 · 구직 글쓰기 · 커뮤니티 글쓰기). 버튼은 X 로 바뀐다.
 *  · 말풍선/툴팁은 붙이지 않는다.
 */

type MenuRow = {
  key: 'register' | 'seeker' | 'community';
  label: string;
  sub: string;
  icon: IoniconName;
};

const MENU_ROWS: MenuRow[] = [
  { key: 'register', label: '구인 글쓰기', sub: '일할 사람을 찾고 있어요', icon: 'briefcase-outline' },
  { key: 'seeker', label: '구직 글쓰기', sub: '일을 찾고 있어요', icon: 'person-outline' },
  { key: 'community', label: '커뮤니티 글쓰기', sub: '현장 이야기를 나눠요', icon: 'create-outline' },
];

/** 메뉴가 닫힌 뒤 다음 화면으로 넘기기 전 여유(모달이 내려가는 동안) */
const AFTER_CLOSE_MS = 180;

export function WriteFab({
  tabName,
  bottom,
  onCommunityWrite,
  onRegister,
  onSeeker,
}: {
  /** 지금 보고 있는 탭 라우트 이름 (home · jobs · community · tools · chats · my) */
  tabName: string;
  /** 도크 바로 위 — tabFabBottom(insets.bottom) */
  bottom: number;
  onCommunityWrite: () => void;
  onRegister: () => void;
  onSeeker: () => void;
}) {
  const board = useJobsBoard();
  const [menuOpen, setMenuOpen] = useState(false);

  // 탭을 옮기면 열려 있던 메뉴는 닫는다
  useEffect(() => {
    setMenuOpen(false);
  }, [tabName]);

  const primary = tabName === 'community' ? 'community' : tabName === 'jobs' ? board : 'menu';

  const handleFab = useCallback(() => {
    if (primary === 'community') {
      onCommunityWrite();
      return;
    }
    if (primary === 'jobs') {
      onRegister();
      return;
    }
    if (primary === 'seekers') {
      onSeeker();
      return;
    }
    setMenuOpen(true);
  }, [primary, onCommunityWrite, onRegister, onSeeker]);

  const pick = useCallback(
    (key: MenuRow['key']) => {
      setMenuOpen(false);
      const run =
        key === 'register' ? onRegister : key === 'seeker' ? onSeeker : onCommunityWrite;
      setTimeout(run, AFTER_CLOSE_MS);
    },
    [onCommunityWrite, onRegister, onSeeker],
  );

  const fabLabel =
    primary === 'community'
      ? '커뮤니티 글쓰기'
      : primary === 'jobs'
        ? '구인 글쓰기'
        : primary === 'seekers'
          ? '구직 글쓰기'
          : '글쓰기 메뉴 열기';
  const fabIcon: IoniconName =
    primary === 'community' || primary === 'menu'
      ? 'create-outline'
      : primary === 'jobs'
        ? 'briefcase-outline'
        : 'person-add-outline';

  return (
    <>
      {!menuOpen ? (
        <PressableScale
          testID="write-fab"
          onPress={handleFab}
          haptic="medium"
          pressedScale={0.93}
          style={[styles.fab, { bottom }]}
          accessibilityRole="button"
          accessibilityLabel={fabLabel}>
          <Ionicons name={fabIcon} size={24} color={colors.onLime} />
        </PressableScale>
      ) : null}

      {/* 3줄 메뉴 — 투명 모달이라 화면 전체를 덮고, 바깥을 누르면 닫힌다 */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setMenuOpen(false)}>
        <View style={styles.modalRoot}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setMenuOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="글쓰기 메뉴 닫기"
          />

          <View
            testID="write-fab-menu"
            style={[styles.panel, { bottom: bottom + TAB_FAB_SIZE + WRITE_MENU_METRICS.gapAboveFab }]}>
            <Text style={styles.panelHead}>어디에 글을 올릴까요?</Text>
            {MENU_ROWS.map((row) => (
              <PressableScale
                key={row.key}
                onPress={() => pick(row.key)}
                haptic="selection"
                pressedScale={0.97}
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={row.label}>
                <View style={styles.rowIcon}>
                  <Ionicons name={row.icon} size={WRITE_MENU_METRICS.rowIconGlyph} color={colors.limeInk} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowLabel} numberOfLines={1}>
                    {row.label}
                  </Text>
                  <Text style={styles.rowSub} numberOfLines={1}>
                    {row.sub}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={17} color={colors.ink4} />
              </PressableScale>
            ))}
          </View>

          {/* 열렸을 때 FAB 자리 — X 로 바뀐다 */}
          <PressableScale
            testID="write-fab-close"
            onPress={() => setMenuOpen(false)}
            haptic="medium"
            pressedScale={0.93}
            style={[styles.fab, { bottom }]}
            accessibilityRole="button"
            accessibilityLabel="글쓰기 메뉴 닫기">
            <Ionicons name="close" size={26} color={colors.onLime} />
          </PressableScale>
        </View>
      </Modal>
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    fab: {
      position: 'absolute',
      right: DOCK_SIDE,
      zIndex: 12,
      width: TAB_FAB_SIZE,
      height: TAB_FAB_SIZE,
      borderRadius: TAB_FAB_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
      ...shadow,
      shadowColor: colors.lime,
      shadowOpacity: 0.45,
      shadowRadius: 16,
    },
    modalRoot: {
      flex: 1,
    },
    panel: {
      position: 'absolute',
      right: DOCK_SIDE,
      width: WRITE_MENU_METRICS.width,
      borderRadius: WRITE_MENU_METRICS.radius,
      paddingTop: 6,
      paddingBottom: 8,
      paddingHorizontal: 8,
      backgroundColor: 'rgba(9,14,11,0.97)',
      borderWidth: 1,
      borderColor: colors.cardAccent,
      shadowColor: '#000',
      shadowOpacity: 0.45,
      shadowRadius: 20,
      shadowOffset: { width: 0, height: 8 },
      elevation: 16,
    },
    panelHead: {
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '700',
      color: colors.ink3,
      paddingHorizontal: 8,
      paddingTop: 6,
      paddingBottom: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      minHeight: WRITE_MENU_METRICS.rowHeight,
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: radius.md,
    },
    rowIcon: {
      width: WRITE_MENU_METRICS.rowIcon,
      height: WRITE_MENU_METRICS.rowIcon,
      borderRadius: WRITE_MENU_METRICS.rowIcon / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    rowLabel: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '800',
      color: colors.ink,
      letterSpacing: -0.2,
    },
    rowSub: {
      fontSize: 11.5,
      lineHeight: 16,
      color: colors.ink3,
      marginTop: 1,
    },
  }),
);
