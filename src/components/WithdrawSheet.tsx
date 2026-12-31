import React, { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 탈퇴 사유 (선택) — 서버 withdraw_reason 에 저장되고 콘솔 「탈퇴 회원 관리」 사유별 통계에 쓰인다 */
const WITHDRAW_REASONS = [
  '원하는 기능이 없어요',
  '사용할 일이 없어졌어요',
  '다른 서비스를 이용해요',
  '불편한 점이 있었어요',
  '기타',
];

/**
 * 회원 탈퇴 확인 시트 — /(tabs)/my 탭 화면과 헤더 마이 오버레이 시트에서 함께 쓴다 (2026-12-28 분리).
 * 2026-12-31: 30일 유예(같은 번호로 다시 로그인하면 복구) 안내 + 탈퇴 사유(선택) 추가.
 * 체험 모드는 초기화, 실서버는 안내 + 사유 + 탈퇴.
 */
export function WithdrawSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const { state, mode, notify, resetDemo, deleteAccount } = useApp();
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [reason, setReason] = useState('');
  const me = state.me;

  // 시트를 닫으면 고른 사유는 버린다
  useEffect(() => {
    if (!visible) {
      setReason('');
      setWithdrawBusy(false);
    }
  }, [visible]);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="회원 탈퇴"
      subtitle={mode === 'live' ? `${me.name}님의 라임 계정을 탈퇴해요` : '체험 모드에서는 실제 계정이 없어요'}
      footer={
        mode === 'live' ? (
          <View style={styles.withdrawBtns}>
            <GhostButton label="닫기" onPress={onClose} style={{ flex: 1 }} />
            <PrimaryButton
              label={withdrawBusy ? '탈퇴 처리 중…' : '탈퇴하기'}
              disabled={withdrawBusy}
              onPress={() => {
                if (withdrawBusy) return;
                setWithdrawBusy(true);
                deleteAccount(reason || undefined)
                  .then(() => {
                    onClose();
                    router.replace('/');
                  })
                  .catch((err) => {
                    notify(err instanceof Error ? err.message : '탈퇴 신청을 하지 못했어요. 잠시 후 다시 시도해 주세요.');
                  })
                  .finally(() => setWithdrawBusy(false));
              }}
              style={{ flex: 1 }}
            />
          </View>
        ) : (
          <View style={styles.withdrawBtns}>
            <GhostButton label="취소" onPress={onClose} style={{ flex: 1 }} />
            <PrimaryButton
              label="초기화하기"
              onPress={() => {
                onClose();
                resetDemo();
              }}
              style={{ flex: 1 }}
            />
          </View>
        )
      }>
      {mode === 'live' ? (
        <>
          <Text style={styles.withdrawText}>
            탈퇴를 누르면 바로 로그아웃돼요. 탈퇴 신청 즉시 로그인·알림·소셜 연결이 끊기고, 이름·전화번호·프로필 사진 같은
            개인정보는 지워지거나 다른 사람이 볼 수 없게 가려져요.
          </Text>
          <View style={styles.withdrawNote}>
            <Ionicons name="time-outline" size={18} color={colors.limeInk} />
            <Text style={styles.withdrawNoteText}>
              30일 동안은 같은 번호로 다시 로그인하면 계정을 되살릴 수 있어요. 30일이 지나면 올린 공고·지원·채팅·후기·사진까지
              모두 지워져요. (프로필 사진과 소개글은 되살릴 때 다시 올려 주세요)
            </Text>
          </View>

          <Text style={styles.reasonLabel}>떠나시는 이유를 알려 주세요 (선택)</Text>
          <View style={styles.chipWrap}>
            {WITHDRAW_REASONS.map((r) => {
              const on = reason === r;
              return (
                <Pressable
                  key={r}
                  onPress={() => setReason(on ? '' : r)}
                  style={[styles.chip, on && styles.chipOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{r}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.withdrawNote}>
            <Ionicons name="information-circle-outline" size={18} color={colors.limeInk} />
            <Text style={styles.withdrawNoteText}>
              법령에 따라 보관해야 하는 결제·접속 기록만 정해진 기간 동안 따로 보관한 뒤 파기해요.
            </Text>
          </View>
        </>
      ) : (
        <>
          <Text style={styles.withdrawText}>
            체험 모드에는 실제 계정이 없어요. 대신 그동안 만든 지원·채팅·신뢰도·커뮤니티 글을 처음 상태로 되돌릴 수
            있어요.
          </Text>
          <View style={styles.withdrawNote}>
            <Ionicons name="information-circle-outline" size={18} color={colors.limeInk} />
            <Text style={styles.withdrawNoteText}>초기화하면 샘플 데이터 상태로 돌아가고, 되돌릴 수 없어요.</Text>
          </View>
        </>
      )}
    </BottomSheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    withdrawBtns: {
      flexDirection: 'row',
      gap: 8,
    },
    withdrawText: {
      ...type.body,
      fontSize: 15.5,
      lineHeight: 23,
      color: colors.ink2,
    },
    withdrawNote: {
      flexDirection: 'row',
      gap: 8,
      padding: 12,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.cardAccent,
    },
    withdrawNoteText: {
      ...type.sub,
      flex: 1,
      color: colors.ink,
      lineHeight: 19,
    },
    reasonLabel: {
      ...type.sub,
      fontWeight: '800',
      color: colors.ink2,
      marginTop: 2,
    },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: radius.pill,
      backgroundColor: colors.surface3,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    chipOn: {
      backgroundColor: colors.lime,
      borderColor: colors.lime,
    },
    chipText: {
      fontWeight: '700',
      color: colors.ink2,
      fontSize: 14,
      lineHeight: 19,
    },
    chipTextOn: {
      color: colors.onLime,
      fontWeight: '800',
    },
  }),
);
