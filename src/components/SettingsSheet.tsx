import React, { useCallback, useEffect, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';

import { Avatar } from './Avatar';
import { BottomSheet } from './BottomSheet';
import { PressableScale } from './PressableScale';
import { TAB_HEADER_BAR } from './TabTopHeader';
import { settingsRowSub, settingsSectionsForMode, type MySettingsRowSpec } from '@/domain/mySettings';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, useThemedStyles } from '@/theme/tokens';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/** 카드가 내려가는 모션(220ms) 뒤에 다음 화면·시트를 연다 — 헤더 오버레이 시트와 같은 값 */
const AFTER_CLOSE_MS = 280;

export interface SettingsSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 회원 탈퇴 — 이 카드를 먼저 내린 뒤 호스트가 탈퇴 확인 시트를 이어 연다 */
  onOpenWithdraw: () => void;
}

/**
 * 「내 프로필 · 설정」 카드 (2026-12-30 개편 · JS/OTA)
 *
 *  · 마이 탭(또는 헤더 마이 오버레이 시트)의 프로필 카드를 누르면 아래에서 스프링으로 올라오는
 *    떠 있는 판(BottomSheet floating — + 메뉴·알림·마이 시트와 같은 손잡이·둥근 모서리·스크림·모션)으로 열린다.
 *  · 첫 카드는 「프로필 편집」 — 한 번 누르면 /profile(프로필 편집)로 바로 닿는다.
 *  · 카드 묶음: 프로필 → 이용 안내(1:1 문의 · 약관 3종) → 계정(인증 센터 · 체험 초기화 · 회원 탈퇴 · 로그아웃).
 *  · 회원 탈퇴 확인(WithdrawSheet) · 로그아웃 · 체험 데이터 초기화 동작은 예전 마이 탭에 있던 것을 그대로 옮겼다.
 *  · 카드 안에서 화면을 옮기거나 시트를 열 때는 이 카드를 먼저 닫고 280ms 뒤에 이어서 연다 (iOS 모달 겹침 방지).
 */
export function SettingsSheet({ visible, onClose, onOpenWithdraw }: SettingsSheetProps) {
  // 스킨이 바뀌면 스타일을 새로 만들어 제목·부제까지 확실히 새 스킨 색으로 그린다
  const styles = useThemedStyles(makeStyles);
  const router = useRouter();
  const { state, mode, resetDemo, logout } = useApp();
  const me = state.me;

  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(
    () => () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
    },
    [],
  );

  const afterClose = useCallback((fn: () => void) => {
    const t = setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== t);
      fn();
    }, AFTER_CLOSE_MS);
    timersRef.current.push(t);
  }, []);

  /** 카드를 먼저 내리고 그 뒤에 화면을 옮긴다 — 카드가 다른 화면 위에 얹혀 남지 않게 */
  const go = (action: () => void) => {
    onClose();
    afterClose(action);
  };

  const confirmReset = () => {
    const run = () => resetDemo();
    if (Platform.OS === 'web') {
      run();
      return;
    }
    Alert.alert('체험 데이터 초기화', '지원 · 채팅 · 신뢰도 변화를 처음 상태로 되돌려요.', [
      { text: '취소', style: 'cancel' },
      { text: '초기화', style: 'destructive', onPress: run },
    ]);
  };

  const handleLogout = () => {
    go(() => {
      logout()
        .then(() => router.replace('/' as never))
        .catch(() => {});
    });
  };

  const onRowPress = (row: MySettingsRowSpec) => {
    if (row.key === 'withdraw') {
      onOpenWithdraw();
      return;
    }
    if (row.key === 'reset-demo') {
      confirmReset();
      return;
    }
    if (row.key === 'logout') {
      handleLogout();
      return;
    }
    if (row.route) go(() => router.push(row.route as never));
  };

  const rowsCtx = { mode, verifiedPhone: me.verifiedPhone, verifiedBiz: me.verifiedBiz };
  const sections = settingsSectionsForMode(mode);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      floating
      showClose
      topReserve={TAB_HEADER_BAR + 8}>
      <View style={styles.head}>
        <Text style={styles.title}>내 프로필 · 설정</Text>
        <Text style={styles.subtitle}>프로필 편집 · 약관 · 로그아웃 · 회원 탈퇴</Text>
      </View>

      {sections.map((section) => (
        <View key={section.id} style={styles.section}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionDot} />
            <Text style={styles.sectionTitle}>{section.title}</Text>
          </View>

          <View style={styles.card}>
            {section.rows.map((row, idx) => {
              const last = idx === section.rows.length - 1;
              const sub = settingsRowSub(row.key, rowsCtx);

              // 카드의 첫 줄 — 「프로필 편집」 (아바타 + 이름 첫 글자)
              if (row.key === 'profile') {
                return (
                  <PressableScale
                    key={row.key}
                    onPress={() => onRowPress(row)}
                    haptic="medium"
                    pressedScale={0.98}
                    style={styles.profileRow}
                    accessibilityRole="button"
                    accessibilityLabel="프로필 편집">
                    <Avatar initial={me.initial} size={46} highlight uri={me.photoUri} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.profileLabel}>{row.label}</Text>
                      {sub ? (
                        <Text style={styles.rowSub} numberOfLines={1}>
                          {sub}
                        </Text>
                      ) : null}
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
                  </PressableScale>
                );
              }

              return (
                <PressableScale
                  key={row.key}
                  onPress={() => onRowPress(row)}
                  haptic="light"
                  pressedScale={0.98}
                  style={[styles.row, !last && styles.rowBorder]}
                  accessibilityRole="button"
                  accessibilityLabel={row.label}>
                  <View style={[styles.rowIconBox, row.danger && styles.rowIconBoxDanger]}>
                    <Ionicons
                      name={row.icon as IoniconName}
                      size={19}
                      color={row.danger ? colors.danger : colors.limeInk}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.rowLabel, row.danger && styles.rowLabelDanger]}>{row.label}</Text>
                    {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.ink4} />
                </PressableScale>
              );
            })}
          </View>
        </View>
      ))}
    </BottomSheet>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    head: {
      marginBottom: 14,
    },
    title: {
      ...type.screenTitle,
      fontSize: 23,
      lineHeight: 30,
      fontWeight: '800',
      letterSpacing: -0.5,
    },
    subtitle: {
      ...type.sub,
      color: colors.ink3,
      marginTop: 4,
    },
    section: {
      marginBottom: 14,
    },
    sectionHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      marginBottom: 8,
      paddingHorizontal: 4,
    },
    sectionDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.lime,
    },
    sectionTitle: {
      ...type.chip,
      fontSize: 13.5,
      color: colors.ink2,
      fontWeight: '800',
      letterSpacing: -0.1,
    },
    card: {
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    profileRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 14,
    },
    profileLabel: {
      ...type.bodyBold,
      fontSize: 17,
      letterSpacing: -0.2,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    rowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.line,
    },
    rowIconBox: {
      width: 36,
      height: 36,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
    },
    rowIconBoxDanger: {
      backgroundColor: colors.dangerDim,
    },
    rowLabel: {
      ...type.bodyBold,
      fontSize: 15.5,
    },
    rowLabelDanger: {
      color: colors.danger,
    },
    rowSub: {
      ...type.small,
      marginTop: 2,
      color: colors.ink3,
    },
});
