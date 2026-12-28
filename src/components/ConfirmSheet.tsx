import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { colors, sp, type, themedStyles } from '@/theme/tokens';

/** 삭제·내리기 같은 되돌리기 어려운 동작을 한 번 더 묻는 바텀시트 */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel = '삭제',
  busy = false,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={message}
      footer={
        <View style={styles.footer}>
          <GhostButton label="취소" onPress={onClose} style={{ flex: 1 }} disabled={busy} />
          <PrimaryButton
            label={busy ? '처리 중…' : confirmLabel}
            onPress={onConfirm}
            disabled={busy}
            style={{ flex: 1.3 }}
          />
        </View>
      }>
      <Text style={styles.note}>삭제한 내용은 되돌릴 수 없어요.</Text>
    </BottomSheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    footer: { flexDirection: 'row', gap: sp.sm },
    note: { ...type.small, color: colors.ink3, lineHeight: 18 },
  }),
);
