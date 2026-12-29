import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { useApp } from '@/store/AppStore';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/**
 * 회원 탈퇴 확인 시트 — /(tabs)/my 탭 화면과 헤더 마이 오버레이 시트에서 함께 쓴다 (2026-12-28 분리).
 * 체험 모드는 초기화, 실서버는 안내 + 탈퇴.
 */
export function WithdrawSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const { state, mode, notify, resetDemo, deleteAccount } = useApp();
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const me = state.me;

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
              label={withdrawBusy ? '삭제 중…' : '탈퇴하기'}
              disabled={withdrawBusy}
              onPress={() => {
                if (withdrawBusy) return;
                setWithdrawBusy(true);
                deleteAccount()
                  .then(() => {
                    onClose();
                    router.replace('/');
                  })
                  .catch((err) => {
                    notify(err instanceof Error ? err.message : '계정을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.');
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
            탈퇴하면 계정과 연결된 공고·지원·채팅·후기·사진이 함께 지워지고, 되돌릴 수 없어요.
          </Text>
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
  }),
);
